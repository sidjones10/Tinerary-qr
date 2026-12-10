-- ============================================================================
-- Two visibility settings: private and public.
-- ============================================================================
-- private (the default): opens for anyone with the link. Never listed.
--   stored as is_public = true, show_on_discover = false
-- public: anyone can find it on discover, search and the owner's profile.
--   stored as is_public = true, show_on_discover = true
-- (is_public = false is the older "not shared yet": only the owner opens it.
--  Those rows are left exactly as they are.)
--
-- The profile-level privacy setting (public / followers / private) is retired.
-- What people chose stays stored in user_preferences; nothing reads it now.

-- 1. New trips are private unless their maker says otherwise. ----------------
alter table public.itineraries alter column show_on_discover set default false;

-- 2. Trips marked for discover whose owner had a non-public profile become
--    private, and each one is written down so its owner can be asked once.
create table if not exists public.trip_visibility_migration (
  itinerary_id uuid primary key references public.itineraries(id) on delete cascade,
  user_id uuid not null,
  profile_setting text not null,
  recorded_at timestamptz not null default now(),
  answered_at timestamptz,
  answer text check (answer in ('public', 'private'))
);

comment on table public.trip_visibility_migration is
  'Trips that were on discover under a followers-only or private profile and were made private when profile privacy was retired. answered_at is set once the owner has been asked.';

alter table public.trip_visibility_migration enable row level security;

drop policy if exists "Owners read their migrated trips" on public.trip_visibility_migration;
create policy "Owners read their migrated trips" on public.trip_visibility_migration
  for select using (user_id = auth.uid());

revoke all on public.trip_visibility_migration from anon;
grant select on public.trip_visibility_migration to authenticated;

insert into public.trip_visibility_migration (itinerary_id, user_id, profile_setting)
select i.id, i.user_id, u.privacy_preferences->>'profilePrivacy'
from public.itineraries i
join public.user_preferences u on u.user_id = i.user_id
where i.is_public = true
  and i.show_on_discover = true
  and u.privacy_preferences->>'profilePrivacy' in ('followers', 'private')
on conflict (itinerary_id) do nothing;

update public.itineraries i
set show_on_discover = false
from public.trip_visibility_migration m
where m.itinerary_id = i.id and m.answered_at is null and i.show_on_discover = true;

-- The owner's answer to "N of your trips are private. make them public?".
-- Asked once: either answer closes the question for every recorded trip.
create or replace function public.answer_private_trips_prompt(p_make_public boolean)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;

  if p_make_public then
    update itineraries i
    set show_on_discover = true
    from trip_visibility_migration m
    where m.itinerary_id = i.id
      and m.user_id = auth.uid()
      and m.answered_at is null
      and i.user_id = auth.uid()
      and i.is_public = true;
  end if;

  update trip_visibility_migration
  set answered_at = now(), answer = case when p_make_public then 'public' else 'private' end
  where user_id = auth.uid() and answered_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.answer_private_trips_prompt(boolean) from public, anon;
grant execute on function public.answer_private_trips_prompt(boolean) to authenticated;

-- 3. Profile privacy is retired: every profile opens. -------------------------
-- Kept as functions because followers lists, shareable checks and the owner
-- card call them; they now always answer "open".
create or replace function public.can_view_profile(viewer_id uuid, target_id uuid)
returns boolean
language sql
stable
set search_path to 'public'
as $$
  select true;
$$;

create or replace function public.get_profile_privacy(target_user_id uuid)
returns text
language sql
stable
set search_path to 'public'
as $$
  select 'public'::text;
$$;

-- 4. Discover: public trips only, newest first. -------------------------------
-- Listed when it is public, not a template and has at least one stop. No
-- ranking. (A draft is never in this table as public.)
-- "Not already over" is not applied here yet: on the day this was written it
-- would have removed half of what discover shows, so it waits for a decision.
create or replace function public.discover_cards(p_ids uuid[] default null::uuid[], p_limit integer default 60, p_offset integer default 0)
returns table(
  id uuid, slug text, title text, kind text, start_date text, end_date text, date_tbd boolean,
  location text, share_precise_location boolean, image_url text,
  author_id uuid, author_name text, author_username text, author_avatar_url text,
  steals integer, saves integer, saved boolean, stop_count integer, first_stops text[]
)
language sql
stable
set search_path to 'public'
as $$
  select
    i.id,
    i.slug,
    i.title,
    case
      when i.kind in ('trip', 'event') then i.kind
      when i.end_date is not null and i.start_date is not null and i.end_date::date > i.start_date::date then 'trip'
      else 'event'
    end,
    i.start_date::text,
    i.end_date::text,
    coalesce(i.date_tbd, false),
    i.location,
    coalesce(i.share_precise_location, true),
    i.image_url,
    i.user_id,
    p.name,
    p.username,
    p.avatar_url,
    trip_steal_count(i.id),
    (select count(*)::int from saved_itineraries s where s.itinerary_id = i.id and s.type = 'save'),
    exists (
      select 1 from saved_itineraries s
      where s.itinerary_id = i.id and s.type = 'save' and s.user_id = auth.uid()
    ),
    coalesce(st.stop_count, 0),
    coalesce(st.first_stops, '{}')
  from itineraries i
  left join profiles p on p.id = i.user_id
  left join lateral (
    select
      count(*)::int as stop_count,
      (array_agg(
        a.title
        order by
          case when t.all_timed then a.start_time end,
          coalesce(a.order_index, 0),
          a.created_at
      ))[1:3] as first_stops
    from activities a
    cross join (
      select coalesce(bool_and(x.start_time is not null), false) as all_timed
      from activities x
      where x.itinerary_id = i.id
    ) t
    where a.itinerary_id = i.id
  ) st on true
  where
    case
      when p_ids is null then
        i.is_public
        and i.show_on_discover
        and not coalesce(i.is_template, false)
        and coalesce(st.stop_count, 0) >= 1
      else i.id = any (p_ids)
    end
  order by
    case when p_ids is not null then array_position(p_ids, i.id) end,
    i.created_at desc
  limit greatest(1, least(coalesce(p_limit, 60), 200))
  offset greatest(0, coalesce(p_offset, 0));
$$;
