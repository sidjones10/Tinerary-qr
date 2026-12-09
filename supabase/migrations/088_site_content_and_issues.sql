-- Story 18: editable site copy, glossary and journal issue numbers.
--
-- site_content holds short pieces of copy keyed by where they appear, so they
-- can be edited without a deploy:
--   home.why_tinerary                 the homepage "Why Tinerary" section
--   about.auteur / .season / .issue   the one-paragraph explainers on /about
create table if not exists site_content (
  key text primary key check (key ~ '^[a-z0-9_.]+$'),
  title text not null,
  body text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles(id) on delete set null
);

alter table site_content enable row level security;

drop policy if exists "Anyone can read site content" on site_content;
create policy "Anyone can read site content" on site_content for select to anon, authenticated using (true);
drop policy if exists "Admins manage site content" on site_content;
create policy "Admins manage site content" on site_content for all to authenticated
  using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

grant select on site_content to anon, authenticated;
grant insert, update on site_content to authenticated;

insert into site_content (key, title, body) values
  ('home.why_tinerary', 'Why Tinerary',
   'The plan never made it out of the group chat. You booked the flight. You booked the room. Then you landed and nobody knew what to do. Tinerary is for that part. Steal a trip from someone who''s already been, and show up with a plan.'),
  ('about.auteur', 'Auteur',
   'An auteur is a traveller we invite to publish an itinerary in their own voice: where they went, in what order, and why. Auteurs are hand-picked, and theirs are the trips you can steal.'),
  ('about.season', 'Season',
   'A season is a dated release: a set of auteurs and their itineraries that come out together. Each season has a number and a release date, and past seasons stay in the archive.'),
  ('about.issue', 'Issue',
   'An issue is a numbered entry in the Journal. Issues are numbered in the order they are published, so Issue 1 is the first thing we ran.')
on conflict (key) do nothing;

-- Journal entries carry their issue number as data. It is assigned the first
-- time an entry is published (the next number after the highest in use) and
-- can be set by hand before that.
alter table journal_posts add column if not exists issue_number integer;
do $$ begin
  alter table journal_posts add constraint journal_posts_issue_number_positive check (issue_number > 0);
exception when duplicate_object then null; end $$;
create unique index if not exists journal_posts_issue_number_key on journal_posts(issue_number) where issue_number is not null;

-- Number anything already published, oldest first.
with numbered as (
  select id, row_number() over (order by published_at nulls last, created_at) as n
  from journal_posts
  where is_published and issue_number is null
), base as (
  select coalesce(max(issue_number), 0) as top from journal_posts
)
update journal_posts j set issue_number = base.top + numbered.n
from numbered, base where j.id = numbered.id;

create or replace function journal_assign_issue_number() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_published and new.issue_number is null then
    perform pg_advisory_xact_lock(hashtext('journal_issue_number'));
    select coalesce(max(issue_number), 0) + 1 into new.issue_number from journal_posts;
  end if;
  return new;
end $$;

drop trigger if exists journal_assign_issue_number on journal_posts;
create trigger journal_assign_issue_number before insert or update on journal_posts
  for each row execute function journal_assign_issue_number();
