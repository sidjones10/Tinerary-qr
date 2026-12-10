-- Trip extras: photos, a packing list, expenses and comments, each switched
-- on by the owner and shown below the plan.
--
-- Who sees what:
--   owner / co-host  everything
--   group            (in or a maybe) every switched-on section
--   visitor          photos and the packing list, read-only, and only when the
--                    trip is public and set to show on discover
-- Expenses and comments are never shown outside the group.

alter table itineraries
  add column if not exists extras_photos boolean not null default false,
  add column if not exists extras_packing boolean not null default false,
  add column if not exists extras_expenses boolean not null default false,
  add column if not exists extras_comments boolean not null default false;

-- Existing data stays and shows: a trip that already has rows starts with
-- that section switched on.
update itineraries i set extras_photos = true
 where not extras_photos and exists (select 1 from event_photos x where x.itinerary_id = i.id);
update itineraries i set extras_packing = true
 where not extras_packing and exists (select 1 from packing_items x where x.itinerary_id = i.id);
update itineraries i set extras_expenses = true
 where not extras_expenses and exists (select 1 from expenses x where x.itinerary_id = i.id);
update itineraries i set extras_comments = true
 where not extras_comments and exists (select 1 from comments x where x.itinerary_id = i.id);

-- Removing an expense hides it; the row stays.
alter table expenses add column if not exists hidden_at timestamptz;

-- Each person's ticks are their own. The old shared is_packed column is kept
-- and copied across as the tick of whoever added the item.
create table if not exists packing_ticks (
  item_id uuid not null references packing_items(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (item_id, user_id)
);
alter table packing_ticks enable row level security;
drop policy if exists "People see their own ticks" on packing_ticks;
create policy "People see their own ticks" on packing_ticks for select using (user_id = auth.uid());

insert into packing_ticks (item_id, user_id)
select p.id, p.user_id from packing_items p where p.is_packed
on conflict do nothing;

-- owner | group | visitor | null (cannot see the trip at all)
create or replace function trip_extras_role(p_itinerary_id uuid, p_guest_token uuid default null)
returns text
language sql stable security definer set search_path = public
as $$
  select case
    when i.user_id = auth.uid() then 'owner'
    when exists (
      select 1 from itinerary_attendees a
      where a.itinerary_id = i.id and a.user_id = auth.uid() and a.role in ('owner', 'admin')
    ) then 'owner'
    when exists (
      select 1 from itinerary_invitations v
      where v.itinerary_id = i.id and v.invitee_id = auth.uid() and v.status in ('accepted', 'tentative')
    ) or exists (
      select 1 from itinerary_attendees a
      where a.itinerary_id = i.id and a.user_id = auth.uid()
        and not exists (
          select 1 from itinerary_invitations v
          where v.itinerary_id = i.id and v.invitee_id = auth.uid() and v.status = 'declined'
        )
    ) or (
      p_guest_token is not null and exists (
        select 1 from guest_rsvps g
        where g.itinerary_id = i.id and g.guest_token = p_guest_token and g.response in ('going', 'maybe')
      )
    ) then 'group'
    when itinerary_is_shareable(i.id) then 'visitor'
    else null
  end
  from itineraries i
  where i.id = p_itinerary_id;
$$;

create or replace function trip_extra_visible(p_itinerary_id uuid, p_section text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce((
    select case trip_extras_role(i.id)
      when 'owner' then true
      when 'group' then true
      when 'visitor' then p_section in ('photos', 'packing') and i.show_on_discover
      else false
    end
    from itineraries i where i.id = p_itinerary_id
  ), false)
  or exists (
    select 1 from profiles p
    where p.id = auth.uid() and (p.is_admin = true or p.role = 'admin')
  );
$$;

-- Reading the tables directly follows the same rule as the page.
drop policy if exists "Comments are viewable by everyone" on comments;
drop policy if exists "Comments follow the trip's group" on comments;
create policy "Comments follow the trip's group" on comments for select
  using (user_id = auth.uid() or trip_extra_visible(itinerary_id, 'comments'));

drop policy if exists "Anyone can view photos for public itineraries" on event_photos;
drop policy if exists "Users can view photos for their own itineraries" on event_photos;
drop policy if exists "Photos follow the trip's group" on event_photos;
create policy "Photos follow the trip's group" on event_photos for select
  using (user_id = auth.uid() or trip_extra_visible(itinerary_id, 'photos'));

drop policy if exists "Packing items follow the trip sharing setting" on packing_items;
drop policy if exists "Packing items follow the trip's group" on packing_items;
create policy "Packing items follow the trip's group" on packing_items for select
  using (user_id = auth.uid() or trip_extra_visible(itinerary_id, 'packing'));

drop policy if exists "Expenses are viewable by itinerary viewers" on expenses;
drop policy if exists "Expenses follow the trip sharing setting" on expenses;
drop policy if exists "Users can view expenses for own itineraries" on expenses;
drop policy if exists "Expenses follow the trip's group" on expenses;
create policy "Expenses follow the trip's group" on expenses for select
  using (trip_extra_visible(itinerary_id, 'expenses'));

drop policy if exists "Splits are viewable with their expense" on expense_splits;
drop policy if exists "Users can view splits for own itineraries" on expense_splits;
drop policy if exists "Splits follow the trip's group" on expense_splits;
create policy "Splits follow the trip's group" on expense_splits for select
  using (
    user_id = auth.uid()
    or exists (select 1 from expenses e where e.id = expense_id and trip_extra_visible(e.itinerary_id, 'expenses'))
  );

-- The group can add photos, not only the owner.
drop policy if exists "Trip group can upload photos" on storage.objects;
create policy "Trip group can upload photos" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'event-photos'
    and (string_to_array(name, '/'))[1] ~ '^[0-9a-fA-F-]{36}$'
    and trip_extras_role(((string_to_array(name, '/'))[1])::uuid) in ('owner', 'group')
  );

create or replace function trip_first_name(p_user_id uuid)
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce((
    select split_part(split_part(btrim(coalesce(nullif(btrim(p.name), ''), p.username, 'someone')), '@', 1), ' ', 1)
    from profiles p where p.id = p_user_id
  ), 'someone');
$$;

-- Everything the page needs, already cut down to what this person may see.
create or replace function trip_extras(p_itinerary_id uuid, p_guest_token uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_role text := trip_extras_role(p_itinerary_id, p_guest_token);
  v_trip itineraries%rowtype;
  v_inside boolean;
  v_public boolean;
  v_out jsonb;
begin
  if v_role is null then
    return null;
  end if;
  select * into v_trip from itineraries where id = p_itinerary_id;
  v_inside := v_role in ('owner', 'group');
  v_public := v_trip.is_public and v_trip.show_on_discover;

  v_out := jsonb_build_object(
    'role', v_role,
    'you', auth.uid(),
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
        'id', x.id, 'url', x.url, 'caption', x.caption, 'by', trip_first_name(x.user_id)
      ) order by x.created_at)
      from event_photos x where x.itinerary_id = p_itinerary_id
    ), '[]'::jsonb));
  end if;

  if v_trip.extras_packing and (v_inside or v_public) then
    v_out := v_out || jsonb_build_object('packing', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'name', x.name, 'quantity', coalesce(x.quantity, 1),
        'ticked', exists (select 1 from packing_ticks t where t.item_id = x.id and t.user_id = auth.uid())
      ) order by x.created_at)
      from packing_items x where x.itinerary_id = p_itinerary_id
    ), '[]'::jsonb));
  end if;

  if v_trip.extras_comments and v_inside then
    v_out := v_out || jsonb_build_object('comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'name', trip_first_name(x.user_id), 'text', x.content, 'at', x.created_at
      ) order by x.created_at)
      from comments x where x.itinerary_id = p_itinerary_id
    ), '[]'::jsonb));
  end if;

  if v_trip.extras_expenses and v_inside then
    v_out := v_out || jsonb_build_object(
      'expenses', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', e.id,
          'title', coalesce(nullif(btrim(e.description), ''), e.title),
          'amount', e.amount,
          'currency', coalesce(e.currency, 'USD'),
          'date', e.date,
          'category', e.category,
          'paid_by', e.paid_by_user_id,
          'splits', coalesce((
            select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'amount', s.amount, 'paid', coalesce(s.is_paid, false)))
            from expense_splits s where s.expense_id = e.id
          ), '[]'::jsonb)
        ) order by e.date desc, e.created_at desc)
        from expenses e where e.itinerary_id = p_itinerary_id and e.hidden_at is null
      ), '[]'::jsonb),
      -- People with an account who are in, plus anyone already named on an expense.
      'people', coalesce((
        select jsonb_agg(jsonb_build_object('id', u.id, 'name', trip_first_name(u.id), 'going', u.going) order by u.going desc, u.id)
        from (
          select w.id, bool_or(w.going) as going
          from (
            select v_trip.user_id as id, true as going
            union all
            select a.user_id, true from itinerary_attendees a
             where a.itinerary_id = p_itinerary_id
               and not exists (
                 select 1 from itinerary_invitations v
                 where v.itinerary_id = p_itinerary_id and v.invitee_id = a.user_id and v.status <> 'accepted'
               )
            union all
            select v.invitee_id, true from itinerary_invitations v
             where v.itinerary_id = p_itinerary_id and v.status = 'accepted' and v.invitee_id is not null
            union all
            select e.paid_by_user_id, false from expenses e
             where e.itinerary_id = p_itinerary_id and e.hidden_at is null and e.paid_by_user_id is not null
            union all
            select s.user_id, false from expense_splits s join expenses e on e.id = s.expense_id
             where e.itinerary_id = p_itinerary_id and e.hidden_at is null
          ) w
          group by w.id
        ) u
      ), '[]'::jsonb)
    );
  end if;

  return v_out;
end;
$$;

create or replace function trip_extras_switch(p_itinerary_id uuid, p_section text, p_on boolean)
returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  if trip_extras_role(p_itinerary_id) is distinct from 'owner' then
    raise exception 'only the owner can change sections';
  end if;
  if p_section = 'photos' then
    update itineraries set extras_photos = p_on where id = p_itinerary_id;
  elsif p_section = 'packing' then
    update itineraries set extras_packing = p_on where id = p_itinerary_id;
  elsif p_section = 'expenses' then
    update itineraries set extras_expenses = p_on where id = p_itinerary_id;
  elsif p_section = 'comments' then
    update itineraries set extras_comments = p_on where id = p_itinerary_id;
  else
    raise exception 'unknown section';
  end if;
  return p_on;
end;
$$;

create or replace function trip_packing_add(p_itinerary_id uuid, p_name text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid;
begin
  if coalesce(trip_extras_role(p_itinerary_id), '') not in ('owner', 'group') or auth.uid() is null then
    raise exception 'only the group can add to the list';
  end if;
  if not (select extras_packing from itineraries where id = p_itinerary_id) then
    raise exception 'the packing list is off';
  end if;
  if btrim(coalesce(p_name, '')) = '' then
    raise exception 'an item needs a name';
  end if;
  insert into packing_items (itinerary_id, user_id, name)
  values (p_itinerary_id, auth.uid(), left(btrim(p_name), 120))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function trip_packing_tick(p_item_id uuid, p_on boolean)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare v_trip uuid;
begin
  select itinerary_id into v_trip from packing_items where id = p_item_id;
  if v_trip is null or auth.uid() is null or not trip_extra_visible(v_trip, 'packing') then
    raise exception 'that item is not on a list you can see';
  end if;
  if p_on then
    insert into packing_ticks (item_id, user_id) values (p_item_id, auth.uid()) on conflict do nothing;
  else
    delete from packing_ticks where item_id = p_item_id and user_id = auth.uid();
  end if;
  return p_on;
end;
$$;

create or replace function trip_comment_add(p_itinerary_id uuid, p_text text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid;
begin
  if coalesce(trip_extras_role(p_itinerary_id), '') not in ('owner', 'group') or auth.uid() is null then
    raise exception 'only the group can comment';
  end if;
  if not (select extras_comments from itineraries where id = p_itinerary_id) then
    raise exception 'comments are off';
  end if;
  if btrim(coalesce(p_text, '')) = '' then
    raise exception 'a comment needs some words';
  end if;
  insert into comments (itinerary_id, user_id, content)
  values (p_itinerary_id, auth.uid(), left(btrim(p_text), 1000))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function trip_photo_add(p_itinerary_id uuid, p_storage_path text, p_url text, p_mime_type text default null, p_file_size integer default null)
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
  insert into event_photos (itinerary_id, user_id, storage_path, url, mime_type, file_size)
  values (p_itinerary_id, auth.uid(), p_storage_path, p_url, p_mime_type, p_file_size)
  returning id into v_id;
  return v_id;
end;
$$;

-- p_splits: [{"user_id": "...", "amount": 12.5}]. The payer's own share is
-- settled from the start; editing keeps who had already settled up.
create or replace function trip_expense_save(
  p_itinerary_id uuid,
  p_expense_id uuid,
  p_title text,
  p_amount numeric,
  p_date date,
  p_category text,
  p_paid_by uuid,
  p_splits jsonb
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid := p_expense_id;
  v_paid uuid[];
begin
  if trip_extras_role(p_itinerary_id) is distinct from 'owner' then
    raise exception 'only the owner can add or edit expenses';
  end if;
  if btrim(coalesce(p_title, '')) = '' or p_amount is null or p_amount <= 0 or p_paid_by is null then
    raise exception 'an expense needs a description, an amount and who paid';
  end if;
  if jsonb_typeof(p_splits) <> 'array' or jsonb_array_length(p_splits) = 0 then
    raise exception 'pick at least one person to split it with';
  end if;
  if abs((select sum((s->>'amount')::numeric) from jsonb_array_elements(p_splits) s) - p_amount) > 0.05 then
    raise exception 'the shares do not add up to the amount';
  end if;

  if v_id is null then
    -- 'custom' stops the old trigger writing its own equal shares.
    insert into expenses (itinerary_id, user_id, title, description, amount, currency, date, category, paid_by_user_id, split_type)
    values (
      p_itinerary_id, auth.uid(), left(btrim(p_title), 200), left(btrim(p_title), 200), p_amount,
      coalesce((select currency from itineraries where id = p_itinerary_id), 'USD'),
      coalesce(p_date, current_date), coalesce(nullif(p_category, ''), 'other'), p_paid_by, 'custom'
    )
    returning id into v_id;
  else
    if not exists (select 1 from expenses where id = v_id and itinerary_id = p_itinerary_id and hidden_at is null) then
      raise exception 'that expense is not on this trip';
    end if;
    select coalesce(array_agg(user_id), '{}') into v_paid from expense_splits where expense_id = v_id and is_paid;
    update expenses
       set title = left(btrim(p_title), 200), description = left(btrim(p_title), 200), amount = p_amount,
           date = coalesce(p_date, date), category = coalesce(nullif(p_category, ''), 'other'),
           paid_by_user_id = p_paid_by, split_type = 'custom'
     where id = v_id;
    delete from expense_splits where expense_id = v_id;
  end if;

  insert into expense_splits (expense_id, user_id, amount, is_paid, paid_at)
  select v_id, (s->>'user_id')::uuid, round((s->>'amount')::numeric, 2),
         ((s->>'user_id')::uuid = p_paid_by or (s->>'user_id')::uuid = any(coalesce(v_paid, '{}'))),
         case when (s->>'user_id')::uuid = p_paid_by or (s->>'user_id')::uuid = any(coalesce(v_paid, '{}')) then now() end
  from jsonb_array_elements(p_splits) s;

  return v_id;
end;
$$;

create or replace function trip_expense_hide(p_expense_id uuid)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare v_trip uuid;
begin
  select itinerary_id into v_trip from expenses where id = p_expense_id;
  if v_trip is null or trip_extras_role(v_trip) is distinct from 'owner' then
    raise exception 'only the owner can remove an expense';
  end if;
  update expenses set hidden_at = now() where id = p_expense_id;
  return true;
end;
$$;

-- Records that two people settled up outside the app. No money moves here.
create or replace function trip_expense_settle(p_itinerary_id uuid, p_from uuid, p_to uuid)
returns integer
language plpgsql security definer set search_path = public
as $$
declare v_count integer;
begin
  if coalesce(trip_extras_role(p_itinerary_id), '') not in ('owner', 'group')
     or auth.uid() is null or auth.uid() not in (p_from, p_to) then
    raise exception 'only the two people involved can mark this paid';
  end if;
  update expense_splits s
     set is_paid = true, paid_at = now()
    from expenses e
   where e.id = s.expense_id and e.itinerary_id = p_itinerary_id and e.hidden_at is null
     and not coalesce(s.is_paid, false)
     and ((s.user_id = p_from and e.paid_by_user_id = p_to) or (s.user_id = p_to and e.paid_by_user_id = p_from));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function trip_extras_role(uuid, uuid) from public;
revoke all on function trip_extra_visible(uuid, text) from public;
revoke all on function trip_first_name(uuid) from public;
revoke all on function trip_extras(uuid, uuid) from public;
revoke all on function trip_extras_switch(uuid, text, boolean) from public;
revoke all on function trip_packing_add(uuid, text) from public;
revoke all on function trip_packing_tick(uuid, boolean) from public;
revoke all on function trip_comment_add(uuid, text) from public;
revoke all on function trip_photo_add(uuid, text, text, text, integer) from public;
revoke all on function trip_expense_save(uuid, uuid, text, numeric, date, text, uuid, jsonb) from public;
revoke all on function trip_expense_hide(uuid) from public;
revoke all on function trip_expense_settle(uuid, uuid, uuid) from public;

grant execute on function trip_extras_role(uuid, uuid) to anon, authenticated;
grant execute on function trip_extra_visible(uuid, text) to anon, authenticated;
grant execute on function trip_extras(uuid, uuid) to anon, authenticated;
grant execute on function trip_extras_switch(uuid, text, boolean) to authenticated;
grant execute on function trip_packing_add(uuid, text) to authenticated;
grant execute on function trip_packing_tick(uuid, boolean) to authenticated;
grant execute on function trip_comment_add(uuid, text) to authenticated;
grant execute on function trip_photo_add(uuid, text, text, text, integer) to authenticated;
grant execute on function trip_expense_save(uuid, uuid, text, numeric, date, text, uuid, jsonb) to authenticated;
grant execute on function trip_expense_hide(uuid) to authenticated;
grant execute on function trip_expense_settle(uuid, uuid, uuid) to authenticated;
