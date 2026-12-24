-- Story 92: public is preselected, but a plan with something private in it
-- starts private.
--
-- The rule itself runs in the app, on the last create step. This migration
-- does the two things only the database can:
--
-- 1. A stolen copy is an ordinary private plan (is_public true, not on
--    discover). Copies used to be made with is_public false, a third state
--    where the copy's own share link told friends "not shared yet".
-- 2. An owner switching a plan from public to private is recorded, and
--    admin_metrics() counts it, so the weekly report shows it.
--
-- No existing plan is changed and nothing is deleted. Copies made before this
-- keep their setting until their owner saves them.

-- ---------------------------------------------------------------------------
-- 1. steal_itinerary() as in 135; only is_public on the copy changes.
-- ---------------------------------------------------------------------------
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
      v_src.kind, coalesce(v_src.date_tbd, false), true, p_source_id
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

-- ---------------------------------------------------------------------------
-- 2. Public to private, by the owner.
-- ---------------------------------------------------------------------------
alter table public.growth_events drop constraint if exists growth_events_event_type_check;
alter table public.growth_events add constraint growth_events_event_type_check check (event_type in (
  'share_tapped', 'link_opened_logged_out', 'guest_rsvp',
  'trip_saved', 'trip_stolen', 'signup_referred', 'made_private'
));

create or replace function public.growth_on_made_private()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- An admin or a server job taking a plan down is not the owner's choice.
  if auth.uid() is not null and auth.uid() = new.user_id then
    insert into growth_events (event_type, itinerary_id, user_id)
    values ('made_private', new.id, new.user_id);
  end if;
  return null;
end;
$$;

revoke all on function public.growth_on_made_private() from public, anon, authenticated;

drop trigger if exists trg_growth_made_private on public.itineraries;
create trigger trg_growth_made_private
  after update of show_on_discover, is_public on public.itineraries
  for each row
  when (
    old.is_public and coalesce(old.show_on_discover, false)
    and not (new.is_public and coalesce(new.show_on_discover, false))
  )
  execute function public.growth_on_made_private();

-- admin_metrics() as in 129, plus 'plans_made_private'.
create or replace function public.admin_metrics(
  p_from timestamptz,
  p_to timestamptz,
  p_include_excluded boolean default false
)
returns table (metric text, value bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not is_admin(auth.uid()) then
    raise exception 'admins only' using errcode = '42501';
  end if;

  return query
  with
  counted_profiles as (
    select p.id, p.created_at from profiles p
    where p_include_excluded or not is_excluded_account(p.id)
  ),
  counted_plans as (
    select i.* from itineraries i
    where p_include_excluded or not is_excluded_account(i.user_id)
  ),
  events as (
    select e.* from growth_events e
    where e.created_at >= p_from and e.created_at < p_to
  )
  select 'signups'::text, (select count(*) from counted_profiles c where c.created_at >= p_from and c.created_at < p_to)
  union all
  select 'people_made_plan', (
    select count(distinct c.user_id) from counted_plans c
    where c.created_at >= p_from and c.created_at < p_to and c.stolen_from_id is null
  )
  union all
  select 'links_shared', (
    select count(*) from events e
    where e.event_type = 'share_tapped'
      and (p_include_excluded or e.user_id is null or not is_excluded_account(e.user_id))
  )
  union all
  select 'shared_link_opens', (
    select count(*) from events e
    where e.event_type = 'link_opened_logged_out'
      and e.via_share_link is not false
      and (p_include_excluded or not is_test_plan(e.itinerary_id))
  )
  union all
  select 'guest_answers', (
    select count(*) from events e
    where e.event_type = 'guest_rsvp'
      and (p_include_excluded or not is_test_plan(e.itinerary_id))
  )
  union all
  select 'steals', (
    select count(*) from events e
    where e.event_type = 'trip_stolen'
      and (p_include_excluded or e.user_id is null or not is_excluded_account(e.user_id))
  )
  union all
  select 'public_plans_added', (
    select count(*) from counted_plans c
    where c.created_at >= p_from and c.created_at < p_to
      and c.is_public and coalesce(c.show_on_discover, false)
  )
  union all
  select 'people_total', (select count(*) from counted_profiles c where c.created_at < p_to)
  union all
  select 'plans_total', (select count(*) from counted_plans c where c.created_at < p_to)
  union all
  select 'public_plans_total', (
    select count(*) from counted_plans c
    where c.created_at < p_to and c.is_public and coalesce(c.show_on_discover, false)
  )
  -- Story 92: owners who took their plan off discover. Once per plan.
  union all
  select 'plans_made_private', (
    select count(distinct e.itinerary_id) from events e
    where e.event_type = 'made_private'
      and (p_include_excluded or not is_excluded_account(e.user_id))
  )
  -- Story 68b: discover's two views.
  union all
  select d.metric, d.value from discover_view_metrics(p_from, p_to, p_include_excluded) d;
end;
$$;

revoke all on function public.admin_metrics(timestamptz, timestamptz, boolean) from public;
grant execute on function public.admin_metrics(timestamptz, timestamptz, boolean) to authenticated;
