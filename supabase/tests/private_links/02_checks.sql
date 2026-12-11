-- Story 53: private links cannot be guessed.
do $t$
declare
  a uuid; b uuid; s text; s2 text; tok text; n int;
  key constant text := 'test-ip';
begin
  -- Existing rows ---------------------------------------------------------
  select slug into s from itineraries where id = '00000000-0000-4000-8000-000000000001';
  assert s ~ '^[0-9a-f]{32}$', 'an existing private trip moved to a random link, got ' || s;
  assert resolve_trip_slug('weekend-away') is null, 'the old readable link of a private trip stopped working';
  assert resolve_trip_slug(s) = '00000000-0000-4000-8000-000000000001', 'the new random link opens it';

  select slug into s from itineraries where id = '00000000-0000-4000-8000-000000000002';
  assert s ~ '^[0-9a-f]{32}$', 'a trip that is not shared also has a random link, got ' || s;
  assert resolve_trip_slug('secret-party') is null, 'its old readable link stopped working';

  select slug into s from itineraries where id = '00000000-0000-4000-8000-000000000003';
  assert s = '3-days-in-nyc', 'a public trip keeps its readable link, got ' || s;
  assert resolve_trip_slug('3-days-in-nyc') = '00000000-0000-4000-8000-000000000003', 'and it still opens';

  select count(*) into n from trip_link_changes;
  assert n = 2, 'both changed links are written down, got ' || n;
  assert (select old_slug from trip_link_changes where itinerary_id = '00000000-0000-4000-8000-000000000001') = 'weekend-away',
    'with the link each one had before';

  -- New rows --------------------------------------------------------------
  insert into itineraries (title, kind, is_public, show_on_discover) values ('Girls Night', 'event', true, false) returning id, slug into a, s;
  assert s ~ '^[0-9a-f]{32}$' and length(s) >= 16, 'a new private event gets a random link of at least 16 characters, got ' || s;
  assert position('girls' in s) = 0 and position('night' in s) = 0, 'with no title in it';
  assert resolve_trip_slug('girls-night') is null, 'the title does not open it';
  assert resolve_trip_slug(s) = a, 'the random link does';

  insert into itineraries (title, kind, is_public, show_on_discover) values ('Girls Night', 'event', true, false) returning slug into s2;
  assert s2 <> s, 'two private plans never share a link';

  insert into itineraries (title, kind, is_public, show_on_discover) values ('Austin Weekend', 'trip', true, true) returning id, slug into b, s;
  assert s = 'austin-weekend', 'a new public trip gets a readable link, got ' || s;

  -- Nobody sets a link by hand --------------------------------------------
  update itineraries set slug = 'my-own-words' where id = a;
  assert (select slug from itineraries where id = a) ~ '^[0-9a-f]{32}$', 'a private link cannot be replaced with chosen words';
  update itineraries set title = 'Girls Night Out' where id = a returning slug into s;
  assert s ~ '^[0-9a-f]{32}$' and resolve_trip_slug(s) = a, 'renaming keeps the same private link';

  -- Private to public: a readable link is added, the random one stays ------
  tok := s;
  update itineraries set show_on_discover = true where id = a returning slug into s;
  assert s = 'girls-night-out', 'made public, it gets a readable link, got ' || s;
  assert resolve_trip_slug('girls-night-out') = a, 'which opens it';
  assert resolve_trip_slug(tok) = a, 'and the random link keeps working';

  -- Public to private: a new random link, the readable one stops -----------
  update itineraries set show_on_discover = false where id = a returning slug into s;
  assert s ~ '^[0-9a-f]{32}$', 'made private again, it gets a random link, got ' || s;
  assert s <> tok, 'a new one, not the one from before';
  assert resolve_trip_slug('girls-night-out') is null, 'the readable link stopped working';
  assert resolve_trip_slug(tok) is null, 'so did the earlier random link';
  assert resolve_trip_slug(s) = a, 'the new link opens it';

  update itineraries set is_public = false where id = b returning slug into s;
  assert s ~ '^[0-9a-f]{32}$' and resolve_trip_slug('austin-weekend') is null, 'unsharing a public trip retires its readable link too';

  -- Guessing is slowed down ------------------------------------------------
  select slug into s from itineraries where id = a;
  for i in 1..20 loop
    assert trip_link_gate(key, 'guess-' || i), 'guess ' || i || ' is let through';
  end loop;
  assert trip_link_gate('someone-else', s), 'a real link from another address is let through';
  assert not trip_link_gate(key, 'guess-21'), 'after 20 wrong links the address is stopped';
  assert not trip_link_gate(key, s), 'for real links too, so a block says nothing about a link';
  assert trip_link_gate('someone-else', 'guess-1'), 'other addresses are not affected';
  for i in 1..200 loop
    assert trip_link_gate('a-guest', s), 'opening real links is never counted';
  end loop;

  -- Only the server may ask ------------------------------------------------
  assert not has_function_privilege('anon', 'trip_link_gate(text, text)', 'execute'), 'visitors cannot call the gate themselves';
  assert not has_table_privilege('anon', 'link_rate_limits', 'select'), 'or read its counts';
  assert not has_table_privilege('anon', 'trip_link_changes', 'select'), 'or the list of changed links';
end;
$t$;
