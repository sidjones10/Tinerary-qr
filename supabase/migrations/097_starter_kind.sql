-- Starters carry a type, so step 2 shows trip starters to someone starting a
-- trip and event starters to someone starting an event.
--
-- kind  'trip' (going somewhere) or 'event' (staying in town), the same two
--       values as itineraries.kind.
--
-- Starters stay data. To add one:
--   insert into plan_starters (slug, name, description, default_stops, sort_order, kind)
--   values ('lake-weekend', 'lake weekend', 'one line about it.', array['drive up', 'swim', 'cookout'], 10, 'trip');
-- To retire one without deleting it: update plan_starters set is_active = false where slug = '...';
alter table plan_starters add column if not exists kind text not null default 'event';
do $$ begin
  alter table plan_starters add constraint plan_starters_kind_check check (kind in ('trip', 'event'));
exception when duplicate_object then null; end $$;

-- Of the first six, only "weekend away" is going somewhere.
update plan_starters set kind = 'trip' where slug = 'weekend-away';

create index if not exists plan_starters_kind_idx on plan_starters (kind, sort_order) where is_active;
