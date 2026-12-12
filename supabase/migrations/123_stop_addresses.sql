-- Story 63: public plans can hide the exact address.
--
-- A public birthday dinner must not put someone's home address on discover.
--
--   * A stop's exact address moves out of activities.location into its own
--     table, stop_addresses, which nobody outside the plan can read.
--     activities.location keeps the area only: the place's name and the city
--     or neighbourhood, with house numbers, street addresses and zip codes
--     taken out ("rosario's, 910 S Alamo St, San Antonio, TX 78205" keeps
--     "rosario's, San Antonio, TX"). Anyone who can read the plan can read
--     that, as before.
--   * Writers do not change: whatever is written to activities.location is
--     kept, exactly as typed, in stop_addresses, and the column gets the
--     area. A write that leaves the column as it was changes nothing.
--   * trip_stop_addresses() hands the exact addresses to:
--       - the owner and co-hosts, always;
--       - people on the plan: answered "i'm in" or "maybe", with an account
--         or as a guest on this device;
--       - anyone who can open a plan that is not on discover (a private
--         plan shows full addresses to anyone with the link);
--       - anyone who can open a plan on discover whose owner switched on
--         "show exact addresses to everyone" (itineraries.show_exact_addresses,
--         off by default).
--
-- Nothing is deleted: every address typed so far is copied, as typed, into
-- stop_addresses before activities.location is narrowed to the area.

-- ── The switch ──────────────────────────────────────────────────────────────

alter table public.itineraries
  add column if not exists show_exact_addresses boolean not null default false;

comment on column public.itineraries.show_exact_addresses is
  'Story 63: on a plan listed on discover, show stop addresses to everyone. Off by default.';

-- ── The area of a place ─────────────────────────────────────────────────────
-- The same rule as stopArea() in lib/stop-address.ts.

create or replace function public.stop_area(p_place text)
returns text
language plpgsql
immutable
set search_path to 'public'
as $$
declare
  street constant text :=
    '\m\d{1,6}[a-z]?\s+([[:alnum:]_.''’-]+\s+){0,4}(street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|way|place|pl|court|ct|circle|cir|parkway|pkwy|highway|hwy|loop|terrace|ter|trail|trl|square|sq|plaza|alley|crescent)\M\.?';
  part text;
  kept text[] := '{}';
begin
  if p_place is null or btrim(p_place) = '' then
    return null;
  end if;
  foreach part in array regexp_split_to_array(p_place, '\s*,\s*') loop
    part := btrim(part);
    -- A part that starts with a house number: "910 s alamo".
    if part ~* '^\d+[a-z]?\s+\S' then
      continue;
    end if;
    part := regexp_replace(part, street, ' ', 'gi');
    part := regexp_replace(part, '(^|\s)\d{5}(-\d{4})?(?=\s|$)', ' ', 'g');
    part := btrim(regexp_replace(part, '\s+', ' ', 'g'));
    if part <> '' then
      kept := kept || part;
    end if;
  end loop;
  return nullif(array_to_string(kept, ', '), '');
end;
$$;

grant execute on function public.stop_area(text) to anon, authenticated, service_role;

-- ── Where exact addresses live ──────────────────────────────────────────────

create table if not exists public.stop_addresses (
  activity_id uuid primary key
    references public.activities(id) on delete cascade
    -- Filled from a BEFORE INSERT trigger on activities, so checked at commit.
    deferrable initially deferred,
  itinerary_id uuid not null references public.itineraries(id) on delete cascade,
  address text not null,
  updated_at timestamptz not null default now()
);

create index if not exists stop_addresses_itinerary_idx on public.stop_addresses (itinerary_id);

alter table public.stop_addresses enable row level security;

revoke all on public.stop_addresses from anon, authenticated;
grant select, insert, update, delete on public.stop_addresses to authenticated;
grant all on public.stop_addresses to service_role;

-- The owner and co-hosts read and edit them directly; everyone else goes
-- through trip_stop_addresses().
drop policy if exists "owners and cohosts manage stop addresses" on public.stop_addresses;
create policy "owners and cohosts manage stop addresses" on public.stop_addresses
  for all to authenticated
  using (
    exists (
      select 1 from public.itineraries i
      where i.id = stop_addresses.itinerary_id
        and (i.user_id = auth.uid() or public.is_itinerary_cohost(i.id, auth.uid()))
    )
  )
  with check (
    exists (
      select 1 from public.itineraries i
      join public.activities a on a.id = stop_addresses.activity_id and a.itinerary_id = i.id
      where i.id = stop_addresses.itinerary_id
        and (i.user_id = auth.uid() or public.is_itinerary_cohost(i.id, auth.uid()))
    )
  );

-- ── Backfill: copy every address as typed, then keep the area ──────────────

insert into public.stop_addresses (activity_id, itinerary_id, address)
select a.id, a.itinerary_id, btrim(a.location)
from public.activities a
where a.location is not null and btrim(a.location) <> ''
on conflict (activity_id) do nothing;

update public.activities a
set location = public.stop_area(a.location)
where a.location is not null
  and a.location is distinct from public.stop_area(a.location);

-- ── Every later write ───────────────────────────────────────────────────────

create or replace function public.keep_stop_address()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  -- Written back as it was read (an editor passing the whole row): nothing to do.
  if tg_op = 'UPDATE' and new.location is not distinct from old.location then
    return new;
  end if;

  if new.location is null or btrim(new.location) = '' then
    delete from stop_addresses where activity_id = new.id;
    new.location := null;
    return new;
  end if;

  insert into stop_addresses (activity_id, itinerary_id, address, updated_at)
  values (new.id, new.itinerary_id, btrim(new.location), now())
  on conflict (activity_id) do update
    set address = excluded.address, itinerary_id = excluded.itinerary_id, updated_at = now();

  new.location := stop_area(new.location);
  return new;
end;
$$;

revoke all on function public.keep_stop_address() from public;

drop trigger if exists activities_keep_stop_address on public.activities;
create trigger activities_keep_stop_address
  before insert or update of location on public.activities
  for each row execute function public.keep_stop_address();

-- ── Who gets the exact addresses ────────────────────────────────────────────

create or replace function public.trip_stop_addresses(p_itinerary_id uuid, p_guest_token uuid default null)
returns table(activity_id uuid, address text)
language sql
stable
security definer
set search_path to 'public'
as $$
  with trip as (
    select i.id, i.user_id, coalesce(i.show_on_discover, false) as listed, i.show_exact_addresses
    from itineraries i
    where i.id = p_itinerary_id
  ),
  -- Can this person open the plan at all?
  can_open as (
    select t.*,
      (
        t.user_id = auth.uid()
        or public.is_itinerary_cohost(t.id, auth.uid())
        or exists (select 1 from itineraries i where i.id = t.id and i.is_public = true)
        or exists (select 1 from itinerary_invitations v where v.itinerary_id = t.id and v.invitee_id = auth.uid())
        or exists (select 1 from itinerary_attendees a where a.itinerary_id = t.id and a.user_id = auth.uid())
      ) as opens
    from trip t
  ),
  -- Owner, co-host, or someone who said "i'm in" or "maybe".
  on_plan as (
    select c.*,
      (
        c.user_id = auth.uid()
        or public.is_itinerary_cohost(c.id, auth.uid())
        or exists (
          select 1 from itinerary_invitations v
          where v.itinerary_id = c.id and v.invitee_id = auth.uid()
            and v.status in ('accepted', 'tentative')
        )
        or exists (
          select 1 from itinerary_attendees a
          where a.itinerary_id = c.id and a.user_id = auth.uid()
            and not exists (
              select 1 from itinerary_invitations v
              where v.itinerary_id = c.id and v.invitee_id = auth.uid()
                and v.status not in ('accepted', 'tentative')
            )
        )
        or (
          p_guest_token is not null and exists (
            select 1 from guest_rsvps g
            where g.itinerary_id = c.id and g.guest_token = p_guest_token
              and g.response in ('going', 'maybe')
          )
        )
      ) as is_on_plan
    from can_open c
  )
  select s.activity_id, s.address
  from on_plan p
  join stop_addresses s on s.itinerary_id = p.id
  where p.opens and (p.is_on_plan or not p.listed or p.show_exact_addresses);
$$;

revoke all on function public.trip_stop_addresses(uuid, uuid) from public;
grant execute on function public.trip_stop_addresses(uuid, uuid) to anon, authenticated, service_role;
