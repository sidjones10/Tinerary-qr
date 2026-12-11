-- ============================================================================
-- Private links, finished (story 72, the rest of story 53).
-- ============================================================================
-- Runs right after 105_private_links.sql.
--
-- 1. Old readable links of private plans. 105 gave every private plan a
--    random link and wrote its old readable one in trip_link_changes. The old
--    link now leads on to the new one only for people already on the plan:
--    the owner, people added to it, and people invited to it. Anyone else
--    gets the same "not found" as any link that leads nowhere, so typing a
--    title still finds nothing.
-- 2. An old link is never given to another plan, so it can only ever lead
--    to the plan it was made for.
-- 3. Stealing a plan you already stole returns the copy you have. Asking for
--    another copy (p_again) makes a new one, with its own new link.

-- 2. Readable links skip every old link as well as every current one.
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
    EXIT WHEN NOT EXISTS (SELECT 1 FROM itineraries WHERE slug = v_try OR link_token = v_try)
          AND NOT EXISTS (SELECT 1 FROM trip_link_changes WHERE old_slug = v_try);
    v_tail := '';
    FOR i IN 1..4 LOOP
      v_tail := v_tail || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
    END LOOP;
    v_try := v_base || '-' || v_tail;
  END LOOP;
  RETURN v_try;
END;
$$;

-- 1. The plan's link today, for someone on the plan holding its old link.
--    Null for everyone else, and for an old link of a plan that has since
--    been made public (its readable link is then a new one, handed out anew).
CREATE OR REPLACE FUNCTION public.resolve_old_trip_link(p_slug text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT i.slug
  FROM trip_link_changes c
  JOIN itineraries i ON i.id = c.itinerary_id
  WHERE c.old_slug = lower(p_slug)
    AND auth.uid() IS NOT NULL
    AND (
      i.user_id = auth.uid()
      OR EXISTS (SELECT 1 FROM itinerary_attendees a WHERE a.itinerary_id = i.id AND a.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM itinerary_invitations v WHERE v.itinerary_id = i.id AND v.invitee_id = auth.uid())
    )
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.resolve_old_trip_link(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_old_trip_link(text) TO authenticated;

-- 3. Steal, with "make another copy". The one-argument form is replaced so
--    that steal_itinerary(id) is never ambiguous.
DROP FUNCTION IF EXISTS public.steal_itinerary(uuid);

CREATE OR REPLACE FUNCTION public.steal_itinerary(p_source_id uuid, p_again boolean DEFAULT false)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
declare
  v_user uuid := auth.uid();
  v_src itineraries%rowtype;
  v_new uuid;
begin
  if v_user is null then
    raise exception 'Sign in to steal a trip.' using errcode = '42501';
  end if;
  if not itinerary_is_shareable(p_source_id) then
    raise exception 'This trip cannot be copied.' using errcode = '42501';
  end if;

  select * into v_src from itineraries where id = p_source_id;

  if v_src.user_id = v_user then
    return v_src.id; -- it is already theirs
  end if;

  if not coalesce(p_again, false) then
    select id into v_new
    from itineraries
    where user_id = v_user and stolen_from_id = p_source_id
    order by created_at
    limit 1;
  end if;

  if v_new is null then
    -- The link is set by the itineraries_set_slug trigger: a copy is private,
    -- so it always gets a new random link of its own.
    insert into itineraries (
      user_id, title, description, start_date, end_date, location,
      cover_image_url, image_url, currency, theme, font, time, timezone,
      kind, date_tbd, is_public, stolen_from_id
    )
    values (
      v_user, v_src.title, v_src.description,
      least(v_src.start_date, v_src.end_date), greatest(v_src.start_date, v_src.end_date),
      v_src.location, v_src.cover_image_url, v_src.image_url, v_src.currency,
      v_src.theme, v_src.font, v_src.time, v_src.timezone,
      v_src.kind, coalesce(v_src.date_tbd, false), false, p_source_id
    )
    returning id into v_new;

    -- The plan itself. Booking references and links stay with the original.
    insert into activities (
      itinerary_id, user_id, title, description, location, start_time, end_time,
      type, cost, currency, order_index, day, image_url
    )
    select v_new, v_user, a.title, a.description, a.location, a.start_time, a.end_time,
           a.type, a.cost, a.currency, a.order_index, a.day, a.image_url
    from activities a
    where a.itinerary_id = p_source_id;
  end if;

  -- An account made in the last week with no recorded source came for this trip.
  update profiles
  set referred_by_event = p_source_id
  where id = v_user
    and referred_by_event is null
    and created_at > now() - interval '7 days';

  return v_new;
end;
$$;

REVOKE ALL ON FUNCTION public.steal_itinerary(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.steal_itinerary(uuid, boolean) TO authenticated;
