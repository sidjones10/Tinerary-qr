-- Story 118, part 1: co-hosts.
--
-- A co-host is a signed-in account the owner picked. They add stops, change
-- stops, reorder them, and delete the ones they added. Nothing else.
--
-- The role already existed: itinerary_attendees.role = 'admin'. Until now the
-- database treated it as a second owner (dates, public/private, removing
-- guests, removing any stop, adding people). This narrows it to stops, and
-- gives the owner a way to pick and remove co-hosts, by account or by email.
--
-- Nothing is deleted. The co-hosts there are today stay co-hosts.

-- ---------------------------------------------------------------------------
-- 1. New columns and tables
-- ---------------------------------------------------------------------------

-- True for someone who is on the list only because they are a co-host, so
-- they aren't counted as "in", and removing them leaves no guest behind.
alter table public.itinerary_attendees
  add column if not exists only_cohost boolean not null default false;

-- Who added each stop and who last changed it. Kept apart from activities,
-- which anyone can read on a public plan: this is for people on the plan.
-- A stop with no row was added by the plan's owner.
create table if not exists public.stop_credits (
  activity_id uuid primary key references public.activities(id) on delete cascade,
  itinerary_id uuid not null references public.itineraries(id) on delete cascade,
  added_by uuid references public.profiles(id) on delete set null,
  edited_by uuid references public.profiles(id) on delete set null,
  edited_at timestamptz
);
create index if not exists stop_credits_itinerary on public.stop_credits (itinerary_id);
alter table public.stop_credits enable row level security;
revoke all on public.stop_credits from public, anon, authenticated;
grant select on public.stop_credits to authenticated;
grant all on public.stop_credits to service_role;
drop policy if exists "On the plan sees who added a stop" on public.stop_credits;
create policy "On the plan sees who added a stop" on public.stop_credits
  for select to authenticated
  using (sees_plan_details(itinerary_id, null, null));

-- Co-hosts picked by email. The row waits until someone signs in with that
-- address, having shown it is theirs.
create table if not exists public.cohost_invites (
  id uuid primary key default gen_random_uuid(),
  itinerary_id uuid not null references public.itineraries(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  invited_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  cancelled_at timestamptz
);
create unique index if not exists cohost_invites_waiting
  on public.cohost_invites (itinerary_id, email) where claimed_at is null and cancelled_at is null;
create index if not exists cohost_invites_email
  on public.cohost_invites (email) where claimed_at is null and cancelled_at is null;
alter table public.cohost_invites enable row level security;
-- No policies: read and written only by the functions below.
revoke all on public.cohost_invites from public, anon, authenticated;
grant all on public.cohost_invites to service_role;

-- ---------------------------------------------------------------------------
-- 2. A co-host is not an owner
-- ---------------------------------------------------------------------------

create or replace function public.plan_owner_is_me(p_itinerary_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1 from itineraries i where i.id = p_itinerary_id and i.user_id = auth.uid()
  );
$$;

create or replace function public.plan_role(p_itinerary_id uuid, p_guest_token uuid default null, p_share_token text default null)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_trip itineraries%rowtype;
  v_inv record;
  v_guest record;
  v_share boolean;
begin
  select * into v_trip from itineraries where id = p_itinerary_id;
  if not found then
    return null;
  end if;

  if auth.uid() is not null and v_trip.user_id = auth.uid() then
    return 'owner';
  end if;

  -- Story 118: a co-host is on the plan like its people. What more they may do
  -- (the stops) is asked for by name, with is_itinerary_cohost().
  if auth.uid() is not null and is_itinerary_cohost(v_trip.id, auth.uid()) then
    return 'group';
  end if;

  if plan_removed(v_trip.id, p_guest_token) then
    return case when itinerary_is_shareable(v_trip.id) or trip_share_ok(v_trip.id, p_share_token) then 'visitor' end;
  end if;

  v_share := trip_share_ok(v_trip.id, p_share_token);

  -- A signed-in person's own invitation or answer.
  if auth.uid() is not null then
    select * into v_inv from plan_invitation(v_trip.id);
    if found then
      if v_inv.status = 'declined' or v_inv.held then
        return 'visitor';
      end if;
      return 'group';
    end if;
    -- Added to the plan before invitations existed (no invitation row).
    if not coalesce(v_trip.show_on_discover, false) and exists (
      select 1 from itinerary_attendees a
      where a.itinerary_id = v_trip.id and a.user_id = auth.uid()
        and not exists (select 1 from itinerary_invitations v where v.itinerary_id = v_trip.id and v.invitee_id = auth.uid())
    ) then
      return 'group';
    end if;
  end if;

  -- A guest's answer from this device.
  if p_guest_token is not null then
    select g.response, g.held, g.joined_via into v_guest
    from guest_rsvps g
    where g.itinerary_id = v_trip.id and g.guest_token = p_guest_token
      and answer_counts(g.joined_via, v_trip.show_on_discover);
    if found then
      if v_guest.response = 'no' or v_guest.held then
        return 'visitor';
      end if;
      return 'group';
    end if;
  end if;

  -- The share link was the invitation, unless the owner asks first.
  if v_share then
    return case when v_trip.ask_before_details then 'visitor' else 'group' end;
  end if;

  return case when itinerary_is_shareable(v_trip.id) then 'visitor' end;
end;
$$;

create or replace function public.plan_access(p_itinerary_id uuid, p_guest_token uuid default null, p_share_token text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text := plan_role(p_itinerary_id, p_guest_token, p_share_token);
  v_listed boolean;
  v_held boolean := false;
  v_answered boolean := false;
  v_share boolean := trip_share_ok(p_itinerary_id, p_share_token);
  v_removed boolean := plan_removed(p_itinerary_id, p_guest_token);
begin
  if v_role is null then
    return null;
  end if;
  select coalesce(show_on_discover, false) into v_listed from itineraries where id = p_itinerary_id;

  if auth.uid() is not null then
    select coalesce(bool_or(i.held), false), count(*) > 0 into v_held, v_answered from plan_invitation(p_itinerary_id) i;
  elsif p_guest_token is not null then
    select coalesce(bool_or(g.held), false), count(*) > 0 into v_held, v_answered
    from guest_rsvps g
    where g.itinerary_id = p_itinerary_id and g.guest_token = p_guest_token
      and answer_counts(g.joined_via, v_listed);
  end if;

  return jsonb_build_object(
    'role', v_role,
    'on_plan', v_role in ('owner', 'group'),
    'can_answer', v_role <> 'owner' and not v_removed and (v_share or v_answered),
    'held', v_held,
    -- Story 118: may add and change stops.
    'cohost', v_role <> 'owner' and auth.uid() is not null and is_itinerary_cohost(p_itinerary_id, auth.uid())
  );
end;
$$;

create or replace function public.trip_whos_in(p_itinerary_id uuid, p_guest_token uuid default null, p_share_token text default null)
returns table(first_name text, response text, is_you boolean)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with trip as (
    select i.id, i.user_id, coalesce(i.show_on_discover, false) as listed,
           plan_role(i.id, p_guest_token, p_share_token) as role,
           trip_share_ok(i.id, p_share_token) as by_link
    from itineraries i
    where i.id = p_itinerary_id
  ),
  account_answers as (
    select v.invitee_id as user_id,
           case v.status when 'accepted' then 'going' when 'tentative' then 'maybe' else 'no' end as response,
           v.updated_at as answered_at,
           v.held
    from itinerary_invitations v
    join trip t on t.id = v.itinerary_id
    where v.status in ('accepted', 'tentative', 'declined')
      and v.invitee_id is not null
      and v.invitee_id <> t.user_id
      and v.removed_at is null
      and answer_counts(v.joined_via, t.listed)
    union all
    select a.user_id, 'going', a.joined_at, false
    from itinerary_attendees a
    join trip t on t.id = a.itinerary_id
    where a.user_id <> t.user_id
      and not t.listed
      -- Story 118: a co-host who hasn't answered is not counted as in.
      and not a.only_cohost
      and not exists (
        select 1 from itinerary_invitations v
        where v.itinerary_id = a.itinerary_id and v.invitee_id = a.user_id
      )
  ),
  everyone as (
    select
      -- First word of the display name; never an email address.
      split_part(split_part(btrim(coalesce(nullif(btrim(p.name), ''), p.username, 'someone')), '@', 1), ' ', 1) as first_name,
      aa.response,
      coalesce(aa.user_id = auth.uid(), false) as is_you,
      aa.answered_at,
      aa.held
    from account_answers aa
    left join profiles p on p.id = aa.user_id
    union all
    select g.first_name, g.response, (p_guest_token is not null and g.guest_token = p_guest_token), g.created_at, g.held
    from guest_rsvps g
    join trip t on t.id = g.itinerary_id
    where answer_counts(g.joined_via, t.listed)
  )
  select case
           when t.role = 'owner' or e.is_you then e.first_name
           -- On the plan and answered "i'm in" or "maybe" (and not waiting for the owner's ok).
           when t.role = 'group' and exists (
             select 1 from everyone y where y.is_you and y.response in ('going', 'maybe') and not y.held
           ) then e.first_name
           else ''
         end,
         e.response, e.is_you
  from everyone e
  cross join trip t
  where t.role is not null
    and (t.role in ('owner', 'group') or t.by_link or exists (select 1 from everyone y where y.is_you))
    and (not e.held or t.role = 'owner' or e.is_you)
  order by e.answered_at nulls last;
$function$;

-- Taking someone off the plan ends their co-hosting too.
create or replace function public.trip_answer_remove(p_kind text, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trip uuid;
  v_user uuid;
  v_moved integer := 0;
begin
  if p_kind = 'guest' then
    select itinerary_id into v_trip from guest_rsvps where id = p_id;
    if v_trip is null or plan_role(v_trip, null, null) is distinct from 'owner' then
      return false;
    end if;
    with gone as (
      delete from guest_rsvps g where g.id = p_id
      returning g.id, g.itinerary_id, g.guest_token, g.first_name, g.response, g.created_at, g.updated_at
    )
    insert into guest_rsvps_removed (id, itinerary_id, guest_token, first_name, response, created_at, updated_at, removed_by)
    select gone.id, gone.itinerary_id, gone.guest_token, gone.first_name, gone.response, gone.created_at, gone.updated_at, auth.uid()
    from gone
    on conflict (id) do nothing;
    get diagnostics v_moved = row_count;
    return v_moved > 0;
  elsif p_kind = 'account' then
    select itinerary_id, invitee_id into v_trip, v_user from itinerary_invitations where id = p_id;
    if v_trip is null or plan_role(v_trip, null, null) is distinct from 'owner' then
      return false;
    end if;
    update itinerary_invitations set removed_at = now() where id = p_id and removed_at is null;
    get diagnostics v_moved = row_count;
    delete from itinerary_attendees
     where itinerary_id = v_trip and user_id = v_user and role in ('member', 'admin');
    return v_moved > 0;
  end if;
  return false;
end;
$$;

-- Title, dates, public or private: the owner's own policies stay.
drop policy if exists "Owners and cohosts can update itineraries" on public.itineraries;

-- The plan's own note belongs to the plan, not to a stop.
drop policy if exists "owners and cohosts manage plan notes" on public.plan_notes;
drop policy if exists "owners manage plan notes" on public.plan_notes;
create policy "owners manage plan notes" on public.plan_notes
  for all to authenticated
  using (plan_owner_is_me(itinerary_id))
  with check (plan_owner_is_me(itinerary_id));

-- Adding people, and so picking co-hosts, is the owner's.
drop policy if exists "Owners and cohosts can add attendees" on public.itinerary_attendees;
drop policy if exists "Owners can add attendees" on public.itinerary_attendees;
create policy "Owners can add attendees" on public.itinerary_attendees
  for insert to authenticated
  with check (plan_owner_is_me(itinerary_id));

-- ---------------------------------------------------------------------------
-- 3. Stops: what a co-host can write
-- ---------------------------------------------------------------------------

create or replace function public.stop_added_by_me(p_activity_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1 from stop_credits c where c.activity_id = p_activity_id and c.added_by = auth.uid()
  );
$$;
revoke all on function public.stop_added_by_me(uuid) from public, anon;
grant execute on function public.stop_added_by_me(uuid) to authenticated;

-- The owner's own delete policies stay. A co-host deletes what they added.
drop policy if exists "Owners and cohosts can delete activities" on public.activities;
drop policy if exists "Cohosts can delete stops they added" on public.activities;
create policy "Cohosts can delete stops they added" on public.activities
  for delete to authenticated
  using (is_itinerary_cohost(itinerary_id, auth.uid()) and stop_added_by_me(id));

-- Through a co-host's hands only the title, note, address, day, time and order
-- change. user_id stays the plan's owner: it is public on a public plan, and
-- the stop must outlive the co-host's account.
create or replace function public.cohost_stop_limits()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_new activities%rowtype;
begin
  if auth.uid() is null then
    return new;
  end if;
  select user_id into v_owner from itineraries
   where id = case when tg_op = 'UPDATE' then old.itinerary_id else new.itinerary_id end;
  if v_owner is null or v_owner = auth.uid() then
    return new;
  end if;
  if not is_itinerary_cohost(case when tg_op = 'UPDATE' then old.itinerary_id else new.itinerary_id end, auth.uid()) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.user_id := v_owner;
    return new;
  end if;
  v_new := old;
  v_new.title := new.title;
  v_new.description := new.description;
  v_new.location := new.location;
  v_new.day := new.day;
  v_new.start_time := new.start_time;
  v_new.order_index := new.order_index;
  return v_new;
end;
$$;
revoke all on function public.cohost_stop_limits() from public, anon, authenticated;

-- Runs before activities_keep_stop_address and _note (triggers run by name).
drop trigger if exists activities_cohost_limits on public.activities;
create trigger activities_cohost_limits
  before insert or update on public.activities
  for each row execute function public.cohost_stop_limits();

-- Who added it, who last changed it. Moving a stop up or down because
-- another one moved is not a change to it.
create or replace function public.keep_stop_credit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not exists (select 1 from profiles where id = auth.uid()) then
    return null;
  end if;
  if tg_op = 'INSERT' then
    insert into stop_credits (activity_id, itinerary_id, added_by)
    values (new.id, new.itinerary_id, auth.uid())
    on conflict (activity_id) do nothing;
  elsif (new.title, new.location, new.day, new.start_time) is distinct from (old.title, old.location, old.day, old.start_time) then
    insert into stop_credits (activity_id, itinerary_id, added_by, edited_by, edited_at)
    values (new.id, new.itinerary_id, new.user_id, auth.uid(), now())
    on conflict (activity_id) do update set edited_by = excluded.edited_by, edited_at = excluded.edited_at;
  end if;
  return null;
end;
$$;
revoke all on function public.keep_stop_credit() from public, anon, authenticated;
drop trigger if exists activities_keep_stop_credit on public.activities;
create trigger activities_keep_stop_credit
  after insert or update on public.activities
  for each row execute function public.keep_stop_credit();

-- The note and the exact address live in their own tables.
create or replace function public.keep_stop_detail_credit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stop uuid := case when tg_op = 'DELETE' then old.activity_id else new.activity_id end;
begin
  if auth.uid() is null or not exists (select 1 from profiles where id = auth.uid()) then
    return null;
  end if;
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'updated_at') = (to_jsonb(old) - 'updated_at') then
    return null;
  end if;
  -- Nothing while a stop is being made (it isn't there yet) or deleted.
  insert into stop_credits (activity_id, itinerary_id, added_by, edited_by, edited_at)
  select a.id, a.itinerary_id, a.user_id, auth.uid(), now() from activities a where a.id = v_stop
  on conflict (activity_id) do update set edited_by = excluded.edited_by, edited_at = excluded.edited_at;
  return null;
end;
$$;
revoke all on function public.keep_stop_detail_credit() from public, anon, authenticated;
drop trigger if exists stop_notes_keep_credit on public.stop_notes;
create trigger stop_notes_keep_credit
  after insert or update or delete on public.stop_notes
  for each row execute function public.keep_stop_detail_credit();
drop trigger if exists stop_addresses_keep_credit on public.stop_addresses;
create trigger stop_addresses_keep_credit
  after insert or update or delete on public.stop_addresses
  for each row execute function public.keep_stop_detail_credit();

-- ---------------------------------------------------------------------------
-- 4. Picking and removing co-hosts (the owner only)
-- ---------------------------------------------------------------------------

-- The people with an account who are on the plan and could be picked.
-- Someone who gave just a first name has no account, so is not here.
create or replace function public.cohost_people(p_itinerary_id uuid)
returns table (user_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select distinct u.user_id
  from itineraries i
  cross join lateral (
    select a.user_id from itinerary_attendees a where a.itinerary_id = i.id
    union
    select v.invitee_id from itinerary_invitations v
     where v.itinerary_id = i.id and v.invitee_id is not null
       and v.status in ('accepted', 'tentative', 'pending')
       and not v.held and answer_counts(v.joined_via, i.show_on_discover)
  ) u
  where i.id = p_itinerary_id
    and u.user_id <> i.user_id
    and not is_itinerary_cohost(i.id, u.user_id)
    and not exists (
      select 1 from itinerary_invitations v
      where v.itinerary_id = i.id and v.invitee_id = u.user_id and (v.removed_at is not null or v.status = 'declined')
    );
$$;
revoke all on function public.cohost_people(uuid) from public, anon, authenticated;

-- What the owner's list shows. Null for anyone else.
create or replace function public.plan_cohosts(p_itinerary_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'cohosts', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'first_name', trip_first_name(a.user_id), 'username', p.username) order by a.joined_at, a.user_id)
      from itinerary_attendees a left join profiles p on p.id = a.user_id
      where a.itinerary_id = p_itinerary_id and a.role = 'admin'), '[]'::jsonb),
    'waiting', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'email', c.email) order by c.created_at, c.id)
      from cohost_invites c
      where c.itinerary_id = p_itinerary_id and c.claimed_at is null and c.cancelled_at is null), '[]'::jsonb),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', c.user_id, 'first_name', trip_first_name(c.user_id), 'username', p.username) order by trip_first_name(c.user_id), c.user_id)
      from cohost_people(p_itinerary_id) c left join profiles p on p.id = c.user_id), '[]'::jsonb)
  )
  where plan_owner_is_me(p_itinerary_id);
$$;
revoke all on function public.plan_cohosts(uuid) from public, anon;
grant execute on function public.plan_cohosts(uuid) to authenticated;

create or replace function public.make_cohost(p_itinerary_id uuid, p_user_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  insert into itinerary_attendees as a (itinerary_id, user_id, role, joined_at, only_cohost)
  values (p_itinerary_id, p_user_id, 'admin', now(), true)
  on conflict (itinerary_id, user_id) do update set role = 'admin' where a.role = 'member';
$$;
revoke all on function public.make_cohost(uuid, uuid) from public, anon, authenticated;

create or replace function public.cohost_add(p_itinerary_id uuid, p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not plan_owner_is_me(p_itinerary_id)
     or not exists (select 1 from cohost_people(p_itinerary_id) c where c.user_id = p_user_id) then
    return false;
  end if;
  perform make_cohost(p_itinerary_id, p_user_id);
  return true;
end;
$$;
revoke all on function public.cohost_add(uuid, uuid) from public, anon;
grant execute on function public.cohost_add(uuid, uuid) to authenticated;

-- Ends their editing at once. Their stops stay. Someone who is also a guest
-- stays a guest.
create or replace function public.cohost_remove(p_itinerary_id uuid, p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_only boolean;
  v_guest boolean;
begin
  if not plan_owner_is_me(p_itinerary_id) then
    return false;
  end if;
  select only_cohost into v_only from itinerary_attendees
   where itinerary_id = p_itinerary_id and user_id = p_user_id and role = 'admin';
  if not found then
    return false;
  end if;
  -- Their own answer decides; without one, whether they were on the list before.
  select bool_or(status = 'accepted' and removed_at is null) into v_guest
    from itinerary_invitations where itinerary_id = p_itinerary_id and invitee_id = p_user_id;
  if coalesce(v_guest, not v_only) then
    update itinerary_attendees set role = 'member', only_cohost = false
     where itinerary_id = p_itinerary_id and user_id = p_user_id;
  else
    delete from itinerary_attendees where itinerary_id = p_itinerary_id and user_id = p_user_id and role = 'admin';
  end if;
  return true;
end;
$$;
revoke all on function public.cohost_remove(uuid, uuid) from public, anon;
grant execute on function public.cohost_remove(uuid, uuid) to authenticated;

-- By email. The answer never says whether the address has an account.
create or replace function public.cohost_invite(p_itinerary_id uuid, p_email text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_id uuid;
begin
  if not plan_owner_is_me(p_itinerary_id) then
    raise exception 'only the owner can pick co-hosts' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'not an email address' using errcode = '22023', hint = 'email';
  end if;
  if exists (select 1 from auth.users u where u.id = auth.uid() and lower(u.email) = v_email) then
    raise exception 'that is your own address' using errcode = '22023', hint = 'own';
  end if;
  select id into v_id from cohost_invites
   where itinerary_id = p_itinerary_id and email = v_email and claimed_at is null and cancelled_at is null;
  if found then
    return v_id;
  end if;
  if (select count(*) from cohost_invites where itinerary_id = p_itinerary_id and claimed_at is null and cancelled_at is null) >= 20 then
    raise exception 'too many waiting' using errcode = '22023', hint = 'full';
  end if;
  insert into cohost_invites (itinerary_id, email, invited_by) values (p_itinerary_id, v_email, auth.uid()) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.cohost_invite(uuid, text) from public, anon;
grant execute on function public.cohost_invite(uuid, text) to authenticated;

create or replace function public.cohost_invite_cancel(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  update cohost_invites set cancelled_at = now()
   where id = p_id and claimed_at is null and cancelled_at is null and plan_owner_is_me(itinerary_id);
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$$;
revoke all on function public.cohost_invite_cancel(uuid) from public, anon;
grant execute on function public.cohost_invite_cancel(uuid) to authenticated;

-- Run when someone signed in opens a plan or home. Only an address they have
-- shown is theirs counts (an account made from a typed address is marked
-- email_unverified until a link sent there is opened).
create or replace function public.cohost_invites_claim()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_row record;
  v_n integer := 0;
begin
  select lower(u.email) into v_email from auth.users u
   where u.id = auth.uid() and u.email_confirmed_at is not null
     and coalesce(u.raw_app_meta_data->>'email_unverified', '') <> 'true';
  if v_email is null then
    return 0;
  end if;
  for v_row in
    update cohost_invites set claimed_at = now()
     where email = v_email and claimed_at is null and cancelled_at is null
    returning itinerary_id
  loop
    if not plan_owner_is_me(v_row.itinerary_id) then
      perform make_cohost(v_row.itinerary_id, auth.uid());
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.cohost_invites_claim() from public, anon;
grant execute on function public.cohost_invites_claim() to authenticated;
