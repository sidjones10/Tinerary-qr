-- ============================================================================
-- A trip's own visibility decides who can open it.
-- ============================================================================
-- The owner's profile privacy (public / followers / private) controls the
-- profile page and its list of trips. It no longer hides the trips themselves:
-- a trip that is "only people with the link" or "on discover" opens for
-- anyone, whatever its owner's profile says.
--
-- 1. Drops the restrictive policy from migration 046 that hid every trip of a
--    non-public profile from everyone but the owner (and followers).
-- 2. Adds trip_owner_card(): the owner's display name and photo for a trip the
--    caller may open, and nothing else from the profile row.
--
-- discover_cards() is changed separately, in migration 102.

-- 1. ------------------------------------------------------------------------
drop policy if exists "Itineraries respect profile privacy" on public.itineraries;

-- 2. ------------------------------------------------------------------------
create or replace function public.trip_owner_card(p_trip_id uuid)
returns table (name text, avatar_url text, profile_open boolean)
language sql
stable
security definer
set search_path to 'public'
as $$
  select
    coalesce(nullif(btrim(p.name), ''), nullif(btrim(p.username), '')),
    p.avatar_url,
    can_view_profile(auth.uid(), i.user_id)
  from itineraries i
  join profiles p on p.id = i.user_id
  where i.id = p_trip_id
    and (
      i.is_public = true
      or i.user_id = auth.uid()
      or is_itinerary_cohost(i.id, auth.uid())
      or is_itinerary_participant(i.id)
    );
$$;

comment on function public.trip_owner_card(uuid) is
  'Display name and photo of the owner of a trip the caller may open, plus whether their profile page may be opened. Never any other profile field.';

revoke all on function public.trip_owner_card(uuid) from public;
grant execute on function public.trip_owner_card(uuid) to anon, authenticated;
