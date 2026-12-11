-- 117: the audit log records what admins do (story 79)
-- ============================================================================
--
-- 1. Entries outlive the people who wrote them, and can never be changed.
--    actor_id kept a foreign key to auth.users "on delete set null" while also
--    being NOT NULL, so deleting an admin who had ever done anything failed.
--    The key goes; actor_id stays a plain, required uuid. A trigger then
--    refuses UPDATE, DELETE and TRUNCATE on admin_audit_logs for everyone,
--    service role included. Nothing is deleted by this migration.
--
-- 2. Changes an admin makes with their own session are written down by the
--    database. The admin pages still update profiles, itineraries and
--    site_content straight from the browser (allowed by the "Admins can
--    update/delete any ..." policies). A browser can skip a logging call; it
--    can't skip a trigger. audit_admin_change() runs after each such write
--    and, when auth.uid() is an admin who does not own the row, records who,
--    what, the target and the before/after of the columns that changed.
--    Writes through the service-role client (admin API routes) have no
--    auth.uid() and are skipped here: those routes log through
--    lib/admin-audit.ts, so nothing is recorded twice.
--
-- Safe to run more than once.

-- 1. ------------------------------------------------------------------------
alter table public.admin_audit_logs drop constraint if exists admin_audit_logs_actor_id_fkey;

create or replace function public.admin_audit_logs_append_only()
returns trigger
language plpgsql
as $$
begin
  raise exception 'admin audit log entries cannot be changed or removed'
    using errcode = '42501';
end;
$$;

drop trigger if exists trg_admin_audit_logs_append_only on public.admin_audit_logs;
create trigger trg_admin_audit_logs_append_only
  before update or delete on public.admin_audit_logs
  for each row execute function public.admin_audit_logs_append_only();

drop trigger if exists trg_admin_audit_logs_no_truncate on public.admin_audit_logs;
create trigger trg_admin_audit_logs_no_truncate
  before truncate on public.admin_audit_logs
  for each statement execute function public.admin_audit_logs_append_only();

-- 2. ------------------------------------------------------------------------
create or replace function public.audit_admin_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  old_j jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  new_j jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  row_j jsonb := coalesce(new_j, old_j);
  owner_id text;
  target_id text;
  target_type text;
  target_label text;
  act text;
  before_j jsonb := '{}'::jsonb;
  after_j jsonb := '{}'::jsonb;
  k text;
  -- Bookkeeping that changes on its own; not an admin's edit.
  noise text[] := array['updated_at', 'updated_by', 'followers_count', 'following_count',
                        'photo_count', 'last_reminder_sent', 'last_marketing_email_sent'];
  -- Recorded as changed, never with the value.
  secret text[] := array['email', 'phone', 'date_of_birth', 'parental_email', 'link_token'];
begin
  if actor is null or not public.is_admin(actor) then
    return null;
  end if;

  if tg_table_name = 'profiles' then
    owner_id := row_j->>'id';
    target_id := owner_id;
    target_type := 'user';
    target_label := coalesce(nullif(row_j->>'username', ''), nullif(row_j->>'name', ''));
  elsif tg_table_name = 'itineraries' then
    owner_id := row_j->>'user_id';
    target_id := row_j->>'id';
    target_type := 'trip';
    target_label := row_j->>'title';
  else -- site_content
    owner_id := null;
    target_id := row_j->>'key';
    target_type := 'settings';
    target_label := coalesce(nullif(row_j->>'title', ''), row_j->>'key');
  end if;

  -- An admin editing their own profile or their own plan is not acting as an admin.
  if owner_id is not null and owner_id = actor::text then
    return null;
  end if;

  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(new_j) loop
      if k = any(noise) or (old_j->k) is not distinct from (new_j->k) then
        continue;
      end if;
      if k = any(secret) then
        before_j := before_j || jsonb_build_object(k, '(hidden)');
        after_j := after_j || jsonb_build_object(k, '(changed)');
      else
        before_j := before_j || jsonb_build_object(k, old_j->k);
        after_j := after_j || jsonb_build_object(k, new_j->k);
      end if;
    end loop;
    if before_j = '{}'::jsonb then
      return null;
    end if;
  elsif tg_op = 'DELETE' then
    if tg_table_name = 'profiles' then
      before_j := jsonb_build_object('name', old_j->'name', 'username', old_j->'username');
    elsif tg_table_name = 'itineraries' then
      before_j := jsonb_build_object('title', old_j->'title', 'is_public', old_j->'is_public',
                                     'start_date', old_j->'start_date', 'user_id', old_j->'user_id');
    else
      before_j := jsonb_build_object('title', old_j->'title', 'body', old_j->'body');
    end if;
    after_j := null;
  else -- INSERT
    if tg_table_name <> 'site_content' then
      return null;
    end if;
    before_j := null;
    after_j := jsonb_build_object('title', new_j->'title', 'body', new_j->'body');
  end if;

  if tg_table_name = 'profiles' then
    act := case
      when tg_op = 'DELETE' then 'user_deleted'
      when before_j ? 'is_admin' or before_j ? 'role' then
        case when coalesce((new_j->>'is_admin')::boolean, false) or new_j->>'role' = 'admin'
             then 'admin_granted' else 'admin_removed' end
      when before_j ? 'is_suspended' then
        case when coalesce((new_j->>'is_suspended')::boolean, false)
             then 'user_suspended' else 'user_unsuspended' end
      else 'user_edited'
    end;
  elsif tg_table_name = 'itineraries' then
    act := case
      when tg_op = 'DELETE' then 'trip_deleted'
      when before_j ? 'show_on_discover' then
        case when coalesce((new_j->>'show_on_discover')::boolean, true)
             then 'trip_unhidden_from_discover' else 'trip_hidden_from_discover' end
      when before_j ? 'is_featured' then
        case when coalesce((new_j->>'is_featured')::boolean, false)
             then 'trip_featured' else 'trip_unfeatured' end
      when before_j ? 'is_public' then
        case when coalesce((new_j->>'is_public')::boolean, false)
             then 'trip_made_public' else 'trip_made_private' end
      else 'trip_edited'
    end;
  else
    act := 'settings_changed';
  end if;

  insert into public.admin_audit_logs (actor_id, action, target_id, metadata)
  values (
    actor,
    act,
    target_id,
    jsonb_build_object('target_type', target_type, 'source', 'database')
      || case when target_label is not null then jsonb_build_object('target_label', target_label) else '{}'::jsonb end
      || case when before_j is not null then jsonb_build_object('before', before_j) else '{}'::jsonb end
      || case when after_j is not null then jsonb_build_object('after', after_j) else '{}'::jsonb end
  );
  return null;
end;
$$;

revoke all on function public.audit_admin_change() from public;

drop trigger if exists trg_audit_admin_change on public.profiles;
create trigger trg_audit_admin_change
  after update or delete on public.profiles
  for each row execute function public.audit_admin_change();

drop trigger if exists trg_audit_admin_change on public.itineraries;
create trigger trg_audit_admin_change
  after update or delete on public.itineraries
  for each row execute function public.audit_admin_change();

drop trigger if exists trg_audit_admin_change on public.site_content;
create trigger trg_audit_admin_change
  after insert or update or delete on public.site_content
  for each row execute function public.audit_admin_change();
