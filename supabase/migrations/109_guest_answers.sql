-- Story 56: guest answers can't be padded.
--
-- A guest's answer already belongs to a device: guest_rsvps holds one row per
-- (itinerary_id, guest_token), so answering again from the same device
-- changes that row. This migration adds the rest:
--
--   * first names are trimmed and runs of whitespace collapse to one space
--     before the 40 character limit is checked;
--   * answers are rate-limited per device and per IP address;
--   * the organiser gets a list of guest answers where two devices using the
--     same name are marked as possible duplicates (both are kept);
--   * the organiser can remove any guest answer. A removed answer is moved to
--     guest_rsvps_removed, not destroyed.
--
-- Nothing in guest_rsvps is changed or removed by running this.

create or replace function public.tidy_first_name(p_name text)
returns text
language sql
immutable
as $$
  select btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
$$;

-- How many answers a device or an address has sent in a window of time.
-- Addresses are stored hashed, and rows older than a day are cleared.
create table if not exists public.guest_rsvp_rate (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);
alter table public.guest_rsvp_rate enable row level security;
revoke all on public.guest_rsvp_rate from public, anon, authenticated;

-- Answers an organiser removed. Kept, so nothing a person typed is lost.
create table if not exists public.guest_rsvps_removed (
  id uuid primary key,
  itinerary_id uuid not null references public.itineraries(id) on delete cascade,
  guest_token uuid not null,
  first_name text not null,
  response text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  removed_at timestamptz not null default now(),
  removed_by uuid
);
alter table public.guest_rsvps_removed enable row level security;
revoke all on public.guest_rsvps_removed from public, anon, authenticated;

-- Counts one more against a key, unless that would pass the limit.
create or replace function public.guest_rsvp_rate_take(p_key text, p_window timestamptz, p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hits integer;
begin
  select hits into v_hits from guest_rsvp_rate where key = p_key and window_start = p_window;
  if coalesce(v_hits, 0) >= p_limit then
    return false;
  end if;
  insert into guest_rsvp_rate (key, window_start, hits) values (p_key, p_window, 1)
  on conflict (key, window_start) do update set hits = guest_rsvp_rate.hits + 1;
  return true;
end;
$$;
revoke all on function public.guest_rsvp_rate_take(text, timestamptz, integer) from public, anon, authenticated;

-- Create or change this device's answer.
--
-- Limits (SQLSTATE TR429 when one is passed; nothing is saved):
--   * 10 answers or changes from one device in 10 minutes;
--   * 60 answers or changes from one IP address in 10 minutes;
--   * 20 new answers to one trip from one IP address in an hour.
create or replace function public.guest_rsvp_respond(
  p_itinerary_id uuid,
  p_guest_token uuid,
  p_first_name text,
  p_response text
)
returns table (first_name text, response text)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_name text := tidy_first_name(p_first_name);
  v_ten timestamptz := date_trunc('hour', now()) + floor(extract(minute from now()) / 10) * interval '10 minutes';
  v_hour timestamptz := date_trunc('hour', now());
  v_headers json;
  v_ip text;
  v_is_new boolean;
  v_ok boolean := true;
begin
  if p_guest_token is null then
    raise exception 'A device token is required.' using errcode = '22023';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 40 then
    raise exception 'Enter a first name (up to 40 characters).' using errcode = '22023';
  end if;
  if p_response not in ('going', 'maybe', 'no') then
    raise exception 'Pick going, maybe or no.' using errcode = '22023';
  end if;
  if not itinerary_is_shareable(p_itinerary_id) then
    raise exception 'This trip is not open to responses.' using errcode = '42501';
  end if;

  -- The caller's address, as the API gateway reports it. Absent when the
  -- function is not called through the API; the device limit still applies.
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    v_headers := null;
  end;
  v_ip := coalesce(
    nullif(btrim(v_headers ->> 'cf-connecting-ip'), ''),
    nullif(btrim(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1)), '')
  );
  if v_ip is not null then
    v_ip := encode(sha256(convert_to(v_ip, 'UTF8')), 'hex');
  end if;

  select not exists (
    select 1 from guest_rsvps g where g.itinerary_id = p_itinerary_id and g.guest_token = p_guest_token
  ) into v_is_new;

  v_ok := guest_rsvp_rate_take('device:' || p_guest_token, v_ten, 10);
  if v_ok and v_ip is not null then
    v_ok := guest_rsvp_rate_take('ip:' || v_ip, v_ten, 60);
  end if;
  if v_ok and v_ip is not null and v_is_new then
    v_ok := guest_rsvp_rate_take('new:' || v_ip || ':' || p_itinerary_id, v_hour, 20);
  end if;
  if not v_ok then
    -- Raising undoes the counts taken above, so only answers that were
    -- saved count towards a limit.
    raise exception 'Too many answers from here. Wait a few minutes and try again.' using errcode = 'TR429';
  end if;

  if random() < 0.02 then
    delete from guest_rsvp_rate where window_start < now() - interval '1 day';
  end if;

  return query
  insert into guest_rsvps as g (itinerary_id, guest_token, first_name, response)
  values (p_itinerary_id, p_guest_token, v_name, p_response)
  on conflict (itinerary_id, guest_token)
  do update set first_name = excluded.first_name,
                response = excluded.response,
                updated_at = now()
  returning g.first_name, g.response;
end;
$$;

-- The organiser's list of guest answers. Two devices using the same name
-- (whatever the capitals or spacing) are both marked as possible duplicates.
create or replace function public.trip_guest_answers(p_itinerary_id uuid)
returns table (id uuid, first_name text, response text, answered_at timestamptz, possible_duplicate boolean)
language sql
stable
security definer
set search_path = public
as $$
  select g.id, g.first_name, g.response, g.updated_at,
         count(*) over (partition by lower(tidy_first_name(g.first_name))) > 1
  from guest_rsvps g
  join itineraries i on i.id = g.itinerary_id
  where g.itinerary_id = p_itinerary_id
    and auth.uid() is not null
    and i.user_id = auth.uid()
  order by g.created_at, g.id;
$$;

-- The organiser removes one guest answer. It is moved, not destroyed.
create or replace function public.guest_rsvp_remove(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_moved integer;
begin
  if auth.uid() is null then
    return false;
  end if;
  with gone as (
    delete from guest_rsvps g
    using itineraries i
    where g.id = p_id and i.id = g.itinerary_id and i.user_id = auth.uid()
    returning g.id, g.itinerary_id, g.guest_token, g.first_name, g.response, g.created_at, g.updated_at
  )
  insert into guest_rsvps_removed (id, itinerary_id, guest_token, first_name, response, created_at, updated_at, removed_by)
  select gone.id, gone.itinerary_id, gone.guest_token, gone.first_name, gone.response, gone.created_at, gone.updated_at, auth.uid()
  from gone
  on conflict (id) do nothing;
  get diagnostics v_moved = row_count;
  return v_moved > 0;
end;
$$;

revoke all on function public.guest_rsvp_respond(uuid, uuid, text, text) from public;
revoke all on function public.trip_guest_answers(uuid) from public;
revoke all on function public.guest_rsvp_remove(uuid) from public;
grant execute on function public.guest_rsvp_respond(uuid, uuid, text, text) to anon, authenticated;
grant execute on function public.trip_guest_answers(uuid) to authenticated;
grant execute on function public.guest_rsvp_remove(uuid) to authenticated;
