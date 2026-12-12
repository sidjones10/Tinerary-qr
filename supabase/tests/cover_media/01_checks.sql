-- Story 66: cover media is the owner's to set, shows on discover only for a
-- plan that is on discover, hides while reported, and goes with the trip.
do $$
declare
  trip uuid := '11111111-1111-4111-8111-111111111111';
  private_trip uuid := '22222222-2222-4222-8222-222222222222';
  owner uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  stranger uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  base text := 'https://x.supabase.co/storage/v1/object/public/cover-media/';
  p1 text := trip || '/one.jpg';
  p2 text := trip || '/two.jpg';
  p3 text := trip || '/three.jpg';
  p4 text := trip || '/four.jpg';
  gone text[];
  n int;
  first_path text;
begin
  insert into itineraries (id, user_id, title) values (trip, owner, 'amsterdam');
  insert into itineraries (id, user_id, title, is_public) values (private_trip, owner, 'secret', false);

  -- Only the owner sets cover media.
  perform set_config('test.uid', stranger::text, true);
  begin
    perform set_cover_media(trip, jsonb_build_array(jsonb_build_object('storage_path', p1, 'url', base || p1)));
    raise exception 'FAIL a stranger set cover media';
  exception when sqlstate '42501' then null;
  end;
  perform set_config('test.uid', '', true);
  begin
    perform set_cover_media(trip, '[]');
    raise exception 'FAIL someone signed out set cover media';
  exception when sqlstate '42501' then null;
  end;

  perform set_config('test.uid', owner::text, true);
  gone := set_cover_media(trip, jsonb_build_array(
    jsonb_build_object('storage_path', p1, 'url', base || p1),
    jsonb_build_object('storage_path', p2, 'url', base || p2),
    jsonb_build_object('storage_path', p3, 'url', base || p3)));
  select count(*) into n from itinerary_cover_media where itinerary_id = trip;
  if n <> 3 then raise exception 'FAIL expected 3 photos, got %', n; end if;
  if cardinality(gone) <> 0 then raise exception 'FAIL nothing should be unused yet, got %', gone; end if;

  -- Up to 3 photos.
  begin
    perform set_cover_media(trip, jsonb_build_array(
      jsonb_build_object('storage_path', p1, 'url', base || p1), jsonb_build_object('storage_path', p2, 'url', base || p2),
      jsonb_build_object('storage_path', p3, 'url', base || p3), jsonb_build_object('storage_path', p4, 'url', base || p4)));
    raise exception 'FAIL a fourth photo was saved';
  exception when sqlstate '22023' then null;
  end;
  -- One video, on its own.
  begin
    perform set_cover_media(trip, jsonb_build_array(
      jsonb_build_object('storage_path', p1, 'url', base || p1, 'kind', 'video'), jsonb_build_object('storage_path', p2, 'url', base || p2)));
    raise exception 'FAIL a video was saved beside a photo';
  exception when sqlstate '22023' then null;
  end;
  -- A file from another trip's folder, or a url that is not the file.
  begin
    perform set_cover_media(trip, jsonb_build_array(jsonb_build_object('storage_path', private_trip || '/x.jpg', 'url', base || private_trip || '/x.jpg')));
    raise exception 'FAIL a file outside the trip folder was saved';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform set_cover_media(trip, jsonb_build_array(jsonb_build_object('storage_path', p1, 'url', 'https://evil.example/a.jpg')));
    raise exception 'FAIL a url that is not the file was saved';
  exception when sqlstate '22023' then null;
  end;
  select count(*) into n from itinerary_cover_media where itinerary_id = trip;
  if n <> 3 then raise exception 'FAIL a refused save changed the list, got %', n; end if;

  -- Reorder and remove: 3 first, 1 second, 2 gone.
  gone := set_cover_media(trip, jsonb_build_array(
    jsonb_build_object('storage_path', p3, 'url', base || p3), jsonb_build_object('storage_path', p1, 'url', base || p1)));
  select storage_path into first_path from itinerary_cover_media where itinerary_id = trip and position = 0;
  if first_path <> p3 then raise exception 'FAIL reorder: cover is %', first_path; end if;
  if gone <> array[p2] then raise exception 'FAIL expected % unused, got %', p2, gone; end if;

  -- A report hides it; dismissing puts it back.
  insert into itinerary_reports (itinerary_id, reporter_id, reason) values (trip, stranger, 'inappropriate');
  select count(*) into n from itinerary_cover_media where itinerary_id = trip and under_review;
  if n <> 2 then raise exception 'FAIL a report should put both photos under review, got %', n; end if;
  -- Saved again while reported: still under review.
  perform set_cover_media(trip, jsonb_build_array(jsonb_build_object('storage_path', p1, 'url', base || p1)));
  select count(*) into n from itinerary_cover_media where itinerary_id = trip and not under_review;
  if n <> 0 then raise exception 'FAIL re-saving escaped review'; end if;
  update itinerary_reports set status = 'dismissed' where itinerary_id = trip;
  select count(*) into n from itinerary_cover_media where itinerary_id = trip and under_review;
  if n <> 0 then raise exception 'FAIL dismissing should end the review, got %', n; end if;
  perform set_cover_media(trip, jsonb_build_array(
    jsonb_build_object('storage_path', p1, 'url', base || p1), jsonb_build_object('storage_path', p2, 'url', base || p2)));

  -- Media on the private trip, for the read checks below.
  perform set_cover_media(private_trip, jsonb_build_array(jsonb_build_object('storage_path', private_trip || '/s.jpg', 'url', base || private_trip || '/s.jpg')));
end $$;

-- Who reads what.
set role anon;
select set_config('test.uid', '', false);
do $$ declare n int; begin
  select count(*) into n from itinerary_cover_media where itinerary_id = '11111111-1111-4111-8111-111111111111';
  if n <> 2 then raise exception 'FAIL a visitor should see the public plan''s 2 photos, got %', n; end if;
  select count(*) into n from itinerary_cover_media where itinerary_id = '22222222-2222-4222-8222-222222222222';
  if n <> 0 then raise exception 'FAIL a visitor read a private plan''s cover media'; end if;
end $$;
reset role;
update itineraries set hidden_from_discover = true where id = '11111111-1111-4111-8111-111111111111';
insert into itinerary_reports (itinerary_id, reporter_id, reason) values ('11111111-1111-4111-8111-111111111111', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'spam');
set role anon;
do $$ declare n int; begin
  select count(*) into n from itinerary_cover_media;
  if n <> 0 then raise exception 'FAIL a visitor read hidden or reported cover media, got %', n; end if;
end $$;
reset role;
set role authenticated;
select set_config('test.uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
do $$ declare n int; begin
  select count(*) into n from itinerary_cover_media;
  if n <> 3 then raise exception 'FAIL the owner should read all their own cover media, got %', n; end if;
end $$;
reset role;

-- Deleting the trip deletes its rows.
delete from itineraries where id = '11111111-1111-4111-8111-111111111111';
do $$ declare n int; begin
  select count(*) into n from itinerary_cover_media where itinerary_id = '11111111-1111-4111-8111-111111111111';
  if n <> 0 then raise exception 'FAIL cover media outlived its trip'; end if;
end $$;
