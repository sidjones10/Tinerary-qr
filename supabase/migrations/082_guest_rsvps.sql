-- Story 11: a friend with no account can respond to a shared trip link.
--
-- A guest is identified by a random token kept on their device plus the
-- first name they type. Nothing else is collected. Guests never read or
-- write the table directly: the functions below are the only way in, and
-- they only work for trips a logged-out visitor is allowed to see.

-- True when the caller may view this itinerary through its public link.
create or replace function public.itinerary_is_shareable(p_itinerary_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from itineraries i
    where i.id = p_itinerary_id
      and i.is_public = true
      and can_view_profile(auth.uid(), i.user_id)
  );
$$;

create table if not exists public.guest_rsvps (
  id uuid primary key default gen_random_uuid(),
  itinerary_id uuid not null references public.itineraries(id) on delete cascade,
  guest_token uuid not null,
  first_name text not null check (char_length(btrim(first_name)) between 1 and 40),
  response text not null check (response in ('going', 'maybe', 'no')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (itinerary_id, guest_token)
);

create index if not exists guest_rsvps_itinerary_idx on public.guest_rsvps (itinerary_id);

alter table public.guest_rsvps enable row level security;

-- The organiser reads the responses to their own trips. No one else reads
-- rows, and there are deliberately no insert/update/delete policies.
drop policy if exists "Organisers can view guest RSVPs" on public.guest_rsvps;
create policy "Organisers can view guest RSVPs" on public.guest_rsvps
  for select using (
    exists (
      select 1 from public.itineraries i
      where i.id = guest_rsvps.itinerary_id and i.user_id = auth.uid()
    )
  );

-- Create or change this device's response.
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
  v_name text := btrim(coalesce(p_first_name, ''));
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

-- Read back this device's own response (the token is the only key).
create or replace function public.guest_rsvp_get(p_itinerary_id uuid, p_guest_token uuid)
returns table (first_name text, response text)
language sql
stable
security definer
set search_path = public
as $$
  select g.first_name, g.response
  from guest_rsvps g
  where g.itinerary_id = p_itinerary_id and g.guest_token = p_guest_token;
$$;

-- Head counts for anyone who can see the trip. No names, no tokens.
create or replace function public.guest_rsvp_counts(p_itinerary_id uuid)
returns table (going integer, maybe integer, no integer)
language sql
stable
security definer
set search_path = public
as $$
  select
    count(*) filter (where g.response = 'going')::integer,
    count(*) filter (where g.response = 'maybe')::integer,
    count(*) filter (where g.response = 'no')::integer
  from guest_rsvps g
  where g.itinerary_id = p_itinerary_id
    and itinerary_is_shareable(p_itinerary_id);
$$;

revoke all on function public.guest_rsvp_respond(uuid, uuid, text, text) from public;
revoke all on function public.guest_rsvp_get(uuid, uuid) from public;
revoke all on function public.guest_rsvp_counts(uuid) from public;
revoke all on function public.itinerary_is_shareable(uuid) from public;
grant execute on function public.guest_rsvp_respond(uuid, uuid, text, text) to anon, authenticated;
grant execute on function public.guest_rsvp_get(uuid, uuid) to anon, authenticated;
grant execute on function public.guest_rsvp_counts(uuid) to anon, authenticated;
grant execute on function public.itinerary_is_shareable(uuid) to anon, authenticated;
