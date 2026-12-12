-- Story 90: notes are hidden the same way addresses are.
--
-- Hiding a stop's address (story 63) does nothing when the note beside it
-- says "door code 4471" or "res for 6 under marcus". A note follows the
-- address rule: the owner and people on the plan see it; the public view of
-- a plan on discover does not. That covers a stop's note
-- (activities.description) and the plan's own note (itineraries.description).
--
--   * Notes move out of the readable columns into their own tables,
--     stop_notes and plan_notes, which nobody outside the plan can read.
--     The columns are left empty, so no select on activities or itineraries
--     can return a note to anyone.
--   * Writers do not have to change: whatever is written to either column is
--     kept, as typed, in the notes table and the column stays empty. Writing
--     an empty string clears the note; writing null (or the empty value back
--     as it was read) leaves it alone.
--   * trip_notes() hands notes to whoever sees_plan_details() allows, or to
--     every visitor when the owner switched on "show notes to everyone"
--     (itineraries.show_notes_public, off by default).
--
-- ONE rule for who sees private details: sees_plan_details(). It is built
-- on trip_extras_role(), the rule that already decides packing, expenses,
-- comments and photos (stories 59, 62). trip_stop_addresses() is rewritten on
-- top of it, so addresses and notes can never disagree. Story 91 changes who
-- counts as "on the plan" by editing trip_extras_role() and this function
-- only.
--
-- Nothing is deleted: every note is copied, as typed, before the column is
-- emptied.

-- ── The switch ──────────────────────────────────────────────────────────────

alter table public.itineraries
  add column if not exists show_notes_public boolean not null default false;

comment on column public.itineraries.show_notes_public is
  'Story 90: on a plan listed on discover, show stop and plan notes to everyone. Off by default.';

-- ── The one rule ────────────────────────────────────────────────────────────

-- May this person (signed in, or a guest with this device's token) see what
-- only people on the plan see: exact addresses and notes?
--   * the owner and co-hosts, and people on the plan (trip_extras_role
--     'owner' or 'group'): always;
--   * anyone else who can open the plan ('visitor'): only when the plan is
--     not listed on discover (a link-only plan's link is the invitation).
create or replace function public.sees_plan_details(p_itinerary_id uuid, p_guest_token uuid default null)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce((
    select case trip_extras_role(i.id, p_guest_token)
      when 'owner' then true
      when 'group' then true
      when 'visitor' then not coalesce(i.show_on_discover, false)
      else false
    end
    from itineraries i
    where i.id = p_itinerary_id
  ), false);
$$;

revoke all on function public.sees_plan_details(uuid, uuid) from public;
grant execute on function public.sees_plan_details(uuid, uuid) to anon, authenticated, service_role;

-- ── Addresses, on the same rule ─────────────────────────────────────────────

create or replace function public.trip_stop_addresses(p_itinerary_id uuid, p_guest_token uuid default null)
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
      sees_plan_details(i.id, p_guest_token)
      or (i.show_exact_addresses and trip_extras_role(i.id, p_guest_token) is not null)
    );
$$;

revoke all on function public.trip_stop_addresses(uuid, uuid) from public;
grant execute on function public.trip_stop_addresses(uuid, uuid) to anon, authenticated, service_role;

-- ── Where notes live ────────────────────────────────────────────────────────

create table if not exists public.stop_notes (
  activity_id uuid primary key
    references public.activities(id) on delete cascade
    -- Filled from a BEFORE INSERT trigger on activities, so checked at commit.
    deferrable initially deferred,
  itinerary_id uuid not null references public.itineraries(id) on delete cascade,
  note text not null,
  updated_at timestamptz not null default now()
);

create index if not exists stop_notes_itinerary_idx on public.stop_notes (itinerary_id);

create table if not exists public.plan_notes (
  itinerary_id uuid primary key
    references public.itineraries(id) on delete cascade
    deferrable initially deferred,
  note text not null,
  updated_at timestamptz not null default now()
);

alter table public.stop_notes enable row level security;
alter table public.plan_notes enable row level security;

revoke all on public.stop_notes, public.plan_notes from anon, authenticated;
grant select, insert, update, delete on public.stop_notes, public.plan_notes to authenticated;
grant all on public.stop_notes, public.plan_notes to service_role;

-- The owner and co-hosts read and edit them directly; everyone else goes
-- through trip_notes().
drop policy if exists "owners and cohosts manage stop notes" on public.stop_notes;
create policy "owners and cohosts manage stop notes" on public.stop_notes
  for all to authenticated
  using (
    exists (
      select 1 from public.itineraries i
      where i.id = stop_notes.itinerary_id
        and (i.user_id = auth.uid() or public.is_itinerary_cohost(i.id, auth.uid()))
    )
  )
  with check (
    exists (
      select 1 from public.itineraries i
      join public.activities a on a.id = stop_notes.activity_id and a.itinerary_id = i.id
      where i.id = stop_notes.itinerary_id
        and (i.user_id = auth.uid() or public.is_itinerary_cohost(i.id, auth.uid()))
    )
  );

drop policy if exists "owners and cohosts manage plan notes" on public.plan_notes;
create policy "owners and cohosts manage plan notes" on public.plan_notes
  for all to authenticated
  using (
    exists (
      select 1 from public.itineraries i
      where i.id = plan_notes.itinerary_id
        and (i.user_id = auth.uid() or public.is_itinerary_cohost(i.id, auth.uid()))
    )
  )
  with check (
    exists (
      select 1 from public.itineraries i
      where i.id = plan_notes.itinerary_id
        and (i.user_id = auth.uid() or public.is_itinerary_cohost(i.id, auth.uid()))
    )
  );

-- ── Backfill: copy every note as typed, then empty the open columns ────────

insert into public.stop_notes (activity_id, itinerary_id, note)
select a.id, a.itinerary_id, a.description
from public.activities a
where a.description is not null and btrim(a.description) <> ''
on conflict (activity_id) do nothing;

insert into public.plan_notes (itinerary_id, note)
select i.id, i.description
from public.itineraries i
where i.description is not null and btrim(i.description) <> ''
on conflict (itinerary_id) do nothing;

-- Only once the copies are in: a note that did not copy keeps its column.
update public.activities a
set description = null
where a.description is not null
  and (btrim(a.description) = '' or exists (select 1 from public.stop_notes n where n.activity_id = a.id));

update public.itineraries i
set description = null
where i.description is not null
  and (btrim(i.description) = '' or exists (select 1 from public.plan_notes n where n.itinerary_id = i.id));

-- ── Every later write ───────────────────────────────────────────────────────

create or replace function public.keep_stop_note()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  -- null (or the empty column written back as it was read): nothing to do.
  if new.description is null then
    return new;
  end if;

  if btrim(new.description) = '' then
    -- An empty string clears the note. A new stop has none to clear.
    if tg_op = 'UPDATE' then
      delete from stop_notes where activity_id = new.id;
    end if;
    new.description := null;
    return new;
  end if;

  insert into stop_notes (activity_id, itinerary_id, note, updated_at)
  values (new.id, new.itinerary_id, new.description, now())
  on conflict (activity_id) do update
    set note = excluded.note, itinerary_id = excluded.itinerary_id, updated_at = now();

  new.description := null;
  return new;
end;
$$;

revoke all on function public.keep_stop_note() from public;

drop trigger if exists activities_keep_stop_note on public.activities;
create trigger activities_keep_stop_note
  before insert or update of description on public.activities
  for each row execute function public.keep_stop_note();

create or replace function public.keep_plan_note()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.description is null then
    return new;
  end if;

  if btrim(new.description) = '' then
    if tg_op = 'UPDATE' then
      delete from plan_notes where itinerary_id = new.id;
    end if;
    new.description := null;
    return new;
  end if;

  insert into plan_notes (itinerary_id, note, updated_at)
  values (new.id, new.description, now())
  on conflict (itinerary_id) do update
    set note = excluded.note, updated_at = now();

  new.description := null;
  return new;
end;
$$;

revoke all on function public.keep_plan_note() from public;

drop trigger if exists itineraries_keep_plan_note on public.itineraries;
create trigger itineraries_keep_plan_note
  before insert or update of description on public.itineraries
  for each row execute function public.keep_plan_note();

-- ── Who gets the notes ──────────────────────────────────────────────────────

-- One row per note this person may see. activity_id is the stop; null is the
-- plan's own note.
create or replace function public.trip_notes(p_itinerary_id uuid, p_guest_token uuid default null)
returns table(activity_id uuid, note text)
language sql
stable
security definer
set search_path to 'public'
as $$
  with allowed as (
    select i.id
    from itineraries i
    where i.id = p_itinerary_id
      and (
        sees_plan_details(i.id, p_guest_token)
        or (i.show_notes_public and trip_extras_role(i.id, p_guest_token) is not null)
      )
  )
  select n.activity_id, n.note from allowed a join stop_notes n on n.itinerary_id = a.id
  union all
  select null::uuid, p.note from allowed a join plan_notes p on p.itinerary_id = a.id;
$$;

revoke all on function public.trip_notes(uuid, uuid) from public;
grant execute on function public.trip_notes(uuid, uuid) to anon, authenticated, service_role;
