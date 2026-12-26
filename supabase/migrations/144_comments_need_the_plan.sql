-- Story 118, brought forward: only people on the plan can post in its chat.
--
-- The site posts through trip_comment_add(), which already checks this. The
-- table itself only checked that you post as yourself, so any signed-in person
-- calling the database directly could comment on any plan.
--
-- After this, writing to the table follows the same rule as the site: the
-- owner, a co-host, or someone on the plan (story 91's plan_role). A comment's
-- words can be edited by whoever wrote it, and nothing else about it can: it
-- stays on its plan, under its author. No comment is changed or deleted.

drop policy if exists "Authenticated users can create comments" on public.comments;
drop policy if exists "Owner and attendees can create comments" on public.comments;
drop policy if exists "People on the plan can comment" on public.comments;
create policy "People on the plan can comment" on public.comments
  for insert to authenticated
  with check (
    auth.uid() = user_id
    and coalesce(trip_extras_role(itinerary_id) in ('owner', 'group'), false)
  );

revoke insert, update on public.comments from anon;
revoke update on public.comments from authenticated;
grant update (content, is_edited, edited_at, updated_at) on public.comments to authenticated;
