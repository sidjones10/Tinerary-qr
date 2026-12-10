-- ============================================================================
-- Discover lists a trip by the trip's own setting, not its owner's profile.
-- ============================================================================
-- discover_cards() stops filtering on profile privacy, and says whether the
-- author's profile may be opened so "made by" can drop its link.
--
-- Applying this puts every "on discover" trip of a followers-only or private
-- profile back on discover. Apply it only once those owners have been asked.

-- The return type gains a column, so the function is replaced, not altered.
drop function if exists public.discover_cards(uuid[], integer, integer);

create function public.discover_cards(p_ids uuid[] default null::uuid[], p_limit integer default 60, p_offset integer default 0)
returns table(
  id uuid, slug text, title text, kind text, start_date text, end_date text, date_tbd boolean,
  location text, share_precise_location boolean, image_url text,
  author_id uuid, author_name text, author_username text, author_avatar_url text,
  steals integer, saves integer, saved boolean, stop_count integer, first_stops text[],
  author_profile_open boolean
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
    coalesce(st.first_stops, '{}'),
    can_view_profile(auth.uid(), i.user_id)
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

grant execute on function public.discover_cards(uuid[], integer, integer) to anon, authenticated;
