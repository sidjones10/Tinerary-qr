-- The tables and helpers plan_role() and trip_whos_in() read, as they are in
-- production after migration 132, in an empty throwaway database.
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('test.uid', true), '')::uuid
$$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
drop function if exists public.trip_whos_in(uuid, uuid);
drop function if exists public.trip_whos_in(uuid, uuid, text);
drop table if exists guest_rsvps, guest_rsvps_removed, itinerary_attendees, itinerary_invitations, trip_addresses, profiles, itineraries cascade;
create table itineraries (id uuid primary key, user_id uuid not null, is_public boolean not null default true, show_on_discover boolean default false, ask_before_details boolean not null default false, title text);
create table profiles (id uuid primary key, name text, username text);
create table trip_addresses (itinerary_id uuid, address text, kind text);
create table itinerary_invitations (itinerary_id uuid, invitee_id uuid, inviter_id uuid, status text, joined_via text, held boolean not null default false, removed_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now());
create table itinerary_attendees (itinerary_id uuid, user_id uuid, role text default 'member', joined_at timestamptz default now());
create table guest_rsvps (itinerary_id uuid, guest_token uuid, first_name text, response text, joined_via text, held boolean not null default false, created_at timestamptz default now());
create table guest_rsvps_removed (itinerary_id uuid, guest_token uuid);
create or replace function itinerary_is_shareable(p_itinerary_id uuid) returns boolean language sql stable as $$
  select exists (select 1 from itineraries i where i.id = p_itinerary_id and i.is_public)
$$;
create or replace function is_itinerary_cohost(p_itinerary_id uuid, p_user_id uuid) returns boolean language sql stable as $$
  select exists (select 1 from itinerary_attendees a where a.itinerary_id = p_itinerary_id and a.user_id = p_user_id and a.role = 'cohost')
$$;
