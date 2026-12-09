-- Short links: every trip and event gets a public address, /p/<slug>.
-- The slug is made from the title when the row is created and never changes
-- afterwards, so a link that has been shared keeps working after a rename.

ALTER TABLE itineraries ADD COLUMN IF NOT EXISTS slug text;

-- "3 Days in NYC!" -> "3-days-in-nyc". Letters and digits only, at most 48
-- characters, cut at a word where possible. A title with nothing usable
-- (emoji, non-Latin script) falls back to the given word.
CREATE OR REPLACE FUNCTION public.slugify_title(p_title text, p_fallback text DEFAULT 'trip')
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v text;
BEGIN
  v := lower(coalesce(p_title, ''));
  v := translate(v,
    'àáâãäåāçćčďèéêëēęěìíîïīłñńňòóôõöøōřśšťùúûüūůýÿźżž',
    'aaaaaaacccdeeeeeeeiiiiilnnnooooooorsstuuuuuuyyzzz');
  v := replace(v, 'ß', 'ss');
  v := regexp_replace(v, '[''’]', '', 'g');
  v := regexp_replace(v, '[^a-z0-9]+', '-', 'g');
  v := trim(both '-' from v);
  IF length(v) > 48 THEN
    v := left(v, 48);
    -- Do not end on half a word when there is an earlier break to cut at.
    IF position('-' in v) > 0 THEN
      v := regexp_replace(v, '-[^-]*$', '');
    END IF;
    v := trim(both '-' from v);
  END IF;
  IF v = '' THEN
    v := p_fallback;
  END IF;
  RETURN v;
END;
$$;

-- The title's slug if it is free, otherwise the same with a short random
-- ending ("austin-weekend-7k2m"). Random rather than counted, so a link does
-- not say how many other plans share the name.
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
    EXIT WHEN NOT EXISTS (SELECT 1 FROM itineraries WHERE slug = v_try);
    v_tail := '';
    FOR i IN 1..4 LOOP
      v_tail := v_tail || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
    END LOOP;
    v_try := v_base || '-' || v_tail;
  END LOOP;
  RETURN v_try;
END;
$$;

-- Set on insert, whoever inserts (the app, the steal function, SQL), and
-- fixed from then on.
CREATE OR REPLACE FUNCTION public.set_trip_slug()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.slug := generate_trip_slug(NEW.title, NEW.kind);
  ELSIF OLD.slug IS NOT NULL THEN
    NEW.slug := OLD.slug;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS itineraries_set_slug ON itineraries;
CREATE TRIGGER itineraries_set_slug
  BEFORE INSERT OR UPDATE OF slug ON itineraries
  FOR EACH ROW EXECUTE FUNCTION public.set_trip_slug();

-- Existing rows, oldest first, so the first plan with a name keeps the
-- plain slug. Row triggers are off while this runs: adding a slug is not an
-- edit, so it must not move updated_at or re-run the date and season checks.
ALTER TABLE itineraries DISABLE TRIGGER USER;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT id, title, kind FROM itineraries WHERE slug IS NULL ORDER BY created_at, id LOOP
    UPDATE itineraries SET slug = generate_trip_slug(r.title, r.kind) WHERE id = r.id;
  END LOOP;
END;
$$;

ALTER TABLE itineraries ENABLE TRIGGER USER;

CREATE UNIQUE INDEX IF NOT EXISTS itineraries_slug_key ON itineraries (slug);
ALTER TABLE itineraries ALTER COLUMN slug SET NOT NULL;

-- /p/<slug> has to find the row before it knows whether the visitor may see
-- it, so that a private plan shows the "private" page rather than "not
-- found". This gives back the id and nothing else; the page then reads the
-- row under the usual row-level security.
CREATE OR REPLACE FUNCTION public.resolve_trip_slug(p_slug text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM itineraries WHERE slug = lower(p_slug) LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.resolve_trip_slug(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_trip_slug(text) TO anon, authenticated;
