-- Story 67: the discover loop (place mode).
--
-- 1. discover_events: what happens on discover that only the browser knows
--    about. Story 67 measures how many visitors go into place mode, how many
--    plans they look at inside it, and steals that start inside it versus in
--    the everything feed. First-party only; no name, email or IP is stored.
--    `view` is there for story 68b ("plans" / "photos").
-- 2. log_discover_event(): the only way in. Checks the plan is on discover,
--    and that a steal really happened.
-- 3. discover_card_origins(): for a stolen copy on discover, its original,
--    so the card can say "see the original". Only originals that are
--    themselves public and on discover are named.
-- 4. discover_place_report(): the figures, for admins.
--
-- Nothing existing is changed or deleted.

-- 1.
create table if not exists public.discover_events (
  id bigint generated always as identity primary key,
  event_type text not null check (event_type in ('place_mode_entered', 'place_plan_viewed', 'discover_steal')),
  itinerary_id uuid references public.itineraries(id) on delete set null,
  user_id uuid,
  -- Random per-device id for logged-out visitors (the guest token).
  visitor_id uuid,
  -- The town place mode was in ("amsterdam"), or null in the everything feed.
  place_key text check (place_key is null or char_length(place_key) <= 80),
  view text check (view is null or view in ('plans', 'photos')),
  created_at timestamptz not null default now()
);

create index if not exists discover_events_created_idx on public.discover_events (created_at);
create index if not exists discover_events_type_idx on public.discover_events (event_type, created_at);

alter table public.discover_events enable row level security;

drop policy if exists "Admins can read discover events" on public.discover_events;
create policy "Admins can read discover events" on public.discover_events
  for select using (public.is_admin(auth.uid()));
-- No insert/update/delete policy: rows come only from log_discover_event().

revoke all on public.discover_events from anon, authenticated;
grant select on public.discover_events to authenticated;

-- 2.
create or replace function public.log_discover_event(
  p_event_type text,
  p_itinerary_id uuid,
  p_visitor_id uuid default null,
  p_place_key text default null,
  p_view text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_place text := nullif(left(trim(lower(coalesce(p_place_key, ''))), 80), '');
  v_view text := case when p_view in ('plans', 'photos') then p_view end;
begin
  if p_event_type not in ('place_mode_entered', 'place_plan_viewed', 'discover_steal') then
    return;
  end if;
  if p_event_type in ('place_mode_entered', 'place_plan_viewed') and v_place is null then
    return;
  end if;
  -- Only plans that are on discover.
  if not exists (
    select 1 from itineraries i
    where i.id = p_itinerary_id
      and i.is_public
      and coalesce(i.show_on_discover, true)
      and not coalesce(i.hidden_from_discover, false)
  ) then
    return;
  end if;
  -- A steal counts only when this person really has a fresh copy of the plan.
  if p_event_type = 'discover_steal' and (
    v_user is null or not exists (
      select 1 from itineraries c
      where c.user_id = v_user
        and c.stolen_from_id = p_itinerary_id
        and c.created_at > now() - interval '30 minutes'
    ) or exists (
      select 1 from discover_events e
      where e.event_type = 'discover_steal' and e.user_id = v_user and e.itinerary_id = p_itinerary_id
        and e.created_at > now() - interval '30 minutes'
    )
  ) then
    return;
  end if;
  -- A plan seen again in the same place within half an hour is not a new view.
  if p_event_type = 'place_plan_viewed' and exists (
    select 1 from discover_events e
    where e.event_type = 'place_plan_viewed'
      and e.itinerary_id = p_itinerary_id
      and e.place_key = v_place
      and coalesce(e.user_id, e.visitor_id) = coalesce(v_user, p_visitor_id)
      and e.created_at > now() - interval '30 minutes'
  ) then
    return;
  end if;

  insert into discover_events (event_type, itinerary_id, user_id, visitor_id, place_key, view)
  values (p_event_type, p_itinerary_id, v_user, case when v_user is null then p_visitor_id end, v_place, v_view);
end;
$$;

revoke all on function public.log_discover_event(text, uuid, uuid, text, text) from public;
grant execute on function public.log_discover_event(text, uuid, uuid, text, text) to anon, authenticated;

-- 3.
create or replace function public.discover_card_origins(p_ids uuid[])
returns table(id uuid, original_id uuid, original_slug text)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, o.id, o.slug
  from itineraries c
  join itineraries o on o.id = c.stolen_from_id
  where c.id = any (coalesce(p_ids, '{}'::uuid[]))
    and c.is_public and coalesce(c.show_on_discover, true) and not coalesce(c.hidden_from_discover, false)
    and o.is_public and coalesce(o.show_on_discover, true) and not coalesce(o.hidden_from_discover, false)
  limit 200;
$$;

revoke all on function public.discover_card_origins(uuid[]) from public;
grant execute on function public.discover_card_origins(uuid[]) to anon, authenticated;

-- 4.
create or replace function public.discover_place_report(p_from date, p_to date)
returns table(
  visitors_entering bigint,
  times_entered bigint,
  plans_viewed_inside bigint,
  plans_per_entry numeric,
  steals_inside bigint,
  steals_in_feed bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin(auth.uid()) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return query
  with e as (
    select * from discover_events
    where created_at >= p_from and created_at < p_to + 1
  )
  select
    count(distinct coalesce(e.user_id, e.visitor_id)) filter (where e.event_type = 'place_mode_entered'),
    count(*) filter (where e.event_type = 'place_mode_entered'),
    count(*) filter (where e.event_type = 'place_plan_viewed'),
    case when count(*) filter (where e.event_type = 'place_mode_entered') = 0 then null
         else round(count(*) filter (where e.event_type = 'place_plan_viewed')::numeric
                    / count(*) filter (where e.event_type = 'place_mode_entered'), 1) end,
    count(*) filter (where e.event_type = 'discover_steal' and e.place_key is not null),
    count(*) filter (where e.event_type = 'discover_steal' and e.place_key is null)
  from e;
end;
$$;

revoke all on function public.discover_place_report(date, date) from public;
grant execute on function public.discover_place_report(date, date) to authenticated;
