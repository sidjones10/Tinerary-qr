-- Story 115: one saved answer to "do you want marketing emails?".
--
-- Until now two switches disagreed: marketing_consent (false for nearly
-- everyone, the only one sending checks) and marketing_emails_enabled (true
-- for everyone, read by nothing). Neither can tell "no" from "never asked".
--
--   profiles.marketing_choice          'yes' | 'no' | 'not asked'
--   profiles.marketing_choice_at       when they answered
--   profiles.marketing_choice_version  which terms they answered under
--   profiles.marketing_asked_at        when the one-question email went out
--
-- Nothing is deleted. The two old columns stay; marketing_consent is kept in
-- step, so code from before this migration goes on working.
--
-- Also here: the full sign-up page asked for a date of birth, agreement to the
-- terms and a marketing answer, then tried to save them before the person was
-- signed in, so they were refused and lost. handle_new_user() now saves them.
--
-- Safe to run before the code that uses it is live.

alter table public.profiles
  add column if not exists marketing_choice text not null default 'not asked',
  add column if not exists marketing_choice_at timestamptz,
  add column if not exists marketing_choice_version text,
  add column if not exists marketing_asked_at timestamptz;

alter table public.profiles drop constraint if exists profiles_marketing_choice_check;
alter table public.profiles add constraint profiles_marketing_choice_check
  check (marketing_choice in ('yes', 'no', 'not asked'));

-- Only an answer on record counts. A yes also needs marketing to be on today.
with latest as (
  select distinct on (user_id) user_id, consent_given, consent_version, created_at
  from public.consent_records
  where consent_type = 'marketing'
  order by user_id, created_at desc
)
update public.profiles p
   set marketing_choice = case when l.consent_given and p.marketing_consent then 'yes' else 'no' end,
       marketing_choice_at = l.created_at,
       marketing_choice_version = l.consent_version
  from latest l
 where l.user_id = p.id;

-- The new and old columns never disagree, whoever writes. A browser cannot
-- write the new ones itself: answers go through set_my_marketing_choice(),
-- which also keeps the record.
create or replace function public.sync_marketing_choice()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated') then
    new.marketing_choice := old.marketing_choice;
    new.marketing_choice_at := old.marketing_choice_at;
    new.marketing_choice_version := old.marketing_choice_version;
    new.marketing_asked_at := old.marketing_asked_at;
  end if;

  if new.marketing_choice is distinct from old.marketing_choice then
    new.marketing_consent := (new.marketing_choice = 'yes');
  elsif new.marketing_consent is distinct from old.marketing_consent then
    new.marketing_choice := case when new.marketing_consent then 'yes' else 'no' end;
    new.marketing_choice_at := now();
    new.marketing_choice_version := null;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_marketing_choice on public.profiles;
create trigger sync_marketing_choice before update on public.profiles
  for each row execute function public.sync_marketing_choice();

-- Save an answer and keep the record, together. The site's server calls this
-- for the email's buttons and for unsubscribing.
create or replace function public.set_marketing_choice(p_user_id uuid, p_choice text, p_version text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_choice is null or p_choice not in ('yes', 'no') then
    raise exception 'the answer is yes or no' using errcode = '22023';
  end if;
  update profiles
     set marketing_choice = p_choice, marketing_choice_at = now(), marketing_choice_version = p_version
   where id = p_user_id;
  if not found then
    return false;
  end if;
  insert into consent_records (user_id, consent_type, consent_version, consent_given)
  values (p_user_id, 'marketing', coalesce(p_version, 'unknown'), p_choice = 'yes');
  return true;
end;
$$;
revoke all on function public.set_marketing_choice(uuid, text, text) from public, anon, authenticated;
grant execute on function public.set_marketing_choice(uuid, text, text) to service_role;

-- The same, for the person signed in (settings).
create or replace function public.set_my_marketing_choice(p_choice text, p_version text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  return set_marketing_choice(auth.uid(), p_choice, p_version);
end;
$$;
revoke all on function public.set_my_marketing_choice(text, text) from public, anon;
grant execute on function public.set_my_marketing_choice(text, text) to authenticated;

create or replace function public.my_marketing_choice()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select marketing_choice from profiles where id = auth.uid();
$$;
revoke all on function public.my_marketing_choice() from public, anon;
grant execute on function public.my_marketing_choice() to authenticated;

-- Who a marketing email can go to, by answer. Only addresses their owner has
-- confirmed: anyone can type someone else's. 'not asked' is for the one
-- question, so it leaves out anyone already asked, admins and test accounts.
-- The site still takes out suppressed addresses.
create or replace function public.marketing_recipients(p_choice text)
returns table (id uuid, email text, name text, username text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.email::text, p.name::text, p.username::text
  from profiles p
  join auth.users u on u.id = p.id
  where p.marketing_choice = p_choice
    and p.email is not null
    and p.account_deleted_at is null
    and p.deletion_scheduled_for is null
    and u.email_confirmed_at is not null
    and coalesce(u.raw_app_meta_data->>'email_unverified', '') <> 'true'
    and (p_choice <> 'not asked' or (p.marketing_asked_at is null and not is_excluded_account(p.id)))
  order by p.created_at, p.id;
$$;
revoke all on function public.marketing_recipients(text) from public, anon, authenticated;
grant execute on function public.marketing_recipients(text) to service_role;

-- handle_new_user() as in 113, plus what the full sign-up page asked for.
-- A problem with those answers never stops the account being made.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_name text := nullif(btrim(new.raw_user_meta_data->>'name'), '');
  v_username text := nullif(btrim(new.raw_user_meta_data->>'username'), '');
  v_version text;
begin
  if public.is_from_email(v_name, new.email) then
    v_name := null;
  end if;
  if public.is_from_email(v_username, new.email)
     or exists (select 1 from public.profiles where username = v_username) then
    v_username := null;
  end if;

  insert into public.profiles (id, email, name, username, created_at, updated_at)
  values (new.id, new.email, v_name, v_username, now(), now())
  on conflict (id) do nothing;

  if v_meta->>'signup' = 'form' then
    begin
      v_version := left(coalesce(nullif(v_meta->>'legal_version', ''), 'unknown'), 20);
      update public.profiles
         set date_of_birth = (v_meta->>'date_of_birth')::date,
             tos_accepted_at = now(), tos_version = v_version,
             privacy_policy_accepted_at = now(), privacy_policy_version = v_version,
             data_processing_consent = true
       where id = new.id;
      insert into public.consent_records (user_id, consent_type, consent_version, consent_given)
      values (new.id, 'tos', v_version, true),
             (new.id, 'privacy_policy', v_version, true),
             (new.id, 'data_processing', v_version, true);
      -- They saw the box: ticked is a yes, left empty is a no.
      perform public.set_marketing_choice(new.id, case when v_meta->>'marketing' = 'yes' then 'yes' else 'no' end, v_version);
    exception when others then
      raise warning 'sign-up answers not saved for %: %', new.id, sqlerrm;
    end;
  end if;
  return new;
end;
$$;
