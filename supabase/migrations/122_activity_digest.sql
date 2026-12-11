-- Story 44: activity goes in one digest, not one email each.
--
-- Answers and comments on a plan are no longer emailed one by one. Once a
-- day, in the evening, the owner of a plan that had any gets one email for
-- that plan: "3 people are in, 1 can't. 2 new comments." A direct reply to
-- someone's comment may still be emailed at once, at most once an hour per
-- comment thread.
--
--   * activity_digest_sends: one row per plan per day a digest went out. The
--     unique (itinerary_id, local_date) makes "at most one a day" hold even if
--     the job runs twice. The next digest covers activity since window_end.
--   * activity_digest_items(): what each plan's digest would say right now.
--   * claim_comment_reply_email(): true at most once an hour per thread and
--     recipient.
--   * itinerary_invitations.updated_at now moves when an answer changes, so a
--     changed answer is counted on the day it changed.
--
-- Nothing existing is changed or removed by running this.

create table if not exists public.activity_digest_sends (
  id uuid primary key default gen_random_uuid(),
  itinerary_id uuid not null references public.itineraries(id) on delete cascade,
  user_id uuid not null,
  local_date date not null,
  window_start timestamptz not null,
  window_end timestamptz not null,
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (itinerary_id, local_date)
);
create index if not exists activity_digest_sends_plan_end on public.activity_digest_sends (itinerary_id, window_end desc);
alter table public.activity_digest_sends enable row level security;
revoke all on public.activity_digest_sends from public, anon, authenticated;

create table if not exists public.comment_reply_emails (
  id bigint generated always as identity primary key,
  thread_id uuid not null,
  recipient_id uuid not null,
  comment_id uuid not null,
  sent_at timestamptz not null default now()
);
create index if not exists comment_reply_emails_thread on public.comment_reply_emails (thread_id, recipient_id, sent_at desc);
alter table public.comment_reply_emails enable row level security;
revoke all on public.comment_reply_emails from public, anon, authenticated;

-- An answer that changes is activity on the day it changed.
create or replace function public.touch_invitation_answer()
returns trigger
language plpgsql
as $$
begin
  if new.status is distinct from old.status then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists itinerary_invitations_touch_answer on public.itinerary_invitations;
create trigger itinerary_invitations_touch_answer
  before update on public.itinerary_invitations
  for each row execute function public.touch_invitation_answer();

-- Each plan with answers or comments since its last digest (at most the last
-- day), with how many answers of each kind and how many new comments. The
-- owner's own answers and comments, and hidden comments, are not counted.
-- An answer counts once, as it stands now.
create or replace function public.activity_digest_items(p_until timestamptz default now())
returns table (
  itinerary_id uuid,
  owner_id uuid,
  title text,
  slug text,
  timezone text,
  window_start timestamptz,
  going integer,
  maybe integer,
  cant integer,
  comments integer
)
language sql
stable
security definer
set search_path = public
as $$
  with plans as (
    select i.id, i.user_id, i.title, i.slug, i.timezone,
           greatest(
             coalesce((select max(s.window_end) from activity_digest_sends s where s.itinerary_id = i.id), '-infinity'::timestamptz),
             p_until - interval '1 day'
           ) as since
    from itineraries i
    where i.user_id is not null
  ),
  happened as (
    select g.itinerary_id as plan_id,
           case g.response when 'going' then 'in' when 'maybe' then 'maybe' else 'cant' end as kind,
           g.updated_at as at, null::uuid as by_user
    from guest_rsvps g
    union all
    select v.itinerary_id,
           case v.status when 'accepted' then 'in' when 'tentative' then 'maybe' else 'cant' end,
           coalesce(v.updated_at, v.created_at), v.invitee_id
    from itinerary_invitations v
    where v.status in ('accepted', 'tentative', 'declined')
    union all
    select c.itinerary_id, 'comment', c.created_at, c.user_id
    from comments c
    where c.hidden_at is null
  )
  select p.id, p.user_id, p.title, p.slug, p.timezone, p.since,
         count(*) filter (where h.kind = 'in')::integer,
         count(*) filter (where h.kind = 'maybe')::integer,
         count(*) filter (where h.kind = 'cant')::integer,
         count(*) filter (where h.kind = 'comment')::integer
  from plans p
  join happened h on h.plan_id = p.id
  where h.at > p.since
    and h.at <= p_until
    and h.by_user is distinct from p.user_id
  group by p.id, p.user_id, p.title, p.slug, p.timezone, p.since;
$$;
revoke all on function public.activity_digest_items(timestamptz) from public, anon, authenticated;

-- Takes the day's digest for a plan. False when one already went out that
-- day, so a second run sends nothing.
create or replace function public.claim_activity_digest(
  p_itinerary_id uuid,
  p_user_id uuid,
  p_local_date date,
  p_window_start timestamptz,
  p_window_end timestamptz,
  p_summary jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into activity_digest_sends (itinerary_id, user_id, local_date, window_start, window_end, summary)
  values (p_itinerary_id, p_user_id, p_local_date, p_window_start, p_window_end, coalesce(p_summary, '{}'::jsonb))
  on conflict (itinerary_id, local_date) do nothing
  returning id into v_id;
  return v_id is not null;
end;
$$;
revoke all on function public.claim_activity_digest(uuid, uuid, date, timestamptz, timestamptz, jsonb) from public, anon, authenticated;

-- Gives back a day's digest whose email could not be sent, so the next run
-- covers the same activity.
create or replace function public.release_activity_digest(p_itinerary_id uuid, p_local_date date)
returns void
language sql
security definer
set search_path = public
as $$
  delete from activity_digest_sends where itinerary_id = p_itinerary_id and local_date = p_local_date;
$$;
revoke all on function public.release_activity_digest(uuid, date) from public, anon, authenticated;

-- True, and recorded, when no reply email went to this person for this
-- comment thread in the last hour.
create or replace function public.claim_comment_reply_email(p_thread_id uuid, p_recipient_id uuid, p_comment_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_thread_id::text || ':' || p_recipient_id::text, 44));
  if exists (
    select 1 from comment_reply_emails
    where thread_id = p_thread_id and recipient_id = p_recipient_id and sent_at > now() - interval '1 hour'
  ) then
    return false;
  end if;
  insert into comment_reply_emails (thread_id, recipient_id, comment_id) values (p_thread_id, p_recipient_id, p_comment_id);
  return true;
end;
$$;
revoke all on function public.claim_comment_reply_email(uuid, uuid, uuid) from public, anon, authenticated;
