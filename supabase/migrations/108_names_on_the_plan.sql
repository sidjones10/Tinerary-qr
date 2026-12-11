-- Story 58: "only people on this plan see your name."
--
-- trip_whos_in() used to give every first name to anyone who could open the
-- link. Now a first name is only given to someone on the plan:
--
--   * the organiser (or a co-organiser),
--   * someone with an account who was invited or added to it,
--   * someone who has answered it, with an account or as a guest on this
--     device (their guest token has an answer on this trip).
--
-- Anyone else who opens the link still gets one row per answer, so the page
-- can say "3 in, 1 maybe", but first_name is empty in every row. A person's
-- own row always carries their own name.
--
-- The answer shape is unchanged. Nothing is written and no table changes.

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
  -- Is the person asking on this plan?
  viewer as (
    select (
      t.user_id = auth.uid()
      or exists (
        select 1 from itinerary_invitations v
        where v.itinerary_id = t.id and v.invitee_id = auth.uid()
      )
      or exists (
        select 1 from itinerary_attendees a
        where a.itinerary_id = t.id and a.user_id = auth.uid()
      )
      or (
        p_guest_token is not null and exists (
          select 1 from guest_rsvps g
          where g.itinerary_id = t.id and g.guest_token = p_guest_token
        )
      )
    ) as on_plan
    from trip t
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
      coalesce(aa.user_id = auth.uid(), false) as is_you,
      aa.answered_at
    from account_answers aa
    left join profiles p on p.id = aa.user_id
    union all
    select g.first_name, g.response, (p_guest_token is not null and g.guest_token = p_guest_token), g.created_at
    from guest_rsvps g
    join trip t on t.id = g.itinerary_id
  )
  select
    case when coalesce(v.on_plan, false) or e.is_you then e.first_name else '' end,
    e.response,
    e.is_you
  from everyone e
  cross join viewer v
  order by e.answered_at nulls last;
$function$;

revoke all on function public.trip_whos_in(uuid, uuid) from public;
grant execute on function public.trip_whos_in(uuid, uuid) to anon, authenticated;
