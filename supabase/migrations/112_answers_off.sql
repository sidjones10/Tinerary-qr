-- Story 83: the owner can turn answers off for a plan entirely.
--
-- The switch is the existing itineraries.invitations_enabled column (067),
-- which rsvp_to_event already respects for people without an invitation.
-- Guest answers (no account) never checked it. This trigger makes the
-- database refuse a new or changed guest answer while answers are off,
-- whichever function writes it. Answers already given are kept; nothing is
-- deleted, and the owner can still remove one (guest_rsvp_remove).

create or replace function public.guest_rsvps_answers_open()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from itineraries i
    where i.id = new.itinerary_id and i.invitations_enabled = false
  ) then
    raise exception 'This plan is not taking answers.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.guest_rsvps_answers_open() from public, anon, authenticated;

drop trigger if exists guest_rsvps_answers_open on public.guest_rsvps;
create trigger guest_rsvps_answers_open
  before insert or update of response, first_name on public.guest_rsvps
  for each row execute function public.guest_rsvps_answers_open();
