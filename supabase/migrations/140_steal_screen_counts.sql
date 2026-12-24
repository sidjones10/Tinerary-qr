-- Story 94: how many people who tap "steal" signed out finish its one screen.
--
-- 'steal_tapped' comes from the browser through log_growth_event().
-- 'steal_finished' is written by the site's server once the email and date of
-- birth are accepted. admin_metrics() counts both, so the weekly report shows
-- the drop-off. Neither row holds the email, the date or who it was.
--
-- Nothing existing is changed or deleted. The site works without this; the
-- two figures read 0 until it is applied.

alter table public.growth_events drop constraint if exists growth_events_event_type_check;
alter table public.growth_events add constraint growth_events_event_type_check check (event_type in (
  'share_tapped', 'link_opened_logged_out', 'guest_rsvp',
  'trip_saved', 'trip_stolen', 'signup_referred',
  'steal_tapped', 'steal_finished'
));

-- log_growth_event() as in 119, plus 'steal_tapped' (signed out only).
create or replace function public.log_growth_event(
  p_event_type text,
  p_itinerary_id uuid,
  p_visitor_id uuid default null,
  p_via_share_link boolean default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_event_type not in ('share_tapped', 'link_opened_logged_out', 'steal_tapped') then
    return;
  end if;
  if p_event_type in ('link_opened_logged_out', 'steal_tapped') and auth.uid() is not null then
    return;
  end if;
  if not itinerary_is_shareable(p_itinerary_id) then
    return;
  end if;
  -- One open or steal tap per device per trip per half hour, so a refresh is not a new open.
  if p_event_type in ('link_opened_logged_out', 'steal_tapped') and p_visitor_id is not null and exists (
    select 1 from growth_events e
    where e.event_type = p_event_type
      and e.itinerary_id = p_itinerary_id
      and e.visitor_id = p_visitor_id
      and e.created_at > now() - interval '30 minutes'
  ) then
    return;
  end if;

  insert into growth_events (event_type, itinerary_id, user_id, visitor_id, via_share_link)
  values (
    p_event_type, p_itinerary_id, auth.uid(), p_visitor_id,
    case when p_event_type = 'link_opened_logged_out' then coalesce(p_via_share_link, false) end
  );
end;
$$;

revoke all on function public.log_growth_event(text, uuid, uuid, boolean) from public;
grant execute on function public.log_growth_event(text, uuid, uuid, boolean) to anon, authenticated;

-- admin_metrics() as in 129, plus the two steal screen figures.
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
