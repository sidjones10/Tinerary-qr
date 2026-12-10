-- ============================================================================
-- Who can open a trip, checked as a logged-out visitor against the real
-- row-level security policies.
-- ============================================================================
-- Run it in the SQL editor. It always ends by raising, on purpose: that rolls
-- back the profile setting and the three trips it makes, so nothing is left
-- behind. Read the message:
--   "PASS trip_link_access ..."  every check held
--   "FAIL trip_link_access ..."  lists the checks that did not
--
-- Set v_owner to any account that exists. Its real rows are not changed.
do $$
declare
  v_owner uuid := 'ed9c6ce8-429f-4551-8d50-31007ca2dae3'; -- [TEST] QA Account A
  v_link uuid := gen_random_uuid();     -- only people with the link
  v_discover uuid := gen_random_uuid(); -- show on discover
  v_private uuid := gen_random_uuid();  -- not shared: the owner's own draft
  v_setting text;
  v_trip uuid;
  v_seen int;
  v_card record;
  v_open boolean;
  v_fail text := '';
  v_checks int := 0;
begin
  insert into itineraries (id, user_id, title, kind, is_public, show_on_discover) values
    (v_link, v_owner, 'rls test: link only', 'trip', true, false),
    (v_discover, v_owner, 'rls test: on discover', 'trip', true, true),
    (v_private, v_owner, 'rls test: private', 'trip', false, false);
  insert into activities (itinerary_id, title) values
    (v_link, 'stop'), (v_discover, 'stop'), (v_private, 'stop');

  foreach v_setting in array array['public', 'followers', 'private'] loop
    perform set_config('role', 'postgres', true);
    insert into user_preferences (user_id, privacy_preferences)
    values (v_owner, jsonb_build_object('profilePrivacy', v_setting))
    on conflict (user_id) do update
      set privacy_preferences = jsonb_build_object('profilePrivacy', v_setting);

    -- From here on: a logged-out visitor.
    perform set_config('request.jwt.claims', '', true);
    perform set_config('role', 'anon', true);

    foreach v_trip in array array[v_link, v_discover] loop
      v_checks := v_checks + 3;
      select count(*) into v_seen from itineraries where id = v_trip;
      if v_seen <> 1 then v_fail := v_fail || format(' [%s profile: trip %s does not open]', v_setting, v_trip); end if;
      select count(*) into v_seen from activities where itinerary_id = v_trip;
      if v_seen <> 1 then v_fail := v_fail || format(' [%s profile: stops of %s do not open]', v_setting, v_trip); end if;
      select * into v_card from trip_owner_card(v_trip);
      if v_card.name is null then v_fail := v_fail || format(' [%s profile: no owner name for %s]', v_setting, v_trip); end if;
    end loop;

    -- The private one never opens, and gives away no owner.
    v_checks := v_checks + 3;
    select count(*) into v_seen from itineraries where id = v_private;
    if v_seen <> 0 then v_fail := v_fail || format(' [%s profile: private trip opens]', v_setting); end if;
    select count(*) into v_seen from activities where itinerary_id = v_private;
    if v_seen <> 0 then v_fail := v_fail || format(' [%s profile: private stops open]', v_setting); end if;
    select count(*) into v_seen from trip_owner_card(v_private);
    if v_seen <> 0 then v_fail := v_fail || format(' [%s profile: private trip names its owner]', v_setting); end if;

    -- The profile page opens only when the profile is public.
    v_checks := v_checks + 2;
    v_open := can_view_profile(null, v_owner);
    if v_open is distinct from (v_setting = 'public') then
      v_fail := v_fail || format(' [%s profile: profile page open = %s]', v_setting, v_open);
    end if;
    select profile_open into v_open from trip_owner_card(v_link);
    if v_open is distinct from (v_setting = 'public') then
      v_fail := v_fail || format(' [%s profile: made-by link = %s]', v_setting, v_open);
    end if;
  end loop;

  -- A draft is the owner's alone.
  v_checks := v_checks + 1;
  select count(*) into v_seen from drafts;
  if v_seen <> 0 then v_fail := v_fail || ' [a logged-out visitor can read drafts]'; end if;

  perform set_config('role', 'postgres', true);

  -- The owner card is a name, a photo and one yes/no. Nothing else.
  v_checks := v_checks + 1;
  if pg_get_function_result('public.trip_owner_card(uuid)'::regprocedure)
     <> 'TABLE(name text, avatar_url text, profile_open boolean)' then
    v_fail := v_fail || ' [trip_owner_card returns more than name, avatar_url, profile_open]';
  end if;

  if v_fail = '' then
    raise exception 'PASS trip_link_access: % checks held (rolled back, nothing kept)', v_checks;
  end if;
  raise exception 'FAIL trip_link_access:%', v_fail;
end $$;
