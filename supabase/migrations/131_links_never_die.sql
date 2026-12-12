-- ============================================================================
-- A link that was sent never dies (story 89). Replaces the link rules of
-- stories 53 and 72 (migrations 105 and 111).
-- ============================================================================
-- Runs after 130 (story 90); does not depend on it.
--
-- Every plan has, from now on:
--
--   a share link   /p/<32 random hex characters>. Made once, when the plan is
--                  made, and never changed. The only link "add people", "copy
--                  link", print cards, QR codes and emails to people on the
--                  plan hand out, for private and public plans alike.
--   a readable     /p/big-bend-road-trip, in itineraries.slug. Made once from
--   address        the title, never changed (not by renaming, not by going
--                  private or public). Discover, profiles and search engines
--                  use it. While the plan is private it shows a "private now"
--                  page to anyone not on the plan (the site decides that).
--
-- Every address a plan has ever had is kept in trip_addresses and opens that
-- plan for as long as the plan exists. Nothing ever retires one. An address
-- is never given to another plan. When a plan is deleted its addresses stay,
-- so the link can say "deleted" rather than "can't find".
--
-- Repair: 105 gave private plans a random link and set their readable one
-- aside (trip_link_changes), and its trigger swapped links again on every
-- switch between private and public. Every address still on record is
-- collected here: current readable slugs, current random links, and the
-- readable links set aside in 105. Addresses that 105's trigger replaced
-- after it ran were never written down anywhere and cannot be recovered.
--
-- kinds:
--   share     the plan's unguessable share link
--   readable  a readable address made from now on: never handed out as a
--             share link
--   legacy    any address that existed before this migration. Each one was
--             shown to its owner as the plan's link, so it opens the plan the
--             way it did when it was sent.

-- ---------------------------------------------------------------------------
-- The table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trip_addresses (
  address text PRIMARY KEY CHECK (address = lower(address)),
  -- No foreign key on purpose: the row outlives the plan, so its link can
  -- say the plan was deleted.
  itinerary_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('share', 'readable', 'legacy')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS trip_addresses_itinerary_idx ON public.trip_addresses (itinerary_id);
-- One share link per plan.
CREATE UNIQUE INDEX IF NOT EXISTS trip_addresses_one_share ON public.trip_addresses (itinerary_id) WHERE kind = 'share';

COMMENT ON TABLE public.trip_addresses IS
  'Every /p/ address a plan has ever had (story 89). Rows are never updated or removed; an address always leads to the same plan.';

-- Nobody reads this table directly: the share link of a public plan must not
-- be listable through the API. The functions below hand out what each
-- person may have.
ALTER TABLE public.trip_addresses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trip_addresses FROM PUBLIC, anon, authenticated;

-- An address is forever: no edits, no deletes, whoever asks.
CREATE OR REPLACE FUNCTION public.trip_addresses_keep()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'trip addresses are never changed or removed' USING errcode = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trip_addresses_keep ON public.trip_addresses;
CREATE TRIGGER trip_addresses_keep
  BEFORE UPDATE OR DELETE ON public.trip_addresses
  FOR EACH ROW EXECUTE FUNCTION public.trip_addresses_keep();

-- ---------------------------------------------------------------------------
-- Making addresses
-- ---------------------------------------------------------------------------

-- 32 hex characters, 122 random bits, never used by any plan before.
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
    EXIT WHEN NOT EXISTS (SELECT 1 FROM itineraries WHERE slug = v)
          AND NOT EXISTS (SELECT 1 FROM trip_addresses WHERE address = v);
  END LOOP;
  RETURN v;
END;
$$;

-- The title's slug if no plan has ever had it, otherwise the same with a
-- short random ending.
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
    EXIT WHEN NOT EXISTS (SELECT 1 FROM itineraries WHERE slug = v_try)
          AND NOT EXISTS (SELECT 1 FROM trip_addresses WHERE address = v_try)
          AND NOT EXISTS (SELECT 1 FROM trip_link_changes WHERE old_slug = v_try)
          -- Never something that looks like a share link.
          AND v_try !~ '^[0-9a-f]{32}$';
    v_tail := '';
    FOR i IN 1..4 LOOP
      v_tail := v_tail || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
    END LOOP;
    v_try := v_base || '-' || v_tail;
  END LOOP;
  RETURN v_try;
END;
$$;

-- The readable address: set when the plan is made and never again, whoever
-- writes the row and whatever else changes.
CREATE OR REPLACE FUNCTION public.set_trip_slug()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.slug := generate_trip_slug(NEW.title, NEW.kind);
  ELSE
    NEW.slug := OLD.slug;
  END IF;
  RETURN NEW;
END;
$$;

-- After a plan is made: write down its readable address and give it its
-- share link.
CREATE OR REPLACE FUNCTION public.add_trip_addresses()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO trip_addresses (address, itinerary_id, kind)
  VALUES (NEW.slug, NEW.id, 'readable')
  ON CONFLICT (address) DO NOTHING;
  INSERT INTO trip_addresses (address, itinerary_id, kind)
  VALUES (new_trip_link_token(), NEW.id, 'share');
  RETURN NULL;
END;
$$;

-- ---------------------------------------------------------------------------
-- Repair: every address on record, back to its plan
-- ---------------------------------------------------------------------------
-- Row triggers are off while this runs: a link is not an edit, so it must not
-- move updated_at or re-run the date and season checks.
ALTER TABLE itineraries DISABLE TRIGGER USER;

-- Every address that exists today was handed to its owner as the plan's link.
-- The random links from 105 are the plans' share links from now on.
INSERT INTO trip_addresses (address, itinerary_id, kind)
SELECT link_token, id, 'share' FROM itineraries WHERE link_token IS NOT NULL
ON CONFLICT (address) DO NOTHING;

INSERT INTO trip_addresses (address, itinerary_id, kind)
SELECT lower(slug), id, 'legacy' FROM itineraries
WHERE slug IS NOT NULL AND slug IS DISTINCT FROM link_token
ON CONFLICT (address) DO NOTHING;

INSERT INTO trip_addresses (address, itinerary_id, kind)
SELECT lower(c.old_slug), c.itinerary_id, 'legacy'
FROM trip_link_changes c JOIN itineraries i ON i.id = c.itinerary_id
ON CONFLICT (address) DO NOTHING;

-- Plans that never had a random link (public from the start) get their share
-- link now.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT i.id FROM itineraries i
    WHERE NOT EXISTS (SELECT 1 FROM trip_addresses a WHERE a.itinerary_id = i.id AND a.kind = 'share')
    ORDER BY i.created_at, i.id
  LOOP
    INSERT INTO trip_addresses (address, itinerary_id, kind) VALUES (new_trip_link_token(), r.id, 'share');
  END LOOP;
END;
$$;

-- itineraries.slug is the readable address only. Plans whose slug is today
-- their random link get a readable one back: the one they had before 105
-- when there is one, otherwise a new one from the title.
DO $$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN
    SELECT i.id, i.title, i.kind,
           (SELECT lower(c.old_slug) FROM trip_link_changes c WHERE c.itinerary_id = i.id) AS old_slug
    FROM itineraries i
    WHERE i.slug ~ '^[0-9a-f]{32}$'
    ORDER BY i.created_at, i.id
  LOOP
    IF r.old_slug IS NOT NULL AND NOT EXISTS (SELECT 1 FROM itineraries WHERE slug = r.old_slug) THEN
      v := r.old_slug;
    ELSE
      v := generate_trip_slug(r.title, r.kind);
      INSERT INTO trip_addresses (address, itinerary_id, kind) VALUES (v, r.id, 'readable')
      ON CONFLICT (address) DO NOTHING;
    END IF;
    UPDATE itineraries SET slug = v WHERE id = r.id;
  END LOOP;
END;
$$;

ALTER TABLE itineraries ENABLE TRIGGER USER;

-- The random link no longer sits on the plan's row, where anyone who can read
-- a public plan could read it too. It lives on in trip_addresses.
DROP INDEX IF EXISTS itineraries_link_token_key;
ALTER TABLE itineraries DROP COLUMN IF EXISTS link_token;

DROP TRIGGER IF EXISTS itineraries_set_slug ON itineraries;
CREATE TRIGGER itineraries_set_slug
  BEFORE INSERT OR UPDATE ON itineraries
  FOR EACH ROW EXECUTE FUNCTION public.set_trip_slug();

DROP TRIGGER IF EXISTS itineraries_add_addresses ON itineraries;
CREATE TRIGGER itineraries_add_addresses
  AFTER INSERT ON itineraries
  FOR EACH ROW EXECUTE FUNCTION public.add_trip_addresses();

-- ---------------------------------------------------------------------------
-- Reading addresses
-- ---------------------------------------------------------------------------

-- What /p/<address> is. Answers for anyone: it says which plan, how the
-- address came to be, whether the plan is public now and whose it is, and
-- nothing else.
--   found false                  no plan ever had this address
--   found true, deleted true     the plan it led to was deleted
CREATE OR REPLACE FUNCTION public.resolve_trip_address(p_address text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH a AS (
    SELECT itinerary_id, kind FROM trip_addresses WHERE address = lower(trim(p_address))
  )
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM a) THEN jsonb_build_object('found', false)
    ELSE (
      SELECT jsonb_build_object(
        'found', true,
        'id', a.itinerary_id,
        'kind', a.kind,
        'deleted', i.id IS NULL,
        'slug', i.slug,
        'public', coalesce(i.is_public, false) AND coalesce(i.show_on_discover, false),
        'owner_id', i.user_id
      )
      FROM a LEFT JOIN itineraries i ON i.id = a.itinerary_id
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.resolve_trip_address(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_trip_address(text) TO anon, authenticated;

-- Kept for anything still asking: the plan behind any address it ever had.
CREATE OR REPLACE FUNCTION public.resolve_trip_slug(p_slug text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.itinerary_id
  FROM trip_addresses a JOIN itineraries i ON i.id = a.itinerary_id
  WHERE a.address = lower(trim(p_slug))
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.resolve_trip_slug(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_trip_slug(text) TO anon, authenticated;

-- Whether the signed-in person is on the plan: the owner, someone added to
-- it, or someone invited to it. (Story 91 decides who else counts.)
CREATE OR REPLACE FUNCTION public.is_on_trip(p_itinerary_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM itineraries i WHERE i.id = p_itinerary_id AND i.user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM itinerary_attendees a WHERE a.itinerary_id = p_itinerary_id AND a.user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM itinerary_invitations v WHERE v.itinerary_id = p_itinerary_id AND v.invitee_id = auth.uid())
  );
$$;

REVOKE ALL ON FUNCTION public.is_on_trip(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_on_trip(uuid) TO authenticated;

-- The share link, for the owner and people on the plan. Null for anyone else.
CREATE OR REPLACE FUNCTION public.trip_share_token(p_itinerary_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.address FROM trip_addresses a
  WHERE a.itinerary_id = p_itinerary_id AND a.kind = 'share' AND is_on_trip(p_itinerary_id)
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.trip_share_token(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trip_share_token(uuid) TO authenticated;

-- The same, for the site's server (emails, invitations), any plan.
CREATE OR REPLACE FUNCTION public.trip_share_tokens(p_itinerary_ids uuid[])
RETURNS TABLE (itinerary_id uuid, token text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.itinerary_id, a.address FROM trip_addresses a
  WHERE a.itinerary_id = ANY (p_itinerary_ids) AND a.kind = 'share';
$$;

REVOKE ALL ON FUNCTION public.trip_share_tokens(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trip_share_tokens(uuid[]) TO service_role;

-- 111's old-link redirect is no longer needed: every old link opens its plan.
-- Kept, answering from the new table, for any page still built against it.
CREATE OR REPLACE FUNCTION public.resolve_old_trip_link(p_slug text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT i.slug FROM trip_addresses a JOIN itineraries i ON i.id = a.itinerary_id
  WHERE a.address = lower(trim(p_slug)) AND is_on_trip(i.id)
  LIMIT 1;
$$;

-- Guessing: a miss is an address no plan ever had.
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

  IF NOT EXISTS (SELECT 1 FROM trip_addresses WHERE address = lower(trim(p_slug))) THEN
    INSERT INTO link_rate_limits (key, window_start, misses) VALUES (p_key, v_window, 1)
    ON CONFLICT (key, window_start) DO UPDATE SET misses = link_rate_limits.misses + 1;
    IF random() < 0.02 THEN
      DELETE FROM link_rate_limits WHERE window_start < now() - interval '1 day';
    END IF;
  END IF;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.trip_link_gate(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trip_link_gate(text, text) TO service_role;
