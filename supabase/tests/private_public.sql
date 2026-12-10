-- ============================================================================
-- Private and public, checked as a logged-out visitor against the real
-- row-level security policies and the real discover function.
-- ============================================================================
-- Run it in the SQL editor. It always ends by raising, on purpose: that rolls
-- back the trips it makes, so nothing is left behind. Read the message:
--   "PASS private_public ..."  every check held
--   "FAIL private_public ..."  lists the checks that did not
--
-- Set v_owner to any account that exists. Its real rows are not changed.
do $$
declare
  v_owner uuid := 'ed9c6ce8-429f-4551-8d50-31007ca2dae3'; -- [TEST] QA Account A
  v_new uuid := gen_random_uuid();      -- made without saying which: must come out private
  v_private uuid := gen_random_uuid();
  v_public uuid := gen_random_uuid();
  v_empty uuid := gen_random_uuid();    -- public, but no stops yet
  v_unshared uuid := gen_random_uuid(); -- the older "not shared yet": owner only
  v_setting text;
  v_seen int;
  v_flag boolean;
  v_name text;
  v_fail text := '';
  v_checks int := 0;
begin
  insert into itineraries (id, user_id, title, kind, is_public) values (v_new, v_owner, 'pp test: new', 'trip', true);
  insert into itineraries (id, user_id, title, kind, is_public, show_on_discover) values
    (v_private, v_owner, 'pp test: private', 'trip', true, false),
    (v_public, v_owner, 'pp test: public', 'trip', true, true),
    (v_empty, v_owner, 'pp test: public, no stops', 'trip', true, true),
    (v_unshared, v_owner, 'pp test: not shared', 'trip', false, false);
  insert into activities (itinerary_id, title) values
    (v_new, 'stop'), (v_private, 'stop'), (v_public, 'stop'), (v_unshared, 'stop');

  -- New trips default to private.
  v_checks := v_checks + 1;
  select show_on_discover into v_flag from itineraries where id = v_new;
  if v_flag is distinct from false then v_fail := v_fail || ' [a new trip is not private by default]'; end if;

  -- The retired profile setting changes nothing, whatever is still stored.
  foreach v_setting in array array['public', 'followers', 'private'] loop
    perform set_config('role', 'postgres', true);
    insert into user_preferences (user_id, privacy_preferences)
    values (v_owner, jsonb_build_object('profilePrivacy', v_setting))
    on conflict (user_id) do update set privacy_preferences = jsonb_build_object('profilePrivacy', v_setting);

    -- From here on: a logged-out visitor.
    perform set_config('request.jwt.claims', '', true);
    perform set_config('role', 'anon', true);

    -- A private trip opens by its link, with its stops and its maker's name.
    v_checks := v_checks + 3;
    select count(*) into v_seen from itineraries where id = v_private;
    if v_seen <> 1 then v_fail := v_fail || format(' [%s: private trip does not open by link]', v_setting); end if;
    select count(*) into v_seen from activities where itinerary_id = v_private;
    if v_seen <> 1 then v_fail := v_fail || format(' [%s: private trip stops do not open]', v_setting); end if;
    select name into v_name from trip_owner_card(v_private);
    if v_name is null then v_fail := v_fail || format(' [%s: private trip has no made-by name]', v_setting); end if;

    -- ...and appears in no list.
    v_checks := v_checks + 2;
    select count(*) into v_seen from discover_cards(null, 200, 0) d where d.id in (v_private, v_new);
    if v_seen <> 0 then v_fail := v_fail || format(' [%s: a private trip is on discover]', v_setting); end if;
    -- The filter every list in the app uses (profile, search, feeds, sitemap).
    select count(*) into v_seen from itineraries
    where user_id = v_owner and is_public = true and show_on_discover = true and id in (v_private, v_new);
    if v_seen <> 0 then v_fail := v_fail || format(' [%s: a private trip is in the public listing]', v_setting); end if;

    -- A public trip opens, is on discover, and is in the owner's public list.
    v_checks := v_checks + 3;
    select count(*) into v_seen from itineraries where id = v_public;
    if v_seen <> 1 then v_fail := v_fail || format(' [%s: public trip does not open]', v_setting); end if;
    select count(*) into v_seen from discover_cards(null, 200, 0) d where d.id = v_public;
    if v_seen <> 1 then v_fail := v_fail || format(' [%s: public trip is not on discover]', v_setting); end if;
    select count(*) into v_seen from itineraries
    where user_id = v_owner and is_public = true and show_on_discover = true and id = v_public;
    if v_seen <> 1 then v_fail := v_fail || format(' [%s: public trip is not in the public list]', v_setting); end if;

    -- A public trip with no stops is not on discover.
    v_checks := v_checks + 1;
    select count(*) into v_seen from discover_cards(null, 200, 0) d where d.id = v_empty;
    if v_seen <> 0 then v_fail := v_fail || format(' [%s: a trip with no stops is on discover]', v_setting); end if;

    -- One that is not shared at all opens for nobody else.
    v_checks := v_checks + 2;
    select count(*) into v_seen from itineraries where id = v_unshared;
    if v_seen <> 0 then v_fail := v_fail || format(' [%s: a not-shared trip opens]', v_setting); end if;
    select count(*) into v_seen from trip_owner_card(v_unshared);
    if v_seen <> 0 then v_fail := v_fail || format(' [%s: a not-shared trip names its owner]', v_setting); end if;

    -- The profile page opens whatever was stored.
    v_checks := v_checks + 1;
    if can_view_profile(null, v_owner) is not true then v_fail := v_fail || format(' [%s: profile page is closed]', v_setting); end if;
  end loop;

  -- Discover is newest first.
  v_checks := v_checks + 1;
  select count(*) into v_seen from (
    select i.created_at, lag(i.created_at) over (order by d.ordinality) as earlier
    from discover_cards(null, 200, 0) with ordinality d
    join itineraries i on i.id = d.id
  ) pairs where earlier < created_at;
  if v_seen <> 0 then v_fail := v_fail || ' [discover is not newest first]'; end if;

  -- Drafts are not readable logged out.
  v_checks := v_checks + 1;
  select count(*) into v_seen from drafts;
  if v_seen <> 0 then v_fail := v_fail || ' [a logged-out visitor can read drafts]'; end if;

  perform set_config('role', 'postgres', true);

  -- Nor is the record of which trips were made private.
  v_checks := v_checks + 1;
  if has_table_privilege('anon', 'public.trip_visibility_migration', 'select') then
    v_fail := v_fail || ' [a logged-out visitor can read the migration record]';
  end if;

  if v_fail = '' then
    raise exception 'PASS private_public: % checks held (rolled back, nothing kept)', v_checks;
  end if;
  raise exception 'FAIL private_public:%', v_fail;
end $$;
