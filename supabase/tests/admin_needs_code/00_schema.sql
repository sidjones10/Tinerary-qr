-- Just enough of the live database for migration 139.
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; grant usage on schema auth to anon, authenticated, service_role;
create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
create function auth.role() returns text language sql stable as $$ select auth.jwt() ->> 'role' $$;

create table profiles (id uuid primary key, name text, is_admin boolean default false, role text default 'user');
create table itineraries (id uuid primary key, user_id uuid, title text, is_public boolean default true, is_featured boolean default false);
create table admin_audit_logs (id int);
create table error_logs (id int);
create table founders_list (id int);
create table issues (id int);
create table itinerary_reports (id int);
create table journal_posts (id int);
create table login_events (id int);
create table user_reports (id int);
create table comments (id int, user_id uuid);
create table notifications (id int, user_id uuid);
create table saved_itineraries (id int, user_id uuid);
create table user_interactions (id int, user_id uuid);
create function trip_extras_role(uuid) returns text language sql stable as $$ select null::text $$;
create function is_admin(user_uuid uuid) returns boolean language plpgsql security definer as $$
begin return exists (select 1 from profiles where id = user_uuid and (is_admin = true or role = 'admin')); end $$;

do $$
declare r record; own text; chk text;
begin
  for r in select * from (values
    ('admin_audit_logs','Admins can read audit logs','select',false), ('comments','Admins can delete any comment','delete',true),
    ('error_logs','Admins can update error logs','update',false), ('error_logs','Admins can view error logs','select',false),
    ('founders_list','Admins can read founders list','select',false), ('issues','Admins manage issues','all',false),
    ('itineraries','Admins can delete any itinerary','delete',true), ('itineraries','Admins can update any itinerary','update',false),
    ('itinerary_reports','Admins can update reports','update',false), ('itinerary_reports','Admins can view all reports','select',false),
    ('journal_posts','Admins manage journal posts','all',false), ('login_events','Admins can view all login events','select',false),
    ('notifications','Admins can delete any notification','delete',true), ('profiles','Admins can delete any profile','delete',false),
    ('profiles','Admins can update any profile','update',false), ('saved_itineraries','Admins can delete any saved item','delete',true),
    ('user_interactions','Admins can delete any interaction','delete',true), ('user_reports','Admins can update user reports','update',false),
    ('user_reports','Admins can view all user reports','select',false)
  ) v(t, n, c, owned) loop
    own := case when r.owned then 'auth.uid() = user_id or ' else '' end;
    execute format('alter table %I enable row level security', r.t);
    execute format('create policy %I on %I for %s using (%sexists (select 1 from profiles p where p.id = auth.uid() and (p.is_admin = true or p.role = ''admin'')))', r.n, r.t, r.c, own);
  end loop;
end $$;
create policy "anyone reads profiles" on profiles for select using (true);
create policy "own profile" on profiles for update using (auth.uid() = id);
create policy "public trips" on itineraries for select using (is_public);
create policy "own trips" on itineraries for update using (auth.uid() = user_id);
grant all on all tables in schema public to anon, authenticated, service_role;

insert into profiles values ('00000000-0000-4000-8000-00000000000a','Admin',true,'admin'), ('00000000-0000-4000-8000-00000000000b','Maya',false,'user');
insert into itineraries values ('00000000-0000-4000-8000-0000000000a1','00000000-0000-4000-8000-00000000000a','admins own'), ('00000000-0000-4000-8000-0000000000b1','00000000-0000-4000-8000-00000000000b','mayas');
insert into admin_audit_logs values (1); insert into login_events values (1); insert into founders_list values (1);
