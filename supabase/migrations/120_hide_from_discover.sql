-- 120: admins can hide a plan from discover without touching it (story 78).
--
-- "Make private" is gone from the admin pages: it overwrote the owner's own
-- public/private choice. Instead an admin can hide a plan from discover and
-- explore. Hiding:
--   * needs a written reason, which the owner sees on their plan;
--   * never changes is_public / show_on_discover, never deletes anything;
--   * is undone with "unhide".
--
-- 1. itineraries.hidden_from_discover: the flag discover filters on. Only an
--    admin (or the server's service role, or a direct database session) can
--    change it; anyone else's change is put back, like guard_itinerary_is_featured.
-- 2. discover_hides: one row per hide, with the reason, who hid it and when,
--    and who unhid it and when. Rows are kept after an unhide, as history.
--    Readable by the plan's owner and admins only, so the reason never goes
--    to visitors.
-- 3. discover_cards() (migration 114) leaves hidden plans out of the discover
--    feed. Lists of known ids (saved, liked, a profile) still include them:
--    hiding is about discover, not about the owner's profile.
--
-- Nothing is deleted. Existing plans start not hidden.

alter table public.itineraries
  add column if not exists hidden_from_discover boolean not null default false;

comment on column public.itineraries.hidden_from_discover is
  'Set by an admin (story 78) to keep a plan off discover and explore without changing the owner''s public/private setting. See discover_hides for the reason.';

create or replace function public.guard_itinerary_hidden_from_discover()
returns trigger
language plpgsql
set search_path = public
as $fn$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if is_admin(auth.uid()) then
    return new;
  end if;
  new.hidden_from_discover := old.hidden_from_discover;
  return new;
end;
$fn$;

drop trigger if exists trg_guard_itinerary_hidden_from_discover on public.itineraries;
create trigger trg_guard_itinerary_hidden_from_discover
  before update on public.itineraries
  for each row execute function public.guard_itinerary_hidden_from_discover();

create table if not exists public.discover_hides (
  id uuid primary key default gen_random_uuid(),
  itinerary_id uuid not null references public.itineraries(id) on delete cascade,
  reason text not null check (length(btrim(reason)) between 1 and 500),
  hidden_by uuid references public.profiles(id) on delete set null,
  hidden_at timestamptz not null default now(),
  unhidden_by uuid references public.profiles(id) on delete set null,
  unhidden_at timestamptz
);

-- At most one open hide per plan.
create unique index if not exists discover_hides_one_open
  on public.discover_hides (itinerary_id) where unhidden_at is null;

alter table public.discover_hides enable row level security;

drop policy if exists "owner and admins read discover hides" on public.discover_hides;
create policy "owner and admins read discover hides"
  on public.discover_hides for select
  to authenticated
  using (
    is_admin(auth.uid())
    or exists (select 1 from public.itineraries i where i.id = discover_hides.itinerary_id and i.user_id = auth.uid())
  );
-- No insert/update/delete policy: only the server (service role) writes here,
-- from the admin route that also writes the audit log.

-- 3. discover_cards, as in 114, plus: hidden plans are left out of the feed.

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
          and not coalesce(i.hidden_from_discover, false)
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
