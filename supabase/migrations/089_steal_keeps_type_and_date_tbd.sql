-- A stolen trip keeps what kind of thing it is and whether its date is still
-- to be decided. Story 12's copy predates those two columns (story 14), so a
-- stolen trip opened as a single event dated today.

create or replace function public.steal_itinerary(p_source_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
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

  select id into v_new
  from itineraries
  where user_id = v_user and stolen_from_id = p_source_id
  order by created_at
  limit 1;

  if v_new is null then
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
