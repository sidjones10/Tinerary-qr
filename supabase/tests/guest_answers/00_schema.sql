-- The tables and helpers the guest answer functions read, in an empty
-- throwaway database. guest_rsvps itself comes from migration 082.
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('test.uid', true), '')::uuid
$$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
drop table if exists guest_rsvp_rate, guest_rsvps_removed, guest_rsvps, itinerary_attendees, itinerary_invitations, profiles, itineraries cascade;
create table itineraries (id uuid primary key, user_id uuid not null, is_public boolean not null default true, title text);
create table profiles (id uuid primary key, name text, username text);
create table itinerary_invitations (itinerary_id uuid, invitee_id uuid, status text, updated_at timestamptz default now());
create table itinerary_attendees (itinerary_id uuid, user_id uuid, role text default 'member', joined_at timestamptz default now());
create or replace function can_view_profile(p_viewer uuid, p_owner uuid) returns boolean language sql stable as $$ select true $$;
