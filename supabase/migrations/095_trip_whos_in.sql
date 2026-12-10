-- Trip page: "who's in".
--
-- One list of first names and answers for a trip, whoever gave them: people
-- who answered through the link with just a first name (guest_rsvps) and
-- people with an account (itinerary_invitations, and attendees added before
-- invitations recorded an answer). The organiser is not counted unless they
-- answered like anyone else.
--
-- Only first names leave this function. It answers for a trip the caller may
-- already open: a shareable one, their own, or one they were invited to.
-- Nothing is written and no table changes.

create or replace function public.trip_whos_in(p_itinerary_id uuid, p_guest_token uuid default null)
returns table(first_name text, response text, is_you boolean)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with trip as (
    select i.id, i.user_id
    from itineraries i
    where i.id = p_itinerary_id
      and (
        itinerary_is_shareable(i.id)
        or i.user_id = auth.uid()
        or exists (
          select 1 from itinerary_invitations v
          where v.itinerary_id = i.id and v.invitee_id = auth.uid()
        )
        or exists (
          select 1 from itinerary_attendees a
          where a.itinerary_id = i.id and a.user_id = auth.uid()
        )
      )
  ),
  account_answers as (
    select v.invitee_id as user_id,
           case v.status when 'accepted' then 'going' when 'tentative' then 'maybe' else 'no' end as response,
           v.updated_at as answered_at
    from itinerary_invitations v
    join trip t on t.id = v.itinerary_id
    where v.status in ('accepted', 'tentative', 'declined')
      and v.invitee_id is not null
      and v.invitee_id <> t.user_id
    union all
    select a.user_id, 'going', a.joined_at
    from itinerary_attendees a
    join trip t on t.id = a.itinerary_id
    where a.user_id <> t.user_id
      and not exists (
        select 1 from itinerary_invitations v
        where v.itinerary_id = a.itinerary_id and v.invitee_id = a.user_id
      )
  ),
  everyone as (
    select
      -- First word of the display name; never an email address.
      split_part(split_part(btrim(coalesce(nullif(btrim(p.name), ''), p.username, 'someone')), '@', 1), ' ', 1) as first_name,
      aa.response,
      (aa.user_id = auth.uid()) as is_you,
      aa.answered_at
    from account_answers aa
    left join profiles p on p.id = aa.user_id
    union all
    select g.first_name, g.response, (p_guest_token is not null and g.guest_token = p_guest_token), g.created_at
    from guest_rsvps g
    join trip t on t.id = g.itinerary_id
  )
  select e.first_name, e.response, coalesce(e.is_you, false)
  from everyone e
  order by e.answered_at nulls last;
$function$;

revoke all on function public.trip_whos_in(uuid, uuid) from public;
grant execute on function public.trip_whos_in(uuid, uuid) to anon, authenticated;
