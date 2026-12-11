-- Story 57: names render exactly as typed.
--
-- delete_trip() wrote the organiser's first name in lowercase into the alert
-- it sends ("maya cancelled ..."). It now writes the name as the person typed
-- it. This is migration 104's function with that one word changed; nothing
-- else differs, and no stored row is touched. Alerts already sent keep the
-- text they were sent with.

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
      coalesce(v_owner, 'someone') || ' cancelled "' || v_trip.title || '"',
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
