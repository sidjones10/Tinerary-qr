-- The tables and helpers story 67's functions read, in an empty throwaway database.
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('test.uid', true), '')::uuid
$$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
drop table if exists discover_events, itineraries cascade;
create table itineraries (
  id uuid primary key, user_id uuid not null, slug text, title text,
  is_public boolean not null default true, show_on_discover boolean default true,
  hidden_from_discover boolean default false, stolen_from_id uuid,
  created_at timestamptz not null default now()
);
create or replace function is_admin(p uuid) returns boolean language sql stable as $$
  select p = 'adadadad-adad-4dad-8dad-adadadadadad'::uuid
$$;
