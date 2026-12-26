-- Story 118, part 2: who added a stop, "co-hosting" on home, two weekly counts.
--
-- Nothing is deleted. The site works before or after this is applied.

-- ---------------------------------------------------------------------------
-- 1. "added by maya", "edited by jordan"
-- ---------------------------------------------------------------------------

-- One row for each stop with something to say. added_by when it wasn't the
-- owner, for people on the plan. edited_by only for the owner, when someone
-- else changed it last (and not just the person who added it). First names,
-- and like every name on a plan (137) only once someone has answered: having
-- the link isn't enough, and the public view gets no rows.
create or replace function public.plan_stop_credits(p_itinerary_id uuid, p_guest_token uuid default null, p_share_token text default null)
returns table (activity_id uuid, added_by text, edited_by text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text := plan_role(p_itinerary_id, p_guest_token, p_share_token);
  v_owner uuid;
begin
  if v_role is null or v_role not in ('owner', 'group') then
    return;
  end if;
  if v_role = 'group'
     and not (auth.uid() is not null and is_itinerary_cohost(p_itinerary_id, auth.uid()))
     and not exists (
       select 1 from trip_whos_in(p_itinerary_id, p_guest_token, p_share_token) w
       where w.is_you and w.response in ('going', 'maybe')
     ) then
    return;
  end if;
  select i.user_id into v_owner from itineraries i where i.id = p_itinerary_id;
  return query
    select n.id, n.added, n.edited
    from (
      select c.activity_id as id,
             case when c.added_by <> v_owner then trip_first_name(c.added_by) end as added,
             case when v_role = 'owner' and c.edited_by <> v_owner and c.edited_by is distinct from c.added_by
               then trip_first_name(c.edited_by) end as edited
      from stop_credits c
      where c.itinerary_id = p_itinerary_id
    ) n
    where n.added is not null or n.edited is not null;
end;
$$;
revoke all on function public.plan_stop_credits(uuid, uuid, text) from public;
grant execute on function public.plan_stop_credits(uuid, uuid, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. home_plans(): which plans they co-host
-- ---------------------------------------------------------------------------

-- One new column, cohost. Someone who is on the list only as a co-host
-- hasn't said they're in, and isn't counted as in. The rest of the function
-- stays as it is live, so it is changed in place rather than written again.
do $$
declare
  def text;
  was text;
begin
  select pg_get_functiondef(p.oid) into def from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = 'home_plans';
  if def like '%cohost boolean%' then
    return;
  end if;

  was := def;
  def := regexp_replace(def, 'created_at timestamp with time zone\)', 'created_at timestamp with time zone, cohost boolean)');
  if def = was then raise exception 'home_plans(): its columns are not as expected'; end if;

  was := def;
  def := regexp_replace(def, 'i\.created_at(\s+from picked k)', E'i.created_at,\n    not k.is_owner and is_itinerary_cohost(i.id, auth.uid())\\1');
  if def = was then raise exception 'home_plans(): its last column is not as expected'; end if;

  was := def;
  def := regexp_replace(def, 'select a\.itinerary_id, false, ''going'', 2', 'select a.itinerary_id, false, case when not a.only_cohost then ''going'' end, 2');
  if def = was then raise exception 'home_plans(): the answer is not as expected'; end if;

  was := def;
  def := regexp_replace(def, '(where a\.user_id <> i\.user_id)(\s+and a\.user_id <> auth\.uid\(\))', '\1 and not a.only_cohost\2');
  if def = was then raise exception 'home_plans(): who is in is not as expected'; end if;

  drop function public.home_plans();
  execute def;
end $$;
revoke all on function public.home_plans() from public, anon;
grant execute on function public.home_plans() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. The weekly counts
-- ---------------------------------------------------------------------------

-- When someone became a co-host. Null for everyone else.
alter table public.itinerary_attendees add column if not exists cohost_since timestamptz;
update public.itinerary_attendees a set cohost_since = coalesce(a.joined_at, now())
  from public.itineraries i
 where i.id = a.itinerary_id and a.user_id <> i.user_id and a.role = 'admin' and a.cohost_since is null;

create or replace function public.keep_cohost_since()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.role is distinct from 'admin' then
    new.cohost_since := null;
  elsif tg_op = 'INSERT' or old.role is distinct from 'admin' then
    new.cohost_since := now();
  end if;
  return new;
end;
$$;
drop trigger if exists itinerary_attendees_cohost_since on public.itinerary_attendees;
create trigger itinerary_attendees_cohost_since
  before insert or update of role on public.itinerary_attendees
  for each row execute function public.keep_cohost_since();

create or replace function public.cohost_metrics(p_from timestamptz, p_to timestamptz, p_include_excluded boolean default false)
returns table (metric text, value bigint)
language sql
stable
security definer
set search_path = public
as $$
  with plans as (
    select i.id, i.user_id from itineraries i
    where p_include_excluded or not (is_excluded_account(i.user_id) or is_test_plan(i.id))
  )
  select 'plans_with_cohost'::text, (
    select count(distinct a.itinerary_id) from itinerary_attendees a join plans p on p.id = a.itinerary_id
    where a.role = 'admin' and a.user_id <> p.user_id and a.cohost_since < p_to
  )
  union all
  select 'cohost_stops', (
    select count(*) from stop_credits c join plans p on p.id = c.itinerary_id join activities s on s.id = c.activity_id
    where c.added_by <> p.user_id and s.created_at >= p_from and s.created_at < p_to
  );
$$;
-- Read only through admin_metrics(), which checks for an admin.
revoke all on function public.cohost_metrics(timestamptz, timestamptz, boolean) from public, anon, authenticated;

do $$
declare
  def text;
  was text;
begin
  select pg_get_functiondef(p.oid) into def from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = 'admin_metrics';
  if def like '%cohost_metrics(%' then
    return;
  end if;
  was := def;
  def := regexp_replace(def, '(select d\.metric, d\.value from discover_view_metrics\()',
    E'select h.metric, h.value from cohost_metrics(p_from, p_to, p_include_excluded) h\n  union all\n  \\1');
  if def = was then raise exception 'admin_metrics() is not as expected'; end if;
  execute def;
end $$;
