-- Story 119: what opens first.
--
-- 1. user_preferences.open_on: "open on: discover / my plans". Null is the
--    default rule (the next plan if there is one, else full-screen discover).
-- 2. my_opening(): the plan the app opens on, the setting, and the places of
--    the person's own plans (the browser works out their city from those).
-- 3. log_app_open(): one count each time the app opens, by first screen, and
--    four weekly figures.
--
-- Nothing existing is changed or deleted. Until this is applied the app opens
-- on home, as before.

alter table public.user_preferences add column if not exists open_on text;
alter table public.user_preferences drop constraint if exists user_preferences_open_on_check;
alter table public.user_preferences add constraint user_preferences_open_on_check
  check (open_on is null or open_on in ('discover', 'plans'));

-- ---------------------------------------------------------------------------
-- 2. Where the app opens
-- ---------------------------------------------------------------------------

-- Always one row for a signed-in person. A plan counts when they own it,
-- co-host it, or said they're in or maybe (home_plans), and are still on it
-- (plan_role). The soonest one that isn't over wins; one with no date counts
-- for 14 days after it or one of its stops was last changed.
create or replace function public.my_opening(p_today date default current_date)
returns table (open_on text, plan_id uuid, plan_slug text, event_places text[], trip_places text[])
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select i.id, i.slug, i.updated_at, i.created_at, nullif(btrim(i.location), '') as place,
           case when coalesce(i.date_tbd, false) then null else i.start_date::date end as starts,
           greatest(i.start_date::date, i.end_date::date) as ends,
           coalesce(i.kind, case when i.end_date is null or i.end_date = i.start_date then 'event' else 'trip' end) as kind
    from home_plans() h
    join itineraries i on i.id = h.id
    where h.is_owner or ((h.cohost or h.my_answer in ('going', 'maybe')) and plan_role(i.id) in ('owner', 'group'))
  ),
  upcoming as (
    select m.id, m.slug, m.starts, greatest(m.updated_at, (select max(a.updated_at) from activities a where a.itinerary_id = m.id)) as edited
    from mine m
    where m.starts is null or m.ends >= p_today
  ),
  chosen as (
    select u.id, u.slug from upcoming u
    where u.starts is not null or u.edited > now() - interval '14 days'
    order by u.starts nulls last, u.edited desc, u.id
    limit 1
  )
  select
    (select p.open_on from user_preferences p where p.user_id = auth.uid() limit 1),
    c.id,
    c.slug,
    coalesce((select array_agg(m.place order by m.created_at desc) from mine m where m.place is not null and m.kind = 'event'), '{}'),
    coalesce((select array_agg(m.place order by m.created_at desc) from mine m where m.place is not null and m.kind <> 'event'), '{}')
  from (select 1) one left join chosen c on true
  where auth.uid() is not null;
$$;
revoke all on function public.my_opening(date) from public, anon;
grant execute on function public.my_opening(date) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Opens by first screen
-- ---------------------------------------------------------------------------

alter table public.growth_events drop constraint if exists growth_events_event_type_check;
alter table public.growth_events add constraint growth_events_event_type_check check (event_type in (
  'share_tapped', 'link_opened_logged_out', 'guest_rsvp',
  'trip_saved', 'trip_stolen', 'signup_referred',
  'steal_tapped', 'steal_finished',
  'group_chat_tapped',
  'app_opened'
));

-- Signed out the first screen is always the homepage; signed in it never is.
-- Which plan it opened on isn't kept. One per person per half hour.
create or replace function public.log_app_open(p_screen text, p_visitor_id uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if p_screen is null or p_screen not in ('homepage', 'discover', 'plan', 'my plans') then
    return;
  end if;
  if (v_user is null) <> (p_screen = 'homepage') or (v_user is null and p_visitor_id is null) then
    return;
  end if;
  if exists (
    select 1 from growth_events e
    where e.event_type = 'app_opened' and e.created_at > now() - interval '30 minutes'
      and case when v_user is not null then e.user_id = v_user else e.user_id is null and e.visitor_id = p_visitor_id end
  ) then
    return;
  end if;
  insert into growth_events (event_type, surface, user_id, visitor_id)
  values ('app_opened', p_screen, v_user, case when v_user is null then p_visitor_id end);
end;
$$;
revoke all on function public.log_app_open(text, uuid) from public;
grant execute on function public.log_app_open(text, uuid) to anon, authenticated;

create or replace function public.app_open_metrics(p_from timestamptz, p_to timestamptz, p_include_excluded boolean default false)
returns table (metric text, value bigint)
language sql
stable
security definer
set search_path = public
as $$
  select 'opens_' || replace(s.screen, ' ', '_'), (
    select count(*) from growth_events e
    where e.event_type = 'app_opened' and e.surface = s.screen
      and e.created_at >= p_from and e.created_at < p_to
      and (p_include_excluded or e.user_id is null or not is_excluded_account(e.user_id))
  )
  from (values ('homepage'), ('discover'), ('plan'), ('my plans')) s(screen);
$$;
-- Read only through admin_metrics(), which checks for an admin.
revoke all on function public.app_open_metrics(timestamptz, timestamptz, boolean) from public, anon, authenticated;

do $$
declare
  def text;
  was text;
begin
  select pg_get_functiondef(p.oid) into def from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = 'admin_metrics';
  if def like '%app_open_metrics(%' then
    return;
  end if;
  was := def;
  def := regexp_replace(def, '(select d\.metric, d\.value from discover_view_metrics\()',
    E'select o.metric, o.value from app_open_metrics(p_from, p_to, p_include_excluded) o\n  union all\n  \\1');
  if def = was then raise exception 'admin_metrics() is not as expected'; end if;
  execute def;
end $$;
