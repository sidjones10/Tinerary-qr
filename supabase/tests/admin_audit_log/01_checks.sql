-- Story 79: admin actions made with an admin's own session are recorded by
-- the database, and no entry can be changed or removed.
do $$
declare
  sid uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';   -- admin
  lauren uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'; -- ordinary user
  trip uuid := '11111111-1111-4111-8111-111111111111';
  sids_trip uuid := '22222222-2222-4222-8222-222222222222';
  e record;
begin
  insert into auth.users values (sid), (lauren);
  insert into profiles (id, name, username, is_admin, role) values (sid, 'Sid', 'sid', true, 'admin');
  insert into profiles (id, name, username, bio, email) values (lauren, 'Lauren', 'laurenm', 'old bio', 'l@example.com');
  insert into itineraries (id, user_id, title, start_date) values (trip, lauren, 'nola', '2027-02-04');
  insert into itineraries (id, user_id, title) values (sids_trip, sid, 'sid''s plan');
  insert into site_content (key, title, body) values ('faq', 'faq', 'old');

  -- An admin edits someone's profile: recorded with before/after of what changed.
  perform set_config('test.uid', sid::text, true);
  update profiles set bio = 'new bio', followers_count = 9 where id = lauren;
  select * into e from admin_audit_logs order by created_at desc, id limit 1;
  if e.action is distinct from 'user_edited' or e.actor_id is distinct from sid or e.target_id is distinct from lauren::text then
    raise exception 'FAIL editing a user should log user_edited by sid on lauren, got % % %', e.action, e.actor_id, e.target_id;
  end if;
  if e.metadata->'before' <> '{"bio": "old bio"}'::jsonb or e.metadata->'after' <> '{"bio": "new bio"}'::jsonb then
    raise exception 'FAIL before/after should hold only bio, got %', e.metadata;
  end if;
  if e.metadata->>'target_label' <> 'laurenm' or e.metadata->>'target_type' <> 'user' then
    raise exception 'FAIL target should be user laurenm, got %', e.metadata;
  end if;
end $$;

do $$
declare
  sid uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  lauren uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  trip uuid := '11111111-1111-4111-8111-111111111111';
  sids_trip uuid := '22222222-2222-4222-8222-222222222222';
  n int;
  a text;
  m jsonb;
  start int;
begin
  perform set_config('test.uid', sid::text, true);
  select count(*) into start from admin_audit_logs;

  -- Granting and removing admin.
  update profiles set is_admin = true, role = 'admin' where id = lauren;
  select action, metadata into a, m from admin_audit_logs order by created_at desc, id desc limit 1;
  select count(*) into n from admin_audit_logs where action = 'admin_granted' and target_id = lauren::text;
  if n <> 1 then raise exception 'FAIL making lauren admin should log one admin_granted, got %', n; end if;
  update profiles set is_admin = false, role = 'user' where id = lauren;
  select count(*) into n from admin_audit_logs where action = 'admin_removed' and target_id = lauren::text
    and metadata->'before'->>'is_admin' = 'true' and metadata->'after'->>'is_admin' = 'false';
  if n <> 1 then raise exception 'FAIL removing admin should log admin_removed with before/after, got %', n; end if;

  -- Email changes are recorded as changed, never with the address.
  update profiles set email = 'new@example.com' where id = lauren;
  select metadata into m from admin_audit_logs where action = 'user_edited' and metadata->'after' ? 'email';
  if m::text like '%example.com%' then raise exception 'FAIL an email address was written to the audit log: %', m; end if;

  -- Trips: featured, hidden from discover, made private, deleted.
  update itineraries set is_featured = true where id = trip;
  update itineraries set show_on_discover = false where id = trip;
  update itineraries set is_public = false where id = trip;
  delete from itineraries where id = trip;
  select count(*) into n from admin_audit_logs
   where target_id = trip::text
     and action in ('trip_featured', 'trip_hidden_from_discover', 'trip_made_private', 'trip_deleted');
  if n <> 4 then raise exception 'FAIL expected 4 trip entries, got %', n; end if;
  select metadata into m from admin_audit_logs where action = 'trip_deleted';
  if m->>'target_label' <> 'nola' or m->'before'->>'title' <> 'nola' then
    raise exception 'FAIL a deleted trip should keep its title, got %', m;
  end if;

  -- Site settings (site_content).
  update site_content set body = 'new' where key = 'faq';
  select count(*) into n from admin_audit_logs where action = 'settings_changed' and target_id = 'faq'
    and metadata->'before'->>'body' = 'old' and metadata->'after'->>'body' = 'new';
  if n <> 1 then raise exception 'FAIL changing site content should log settings_changed, got %', n; end if;

  -- Not admin actions: an admin's own profile or plan, a no-op update, a non-admin's own edits.
  select count(*) into start from admin_audit_logs;
  update profiles set bio = 'me' where id = sid;
  update itineraries set title = 'mine' where id = sids_trip;
  update profiles set bio = bio where id = lauren;
  perform set_config('test.uid', lauren::text, true);
  update profiles set bio = 'lauren edits herself' where id = lauren;
  perform set_config('test.uid', '', true); -- service role: logged by the route instead
  update profiles set bio = 'service role' where id = lauren;
  select count(*) into n from admin_audit_logs;
  if n <> start then raise exception 'FAIL % entries were logged for edits that are not admin actions', n - start; end if;

  -- Entries cannot be changed or removed, even by the service role.
  begin
    update admin_audit_logs set action = 'nothing';
    raise exception 'FAIL an audit entry was changed';
  exception when sqlstate '42501' then null;
  end;
  begin
    delete from admin_audit_logs;
    raise exception 'FAIL an audit entry was deleted';
  exception when sqlstate '42501' then null;
  end;
  begin
    truncate admin_audit_logs;
    raise exception 'FAIL the audit log was truncated';
  exception when sqlstate '42501' then null;
  end;

  -- An admin who has entries can still be deleted; their entries stay.
  select count(*) into start from admin_audit_logs where actor_id = sid;
  delete from auth.users where id = sid;
  select count(*) into n from admin_audit_logs where actor_id = sid;
  if n <> start or n = 0 then raise exception 'FAIL entries should outlive their admin, had % now %', start, n; end if;
end $$;
