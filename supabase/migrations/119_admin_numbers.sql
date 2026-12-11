-- Story 80: numbers that agree, and a Monday report.
--
-- Every admin number is counted here, in one place, so the dashboard, the
-- weekly report, the growth page and analytics show the same figures.
-- Test and staff accounts are left out unless the admin asks for them.
--
-- 1. profiles.is_test_account, set for the QA addresses (@tinerary.invalid).
-- 2. growth_events.via_share_link: was a logged-out open from the shared link?
-- 3. admin_metrics(from, to, include_excluded): the definitions.
-- 4. admin_weekly_report(weeks, include_excluded): Monday–Sunday weeks,
--    America/Chicago.
-- 5. admin_people_plan_counts(ids): plans per person, all and public.
-- 6. admin_excluded_account_ids() and admin_set_test_account().
-- 7. email_logs: put back "bounced" where a later "delayed" report replaced it.
--
-- Nothing is deleted.

-- ---------------------------------------------------------------------------
-- 1. Test accounts
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists is_test_account boolean not null default false;

update public.profiles
set is_test_account = true
where not is_test_account
  and lower(coalesce(email, '')) like '%@tinerary.invalid';

-- Only an admin (or the server) can change the flag. Kept apart from
-- guard_profile_privileged_columns so that function is not rewritten here.
create or replace function public.guard_profile_test_flag()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated') and not is_admin(auth.uid()) then
    new.is_test_account := old.is_test_account;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_profile_test_flag on public.profiles;
create trigger trg_guard_profile_test_flag
  before update on public.profiles
  for each row execute function public.guard_profile_test_flag();

-- True when this account is left out of the numbers: a test account or staff.
create or replace function public.is_excluded_account(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.is_test_account or coalesce(p.is_admin, false) or p.role = 'admin'
    from profiles p where p.id = p_user
  ), false);
$$;

-- True when the plan belongs to a test account (not staff: Sid's own plans
-- reach real friends, so their opens and answers are real).
create or replace function public.is_test_plan(p_itinerary uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.is_test_account
    from itineraries i join profiles p on p.id = i.user_id
    where i.id = p_itinerary
  ), false);
$$;

-- ---------------------------------------------------------------------------
-- 2. Was a logged-out open from the plan's shared link (story 83's ?share=1)?
--    null = recorded before this column existed.
-- ---------------------------------------------------------------------------
alter table public.growth_events add column if not exists via_share_link boolean;

drop function if exists public.log_growth_event(text, uuid, uuid);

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
  if p_event_type not in ('share_tapped', 'link_opened_logged_out') then
    return;
  end if;
  if p_event_type = 'link_opened_logged_out' and auth.uid() is not null then
    return;
  end if;
  if not itinerary_is_shareable(p_itinerary_id) then
    return;
  end if;
  -- One open per device per trip per half hour, so a refresh is not a new open.
  if p_event_type = 'link_opened_logged_out' and p_visitor_id is not null and exists (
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

-- ---------------------------------------------------------------------------
-- 3. The definitions. Half-open period [p_from, p_to). Pass '-infinity' and
--    'infinity' for all time. Admins only.
--    The plain-words definitions shown on the pages are in lib/admin-metrics.ts.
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
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Weekly report: Monday to Sunday in Sid's time zone. Returns the current
--    (partial) week and the p_weeks full weeks before it, newest first.
-- ---------------------------------------------------------------------------
create or replace function public.admin_weekly_report(
  p_weeks integer default 2,
  p_include_excluded boolean default false,
  p_now timestamptz default now()
)
returns table (week_start date, metric text, value bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  this_monday date := date_trunc('week', p_now at time zone 'America/Chicago')::date;
  w integer;
  monday date;
begin
  if not is_admin(auth.uid()) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  for w in 0 .. greatest(least(coalesce(p_weeks, 2), 52), 1) loop
    monday := this_monday - (7 * w);
    return query
      select monday, m.metric, m.value
      from admin_metrics(
        (monday::timestamp) at time zone 'America/Chicago',
        ((monday + 7)::timestamp) at time zone 'America/Chicago',
        p_include_excluded
      ) m;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Plans per person, by the same definitions: every plan, and public
--    (public and listed on discover, which is what their profile shows).
-- ---------------------------------------------------------------------------
create or replace function public.admin_people_plan_counts(p_user_ids uuid[])
returns table (user_id uuid, plans bigint, public_plans bigint, is_excluded boolean)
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
    select u.id,
           (select count(*) from itineraries i where i.user_id = u.id),
           (select count(*) from itineraries i where i.user_id = u.id and i.is_public and coalesce(i.show_on_discover, false)),
           is_excluded_account(u.id)
    from unnest(p_user_ids) as u(id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Who is left out, and marking an account as test.
-- ---------------------------------------------------------------------------
create or replace function public.admin_excluded_accounts()
returns table (user_id uuid, name text, username text, reason text)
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
    select p.id, p.name, p.username,
           case when p.is_test_account then 'test' else 'staff' end
    from profiles p
    where p.is_test_account or coalesce(p.is_admin, false) or p.role = 'admin'
    order by 4, p.username;
end;
$$;

create or replace function public.admin_set_test_account(p_user uuid, p_is_test boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  before boolean;
begin
  if not is_admin(auth.uid()) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  select is_test_account into before from profiles where id = p_user;
  if not found then
    raise exception 'no such account' using errcode = 'P0002';
  end if;
  update profiles set is_test_account = p_is_test where id = p_user;
  insert into admin_audit_logs (actor_id, action, target_id, metadata)
  values (auth.uid(), 'test_account_set', p_user::text,
          jsonb_build_object('before', before, 'after', p_is_test));
end;
$$;

revoke all on function public.is_excluded_account(uuid) from public;
revoke all on function public.is_test_plan(uuid) from public;
revoke all on function public.admin_metrics(timestamptz, timestamptz, boolean) from public;
revoke all on function public.admin_weekly_report(integer, boolean, timestamptz) from public;
revoke all on function public.admin_people_plan_counts(uuid[]) from public;
revoke all on function public.admin_excluded_accounts() from public;
revoke all on function public.admin_set_test_account(uuid, boolean) from public;
grant execute on function public.admin_metrics(timestamptz, timestamptz, boolean) to authenticated;
grant execute on function public.admin_weekly_report(integer, boolean, timestamptz) to authenticated;
grant execute on function public.admin_people_plan_counts(uuid[]) to authenticated;
grant execute on function public.admin_excluded_accounts() to authenticated;
grant execute on function public.admin_set_test_account(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- The growth page's per-trip table counts opens by the same rule.
-- ---------------------------------------------------------------------------
create or replace function public.growth_by_trip()
returns table (
  itinerary_id uuid, title text, shares bigint, opens bigint,
  opens_per_share numeric, guest_rsvps bigint, saves bigint, steals bigint, referred_signups bigint
)
language sql
stable
security definer
set search_path = public
as $$
  with e as (
    select * from growth_events
    where event_type <> 'link_opened_logged_out' or via_share_link is not false
  )
  select
    e.itinerary_id,
    i.title,
    count(*) filter (where e.event_type = 'share_tapped'),
    count(*) filter (where e.event_type = 'link_opened_logged_out'),
    case when count(*) filter (where e.event_type = 'share_tapped') = 0 then null
         else round(count(*) filter (where e.event_type = 'link_opened_logged_out')::numeric
                    / count(*) filter (where e.event_type = 'share_tapped'), 2) end,
    count(*) filter (where e.event_type = 'guest_rsvp'),
    count(*) filter (where e.event_type = 'trip_saved'),
    count(*) filter (where e.event_type = 'trip_stolen'),
    count(*) filter (where e.event_type = 'signup_referred')
  from e
  left join itineraries i on i.id = e.itinerary_id
  where is_admin(auth.uid()) and e.itinerary_id is not null
  group by e.itinerary_id, i.title
  order by 4 desc, 3 desc;
$$;

-- ---------------------------------------------------------------------------
-- 7. A "delivery delayed" webhook used to overwrite "bounced". bounced_at
--    kept the truth; put the status back.
-- ---------------------------------------------------------------------------
update public.email_logs
set status = 'bounced'
where bounced_at is not null and status <> 'bounced';
