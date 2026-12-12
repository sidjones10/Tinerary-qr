-- Minimal stand-in for the production tables the seed loader writes to.
-- Column names and defaults match production (checked 12 Dec 2026).
set client_min_messages = warning;
drop table if exists public.activities, public.itineraries, public.profiles cascade;
create extension if not exists "uuid-ossp";
create table public.profiles (id uuid primary key default uuid_generate_v4(), username text, name text);
create table public.itineraries (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references public.profiles(id),
  title text not null, description text, location text, kind text,
  start_date date, end_date date, date_tbd boolean not null default false,
  is_public boolean default false, show_on_discover boolean not null default false,
  invitations_enabled boolean not null default true, cover_image_url text,
  slug text not null default md5(random()::text),
  created_at timestamptz default now()
);
create table public.activities (
  id uuid primary key default uuid_generate_v4(),
  itinerary_id uuid not null references public.itineraries(id) on delete cascade,
  user_id uuid, title text not null, description text, location text,
  day text, order_index integer default 0, type text default 'activity', start_time timestamptz
);
