-- The few tables and helpers trip_whos_in() reads, as they are in production,
-- in an empty throwaway database.
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('test.uid', true), '')::uuid
$$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
drop table if exists guest_rsvps, itinerary_attendees, itinerary_invitations, profiles, itineraries cascade;
create table itineraries (id uuid primary key, user_id uuid not null, is_public boolean not null default true, title text);
create table profiles (id uuid primary key, name text, username text);
create table itinerary_invitations (itinerary_id uuid, invitee_id uuid, status text, updated_at timestamptz default now());
create table itinerary_attendees (itinerary_id uuid, user_id uuid, role text default 'member', joined_at timestamptz default now());
create table guest_rsvps (itinerary_id uuid, guest_token uuid, first_name text, response text, created_at timestamptz default now());
create or replace function itinerary_is_shareable(p_itinerary_id uuid) returns boolean language sql stable as $$
  select exists (select 1 from itineraries i where i.id = p_itinerary_id and i.is_public)
$$;
