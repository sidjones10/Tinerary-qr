-- Rows as they are in production today: every plan has a readable slug.
insert into itineraries (id, title, kind, is_public, show_on_discover) values
  ('00000000-0000-4000-8000-000000000001', 'Weekend Away', 'trip', true, false),   -- private (link only)
  ('00000000-0000-4000-8000-000000000002', 'Secret Party', 'event', false, false), -- not shared
  ('00000000-0000-4000-8000-000000000003', '3 Days in NYC', 'trip', true, true);   -- public
