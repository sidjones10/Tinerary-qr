-- Story 101: discover's full-screen mode replaces story 68b's plans / photos
-- views. The views are now "standard" and "full".
--
-- 1. user_preferences.discover_view also takes 'standard' and 'full' (the
--    old values stay allowed; the site reads them as standard).
-- 2. discover_events gets a visit id (one device's time on discover, ended by
--    half an hour away), the two new views, and two new events:
--    visit_started (once per visit, in the view it opened in) and
--    full_screen_entered (once per visit).
-- 3. log_discover_event() takes p_visit_id. It replaces the five-argument
--    version, which is dropped so calls are never ambiguous.
-- 4. discover_view_metrics() (called by admin_metrics(), unchanged) reports
--    per view: visits, plans seen, opens, saves, steals; and discover visits
--    and visits that entered full screen. The weekly report divides by visits.
--
-- Needs 128 and 129 first. Nothing is deleted; existing rows keep their
-- 'plans' / 'photos' views and simply stop being reported.

-- ---------------------------------------------------------------------------
-- 1. The account setting
-- ---------------------------------------------------------------------------
alter table public.user_preferences drop constraint if exists user_preferences_discover_view_check;
alter table public.user_preferences
  add constraint user_preferences_discover_view_check
  check (discover_view is null or discover_view in ('plans', 'photos', 'standard', 'full'));

-- ---------------------------------------------------------------------------
-- 2. The events
-- ---------------------------------------------------------------------------
alter table public.discover_events add column if not exists visit_id uuid;

alter table public.discover_events drop constraint if exists discover_events_view_check;
alter table public.discover_events add constraint discover_events_view_check
  check (view is null or view in ('plans', 'photos', 'standard', 'full'));

alter table public.discover_events drop constraint if exists discover_events_event_type_check;
alter table public.discover_events add constraint discover_events_event_type_check check (
  event_type in (
    'place_mode_entered', 'place_plan_viewed', 'discover_steal',
    'card_seen', 'card_opened', 'card_saved', 'view_switched',
    'visit_started', 'full_screen_entered'
  )
);

create index if not exists discover_events_visit_idx on public.discover_events (visit_id, event_type) where visit_id is not null;

-- ---------------------------------------------------------------------------
-- 3. Logging
-- ---------------------------------------------------------------------------
drop function if exists public.log_discover_event(text, uuid, uuid, text, text);

create or replace function public.log_discover_event(
  p_event_type text,
  p_itinerary_id uuid,
  p_visitor_id uuid default null,
  p_place_key text default null,
  p_view text default null,
  p_visit_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_place text := nullif(left(trim(lower(coalesce(p_place_key, ''))), 80), '');
  v_view text := case when p_view in ('standard', 'full') then p_view end;
  v_who uuid := coalesce(auth.uid(), p_visitor_id);
begin
  if p_event_type not in (
    'place_mode_entered', 'place_plan_viewed', 'discover_steal',
    'card_seen', 'card_opened', 'card_saved',
    'visit_started', 'full_screen_entered'
  ) then
    return;
  end if;

  -- Story 101: a visit starting, or a visit entering full screen. About the
  -- person, not a plan; one of each per visit.
  if p_event_type in ('visit_started', 'full_screen_entered') then
    if p_visit_id is null or v_view is null then
      return;
    end if;
    if exists (
      select 1 from discover_events e
      where e.visit_id = p_visit_id and e.event_type = p_event_type
    ) then
      return;
    end if;
    insert into discover_events (event_type, itinerary_id, user_id, visitor_id, place_key, view, visit_id)
    values (p_event_type, null, v_user, case when v_user is null then p_visitor_id end, null, v_view, p_visit_id);
    return;
  end if;

  if p_event_type in ('card_seen', 'card_opened', 'card_saved') and v_view is null then
    return;
  end if;
  if p_event_type in ('place_mode_entered', 'place_plan_viewed') and v_place is null then
    return;
  end if;
  -- Only plans that are on discover.
  if not exists (
    select 1 from itineraries i
    where i.id = p_itinerary_id
      and i.is_public
      and coalesce(i.show_on_discover, true)
      and not coalesce(i.hidden_from_discover, false)
  ) then
    return;
  end if;
  -- A steal counts only when this person really has a fresh copy of the plan.
  if p_event_type = 'discover_steal' and (
    v_user is null or not exists (
      select 1 from itineraries c
      where c.user_id = v_user
        and c.stolen_from_id = p_itinerary_id
        and c.created_at > now() - interval '30 minutes'
    ) or exists (
      select 1 from discover_events e
      where e.event_type = 'discover_steal' and e.user_id = v_user and e.itinerary_id = p_itinerary_id
        and e.created_at > now() - interval '30 minutes'
    )
  ) then
    return;
  end if;
  -- A plan seen again in the same place within half an hour is not a new view.
  if p_event_type = 'place_plan_viewed' and exists (
    select 1 from discover_events e
    where e.event_type = 'place_plan_viewed'
      and e.itinerary_id = p_itinerary_id
      and e.place_key = v_place
      and coalesce(e.user_id, e.visitor_id) = v_who
      and e.created_at > now() - interval '30 minutes'
  ) then
    return;
  end if;
  -- One "seen" per person per plan per view per half hour.
  if p_event_type = 'card_seen' and (v_who is null or exists (
    select 1 from discover_events e
    where e.event_type = 'card_seen'
      and e.itinerary_id = p_itinerary_id
      and e.view = v_view
      and coalesce(e.user_id, e.visitor_id) = v_who
      and e.created_at > now() - interval '30 minutes'
  )) then
    return;
  end if;

  insert into discover_events (event_type, itinerary_id, user_id, visitor_id, place_key, view, visit_id)
  values (p_event_type, p_itinerary_id, v_user, case when v_user is null then p_visitor_id end, v_place, v_view, p_visit_id);
end;
$$;

revoke all on function public.log_discover_event(text, uuid, uuid, text, text, uuid) from public;
grant execute on function public.log_discover_event(text, uuid, uuid, text, text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. The per-view figures. Half-open period [p_from, p_to). Same signature as
--    129, so admin_metrics() picks them up as it is.
-- ---------------------------------------------------------------------------
create or replace function public.discover_view_metrics(
  p_from timestamptz,
  p_to timestamptz,
  p_include_excluded boolean default false
)
returns table (metric text, value bigint)
language sql
stable
security definer
set search_path = public
as $$
  with events as (
    select e.event_type, e.view, e.visit_id
    from discover_events e
    where e.created_at >= p_from and e.created_at < p_to
      and e.view in ('standard', 'full')
      and (p_include_excluded or e.user_id is null or not is_excluded_account(e.user_id))
  ),
  kinds(event_type, word) as (
    values ('card_seen', 'seen'), ('card_opened', 'opened'), ('card_saved', 'saved'), ('discover_steal', 'stolen')
  ),
  views(view) as (values ('standard'), ('full'))
  select 'discover_' || k.word || '_' || v.view,
         (select count(*) from events e where e.event_type = k.event_type and e.view = v.view)
  from kinds k cross join views v
  union all
  select 'discover_visits_' || v.view,
         (select count(distinct e.visit_id) from events e where e.event_type = 'card_seen' and e.view = v.view)
  from views v
  union all
  select 'discover_visits', (select count(distinct e.visit_id) from events e where e.event_type = 'visit_started')
  union all
  select 'discover_visits_entered_full', (select count(distinct e.visit_id) from events e where e.event_type = 'full_screen_entered');
$$;

revoke all on function public.discover_view_metrics(timestamptz, timestamptz, boolean) from public;
-- Supabase grants execute on new functions to anon and authenticated directly,
-- so revoking from public alone leaves them open. Only admin_metrics() calls this.
revoke execute on function public.discover_view_metrics(timestamptz, timestamptz, boolean) from anon, authenticated;
