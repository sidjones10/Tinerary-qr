-- Story 120: one person, one answer.
--
-- 1. Someone who answered with just a first name, then signs in on the same
--    device: their guest answer becomes their account's answer, with the time
--    it was given. my_answers_settle() does it, given the device's token.
-- 2. A co-host who takes up an invite by email is in, as of that moment,
--    unless they had already answered.
-- 3. The owner's "same name" note also covers a guest and an account.
-- 4. A weekly count of guest answers taken over by accounts.
--
-- A guest's row leaves guest_rsvps and is kept, as given, in
-- guest_rsvps_adopted. Nothing a person typed is lost.
--
-- Apply this before the site change in the same pull request: the site then
-- calls my_answers_settle(). The older cohost_invites_claim() keeps working.

-- ---------------------------------------------------------------------------
-- 1. The record of each answer taken over
-- ---------------------------------------------------------------------------

create table if not exists public.guest_rsvps_adopted (
  id uuid primary key, -- the guest answer's own id
  itinerary_id uuid not null references public.itineraries(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  first_name text not null,
  response text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  adopted_at timestamptz not null default now()
);
create index if not exists guest_rsvps_adopted_person on public.guest_rsvps_adopted (itinerary_id, user_id);
create index if not exists guest_rsvps_adopted_at on public.guest_rsvps_adopted (adopted_at);
alter table public.guest_rsvps_adopted enable row level security;
-- No policies: read and written only by the functions below.
revoke all on public.guest_rsvps_adopted from public, anon, authenticated;
grant all on public.guest_rsvps_adopted to service_role;

-- What a person is called on one plan: the first word of their name, else the
-- first name they typed when they answered this plan as a guest. That typed
-- name is used on this plan only; it never reaches their profile.
create or replace function public.plan_person_name(p_itinerary_id uuid, p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select nullif(split_part(split_part(btrim(p.name), '@', 1), ' ', 1), '') from profiles p where p.id = p_user_id),
    (select a.first_name from guest_rsvps_adopted a
      where a.itinerary_id = p_itinerary_id and a.user_id = p_user_id order by a.updated_at desc limit 1),
    (select nullif(split_part(split_part(btrim(p.username), '@', 1), ' ', 1), '') from profiles p where p.id = p_user_id),
    'someone'
  );
$$;
revoke all on function public.plan_person_name(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. A guest's answers become the account's
-- ---------------------------------------------------------------------------

-- Every answer this device gave, on any plan. When the account had answered
-- the same plan too, whichever answer is newer stands. Left alone:
--   * answers on the person's own plans (an owner doesn't answer their own;
--     likely a friend using their phone);
--   * plans whose owner removed this account;
--   * answers that don't count (given before story 91 on a listed plan),
--     unless the account's own does.
create or replace function public.adopt_guest_answers(p_user_id uuid, p_guest_token uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  g record;
  v itinerary_invitations%rowtype;
  v_has boolean;
  v_counts boolean;
  v_guest_counts boolean;
  v_status text;
  v_prev_status text;
  v_prev_at timestamptz;
  v_n integer := 0;
begin
  if p_user_id is null or p_guest_token is null then
    return 0;
  end if;
  for g in
    select r.*, i.user_id as owner_id, i.show_on_discover as listed
    from guest_rsvps r join itineraries i on i.id = r.itinerary_id
    where r.guest_token = p_guest_token and i.user_id is distinct from p_user_id
    order by r.id
    for update of r
  loop
    select * into v from itinerary_invitations
     where itinerary_id = g.itinerary_id and invitee_id = p_user_id
     order by created_at limit 1;
    v_has := found;
    v_counts := v_has and answer_counts(v.joined_via, g.listed);
    v_guest_counts := answer_counts(g.joined_via, g.listed);
    if (v_has and v.removed_at is not null) or not (v_counts or v_guest_counts) then
      continue;
    end if;

    -- What the account had said, if anything.
    v_prev_status := null;
    v_prev_at := null;
    if v_counts and v.status in ('accepted', 'tentative', 'declined') then
      v_prev_status := v.status;
      v_prev_at := v.updated_at;
    elsif not v_has then
      -- On the list from before invitations existed: that was "i'm in".
      select 'accepted', a.joined_at into v_prev_status, v_prev_at from itinerary_attendees a
       where a.itinerary_id = g.itinerary_id and a.user_id = p_user_id and not a.only_cohost;
    end if;

    v_status := case g.response when 'going' then 'accepted' when 'maybe' then 'tentative' else 'declined' end;
    if v_prev_status is not null and v_prev_at >= g.updated_at then
      v_status := v_prev_status;
    else
      v_prev_at := g.updated_at;
    end if;

    if v_has then
      update itinerary_invitations
         set status = v_status,
             expires_at = null,
             joined_via = case when v_counts then v.joined_via else g.joined_via end,
             -- The owner's ok to either one was an ok to this person.
             held = case when v_counts and v_guest_counts then v.held and g.held when v_counts then v.held else g.held end
       where id = v.id;
    else
      insert into itinerary_invitations (itinerary_id, inviter_id, invitee_id, status, created_at, expires_at, joined_via, held)
      values (g.itinerary_id, g.owner_id, p_user_id, v_status, g.created_at, null, coalesce(g.joined_via, 'share_link'), g.held)
      returning * into v;
    end if;
    -- After the status: the triggers on this table set the time to now when the
    -- status changes, and fill in an empty joined_via when a row is made.
    update itinerary_invitations
       set updated_at = v_prev_at,
           joined_via = case when v_has then joined_via else g.joined_via end
     where id = v.id;

    if v_status = 'accepted' then
      insert into itinerary_attendees as a (itinerary_id, user_id, role, joined_at)
      values (g.itinerary_id, p_user_id, 'member', v_prev_at)
      on conflict (itinerary_id, user_id) do update set only_cohost = false where a.only_cohost;
    else
      delete from itinerary_attendees
       where itinerary_id = g.itinerary_id and user_id = p_user_id and role = 'member';
    end if;

    -- Expenses that named the guest name the account (story 118, part 3).
    insert into expense_splits as s (expense_id, user_id, amount, is_paid, paid_at)
    select e.id, p_user_id, e.guest_share, true, now() from expenses e
     where e.paid_by_guest = g.id and e.guest_share is not null
    on conflict (expense_id, user_id) do update set amount = s.amount + excluded.amount, is_paid = true, paid_at = excluded.paid_at;
    update expenses set paid_by_user_id = p_user_id, paid_by_guest = null, paid_by_guest_name = null, guest_share = null
     where paid_by_guest = g.id;
    update expense_payments set to_user = p_user_id, to_guest = null where to_guest = g.id;

    insert into guest_rsvps_adopted (id, itinerary_id, user_id, first_name, response, created_at, updated_at)
    values (g.id, g.itinerary_id, p_user_id, g.first_name, g.response, g.created_at, g.updated_at);
    delete from guest_rsvps where id = g.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.adopt_guest_answers(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. A co-host who takes up their invite is in
-- ---------------------------------------------------------------------------

create or replace function public.cohost_is_in(p_itinerary_id uuid, p_user_id uuid, p_invited_at timestamptz)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v itinerary_invitations%rowtype;
  v_answered boolean;
begin
  -- On the list from before invitations existed: already in.
  if exists (
    select 1 from itinerary_attendees a join itineraries i on i.id = a.itinerary_id
    where a.itinerary_id = p_itinerary_id and a.user_id = p_user_id and not a.only_cohost
      and not coalesce(i.show_on_discover, false)
      and not exists (select 1 from itinerary_invitations x where x.itinerary_id = p_itinerary_id and x.invitee_id = p_user_id)
  ) then
    return;
  end if;

  select * into v from itinerary_invitations
   where itinerary_id = p_itinerary_id and invitee_id = p_user_id
   order by created_at limit 1;
  if not found then
    insert into itinerary_invitations (itinerary_id, inviter_id, invitee_id, status, created_at, updated_at, expires_at, joined_via, held)
    select i.id, i.user_id, p_user_id, 'accepted', now(), now(), null, 'owner', false from itineraries i where i.id = p_itinerary_id;
  else
    -- Taken off the plan after being asked to co-host: that stands.
    if v.removed_at is not null and v.removed_at >= p_invited_at then
      return;
    end if;
    -- An answer they gave is kept; one from before they were taken off isn't one now.
    v_answered := v.removed_at is null and v.status in ('accepted', 'tentative', 'declined');
    update itinerary_invitations
       set status = case when v_answered then status else 'accepted' end,
           updated_at = case when v_answered then updated_at else now() end,
           expires_at = null, removed_at = null, held = false,
           -- The owner picked them, so their answer counts.
           joined_via = case when joined_via = 'share_link' then joined_via else 'owner' end
     where id = v.id
    returning * into v;
    if v.status <> 'accepted' then
      return;
    end if;
  end if;
  update itinerary_attendees set only_cohost = false
   where itinerary_id = p_itinerary_id and user_id = p_user_id and only_cohost;
end;
$$;
revoke all on function public.cohost_is_in(uuid, uuid, timestamptz) from public, anon, authenticated;

-- As in 145, and now in.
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
    returning itinerary_id, created_at
  loop
    if not plan_owner_is_me(v_row.itinerary_id) then
      perform make_cohost(v_row.itinerary_id, auth.uid());
      perform cohost_is_in(v_row.itinerary_id, auth.uid(), v_row.created_at);
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$$;

-- What the site runs when someone is signed in. The guest's answer first, so
-- a co-host who had answered as a guest keeps that answer. Returns how many
-- plans changed.
create or replace function public.my_answers_settle(p_guest_token uuid default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  if auth.uid() is null then
    return 0;
  end if;
  v_n := adopt_guest_answers(auth.uid(), p_guest_token);
  return v_n + cohost_invites_claim();
end;
$$;
revoke all on function public.my_answers_settle(uuid) from public, anon;
grant execute on function public.my_answers_settle(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The owner's list, and names on the plan
-- ---------------------------------------------------------------------------

-- As in 132, plus: a guest and an account with the same first name are both
-- marked. Two accounts never are: those are two people.
create or replace function public.trip_answers(p_itinerary_id uuid)
returns table (kind text, id uuid, first_name text, response text, held boolean, answered_at timestamptz, possible_duplicate boolean, counts boolean)
language sql
stable
security definer
set search_path = public
as $$
  with trip as (
    select i.id, i.user_id, coalesce(i.show_on_discover, false) as listed
    from itineraries i
    where i.id = p_itinerary_id and plan_role(i.id, null, null) = 'owner'
  ),
  rows as (
    select 'account'::text as kind, v.id, plan_person_name(t.id, v.invitee_id) as first_name,
           case v.status when 'accepted' then 'going' when 'tentative' then 'maybe' else 'no' end as response,
           v.held, v.updated_at as answered_at, true as counts
    from itinerary_invitations v
    join trip t on t.id = v.itinerary_id
    where v.status in ('accepted', 'tentative', 'declined')
      and v.invitee_id is not null and v.invitee_id <> t.user_id
      and v.removed_at is null
      and answer_counts(v.joined_via, t.listed)
    union all
    select 'guest', g.id, g.first_name, g.response, g.held, g.updated_at, answer_counts(g.joined_via, t.listed)
    from guest_rsvps g join trip t on t.id = g.itinerary_id
  ),
  keyed as (
    select r.*, lower(tidy_first_name(r.first_name)) as whole,
           split_part(lower(tidy_first_name(r.first_name)), ' ', 1) as word
    from rows r
  )
  select r.kind, r.id, r.first_name, r.response, r.held, r.answered_at,
         exists (
           select 1 from keyed o
           where o.id <> r.id and case
             when r.kind = 'guest' and o.kind = 'guest' then o.whole = r.whole
             when r.kind <> o.kind then o.word = r.word and r.word <> 'someone'
             else false
           end
         ),
         r.counts
  from keyed r
  order by r.held desc, r.answered_at, r.id;
$$;

-- Someone with no name on their account keeps the first name they typed on
-- this plan, for the people who saw it before. Only the name changes in these two.
do $$
declare
  def text;
  was text;
begin
  select pg_get_functiondef(p.oid) into def from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = 'trip_whos_in';
  if def not like '%plan_person_name(%' then
    was := def;
    def := replace(def, $s$split_part(split_part(btrim(coalesce(nullif(btrim(p.name), ''), p.username, 'someone')), '@', 1), ' ', 1) as first_name$s$,
      'plan_person_name(p_itinerary_id, aa.user_id) as first_name');
    if def = was then raise exception 'trip_whos_in() is not as expected'; end if;
    execute def;
  end if;

  select pg_get_functiondef(p.oid) into def from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = 'home_plans';
  if def is not null and def not like '%plan_person_name(%' then
    was := def;
    def := replace(def, 'select v.itinerary_id, f.first_name, v.updated_at as answered_at',
      'select v.itinerary_id, plan_person_name(v.itinerary_id, v.invitee_id) as first_name, v.updated_at as answered_at');
    if def = was then raise exception 'home_plans() is not as expected'; end if;
    execute def;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 5. The weekly number
-- ---------------------------------------------------------------------------

create or replace function public.adopted_answer_metrics(p_from timestamptz, p_to timestamptz, p_include_excluded boolean default false)
returns table (metric text, value bigint)
language sql
stable
security definer
set search_path = public
as $$
  select 'guest_answers_adopted', count(*) from guest_rsvps_adopted a
  where a.adopted_at >= p_from and a.adopted_at < p_to
    and (p_include_excluded or not (is_excluded_account(a.user_id) or is_test_plan(a.itinerary_id)));
$$;
-- Read only through admin_metrics(), which checks for an admin.
revoke all on function public.adopted_answer_metrics(timestamptz, timestamptz, boolean) from public, anon, authenticated;

do $$
declare
  def text;
  was text;
begin
  select pg_get_functiondef(p.oid) into def from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = 'admin_metrics';
  if def like '%adopted_answer_metrics(%' then
    return;
  end if;
  was := def;
  def := regexp_replace(def, '(select d\.metric, d\.value from discover_view_metrics\()',
    E'select n.metric, n.value from adopted_answer_metrics(p_from, p_to, p_include_excluded) n\n  union all\n  \\1');
  if def = was then raise exception 'admin_metrics() is not as expected'; end if;
  execute def;
end $$;
