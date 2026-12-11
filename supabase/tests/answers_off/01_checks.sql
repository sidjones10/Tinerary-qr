-- Story 83: when the owner turns answers off, no guest answer is saved.
do $$
declare
  trip uuid := '11111111-1111-4111-8111-111111111111';
  owner uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  phone uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  laptop uuid := 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  n int;
  r text;
begin
  insert into itineraries (id, user_id, is_public, title) values (trip, owner, true, 'Birthday dinner');
  insert into profiles values (owner, 'Olu Owner', 'olu');
  perform set_config('test.uid', '', true);

  -- Answers on: a guest answers.
  perform guest_rsvp_respond(trip, phone, 'priya', 'going');

  -- Answers off: no new answer, and no change to an old one.
  update itineraries set invitations_enabled = false where id = trip;
  begin
    perform guest_rsvp_respond(trip, laptop, 'stranger', 'going');
    raise exception 'FAIL a new answer was saved with answers off';
  exception when sqlstate '42501' then null;
  end;
  begin
    perform guest_rsvp_respond(trip, phone, 'priya', 'no');
    raise exception 'FAIL an answer was changed with answers off';
  exception when sqlstate '42501' then null;
  end;
  select count(*), max(response) into n, r from guest_rsvps where itinerary_id = trip;
  if n <> 1 or r <> 'going' then raise exception 'FAIL answers off should keep the one answer given, got % (%)', n, r; end if;

  -- On again: answering works.
  update itineraries set invitations_enabled = true where id = trip;
  perform guest_rsvp_respond(trip, laptop, 'jo', 'maybe');
  select count(*) into n from guest_rsvps where itinerary_id = trip;
  if n <> 2 then raise exception 'FAIL answering should work again once answers are on, got %', n; end if;
end $$;
