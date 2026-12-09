-- Story 17: polls for the early-access list.
--
-- A poll has a question, 2 to 5 options and an open and close time. People
-- vote from a signed link in an email: no account. The signature is an HMAC
-- of the poll and the email address, made and checked inside the database
-- with a secret that never leaves it, so a link cannot be forged or reused
-- for another address. One vote per email per poll.
--
-- After a poll closes, its public page shows the outcome and one line on what
-- is being done about it. A poll cannot be closed without that line.

create table if not exists polls (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  question text not null check (length(btrim(question)) > 0),
  opens_at timestamptz not null,
  closes_at timestamptz not null,
  status text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  outcome_option_id uuid,
  -- "What we're doing about it." Required to close.
  follow_up text,
  closed_at timestamptz,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint polls_window check (closes_at > opens_at),
  constraint polls_closed_needs_follow_up check (
    status <> 'closed' or (follow_up is not null and length(btrim(follow_up)) > 0 and outcome_option_id is not null)
  )
);

create table if not exists poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references polls(id) on delete cascade,
  label text not null check (length(btrim(label)) > 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists poll_options_poll_idx on poll_options(poll_id);

do $$ begin
  alter table polls add constraint polls_outcome_fk
    foreign key (outcome_option_id) references poll_options(id) on delete set null;
exception when duplicate_object then null; end $$;

-- The email itself is not kept: only a per-poll hash, enough to stop a second vote.
create table if not exists poll_votes (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references polls(id) on delete cascade,
  option_id uuid not null references poll_options(id) on delete cascade,
  email_hash text not null,
  created_at timestamptz not null default now(),
  unique (poll_id, email_hash)
);
create index if not exists poll_votes_option_idx on poll_votes(option_id);

-- The signing key. One row, generated here, readable by no API role.
create table if not exists poll_secrets (
  id boolean primary key default true check (id),
  secret text not null
);
insert into poll_secrets (id, secret)
values (true, encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (id) do nothing;

alter table polls enable row level security;
alter table poll_options enable row level security;
alter table poll_votes enable row level security;
alter table poll_secrets enable row level security;
revoke all on poll_secrets from anon, authenticated;
revoke all on poll_votes from anon, authenticated;

drop policy if exists "Anyone can read live polls" on polls;
create policy "Anyone can read live polls" on polls for select to anon, authenticated
  using (status in ('open', 'closed'));
drop policy if exists "Admins manage polls" on polls;
create policy "Admins manage polls" on polls for all to authenticated
  using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists "Anyone can read options of live polls" on poll_options;
create policy "Anyone can read options of live polls" on poll_options for select to anon, authenticated
  using (exists (select 1 from polls p where p.id = poll_id and p.status in ('open', 'closed')));
drop policy if exists "Admins manage poll options" on poll_options;
create policy "Admins manage poll options" on poll_options for all to authenticated
  using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

grant select on polls, poll_options to anon, authenticated;
grant insert, update, delete on polls, poll_options to authenticated;

-- 2 to 5 options: never more than five, and at least two before it can open.
create or replace function poll_options_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from poll_options where poll_id = new.poll_id) >= 5 then
    raise exception 'A poll can have at most 5 options';
  end if;
  if exists (select 1 from polls where id = new.poll_id and status <> 'draft') then
    raise exception 'Options can only be added while the poll is a draft';
  end if;
  return new;
end $$;
drop trigger if exists poll_options_limit on poll_options;
create trigger poll_options_limit before insert on poll_options
  for each row execute function poll_options_limit();

create or replace function poll_options_locked() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from polls where id = old.poll_id and status <> 'draft') then
    raise exception 'Options cannot be changed once the poll has opened';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists poll_options_locked on poll_options;
create trigger poll_options_locked before update or delete on poll_options
  for each row execute function poll_options_locked();

create or replace function polls_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  if tg_op = 'UPDATE' and old.status = 'closed' and new.status <> 'closed' then
    raise exception 'A closed poll cannot be reopened';
  end if;
  if new.status in ('open', 'closed') then
    select count(*) into n from poll_options where poll_id = new.id;
    if n < 2 or n > 5 then
      raise exception 'A poll needs 2 to 5 options (this one has %)', n;
    end if;
  end if;
  if new.status = 'closed' then
    if new.follow_up is null or length(btrim(new.follow_up)) = 0 then
      raise exception 'A poll cannot be closed without the "what we''re doing about it" line';
    end if;
    if new.outcome_option_id is null
       or not exists (select 1 from poll_options where id = new.outcome_option_id and poll_id = new.id) then
      raise exception 'A closed poll needs an outcome that is one of its options';
    end if;
    if new.closed_at is null then new.closed_at := now(); end if;
  end if;
  return new;
end $$;
drop trigger if exists polls_guard on polls;
create trigger polls_guard before insert or update on polls
  for each row execute function polls_guard();

-- Signature for one email on one poll. Internal: not callable through the API.
create or replace function poll_signature(p_poll_id uuid, p_email text) returns text
language sql stable security definer set search_path = public, extensions as $$
  select encode(
    extensions.hmac(p_poll_id::text || ':' || lower(btrim(p_email)), (select secret from poll_secrets where id), 'sha256'),
    'hex')
$$;
revoke all on function poll_signature(uuid, text) from public, anon, authenticated;

create or replace function poll_email_hash(p_poll_id uuid, p_email text) returns text
language sql immutable as $$
  select encode(extensions.digest(p_poll_id::text || ':' || lower(btrim(p_email)), 'sha256'), 'hex')
$$;
revoke all on function poll_email_hash(uuid, text) from public, anon, authenticated;

-- 'scheduled' | 'open' | 'ended' (window over, not yet closed) | 'closed' | 'draft'
create or replace function poll_state(p polls) returns text
language sql stable as $$
  select case
    when p.status = 'closed' then 'closed'
    when p.status = 'draft' then 'draft'
    when now() < p.opens_at then 'scheduled'
    when now() >= p.closes_at then 'ended'
    else 'open'
  end
$$;

-- What the public page shows. Counts and the outcome appear only once closed.
create or replace function poll_public(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p polls;
  state text;
  total integer := 0;
  opts jsonb;
begin
  select * into p from polls where slug = p_slug and status in ('open', 'closed');
  if not found then return null; end if;
  state := poll_state(p);

  if state = 'closed' then
    select count(*) into total from poll_votes where poll_id = p.id;
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', o.id, 'label', o.label,
             'votes', (select count(*) from poll_votes v where v.option_id = o.id),
             'is_outcome', o.id = p.outcome_option_id) order by o.sort_order, o.created_at), '[]'::jsonb)
      into opts from poll_options o where o.poll_id = p.id;
  else
    select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label) order by o.sort_order, o.created_at), '[]'::jsonb)
      into opts from poll_options o where o.poll_id = p.id;
  end if;

  return jsonb_build_object(
    'slug', p.slug, 'question', p.question, 'state', state,
    'opens_at', p.opens_at, 'closes_at', p.closes_at,
    'options', opts,
    'total_votes', case when state = 'closed' then total end,
    'outcome', case when state = 'closed' then (select label from poll_options where id = p.outcome_option_id) end,
    'follow_up', case when state = 'closed' then p.follow_up end);
end $$;
grant execute on function poll_public(text) to anon, authenticated;

-- Opened from the emailed link: is this link good, and has it been used?
create or replace function poll_ballot(p_slug text, p_email text, p_sig text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p polls;
begin
  select * into p from polls where slug = p_slug and status in ('open', 'closed');
  if not found or p_email is null or p_sig is null or poll_signature(p.id, p_email) <> lower(p_sig) then
    return jsonb_build_object('valid', false);
  end if;
  return jsonb_build_object(
    'valid', true,
    'state', poll_state(p),
    'voted', exists (select 1 from poll_votes where poll_id = p.id and email_hash = poll_email_hash(p.id, p_email)));
end $$;
grant execute on function poll_ballot(text, text, text) to anon, authenticated;

-- Cast the vote. Returns 'voted' | 'already' | 'invalid' | 'not_open' | 'bad_option'.
create or replace function poll_cast_vote(p_slug text, p_email text, p_sig text, p_option_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  p polls;
begin
  select * into p from polls where slug = p_slug and status in ('open', 'closed');
  if not found or p_email is null or p_sig is null or poll_signature(p.id, p_email) <> lower(p_sig) then
    return 'invalid';
  end if;
  if exists (select 1 from poll_votes where poll_id = p.id and email_hash = poll_email_hash(p.id, p_email)) then
    return 'already';
  end if;
  if poll_state(p) <> 'open' then
    return 'not_open';
  end if;
  if not exists (select 1 from poll_options where id = p_option_id and poll_id = p.id) then
    return 'bad_option';
  end if;
  begin
    insert into poll_votes (poll_id, option_id, email_hash)
    values (p.id, p_option_id, poll_email_hash(p.id, p_email));
  exception when unique_violation then
    return 'already';
  end;
  return 'voted';
end $$;
grant execute on function poll_cast_vote(text, text, text, uuid) to anon, authenticated;

-- Admin: one signed link per early-access address, for the email send.
create or replace function poll_vote_links(p_poll_id uuid) returns table (email text, sig text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin(auth.uid()) then
    raise exception 'Admins only';
  end if;
  if not exists (select 1 from polls where id = p_poll_id) then
    raise exception 'No such poll';
  end if;
  return query
    select lower(btrim(f.email)), poll_signature(p_poll_id, f.email)
    from founders_list f
    order by f.created_at;
end $$;
revoke all on function poll_vote_links(uuid) from public, anon;
grant execute on function poll_vote_links(uuid) to authenticated;

-- Admin: live counts at any time.
create or replace function poll_admin_results(p_poll_id uuid) returns table (option_id uuid, label text, votes bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin(auth.uid()) then
    raise exception 'Admins only';
  end if;
  return query
    select o.id, o.label, (select count(*) from poll_votes v where v.option_id = o.id)
    from poll_options o where o.poll_id = p_poll_id
    order by o.sort_order, o.created_at;
end $$;
revoke all on function poll_admin_results(uuid) from public, anon;
grant execute on function poll_admin_results(uuid) to authenticated;

-- Admin: close a poll. The follow-up line is required. The outcome is the
-- option with the most votes; a tie (or no votes) has to be settled by hand.
create or replace function poll_close(p_poll_id uuid, p_follow_up text, p_outcome_option_id uuid default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  p polls;
  winner uuid := p_outcome_option_id;
  top bigint;
  ties integer;
begin
  if not is_admin(auth.uid()) then
    raise exception 'Admins only';
  end if;
  select * into p from polls where id = p_poll_id;
  if not found then raise exception 'No such poll'; end if;
  if p.status = 'closed' then raise exception 'This poll is already closed'; end if;
  if p.status = 'draft' then raise exception 'A draft poll cannot be closed'; end if;
  if p_follow_up is null or length(btrim(p_follow_up)) = 0 then
    raise exception 'Write the "what we''re doing about it" line before closing';
  end if;
  if position(E'\n' in btrim(p_follow_up)) > 0 then
    raise exception 'Keep "what we''re doing about it" to one line';
  end if;

  if winner is null then
    select max(c) into top from (
      select count(v.id) as c from poll_options o left join poll_votes v on v.option_id = o.id
      where o.poll_id = p.id group by o.id) t;
    select count(*) into ties from (
      select o.id from poll_options o left join poll_votes v on v.option_id = o.id
      where o.poll_id = p.id group by o.id having count(v.id) = top) t;
    if coalesce(top, 0) = 0 or ties <> 1 then
      raise exception 'No clear winner: choose the outcome';
    end if;
    select o.id into winner from poll_options o left join poll_votes v on v.option_id = o.id
      where o.poll_id = p.id group by o.id having count(v.id) = top;
  end if;

  update polls
    set status = 'closed', follow_up = btrim(p_follow_up), outcome_option_id = winner, closed_at = now()
    where id = p.id;
  return 'closed';
end $$;
revoke all on function poll_close(uuid, text, uuid) from public, anon;
grant execute on function poll_close(uuid, text, uuid) to authenticated;
