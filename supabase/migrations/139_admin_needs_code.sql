-- 139: an admin counts as one only after entering their two-step code.
--
-- The site asks for the code before admin opens (proxy.ts), but a stolen
-- password could still talk to the database directly. From here is_admin()
-- says no to the caller's own account until their session is "aal2", which
-- Supabase sets once a code has been entered. Asking about someone else, and
-- the server's own service key, work as before.
--
-- RUN LAST: only after the code step is live and the admin has set it up.
-- Before that, the admin pages would open empty.
--
-- To undo: supabase/rollbacks/139_admin_needs_code.sql

create or replace function public.is_admin(user_uuid uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from profiles
    where id = user_uuid and (is_admin = true or role = 'admin')
  )
  and (user_uuid is distinct from auth.uid() or coalesce(auth.jwt() ->> 'aal', '') = 'aal2');
$$;

create or replace function public.is_current_user_admin()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$ select auth.uid() is not null and public.is_admin(auth.uid()); $$;

create or replace function public.plan_viewer_is_admin()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$ select auth.uid() is not null and public.is_admin(auth.uid()); $$;

create or replace function public.trip_extra_visible(p_itinerary_id uuid, p_section text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(trip_extras_role(p_itinerary_id) in ('owner', 'group'), false)
  or public.is_admin(auth.uid());
$$;

create or replace function public.guard_itinerary_is_featured()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  previous boolean := case when tg_op = 'UPDATE' then old.is_featured else false end;
begin
  if new.is_public is not true then
    new.is_featured := false;
    return new;
  end if;

  if new.is_featured is not distinct from previous then
    return new;
  end if;

  if auth.role() is null or auth.role() = 'service_role' or public.is_admin(auth.uid()) then
    return new;
  end if;

  new.is_featured := previous;
  return new;
end;
$$;

-- These rules read the admin flag themselves. They now ask is_admin().
alter policy "Admins can read audit logs" on public.admin_audit_logs using (public.is_admin(auth.uid()));
alter policy "Admins can delete any comment" on public.comments using (auth.uid() = user_id or public.is_admin(auth.uid()));
alter policy "Admins can update error logs" on public.error_logs using (public.is_admin(auth.uid()));
alter policy "Admins can view error logs" on public.error_logs using (public.is_admin(auth.uid()));
alter policy "Admins can read founders list" on public.founders_list using (public.is_admin(auth.uid()));
alter policy "Admins manage issues" on public.issues using (public.is_admin(auth.uid())) with check (public.is_admin(auth.uid()));
alter policy "Admins can delete any itinerary" on public.itineraries using (auth.uid() = user_id or public.is_admin(auth.uid()));
alter policy "Admins can update any itinerary" on public.itineraries using (public.is_admin(auth.uid()));
alter policy "Admins can update reports" on public.itinerary_reports using (public.is_admin(auth.uid()));
alter policy "Admins can view all reports" on public.itinerary_reports using (public.is_admin(auth.uid()));
alter policy "Admins manage journal posts" on public.journal_posts using (public.is_admin(auth.uid())) with check (public.is_admin(auth.uid()));
alter policy "Admins can view all login events" on public.login_events using (public.is_admin(auth.uid()));
alter policy "Admins can delete any notification" on public.notifications using (auth.uid() = user_id or public.is_admin(auth.uid()));
alter policy "Admins can delete any profile" on public.profiles using (public.is_admin(auth.uid()));
alter policy "Admins can update any profile" on public.profiles using (public.is_admin(auth.uid()));
alter policy "Admins can delete any saved item" on public.saved_itineraries using (auth.uid() = user_id or public.is_admin(auth.uid()));
alter policy "Admins can delete any interaction" on public.user_interactions using (auth.uid() = user_id or public.is_admin(auth.uid()));
alter policy "Admins can update user reports" on public.user_reports using (public.is_admin(auth.uid()));
alter policy "Admins can view all user reports" on public.user_reports using (public.is_admin(auth.uid()));
