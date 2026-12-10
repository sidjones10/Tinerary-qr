-- Discover card and the one discover feed.
--
-- 1. itineraries.show_on_discover: the organiser's switch for appearing in
--    discover. On by default, so nothing that is public today drops out.
--    A trip appears in discover only when it is public AND this is true.
-- 2. trip_steal_count: how many copies were made of a trip. Copies start
--    private, so a visitor cannot count them through row-level security.
-- 3. discover_cards: everything a card shows, in one call. It runs with the
--    caller's own rights, so row-level security still decides which trips,
--    stops and saves come back.

alter table public.itineraries
  add column if not exists show_on_discover boolean not null default true;

comment on column public.itineraries.show_on_discover is
  'Organiser''s choice to appear in discover. Only applies while is_public is true.';

create index if not exists itineraries_discover_idx
  on public.itineraries (created_at desc)
  where is_public and show_on_discover;

create or replace function public.trip_steal_count(p_itinerary_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::int from itineraries where stolen_from_id = p_itinerary_id;
$$;

revoke all on function public.trip_steal_count(uuid) from public;
grant execute on function public.trip_steal_count(uuid) to anon, authenticated;

-- p_ids null  -> the discover feed: public, shown on discover, author visible.
-- p_ids given -> those trips the caller may read, in the order given
--                (the following tab, saved and liked lists).
create or replace function public.discover_cards(
  p_ids uuid[] default null,
  p_limit integer default 60,
  p_offset integer default 0
)
returns table (
  id uuid,
  slug text,
  title text,
  kind text,
  start_date text,
  end_date text,
  date_tbd boolean,
  location text,
  share_precise_location boolean,
  image_url text,
  author_id uuid,
  author_name text,
  author_username text,
  author_avatar_url text,
  steals integer,
  saves integer,
  saved boolean,
  stop_count integer,
  first_stops text[]
)
language sql
stable
security invoker
set search_path = public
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
  left join itinerary_metrics m on m.itinerary_id = i.id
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
        and can_view_profile(auth.uid(), i.user_id)
      else i.id = any (p_ids)
    end
  order by
    case when p_ids is not null then array_position(p_ids, i.id) end,
    coalesce(i.is_featured, false) desc,
    coalesce(m.trending_score, 0) desc,
    i.created_at desc
  limit greatest(1, least(coalesce(p_limit, 60), 200))
  offset greatest(0, coalesce(p_offset, 0));
$$;

revoke all on function public.discover_cards(uuid[], integer, integer) from public;
grant execute on function public.discover_cards(uuid[], integer, integer) to anon, authenticated;
