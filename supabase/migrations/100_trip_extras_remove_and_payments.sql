-- Trip extras, part two:
--   * a remove button for photos, packing items and comments (hidden, not deleted)
--   * people who are in can add expenses, and edit or remove their own
--   * "mark as paid" records a payment between two people, so the page can
--     suggest the fewest payments that settle everything

alter table event_photos add column if not exists hidden_at timestamptz;
alter table packing_items add column if not exists hidden_at timestamptz;
alter table comments add column if not exists hidden_at timestamptz;

-- A record that two people settled up outside the app. No money moves here.
create table if not exists expense_payments (
  id uuid primary key default gen_random_uuid(),
  itinerary_id uuid not null references itineraries(id) on delete cascade,
  from_user uuid not null references auth.users(id) on delete cascade,
  to_user uuid not null references auth.users(id) on delete cascade,
  amount numeric(12, 2) not null check (amount > 0),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  hidden_at timestamptz
);
create index if not exists expense_payments_itinerary_idx on expense_payments (itinerary_id);
alter table expense_payments enable row level security;
drop policy if exists "Payments follow the trip's group" on expense_payments;
create policy "Payments follow the trip's group" on expense_payments for select
  using (hidden_at is null and trip_extra_visible(itinerary_id, 'expenses'));

-- Removed things are gone for everyone reading the tables directly too.
drop policy if exists "Comments follow the trip's group" on comments;
create policy "Comments follow the trip's group" on comments for select
  using (hidden_at is null and (user_id = auth.uid() or trip_extra_visible(itinerary_id, 'comments')));
drop policy if exists "Photos follow the trip's group" on event_photos;
create policy "Photos follow the trip's group" on event_photos for select
  using (hidden_at is null and (user_id = auth.uid() or trip_extra_visible(itinerary_id, 'photos')));
drop policy if exists "Packing items follow the trip's group" on packing_items;
create policy "Packing items follow the trip's group" on packing_items for select
  using (hidden_at is null and (user_id = auth.uid() or trip_extra_visible(itinerary_id, 'packing')));
drop policy if exists "Expenses follow the trip's group" on expenses;
create policy "Expenses follow the trip's group" on expenses for select
  using (hidden_at is null and trip_extra_visible(itinerary_id, 'expenses'));

-- In, with an account: the owner, or someone whose answer is "i'm in".
create or replace function trip_is_going(p_itinerary_id uuid, p_user_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select p_user_id is not null and (
    exists (select 1 from itineraries i where i.id = p_itinerary_id and i.user_id = p_user_id)
    or exists (
      select 1 from itinerary_invitations v
      where v.itinerary_id = p_itinerary_id and v.invitee_id = p_user_id and v.status = 'accepted'
    )
    or exists (
      select 1 from itinerary_attendees a
      where a.itinerary_id = p_itinerary_id and a.user_id = p_user_id
        and not exists (
          select 1 from itinerary_invitations v
          where v.itinerary_id = p_itinerary_id and v.invitee_id = p_user_id and v.status <> 'accepted'
        )
    )
  );
$$;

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
        'can_remove', v_owner or x.user_id = v_me
      ) order by x.created_at)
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

-- Hides one photo, packing item or comment. The owner can remove anything;
-- everyone else only what they added.
create or replace function trip_extra_remove(p_kind text, p_id uuid)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_trip uuid;
  v_author uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in to remove this';
  end if;
  if p_kind = 'photo' then
    select itinerary_id, user_id into v_trip, v_author from event_photos where id = p_id;
  elsif p_kind = 'packing' then
    select itinerary_id, user_id into v_trip, v_author from packing_items where id = p_id;
  elsif p_kind = 'comment' then
    select itinerary_id, user_id into v_trip, v_author from comments where id = p_id;
  else
    raise exception 'unknown kind';
  end if;
  if v_trip is null or not (v_author = auth.uid() or trip_extras_role(v_trip) = 'owner') then
    raise exception 'that is not yours to remove';
  end if;
  if p_kind = 'photo' then
    update event_photos set hidden_at = now() where id = p_id;
  elsif p_kind = 'packing' then
    update packing_items set hidden_at = now() where id = p_id;
  else
    update comments set hidden_at = now() where id = p_id;
  end if;
  return true;
end;
$$;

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
  v_owner boolean := trip_extras_role(p_itinerary_id) is not distinct from 'owner';
begin
  if auth.uid() is null or not (v_owner or trip_is_going(p_itinerary_id, auth.uid())) then
    raise exception 'only people who are in can add expenses';
  end if;
  if not (select extras_expenses from itineraries where id = p_itinerary_id) then
    raise exception 'expenses are off';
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
    insert into expenses (itinerary_id, user_id, title, description, amount, currency, date, category, paid_by_user_id, split_type)
    values (
      p_itinerary_id, auth.uid(), left(btrim(p_title), 200), left(btrim(p_title), 200), p_amount,
      coalesce((select currency from itineraries where id = p_itinerary_id), 'USD'),
      coalesce(p_date, current_date), coalesce(nullif(p_category, ''), 'other'), p_paid_by, 'custom'
    )
    returning id into v_id;
  else
    if not exists (
      select 1 from expenses
      where id = v_id and itinerary_id = p_itinerary_id and hidden_at is null and (v_owner or user_id = auth.uid())
    ) then
      raise exception 'that expense is not yours to change';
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
declare
  v_trip uuid;
  v_author uuid;
begin
  select itinerary_id, user_id into v_trip, v_author from expenses where id = p_expense_id;
  if v_trip is null or auth.uid() is null
     or not (v_author = auth.uid() or trip_extras_role(v_trip) is not distinct from 'owner') then
    raise exception 'that expense is not yours to remove';
  end if;
  update expenses set hidden_at = now() where id = p_expense_id;
  return true;
end;
$$;

create or replace function trip_expense_pay(p_itinerary_id uuid, p_from uuid, p_to uuid, p_amount numeric)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid;
begin
  if coalesce(trip_extras_role(p_itinerary_id), '') not in ('owner', 'group')
     or auth.uid() is null or auth.uid() not in (p_from, p_to) or p_from = p_to then
    raise exception 'only the two people involved can mark this paid';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'a payment needs an amount';
  end if;
  insert into expense_payments (itinerary_id, from_user, to_user, amount, created_by)
  values (p_itinerary_id, p_from, p_to, round(p_amount, 2), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function trip_expense_unpay(p_payment_id uuid)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare p expense_payments%rowtype;
begin
  select * into p from expense_payments where id = p_payment_id;
  if p.id is null or auth.uid() is null
     or not (auth.uid() in (p.from_user, p.to_user) or trip_extras_role(p.itinerary_id) is not distinct from 'owner') then
    raise exception 'that payment is not yours to undo';
  end if;
  update expense_payments set hidden_at = now() where id = p_payment_id;
  return true;
end;
$$;

revoke all on function trip_is_going(uuid, uuid) from public;
revoke all on function trip_extra_remove(text, uuid) from public;
revoke all on function trip_expense_pay(uuid, uuid, uuid, numeric) from public;
revoke all on function trip_expense_unpay(uuid) from public;
grant execute on function trip_extra_remove(text, uuid) to authenticated;
grant execute on function trip_expense_pay(uuid, uuid, uuid, numeric) to authenticated;
grant execute on function trip_expense_unpay(uuid) to authenticated;
