-- 114: discover is ranked inside Supabase.
--
-- Sid, 11 Dec 2026: what discover pushes is decided by an algorithm that
-- lives in the database, and plans that are over still show (discover keeps
-- people engaged). Until now discover_cards() listed newest first (102).
--
-- 1. discover_score(): one plan's score, from plain inputs, so it can be
--    tested and tuned on its own. Featured plans always lead; then
--      35% engagement   steals, saves, views, shares, likes, comments (log scale)
--      25% freshness    halves about every 3 weeks since created or edited
--      20% completeness a place, 3+ stops, a photo
--      20% timing       1 while still to come (or undated), 0.4 once it is over
-- 2. discover_cards() gains p_today, the viewer's own calendar day, so "over"
--    matches what they see. Without it, the server's date is used. Lists of
--    known ids (following, saved, liked, profiles) keep the order given.
--
-- Nothing is deleted or hidden by this migration.

create or replace function public.discover_score(
  p_featured boolean,
  p_steals integer,
  p_saves integer,
  p_views integer,
  p_shares integer,
  p_likes integer,
  p_comments integer,
  p_last_touched timestamptz,
  p_now timestamptz,
  p_has_place boolean,
  p_stops integer,
  p_has_image boolean,
  p_over boolean
)
returns numeric
language sql
immutable
set search_path to 'public'
as $$
  select
    (case when coalesce(p_featured, false) then 1 else 0 end)
    + 0.35 * least(1, ln(1 + 5 * coalesce(p_steals, 0) + 3 * coalesce(p_saves, 0) + coalesce(p_views, 0)
                          + 5 * coalesce(p_shares, 0) + 2 * coalesce(p_likes, 0) + 4 * coalesce(p_comments, 0)) / ln(1000))
    + 0.25 * exp(-greatest(0, extract(epoch from (p_now - coalesce(p_last_touched, p_now))) / 86400.0) / 30.0)
    + 0.20 * ((case when coalesce(p_has_place, false) then 0.4 else 0 end)
              + (case when coalesce(p_stops, 0) >= 3 then 0.4 when coalesce(p_stops, 0) >= 1 then 0.2 else 0 end)
              + (case when coalesce(p_has_image, false) then 0.2 else 0 end))
    + 0.20 * (case when coalesce(p_over, false) then 0.4 else 1 end)
$$;

grant execute on function public.discover_score(boolean, integer, integer, integer, integer, integer, integer, timestamptz, timestamptz, boolean, integer, boolean, boolean) to anon, authenticated;

-- The old three-argument version is replaced, so a call can never be ambiguous.
drop function if exists public.discover_cards(uuid[], integer, integer);

create or replace function public.discover_cards(
  p_ids uuid[] default null::uuid[],
  p_limit integer default 60,
  p_offset integer default 0,
  p_today date default null
)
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
  with cards as (
    select
      i.id,
      i.slug,
      i.title,
      case
        when i.kind in ('trip', 'event') then i.kind
        when i.end_date is not null and i.start_date is not null
          and left(i.end_date::text, 10)::date > left(i.start_date::text, 10)::date then 'trip'
        else 'event'
      end as kind,
      i.start_date::text as start_date,
      i.end_date::text as end_date,
      coalesce(i.date_tbd, false) as date_tbd,
      i.location,
      coalesce(i.share_precise_location, true) as share_precise_location,
      i.image_url,
      i.user_id as author_id,
      p.name as author_name,
      p.username as author_username,
      p.avatar_url as author_avatar_url,
      trip_steal_count(i.id) as steals,
      (select count(*)::int from saved_itineraries s where s.itinerary_id = i.id and s.type = 'save') as saves,
      exists (
        select 1 from saved_itineraries s
        where s.itinerary_id = i.id and s.type = 'save' and s.user_id = auth.uid()
      ) as saved,
      coalesce(st.stop_count, 0) as stop_count,
      coalesce(st.first_stops, '{}') as first_stops,
      i.created_at,
      greatest(i.created_at, coalesce(i.updated_at, i.created_at)) as last_touched,
      coalesce(i.is_featured, false) as featured,
      m.view_count, m.share_count, m.like_count, m.comment_count,
      -- Over: the last day (end, or start when there is no end) is before today,
      -- compared as calendar days. A plan with no date is never over.
      (
        not coalesce(i.date_tbd, false)
        and i.start_date is not null
        and greatest(
          left(i.start_date::text, 10)::date,
          coalesce(left(i.end_date::text, 10)::date, left(i.start_date::text, 10)::date)
        ) < coalesce(p_today, current_date)
      ) as over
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
          and coalesce(st.stop_count, 0) >= 1
        else i.id = any (p_ids)
      end
  )
  select
    c.id, c.slug, c.title, c.kind, c.start_date, c.end_date, c.date_tbd,
    c.location, c.share_precise_location, c.image_url,
    c.author_id, c.author_name, c.author_username, c.author_avatar_url,
    c.steals, c.saves, c.saved, c.stop_count, c.first_stops
  from cards c
  order by
    case when p_ids is not null then array_position(p_ids, c.id) end,
    discover_score(
      c.featured, c.steals, c.saves, c.view_count, c.share_count, c.like_count, c.comment_count,
      c.last_touched, now(),
      nullif(trim(coalesce(c.location, '')), '') is not null, c.stop_count, nullif(c.image_url, '') is not null,
      c.over
    ) desc,
    c.created_at desc
  limit greatest(1, least(coalesce(p_limit, 60), 200))
  offset greatest(0, coalesce(p_offset, 0));
$$;

revoke all on function public.discover_cards(uuid[], integer, integer, date) from public;
grant execute on function public.discover_cards(uuid[], integer, integer, date) to anon, authenticated;
