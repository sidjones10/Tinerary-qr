-- Story 98 checks. Each failure raises, so the file fails as a whole.
insert into profiles values ('00000000-0000-0000-0000-0000000000a1', 'tinerary picks', 'tinerarypicks');

-- s: santorini, undated, 3 days, 3 stops, a cover. good.
-- t: thailand, no cover.            o: over.           p: private.
-- f: only 2 stops.                  n: no place.       r: cover under review.
insert into itineraries (id, user_id, title, slug, location, start_date, end_date, date_tbd, is_public) values
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'santorini, the caldera and the port below it', 'santorini', 'Santorini, Greece', null, null, true, true),
  ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'thailand on a backpacker budget', 'thailand', 'Bangkok, Thailand', null, null, true, true),
  ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a1', 'over', 'over', 'Austin, TX', '2026-01-01', '2026-01-03', false, true),
  ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000000a1', 'private', 'private', 'Austin, TX', null, null, true, false),
  ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000000a1', 'few', 'few', 'Austin, TX', null, null, true, true),
  ('00000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-0000000000a1', 'nowhere', 'nowhere', '  ', null, null, true, true),
  ('00000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-0000000000a1', 'reported', 'reported', 'Austin, TX', '2026-12-20', '2026-12-21', false, true);

insert into activities (itinerary_id, title, day)
select i.id, 'stop ' || g, 'Day ' || least(g, 3)
from itineraries i, generate_series(1, 4) g
where i.slug <> 'few';
insert into activities (itinerary_id, title, day) values
  ('00000000-0000-0000-0000-000000000005', 'a', 'Day 1'), ('00000000-0000-0000-0000-000000000005', 'b', 'Day 1');

insert into itinerary_cover_media (itinerary_id, url, position, under_review)
select id, 'https://x.supabase.co/storage/v1/object/public/cover-media/' || slug || '.jpg', 0, slug = 'reported'
from itineraries where slug <> 'thailand';

insert into homepage_features (position, itinerary_id, card_url, card_url_2x, card_source) values
  (1, '00000000-0000-0000-0000-000000000001', 'https://x/s-480.jpg', 'https://x/s-960.jpg', 'https://x.supabase.co/storage/v1/object/public/cover-media/santorini.jpg'),
  (2, '00000000-0000-0000-0000-000000000002', null, null, null),
  (3, '00000000-0000-0000-0000-000000000003', null, null, null);

do $$
declare
  problems text[];
  n int;
  r record;
begin
  -- 1. a good plan has no problems
  problems := homepage_feature_problems('00000000-0000-0000-0000-000000000001', '2026-12-12');
  if cardinality(problems) <> 0 then raise exception '1: santorini should pass, got %', problems; end if;

  -- 2. each rule names its own problem
  if not ('it has no cover photo' = any(homepage_feature_problems('00000000-0000-0000-0000-000000000002', '2026-12-12'))) then raise exception '2a: no cover'; end if;
  if not ('it''s over' = any(homepage_feature_problems('00000000-0000-0000-0000-000000000003', '2026-12-12'))) then raise exception '2b: over'; end if;
  if not ('it isn''t public' = any(homepage_feature_problems('00000000-0000-0000-0000-000000000004', '2026-12-12'))) then raise exception '2c: private'; end if;
  if not ('it has fewer than 3 stops' = any(homepage_feature_problems('00000000-0000-0000-0000-000000000005', '2026-12-12'))) then raise exception '2d: few'; end if;
  if not ('it has no place' = any(homepage_feature_problems('00000000-0000-0000-0000-000000000006', '2026-12-12'))) then raise exception '2e: place'; end if;
  if not ('it has no cover photo' = any(homepage_feature_problems('00000000-0000-0000-0000-000000000007', '2026-12-12'))) then raise exception '2f: cover under review'; end if;
  if not ('no plan with that id' = any(homepage_feature_problems('00000000-0000-0000-0000-0000000000ff', '2026-12-12'))) then raise exception '2g: missing'; end if;

  -- 3. the homepage shows only what passes, in order: just santorini
  select count(*) into n from homepage_featured('2026-12-12');
  if n <> 1 then raise exception '3: expected 1 featured, got %', n; end if;
  select * into r from homepage_featured('2026-12-12');
  if r.id <> '00000000-0000-0000-0000-000000000001' or r.stop_count <> 4 or r.day_count <> 3
     or r.author_name <> 'tinerary picks' or r.card_url <> 'https://x/s-480.jpg'
     or r.cover_url not like '%santorini.jpg' then
    raise exception '3b: wrong row %', r;
  end if;

  -- 4. a plan that starts to pass comes back by itself, in its place
  insert into itinerary_cover_media (itinerary_id, url, position) values ('00000000-0000-0000-0000-000000000002', 'https://x/t.jpg', 0);
  select array_agg(slug order by position) into problems from homepage_featured('2026-12-12');
  if problems <> array['santorini', 'thailand'] then raise exception '4: got %', problems; end if;

  -- 5. the over plan counts while it's still on
  select count(*) into n from homepage_featured('2026-01-02');
  if n <> 3 then raise exception '5: expected 3 on 2 jan, got %', n; end if;

  -- 6. made private: drops off
  update itineraries set is_public = false where slug = 'santorini';
  select count(*) into n from homepage_featured('2026-12-12') where slug = 'santorini';
  if n <> 0 then raise exception '6: private plan still featured'; end if;
  update itineraries set is_public = true where slug = 'santorini';

  -- 7. a dated trip's length comes from its dates
  update homepage_features set itinerary_id = '00000000-0000-0000-0000-000000000007' where position = 3;
  update itinerary_cover_media set under_review = false where itinerary_id = '00000000-0000-0000-0000-000000000007';
  select day_count into n from homepage_featured('2026-12-12') where slug = 'reported';
  if n is distinct from 2 then raise exception '7: dated length should be 2, got %', n; end if;

  -- 8. visitors can't read the table or the problems, only the function
  if has_table_privilege('anon', 'homepage_features', 'select') then raise exception '8a: anon reads table'; end if;
  if has_function_privilege('anon', 'homepage_feature_problems(uuid, date)', 'execute') then raise exception '8b: anon runs problems'; end if;
  if not has_function_privilege('anon', 'homepage_featured(date)', 'execute') then raise exception '8c: anon cannot read homepage'; end if;

  -- 10. the owner changes their cover: the old homepage copies stop being used
  update itinerary_cover_media set url = 'https://x/new-cover.jpg' where itinerary_id = '00000000-0000-0000-0000-000000000001';
  select * into r from homepage_featured('2026-12-12') where slug = 'santorini';
  if r.card_url is not null or r.card_url_2x is not null or r.cover_url <> 'https://x/new-cover.jpg' then
    raise exception '10: stale homepage copy still used %', r;
  end if;

  -- 9. deleting a plan takes it off the homepage list
  delete from itineraries where slug = 'thailand';
  select count(*) into n from homepage_features where position = 2;
  if n <> 0 then raise exception '9: deleted plan left in the list'; end if;
end $$;
