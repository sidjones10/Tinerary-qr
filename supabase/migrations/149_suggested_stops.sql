-- Story 116: suggested stops, from other people's public plans.
--
-- 1. suggested_stops(): the stops of the plans asked for, as far as they are
--    on discover right now and aren't the caller's own. Only what the public
--    view shows: name, area (never a street address), which day, the day of
--    the week and the time of day. No note, cost, photo, guest or date. A plan
--    that goes private, is hidden or is deleted stops answering at once.
-- 2. stop_sources: which plan an added stop came from. In a table of its own
--    that no visitor can read, because activities is publicly readable and
--    the plan it came from may go private later.
-- 3. log_suggested_stops() and three weekly figures.
--
-- Nothing existing is changed or deleted. Until this is applied the panel
-- isn't shown.

-- ---------------------------------------------------------------------------
-- 1. The stops
-- ---------------------------------------------------------------------------

-- "19:30" where the plan is. Null without a time or a saved zone, and for a
-- time nobody typed (older rows were stamped with the second they were saved).
create or replace function public.stop_clock(p_at timestamptz, p_zone text)
returns text
language plpgsql
stable
set search_path = public
as $$
begin
  if p_at is null or nullif(btrim(p_zone), '') is null or extract(second from p_at) <> 0 then
    return null;
  end if;
  return to_char(p_at at time zone p_zone, 'HH24:MI');
exception when others then
  return null;
end;
$$;
grant execute on function public.stop_clock(timestamptz, text) to anon, authenticated;

-- Runs as the caller, so the read rules on plans and stops apply too.
create or replace function public.suggested_stops(p_ids uuid[])
returns table (plan_id uuid, title text, area text, day_number integer, weekday integer, clock text)
language sql
stable
set search_path = public
as $$
  with plans as (
    select i.id, i.timezone, array_position(p_ids, i.id) as place_in_list,
           case when coalesce(i.date_tbd, false) then null else left(i.start_date::text, 10)::date end as starts,
           coalesce(i.kind, case when i.end_date is null or i.end_date = i.start_date then 'event' else 'trip' end) as kind
    from itineraries i
    where i.id = any (p_ids[1:200])
      and i.is_public
      and i.show_on_discover
      and not coalesce(i.hidden_from_discover, false)
      and not coalesce(i.is_template, false)
      and discover_title_listable(i.title, i.location)
      and i.user_id is distinct from auth.uid()
  ),
  stops as (
    select p.*, a.title, a.location, a.start_time, a.order_index, a.id as stop_id,
           nullif(substring(a.day from '^\s*[Dd][Aa][Yy]\s*(\d{1,3})\s*$'), '')::int as day_no
    from plans p
    join activities a on a.itinerary_id = p.id
    where nullif(btrim(a.title), '') is not null
  )
  select s.id, btrim(s.title), stop_area(s.location), nullif(s.day_no, 0),
         case
           when s.starts is null then null
           when s.kind = 'event' then extract(dow from s.starts)::int
           when s.day_no >= 1 then extract(dow from s.starts + (s.day_no - 1))::int
         end,
         stop_clock(s.start_time, s.timezone)
  from stops s
  order by s.place_in_list, s.day_no nulls first, s.order_index nulls last, s.stop_id
  limit 2000;
$$;
revoke all on function public.suggested_stops(uuid[]) from public;
grant execute on function public.suggested_stops(uuid[]) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Which plan it came from
-- ---------------------------------------------------------------------------

create table if not exists public.stop_sources (
  activity_id uuid primary key
    references public.activities(id) on delete cascade
    -- Filled from a BEFORE INSERT trigger on activities, so checked at commit.
    deferrable initially deferred,
  itinerary_id uuid not null references public.itineraries(id) on delete cascade,
  from_itinerary_id uuid not null references public.itineraries(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists stop_sources_itinerary on public.stop_sources (itinerary_id);
create index if not exists stop_sources_from on public.stop_sources (from_itinerary_id);
alter table public.stop_sources enable row level security;
revoke all on public.stop_sources from public, anon, authenticated;
grant all on public.stop_sources to service_role;

-- How a new stop says where it came from. Always empty once it is saved.
alter table public.activities add column if not exists suggested_from uuid;

-- A source that is no longer on discover, is the person's own, or never was a
-- plan is dropped; the stop itself is always saved.
create or replace function public.keep_stop_source()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.suggested_from is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    insert into stop_sources (activity_id, itinerary_id, from_itinerary_id)
    select new.id, new.itinerary_id, i.id
    from itineraries i
    where i.id = new.suggested_from
      and i.id <> new.itinerary_id
      and i.is_public and i.show_on_discover and not coalesce(i.hidden_from_discover, false)
      and i.user_id is distinct from auth.uid()
    on conflict (activity_id) do nothing;
  end if;
  new.suggested_from := null;
  return new;
end;
$$;
revoke all on function public.keep_stop_source() from public, anon, authenticated;
drop trigger if exists activities_keep_stop_source on public.activities;
create trigger activities_keep_stop_source
  before insert or update of suggested_from on public.activities
  for each row execute function public.keep_stop_source();

-- ---------------------------------------------------------------------------
-- 3. Shown, added, and plans saved with one
-- ---------------------------------------------------------------------------

alter table public.growth_events drop constraint if exists growth_events_event_type_check;
alter table public.growth_events add constraint growth_events_event_type_check check (event_type in (
  'share_tapped', 'link_opened_logged_out', 'guest_rsvp',
  'trip_saved', 'trip_stolen', 'signup_referred',
  'steal_tapped', 'steal_finished',
  'group_chat_tapped',
  'app_opened',
  'suggestions_shown', 'suggestion_added'
));

-- "shown" is once per person per half hour. "added" keeps the plan the stop
-- came from. Neither keeps the stop or the place.
create or replace function public.log_suggested_stops(p_event text, p_from uuid default null, p_visitor_id uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if p_event is null or p_event not in ('shown', 'added') or (v_user is null and p_visitor_id is null) then
    return;
  end if;
  if p_event = 'shown' then
    if exists (
      select 1 from growth_events e
      where e.event_type = 'suggestions_shown' and e.created_at > now() - interval '30 minutes'
        and case when v_user is not null then e.user_id = v_user else e.user_id is null and e.visitor_id = p_visitor_id end
    ) then
      return;
    end if;
    insert into growth_events (event_type, user_id, visitor_id)
    values ('suggestions_shown', v_user, case when v_user is null then p_visitor_id end);
    return;
  end if;
  insert into growth_events (event_type, itinerary_id, user_id, visitor_id)
  select 'suggestion_added', i.id, v_user, case when v_user is null then p_visitor_id end
  from itineraries i
  where i.id = p_from and i.is_public and i.show_on_discover;
end;
$$;
revoke all on function public.log_suggested_stops(text, uuid, uuid) from public;
grant execute on function public.log_suggested_stops(text, uuid, uuid) to anon, authenticated;

create or replace function public.suggested_stop_metrics(p_from timestamptz, p_to timestamptz, p_include_excluded boolean default false)
returns table (metric text, value bigint)
language sql
stable
security definer
set search_path = public
as $$
  select m.name, (
    select count(*) from growth_events e
    where e.event_type = m.event and e.created_at >= p_from and e.created_at < p_to
      and (p_include_excluded or e.user_id is null or not is_excluded_account(e.user_id))
  )
  from (values ('suggestions_shown', 'suggestions_shown'), ('suggestions_added', 'suggestion_added')) m(name, event)
  union all
  select 'plans_with_suggestion', (
    select count(distinct s.itinerary_id) from stop_sources s
    join itineraries i on i.id = s.itinerary_id
    where s.created_at >= p_from and s.created_at < p_to
      and (p_include_excluded or not is_excluded_account(i.user_id))
  );
$$;
-- Read only through admin_metrics(), which checks for an admin.
revoke all on function public.suggested_stop_metrics(timestamptz, timestamptz, boolean) from public, anon, authenticated;

do $$
declare
  def text;
  was text;
begin
  select pg_get_functiondef(p.oid) into def from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = 'admin_metrics';
  if def like '%suggested_stop_metrics(%' then
    return;
  end if;
  was := def;
  def := regexp_replace(def, '(select d\.metric, d\.value from discover_view_metrics\()',
    E'select g.metric, g.value from suggested_stop_metrics(p_from, p_to, p_include_excluded) g\n  union all\n  \\1');
  if def = was then raise exception 'admin_metrics() is not as expected'; end if;
  execute def;
end $$;
