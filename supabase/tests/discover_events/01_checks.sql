-- Story 67: place mode is measured, and nothing can be faked or leaked.
do $$
declare
  ams uuid := '11111111-1111-4111-8111-111111111111';
  priv uuid := '22222222-2222-4222-8222-222222222222';
  copy uuid := '33333333-3333-4333-8333-333333333333';
  priv_copy uuid := '44444444-4444-4444-8444-444444444444';
  owner uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  thief uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  admin uuid := 'adadadad-adad-4dad-8dad-adadadadadad';
  phone uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  n int;
  r record;
begin
  insert into itineraries (id, user_id, slug, title, is_public) values
    (ams, owner, 'amsterdam-ab12', 'amsterdam', true),
    (priv, owner, 'x7k2m9q4w8r1t6y3', 'secret', false);
  insert into itineraries (id, user_id, slug, title, is_public, stolen_from_id) values
    (copy, thief, 'my-amsterdam-cd34', 'my amsterdam', true, ams),
    (priv_copy, thief, 'my-secret-ef56', 'my secret', true, priv);

  -- A logged-out visitor goes into place mode and looks at a plan.
  perform set_config('test.uid', '', true);
  perform log_discover_event('place_mode_entered', ams, phone, 'Amsterdam');
  perform log_discover_event('place_plan_viewed', ams, phone, 'amsterdam');
  perform log_discover_event('place_plan_viewed', ams, phone, 'amsterdam'); -- the same plan again: not a new view
  select count(*) into n from discover_events;
  if n <> 2 then raise exception 'FAIL expected 2 events, got %', n; end if;
  select count(*) into n from discover_events where place_key = 'amsterdam' and visitor_id = phone and user_id is null;
  if n <> 2 then raise exception 'FAIL events should keep the place in lowercase and the device, got %', n; end if;

  -- Private plans, unknown types and place events with no place are ignored.
  perform log_discover_event('place_mode_entered', priv, phone, 'amsterdam');
  perform log_discover_event('something_else', ams, phone, 'amsterdam');
  perform log_discover_event('place_mode_entered', ams, phone, null);
  select count(*) into n from discover_events;
  if n <> 2 then raise exception 'FAIL ignored events were stored, % rows', n; end if;

  -- A steal is counted only when the person really has a fresh copy, once.
  perform log_discover_event('discover_steal', ams, phone, null);           -- logged out: no
  perform set_config('test.uid', owner::text, true);
  perform log_discover_event('discover_steal', ams, null, null);            -- no copy: no
  perform set_config('test.uid', thief::text, true);
  perform log_discover_event('discover_steal', ams, null, 'amsterdam');     -- has a copy: yes, inside place mode
  perform log_discover_event('discover_steal', ams, null, 'amsterdam');     -- twice: no
  select count(*) into n from discover_events where event_type = 'discover_steal';
  if n <> 1 then raise exception 'FAIL expected 1 steal, got %', n; end if;

  -- "see the original" only names an original that is itself public.
  select count(*) into n from discover_card_origins(array[copy, priv_copy]);
  if n <> 1 then raise exception 'FAIL expected 1 origin, got %', n; end if;
  select * into r from discover_card_origins(array[copy, priv_copy]);
  if r.id <> copy or r.original_id <> ams or r.original_slug <> 'amsterdam-ab12' then
    raise exception 'FAIL wrong origin %', r;
  end if;

  -- The report is for admins only.
  begin
    perform * from discover_place_report(current_date - 7, current_date);
    raise exception 'FAIL a non-admin read the report';
  exception when sqlstate '42501' then null;
  end;
  perform set_config('test.uid', admin::text, true);
  select * into r from discover_place_report(current_date - 7, current_date);
  if r.visitors_entering <> 1 or r.times_entered <> 1 or r.plans_viewed_inside <> 1 or r.steals_inside <> 1 or r.steals_in_feed <> 0 then
    raise exception 'FAIL report figures wrong: %', r;
  end if;
end $$;
