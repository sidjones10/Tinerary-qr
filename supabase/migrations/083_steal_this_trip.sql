-- Story 12: every shared trip can be stolen.
--
-- A copy remembers the trip it came from (stolen_from_id), and an account
-- that was created in order to steal remembers which trip brought it in
-- (profiles.referred_by_event). If the original is later removed the copy
-- stays; the link back is simply cleared.

alter table public.itineraries
  add column if not exists stolen_from_id uuid references public.itineraries(id) on delete set null;

create index if not exists itineraries_stolen_from_idx
  on public.itineraries (stolen_from_id) where stolen_from_id is not null;

alter table public.profiles
  add column if not exists referred_by_event uuid references public.itineraries(id) on delete set null;

-- Copy a shareable trip into the caller's account as a private, editable
-- itinerary. Calling it twice for the same trip returns the first copy.
create or replace function public.steal_itinerary(p_source_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_src itineraries%rowtype;
  v_new uuid;
begin
  if v_user is null then
    raise exception 'Sign in to steal a trip.' using errcode = '42501';
  end if;
  if not itinerary_is_shareable(p_source_id) then
    raise exception 'This trip cannot be copied.' using errcode = '42501';
  end if;

  select * into v_src from itineraries where id = p_source_id;

  if v_src.user_id = v_user then
    return v_src.id; -- it is already theirs
  end if;

  select id into v_new
  from itineraries
  where user_id = v_user and stolen_from_id = p_source_id
  order by created_at
  limit 1;

  if v_new is null then
    insert into itineraries (
      user_id, title, description, start_date, end_date, location,
      cover_image_url, image_url, currency, theme, font, time, timezone,
      is_public, stolen_from_id
    )
    values (
      v_user, v_src.title, v_src.description,
      least(v_src.start_date, v_src.end_date), greatest(v_src.start_date, v_src.end_date),
      v_src.location, v_src.cover_image_url, v_src.image_url, v_src.currency,
      v_src.theme, v_src.font, v_src.time, v_src.timezone,
      false, p_source_id
    )
    returning id into v_new;

    -- The plan itself. Booking references and links stay with the original.
    insert into activities (
      itinerary_id, user_id, title, description, location, start_time, end_time,
      type, cost, currency, order_index, day, image_url
    )
    select v_new, v_user, a.title, a.description, a.location, a.start_time, a.end_time,
           a.type, a.cost, a.currency, a.order_index, a.day, a.image_url
    from activities a
    where a.itinerary_id = p_source_id;
  end if;

  -- An account made in the last week with no recorded source came for this trip.
  update profiles
  set referred_by_event = p_source_id
  where id = v_user
    and referred_by_event is null
    and created_at > now() - interval '7 days';

  return v_new;
end;
$$;

-- Who a trip was stolen from, for the credit line. Only answers when the
-- caller can see the copy, and only names an original that is still public.
create or replace function public.itinerary_stolen_from(p_itinerary_id uuid)
returns table (source_id uuid, source_title text, author_id uuid, author_name text, author_username text)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.title, p.id, coalesce(nullif(p.name, ''), p.username), p.username
  from itineraries c
  join itineraries s on s.id = c.stolen_from_id
  left join profiles p on p.id = s.user_id
  where c.id = p_itinerary_id
    and (c.user_id = auth.uid() or itinerary_is_shareable(c.id))
    and itinerary_is_shareable(s.id);
$$;

revoke all on function public.steal_itinerary(uuid) from public;
revoke all on function public.itinerary_stolen_from(uuid) from public;
grant execute on function public.steal_itinerary(uuid) to authenticated;
grant execute on function public.itinerary_stolen_from(uuid) to anon, authenticated;
