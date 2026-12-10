-- Checks for 104 (delete a trip or event). Run in the SQL editor: it makes
-- its own rows, checks, and always ends by raising, so nothing is kept.
-- Replace the three ids with any three real profile ids before running.
do $t$
declare
  owner constant uuid := 'ed9c6ce8-429f-4551-8d50-31007ca2dae3';
  friend constant uuid := '46b3b64e-d7f7-4187-811b-6625cafa4460';
  maybe constant uuid := 'a54e78e5-8475-4986-8c72-bcfb29a27b9b';
  trip uuid; past uuid; copy uuid;
  n int; r jsonb; ok int := 0; t text;
begin
  -- A future trip with everything hanging off it.
  insert into itineraries (user_id, title, slug, start_date, end_date, is_public, show_on_discover, kind, image_url)
  values (owner, 'zz delete test', 'zz-delete-test-future', current_date + 10, current_date + 12, true, true, 'trip',
          'https://x.supabase.co/storage/v1/object/public/itinerary-images/' || owner || '/zz-cover.jpg')
  returning id into trip;
  insert into activities (itinerary_id, user_id, title) values (trip, owner, 'stop one'), (trip, owner, 'stop two');
  insert into itinerary_attendees (itinerary_id, user_id) values (trip, friend) on conflict do nothing;
  insert into itinerary_invitations (itinerary_id, inviter_id, invitee_id, status) values (trip, owner, maybe, 'tentative');
  insert into guest_rsvps (itinerary_id, guest_token, first_name, response) values (trip, gen_random_uuid(), 'guest', 'going');
  insert into comments (itinerary_id, user_id, content) values (trip, friend, 'hi');
  insert into packing_items (itinerary_id, user_id, name) values (trip, owner, 'socks');
  insert into expenses (itinerary_id, title, amount, date, category) values (trip, 'cab', 10, current_date, 'transport');
  insert into event_photos (itinerary_id, user_id, storage_path, url) values (trip, friend, trip || '/zz.jpg', 'https://x/zz.jpg');
  insert into saved_itineraries (user_id, itinerary_id, type) values (friend, trip, 'save'), (maybe, trip, 'like');

  -- A stolen copy, sharing the original's cover, with its own stops.
  insert into itineraries (user_id, title, slug, is_public, stolen_from_id, image_url)
  select friend, 'zz delete test', 'zz-delete-test-copy', true, trip, image_url from itineraries where id = trip
  returning id into copy;
  insert into activities (itinerary_id, user_id, title) values (copy, friend, 'stop one'), (copy, friend, 'stop two');
  select count(*) into n from itineraries where id = copy and stolen_from_user_id = owner;
  if n <> 1 then raise exception 'FAIL the copy did not record the original author'; end if; ok := ok + 1;

  -- A trip that is already over.
  insert into itineraries (user_id, title, slug, start_date, end_date, is_public, kind)
  values (owner, 'zz delete test past', 'zz-delete-test-past', current_date - 9, current_date - 7, true, 'trip')
  returning id into past;
  insert into itinerary_attendees (itinerary_id, user_id) values (past, friend) on conflict do nothing;

  -- Logged out: cannot call it, cannot delete the row.
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
  begin
    perform delete_trip(trip);
    raise exception 'FAIL logged out could call delete_trip';
  exception when insufficient_privilege then ok := ok + 1;
  end;
  begin
    delete from itineraries where id = trip;
    get diagnostics n = row_count;
    if n <> 0 then raise exception 'FAIL logged out deleted the row'; end if;
  exception when insufficient_privilege then null;
  end;
  ok := ok + 1;

  -- Someone else, signed in: refused both ways.
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', friend, 'role', 'authenticated')::text, true);
  begin
    perform delete_trip(trip);
    raise exception 'FAIL a non-owner deleted through delete_trip';
  exception when insufficient_privilege then ok := ok + 1;
  end;
  delete from itineraries where id = trip;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL a non-owner deleted the row'; end if; ok := ok + 1;

  -- The owner.
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  r := delete_trip(trip);
  perform set_config('role', 'postgres', true);
  if (r->>'deleted')::boolean is not true then raise exception 'FAIL owner delete returned %', r; end if; ok := ok + 1;
  if (r->>'notified')::int <> 2 then raise exception 'FAIL expected 2 alerts (in + maybe), got %', r->>'notified'; end if; ok := ok + 1;
  if jsonb_array_length(r->'files') <> 1 or r->'files'->0->>'bucket' <> 'event-photos' then
    raise exception 'FAIL files should be the one photo; the cover is still used by the copy: %', r->'files';
  end if; ok := ok + 1;

  select count(*) into n from itineraries where id = trip;
  if n <> 0 then raise exception 'FAIL the trip row is still there'; end if; ok := ok + 1;
  foreach t in array array['activities','itinerary_attendees','itinerary_invitations','guest_rsvps','comments','packing_items','expenses','event_photos','saved_itineraries'] loop
    execute format('select count(*) from %I where itinerary_id = $1', t) into n using trip;
    if n <> 0 then raise exception 'FAIL % rows left in %', n, t; end if; ok := ok + 1;
  end loop;

  -- The alert: one each for in and maybe, none for the owner or the guest, and it carries the title as text.
  select count(*) into n from notifications
  where type = 'trip_cancelled' and metadata->>'title' = 'zz delete test' and user_id in (friend, maybe)
    and title like '% cancelled "zz delete test"' and link_url is null;
  if n <> 2 then raise exception 'FAIL expected 2 cancel alerts, found %', n; end if; ok := ok + 1;
  select count(*) into n from notifications where type = 'trip_cancelled' and metadata->>'title' = 'zz delete test' and user_id = owner;
  if n <> 0 then raise exception 'FAIL the owner was alerted'; end if; ok := ok + 1;

  -- The link is dead and the slug is free.
  if resolve_trip_slug('zz-delete-test-future') is not null then raise exception 'FAIL the slug still resolves'; end if; ok := ok + 1;
  insert into itineraries (user_id, title, slug) values (owner, 'zz reuse', 'zz-delete-test-future');
  ok := ok + 1;

  -- The copy: still there, both stops, reference cleared, credit by author.
  select count(*) into n from itineraries where id = copy and stolen_from_id is null and stolen_from_user_id = owner;
  if n <> 1 then raise exception 'FAIL the copy lost its row or its author'; end if; ok := ok + 1;
  select count(*) into n from activities where itinerary_id = copy;
  if n <> 2 then raise exception 'FAIL the copy has % stops, expected 2', n; end if; ok := ok + 1;
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  select count(*) into n from itineraries where id = copy;
  if n <> 1 then raise exception 'FAIL the copy does not open logged out'; end if; ok := ok + 1;
  select count(*) into n from itinerary_stolen_from(copy) c where c.source_id is null and c.author_id = owner and c.author_name is not null;
  if n <> 1 then raise exception 'FAIL the copy credit should name the author with no trip'; end if; ok := ok + 1;

  -- A past trip: deleted, nobody alerted.
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  r := delete_trip(past);
  if (r->>'deleted')::boolean is not true or (r->>'notified')::int <> 0 then raise exception 'FAIL past delete: %', r; end if; ok := ok + 1;

  -- Deleting something that is not there says so.
  r := delete_trip(gen_random_uuid());
  if (r->>'deleted')::boolean is not false then raise exception 'FAIL missing trip: %', r; end if; ok := ok + 1;

  raise exception 'PASS (nothing kept): % checks', ok;
end $t$;
