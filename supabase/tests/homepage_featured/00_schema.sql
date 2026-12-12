-- What migration 133 reads, in an empty throwaway database.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
grant usage on schema public to anon, authenticated, service_role;
drop table if exists homepage_features, itinerary_cover_media, activities, profiles, itineraries cascade;
create table profiles (id uuid primary key, name text, username text);
create table itineraries (
  id uuid primary key, user_id uuid not null, title text, slug text, kind text default 'trip',
  location text, share_precise_location boolean default true,
  start_date date, end_date date, date_tbd boolean default false,
  is_public boolean not null default true, show_on_discover boolean not null default true,
  hidden_from_discover boolean not null default false
);
create table activities (id serial primary key, itinerary_id uuid references itineraries(id) on delete cascade, title text, day text);
create table itinerary_cover_media (
  id serial primary key, itinerary_id uuid references itineraries(id) on delete cascade,
  kind text not null default 'photo', url text not null, position smallint not null, under_review boolean not null default false
);
grant select on itineraries, activities, profiles, itinerary_cover_media to anon, authenticated;
