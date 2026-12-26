-- Story 118, part 3: expenses, chat, the packing list and photos, now that a
-- plan has co-hosts and guests with accounts.
--
--   expenses  anyone signed in and on the plan adds; they change their own,
--             the owner and co-hosts change any. A guest with only a first
--             name can't add one, but can be named as the one who paid.
--   settling  only the person who owes marks it paid.
--   chat      people edit their own comments. Deleting stays as it was: your
--             own, or any of them if it's your plan.
--   packing   the owner and co-hosts write the list. Everyone ticks their own.
--   photos    adding and removing stay as they were (own, or the owner any).
--
-- Nothing is deleted. The site works before or after this is applied.

-- ---------------------------------------------------------------------------
-- 1. A guest with only a first name can be the one who paid
-- ---------------------------------------------------------------------------

-- The guest's answer (guest_rsvps.id), their name in case the answer goes,
-- and their own share. They paid, so that share is never owed.
alter table public.expenses
  add column if not exists paid_by_guest uuid,
  add column if not exists paid_by_guest_name text,
  add column if not exists guest_share numeric;

-- Paying a guest back: to_guest in place of to_user.
alter table public.expense_payments add column if not exists to_guest uuid;
alter table public.expense_payments alter column to_user drop not null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'expense_payments_one_receiver') then
    alter table public.expense_payments
      add constraint expense_payments_one_receiver check (num_nonnulls(to_user, to_guest) = 1);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Who is in, and who could have paid
-- ---------------------------------------------------------------------------

-- In, with an account: the same people the plan counts as in (145), so not
-- someone removed, waiting for an ok, or on the list only as a co-host.
create or replace function public.trip_is_going(p_itinerary_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user_id is not null and exists (
    select 1 from itineraries i
    where i.id = p_itinerary_id and (
      i.user_id = p_user_id
      or exists (
        select 1 from itinerary_invitations v
        where v.itinerary_id = i.id and v.invitee_id = p_user_id and v.status = 'accepted'
          and v.removed_at is null and not v.held and answer_counts(v.joined_via, i.show_on_discover)
      )
      or exists (
        select 1 from itinerary_attendees a
        where a.itinerary_id = i.id and a.user_id = p_user_id and not a.only_cohost
          and case when a.role = 'admin'
            then not exists (
              select 1 from itinerary_invitations v
              where v.itinerary_id = i.id and v.invitee_id = p_user_id and v.status <> 'accepted'
            )
            else not coalesce(i.show_on_discover, false) and not exists (
              select 1 from itinerary_invitations v where v.itinerary_id = i.id and v.invitee_id = p_user_id
            )
          end
      )
    )
  );
$$;

-- Everyone who could have paid for something: in or a maybe, a co-host, or a
-- guest with only a first name.
create or replace function public.trip_payers(p_itinerary_id uuid)
returns table (id uuid, name text, guest boolean)
language sql
stable
security definer
set search_path = public
as $$
  with trip as (select i.id, i.user_id, i.show_on_discover as listed from itineraries i where i.id = p_itinerary_id),
  accounts as (
    select t.user_id from trip t
    union
    select a.user_id from itinerary_attendees a join trip t on t.id = a.itinerary_id
     where a.role = 'admin' or trip_is_going(t.id, a.user_id)
    union
    select v.invitee_id from itinerary_invitations v join trip t on t.id = v.itinerary_id
     where v.status in ('accepted', 'tentative') and v.invitee_id is not null
       and v.removed_at is null and not v.held and answer_counts(v.joined_via, t.listed)
  )
  select a.user_id, trip_first_name(a.user_id), false from accounts a
  union all
  select g.id, g.first_name, true from guest_rsvps g join trip t on t.id = g.itinerary_id
   where g.response in ('going', 'maybe') and not g.held and answer_counts(g.joined_via, t.listed);
$$;
-- Names people, so it is read only through trip_extras().
revoke all on function public.trip_payers(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. What each person gets
-- ---------------------------------------------------------------------------

-- As in 132, plus: can_post and can_write_packing; added_by on an expense the
-- owner didn't add; edited and can_edit on a comment; guests who paid; and
-- payers, the people to pick from when adding an expense.
create or replace function public.trip_extras(p_itinerary_id uuid, p_guest_token uuid default null, p_share_token text default null)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_role text := plan_role(p_itinerary_id, p_guest_token, p_share_token);
  v_trip itineraries%rowtype;
  v_owner boolean;
  v_host boolean;
  v_me uuid := auth.uid();
  v_post boolean;
  v_out jsonb;
begin
  if v_role is null then
    return null;
  end if;
  select * into v_trip from itineraries where id = p_itinerary_id;
  v_owner := v_role = 'owner';
  v_host := v_owner or (v_me is not null and is_itinerary_cohost(p_itinerary_id, v_me));
  -- Signed in and on the plan by their own answer. Holding the link lets
  -- someone read; it doesn't let them write.
  v_post := v_me is not null and coalesce(trip_extras_role(p_itinerary_id) in ('owner', 'group'), false);

  v_out := jsonb_build_object(
    'role', v_role,
    'you', v_me,
    'on_discover', v_trip.is_public and v_trip.show_on_discover,
    'photos_public', coalesce(v_trip.photos_public, false),
    'currency', coalesce(v_trip.currency, 'USD'),
    'can_post', v_post,
    'can_write_packing', v_host,
    'on', jsonb_build_object(
      'photos', v_trip.extras_photos,
      'packing', v_trip.extras_packing,
      'expenses', v_trip.extras_expenses,
      'comments', v_trip.extras_comments
    )
  );

  if v_role not in ('owner', 'group') then
    return v_out;
  end if;

  if v_trip.extras_photos then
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

  if v_trip.extras_packing then
    v_out := v_out || jsonb_build_object('packing', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'name', x.name, 'quantity', coalesce(x.quantity, 1),
        'ticked', exists (select 1 from packing_ticks t where t.item_id = x.id and t.user_id = v_me),
        'can_remove', v_host
      ) order by x.created_at)
      from packing_items x where x.itinerary_id = p_itinerary_id and x.hidden_at is null
    ), '[]'::jsonb));
  end if;

  if v_trip.extras_comments then
    v_out := v_out || jsonb_build_object('comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'name', trip_first_name(x.user_id), 'text', x.content, 'at', x.created_at,
        'edited', coalesce(x.is_edited, false),
        'can_edit', v_post and x.user_id = v_me,
        'can_remove', v_owner or x.user_id = v_me
      ) order by x.created_at)
      from comments x where x.itinerary_id = p_itinerary_id and x.hidden_at is null
    ), '[]'::jsonb));
  end if;

  if v_trip.extras_expenses then
    v_out := v_out || jsonb_build_object(
      'can_add_expense', v_post,
      'expenses', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', e.id,
          'title', coalesce(nullif(btrim(e.description), ''), e.title),
          'amount', e.amount,
          'currency', coalesce(e.currency, 'USD'),
          'date', e.date,
          'category', e.category,
          'paid_by', coalesce(e.paid_by_user_id, e.paid_by_guest),
          'added_by', case when e.user_id <> v_trip.user_id then trip_first_name(e.user_id) end,
          'can_edit', v_host or (v_post and e.user_id = v_me),
          'splits', coalesce((
            select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'amount', s.amount, 'paid', coalesce(s.is_paid, false)))
            from expense_splits s where s.expense_id = e.id
          ), '[]'::jsonb) || case when e.guest_share is not null
            then jsonb_build_array(jsonb_build_object('user_id', e.paid_by_guest, 'amount', e.guest_share, 'paid', true))
            else '[]'::jsonb end
        ) order by e.date desc, e.created_at desc)
        from expenses e where e.itinerary_id = p_itinerary_id and e.hidden_at is null
      ), '[]'::jsonb),
      'payments', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id, 'from', p.from_user, 'to', coalesce(p.to_user, p.to_guest), 'amount', p.amount, 'at', p.created_at,
          'can_undo', coalesce(v_owner or v_me = p.from_user or v_me = p.to_user, false)
        ) order by p.created_at desc)
        from expense_payments p where p.itinerary_id = p_itinerary_id and p.hidden_at is null
      ), '[]'::jsonb),
      -- Who is in, plus anyone already named on an expense or a payment.
      'people', coalesce((
        with named as (
          select e.paid_by_user_id as id from expenses e where e.itinerary_id = p_itinerary_id and e.hidden_at is null
          union
          select s.user_id from expense_splits s join expenses e on e.id = s.expense_id
           where e.itinerary_id = p_itinerary_id and e.hidden_at is null
          union
          select x.id from expense_payments p cross join lateral (values (p.from_user), (p.to_user)) x(id)
           where p.itinerary_id = p_itinerary_id and p.hidden_at is null
        ),
        everyone as (
          select u.id, trip_first_name(u.id) as name, trip_is_going(p_itinerary_id, u.id) as going, false as guest
          from (select n.id from named n union select y.id from trip_payers(p_itinerary_id) y where not y.guest) u
          where u.id is not null and (trip_is_going(p_itinerary_id, u.id) or u.id in (select n.id from named n where n.id is not null))
          union all
          select distinct on (e.paid_by_guest) e.paid_by_guest, coalesce(g.first_name, e.paid_by_guest_name, 'someone'), false, true
          from expenses e left join guest_rsvps g on g.id = e.paid_by_guest
          where e.itinerary_id = p_itinerary_id and e.hidden_at is null and e.paid_by_guest is not null
        )
        select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'going', w.going, 'guest', w.guest) order by w.guest, w.id)
        from everyone w
      ), '[]'::jsonb)
    );
    if v_post then
      v_out := v_out || jsonb_build_object('payers', coalesce((
        select jsonb_agg(jsonb_build_object('id', y.id, 'name', y.name, 'guest', y.guest) order by y.guest, y.name)
        from trip_payers(p_itinerary_id) y
      ), '[]'::jsonb));
    end if;
  end if;

  return v_out;
end;
$$;
revoke all on function public.trip_extras(uuid, uuid, text) from public;
grant execute on function public.trip_extras(uuid, uuid, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Expenses
-- ---------------------------------------------------------------------------

-- p_paid_by, and an id in p_splits, may be a guest's answer (guest_rsvps.id).
-- A guest is only ever in the split of something they paid for.
create or replace function public.trip_expense_save(
  p_itinerary_id uuid, p_expense_id uuid, p_title text, p_amount numeric,
  p_date date, p_category text, p_paid_by uuid, p_splits jsonb
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid := p_expense_id;
  v_was expenses%rowtype;
  v_named uuid[] := '{}';
  v_paid uuid[] := '{}';
  v_guest text;
  v_share numeric;
begin
  if auth.uid() is null or coalesce(trip_extras_role(p_itinerary_id), '') not in ('owner', 'group') then
    raise exception 'only people on the plan with an account can add expenses';
  end if;
  if not (select extras_expenses from itineraries where id = p_itinerary_id) then
    raise exception 'expenses are off';
  end if;
  if btrim(coalesce(p_title, '')) = '' or p_amount is null or p_amount <= 0 or p_paid_by is null then
    raise exception 'an expense needs a description, an amount and who paid';
  end if;
  if jsonb_typeof(p_splits) is distinct from 'array' or jsonb_array_length(p_splits) = 0 then
    raise exception 'pick at least one person to split it with';
  end if;
  if exists (select 1 from jsonb_array_elements(p_splits) s where coalesce((s->>'amount')::numeric, -1) < 0) then
    raise exception 'a share can''t be less than zero';
  end if;
  if abs((select sum((s->>'amount')::numeric) from jsonb_array_elements(p_splits) s) - p_amount) > 0.05 then
    raise exception 'the shares do not add up to the amount';
  end if;

  if v_id is not null then
    select * into v_was from expenses
     where id = v_id and itinerary_id = p_itinerary_id and hidden_at is null
       and (user_id = auth.uid() or is_itinerary_cohost(p_itinerary_id, auth.uid()) or trip_extras_role(p_itinerary_id) = 'owner');
    if v_was.id is null then
      raise exception 'that expense is not yours to change';
    end if;
    select coalesce(array_agg(user_id), '{}'), coalesce(array_agg(user_id) filter (where is_paid), '{}')
      into v_named, v_paid from expense_splits where expense_id = v_id;
    v_named := v_named || v_was.paid_by_user_id;
  end if;

  -- Who paid: someone on the plan, or whoever this expense already named.
  select y.name into v_guest from trip_payers(p_itinerary_id) y where y.id = p_paid_by and y.guest;
  if v_guest is null and v_was.paid_by_guest = p_paid_by then
    v_guest := v_was.paid_by_guest_name;
  end if;
  if v_guest is null and not (p_paid_by = any(v_named))
     and not exists (select 1 from trip_payers(p_itinerary_id) y where y.id = p_paid_by) then
    raise exception 'whoever paid needs to be on the plan';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_splits) s
    where not (v_guest is not null and (s->>'user_id')::uuid = p_paid_by)
      and not ((s->>'user_id')::uuid = any(v_named))
      and not trip_is_going(p_itinerary_id, (s->>'user_id')::uuid)
  ) then
    raise exception 'only people who are in can be in a split';
  end if;
  if v_guest is not null then
    select round((s->>'amount')::numeric, 2) into v_share from jsonb_array_elements(p_splits) s where (s->>'user_id')::uuid = p_paid_by limit 1;
  end if;

  if v_id is null then
    insert into expenses (itinerary_id, user_id, title, description, amount, currency, date, category,
                          paid_by_user_id, paid_by_guest, paid_by_guest_name, guest_share, split_type)
    values (
      p_itinerary_id, auth.uid(), left(btrim(p_title), 200), left(btrim(p_title), 200), p_amount,
      coalesce((select currency from itineraries where id = p_itinerary_id), 'USD'),
      coalesce(p_date, current_date), coalesce(nullif(p_category, ''), 'other'),
      case when v_guest is null then p_paid_by end, case when v_guest is not null then p_paid_by end, v_guest, v_share, 'custom'
    )
    returning id into v_id;
  else
    update expenses
       set title = left(btrim(p_title), 200), description = left(btrim(p_title), 200), amount = p_amount,
           date = coalesce(p_date, date), category = coalesce(nullif(p_category, ''), 'other'), split_type = 'custom',
           paid_by_user_id = case when v_guest is null then p_paid_by end,
           paid_by_guest = case when v_guest is not null then p_paid_by end,
           paid_by_guest_name = v_guest, guest_share = v_share
     where id = v_id;
    delete from expense_splits where expense_id = v_id;
  end if;

  insert into expense_splits (expense_id, user_id, amount, is_paid, paid_at)
  select v_id, w.who, w.amount, w.paid, case when w.paid then now() end
  from (
    select (s->>'user_id')::uuid as who, round((s->>'amount')::numeric, 2) as amount,
           ((s->>'user_id')::uuid = p_paid_by or (s->>'user_id')::uuid = any(v_paid)) as paid
    from jsonb_array_elements(p_splits) s
    where v_guest is null or (s->>'user_id')::uuid <> p_paid_by
  ) w;

  return v_id;
end;
$$;

create or replace function public.trip_expense_hide(p_expense_id uuid)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_trip uuid;
  v_author uuid;
begin
  select itinerary_id, user_id into v_trip, v_author from expenses where id = p_expense_id;
  if v_trip is null or auth.uid() is null or not coalesce(
    v_author = auth.uid() or trip_extras_role(v_trip) = 'owner' or is_itinerary_cohost(v_trip, auth.uid()), false) then
    raise exception 'that expense is not yours to remove';
  end if;
  update expenses set hidden_at = now() where id = p_expense_id;
  return true;
end;
$$;

-- You mark your own share paid; nobody marks yours. p_to may be a guest who paid.
create or replace function public.trip_expense_pay(p_itinerary_id uuid, p_from uuid, p_to uuid, p_amount numeric)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
  v_guest boolean := exists (select 1 from expenses e where e.itinerary_id = p_itinerary_id and e.hidden_at is null and e.paid_by_guest = p_to);
begin
  if coalesce(trip_extras_role(p_itinerary_id), '') not in ('owner', 'group')
     or auth.uid() is null or auth.uid() is distinct from p_from or p_to is null or p_from = p_to then
    raise exception 'only the person who owes can mark this paid';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'a payment needs an amount';
  end if;
  insert into expense_payments (itinerary_id, from_user, to_user, to_guest, amount, created_by)
  values (p_itinerary_id, p_from, case when not v_guest then p_to end, case when v_guest then p_to end, round(p_amount, 2), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- As before, but someone paid without an account has no to_user to compare.
create or replace function public.trip_expense_unpay(p_payment_id uuid)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare p expense_payments%rowtype;
begin
  select * into p from expense_payments where id = p_payment_id;
  if p.id is null or auth.uid() is null or not coalesce(
    auth.uid() = p.from_user or auth.uid() = p.to_user or trip_extras_role(p.itinerary_id) = 'owner', false) then
    raise exception 'that payment is not yours to undo';
  end if;
  update expense_payments set hidden_at = now() where id = p_payment_id;
  return true;
end;
$$;

-- The first way of settling (099), which the site no longer uses, let either
-- person mark the other's share.
revoke all on function public.trip_expense_settle(uuid, uuid, uuid) from public, anon, authenticated;

-- Someone may mark their own share paid in the table itself, not change what it is.
revoke update on public.expense_splits from anon, authenticated;
grant update (is_paid, paid_at, updated_at) on public.expense_splits to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Chat and the packing list
-- ---------------------------------------------------------------------------

create or replace function public.trip_comment_edit(p_id uuid, p_text text)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare v_comment comments%rowtype;
begin
  select * into v_comment from comments where id = p_id and hidden_at is null;
  if v_comment.id is null or auth.uid() is null or v_comment.user_id <> auth.uid()
     or coalesce(trip_extras_role(v_comment.itinerary_id), '') not in ('owner', 'group') then
    raise exception 'that comment is not yours to change';
  end if;
  if btrim(coalesce(p_text, '')) = '' then
    raise exception 'a comment needs some words';
  end if;
  update comments
     set content = left(btrim(p_text), 1000), is_edited = true, edited_at = now(), updated_at = now()
   where id = p_id;
  return true;
end;
$$;
revoke all on function public.trip_comment_edit(uuid, text) from public, anon;
grant execute on function public.trip_comment_edit(uuid, text) to authenticated;

create or replace function public.trip_packing_add(p_itinerary_id uuid, p_name text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid;
begin
  if auth.uid() is null or not coalesce(
    trip_extras_role(p_itinerary_id) = 'owner' or is_itinerary_cohost(p_itinerary_id, auth.uid()), false) then
    raise exception 'only the owner and co-hosts write the list';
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

-- As in 100, with the packing list left to the owner and co-hosts.
create or replace function public.trip_extra_remove(p_kind text, p_id uuid)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_trip uuid;
  v_author uuid;
  v_ok boolean;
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
  v_ok := trip_extras_role(v_trip) = 'owner'
    or case when p_kind = 'packing' then is_itinerary_cohost(v_trip, auth.uid()) else v_author = auth.uid() end;
  if v_trip is null or not coalesce(v_ok, false) then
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
