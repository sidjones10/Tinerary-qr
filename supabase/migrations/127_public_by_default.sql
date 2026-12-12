-- ============================================================================
-- Story 62: new trips and events default to public.
-- ============================================================================
-- Sid's decision: public is the default so discover fills up. This reverses
-- "private by default" (migration 102).
--
-- Nothing here changes any existing trip's private/public setting. The
-- default itself lives in the app: a new plan is written once, by the final
-- button, with show_on_discover set to what the owner saw on screen (public,
-- or private for a private account). The column default stays false, so
-- anything else that writes a row (drafts, copies, old screens) is never
-- public by accident.
--
-- 1. profiles.private_account, off by default. On: new plans start private and
--    the profile lists nothing to other people. set_private_account() switches
--    it, and only makes existing public plans private when the owner says so.
-- 2. On a public plan, visitors never get the packing list, and get photos only
--    when the owner made photos public (itineraries.photos_public). Plans that
--    already show photos to visitors keep doing so (backfill below).
-- 3. discover_cards() leaves out a plan whose title is empty, or is still the
--    untouched ready-made title ("untitled trip", a starter's name) with no
--    place set.
--
-- Needs 126_photo_captions_days (story 64) first: trip_extras below is 126's
-- with the two visibility changes.

-- 1. Private account ---------------------------------------------------------

alter table public.profiles add column if not exists private_account boolean not null default false;

comment on column public.profiles.private_account is
  'Story 62. On: new trips and events start private, and the profile lists nothing to other people. Off (default): new ones start public.';

-- Whether an account is private. The browser roles can't read new profiles
-- columns (083 grants a fixed list), so this is how the editor and the
-- profile page ask. Not sensitive: it only says whether the profile lists plans.
create or replace function public.account_is_private(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce((select private_account from profiles where id = p_user_id), false)
$$;

revoke all on function public.account_is_private(uuid) from public;
grant execute on function public.account_is_private(uuid) to anon, authenticated;

-- Switch it. With p_make_plans_private, every plan of theirs on discover goes
-- private too; without, no trip changes. Returns how many plans changed.
create or replace function public.set_private_account(p_private boolean, p_make_plans_private boolean default false)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_me uuid := auth.uid();
  v_count integer := 0;
begin
  if v_me is null then
    raise exception 'not signed in';
  end if;
  update profiles set private_account = coalesce(p_private, false) where id = v_me;
  if p_private and p_make_plans_private then
    update itineraries set show_on_discover = false, updated_at = now()
    where user_id = v_me and show_on_discover;
    get diagnostics v_count = row_count;
  end if;
  return v_count;
end;
$$;

revoke all on function public.set_private_account(boolean, boolean) from public;
revoke all on function public.set_private_account(boolean, boolean) from anon;
grant execute on function public.set_private_account(boolean, boolean) to authenticated;

-- 2. Photos public only by choice; packing never --------------------------

alter table public.itineraries add column if not exists photos_public boolean not null default false;

comment on column public.itineraries.photos_public is
  'Story 62. On a public plan, visitors see the group photos only when this is on. Packing, expenses and comments are never shown to visitors.';

-- Keep today's behaviour for plans already showing photos to visitors.
update public.itineraries
set photos_public = true
where is_public and show_on_discover and coalesce(extras_photos, false) and not photos_public;

create or replace function trip_extra_visible(p_itinerary_id uuid, p_section text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce((
    select case trip_extras_role(i.id)
      when 'owner' then true
      when 'group' then true
      when 'visitor' then p_section = 'photos' and i.show_on_discover and coalesce(i.photos_public, false)
      else false
    end
    from itineraries i where i.id = p_itinerary_id
  ), false)
  or exists (
    select 1 from profiles p
    where p.id = auth.uid() and (p.is_admin = true or p.role = 'admin')
  );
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
  elsif p_section = 'photos_public' then
    update itineraries set photos_public = p_on where id = p_itinerary_id;
  else
    raise exception 'unknown section';
  end if;
  return p_on;
end;
$$;

-- Everything the page needs, already cut down to what this person may see.
-- As in 126, except: packing is for the group only, photos reach visitors
-- only when photos_public is on, and photos_public is sent for the owner's switch.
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
    'photos_public', coalesce(v_trip.photos_public, false),
    'currency', coalesce(v_trip.currency, 'USD'),
    'on', jsonb_build_object(
      'photos', v_trip.extras_photos,
      'packing', v_trip.extras_packing,
      'expenses', v_trip.extras_expenses,
      'comments', v_trip.extras_comments
    )
  );

  if v_trip.extras_photos and (v_inside or (v_public and coalesce(v_trip.photos_public, false))) then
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

  if v_trip.extras_packing and v_inside then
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

revoke all on function trip_extras(uuid, uuid) from public;
grant execute on function trip_extras(uuid, uuid) to anon, authenticated;

-- 3. Discover: a real title ------------------------------------------------

-- False for an empty title, or for the untouched ready-made title ("untitled
-- trip", "untitled event", or a starter's own name) when no place is set.
create or replace function public.discover_title_listable(p_title text, p_location text)
returns boolean
language sql
stable
set search_path to 'public'
as $$
  select case
    when nullif(btrim(coalesce(p_title, '')), '') is null then false
    when nullif(btrim(coalesce(p_location, '')), '') is not null then true
    when lower(btrim(p_title)) in ('untitled trip', 'untitled event', 'untitled plan') then false
    when exists (select 1 from plan_starters s where lower(btrim(s.name)) = lower(btrim(p_title))) then false
    else true
  end
$$;

grant execute on function public.discover_title_listable(text, text) to anon, authenticated;

-- discover_cards, as in 120, plus the title rule.

create or replace function public.discover_cards(
  p_ids uuid[] default null::uuid[],
  p_limit integer default 60,
  p_offset integer default 0,
  p_today date default null
)
returns table(
  id uuid, slug text, title text, kind text, start_date text, end_date text, date_tbd boolean,
  location text, share_precise_location boolean, image_url text,
  author_id uuid, author_name text, author_username text, author_avatar_url text,
  steals integer, saves integer, saved boolean, stop_count integer, first_stops text[]
)
language sql
stable
set search_path to 'public'
as $$
  with cards as (
    select
      i.id,
      i.slug,
      i.title,
      case
        when i.kind in ('trip', 'event') then i.kind
        when i.end_date is not null and i.start_date is not null
          and left(i.end_date::text, 10)::date > left(i.start_date::text, 10)::date then 'trip'
        else 'event'
      end as kind,
      i.start_date::text as start_date,
      i.end_date::text as end_date,
      coalesce(i.date_tbd, false) as date_tbd,
      i.location,
      coalesce(i.share_precise_location, true) as share_precise_location,
      i.image_url,
      i.user_id as author_id,
      p.name as author_name,
      p.username as author_username,
      p.avatar_url as author_avatar_url,
      trip_steal_count(i.id) as steals,
      (select count(*)::int from saved_itineraries s where s.itinerary_id = i.id and s.type = 'save') as saves,
      exists (
        select 1 from saved_itineraries s
        where s.itinerary_id = i.id and s.type = 'save' and s.user_id = auth.uid()
      ) as saved,
      coalesce(st.stop_count, 0) as stop_count,
      coalesce(st.first_stops, '{}') as first_stops,
      i.created_at,
      greatest(i.created_at, coalesce(i.updated_at, i.created_at)) as last_touched,
      coalesce(i.is_featured, false) as featured,
      m.view_count, m.share_count, m.like_count, m.comment_count,
      -- Over: the last day (end, or start when there is no end) is before today,
      -- compared as calendar days. A plan with no date is never over.
      (
        not coalesce(i.date_tbd, false)
        and i.start_date is not null
        and greatest(
          left(i.start_date::text, 10)::date,
          coalesce(left(i.end_date::text, 10)::date, left(i.start_date::text, 10)::date)
        ) < coalesce(p_today, current_date)
      ) as over
    from itineraries i
    left join profiles p on p.id = i.user_id
    left join itinerary_metrics m on m.itinerary_id = i.id
    left join lateral (
      select
        count(*)::int as stop_count,
        (array_agg(
          a.title
          order by
            case when t.all_timed then a.start_time end,
            coalesce(a.order_index, 0),
            a.created_at
        ))[1:3] as first_stops
      from activities a
      cross join (
        select coalesce(bool_and(x.start_time is not null), false) as all_timed
        from activities x
        where x.itinerary_id = i.id
      ) t
      where a.itinerary_id = i.id
    ) st on true
    where
      case
        when p_ids is null then
          i.is_public
          and i.show_on_discover
          and not coalesce(i.hidden_from_discover, false)
          and not coalesce(i.is_template, false)
          and coalesce(st.stop_count, 0) >= 1
          and discover_title_listable(i.title, i.location)
        else i.id = any (p_ids)
      end
  )
  select
    c.id, c.slug, c.title, c.kind, c.start_date, c.end_date, c.date_tbd,
    c.location, c.share_precise_location, c.image_url,
    c.author_id, c.author_name, c.author_username, c.author_avatar_url,
    c.steals, c.saves, c.saved, c.stop_count, c.first_stops
  from cards c
  order by
    case when p_ids is not null then array_position(p_ids, c.id) end,
    discover_score(
      c.featured, c.steals, c.saves, c.view_count, c.share_count, c.like_count, c.comment_count,
      c.last_touched, now(),
      nullif(trim(coalesce(c.location, '')), '') is not null, c.stop_count, nullif(c.image_url, '') is not null,
      c.over
    ) desc,
    c.created_at desc
  limit greatest(1, least(coalesce(p_limit, 60), 200))
  offset greatest(0, coalesce(p_offset, 0));
$$;

revoke all on function public.discover_cards(uuid[], integer, integer, date) from public;
grant execute on function public.discover_cards(uuid[], integer, integer, date) to anon, authenticated;
