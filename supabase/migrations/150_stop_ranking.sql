-- Story 116, part 2: the order suggested stops come in.
--
-- score = 50% popular + 30% yours + 20% buzz, each from 0 to 1:
--   popular  how many people have the stop in a public plan for the place,
--            how many plans added it from the suggestions, and how much the
--            plans it is in are opened, saved and stolen.
--   yours    words and kinds of stop (food, art, the outdoors...) that come up
--            more in what this person makes, steals, saves, opens and searches
--            for than they do across discover. 0 for someone new, and for
--            anyone who turned "personalized recommendations" off.
--   buzz     words the busiest plans of the last 45 days share, when at least
--            3 plans by 2 people in 2 places use them (so not one city's names).
--
-- ranked_stops() answers with the same stops and columns as
-- suggested_stops(), plus the score. Nothing here says who did what: a caller
-- gets one number a stop, about public plans and their own taste.
--
-- Nothing existing is changed or deleted. Until this is applied the panel
-- keeps the order of migration 149.

-- Lowercase, no accents or punctuation.
create or replace function public.stop_plain(p_text text)
returns text
language sql
immutable
set search_path = public
as $$
  select btrim(regexp_replace(
    regexp_replace(
      regexp_replace(normalize(lower(coalesce(p_text, '')), NFD), U&'[\0300-\036F''\2019`]', '', 'g'),
      '&', ' and ', 'g'),
    '[^[:alnum:]]+', ' ', 'g'));
$$;

-- One name for the same stop typed differently; the same rule as stopKey() in lib/stop-suggestions.ts.
create or replace function public.stop_name_key(p_title text)
returns text
language sql
immutable
set search_path = public
as $$
  select coalesce(nullif(regexp_replace(regexp_replace(stop_plain(p_title), '^(breakfast|brunch|lunch|dinner|drinks|coffee) at ', ''), '^the ', ''), ''), stop_plain(p_title));
$$;

-- The words that say something about a stop, and its kinds ("#food").
create or replace function public.stop_words(p_title text)
returns text[]
language sql
immutable
set search_path = public
as $$
  with w as (
    select distinct word from regexp_split_to_table(stop_plain(p_title), ' ') word where char_length(word) >= 3
  )
  select coalesce(array_agg(word), '{}') from (
    select word from w
    where word !~ '^\d+$' and word <> all (array[
      'the','and','for','with','from','into','then','before','after','our','your','out','off','over','near','around','along','via','one','two','all','any',
      'arrive','arrival','head','home','back','get','ready','leave','return','check','checkin','checkout','land','fly','flight','drive','travel','pack','airport','airbnb','hotel','hostel','motel','van','bus','train',
      'dinner','lunch','breakfast','brunch','supper','snack','snacks','meal','food','eat','drinks','coffee','groceries',
      'day','night','morning','afternoon','evening','late','early','first','last','big','little','old','new','quick','optional','free','time','rest','nap','sleep','relax','stop',
      'monday','tuesday','wednesday','thursday','friday','saturday','sunday',
      'street','place','town','city','state','side','north','south','east','west','center','central','san','santa','saint','walk','visit','see','tour'])
    union
    select k.kind from w join (values
      ('#food',     '^(eat|food|dinner|lunch|breakfast|brunch|supper|taco|tacos|bbq|barbecue|pizza|ramen|sushi|noodles?|oysters?|bakery|beignets?|pastry|gelato|mole|tlayudas?|memelas?|restaurant|diner|steakhouse|seafood|tapas|curry|dumplings?|kitchen|bistro|trattoria|taqueria)$'),
      ('#coffee',   '^(coffee|cafe|espresso|matcha|tea)$'),
      ('#drinks',   '^(drinks?|bar|bars|cocktails?|wine|winery|vineyard|brewery|beer|pub|mezcal|mezcaleria|mezcaloteca|tequila|speakeasy|rooftop|sake|izakaya)$'),
      ('#music',    '^(music|jazz|concert|live|band|festival|honky|tonk|club|dance|dancing|karaoke|opera)$'),
      ('#art',      '^(museum|gallery|galleries|art|arts|mural|murals|exhibit|exhibition|theater|theatre|design|architecture|studio)$'),
      ('#history',  '^(cathedral|church|basilica|temple|shrine|mosque|palace|castle|fort|ruins|monument|memorial|mission|missions|alamo|history|historic|ancient|cemetery)$'),
      ('#market',   '^(market|markets|mercado|bazaar|souk|shop|shops|shopping|vintage|thrift|bookstore|boutique|mall)$'),
      ('#outdoors', '^(park|hike|hiking|trail|mountain|canyon|falls|waterfall|forest|garden|gardens|picnic|kayak|bike|biking|cycling|ridge|volcano|climb|ski|camp|camping|springs)$'),
      ('#water',    '^(beach|lake|river|island|swim|swimming|boat|ferry|snorkel|surf|surfing|bay|cove|sail|sailing|pool|tubing|cenote)$'),
      ('#views',    '^(sunset|sunrise|view|views|viewpoint|lookout|overlook|skyline|tower|observatory|gondola)$'),
      ('#games',    '^(game|games|arcade|bowling|stadium|match|baseball|basketball|football|soccer|golf|trivia|karting|escape)$'),
      ('#slow',     '^(spa|sauna|massage|yoga|onsen|hammam|bathhouse|wellness)$')
    ) k(kind, words) on w.word ~ k.words
  ) x(word);
$$;

-- Which stop was added, so later plans can be told how often it is picked.
alter table public.stop_sources add column if not exists stop_key text;
create index if not exists stop_sources_key on public.stop_sources (stop_key);
update public.stop_sources s set stop_key = stop_name_key(a.title)
  from public.activities a where a.id = s.activity_id and s.stop_key is null;

create or replace function public.keep_stop_source()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.suggested_from is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    insert into stop_sources (activity_id, itinerary_id, from_itinerary_id, stop_key)
    select new.id, new.itinerary_id, i.id, stop_name_key(new.title)
    from itineraries i
    where i.id = new.suggested_from
      and i.id <> new.itinerary_id
      and i.is_public and i.show_on_discover and not coalesce(i.hidden_from_discover, false)
      and i.user_id is distinct from auth.uid()
    on conflict (activity_id) do nothing;
  end if;
  new.suggested_from := null;
  return new;
end;
$$;

-- One score a stop. Reads counts no visitor can, so it answers with a number only.
create or replace function public.stop_scores(p_ids uuid[], p_visitor_id uuid default null)
returns table (stop_key text, score double precision)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  -- The device's own code counts only while signed out.
  v_device uuid := case when auth.uid() is null then p_visitor_id end;
  v_personal boolean := true;
begin
  if v_user is not null then
    select coalesce(bool_and(p.privacy_preferences ->> 'personalizedRecs' is distinct from 'false'), true)
      into v_personal from user_preferences p where p.user_id = v_user;
  end if;

  return query
  with
  -- What people did with each plan: opened 1, saved 2, stole 3. Once a
  -- person, never the owner, never a test account.
  did as (
    select e.itinerary_id as plan, coalesce(e.user_id, e.visitor_id) as who, 1 as points, e.created_at as at
      from discover_events e where e.event_type in ('card_opened', 'place_plan_viewed') and e.created_at > now() - interval '365 days'
    union all
    select v.itinerary_id, v.user_id, 1, v.created_at from user_interactions v where v.interaction_type = 'view' and v.created_at > now() - interval '365 days'
    union all
    select s.itinerary_id, s.user_id, 2, s.created_at from saved_itineraries s
    union all
    select c.stolen_from_id, c.user_id, 3, c.created_at from itineraries c where c.stolen_from_id is not null
  ),
  fans as (
    select d.plan, d.who, max(d.points) as points, max(d.at) as at
    from did d join itineraries i on i.id = d.plan
    where d.who is not null and d.who is distinct from i.user_id and not is_excluded_account(d.who)
    group by d.plan, d.who
  ),
  pull as (
    select f.plan, sum(f.points) as ever, coalesce(sum(f.points) filter (where f.at > now() - interval '45 days'), 0) as lately
    from fans f group by f.plan
  ),
  -- The stops being ranked: only ones suggested_stops() would answer with.
  asked as (
    select stop_name_key(s.title) as key, s.title, s.plan_id, i.user_id as owner
    from suggested_stops(p_ids) s join itineraries i on i.id = s.plan_id
  ),
  picked as (
    select s.stop_key as key, count(distinct s.itinerary_id) as n
    from stop_sources s join itineraries i on i.id = s.itinerary_id
    where s.stop_key in (select a.key from asked a) and not is_excluded_account(i.user_id)
    group by s.stop_key
  ),
  popular as (
    select a.key, 3.0 * (count(distinct a.owner) - 1) + 2.0 * coalesce(max(k.n), 0) + ln(1 + coalesce(max(p.ever), 0)::numeric) as raw
    from asked a left join picked k on k.key = a.key left join pull p on p.plan = a.plan_id
    group by a.key
  ),
  -- Every word on discover, one row a plan. A plan's own place says nothing.
  shelf as (
    select i.id, i.user_id, stop_words(i.location) as place, 1 + ln(1 + coalesce(p.lately, 0)::numeric) as heat
    from itineraries i left join pull p on p.plan = i.id
    where i.is_public and i.show_on_discover and not coalesce(i.hidden_from_discover, false) and not coalesce(i.is_template, false)
    order by coalesce(p.lately, 0) desc, i.created_at desc
    limit 500
  ),
  shelf_words as (
    select distinct s.id, s.user_id, s.place, s.heat, w.word
    from shelf s join activities a on a.itinerary_id = s.id cross join lateral unnest(stop_words(a.title)) w(word)
    where w.word <> all (s.place)
  ),
  words as (
    select w.word, count(*)::numeric as plans, count(distinct w.user_id) as people, count(distinct w.place) as places, avg(w.heat) as heat
    from shelf_words w group by w.word
  ),
  buzz as (
    select w.word, least(1, greatest(0, w.heat / (select avg(s.heat) from shelf s) - 1)) * w.plans / (w.plans + 3) as worth
    from words w where w.word not like '#%' and w.plans >= 3 and w.people >= 2 and w.places >= 2
  ),
  -- What this person likes: made or stole 3, saved 2, opened 1, searched 2.
  mine as (
    select x.src, max(x.points)::numeric as points, max(x.plan::text)::uuid as plan, max(x.said) as said
    from (
      select i.id::text as src, 3 as points, i.id as plan, null::text as said from itineraries i where v_user is not null and i.user_id = v_user
      union all
      select d.plan::text, d.points, d.plan, null from did d where d.who = coalesce(v_user, v_device) and d.at > now() - interval '365 days'
      union all
      select 'search ' || lower(btrim(h.search_query)), 2, null, h.search_query from user_search_history h
       where v_user is not null and h.user_id = v_user and h.created_at > now() - interval '365 days'
    ) x
    where v_personal and x.src is not null
    group by x.src
  ),
  my_words as (
    select distinct m.src, m.points, w.word
    from mine m join itineraries i on i.id = m.plan join activities a on a.itinerary_id = i.id cross join lateral unnest(stop_words(a.title)) w(word)
    where w.word <> all (stop_words(i.location))
    union
    select m.src, m.points, w.word from mine m cross join lateral unnest(stop_words(m.said)) w(word) where m.said is not null
  ),
  total as (select coalesce(sum(m.points), 0) as points from mine m where m.src in (select w.src from my_words w)),
  likes as (
    select w.word,
           greatest(0, sum(w.points) / (select t.points from total t) - coalesce(max(o.plans), 0) / greatest((select count(*) from shelf), 1))
             * (select t.points / (t.points + 3) from total t) as worth
    from my_words w left join words o on o.word = w.word
    group by w.word
  ),
  said as (select distinct a.key, w.word from asked a cross join lateral unnest(stop_words(a.title)) w(word)),
  extra as (
    select s.key, coalesce(max(l.worth), 0) as yours, coalesce(max(b.worth), 0) as buzz
    from said s left join likes l on l.word = s.word left join buzz b on b.word = s.word
    group by s.key
  )
  select p.key, round(0.5 * p.raw / (p.raw + 4) + 0.3 * coalesce(e.yours, 0) + 0.2 * coalesce(e.buzz, 0), 4)::double precision
  from popular p left join extra e on e.key = p.key;
end;
$$;
revoke all on function public.stop_scores(uuid[], uuid) from public;
grant execute on function public.stop_scores(uuid[], uuid) to anon, authenticated;

-- Runs as the caller, like suggested_stops().
create or replace function public.ranked_stops(p_ids uuid[], p_visitor_id uuid default null)
returns table (plan_id uuid, title text, area text, day_number integer, weekday integer, clock text, score double precision)
language sql
stable
set search_path = public
as $$
  select s.plan_id, s.title, s.area, s.day_number, s.weekday, s.clock, coalesce(k.score, 0)
  from suggested_stops(p_ids) with ordinality s(plan_id, title, area, day_number, weekday, clock, n)
  left join stop_scores(p_ids, p_visitor_id) k on k.stop_key = stop_name_key(s.title)
  order by s.n;
$$;
revoke all on function public.ranked_stops(uuid[], uuid) from public;
grant execute on function public.ranked_stops(uuid[], uuid) to anon, authenticated;
