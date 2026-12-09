-- Story 16: seasons as data.
--
-- A season is a dated release of auteurs and their featured itineraries.
-- /auteurs renders from these tables; nothing about the date lives in code.
--
-- release_month  the month the season arrives (stored as the first of it).
-- release_date   the exact day, set by hand once it is decided. While it is
--                null the site says "<title> arrives <Month Year>"; once set
--                it shows the full date.
-- status         'upcoming' until it is out, then 'released'. A season whose
--                release_date has arrived is treated as released even if the
--                status has not been flipped yet.
create table if not exists seasons (
  id uuid primary key default gen_random_uuid(),
  number integer not null unique check (number > 0),
  title text not null,
  release_month date not null check (extract(day from release_month) = 1),
  release_date date,
  status text not null default 'upcoming' check (status in ('upcoming', 'released')),
  created_at timestamptz not null default now(),
  constraint seasons_release_date_in_month check (
    release_date is null or date_trunc('month', release_date)::date = release_month
  )
);

create table if not exists auteurs (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references seasons(id) on delete restrict,
  name text not null,
  tier text not null check (tier in ('Founder', 'Anchor', 'Taste-Maker', 'Wildcard')),
  bio text not null default '',
  image_url text,
  profile_id uuid references profiles(id) on delete set null,
  sort_order integer not null default 0,
  -- Hide instead of deleting: an unpublished auteur stays in the table.
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists auteurs_season_idx on auteurs(season_id);

-- A featured itinerary belongs to at most one season.
alter table itineraries add column if not exists season_id uuid references seasons(id) on delete set null;
create index if not exists itineraries_season_idx on itineraries(season_id) where season_id is not null;

alter table seasons enable row level security;
alter table auteurs enable row level security;

drop policy if exists "Anyone can read seasons" on seasons;
create policy "Anyone can read seasons" on seasons for select to anon, authenticated using (true);
drop policy if exists "Admins manage seasons" on seasons;
create policy "Admins manage seasons" on seasons for all to authenticated
  using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists "Anyone can read published auteurs" on auteurs;
create policy "Anyone can read published auteurs" on auteurs for select to anon, authenticated using (is_published);
drop policy if exists "Admins manage auteurs" on auteurs;
create policy "Admins manage auteurs" on auteurs for all to authenticated
  using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

grant select on seasons, auteurs to anon, authenticated;

-- Only admins may attach an itinerary to a season (same rule as is_featured).
create or replace function guard_itinerary_season_id() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.season_id is distinct from old.season_id
     and auth.uid() is not null and not is_admin(auth.uid()) then
    new.season_id := old.season_id;
  end if;
  return new;
end $$;

drop trigger if exists guard_itinerary_season_id on itineraries;
create trigger guard_itinerary_season_id before update on itineraries
  for each row execute function guard_itinerary_season_id();

create or replace function guard_itinerary_season_id_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.season_id is not null and auth.uid() is not null and not is_admin(auth.uid()) then
    new.season_id := null;
  end if;
  return new;
end $$;

drop trigger if exists guard_itinerary_season_id_insert on itineraries;
create trigger guard_itinerary_season_id_insert before insert on itineraries
  for each row execute function guard_itinerary_season_id_insert();

-- Season One: January 2027, exact day still to be set.
insert into seasons (number, title, release_month, release_date, status)
values (1, 'Season One', date '2027-01-01', null, 'upcoming')
on conflict (number) do nothing;

-- The founder was the one auteur listed in code (lib/auteurs.ts).
insert into auteurs (season_id, name, tier, bio, sort_order)
select s.id, 'Sid Fall', 'Founder',
       'Founder of Tinerary. Senegalese-American filmmaker, screenwriter, and analyst. Her Dakar itinerary is Tinerary''s opening chapter.',
       1
from seasons s
where s.number = 1 and not exists (select 1 from auteurs a where a.season_id = s.id and a.name = 'Sid Fall');
