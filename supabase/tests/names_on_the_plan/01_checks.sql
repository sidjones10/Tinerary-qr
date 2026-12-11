-- Story 58: first names only reach people on the plan.
do $$
declare
  trip uuid := '11111111-1111-4111-8111-111111111111';
  hidden uuid := '22222222-2222-4222-8222-222222222222';
  owner uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  invited uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  pending uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  stranger uuid := 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  guest_in uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  guest_no uuid := 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  guest_new uuid := '99999999-9999-4999-8999-999999999999';
  names text;
  n int;
begin
  insert into itineraries values (trip, owner, true, 'Austin'), (hidden, owner, false, 'Not shared');
  insert into profiles values (owner, 'Olu Owner', 'olu'), (invited, 'Ines Invited', 'ines'), (pending, 'Pat Pending', 'pat'), (stranger, 'Sol Stranger', 'sol');
  insert into itinerary_invitations values (trip, invited, 'accepted', now() - interval '3 hours'), (trip, pending, 'pending', now());
  insert into guest_rsvps values
    (trip, guest_in, 'Maya', 'going', now() - interval '2 hours'),
    (trip, guest_no, 'Dev', 'no', now() - interval '1 hour'),
    (hidden, guest_in, 'Maya', 'going', now());

  -- A visitor with the link and no answer: the counts, and no names at all.
  perform set_config('test.uid', '', true);
  select count(*), string_agg(first_name, '') into n, names from trip_whos_in(trip, guest_new);
  if n <> 3 then raise exception 'FAIL a visitor should still get 3 answers to count, got %', n; end if;
  if names <> '' then raise exception 'FAIL a visitor who is not on the plan was given names: %', names; end if;
  select string_agg(first_name, '') into names from trip_whos_in(trip, null);
  if names <> '' then raise exception 'FAIL a visitor with no device token was given names: %', names; end if;
  select count(*) into n from trip_whos_in(trip, guest_new) where is_you;
  if n <> 0 then raise exception 'FAIL a visitor was marked as having answered'; end if;

  -- Someone signed in who is not on the plan: the same.
  perform set_config('test.uid', stranger::text, true);
  select string_agg(first_name, '') into names from trip_whos_in(trip, null);
  if names <> '' then raise exception 'FAIL a signed-in stranger was given names: %', names; end if;

  -- A guest who answered sees everyone, and is marked as themselves.
  perform set_config('test.uid', '', true);
  select string_agg(first_name, ',' order by first_name) into names from trip_whos_in(trip, guest_in);
  if names <> 'Dev,Ines,Maya' then raise exception 'FAIL a guest who is in should see every first name, got %', names; end if;
  select string_agg(first_name, ',') into names from trip_whos_in(trip, guest_in) where is_you;
  if names <> 'Maya' then raise exception 'FAIL a guest should be marked as themselves, got %', names; end if;
  -- Saying "can't" is still an answer on this plan.
  select string_agg(first_name, ',' order by first_name) into names from trip_whos_in(trip, guest_no);
  if names <> 'Dev,Ines,Maya' then raise exception 'FAIL a guest who answered no should see the names, got %', names; end if;

  -- The organiser, someone who accepted and someone invited who has not answered yet all see names.
  foreach stranger in array array[owner, invited, pending] loop
    perform set_config('test.uid', stranger::text, true);
    select string_agg(first_name, ',' order by first_name) into names from trip_whos_in(trip, null);
    if names <> 'Dev,Ines,Maya' then raise exception 'FAIL % is on the plan and should see names, got %', stranger, names; end if;
  end loop;

  -- A trip that is not shared answers nothing to a visitor, even one who answered before.
  perform set_config('test.uid', '', true);
  select count(*) into n from trip_whos_in(hidden, guest_in);
  if n <> 0 then raise exception 'FAIL a trip that is not shared gave out answers'; end if;

  -- Only first names ever leave: no surname, no email.
  perform set_config('test.uid', owner::text, true);
  if exists (select 1 from trip_whos_in(trip, null) where first_name ~ '[ @]') then raise exception 'FAIL more than a first name left the function'; end if;

  raise notice 'names on the plan: all checks passed';
end $$;
