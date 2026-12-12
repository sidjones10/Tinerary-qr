-- What migration 125 reads, in an empty throwaway database.
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('test.uid', true), '')::uuid
$$;
grant usage on schema auth to public;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
grant usage on schema public to anon, authenticated;
drop table if exists itinerary_cover_media, itinerary_reports, profiles, itineraries cascade;
create extension if not exists pgcrypto;
create table itineraries (
  id uuid primary key, user_id uuid not null, title text,
  is_public boolean not null default true, show_on_discover boolean not null default true,
  hidden_from_discover boolean not null default false
);
create table profiles (id uuid primary key, name text, is_admin boolean default false, role text);
create table itinerary_reports (
  id uuid primary key default gen_random_uuid(),
  itinerary_id uuid references itineraries(id) on delete cascade not null,
  reporter_id uuid not null, reason text not null,
  status text not null default 'pending' check (status in ('pending', 'reviewed', 'resolved', 'dismissed'))
);
-- In Supabase both roles can read itineraries (its own policies decide which rows).
grant select on itineraries to anon, authenticated;
