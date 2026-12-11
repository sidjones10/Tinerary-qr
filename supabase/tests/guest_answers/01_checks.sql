-- Story 56: guest answers can't be padded.
do $$
declare
  trip uuid := '11111111-1111-4111-8111-111111111111';
  other_trip uuid := '22222222-2222-4222-8222-222222222222';
  owner uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  stranger uuid := 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  phone uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  laptop uuid := 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  third uuid := '99999999-9999-4999-8999-999999999999';
  busy uuid := '77777777-7777-4777-8777-777777777777';
  n int;
  m int;
  names text;
  an_id uuid;
  ok boolean;
begin
  insert into itineraries values (trip, owner, true, 'Austin'), (other_trip, stranger, true, 'Someone else''s');
  insert into profiles values (owner, 'Olu Owner', 'olu'), (stranger, 'Sol Stranger', 'sol');
  perform set_config('test.uid', '', true);
  perform set_config('request.headers', '{"x-forwarded-for":"203.0.113.7, 10.0.0.1"}', true);

  -- The same device answering again changes its one answer.
  perform guest_rsvp_respond(trip, phone, 'test priya', 'going');
  perform guest_rsvp_respond(trip, phone, 'test priya', 'going');
  perform guest_rsvp_respond(trip, phone, 'test priya', 'maybe');
  select count(*), max(response) into n, names from guest_rsvps where itinerary_id = trip;
  if n <> 1 then raise exception 'FAIL one device answered three times and left % answers', n; end if;
  if names <> 'maybe' then raise exception 'FAIL the device''s last answer should stand, got %', names; end if;

  -- Names are trimmed and whitespace inside them collapses.
  perform guest_rsvp_respond(trip, phone, E'  test \t  priya \n', 'going');
  select first_name into names from guest_rsvps where itinerary_id = trip and guest_token = phone;
  if names <> 'test priya' then raise exception 'FAIL the name was not tidied: "%"', names; end if;

  -- 40 characters at most, counted after tidying.
  perform guest_rsvp_respond(trip, phone, repeat('a', 20) || '      ' || repeat('b', 19), 'going');
  begin
    perform guest_rsvp_respond(trip, phone, repeat('a', 41), 'going');
    raise exception 'FAIL a 41 character name was accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform guest_rsvp_respond(trip, phone, E' \t ', 'going');
    raise exception 'FAIL a name of only spaces was accepted';
  exception when sqlstate '22023' then null;
  end;
  perform guest_rsvp_respond(trip, phone, 'test priya', 'going');

  -- Two other devices, one using the same name: all three are kept.
  perform guest_rsvp_respond(trip, laptop, 'Test  Priya', 'going');
  perform guest_rsvp_respond(trip, third, 'Dev', 'maybe');
  select count(*) into n from guest_rsvps where itinerary_id = trip;
  if n <> 3 then raise exception 'FAIL two devices with one name should both be kept, % answers', n; end if;

  -- The organiser sees the two marked as possible duplicates, and not the third.
  perform set_config('test.uid', owner::text, true);
  select count(*), count(*) filter (where possible_duplicate) into n, m from trip_guest_answers(trip);
  if n <> 3 or m <> 2 then raise exception 'FAIL the organiser should see 3 answers with 2 marked, got % and %', n, m; end if;
  select string_agg(first_name, ',') into names from trip_guest_answers(trip) where not possible_duplicate;
  if names <> 'Dev' then raise exception 'FAIL only Dev should be unmarked, got %', names; end if;

  -- Nobody else gets that list: not a guest, not another signed-in person.
  perform set_config('test.uid', '', true);
  select count(*) into n from trip_guest_answers(trip);
  if n <> 0 then raise exception 'FAIL a signed-out visitor read the organiser''s list'; end if;
  perform set_config('test.uid', stranger::text, true);
  select count(*) into n from trip_guest_answers(trip);
  if n <> 0 then raise exception 'FAIL a stranger read the organiser''s list'; end if;

  -- Only the organiser can remove an answer.
  select id into an_id from guest_rsvps where itinerary_id = trip and guest_token = laptop;
  select guest_rsvp_remove(an_id) into ok;
  if ok then raise exception 'FAIL a stranger removed an answer'; end if;
  perform set_config('test.uid', '', true);
  select guest_rsvp_remove(an_id) into ok;
  if ok then raise exception 'FAIL a signed-out visitor removed an answer'; end if;
  select count(*) into n from guest_rsvps where itinerary_id = trip;
  if n <> 3 then raise exception 'FAIL an answer went missing'; end if;

  -- The organiser removes it: gone from the plan, kept in the removed table.
  perform set_config('test.uid', owner::text, true);
  select guest_rsvp_remove(an_id) into ok;
  if not ok then raise exception 'FAIL the organiser could not remove an answer'; end if;
  select count(*) into n from guest_rsvps where itinerary_id = trip;
  if n <> 2 then raise exception 'FAIL the removed answer is still counted'; end if;
  select count(*) into n from trip_whos_in(trip, phone);
  if n <> 2 then raise exception 'FAIL who''s in still lists the removed answer'; end if;
  select count(*) into n from guest_rsvps_removed where id = an_id and first_name = 'Test Priya' and removed_by = owner;
  if n <> 1 then raise exception 'FAIL the removed answer was destroyed instead of kept'; end if;
  select count(*) filter (where possible_duplicate) into m from trip_guest_answers(trip);
  if m <> 0 then raise exception 'FAIL one test priya is left and is still marked'; end if;

  -- One device: 10 answers or changes in 10 minutes, then it has to wait.
  perform set_config('test.uid', '', true);
  perform set_config('request.headers', '{"x-forwarded-for":"198.51.100.1"}', true);
  for i in 1..10 loop
    perform guest_rsvp_respond(trip, busy, 'Busy', case when i % 2 = 0 then 'going' else 'maybe' end);
  end loop;
  begin
    perform guest_rsvp_respond(trip, busy, 'Busy', 'no');
    raise exception 'FAIL an 11th answer from one device in 10 minutes was accepted';
  exception when sqlstate 'TR429' then null;
  end;
  select response into names from guest_rsvps where itinerary_id = trip and guest_token = busy;
  if names <> 'going' then raise exception 'FAIL a refused answer was saved anyway: %', names; end if;

  -- One address: 20 new answers to a trip in an hour, however many devices it says it is.
  perform set_config('request.headers', '{"x-forwarded-for":"192.0.2.44"}', true);
  for i in 1..20 loop
    perform guest_rsvp_respond(trip, gen_random_uuid(), 'pad ' || i, 'going');
  end loop;
  begin
    perform guest_rsvp_respond(trip, gen_random_uuid(), 'pad 21', 'going');
    raise exception 'FAIL a 21st new answer from one address was accepted';
  exception when sqlstate 'TR429' then null;
  end;
  select count(*) into n from guest_rsvps where itinerary_id = trip and first_name like 'pad %';
  if n <> 20 then raise exception 'FAIL expected 20 saved from that address, got %', n; end if;
  -- Someone at another address is not held up by it.
  perform set_config('request.headers', '{"cf-connecting-ip":"192.0.2.99","x-forwarded-for":"192.0.2.44"}', true);
  perform guest_rsvp_respond(trip, gen_random_uuid(), 'Honest', 'going');
  -- With no address at all (not through the API) the device limit still holds.
  perform set_config('request.headers', '', true);
  perform guest_rsvp_respond(trip, gen_random_uuid(), 'Direct', 'going');
end $$;
