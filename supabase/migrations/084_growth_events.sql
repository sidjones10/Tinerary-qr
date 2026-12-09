-- Story 13: measure shares, opens, guest RSVPs, saves, steals and joins.
-- First-party only: one table in this database, no third-party trackers.

create table if not exists public.growth_events (
  id bigint generated always as identity primary key,
  event_type text not null check (event_type in (
    'share_tapped', 'link_opened_logged_out', 'guest_rsvp',
    'trip_saved', 'trip_stolen', 'signup_referred'
  )),
  itinerary_id uuid references public.itineraries(id) on delete set null,
  user_id uuid,
  -- Random per-device id for logged-out visitors (the guest token). Not a
  -- person: no name, email or IP is stored here.
  visitor_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists growth_events_created_idx on public.growth_events (created_at);
create index if not exists growth_events_trip_idx on public.growth_events (itinerary_id, event_type);

alter table public.growth_events enable row level security;

drop policy if exists "Admins can read growth events" on public.growth_events;
create policy "Admins can read growth events" on public.growth_events
  for select using (public.is_admin(auth.uid()));

-- The two events only the browser knows about. Everything else is recorded
-- by the triggers below, so it cannot be faked or forgotten by the client.
create or replace function public.log_growth_event(
  p_event_type text,
  p_itinerary_id uuid,
  p_visitor_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_event_type not in ('share_tapped', 'link_opened_logged_out') then
    return;
  end if;
  if p_event_type = 'link_opened_logged_out' and auth.uid() is not null then
    return;
  end if;
  if not itinerary_is_shareable(p_itinerary_id) then
    return;
  end if;
  -- One open per device per trip per half hour, so a refresh is not a new open.
  if p_event_type = 'link_opened_logged_out' and p_visitor_id is not null and exists (
    select 1 from growth_events e
    where e.event_type = p_event_type
      and e.itinerary_id = p_itinerary_id
      and e.visitor_id = p_visitor_id
      and e.created_at > now() - interval '30 minutes'
  ) then
    return;
  end if;

  insert into growth_events (event_type, itinerary_id, user_id, visitor_id)
  values (p_event_type, p_itinerary_id, auth.uid(), p_visitor_id);
end;
$$;

create or replace function public.growth_on_guest_rsvp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into growth_events (event_type, itinerary_id, visitor_id)
  values ('guest_rsvp', new.itinerary_id, new.guest_token);
  return new;
end;
$$;

create or replace function public.growth_on_save() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.type, 'save') = 'save' then
    insert into growth_events (event_type, itinerary_id, user_id)
    values ('trip_saved', new.itinerary_id, new.user_id);
  end if;
  return new;
end;
$$;

create or replace function public.growth_on_steal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.stolen_from_id is not null then
    insert into growth_events (event_type, itinerary_id, user_id)
    values ('trip_stolen', new.stolen_from_id, new.user_id);
  end if;
  return new;
end;
$$;

create or replace function public.growth_on_referred_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.referred_by_event is not null and old.referred_by_event is null then
    insert into growth_events (event_type, itinerary_id, user_id)
    values ('signup_referred', new.referred_by_event, new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_growth_guest_rsvp on public.guest_rsvps;
create trigger trg_growth_guest_rsvp after insert on public.guest_rsvps
  for each row execute function public.growth_on_guest_rsvp();

drop trigger if exists trg_growth_save on public.saved_itineraries;
create trigger trg_growth_save after insert on public.saved_itineraries
  for each row execute function public.growth_on_save();

drop trigger if exists trg_growth_steal on public.itineraries;
create trigger trg_growth_steal after insert on public.itineraries
  for each row execute function public.growth_on_steal();

drop trigger if exists trg_growth_referred_signup on public.profiles;
create trigger trg_growth_referred_signup after update of referred_by_event on public.profiles
  for each row execute function public.growth_on_referred_signup();

-- Weekly totals per event type (weeks start Monday, UTC). Admins only.
create or replace function public.growth_weekly_counts(p_weeks integer default 8)
returns table (week_start date, event_type text, total bigint)
language sql
stable
security definer
set search_path = public
as $$
  select date_trunc('week', e.created_at)::date, e.event_type, count(*)
  from growth_events e
  where is_admin(auth.uid())
    and e.created_at >= date_trunc('week', now()) - make_interval(weeks => greatest(least(p_weeks, 52), 1) - 1)
  group by 1, 2
  order by 1 desc, 2;
$$;

-- Per trip: is the link spreading? Admins only.
create or replace function public.growth_by_trip()
returns table (
  itinerary_id uuid, title text, shares bigint, opens bigint,
  opens_per_share numeric, guest_rsvps bigint, saves bigint, steals bigint, referred_signups bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    e.itinerary_id,
    i.title,
    count(*) filter (where e.event_type = 'share_tapped'),
    count(*) filter (where e.event_type = 'link_opened_logged_out'),
    case when count(*) filter (where e.event_type = 'share_tapped') = 0 then null
         else round(count(*) filter (where e.event_type = 'link_opened_logged_out')::numeric
                    / count(*) filter (where e.event_type = 'share_tapped'), 2) end,
    count(*) filter (where e.event_type = 'guest_rsvp'),
    count(*) filter (where e.event_type = 'trip_saved'),
    count(*) filter (where e.event_type = 'trip_stolen'),
    count(*) filter (where e.event_type = 'signup_referred')
  from growth_events e
  left join itineraries i on i.id = e.itinerary_id
  where is_admin(auth.uid()) and e.itinerary_id is not null
  group by e.itinerary_id, i.title
  order by 4 desc, 3 desc;
$$;

revoke all on function public.log_growth_event(text, uuid, uuid) from public;
revoke all on function public.growth_weekly_counts(integer) from public;
revoke all on function public.growth_by_trip() from public;
grant execute on function public.log_growth_event(text, uuid, uuid) to anon, authenticated;
grant execute on function public.growth_weekly_counts(integer) to authenticated;
grant execute on function public.growth_by_trip() to authenticated;
