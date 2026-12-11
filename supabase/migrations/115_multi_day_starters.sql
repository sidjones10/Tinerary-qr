-- Story 25: trip starters span several days.
--
-- default_days  jsonb, an array of days, each an array of stop names, e.g.
--               [["arrive", "dinner"], ["hike"], ["head home"]].
--               Null means one day of default_stops (every event starter).
-- default_stops stays filled with every stop in order, so anything reading
--               only that column still works.
--
-- Additive only: no starter is deleted. Rows are upserted by slug.

alter table plan_starters add column if not exists default_days jsonb;

do $$ begin
  alter table plan_starters add constraint plan_starters_default_days_check
    check (default_days is null or jsonb_typeof(default_days) = 'array');
exception when duplicate_object then null; end $$;

with trips (slug, name, description, days, sort_order) as (
  values
    ('weekend-away', 'weekend away', 'two nights somewhere close.',
      '[["arrive", "dinner", "games"], ["breakfast", "swim", "arcade", "dinner out"], ["brunch", "head home"]]'::jsonb, 4),
    ('cabin-trip', 'cabin trip', 'a few nights out in the woods.',
      '[["grocery run", "arrive", "cook dinner", "fire pit"], ["visit lake", "picnic lunch", "hike", "game night"], ["big breakfast", "clean up", "head home"]]'::jsonb, 7),
    ('beach-trip', 'beach trip', 'sun, sand and a hotel by the water.',
      '[["grocery stop", "arrive at hotel", "sunset dinner"], ["breakfast", "beach day", "surf", "seafood dinner"], ["breakfast", "last swim", "head home"]]'::jsonb, 8),
    ('city-weekend', 'city weekend', 'two days, one new city.',
      '[["arrive", "check in", "dinner out", "rooftop drinks"], ["brunch", "walk a neighborhood", "museum", "night out"], ["coffee", "one last bite", "head home"]]'::jsonb, 9),
    ('road-trip', 'road trip', 'the drive is half of it.',
      '[["hit the road", "snack stop", "roadside lunch", "check in"], ["scenic stop", "hike", "local diner", "stargazing"], ["breakfast", "drive home"]]'::jsonb, 10),
    ('bach-weekend', 'bach weekend', 'one weekend, the whole group.',
      '[["arrive", "welcome dinner", "bar crawl"], ["brunch", "pool day", "get ready", "big night out"], ["recovery brunch", "head home"]]'::jsonb, 11),
    ('ski-trip', 'ski trip', 'first chair to hot tub.',
      '[["arrive", "rent gear", "dinner in"], ["first chair", "lunch on the mountain", "après", "hot tub"], ["morning runs", "pack up", "head home"]]'::jsonb, 12)
)
insert into plan_starters (slug, name, description, default_stops, default_days, kind, sort_order, is_active)
select slug, name, description,
       array(
         select s.stop
         from jsonb_array_elements(days) with ordinality as d(day, n),
              jsonb_array_elements_text(d.day) with ordinality as s(stop, m)
         order by d.n, s.m
       ),
       days, 'trip', sort_order, true
from trips
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description,
  default_stops = excluded.default_stops,
  default_days = excluded.default_days,
  kind = 'trip',
  sort_order = excluded.sort_order;
