-- Signed-in home: everything this person has coming up or behind them.
--
-- One row per trip or event that is theirs or that they were invited to,
-- with their own answer (null while an invitation is unanswered), who made
-- it, and the first names of the people who said they are in.
--
-- Only first names leave this function, and only for trips the caller owns
-- or holds an invitation or a place on. Nothing is written and no table
-- changes.

create or replace function public.home_plans()
returns table(
  id uuid,
  slug text,
  title text,
  kind text,
  start_date text,
  end_date text,
  date_tbd boolean,
  location text,
  share_precise_location boolean,
  is_public boolean,
  is_owner boolean,
  host_name text,
  stolen_from_name text,
  my_answer text,
  going_names text[],
  going_count integer,
  created_at timestamptz
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with mine as (
    select i.id, true as is_owner, null::text as my_answer, 0 as pick
    from itineraries i
    where i.user_id = auth.uid()
    union all
    select v.itinerary_id, false,
           case v.status when 'accepted' then 'going' when 'tentative' then 'maybe' when 'declined' then 'no' else null end,
           1
    from itinerary_invitations v
    join itineraries i on i.id = v.itinerary_id
    where v.invitee_id = auth.uid() and i.user_id <> auth.uid()
    union all
    select a.itinerary_id, false, 'going', 2
    from itinerary_attendees a
    join itineraries i on i.id = a.itinerary_id
    where a.user_id = auth.uid() and i.user_id <> auth.uid()
  ),
  picked as (
    select distinct on (m.id) m.id, m.is_owner, m.my_answer
    from mine m
    order by m.id, m.pick
  ),
  first_names as (
    select p.id as user_id,
           split_part(split_part(btrim(coalesce(nullif(btrim(p.name), ''), p.username, 'someone')), '@', 1), ' ', 1) as first_name
    from profiles p
  ),
  going as (
    -- The same people trip_whos_in() lists as "in", leaving the caller out:
    -- the page adds "you" itself so an answer shows the moment it is tapped.
    select v.itinerary_id, f.first_name, v.updated_at as answered_at
    from itinerary_invitations v
    join picked k on k.id = v.itinerary_id
    join itineraries i on i.id = v.itinerary_id
    left join first_names f on f.user_id = v.invitee_id
    where v.status = 'accepted'
      and v.invitee_id is not null
      and v.invitee_id <> i.user_id
      and v.invitee_id <> auth.uid()
    union all
    select a.itinerary_id, f.first_name, a.joined_at
    from itinerary_attendees a
    join picked k on k.id = a.itinerary_id
    join itineraries i on i.id = a.itinerary_id
    left join first_names f on f.user_id = a.user_id
    where a.user_id <> i.user_id
      and a.user_id <> auth.uid()
      and not exists (
        select 1 from itinerary_invitations v
        where v.itinerary_id = a.itinerary_id and v.invitee_id = a.user_id
      )
    union all
    select g.itinerary_id, g.first_name, g.created_at
    from guest_rsvps g
    join picked k on k.id = g.itinerary_id
    where g.response = 'going'
  ),
  going_by_trip as (
    select g.itinerary_id,
           count(*)::integer as going_count,
           (array_agg(coalesce(g.first_name, 'someone') order by g.answered_at nulls last))[1:3] as going_names
    from going g
    group by g.itinerary_id
  )
  select
    i.id,
    i.slug,
    i.title,
    i.kind,
    i.start_date::text,
    i.end_date::text,
    coalesce(i.date_tbd, false),
    i.location,
    coalesce(i.share_precise_location, true),
    coalesce(i.is_public, false),
    k.is_owner,
    host.first_name,
    case when k.is_owner then source_host.first_name else null end,
    k.my_answer,
    coalesce(gt.going_names, '{}'::text[]),
    coalesce(gt.going_count, 0),
    i.created_at
  from picked k
  join itineraries i on i.id = k.id
  left join first_names host on host.user_id = i.user_id
  left join itineraries source on source.id = i.stolen_from_id
  left join first_names source_host on source_host.user_id = source.user_id and source.user_id <> i.user_id
  left join going_by_trip gt on gt.itinerary_id = i.id
  where auth.uid() is not null;
$function$;

revoke all on function public.home_plans() from public;
revoke all on function public.home_plans() from anon;
grant execute on function public.home_plans() to authenticated;
