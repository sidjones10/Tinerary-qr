-- Story 114: how often "send to the group chat" is tapped, on home and on a plan.
--
-- One new event, 'group_chat_tapped', with where the button was. It holds the
-- plan (none when home sends no plan) and the same account and device ids the
-- other events hold; never the message, which the person may have edited.
--
-- Nothing existing is changed or deleted. The site works without this; the
-- two figures read 0 until it is applied.

alter table public.growth_events add column if not exists surface text;

alter table public.growth_events drop constraint if exists growth_events_event_type_check;
alter table public.growth_events add constraint growth_events_event_type_check check (event_type in (
  'share_tapped', 'link_opened_logged_out', 'guest_rsvp',
  'trip_saved', 'trip_stolen', 'signup_referred',
  'steal_tapped', 'steal_finished',
  'group_chat_tapped'
));

create or replace function public.log_group_chat_tap(
  p_surface text,
  p_itinerary_id uuid default null,
  p_visitor_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_surface is null or p_surface not in ('home', 'plan page') then
    return;
  end if;
  -- Home is the signed-in home, where picking a plan is optional.
  if p_surface = 'home' and auth.uid() is null then
    return;
  end if;
  if p_surface = 'plan page' and p_itinerary_id is null then
    return;
  end if;
  -- A plan anyone with its link can open, or the person's own.
  if p_itinerary_id is not null
    and not itinerary_is_shareable(p_itinerary_id)
    and not exists (select 1 from itineraries i where i.id = p_itinerary_id and i.user_id = auth.uid())
  then
    return;
  end if;

  insert into growth_events (event_type, surface, itinerary_id, user_id, visitor_id)
  values ('group_chat_tapped', p_surface, p_itinerary_id, auth.uid(), p_visitor_id);
end;
$$;

revoke all on function public.log_group_chat_tap(text, uuid, uuid) from public;
grant execute on function public.log_group_chat_tap(text, uuid, uuid) to anon, authenticated;

-- admin_metrics() as in 140, plus the two group chat figures.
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
  -- Story 94: signed out, from tapping "steal" to finishing its one screen.
  union all
  select 'steal_taps', (
    select count(*) from events e
    where e.event_type = 'steal_tapped'
      and (p_include_excluded or not is_test_plan(e.itinerary_id))
  )
  union all
  select 'steal_screens_finished', (
    select count(*) from events e
    where e.event_type = 'steal_finished'
      and (p_include_excluded or not is_test_plan(e.itinerary_id))
  )
  -- Story 114: "send to the group chat", by where the button was.
  union all
  select 'group_chat_home', (
    select count(*) from events e
    where e.event_type = 'group_chat_tapped' and e.surface = 'home'
      and (p_include_excluded or e.user_id is null or not is_excluded_account(e.user_id))
      and (p_include_excluded or e.itinerary_id is null or not is_test_plan(e.itinerary_id))
  )
  union all
  select 'group_chat_plan_page', (
    select count(*) from events e
    where e.event_type = 'group_chat_tapped' and e.surface = 'plan page'
      and (p_include_excluded or e.user_id is null or not is_excluded_account(e.user_id))
      and (p_include_excluded or not is_test_plan(e.itinerary_id))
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
  -- Story 68b: discover's two views.
  union all
  select d.metric, d.value from discover_view_metrics(p_from, p_to, p_include_excluded) d;
end;
$$;

revoke all on function public.admin_metrics(timestamptz, timestamptz, boolean) from public;
grant execute on function public.admin_metrics(timestamptz, timestamptz, boolean) to authenticated;
