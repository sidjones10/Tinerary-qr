-- A bare stand-in for the parts of the real database that the link
-- migrations touch. Only used by scripts/test-private-links.sh.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end;
$$;

create table itineraries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default gen_random_uuid(),
  title text not null,
  kind text,
  is_public boolean default true,
  show_on_discover boolean default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
