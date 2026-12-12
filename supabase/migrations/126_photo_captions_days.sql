-- Story 64: photos you can scroll, caption and file by day.
--
-- * event_photos.day: the trip day a photo is filed under (1 = the first day),
--   or null for "no day". Events have no days, so it is always null there.
-- * event_photos.taken_at: when the photo was taken, read from the picture on
--   the uploader's device, used only to order photos within a day.
-- * trip_photo_add takes the caption, day, size and taken-at time.
-- * trip_photo_edit lets whoever added a photo, or the owner, change its
--   caption and day. Nobody else can.
-- * trip_extras sends day, size and can_edit with each photo. Who sees photos
--   is unchanged: the group, or anyone when the trip is public.
-- Existing photos keep everything they have; they start with no day.

alter table event_photos add column if not exists day integer;
alter table event_photos add column if not exists taken_at timestamptz;

-- How many days a photo can be filed under: 0 for an event, the dated
-- length for a trip, and up to 30 for a trip with no dates yet.
create or replace function trip_photo_day_count(p_itinerary_id uuid)
returns integer
language sql stable security definer set search_path = public
as $$
  select case
    when i.kind = 'event' then 0
    when i.start_date is null then case when i.kind = 'trip' then 30 else 0 end
    when i.end_date is null or i.end_date <= i.start_date then case when i.kind = 'trip' then 1 else 0 end
    else (i.end_date - i.start_date) + 1
  end
  from itineraries i where i.id = p_itinerary_id;
$$;

create or replace function trip_photo_clean_day(p_itinerary_id uuid, p_day integer)
returns integer
language plpgsql stable security definer set search_path = public
as $$
begin
  if p_day is null or coalesce(trip_photo_day_count(p_itinerary_id), 0) = 0 then
    return null;
  end if;
  if p_day < 1 or p_day > trip_photo_day_count(p_itinerary_id) then
    raise exception 'that day is not in this trip';
  end if;
  return p_day;
end;
$$;

create or replace function trip_photo_clean_caption(p_caption text)
returns text
language sql immutable
as $$
  select nullif(left(btrim(regexp_replace(coalesce(p_caption, ''), '\s+', ' ', 'g')), 300), '');
$$;

drop function if exists trip_photo_add(uuid, text, text, text, integer);
create or replace function trip_photo_add(
  p_itinerary_id uuid,
  p_storage_path text,
  p_url text,
  p_mime_type text default null,
  p_file_size integer default null,
  p_caption text default null,
  p_day integer default null,
  p_width integer default null,
  p_height integer default null,
  p_taken_at timestamptz default null
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid;
begin
  if coalesce(trip_extras_role(p_itinerary_id), '') not in ('owner', 'group') or auth.uid() is null then
    raise exception 'only the group can add photos';
  end if;
  if not (select extras_photos from itineraries where id = p_itinerary_id) then
    raise exception 'photos are off';
  end if;
  if p_storage_path not like p_itinerary_id::text || '/' || auth.uid()::text || '-%'
     or position('/event-photos/' || p_storage_path in p_url) = 0 then
    raise exception 'that photo is not in this trip';
  end if;
  insert into event_photos (itinerary_id, user_id, storage_path, url, mime_type, file_size, caption, day, width, height, taken_at)
  values (
    p_itinerary_id, auth.uid(), p_storage_path, p_url, p_mime_type, p_file_size,
    trip_photo_clean_caption(p_caption), trip_photo_clean_day(p_itinerary_id, p_day),
    nullif(p_width, 0), nullif(p_height, 0), p_taken_at
  )
  returning id into v_id;
  return v_id;
end;
$$;

-- Changes a photo's caption and day. Whoever added it, or the owner.
create or replace function trip_photo_edit(p_photo_id uuid, p_caption text, p_day integer)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_trip uuid;
  v_author uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in to change this';
  end if;
  select itinerary_id, user_id into v_trip, v_author from event_photos where id = p_photo_id and hidden_at is null;
  if v_trip is null then
    raise exception 'that photo is gone';
  end if;
  if v_author <> auth.uid() and coalesce(trip_extras_role(v_trip), '') <> 'owner' then
    raise exception 'only the person who added it or the owner can change this';
  end if;
  update event_photos
     set caption = trip_photo_clean_caption(p_caption),
         day = trip_photo_clean_day(v_trip, p_day),
         updated_at = now()
   where id = p_photo_id;
  return true;
end;
$$;

-- Everything the page needs, already cut down to what this person may see.
-- As in 100, with day, size and can_edit on each photo.
create or replace function trip_extras(p_itinerary_id uuid, p_guest_token uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_role text := trip_extras_role(p_itinerary_id, p_guest_token);
  v_trip itineraries%rowtype;
  v_inside boolean;
  v_public boolean;
  v_owner boolean;
  v_me uuid := auth.uid();
  v_out jsonb;
begin
  if v_role is null then
    return null;
  end if;
  select * into v_trip from itineraries where id = p_itinerary_id;
  v_inside := v_role in ('owner', 'group');
  v_owner := v_role = 'owner';
  v_public := v_trip.is_public and v_trip.show_on_discover;

  v_out := jsonb_build_object(
    'role', v_role,
    'you', v_me,
    'on_discover', v_public,
    'currency', coalesce(v_trip.currency, 'USD'),
    'on', jsonb_build_object(
      'photos', v_trip.extras_photos,
      'packing', v_trip.extras_packing,
      'expenses', v_trip.extras_expenses,
      'comments', v_trip.extras_comments
    )
  );

  if v_trip.extras_photos and (v_inside or v_public) then
    v_out := v_out || jsonb_build_object('photos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'url', x.url, 'caption', x.caption, 'by', trip_first_name(x.user_id),
        'day', x.day, 'width', x.width, 'height', x.height,
        'can_remove', v_owner or x.user_id = v_me,
        'can_edit', v_me is not null and (v_owner or x.user_id = v_me)
      ) order by x.day nulls last, x.taken_at nulls last, x.created_at)
      from event_photos x where x.itinerary_id = p_itinerary_id and x.hidden_at is null
    ), '[]'::jsonb));
  end if;

  if v_trip.extras_packing and (v_inside or v_public) then
    v_out := v_out || jsonb_build_object('packing', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'name', x.name, 'quantity', coalesce(x.quantity, 1),
        'ticked', exists (select 1 from packing_ticks t where t.item_id = x.id and t.user_id = v_me),
        'can_remove', v_owner or x.user_id = v_me
      ) order by x.created_at)
      from packing_items x where x.itinerary_id = p_itinerary_id and x.hidden_at is null
    ), '[]'::jsonb));
  end if;

  if v_trip.extras_comments and v_inside then
    v_out := v_out || jsonb_build_object('comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'name', trip_first_name(x.user_id), 'text', x.content, 'at', x.created_at,
        'can_remove', v_owner or x.user_id = v_me
      ) order by x.created_at)
      from comments x where x.itinerary_id = p_itinerary_id and x.hidden_at is null
    ), '[]'::jsonb));
  end if;

  if v_trip.extras_expenses and v_inside then
    v_out := v_out || jsonb_build_object(
      'can_add_expense', v_owner or trip_is_going(p_itinerary_id, v_me),
      'expenses', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', e.id,
          'title', coalesce(nullif(btrim(e.description), ''), e.title),
          'amount', e.amount,
          'currency', coalesce(e.currency, 'USD'),
          'date', e.date,
          'category', e.category,
          'paid_by', e.paid_by_user_id,
          'can_edit', v_owner or e.user_id = v_me,
          'splits', coalesce((
            select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'amount', s.amount, 'paid', coalesce(s.is_paid, false)))
            from expense_splits s where s.expense_id = e.id
          ), '[]'::jsonb)
        ) order by e.date desc, e.created_at desc)
        from expenses e where e.itinerary_id = p_itinerary_id and e.hidden_at is null
      ), '[]'::jsonb),
      'payments', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id, 'from', p.from_user, 'to', p.to_user, 'amount', p.amount, 'at', p.created_at,
          'can_undo', v_owner or v_me in (p.from_user, p.to_user)
        ) order by p.created_at desc)
        from expense_payments p where p.itinerary_id = p_itinerary_id and p.hidden_at is null
      ), '[]'::jsonb),
      'people', coalesce((
        select jsonb_agg(jsonb_build_object('id', u.id, 'name', trip_first_name(u.id), 'going', trip_is_going(p_itinerary_id, u.id)) order by u.id)
        from (
          select v_trip.user_id as id
          union
          select a.user_id from itinerary_attendees a where a.itinerary_id = p_itinerary_id
          union
          select v.invitee_id from itinerary_invitations v
           where v.itinerary_id = p_itinerary_id and v.status = 'accepted' and v.invitee_id is not null
          union
          select e.paid_by_user_id from expenses e
           where e.itinerary_id = p_itinerary_id and e.hidden_at is null and e.paid_by_user_id is not null
          union
          select s.user_id from expense_splits s join expenses e on e.id = s.expense_id
           where e.itinerary_id = p_itinerary_id and e.hidden_at is null
          union
          select x.id from expense_payments p cross join lateral (values (p.from_user), (p.to_user)) x(id)
           where p.itinerary_id = p_itinerary_id and p.hidden_at is null
        ) u
        where trip_is_going(p_itinerary_id, u.id)
           or u.id in (select e.paid_by_user_id from expenses e where e.itinerary_id = p_itinerary_id and e.hidden_at is null)
           or u.id in (select s.user_id from expense_splits s join expenses e on e.id = s.expense_id
                        where e.itinerary_id = p_itinerary_id and e.hidden_at is null)
           or u.id in (select x.id from expense_payments p cross join lateral (values (p.from_user), (p.to_user)) x(id)
                        where p.itinerary_id = p_itinerary_id and p.hidden_at is null)
      ), '[]'::jsonb)
    );
  end if;

  return v_out;
end;
$$;

revoke all on function trip_photo_day_count(uuid) from public;
revoke all on function trip_photo_clean_day(uuid, integer) from public;
revoke all on function trip_photo_add(uuid, text, text, text, integer, text, integer, integer, integer, timestamptz) from public;
revoke all on function trip_photo_edit(uuid, text, integer) from public;
grant execute on function trip_photo_add(uuid, text, text, text, integer, text, integer, integer, integer, timestamptz) to authenticated;
grant execute on function trip_photo_edit(uuid, text, integer) to authenticated;
