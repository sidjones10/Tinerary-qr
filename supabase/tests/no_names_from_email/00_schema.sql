-- The tables handle_new_user() and migration 113 touch, as they are in
-- production, in an empty throwaway database.
create schema if not exists auth;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
drop table if exists public.profile_names_from_email cascade;
drop table if exists public.profiles cascade;
drop table if exists auth.users cascade;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique,
  name text,
  username text unique,
  bio text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
-- Before the migration: the old function and its trigger, as live on 11 Dec.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  insert into public.profiles (id, email, name, username, created_at, updated_at)
  values (new.id, new.email,
    coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1) || '_' || substring(new.id::text from 1 for 8)),
    now(), now())
  on conflict (id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Accounts made under the old function.
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000000001', 'laurenmartinez0929@gmail.com', '{}'),                                -- name and username from the email
  ('a0000000-0000-4000-8000-000000000002', 'qa-test-dani@example.com', '{"name": ""}'),                         -- start flow: name empty, username from the email
  ('a0000000-0000-4000-8000-000000000003', 'maya.o@example.com', '{"name": "Maya Okafor", "username": "mayao"}'), -- typed both
  ('a0000000-0000-4000-8000-000000000004', 'jt@example.com', '{"name": "jt"}');                                  -- the app put the handle in as the name
update public.profiles set bio = 'keep me' where id = 'a0000000-0000-4000-8000-000000000001';
