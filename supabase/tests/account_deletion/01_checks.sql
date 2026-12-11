-- Story 36: one honest delete. Runs as a browser role where it matters.
insert into auth.users values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'maya@example.com'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'jo@example.com');
insert into profiles (id, username, name, email) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'maya', 'maya', 'maya@example.com'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'jo', 'jo', 'jo@example.com');

-- 1. Asking to delete schedules it 30 days out, for yourself only.
set role authenticated;
select set_config('test.uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false), set_config('test.role', 'authenticated', false);
do $$
declare d timestamptz;
begin
  d := request_account_deletion();
  if d is null or abs(extract(epoch from (d - (now() + interval '30 days')))) > 60 then
    raise exception 'FAIL deletion should be scheduled 30 days out, got %', d;
  end if;
end $$;
reset role;
do $$ begin
  if (select account_deleted_at from profiles where username = 'jo') is not null then
    raise exception 'FAIL asking to delete touched someone else';
  end if;
end $$;

-- 2. A second ask keeps the first date (no pushing it out by asking again).
update profiles set deletion_scheduled_for = now() + interval '12 days', account_deleted_at = now() - interval '18 days' where username = 'maya';
set role authenticated;
do $$ declare d timestamptz;
begin
  d := request_account_deletion();
  if abs(extract(epoch from (d - (now() + interval '12 days')))) > 60 then
    raise exception 'FAIL a second ask should keep the date already set, got %', d;
  end if;
end $$;

-- 3. The browser can't write the deletion dates itself.
do $$ begin
  begin
    update profiles set deletion_scheduled_for = now() - interval '1 day' where id = auth.uid();
    raise exception 'FAIL the browser set its own deletion date';
  exception when sqlstate '42501' then null;
  end;
  begin
    update profiles set deletion_scheduled_for = now() where username = 'jo';
    raise exception 'FAIL the browser scheduled someone else''s deletion';
  exception when sqlstate '42501' then null;
  end;
end $$;
-- Other profile columns still save as before.
update profiles set name = 'maya r' where id = auth.uid();

-- 4. Nobody in the browser can list who is being deleted or run the job.
do $$ begin
  begin perform * from get_accounts_needing_deletion_warning(); raise exception 'FAIL warning list open to the browser';
  exception when insufficient_privilege then null; end;
  begin perform * from get_accounts_scheduled_for_deletion(); raise exception 'FAIL deletion list open to the browser';
  exception when insufficient_privilege then null; end;
  begin perform mark_deletion_warning_sent(auth.uid()); raise exception 'FAIL mark warning open to the browser';
  exception when insufficient_privilege then null; end;
  begin perform * from delete_expired_accounts(); raise exception 'FAIL deletion job open to the browser';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role anon;
select set_config('test.uid', '', false), set_config('test.role', 'anon', false);
do $$ begin
  begin perform * from get_accounts_needing_deletion_warning(); raise exception 'FAIL warning list open to logged-out visitors';
  exception when insufficient_privilege then null; end;
  begin perform request_account_deletion(); raise exception 'FAIL logged-out visitor could ask to delete';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 5. The server's warning job still works.
set role service_role;
select set_config('test.role', 'service_role', false);
do $$ declare n int;
begin
  select count(*) into n from get_accounts_needing_deletion_warning();
  if n <> 0 then raise exception 'FAIL nothing is within 7 days yet, got %', n; end if;
end $$;
reset role;
update profiles set deletion_scheduled_for = now() + interval '6 days' where username = 'maya';
set role service_role;
do $$ declare n int;
begin
  select count(*) into n from get_accounts_needing_deletion_warning();
  if n <> 1 then raise exception 'FAIL the 7-day warning should find maya, got %', n; end if;
  perform mark_deletion_warning_sent('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  select count(*) into n from get_accounts_needing_deletion_warning();
  if n <> 0 then raise exception 'FAIL the warning should go once, got %', n; end if;
end $$;
reset role;

-- 6. "keep my account" cancels it, for yourself only, and clears the warning.
set role authenticated;
select set_config('test.uid', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', false), set_config('test.role', 'authenticated', false);
do $$ begin
  if keep_my_account() then raise exception 'FAIL jo had nothing to keep'; end if;
end $$;
select set_config('test.uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
do $$ begin
  if not keep_my_account() then raise exception 'FAIL keep my account should cancel'; end if;
end $$;
reset role;
do $$ begin
  if exists (select 1 from profiles where username = 'maya' and (account_deleted_at is not null or deletion_scheduled_for is not null or deletion_warning_sent_at is not null)) then
    raise exception 'FAIL keep my account should clear the deletion and the warning';
  end if;
end $$;

-- 7. The nightly job deletes only accounts whose date has passed.
update profiles set account_deleted_at = now() - interval '31 days', deletion_scheduled_for = now() - interval '1 day' where username = 'jo';
update profiles set account_deleted_at = now(), deletion_scheduled_for = now() + interval '30 days' where username = 'maya';
do $$ declare n int;
begin
  select deleted_count into n from delete_expired_accounts();
  if n <> 1 then raise exception 'FAIL the job should delete exactly one, got %', n; end if;
  if exists (select 1 from auth.users where email = 'jo@example.com') then raise exception 'FAIL jo should be gone'; end if;
  if not exists (select 1 from profiles where username = 'maya') then raise exception 'FAIL maya is still inside her 30 days'; end if;
end $$;
