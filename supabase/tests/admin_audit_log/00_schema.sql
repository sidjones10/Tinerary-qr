-- The tables migration 117 touches, in an empty throwaway database, shaped
-- like production on 11 Dec 2026 (only the columns the checks use).
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('test.uid', true), '')::uuid
$$;
drop table if exists public.admin_audit_logs, public.site_content, public.itineraries, public.profiles cascade;
create table public.profiles (
  id uuid primary key, name text, username text, bio text, email text,
  is_admin boolean default false, role text default 'user',
  is_suspended boolean default false, followers_count int default 0, updated_at timestamptz default now()
);
create table public.itineraries (
  id uuid primary key, user_id uuid not null, title text, is_public boolean default true,
  is_featured boolean default false, show_on_discover boolean default true,
  start_date date, link_token text, updated_at timestamptz default now()
);
create table public.site_content (key text primary key, title text, body text, updated_at timestamptz, updated_by uuid);
create or replace function public.is_admin(user_uuid uuid) returns boolean language sql stable as $$
  select exists (select 1 from public.profiles where id = user_uuid and (is_admin = true or role = 'admin'))
$$;
-- From migration 043, as production has it.
create table public.admin_audit_logs (
  id uuid default gen_random_uuid() primary key,
  actor_id uuid not null references auth.users(id) on delete set null,
  action text not null,
  target_id text,
  metadata jsonb default '{}'::jsonb,
  ip_address text,
  created_at timestamptz default now()
);
