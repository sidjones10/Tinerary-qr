-- Story 98: the homepage shows up to three plans Sid picks by hand.
--
-- 1. homepage_features: which plans are featured on the homepage, in order
--    (position 1 to 3). Set only by an admin, through the server route
--    /api/admin/homepage-featured (service role). Nobody reads the table
--    directly: the homepage reads homepage_featured().
-- 2. homepage_feature_problems(id): why a plan can't be featured, as short
--    lowercase reasons. Empty means it can. A plan can be featured only if it
--    is public and on discover, upcoming or undated, has a place, at least
--    three stops and a cover photo that isn't under review.
-- 3. homepage_featured(today): the featured plans that still pass those
--    rules, in order. A plan that stops passing (made private, over, its
--    cover removed or reported) drops off the homepage by itself; its row
--    stays so it comes back if the plan passes again. Fewer than three is
--    fine: the homepage shows what there is.
--
-- card_url / card_url_2x are copies of the cover sized for the homepage card
-- (made in the admin's browser, each under 300 KB, kept in the cover-media
-- bucket next to the plan's own files). They are used only while the plan's
-- first cover photo is still the one they were made from (card_source);
-- otherwise, or without them, the page uses the cover itself.
--
-- Nothing existing is changed or deleted. Depends on 120 (hidden_from_discover)
-- and 125 (itinerary_cover_media).

create table if not exists public.homepage_features (
  position smallint primary key check (position between 1 and 3),
  itinerary_id uuid not null unique references public.itineraries(id) on delete cascade,
  card_url text,
  card_url_2x text,
  -- The cover the copies were made from. If the owner changes their cover,
  -- the copies no longer match and the page uses the new cover instead.
  card_source text,
  card_width integer,
  card_height integer,
  set_by uuid,
  set_at timestamptz not null default now()
);

alter table public.homepage_features enable row level security;
-- No policies: only the service role (the admin route) reads or writes it.
revoke all on public.homepage_features from anon, authenticated;

create or replace function public.homepage_feature_problems(p_itinerary_id uuid, p_today date default current_date)
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  with plan as (
    select i.*,
      (select count(*) from public.activities a where a.itinerary_id = i.id) as stop_count,
      exists (
        select 1 from public.itinerary_cover_media m
        where m.itinerary_id = i.id and m.kind = 'photo' and not m.under_review
      ) as has_cover
    from public.itineraries i
    where i.id = p_itinerary_id
  )
  select coalesce((
    select array_remove(array[
      case when not coalesce(plan.is_public, false) then 'it isn''t public' end,
      case when plan.is_public and not coalesce(plan.show_on_discover, true) then 'it isn''t on discover' end,
      case when coalesce(plan.hidden_from_discover, false) then 'it''s hidden from discover' end,
      case when not coalesce(plan.date_tbd, false)
             and coalesce(plan.end_date, plan.start_date) is not null
             and coalesce(plan.end_date, plan.start_date) < p_today
           then 'it''s over' end,
      case when nullif(btrim(coalesce(plan.location, '')), '') is null then 'it has no place' end,
      case when plan.stop_count < 3 then 'it has fewer than 3 stops' end,
      case when not plan.has_cover then 'it has no cover photo' end
    ], null)
    from plan
  ), array['no plan with that id']);
$$;

revoke all on function public.homepage_feature_problems(uuid, date) from public, anon, authenticated;
grant execute on function public.homepage_feature_problems(uuid, date) to service_role;

create or replace function public.homepage_featured(p_today date default current_date)
returns table (
  "position" smallint,
  id uuid,
  slug text,
  title text,
  kind text,
  location text,
  share_precise_location boolean,
  start_date date,
  end_date date,
  date_tbd boolean,
  stop_count integer,
  day_count integer,
  author_name text,
  author_username text,
  cover_url text,
  card_url text,
  card_url_2x text,
  card_width integer,
  card_height integer
)
language sql
stable
security definer
set search_path = public
as $$
  select
    f.position,
    i.id,
    i.slug,
    i.title,
    i.kind,
    i.location,
    i.share_precise_location,
    i.start_date,
    i.end_date,
    coalesce(i.date_tbd, false),
    (select count(*)::int from public.activities a where a.itinerary_id = i.id),
    case
      when not coalesce(i.date_tbd, false) and i.start_date is not null
        then (coalesce(i.end_date, i.start_date) - i.start_date) + 1
      else (
        select max((substring(a.day from '(\d+)'))::int)
        from public.activities a
        where a.itinerary_id = i.id and a.day ~ '\d'
      )
    end,
    p.name,
    p.username,
    c.url,
    case when f.card_source = c.url then f.card_url end,
    case when f.card_source = c.url then f.card_url_2x end,
    case when f.card_source = c.url then f.card_width end,
    case when f.card_source = c.url then f.card_height end
  from public.homepage_features f
  join public.itineraries i on i.id = f.itinerary_id
  left join public.profiles p on p.id = i.user_id
  left join lateral (
    select m.url from public.itinerary_cover_media m
    where m.itinerary_id = i.id and m.kind = 'photo' and not m.under_review
    order by m.position limit 1
  ) c on true
  where cardinality(public.homepage_feature_problems(i.id, p_today)) = 0
  order by f.position;
$$;

revoke all on function public.homepage_featured(date) from public;
grant execute on function public.homepage_featured(date) to anon, authenticated, service_role;
