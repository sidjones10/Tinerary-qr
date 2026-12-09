-- Story 14: the start-something flow.
--
-- kind      what the organiser said they were starting: 'trip' (going
--           somewhere) or 'event' (a plan, staying in town). Older rows have
--           no kind and keep being read from their dates.
-- date_tbd  start_date is required, so a plan sent before a date is chosen
--           stores a placeholder and sets this flag; pages show "date to be
--           decided" instead of the placeholder.
alter table itineraries add column if not exists kind text;
do $$ begin
  alter table itineraries add constraint itineraries_kind_check check (kind in ('trip', 'event'));
exception when duplicate_object then null; end $$;
alter table itineraries add column if not exists date_tbd boolean not null default false;

-- Ready-made starters shown on step 2. Data, so they can be edited, added to
-- or retired (is_active = false) without a deploy.
create table if not exists plan_starters (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null,
  default_stops text[] not null default '{}',
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table plan_starters enable row level security;

drop policy if exists "Anyone can read active starters" on plan_starters;
create policy "Anyone can read active starters" on plan_starters
  for select to anon, authenticated using (is_active);

drop policy if exists "Admins manage starters" on plan_starters;
create policy "Admins manage starters" on plan_starters
  for all to authenticated using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

grant select on plan_starters to anon, authenticated;

insert into plan_starters (slug, name, description, default_stops, sort_order) values
  ('birthday-dinner', 'birthday dinner', 'one table, one cake, zero stress.', array['dinner', 'drinks', 'after'], 1),
  ('girls-night', 'girls’ night', 'get ready together, then go out.', array['pregame', 'dinner', 'dancing'], 2),
  ('galentines', 'galentine’s', 'your people, pink everything.', array['brunch', 'gifts', 'movie night'], 3),
  ('weekend-away', 'weekend away', 'two nights somewhere close.', array['arrive', 'explore', 'brunch'], 4),
  ('festival', 'festival', 'lineup, meetup spot, ride home.', array['meet up', 'sets', 'ride home'], 5),
  ('game-day', 'game day', 'tailgate to final whistle.', array['tailgate', 'game', 'afterparty'], 6)
on conflict (slug) do nothing;
