create trigger t_featured before insert or update on itineraries for each row execute function guard_itinerary_is_featured();
create function pg_temp.act(who text, level text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000000' || who, 'role', 'authenticated', 'aal', level)::text, false) $$;
create function pg_temp.want(label text, got bigint, expected bigint) returns void language plpgsql as $$
begin if got is distinct from expected then raise exception '%: got %, expected %', label, got, expected; end if; end $$;
create function pg_temp.renamed(who text) returns bigint language plpgsql as $$
declare n bigint; begin update profiles set name = name || '.' where id = ('00000000-0000-4000-8000-00000000000' || who)::uuid; get diagnostics n = row_count; return n; end $$;
create function pg_temp.featured() returns bigint language plpgsql as $$
declare n bigint; begin update itineraries set is_featured = true where user_id = auth.uid(); select count(*) into n from itineraries where is_featured; return n; end $$;

set role authenticated;

-- An admin who gave only a password.
select pg_temp.act('a', 'aal1');
select pg_temp.want('no code: is_admin', is_admin(auth.uid())::int, 0);
select pg_temp.want('no code: is_current_user_admin', is_current_user_admin()::int, 0);
select pg_temp.want('no code: viewer', plan_viewer_is_admin()::int, 0);
select pg_temp.want('no code: trip extras', trip_extra_visible(null, 'notes')::int, 0);
select pg_temp.want('no code: audit log', (select count(*) from admin_audit_logs), 0);
select pg_temp.want('no code: sign-ins', (select count(*) from login_events), 0);
select pg_temp.want('no code: founders list', (select count(*) from founders_list), 0);
select pg_temp.want('no code: change someone else', pg_temp.renamed('b'), 0);
select pg_temp.want('no code: change yourself', pg_temp.renamed('a'), 1);
select pg_temp.want('no code: feature a trip', pg_temp.featured(), 0);

-- The same admin with the code.
select pg_temp.act('a', 'aal2');
select pg_temp.want('code: is_admin', is_admin(auth.uid())::int, 1);
select pg_temp.want('code: is_current_user_admin', is_current_user_admin()::int, 1);
select pg_temp.want('code: trip extras', trip_extra_visible(null, 'notes')::int, 1);
select pg_temp.want('code: audit log', (select count(*) from admin_audit_logs), 1);
select pg_temp.want('code: sign-ins', (select count(*) from login_events), 1);
select pg_temp.want('code: change someone else', pg_temp.renamed('b'), 1);
select pg_temp.want('code: feature a trip', pg_temp.featured(), 1);

-- A code doesn't make anyone an admin.
select pg_temp.act('b', 'aal2');
select pg_temp.want('not admin: is_admin', is_admin(auth.uid())::int, 0);
select pg_temp.want('not admin: audit log', (select count(*) from admin_audit_logs), 0);
select pg_temp.want('not admin: change someone else', pg_temp.renamed('a'), 0);
select pg_temp.want('asking about someone else', is_admin('00000000-0000-4000-8000-00000000000a')::int, 1);

-- Signed out, and the server.
select set_config('request.jwt.claims', '', false);
set role anon;
select pg_temp.want('signed out: is_admin', is_admin(auth.uid())::int, 0);
select pg_temp.want('signed out: audit log', (select count(*) from admin_audit_logs), 0);
set role service_role;
select pg_temp.want('server: asks about the admin', is_admin('00000000-0000-4000-8000-00000000000a')::int, 1);
reset role;
