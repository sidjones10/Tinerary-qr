-- What the account deletion functions read, in an empty throwaway database,
-- shaped like production on 11 Dec 2026 (migration 005 plus the archived
-- warning columns and functions).
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('test.uid', true), '')::uuid
$$;
create or replace function auth.role() returns text language sql stable as $$
  select nullif(current_setting('test.role', true), '')
$$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
drop table if exists profiles cascade;
drop table if exists auth.users cascade;
create table auth.users (id uuid primary key, email text);
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text,
  name text,
  email text,
  account_deleted_at timestamptz,
  deletion_scheduled_for timestamptz,
  deletion_warning_sent_at timestamptz
);
grant usage on schema public, auth to anon, authenticated, service_role;
grant select, update on profiles to authenticated;
grant select on profiles to anon;
grant all on profiles to service_role;
grant execute on function auth.uid(), auth.role() to anon, authenticated, service_role;

-- The production versions of the old functions, open to everyone as they are today.
create or replace function get_accounts_needing_deletion_warning()
returns table (user_id uuid, email text, name text, username text, deletion_scheduled_for timestamptz, days_until_deletion int)
language plpgsql security definer as $$
begin
  return query select p.id, p.email, p.name, p.username, p.deletion_scheduled_for,
    extract(day from (p.deletion_scheduled_for - now()))::int
  from profiles p
  where p.account_deleted_at is not null and p.deletion_scheduled_for is not null
    and p.deletion_scheduled_for <= now() + interval '7 days' and p.deletion_scheduled_for > now()
    and p.deletion_warning_sent_at is null;
end $$;
create or replace function get_accounts_scheduled_for_deletion()
returns table (user_id uuid, email text) language plpgsql security definer as $$
begin
  return query select p.id, p.email from profiles p where p.account_deleted_at is not null;
end $$;
create or replace function mark_deletion_warning_sent(user_id uuid) returns boolean
language plpgsql security definer as $$
begin
  update profiles set deletion_warning_sent_at = now()
  where id = user_id and account_deleted_at is not null and deletion_warning_sent_at is null;
  return found;
end $$;
create or replace function delete_expired_accounts() returns table (deleted_count int, account_ids uuid[])
language plpgsql security definer as $$
declare ids uuid[]; n int;
begin
  select array_agg(id) into ids from profiles
  where deletion_scheduled_for is not null and deletion_scheduled_for <= now() and account_deleted_at is not null;
  n := coalesce(array_length(ids, 1), 0);
  if n > 0 then delete from auth.users where id = any(ids); end if;
  return query select n, ids;
end $$;
create or replace function cancel_account_deletion(user_id uuid) returns boolean
language plpgsql security definer as $$
begin
  update profiles set account_deleted_at = null, deletion_scheduled_for = null, deletion_warning_sent_at = null
  where id = user_id and account_deleted_at is not null;
  return found;
end $$;
