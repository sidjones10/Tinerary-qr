-- ============================================================================
-- Private links cannot be guessed.
-- ============================================================================
-- A public trip (is_public and show_on_discover) keeps a readable address,
-- /p/austin-weekend. Anything else, private or not shared yet, is reached at
-- a random one, /p/3f0c…, 32 characters with nothing of the title in it.
--
-- itineraries.slug stays "the address to hand out": readable for a public
-- trip, the random one for a private trip. itineraries.link_token is the
-- random address on its own, so that it keeps working after a private trip
-- is made public and gains a readable one.
--
--   made private (from public):  a new random link; the readable link and any
--                                 earlier random link stop working
--   made public (from private):  a readable link is added; the random link
--                                 keeps working

ALTER TABLE itineraries ADD COLUMN IF NOT EXISTS link_token text;
CREATE UNIQUE INDEX IF NOT EXISTS itineraries_link_token_key ON itineraries (link_token);

-- 32 hex characters, 122 of their bits random, from the database's own
-- cryptographic generator. Checked against both columns so an address only
-- ever leads to one plan.
CREATE OR REPLACE FUNCTION public.new_trip_link_token()
RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path = public
AS $$
DECLARE
  v text;
BEGIN
  LOOP
    v := replace(gen_random_uuid()::text, '-', '');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM itineraries WHERE slug = v OR link_token = v);
  END LOOP;
  RETURN v;
END;
$$;

-- As before, and now also clear of every random link.
CREATE OR REPLACE FUNCTION public.generate_trip_slug(p_title text, p_kind text)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path = public
AS $$
DECLARE
  v_base text := slugify_title(p_title, CASE WHEN p_kind = 'event' THEN 'event' ELSE 'trip' END);
  v_try text := v_base;
  v_chars constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  v_tail text;
BEGIN
  LOOP
    EXIT WHEN NOT EXISTS (SELECT 1 FROM itineraries WHERE slug = v_try OR link_token = v_try);
    v_tail := '';
    FOR i IN 1..4 LOOP
      v_tail := v_tail || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
    END LOOP;
    v_try := v_base || '-' || v_tail;
  END LOOP;
  RETURN v_try;
END;
$$;

-- The database decides both columns, whoever writes the row (the app, the
-- steal function, SQL). Nobody picks or keeps an address by hand.
CREATE OR REPLACE FUNCTION public.set_trip_slug()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_public boolean := coalesce(NEW.is_public, false) AND coalesce(NEW.show_on_discover, false);
  v_was_public boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_public THEN
      NEW.link_token := NULL;
      NEW.slug := generate_trip_slug(NEW.title, NEW.kind);
    ELSE
      NEW.link_token := new_trip_link_token();
      NEW.slug := NEW.link_token;
    END IF;
    RETURN NEW;
  END IF;

  NEW.slug := OLD.slug;
  NEW.link_token := OLD.link_token;
  v_was_public := coalesce(OLD.is_public, false) AND coalesce(OLD.show_on_discover, false);

  IF v_public AND NOT v_was_public THEN
    NEW.slug := generate_trip_slug(NEW.title, NEW.kind);
  ELSIF NOT v_public AND (v_was_public OR OLD.link_token IS NULL) THEN
    NEW.link_token := new_trip_link_token();
    NEW.slug := NEW.link_token;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS itineraries_set_slug ON itineraries;
CREATE TRIGGER itineraries_set_slug
  BEFORE INSERT OR UPDATE ON itineraries
  FOR EACH ROW EXECUTE FUNCTION public.set_trip_slug();

-- An address opens the plan it is the current readable or random link of.
CREATE OR REPLACE FUNCTION public.resolve_trip_slug(p_slug text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM itineraries WHERE slug = lower(p_slug) OR link_token = lower(p_slug) LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.resolve_trip_slug(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_trip_slug(text) TO anon, authenticated;

-- Existing private trips ------------------------------------------------------
-- Each one's old readable link is written down first: it is what people may
-- still be holding, and what to put back if this ever has to be undone.
-- Nothing reads this table from the app.
CREATE TABLE IF NOT EXISTS public.trip_link_changes (
  itinerary_id uuid PRIMARY KEY REFERENCES public.itineraries(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  old_slug text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.trip_link_changes IS
  'Private trips whose readable /p/ link was replaced by a random one in migration 105, with the link each had before.';

ALTER TABLE public.trip_link_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trip_link_changes FROM PUBLIC, anon, authenticated;

-- Row triggers are off while this runs: a new address is not an edit, so it
-- must not move updated_at or re-run the date and season checks.
ALTER TABLE itineraries DISABLE TRIGGER USER;

DO $$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN
    SELECT id, user_id, slug FROM itineraries
    WHERE link_token IS NULL
      AND NOT (coalesce(is_public, false) AND coalesce(show_on_discover, false))
    ORDER BY created_at, id
  LOOP
    v := new_trip_link_token();
    INSERT INTO trip_link_changes (itinerary_id, user_id, old_slug)
    VALUES (r.id, r.user_id, r.slug)
    ON CONFLICT (itinerary_id) DO NOTHING;
    UPDATE itineraries SET link_token = v, slug = v WHERE id = r.id;
  END LOOP;
END;
$$;

ALTER TABLE itineraries ENABLE TRIGGER USER;

-- Guessing ----------------------------------------------------------------------
-- The site asks this before it answers /p/<anything>. An address that has
-- tried 20 links that lead nowhere inside ten minutes is turned away until
-- those ten minutes are over, for every link, so a refusal says nothing about
-- the link asked for. Opening real links is never counted.
-- p_key is a hash of the visitor's IP address, never the address itself.
CREATE TABLE IF NOT EXISTS public.link_rate_limits (
  key text NOT NULL,
  window_start timestamptz NOT NULL,
  misses integer NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window_start)
);

ALTER TABLE public.link_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.link_rate_limits FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trip_link_gate(p_key text, p_slug text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit constant integer := 20;
  v_seconds constant integer := 600;
  v_window timestamptz := to_timestamp(floor(extract(epoch FROM clock_timestamp()) / v_seconds) * v_seconds);
  v_misses integer;
BEGIN
  SELECT misses INTO v_misses FROM link_rate_limits WHERE key = p_key AND window_start = v_window;
  IF coalesce(v_misses, 0) >= v_limit THEN
    RETURN false;
  END IF;

  IF resolve_trip_slug(p_slug) IS NULL THEN
    INSERT INTO link_rate_limits (key, window_start, misses) VALUES (p_key, v_window, 1)
    ON CONFLICT (key, window_start) DO UPDATE SET misses = link_rate_limits.misses + 1;
    -- Old windows are swept now and then; they are of no use once over.
    IF random() < 0.02 THEN
      DELETE FROM link_rate_limits WHERE window_start < now() - interval '1 day';
    END IF;
  END IF;
  RETURN true;
END;
$$;

-- Only the site's server asks. A visitor who could call this could spend
-- someone else's tries.
REVOKE ALL ON FUNCTION public.trip_link_gate(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trip_link_gate(text, text) TO service_role;
