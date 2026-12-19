-- Story 109: nobody can read a private message they weren't sent.
--
-- Found on 2026-12-16 in the launch audit. Three gaps, live since 058:
--
-- 1. conversation_participants let any signed-in person insert any row
--    (WITH CHECK only auth.uid() IS NOT NULL). Anyone could add themselves to
--    someone else's conversation, and from then on the messages SELECT policy
--    showed them every message in it.
-- 2. get_user_conversation_ids(uid) is SECURITY DEFINER and returned the
--    conversation ids of whatever uid it was given, to anyone who called it
--    (anon included). That is how you'd find a conversation to join.
-- 3. The messages UPDATE policy let any participant change any column of any
--    message in the conversation, including what the other person wrote.
--
-- The fix:
-- 1. start_conversation(p_other) is now the only way to start a conversation.
--    It adds the caller and one other real person, and returns the existing
--    conversation if the two already have one. The browser can no longer
--    insert into conversation_participants or conversations directly.
-- 2. get_user_conversation_ids() only answers for the caller's own id. The
--    RLS policies always pass auth.uid(), so they work exactly as before.
-- 3. A participant can still mark a message read, and change nothing else.
--
-- Needs 058 first. Nothing is deleted. Apply this before the app change in
-- the same pull request goes live: the app now calls start_conversation().

-- 1. Starting a conversation ------------------------------------------------

create or replace function public.start_conversation(p_other uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
begin
  if v_me is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if p_other is null or p_other = v_me then
    raise exception 'pick someone else' using errcode = '22023';
  end if;
  if not exists (select 1 from profiles where id = p_other) then
    raise exception 'no such person' using errcode = '22023';
  end if;

  -- One conversation per pair: reuse it if it exists.
  select a.conversation_id into v_id
  from conversation_participants a
  join conversation_participants b
    on b.conversation_id = a.conversation_id and b.user_id = p_other
  where a.user_id = v_me
  limit 1;
  if v_id is not null then
    return v_id;
  end if;

  insert into conversations default values returning id into v_id;
  insert into conversation_participants (conversation_id, user_id)
  values (v_id, v_me), (v_id, p_other);
  return v_id;
end;
$$;

revoke all on function public.start_conversation(uuid) from public, anon;
grant execute on function public.start_conversation(uuid) to authenticated;

drop policy if exists "Authenticated users can add participants" on public.conversation_participants;
revoke insert, update, delete, truncate on public.conversation_participants from anon, authenticated;

drop policy if exists "Authenticated users can create conversations" on public.conversations;
revoke insert, truncate on public.conversations from anon, authenticated;

-- 2. Conversation ids only for yourself -------------------------------------

create or replace function public.get_user_conversation_ids(uid uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select conversation_id
  from conversation_participants
  where user_id = uid
    and uid = auth.uid();
$$;

revoke all on function public.get_user_conversation_ids(uuid) from public, anon;
grant execute on function public.get_user_conversation_ids(uuid) to authenticated;

-- 3. Messages: mark read, nothing else --------------------------------------

revoke update, truncate on public.messages from anon, authenticated;
grant update (is_read) on public.messages to authenticated;
