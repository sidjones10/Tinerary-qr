-- Story 103: what "steal this" copies, and who may steal a private plan.
--
-- A private plan (not on discover) shows its street addresses, notes and
-- who's in to anyone holding the link. Stealing it keeps the plan itself and
-- leaves everything personal behind:
--
--   kept:    title, dates, kind, look (theme, font), currency, time zone, and
--            every stop's title, times, day, order, type and cost;
--   dropped: street addresses (the plan's place and each stop keep the area
--            only, stop_area() from story 63), notes (plan and stops), photos
--            (stop photos, and on a private plan the cover), guest names and
--            expenses (never copied: they live in their own tables).
--
-- Stealing from a plan on discover already copied only what the public view
-- shows; the copy rule above is the same for both, so it stays that way.
--
-- The owner of a private plan can switch off "let people with the link steal
-- this" (itineraries.allow_link_steal, on by default). Plans on discover can
-- always be stolen.
--
-- Nothing existing is changed or deleted: only copies made from now on.

alter table public.itineraries
  add column if not exists allow_link_steal boolean not null default true;

comment on column public.itineraries.allow_link_steal is
  'Story 103: on a private plan (not on discover), people with the link may steal it. On by default.';

create or replace function public.steal_itinerary(p_source_id uuid, p_again boolean default false)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_src itineraries%rowtype;
  v_listed boolean;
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

  v_listed := coalesce(v_src.show_on_discover, false);

  if not v_listed and not coalesce(v_src.allow_link_steal, true) then
    raise exception 'The owner turned off stealing for this plan.'
      using errcode = '42501', hint = 'steal_off';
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
      v_user, v_src.title, null,
      least(v_src.start_date, v_src.end_date), greatest(v_src.start_date, v_src.end_date),
      stop_area(v_src.location),
      case when v_listed then v_src.cover_image_url end,
      case when v_listed then v_src.image_url end,
      v_src.currency, v_src.theme, v_src.font, v_src.time, v_src.timezone,
      v_src.kind, coalesce(v_src.date_tbd, false), false, p_source_id
    )
    returning id into v_new;

    -- The stops: no note, no photo, the area instead of the street address.
    -- Booking references and links stay with the original.
    insert into activities (
      itinerary_id, user_id, title, description, location, start_time, end_time,
      type, cost, currency, order_index, day, image_url
    )
    select v_new, v_user, a.title, null, stop_area(a.location), a.start_time, a.end_time,
           a.type, a.cost, a.currency, a.order_index, a.day, null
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

revoke all on function public.steal_itinerary(uuid, boolean) from public;
grant execute on function public.steal_itinerary(uuid, boolean) to authenticated;
