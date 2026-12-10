-- ============================================================================
-- 104: Delete a trip or event for good
-- ============================================================================
--
-- Every table that hangs off a trip already removes its rows when the trip
-- goes (ON DELETE CASCADE): stops, answers, guest answers, photos, packing,
-- expenses and payments, comments, saves and likes, reminders, reports.
-- itineraries.stolen_from_id is already ON DELETE SET NULL, so a stolen copy
-- survives its original.
--
-- What was missing:
--   1. A copy lost its credit once the original was gone, because the credit
--      was read through the original's row. The author is now kept on the
--      copy itself.
--   2. One owner-only function that sends the cancellation alert, then
--      deletes, in a single transaction, and reports which stored image
--      files the server should remove.
-- ============================================================================

-- 1. The original's author, kept on the copy.
ALTER TABLE itineraries
  ADD COLUMN IF NOT EXISTS stolen_from_user_id uuid REFERENCES profiles(id) ON DELETE SET NULL;

UPDATE itineraries c
SET stolen_from_user_id = s.user_id
FROM itineraries s
WHERE s.id = c.stolen_from_id
  AND c.stolen_from_user_id IS NULL;

CREATE OR REPLACE FUNCTION set_stolen_from_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.stolen_from_id IS NOT NULL AND NEW.stolen_from_user_id IS NULL THEN
    SELECT s.user_id INTO NEW.stolen_from_user_id FROM itineraries s WHERE s.id = NEW.stolen_from_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS itineraries_set_stolen_from_user ON itineraries;
CREATE TRIGGER itineraries_set_stolen_from_user
  BEFORE INSERT ON itineraries
  FOR EACH ROW EXECUTE FUNCTION set_stolen_from_user();

-- The credit on a copy. While the original is there and can be opened, it is
-- returned as before. Once it is gone (or not shared), only the author is.
CREATE OR REPLACE FUNCTION itinerary_stolen_from(p_itinerary_id uuid)
RETURNS TABLE(source_id uuid, source_title text, author_id uuid, author_name text, author_username text)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  select
    case when s.id is not null and itinerary_is_shareable(s.id) then s.id end,
    case when s.id is not null and itinerary_is_shareable(s.id) then s.title end,
    p.id,
    coalesce(nullif(p.name, ''), p.username),
    p.username
  from itineraries c
  left join itineraries s on s.id = c.stolen_from_id
  join profiles p on p.id = coalesce(s.user_id, c.stolen_from_user_id)
  where c.id = p_itinerary_id
    and (c.user_id = auth.uid() or itinerary_is_shareable(c.id))
    and p.id <> c.user_id;
$$;

-- home_plans(): "stolen from [name]" on the owner's card keeps working after
-- the original is deleted. Only the one join changes; the rest of the
-- function is left exactly as it is.
DO $$
DECLARE
  def text;
  patched text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO def
  FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'home_plans';

  IF def LIKE '%i.stolen_from_user_id%' THEN
    RETURN;
  END IF;

  patched := regexp_replace(
    def,
    'source_host\.user_id\s*=\s*source\.user_id\s+and\s+source\.user_id\s*<>\s*i\.user_id',
    'source_host.user_id = coalesce(source.user_id, i.stolen_from_user_id) and coalesce(source.user_id, i.stolen_from_user_id) <> i.user_id'
  );
  IF patched = def THEN
    RAISE EXCEPTION 'home_plans() no longer has the join this migration changes';
  END IF;
  EXECUTE patched;
END $$;

-- 2. Delete, for the owner only.
--
-- Returns {deleted, title, notified, files}. `files` lists the stored images
-- that belonged only to this trip; the server removes them after the row is
-- gone. A cover that another trip or draft still uses (a stolen copy shares
-- its original's cover) is not listed.
--
-- The alert goes to everyone with an account who answered in or maybe,
-- unless the trip is already over. It is written before the delete and holds
-- the title as text, so it points at nothing that is about to disappear.
CREATE OR REPLACE FUNCTION delete_trip(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_trip itineraries%rowtype;
  v_owner text;
  v_today date;
  v_last date;
  v_notified integer := 0;
  v_files jsonb;
  v_cover text;
  v_match text[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'sign in to delete this' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_trip FROM itineraries WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('deleted', false);
  END IF;
  IF v_trip.user_id <> auth.uid() THEN
    RAISE EXCEPTION 'only the owner can delete this' USING ERRCODE = '42501';
  END IF;

  -- Stored files that go with it.
  SELECT coalesce(jsonb_agg(jsonb_build_object('bucket', 'event-photos', 'path', ph.storage_path)), '[]'::jsonb)
  INTO v_files
  FROM event_photos ph
  WHERE ph.itinerary_id = p_id AND coalesce(ph.storage_path, '') <> '';

  FOR v_cover IN
    SELECT DISTINCT u FROM unnest(ARRAY[v_trip.image_url, v_trip.cover_image_url]) AS u WHERE coalesce(u, '') <> ''
  LOOP
    v_match := regexp_match(v_cover, '/storage/v1/object/public/([^/]+)/([^?#]+)');
    IF v_match IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM itineraries o WHERE o.id <> p_id AND v_cover IN (o.image_url, o.cover_image_url))
       AND NOT EXISTS (SELECT 1 FROM drafts d WHERE d.cover_image_url = v_cover)
    THEN
      v_files := v_files || jsonb_build_object('bucket', v_match[1], 'path', v_match[2]);
    END IF;
  END LOOP;

  -- Is it over? Read "today" where the trip is.
  BEGIN
    v_today := (now() AT TIME ZONE coalesce(nullif(v_trip.timezone, ''), 'UTC'))::date;
  EXCEPTION WHEN OTHERS THEN
    v_today := (now() AT TIME ZONE 'UTC')::date;
  END;
  v_last := CASE WHEN coalesce(v_trip.date_tbd, false) THEN NULL ELSE coalesce(v_trip.end_date, v_trip.start_date)::date END;

  IF v_last IS NULL OR v_last >= v_today THEN
    SELECT split_part(split_part(btrim(coalesce(nullif(btrim(p.name), ''), p.username, 'someone')), '@', 1), ' ', 1)
    INTO v_owner
    FROM profiles p WHERE p.id = v_trip.user_id;

    INSERT INTO notifications (user_id, title, message, type, metadata, link_url)
    SELECT
      who.user_id,
      lower(coalesce(v_owner, 'someone')) || ' cancelled "' || v_trip.title || '"',
      'this ' || CASE WHEN v_trip.kind = 'event' THEN 'event' ELSE 'trip' END || ' is off. its link no longer works.',
      'trip_cancelled',
      jsonb_build_object('title', v_trip.title, 'kind', v_trip.kind, 'cancelled_by', v_trip.user_id),
      NULL
    FROM (
      SELECT v.invitee_id AS user_id
      FROM itinerary_invitations v
      WHERE v.itinerary_id = p_id AND v.invitee_id IS NOT NULL AND v.status IN ('accepted', 'tentative')
      UNION
      SELECT a.user_id
      FROM itinerary_attendees a
      WHERE a.itinerary_id = p_id
        AND NOT EXISTS (
          SELECT 1 FROM itinerary_invitations v
          WHERE v.itinerary_id = a.itinerary_id AND v.invitee_id = a.user_id
        )
    ) who
    WHERE who.user_id <> v_trip.user_id;
    GET DIAGNOSTICS v_notified = ROW_COUNT;
  END IF;

  DELETE FROM itineraries WHERE id = p_id;

  RETURN jsonb_build_object('deleted', true, 'title', v_trip.title, 'notified', v_notified, 'files', v_files);
END;
$$;

REVOKE ALL ON FUNCTION delete_trip(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION delete_trip(uuid) TO authenticated, service_role;

-- 3. Is there a trip with this id at all? Lets the old /event/[id] address and
--    the print page answer 404 for a deleted trip while a trip that exists but
--    is not shared keeps its own "not shared yet" page. It says nothing about
--    the trip beyond that the id is real.
CREATE OR REPLACE FUNCTION trip_exists(p_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  select exists (select 1 from itineraries i where i.id = p_id);
$$;

REVOKE ALL ON FUNCTION trip_exists(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION trip_exists(uuid) TO anon, authenticated, service_role;
