-- ============================================================================
-- Story 91: a first name does not unlock private details.
-- ============================================================================
-- Runs after 131 (story 89: trip_addresses, one share link per plan) and 130
-- (story 90: notes, sees_plan_details).
--
-- Before this, "on the plan" meant anyone who typed a first name and tapped
-- "i'm in", any signed-in person who called rsvp_to_event on a plan they
-- could see, and anyone at all on a plan not listed on discover. Priya got a
-- home address and the family photos by answering with a made-up name.
--
-- "On the plan" now means one of:
--   * the owner (or a co-host);
--   * someone who opened the plan's share link: the browser sends the share
--     link's code with every read (p_share_token), and the database checks it
--     against trip_addresses. Nothing typed into a form counts, and neither
--     does any readable or guessable address or ?share=1;
--   * a signed-in person the owner added (an invitation the owner made), or
--     who answered while holding the share link;
--   * a guest (no account) who answered while holding the share link.
--
-- Answers given before this migration were not checked for a link. They keep
-- counting on plans that are not listed on discover (the link was how anyone
-- got there). On plans listed on discover they stop counting: anyone could
-- answer those. People who really were invited open their share link and
-- see everything again.
--
-- The owner can switch on "ask me before a new person sees details"
-- (itineraries.ask_before_details). New answers then wait for the owner's
-- ok, and the share link alone shows only the public view until then.
--
-- Everything that decides who sees addresses, notes, photos, packing,
-- expenses, comments and names goes through plan_role() below.
--
-- Nothing is deleted. Removing an answer keeps it (guest answers move to
-- guest_rsvps_removed as before; account answers are marked removed_at).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. What we need to know about each answer
-- ---------------------------------------------------------------------------

alter table public.itineraries
  add column if not exists ask_before_details boolean not null default false;

comment on column public.itineraries.ask_before_details is
  'Story 91: hold new answers until the owner says ok. Until then the share link shows the public view only.';

-- How an answer or invitation came to be. Null: given before story 91.
--   owner       the owner (or a co-host) added this person
--   share_link  answered while holding the plan's share link
--   self        anything else (counts for nothing)
alter table public.itinerary_invitations
  add column if not exists joined_via text,
  add column if not exists held boolean not null default false,
  add column if not exists removed_at timestamptz;

alter table public.guest_rsvps
  add column if not exists joined_via text,
  add column if not exists held boolean not null default false;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'itinerary_invitations_joined_via_check') then
    alter table public.itinerary_invitations
      add constraint itinerary_invitations_joined_via_check check (joined_via in ('owner', 'share_link', 'self'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'guest_rsvps_joined_via_check') then
    alter table public.guest_rsvps
      add constraint guest_rsvps_joined_via_check check (joined_via in ('share_link', 'self'));
  end if;
end;
$$;

-- An invitation row written straight through the API can't claim to be the
-- owner's: the database decides who added it. Functions running as the
-- database owner (rsvp_to_event) and the site's server set it themselves.
create or replace function public.plan_owner_is_me(p_itinerary_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1 from itineraries i
    where i.id = p_itinerary_id
      and (i.user_id = auth.uid() or is_itinerary_cohost(i.id, auth.uid()))
  );
$$;

revoke all on function public.plan_owner_is_me(uuid) from public;
grant execute on function public.plan_owner_is_me(uuid) to anon, authenticated, service_role;

-- Runs as whoever writes (no security definer), so current_user tells a
-- browser (anon, authenticated) from the site's server or a function.
create or replace function public.invitation_joined_via()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user::text in ('anon', 'authenticated') then
    if tg_op = 'UPDATE' then
      new.joined_via := old.joined_via;
      new.held := old.held;
      new.removed_at := old.removed_at;
      return new;
    end if;
    new.joined_via := case when plan_owner_is_me(new.itinerary_id) then 'owner' else 'self' end;
    new.held := false;
    new.removed_at := null;
  elsif tg_op = 'INSERT' and new.joined_via is null then
    -- The site's server writing without saying: it counts only when the
    -- signed-in person it acts for is the owner.
    new.joined_via := case when plan_owner_is_me(new.itinerary_id) then 'owner' else 'self' end;
  end if;
  return new;
end;
$$;

revoke all on function public.invitation_joined_via() from public, anon, authenticated;

drop trigger if exists invitation_joined_via on public.itinerary_invitations;
create trigger invitation_joined_via
  before insert or update on public.itinerary_invitations
  for each row execute function public.invitation_joined_via();

-- ---------------------------------------------------------------------------
-- 2. The one rule
-- ---------------------------------------------------------------------------

-- True when p_share_token is this plan's share link.
create or replace function public.trip_share_ok(p_itinerary_id uuid, p_share_token text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_share_token is not null and exists (
    select 1 from trip_addresses a
    where a.itinerary_id = p_itinerary_id
      and a.kind = 'share'
      and a.address = lower(btrim(p_share_token))
  );
$$;

revoke all on function public.trip_share_ok(uuid, text) from public;
grant execute on function public.trip_share_ok(uuid, text) to anon, authenticated, service_role;

-- Does this answer or invitation put its person on the plan (held or not)?
--   joined_via owner / share_link: yes
--   given before story 91 (null):  only on a plan not listed on discover
create or replace function public.answer_counts(p_joined_via text, p_listed boolean)
returns boolean
language sql
immutable
as $$
  select coalesce(p_joined_via in ('owner', 'share_link'), false)
      or (p_joined_via is null and not coalesce(p_listed, false));
$$;

grant execute on function public.answer_counts(text, boolean) to anon, authenticated, service_role;

-- The signed-in person's invitation on this plan, when it counts and was not
-- removed. held tells whether the owner still has to say ok.
create or replace function public.plan_invitation(p_itinerary_id uuid)
returns table (status text, held boolean)
language sql
stable
security definer
set search_path = public
as $$
  select v.status, v.held
  from itinerary_invitations v
  join itineraries i on i.id = v.itinerary_id
  where v.itinerary_id = p_itinerary_id
    and auth.uid() is not null
    and v.invitee_id = auth.uid()
    and v.removed_at is null
    and answer_counts(v.joined_via, i.show_on_discover)
  order by v.held, v.created_at
  limit 1;
$$;

revoke all on function public.plan_invitation(uuid) from public, anon, authenticated;

-- Was this person (account or this device) removed by the owner?
create or replace function public.plan_removed(p_itinerary_id uuid, p_guest_token uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select (auth.uid() is not null and exists (
           select 1 from itinerary_invitations v
           where v.itinerary_id = p_itinerary_id and v.invitee_id = auth.uid() and v.removed_at is not null
         ))
      or (p_guest_token is not null and exists (
           select 1 from guest_rsvps_removed r
           where r.itinerary_id = p_itinerary_id and r.guest_token = p_guest_token
         ) and not exists (
           select 1 from guest_rsvps g
           where g.itinerary_id = p_itinerary_id and g.guest_token = p_guest_token
         ));
$$;

revoke all on function public.plan_removed(uuid, uuid) from public, anon, authenticated;

-- owner | group | visitor | null (cannot see the plan at all)
--   owner    the owner or a co-host
--   group    on the plan (see the top of this file), and not waiting for the
--            owner's ok, and not someone who said "can't"
--   visitor  everyone else who can open the plan: the public view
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

  if auth.uid() is not null and (v_trip.user_id = auth.uid() or is_itinerary_cohost(v_trip.id, auth.uid())) then
    return 'owner';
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

revoke all on function public.plan_role(uuid, uuid, text) from public;
grant execute on function public.plan_role(uuid, uuid, text) to anon, authenticated, service_role;

-- What the page needs to know about this person, in one read.
--   role        as plan_role()
--   can_answer  may say "i'm in / maybe / can't" (holds the share link, or
--               the owner added them, or already answered and still counts)
--   held        their answer waits for the owner's ok
--   on_plan     the share link alone can't tell whether a held answer exists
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
    'held', v_held
  );
end;
$$;

revoke all on function public.plan_access(uuid, uuid, text) from public;
grant execute on function public.plan_access(uuid, uuid, text) to anon, authenticated, service_role;

-- The old name, kept for every function and policy built on it (packing,
-- expenses, comments, photos, storage). Without a share link: only a
-- signed-in person's own place on the plan counts there.
create or replace function public.trip_extras_role(p_itinerary_id uuid, p_guest_token uuid default null)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select plan_role(p_itinerary_id, p_guest_token, null);
$$;

-- Story 90's name for "may see addresses and notes". No more exception for
-- plans not on discover: a link-only plan is private to its people too.
drop function if exists public.sees_plan_details(uuid, uuid);
create or replace function public.sees_plan_details(p_itinerary_id uuid, p_guest_token uuid default null, p_share_token text default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(plan_role(p_itinerary_id, p_guest_token, p_share_token) in ('owner', 'group'), false);
$$;

revoke all on function public.sees_plan_details(uuid, uuid, text) from public;
grant execute on function public.sees_plan_details(uuid, uuid, text) to anon, authenticated, service_role;

-- The signed-in person is on the plan: the owner, a co-host, or someone the
-- owner added or who answered with the share link (whatever they answered,
-- so they can change it). Opens a private plan's readable address and hands
-- out its share link (story 89).
create or replace function public.is_on_trip(p_itinerary_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and (
    plan_role(p_itinerary_id, null, null) in ('owner', 'group')
    or exists (select 1 from plan_invitation(p_itinerary_id))
  );
$$;

revoke all on function public.is_on_trip(uuid) from public, anon;
grant execute on function public.is_on_trip(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Addresses and notes (stories 63, 90), on the one rule
-- ---------------------------------------------------------------------------

drop function if exists public.trip_stop_addresses(uuid, uuid);
create or replace function public.trip_stop_addresses(p_itinerary_id uuid, p_guest_token uuid default null, p_share_token text default null)
returns table(activity_id uuid, address text)
language sql
stable
security definer
set search_path to 'public'
as $$
  select s.activity_id, s.address
  from itineraries i
  join stop_addresses s on s.itinerary_id = i.id
  where i.id = p_itinerary_id
    and (
      sees_plan_details(i.id, p_guest_token, p_share_token)
      or (i.show_exact_addresses and plan_role(i.id, p_guest_token, p_share_token) is not null)
    );
$$;

revoke all on function public.trip_stop_addresses(uuid, uuid, text) from public;
grant execute on function public.trip_stop_addresses(uuid, uuid, text) to anon, authenticated, service_role;

drop function if exists public.trip_notes(uuid, uuid);
create or replace function public.trip_notes(p_itinerary_id uuid, p_guest_token uuid default null, p_share_token text default null)
returns table(activity_id uuid, note text)
language sql
stable
security definer
set search_path to 'public'
as $$
  with allowed as (
    select i.id from itineraries i
    where i.id = p_itinerary_id
      and (
        sees_plan_details(i.id, p_guest_token, p_share_token)
        or (i.show_notes_public and plan_role(i.id, p_guest_token, p_share_token) is not null)
      )
  )
  select n.activity_id, n.note from allowed a join stop_notes n on n.itinerary_id = a.id
  union all
  select null::uuid, p.note from allowed a join plan_notes p on p.itinerary_id = a.id;
$$;

revoke all on function public.trip_notes(uuid, uuid, text) from public;
grant execute on function public.trip_notes(uuid, uuid, text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Photos, packing, expenses, comments
-- ---------------------------------------------------------------------------

-- Reading the tables directly: people on the plan only. Group photos are
-- never in the public view (story 91), whatever photos_public says; cover
-- photos (story 66) are the public pictures.
create or replace function trip_extra_visible(p_itinerary_id uuid, p_section text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(trip_extras_role(p_itinerary_id) in ('owner', 'group'), false)
  or exists (
    select 1 from profiles p
    where p.id = auth.uid() and (p.is_admin = true or p.role = 'admin')
  );
$$;

drop function if exists public.trip_extras(uuid, uuid);
create or replace function trip_extras(p_itinerary_id uuid, p_guest_token uuid default null, p_share_token text default null)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_role text := plan_role(p_itinerary_id, p_guest_token, p_share_token);
  v_trip itineraries%rowtype;
  v_inside boolean;
  v_public boolean;
  v_owner boolean;
  v_me uuid := auth.uid();
  v_out jsonb;
begin
  if v_role is null then
    return null;
  end if;
  select * into v_trip from itineraries where id = p_itinerary_id;
  v_inside := v_role in ('owner', 'group');
  v_owner := v_role = 'owner';
  v_public := v_trip.is_public and v_trip.show_on_discover;

  v_out := jsonb_build_object(
    'role', v_role,
    'you', v_me,
    'on_discover', v_public,
    'photos_public', coalesce(v_trip.photos_public, false),
    'currency', coalesce(v_trip.currency, 'USD'),
    'on', jsonb_build_object(
      'photos', v_trip.extras_photos,
      'packing', v_trip.extras_packing,
      'expenses', v_trip.extras_expenses,
      'comments', v_trip.extras_comments
    )
  );

  if not v_inside then
    return v_out;
  end if;

  if v_trip.extras_photos then
    v_out := v_out || jsonb_build_object('photos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'url', x.url, 'caption', x.caption, 'by', trip_first_name(x.user_id),
        'day', x.day, 'width', x.width, 'height', x.height,
        'can_remove', v_owner or x.user_id = v_me,
        'can_edit', v_me is not null and (v_owner or x.user_id = v_me)
      ) order by x.day nulls last, x.taken_at nulls last, x.created_at)
      from event_photos x where x.itinerary_id = p_itinerary_id and x.hidden_at is null
    ), '[]'::jsonb));
  end if;

  if v_trip.extras_packing then
    v_out := v_out || jsonb_build_object('packing', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'name', x.name, 'quantity', coalesce(x.quantity, 1),
        'ticked', exists (select 1 from packing_ticks t where t.item_id = x.id and t.user_id = v_me),
        'can_remove', v_owner or x.user_id = v_me
      ) order by x.created_at)
      from packing_items x where x.itinerary_id = p_itinerary_id and x.hidden_at is null
    ), '[]'::jsonb));
  end if;

  if v_trip.extras_comments then
    v_out := v_out || jsonb_build_object('comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'name', trip_first_name(x.user_id), 'text', x.content, 'at', x.created_at,
        'can_remove', v_owner or x.user_id = v_me
      ) order by x.created_at)
      from comments x where x.itinerary_id = p_itinerary_id and x.hidden_at is null
    ), '[]'::jsonb));
  end if;

  if v_trip.extras_expenses then
    v_out := v_out || jsonb_build_object(
      'can_add_expense', v_owner or trip_is_going(p_itinerary_id, v_me),
      'expenses', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', e.id,
          'title', coalesce(nullif(btrim(e.description), ''), e.title),
          'amount', e.amount,
          'currency', coalesce(e.currency, 'USD'),
          'date', e.date,
          'category', e.category,
          'paid_by', e.paid_by_user_id,
          'can_edit', v_owner or e.user_id = v_me,
          'splits', coalesce((
            select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'amount', s.amount, 'paid', coalesce(s.is_paid, false)))
            from expense_splits s where s.expense_id = e.id
          ), '[]'::jsonb)
        ) order by e.date desc, e.created_at desc)
        from expenses e where e.itinerary_id = p_itinerary_id and e.hidden_at is null
      ), '[]'::jsonb),
      'payments', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id, 'from', p.from_user, 'to', p.to_user, 'amount', p.amount, 'at', p.created_at,
          'can_undo', v_owner or v_me in (p.from_user, p.to_user)
        ) order by p.created_at desc)
        from expense_payments p where p.itinerary_id = p_itinerary_id and p.hidden_at is null
      ), '[]'::jsonb),
      'people', coalesce((
        select jsonb_agg(jsonb_build_object('id', u.id, 'name', trip_first_name(u.id), 'going', trip_is_going(p_itinerary_id, u.id)) order by u.id)
        from (
          select v_trip.user_id as id
          union
          select a.user_id from itinerary_attendees a where a.itinerary_id = p_itinerary_id
          union
          select v.invitee_id from itinerary_invitations v
           where v.itinerary_id = p_itinerary_id and v.status = 'accepted' and v.invitee_id is not null
          union
          select e.paid_by_user_id from expenses e
           where e.itinerary_id = p_itinerary_id and e.hidden_at is null and e.paid_by_user_id is not null
          union
          select s.user_id from expense_splits s join expenses e on e.id = s.expense_id
           where e.itinerary_id = p_itinerary_id and e.hidden_at is null
          union
          select x.id from expense_payments p cross join lateral (values (p.from_user), (p.to_user)) x(id)
           where p.itinerary_id = p_itinerary_id and p.hidden_at is null
        ) u
        where trip_is_going(p_itinerary_id, u.id)
           or u.id in (select e.paid_by_user_id from expenses e where e.itinerary_id = p_itinerary_id and e.hidden_at is null)
           or u.id in (select s.user_id from expense_splits s join expenses e on e.id = s.expense_id
                        where e.itinerary_id = p_itinerary_id and e.hidden_at is null)
           or u.id in (select x.id from expense_payments p cross join lateral (values (p.from_user), (p.to_user)) x(id)
                        where p.itinerary_id = p_itinerary_id and p.hidden_at is null)
      ), '[]'::jsonb)
    );
  end if;

  return v_out;
end;
$$;

revoke all on function trip_extras(uuid, uuid, text) from public;
grant execute on function trip_extras(uuid, uuid, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Names: who's in
-- ---------------------------------------------------------------------------

-- People on the plan see who answered, by first name. Someone who may
-- answer but isn't on the plan (holds the share link while the owner asks
-- first, or answered "can't") gets counts: every name but their own is
-- empty. Anyone else (the public view) gets nothing: no names, no counts.
-- Answers waiting for the owner's ok are shown to the owner (and the person
-- themselves) only; answers the owner removed to nobody.
drop function if exists public.trip_whos_in(uuid, uuid);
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
  select case when t.role in ('owner', 'group') or e.is_you then e.first_name else '' end,
         e.response, e.is_you
  from everyone e
  cross join trip t
  where t.role is not null
    and (t.role in ('owner', 'group') or t.by_link or exists (select 1 from everyone y where y.is_you))
    and (not e.held or t.role = 'owner' or e.is_you)
  order by e.answered_at nulls last;
$function$;

revoke all on function public.trip_whos_in(uuid, uuid, text) from public;
grant execute on function public.trip_whos_in(uuid, uuid, text) to anon, authenticated;

-- The names behind the plan, read straight from the tables, follow the same
-- rule. These policies are RESTRICTIVE: they narrow whatever the older
-- policies allow, without replacing them.
-- Site admins (story 82) still see everyone, as before. Read with the
-- function's rights: browsers can't read profiles.is_admin themselves.
create or replace function public.plan_viewer_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1 from profiles p where p.id = auth.uid() and (p.is_admin = true or p.role = 'admin')
  );
$$;

revoke all on function public.plan_viewer_is_admin() from public;
grant execute on function public.plan_viewer_is_admin() to anon, authenticated;

drop policy if exists "On the plan sees its people" on public.itinerary_attendees;
create policy "On the plan sees its people" on public.itinerary_attendees
  as restrictive for select to anon, authenticated
  using (
    user_id = auth.uid()
    or sees_plan_details(itinerary_id, null, null)
    or plan_viewer_is_admin()
  );

drop policy if exists "On the plan sees its invitations" on public.itinerary_invitations;
create policy "On the plan sees its invitations" on public.itinerary_invitations
  as restrictive for select to anon, authenticated
  using (
    invitee_id = auth.uid()
    or inviter_id = auth.uid()
    or sees_plan_details(itinerary_id, null, null)
    or plan_viewer_is_admin()
  );

-- ---------------------------------------------------------------------------
-- 6. Answering: only with the share link, or as someone the owner added
-- ---------------------------------------------------------------------------

-- 069 left a two-argument version behind on some databases: it let anyone
-- add themselves. Both go.
drop function if exists public.rsvp_to_event(uuid, text);
drop function if exists public.rsvp_to_event(uuid, text, text, integer);
create or replace function public.rsvp_to_event(
  p_itinerary_id uuid,
  p_response text,
  p_note text default null,
  p_guest_count integer default 1,
  p_share_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_trip itineraries%rowtype;
  v_inv itinerary_invitations%rowtype;
  v_share boolean;
  v_counts boolean;
  v_guest_count integer := greatest(1, coalesce(p_guest_count, 1));
begin
  if v_user_id is null then
    return jsonb_build_object('success', false, 'error', 'Unauthorized');
  end if;
  if p_response not in ('accepted', 'declined', 'tentative') then
    return jsonb_build_object('success', false, 'error', 'Invalid response');
  end if;

  select * into v_trip from itineraries where id = p_itinerary_id;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Event not found');
  end if;
  if v_trip.user_id = v_user_id then
    return jsonb_build_object('success', false, 'error', 'You are the host');
  end if;

  v_share := trip_share_ok(p_itinerary_id, p_share_token);

  select * into v_inv from itinerary_invitations
  where itinerary_id = p_itinerary_id and invitee_id = v_user_id
  order by created_at
  limit 1;

  if found then
    if v_inv.removed_at is not null then
      return jsonb_build_object('success', false, 'error', 'Removed');
    end if;
    v_counts := answer_counts(v_inv.joined_via, v_trip.show_on_discover);
    if not v_counts and not v_share then
      return jsonb_build_object('success', false, 'error', 'Open the link you were sent');
    end if;
    if v_trip.invitations_enabled = false and not v_counts then
      return jsonb_build_object('success', false, 'error', 'Invitations are closed');
    end if;

    update itinerary_invitations
       set status = p_response,
           rsvp_note = coalesce(p_note, rsvp_note),
           guest_count = v_guest_count,
           updated_at = now(),
           expires_at = null,
           joined_via = case when v_counts then joined_via else 'share_link' end,
           held = case when v_counts then held else coalesce(v_trip.ask_before_details, false) end
     where id = v_inv.id;

    if p_response = 'accepted' then
      insert into itinerary_attendees (itinerary_id, user_id, role, joined_at)
      values (p_itinerary_id, v_user_id, 'member', now())
      on conflict (itinerary_id, user_id) do nothing;
    elsif v_inv.status = 'accepted' then
      delete from itinerary_attendees
       where itinerary_id = p_itinerary_id and user_id = v_user_id and role = 'member';
    end if;

    return jsonb_build_object('success', true, 'invitationId', v_inv.id, 'status', p_response);
  end if;

  if not v_share then
    return jsonb_build_object('success', false, 'error', 'Open the link you were sent');
  end if;
  if v_trip.invitations_enabled = false then
    return jsonb_build_object('success', false, 'error', 'Invitations are closed');
  end if;

  insert into itinerary_invitations (
    itinerary_id, inviter_id, invitee_id, status, rsvp_note, guest_count, created_at, expires_at, joined_via, held
  ) values (
    p_itinerary_id, v_trip.user_id, v_user_id, p_response, p_note, v_guest_count, now(),
    case when v_trip.start_date is not null and v_trip.start_date > now() then v_trip.start_date else now() + interval '7 days' end,
    'share_link', coalesce(v_trip.ask_before_details, false)
  )
  returning * into v_inv;

  if p_response = 'accepted' then
    insert into itinerary_attendees (itinerary_id, user_id, role, joined_at)
    values (p_itinerary_id, v_user_id, 'member', now())
    on conflict (itinerary_id, user_id) do nothing;
  end if;

  return jsonb_build_object('success', true, 'invitationId', v_inv.id, 'status', p_response);
end;
$$;

revoke all on function public.rsvp_to_event(uuid, text, text, integer, text) from public, anon;
grant execute on function public.rsvp_to_event(uuid, text, text, integer, text) to authenticated;

-- A guest's answer (story 11, limits from 109). The device must hold the
-- share link, unless its answer already counts.
drop function if exists public.guest_rsvp_respond(uuid, uuid, text, text);
create or replace function public.guest_rsvp_respond(
  p_itinerary_id uuid,
  p_guest_token uuid,
  p_first_name text,
  p_response text,
  p_share_token text default null
)
returns table (first_name text, response text)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_name text := tidy_first_name(p_first_name);
  v_ten timestamptz := date_trunc('hour', now()) + floor(extract(minute from now()) / 10) * interval '10 minutes';
  v_hour timestamptz := date_trunc('hour', now());
  v_headers json;
  v_ip text;
  v_is_new boolean;
  v_ok boolean := true;
  v_share boolean := trip_share_ok(p_itinerary_id, p_share_token);
  v_listed boolean;
  v_ask boolean;
  v_counts boolean := false;
begin
  if p_guest_token is null then
    raise exception 'A device token is required.' using errcode = '22023';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 40 then
    raise exception 'Enter a first name (up to 40 characters).' using errcode = '22023';
  end if;
  if p_response not in ('going', 'maybe', 'no') then
    raise exception 'Pick going, maybe or no.' using errcode = '22023';
  end if;

  select coalesce(i.show_on_discover, false), coalesce(i.ask_before_details, false)
    into v_listed, v_ask
  from itineraries i where i.id = p_itinerary_id;
  if not found then
    raise exception 'This plan is not open to answers.' using errcode = '42501';
  end if;

  select answer_counts(g.joined_via, v_listed) into v_counts
  from guest_rsvps g where g.itinerary_id = p_itinerary_id and g.guest_token = p_guest_token;
  v_counts := coalesce(v_counts, false);

  if not v_share and not v_counts then
    raise exception 'Open the link you were sent to answer.' using errcode = '42501';
  end if;
  if plan_removed(p_itinerary_id, p_guest_token) then
    raise exception 'This plan is not open to answers.' using errcode = '42501';
  end if;

  begin
    v_headers := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    v_headers := null;
  end;
  v_ip := coalesce(
    nullif(btrim(v_headers ->> 'cf-connecting-ip'), ''),
    nullif(btrim(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1)), '')
  );
  if v_ip is not null then
    v_ip := encode(sha256(convert_to(v_ip, 'UTF8')), 'hex');
  end if;

  select not exists (
    select 1 from guest_rsvps g where g.itinerary_id = p_itinerary_id and g.guest_token = p_guest_token
  ) into v_is_new;

  v_ok := guest_rsvp_rate_take('device:' || p_guest_token, v_ten, 10);
  if v_ok and v_ip is not null then
    v_ok := guest_rsvp_rate_take('ip:' || v_ip, v_ten, 60);
  end if;
  if v_ok and v_ip is not null and v_is_new then
    v_ok := guest_rsvp_rate_take('new:' || v_ip || ':' || p_itinerary_id, v_hour, 20);
  end if;
  if not v_ok then
    raise exception 'Too many answers from here. Wait a few minutes and try again.' using errcode = 'TR429';
  end if;

  if random() < 0.02 then
    delete from guest_rsvp_rate where window_start < now() - interval '1 day';
  end if;

  return query
  insert into guest_rsvps as g (itinerary_id, guest_token, first_name, response, joined_via, held)
  values (p_itinerary_id, p_guest_token, v_name, p_response, 'share_link', v_ask)
  on conflict (itinerary_id, guest_token)
  do update set first_name = excluded.first_name,
                response = excluded.response,
                updated_at = now(),
                joined_via = case when v_counts then g.joined_via else 'share_link' end,
                held = case when v_counts then g.held else v_ask end
  returning g.first_name, g.response;
end;
$$;

revoke all on function public.guest_rsvp_respond(uuid, uuid, text, text, text) from public;
grant execute on function public.guest_rsvp_respond(uuid, uuid, text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. The owner: every answer, remove, ok, and the "ask me first" switch
-- ---------------------------------------------------------------------------

-- Every answer on the plan, for its owner (and co-hosts). kind is 'guest'
-- (first name only) or 'account'. counts is false for a guest answer given
-- before story 91 on a plan listed on discover: it is kept and shown to the
-- owner, but it puts nobody on the plan.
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
    select 'account'::text as kind, v.id,
           split_part(split_part(btrim(coalesce(nullif(btrim(p.name), ''), p.username, 'someone')), '@', 1), ' ', 1) as first_name,
           case v.status when 'accepted' then 'going' when 'tentative' then 'maybe' else 'no' end as response,
           v.held, v.updated_at as answered_at, true as counts
    from itinerary_invitations v
    join trip t on t.id = v.itinerary_id
    left join profiles p on p.id = v.invitee_id
    where v.status in ('accepted', 'tentative', 'declined')
      and v.invitee_id is not null and v.invitee_id <> t.user_id
      and v.removed_at is null
      and answer_counts(v.joined_via, t.listed)
    union all
    select 'guest', g.id, g.first_name, g.response, g.held, g.updated_at, answer_counts(g.joined_via, t.listed)
    from guest_rsvps g join trip t on t.id = g.itinerary_id
  )
  select r.kind, r.id, r.first_name, r.response, r.held, r.answered_at,
         r.kind = 'guest' and count(*) filter (where r.kind = 'guest')
           over (partition by lower(tidy_first_name(r.first_name))) > 1,
         r.counts
  from rows r
  order by r.held desc, r.answered_at, r.id;
$$;

revoke all on function public.trip_answers(uuid) from public, anon;
grant execute on function public.trip_answers(uuid) to authenticated;

-- Remove an answer. A guest's is moved to guest_rsvps_removed (story 56);
-- an account's invitation is marked removed and they leave the plan's list.
-- Nothing is destroyed.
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
     where itinerary_id = v_trip and user_id = v_user and role = 'member';
    return v_moved > 0;
  end if;
  return false;
end;
$$;

revoke all on function public.trip_answer_remove(text, uuid) from public, anon;
grant execute on function public.trip_answer_remove(text, uuid) to authenticated;

-- The owner says ok to a held answer: that person sees the details.
create or replace function public.trip_answer_approve(p_kind text, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trip uuid;
  v_n integer := 0;
begin
  if p_kind = 'guest' then
    select itinerary_id into v_trip from guest_rsvps where id = p_id;
  elsif p_kind = 'account' then
    select itinerary_id into v_trip from itinerary_invitations where id = p_id;
  end if;
  if v_trip is null or plan_role(v_trip, null, null) is distinct from 'owner' then
    return false;
  end if;
  if p_kind = 'guest' then
    update guest_rsvps set held = false where id = p_id;
  else
    update itinerary_invitations set held = false where id = p_id;
  end if;
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$$;

revoke all on function public.trip_answer_approve(text, uuid) from public, anon;
grant execute on function public.trip_answer_approve(text, uuid) to authenticated;

-- "ask me before a new person sees details". Answers already given stay as
-- they are; only new ones wait.
create or replace function public.trip_set_ask_first(p_itinerary_id uuid, p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if plan_role(p_itinerary_id, null, null) is distinct from 'owner' then
    raise exception 'only the owner can change this' using errcode = '42501';
  end if;
  update itineraries set ask_before_details = coalesce(p_on, false) where id = p_itinerary_id;
  return coalesce(p_on, false);
end;
$$;

revoke all on function public.trip_set_ask_first(uuid, boolean) from public, anon;
grant execute on function public.trip_set_ask_first(uuid, boolean) to authenticated;

-- The owner's older list (story 56) keeps working, over the same rows.
create or replace function public.guest_rsvp_remove(p_id uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  select trip_answer_remove('guest', p_id);
$$;
