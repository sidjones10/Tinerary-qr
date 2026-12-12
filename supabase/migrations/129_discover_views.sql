-- Story 68b: two ways to look at discover, "plans" and "photos".
--
-- 1. user_preferences.discover_view: the view a signed-in person last picked.
--    Empty until they pick one; signed-out visitors keep it on the device.
-- 2. log_discover_event() (story 67, migration 128) also takes the per-view
--    events: card_seen, card_opened, card_saved, view_switched. Steals use
--    story 67's discover_steal, with the view passed in p_view.
-- 3. discover_view_metrics(): per-view cards seen, opens, saves, steals, and
--    people who switch view and switch back, by the same rules as the rest of
--    admin_metrics() (test and staff accounts left out unless asked).
-- 4. admin_metrics() reports them, so the Monday report shows them.
--
-- Needs 128_discover_events.sql first. Nothing is deleted or changed for
-- existing rows.

-- ---------------------------------------------------------------------------
-- 1. The account setting
-- ---------------------------------------------------------------------------
alter table public.user_preferences add column if not exists discover_view text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'user_preferences_discover_view_check'
  ) then
    alter table public.user_preferences
      add constraint user_preferences_discover_view_check
      check (discover_view is null or discover_view in ('plans', 'photos'));
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. The events
-- ---------------------------------------------------------------------------
alter table public.discover_events drop constraint if exists discover_events_event_type_check;
alter table public.discover_events add constraint discover_events_event_type_check check (
  event_type in (
    'place_mode_entered', 'place_plan_viewed', 'discover_steal',
    'card_seen', 'card_opened', 'card_saved', 'view_switched'
  )
);

create index if not exists discover_events_view_idx on public.discover_events (event_type, view, created_at);

-- As in 128, plus the four story 68b events. Those need a view; all but
-- view_switched need a plan that is on discover. A card seen again in the
-- same view by the same person within half an hour is not a new one.
create or replace function public.log_discover_event(
  p_event_type text,
  p_itinerary_id uuid,
  p_visitor_id uuid default null,
  p_place_key text default null,
  p_view text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_place text := nullif(left(trim(lower(coalesce(p_place_key, ''))), 80), '');
  v_view text := case when p_view in ('plans', 'photos') then p_view end;
  v_who uuid := coalesce(auth.uid(), p_visitor_id);
begin
  if p_event_type not in (
    'place_mode_entered', 'place_plan_viewed', 'discover_steal',
    'card_seen', 'card_opened', 'card_saved', 'view_switched'
  ) then
    return;
  end if;

  -- Story 68b: a view switch is about the person, not a plan.
  if p_event_type = 'view_switched' then
    if v_view is null or v_who is null then
      return;
    end if;
    insert into discover_events (event_type, itinerary_id, user_id, visitor_id, place_key, view)
    values ('view_switched', null, v_user, case when v_user is null then p_visitor_id end, null, v_view);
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
  -- Story 68b: one "seen" per person per card per view per half hour.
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

  insert into discover_events (event_type, itinerary_id, user_id, visitor_id, place_key, view)
  values (p_event_type, p_itinerary_id, v_user, case when v_user is null then p_visitor_id end, v_place, v_view);
end;
$$;

revoke all on function public.log_discover_event(text, uuid, uuid, text, text) from public;
grant execute on function public.log_discover_event(text, uuid, uuid, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. The per-view figures. Half-open period [p_from, p_to).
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
    select e.event_type, e.view, e.itinerary_id, coalesce(e.user_id, e.visitor_id) as who
    from discover_events e
    where e.created_at >= p_from and e.created_at < p_to
      and e.view in ('plans', 'photos')
      and (p_include_excluded or e.user_id is null or not is_excluded_account(e.user_id))
  ),
  kinds(event_type, word) as (
    values ('card_seen', 'seen'), ('card_opened', 'opened'), ('card_saved', 'saved'), ('discover_steal', 'stolen')
  ),
  views(view) as (values ('plans'), ('photos')),
  switchers as (
    select who, count(*) as switches from events
    where event_type = 'view_switched' and who is not null
    group by who
  )
  select 'discover_' || k.word || '_' || v.view,
         (select count(*) from events e where e.event_type = k.event_type and e.view = v.view)
  from kinds k cross join views v
  union all
  select 'discover_view_switchers', (select count(*) from switchers)
  union all
  select 'discover_view_switched_back', (select count(*) from switchers where switches >= 2);
$$;

revoke all on function public.discover_view_metrics(timestamptz, timestamptz, boolean) from public;
-- Supabase grants execute on new functions to anon and authenticated directly,
-- so revoking from public alone leaves them open. Only admin_metrics() calls this.
revoke execute on function public.discover_view_metrics(timestamptz, timestamptz, boolean) from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. admin_metrics() as in 119, plus the rows above.
-- ---------------------------------------------------------------------------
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
  -- Story 68b: discover's two views.
  union all
  select d.metric, d.value from discover_view_metrics(p_from, p_to, p_include_excluded) d;
end;
$$;


revoke all on function public.admin_metrics(timestamptz, timestamptz, boolean) from public;
grant execute on function public.admin_metrics(timestamptz, timestamptz, boolean) to authenticated;
