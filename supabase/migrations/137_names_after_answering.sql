-- ============================================================================
-- Story 69, again: first names only after you answer "i'm in" or "maybe".
-- ============================================================================
-- Runs after 132 (story 91). 132 made everyone who opened a plan's share link
-- "on the plan", and trip_whos_in() gave everyone on the plan the first names,
-- so a person holding only the link read the names before answering. Story 69
-- says counts only until they answer.
--
-- Who gets first names from trip_whos_in() now:
--   * the owner and co-hosts: always;
--   * someone on the plan (plan_role 'group') whose own answer is "i'm in"
--     or "maybe";
--   * everyone else who gets rows at all (holding the share link, invited
--     but not answered yet, answered "can't", waiting for the owner's ok):
--     the answers with empty names, which the page shows as counts, plus
--     their own name on their own answer.
--
-- Only this function changes. Who is "on the plan" for addresses, notes,
-- photos and the rest (plan_role) is as 132 left it. Nothing is deleted.
-- ============================================================================

create or replace function public.trip_whos_in(p_itinerary_id uuid, p_guest_token uuid default null, p_share_token text default null)
returns table(first_name text, response text, is_you boolean)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with trip as (
    select i.id, i.user_id, coalesce(i.show_on_discover, false) as listed,
           plan_role(i.id, p_guest_token, p_share_token) as role,
           trip_share_ok(i.id, p_share_token) as by_link
    from itineraries i
    where i.id = p_itinerary_id
  ),
  account_answers as (
    select v.invitee_id as user_id,
           case v.status when 'accepted' then 'going' when 'tentative' then 'maybe' else 'no' end as response,
           v.updated_at as answered_at,
           v.held
    from itinerary_invitations v
    join trip t on t.id = v.itinerary_id
    where v.status in ('accepted', 'tentative', 'declined')
      and v.invitee_id is not null
      and v.invitee_id <> t.user_id
      and v.removed_at is null
      and answer_counts(v.joined_via, t.listed)
    union all
    select a.user_id, 'going', a.joined_at, false
    from itinerary_attendees a
    join trip t on t.id = a.itinerary_id
    where a.user_id <> t.user_id
      and not t.listed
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
      aa.answered_at,
      aa.held
    from account_answers aa
    left join profiles p on p.id = aa.user_id
    union all
    select g.first_name, g.response, (p_guest_token is not null and g.guest_token = p_guest_token), g.created_at, g.held
    from guest_rsvps g
    join trip t on t.id = g.itinerary_id
    where answer_counts(g.joined_via, t.listed)
  )
  select case
           when t.role = 'owner' or e.is_you then e.first_name
           -- On the plan and answered "i'm in" or "maybe" (and not waiting for the owner's ok).
           when t.role = 'group' and exists (
             select 1 from everyone y where y.is_you and y.response in ('going', 'maybe') and not y.held
           ) then e.first_name
           else ''
         end,
         e.response, e.is_you
  from everyone e
  cross join trip t
  where t.role is not null
    and (t.role in ('owner', 'group') or t.by_link or exists (select 1 from everyone y where y.is_you))
    and (not e.held or t.role = 'owner' or e.is_you)
  order by e.answered_at nulls last;
$function$;

revoke all on function public.trip_whos_in(uuid, uuid, text) from public;
grant execute on function public.trip_whos_in(uuid, uuid, text) to anon, authenticated;
