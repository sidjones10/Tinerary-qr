-- Story 117: the plan that's been sitting there, shown once on its owner's home.
--
-- A draft or plan is sitting when, 48 hours after its last edit and after its
-- owner last opened it, something is still missing:
--   'stops'   a draft with no stops
--   'date'    a draft with stops and no date (a made plan with no date is
--             marked "date to be decided", which counts as having one)
--   'people'  stops and a date, and nobody on it
-- Never one that is over, a stolen copy, or one made with "just save it".
-- A plan's card goes away for good a week after it was first shown.
--
-- One new table and three functions. Nothing existing is changed or deleted.
-- The site works without this; the card just never shows until it is applied.

create table if not exists public.plan_sitting (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid unique references public.drafts(id) on delete cascade,
  itinerary_id uuid unique references public.itineraries(id) on delete cascade,
  -- When its owner last opened it.
  opened_at timestamptz,
  -- Made with "just save it": having nobody on it is on purpose.
  just_saved boolean not null default false,
  -- When its card was first on home.
  first_shown_at timestamptz,
  constraint plan_sitting_one check (num_nonnulls(draft_id, itinerary_id) = 1)
);

-- Read and written only through the functions below.
alter table public.plan_sitting enable row level security;
revoke all on public.plan_sitting from anon, authenticated;

-- The owner opened their draft or plan. Anyone else's visit is ignored.
create or replace function public.note_plan_opened(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return;
  end if;
  if exists (select 1 from drafts d where d.id = p_id and d.user_id = auth.uid()) then
    insert into plan_sitting (draft_id, opened_at) values (p_id, now())
    on conflict (draft_id) do update set opened_at = excluded.opened_at;
  elsif exists (select 1 from itineraries i where i.id = p_id and i.user_id = auth.uid()) then
    insert into plan_sitting (itinerary_id, opened_at) values (p_id, now())
    on conflict (itinerary_id) do update set opened_at = excluded.opened_at;
  end if;
end;
$$;

-- "just save it" was how this plan was made.
create or replace function public.note_just_saved(p_itinerary_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from itineraries i where i.id = p_itinerary_id and i.user_id = auth.uid()) then
    insert into plan_sitting (itinerary_id, just_saved, opened_at) values (p_itinerary_id, true, now())
    on conflict (itinerary_id) do update set just_saved = true;
  end if;
end;
$$;

-- The one plan to show the signed-in person: the one left longest. Notes when
-- it was first shown.
create or replace function public.my_sitting_plan()
returns table (id uuid, source text, slug text, title text, kind text, missing text)
language plpgsql
security definer
set search_path = public
as $$
declare
  found_plan record;
begin
  if auth.uid() is null then
    return;
  end if;

  select * into found_plan from (
    select d.id, 'draft'::text as source, null::text as slug, btrim(d.title) as title,
      case when d.type = 'trip' then 'trip' else 'event' end as kind,
      case
        when s.stops = 0 then 'stops'
        when nullif(d.start_date::text, '') is null then 'date'
        else 'people'
      end as missing,
      d.updated_at as edited_at
    from drafts d
    cross join lateral (
      select count(*) as stops
      from jsonb_array_elements(case when jsonb_typeof(to_jsonb(d.activities)) = 'array' then to_jsonb(d.activities) else '[]'::jsonb end) a
      where btrim(coalesce(a->>'title', '')) <> ''
    ) s
    left join plan_sitting p on p.draft_id = d.id
    where d.user_id = auth.uid()
      and d.is_published is not true
      and btrim(coalesce(d.title, '')) <> ''
      and d.updated_at < now() - interval '48 hours'
      and (p.opened_at is null or p.opened_at < now() - interval '48 hours')
      and (p.first_shown_at is null or p.first_shown_at > now() - interval '7 days')
      and (nullif(d.start_date::text, '') is null
        or left(coalesce(nullif(d.end_date::text, ''), d.start_date::text), 10) >= current_date::text)
    union all
    select i.id, 'plan', i.slug, btrim(i.title), case when i.kind = 'event' then 'event' else 'trip' end, 'people', i.updated_at
    from itineraries i
    left join plan_sitting p on p.itinerary_id = i.id
    where i.user_id = auth.uid()
      and i.stolen_from_id is null
      and not coalesce(p.just_saved, false)
      and i.updated_at < now() - interval '48 hours'
      and (p.opened_at is null or p.opened_at < now() - interval '48 hours')
      and (p.first_shown_at is null or p.first_shown_at > now() - interval '7 days')
      and (coalesce(i.date_tbd, false) or i.start_date is null
        or left(coalesce(i.end_date, i.start_date)::text, 10) >= current_date::text)
      and not exists (select 1 from itinerary_invitations v where v.itinerary_id = i.id)
      and not exists (select 1 from pending_invitations v where v.itinerary_id = i.id)
      and not exists (select 1 from guest_rsvps g where g.itinerary_id = i.id)
      and not exists (select 1 from itinerary_attendees a where a.itinerary_id = i.id and a.user_id <> i.user_id)
  ) sitting
  order by sitting.edited_at, sitting.id
  limit 1;

  if not found then
    return;
  end if;

  if found_plan.source = 'draft' then
    insert into plan_sitting (draft_id, first_shown_at) values (found_plan.id, now())
    on conflict (draft_id) do update set first_shown_at = coalesce(plan_sitting.first_shown_at, excluded.first_shown_at);
  else
    insert into plan_sitting (itinerary_id, first_shown_at) values (found_plan.id, now())
    on conflict (itinerary_id) do update set first_shown_at = coalesce(plan_sitting.first_shown_at, excluded.first_shown_at);
  end if;

  return query select found_plan.id, found_plan.source, found_plan.slug, found_plan.title, found_plan.kind, found_plan.missing;
end;
$$;

revoke all on function public.note_plan_opened(uuid) from public, anon;
revoke all on function public.note_just_saved(uuid) from public, anon;
revoke all on function public.my_sitting_plan() from public, anon;
grant execute on function public.note_plan_opened(uuid) to authenticated;
grant execute on function public.note_just_saved(uuid) to authenticated;
grant execute on function public.my_sitting_plan() to authenticated;
