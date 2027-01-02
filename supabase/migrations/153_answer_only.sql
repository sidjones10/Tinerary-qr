-- Story 120, fix: "remove" on an answer removes the answer only.
--
-- A co-host whose answer is removed stays a co-host, with no answer. They may
-- answer again. For anyone else, removing the answer takes them off the plan,
-- as before. The answer itself is kept, marked removed_at.
--
-- Also: home no longer counts a removed answer as going, and a plan someone
-- was taken off leaves their home.
--
-- Safe before or after the site change in the same pull request.

create or replace function public.trip_answer_remove(p_kind text, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trip uuid;
  v_user uuid;
  v_moved integer := 0;
begin
  if p_kind = 'guest' then
    select itinerary_id into v_trip from guest_rsvps where id = p_id;
    if v_trip is null or plan_role(v_trip, null, null) is distinct from 'owner' then
      return false;
    end if;
    with gone as (
      delete from guest_rsvps g where g.id = p_id
      returning g.id, g.itinerary_id, g.guest_token, g.first_name, g.response, g.created_at, g.updated_at
    )
    insert into guest_rsvps_removed (id, itinerary_id, guest_token, first_name, response, created_at, updated_at, removed_by)
    select gone.id, gone.itinerary_id, gone.guest_token, gone.first_name, gone.response, gone.created_at, gone.updated_at, auth.uid()
    from gone
    on conflict (id) do nothing;
    get diagnostics v_moved = row_count;
    return v_moved > 0;
  elsif p_kind = 'account' then
    select itinerary_id, invitee_id into v_trip, v_user from itinerary_invitations where id = p_id;
    if v_trip is null or plan_role(v_trip, null, null) is distinct from 'owner' then
      return false;
    end if;
    update itinerary_invitations set removed_at = now() where id = p_id and removed_at is null;
    get diagnostics v_moved = row_count;
    delete from itinerary_attendees
     where itinerary_id = v_trip and user_id = v_user and role = 'member';
    -- A co-host stays, and is no longer counted as in.
    update itinerary_attendees set only_cohost = true
     where itinerary_id = v_trip and user_id = v_user and role = 'admin';
    return v_moved > 0;
  end if;
  return false;
end;
$$;

-- As in 132, except that a co-host is never "removed": only their answer was.
create or replace function public.plan_removed(p_itinerary_id uuid, p_guest_token uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not (auth.uid() is not null and is_itinerary_cohost(p_itinerary_id, auth.uid()))
     and ((auth.uid() is not null and exists (
           select 1 from itinerary_invitations v
           where v.itinerary_id = p_itinerary_id and v.invitee_id = auth.uid() and v.removed_at is not null
         ))
      or (p_guest_token is not null and exists (
           select 1 from guest_rsvps_removed r
           where r.itinerary_id = p_itinerary_id and r.guest_token = p_guest_token
         ) and not exists (
           select 1 from guest_rsvps g
           where g.itinerary_id = p_itinerary_id and g.guest_token = p_guest_token
         )));
$$;

-- As in 145, plus no_answer, and the name the answers list uses. Someone on
-- the list from before invitations existed is in, so has an answer.
create or replace function public.plan_cohosts(p_itinerary_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'cohosts', coalesce((
      select jsonb_agg(jsonb_build_object(
          'user_id', a.user_id, 'first_name', plan_person_name(a.itinerary_id, a.user_id), 'username', p.username,
          'no_answer', not exists (
              select 1 from itinerary_invitations v
              where v.itinerary_id = a.itinerary_id and v.invitee_id = a.user_id and v.removed_at is null
                and v.status in ('accepted', 'tentative', 'declined') and answer_counts(v.joined_via, i.show_on_discover)
            ) and (a.only_cohost or coalesce(i.show_on_discover, false) or exists (
              select 1 from itinerary_invitations v where v.itinerary_id = a.itinerary_id and v.invitee_id = a.user_id
            ))
        ) order by a.joined_at, a.user_id)
      from itinerary_attendees a join itineraries i on i.id = a.itinerary_id left join profiles p on p.id = a.user_id
      where a.itinerary_id = p_itinerary_id and a.role = 'admin'), '[]'::jsonb),
    'waiting', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'email', c.email) order by c.created_at, c.id)
      from cohost_invites c
      where c.itinerary_id = p_itinerary_id and c.claimed_at is null and c.cancelled_at is null), '[]'::jsonb),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', c.user_id, 'first_name', plan_person_name(p_itinerary_id, c.user_id), 'username', p.username) order by plan_person_name(p_itinerary_id, c.user_id), c.user_id)
      from cohost_people(p_itinerary_id) c left join profiles p on p.id = c.user_id), '[]'::jsonb)
  )
  where plan_owner_is_me(p_itinerary_id);
$$;

-- Small changes to three functions, made to the live text so nothing else in
-- them moves. Each stops the migration if the text isn't what it expects.
do $$
declare
  def text;
  was text;
  fix record;
begin
  for fix in
    select * from (values
      -- A co-host whose answer was removed may answer again.
      ('rsvp_to_event', 'if v_inv.removed_at is not null then',
        'if v_inv.removed_at is not null and not is_itinerary_cohost(p_itinerary_id, v_user_id) then'),
      ('rsvp_to_event', 'guest_count = v_guest_count,', 'guest_count = v_guest_count, removed_at = null,'),
      -- Or as a guest on their own phone, if that was after the removal.
      ('adopt_guest_answers', 'if (v_has and v.removed_at is not null) or',
        'if (v_has and v.removed_at is not null and (v.removed_at >= g.updated_at or not is_itinerary_cohost(g.itinerary_id, p_user_id))) or'),
      ('adopt_guest_answers', 'if v_counts and v.status in (', 'if v_counts and v.removed_at is null and v.status in ('),
      ('adopt_guest_answers', 'set status = v_status,', 'set status = v_status, removed_at = null,'),
      -- Home: a removed answer is no answer.
      ('home_plans', 'where v.invitee_id = auth.uid() and i.user_id <> auth.uid()',
        'where v.invitee_id = auth.uid() and i.user_id <> auth.uid() and v.removed_at is null'),
      ('home_plans', 'where v.status = ''accepted''', 'where v.status = ''accepted'' and v.removed_at is null')
    ) as f(fn, old, new)
  loop
    select pg_get_functiondef(p.oid) into strict def from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = fix.fn;
    if position(fix.new in def) > 0 then
      continue;
    end if;
    was := def;
    def := replace(def, fix.old, fix.new);
    if def = was then
      raise exception '%() is not as expected: %', fix.fn, fix.old;
    end if;
    execute def;
  end loop;
end $$;
