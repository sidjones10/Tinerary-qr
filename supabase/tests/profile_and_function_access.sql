-- Checks for 083 (private profile columns) and 103 (functions that trusted a
-- caller-supplied user id). Run in the SQL editor: it changes nothing and
-- always ends by raising, with PASS or FAIL in the message.
--
-- Replace the two ids with any two real profile ids before running.
do $t$
declare
  me constant uuid := 'ed9c6ce8-429f-4551-8d50-31007ca2dae3';
  other constant uuid := '46b3b64e-d7f7-4187-811b-6625cafa4460';
  n int;
  ok text := '';
  q text;
begin
  -- Logged out.
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
  foreach q in array array[
    'select count(email) from profiles',
    'select count(phone) from profiles',
    'select count(date_of_birth) from profiles',
    'select count(*) from (select * from profiles) s',
    'select count(*) from profiles where email is not null',
    'select count(*) from my_profile',
    'select count(*) from account_deletion_monitoring',
    format('select export_user_data(%L)', other),
    format('select count(*) from award_coins(%L, 1, ''x'', ''x'', null, null, null)', other),
    format('select cancel_account_deletion(%L)', other),
    format('select count(*) from toggle_like(%L, gen_random_uuid())', other),
    format('select count(*) from toggle_save(%L, gen_random_uuid())', other)
  ] loop
    begin
      execute q into n;
      raise exception 'FAIL logged out was allowed: %', q;
    exception when insufficient_privilege then ok := ok || '.';
    end;
  end loop;
  execute 'select count(name) from profiles' into n;
  if n = 0 then raise exception 'FAIL logged out cannot read names'; end if;

  -- Signed in as `me`.
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  foreach q in array array[
    'select count(email) from profiles',
    format('select export_user_data(%L)', me),
    format('select count(*) from toggle_like(%L, gen_random_uuid())', other),
    format('select count(*) from toggle_save(%L, gen_random_uuid())', other),
    format('select user_has_liked(%L, gen_random_uuid())::int', other)
  ] loop
    begin
      execute q into n;
      raise exception 'FAIL signed in was allowed: %', q;
    exception when insufficient_privilege then ok := ok || '.';
    end;
  end loop;
  execute 'select count(email) from my_profile' into n;
  if n <> 1 then raise exception 'FAIL my_profile returned % rows', n; end if;
  execute 'select count(*) from admin_profiles' into n;
  if n <> 0 then raise exception 'FAIL a non-admin read admin_profiles'; end if;
  execute format('select user_has_liked(%L, gen_random_uuid())::int', me) into n;
  execute format('update profiles set bio = bio where id = %L', other);
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL edited someone else''s profile'; end if;

  raise exception 'PASS (nothing changed): % refusals as expected', length(ok);
end $t$;
