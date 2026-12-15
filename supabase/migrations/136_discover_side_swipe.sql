-- Story 107: a sideways swipe on a discover card enters its place, then
-- opens the plan. Sid wants to know how people get into place mode (a swipe,
-- the → key, the "more [place] plans" button, the place name, the chip) and
-- how many plan opens come from the last swipe.
--
-- 1. discover_events gets a `source` column: how a place_mode_entered or a
--    card_opened happened. Older rows keep null.
-- 2. log_discover_event() takes p_source. It replaces the six-argument
--    version (migration 134), which is dropped so calls are never ambiguous.
--    Every argument after the first two keeps its default, so calls that
--    don't send p_source work as before.
-- 3. discover_view_metrics() adds: place mode entered by each source, and
--    plans opened by a swipe. Same signature, so admin_metrics() picks them up.
--
-- Needs 134 first. Nothing is deleted.

alter table public.discover_events add column if not exists source text;
alter table public.discover_events drop constraint if exists discover_events_source_check;
alter table public.discover_events add constraint discover_events_source_check
  check (source is null or source in ('swipe', 'key', 'button', 'place_name', 'chip'));

drop function if exists public.log_discover_event(text, uuid, uuid, text, text, uuid);

create or replace function public.log_discover_event(
  p_event_type text,
  p_itinerary_id uuid,
  p_visitor_id uuid default null,
  p_place_key text default null,
  p_view text default null,
  p_visit_id uuid default null,
  p_source text default null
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
  v_source text := case
    when p_event_type in ('place_mode_entered', 'card_opened')
     and p_source in ('swipe', 'key', 'button', 'place_name', 'chip') then p_source
  end;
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

  insert into discover_events (event_type, itinerary_id, user_id, visitor_id, place_key, view, visit_id, source)
  values (p_event_type, p_itinerary_id, v_user, case when v_user is null then p_visitor_id end, v_place, v_view, p_visit_id, v_source);
end;
$$;

revoke all on function public.log_discover_event(text, uuid, uuid, text, text, uuid, text) from public;
grant execute on function public.log_discover_event(text, uuid, uuid, text, text, uuid, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. The figures. Same as 134, plus how place mode was entered and plans
--    opened by a swipe.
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
  with all_events as (
    select e.event_type, e.view, e.visit_id, e.source
    from discover_events e
    where e.created_at >= p_from and e.created_at < p_to
      and (p_include_excluded or e.user_id is null or not is_excluded_account(e.user_id))
  ),
  events as (
    select * from all_events where view in ('standard', 'full')
  ),
  kinds(event_type, word) as (
    values ('card_seen', 'seen'), ('card_opened', 'opened'), ('card_saved', 'saved'), ('discover_steal', 'stolen')
  ),
  views(view) as (values ('standard'), ('full')),
  sources(source) as (values ('swipe'), ('key'), ('button'), ('place_name'), ('chip'))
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
  select 'discover_visits_entered_full', (select count(distinct e.visit_id) from events e where e.event_type = 'full_screen_entered')
  union all
  select 'discover_place_by_' || s.source,
         (select count(*) from all_events e where e.event_type = 'place_mode_entered' and e.source = s.source)
  from sources s
  union all
  select 'discover_opened_by_swipe', (select count(*) from events e where e.event_type = 'card_opened' and e.source = 'swipe');
$$;

revoke all on function public.discover_view_metrics(timestamptz, timestamptz, boolean) from public;
revoke execute on function public.discover_view_metrics(timestamptz, timestamptz, boolean) from anon, authenticated;
