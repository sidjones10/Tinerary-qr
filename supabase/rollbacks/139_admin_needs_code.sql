-- Undoes 139: an admin counts as one again without entering a code.
-- Every rule and function 139 changed asks is_admin(), so this one is enough.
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
  );
$$;
