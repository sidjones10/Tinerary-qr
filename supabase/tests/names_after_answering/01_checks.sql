-- Story 69: who is given first names by trip_whos_in(). Raises on the first wrong answer.
insert into itineraries (id, user_id, title) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a1', 'drinks'),
  ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-0000000000a1', 'ask first');
update itineraries set ask_before_details = true where id = '00000000-0000-4000-8000-000000000002';
insert into trip_addresses values
  ('00000000-0000-4000-8000-000000000001', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'share'),
  ('00000000-0000-4000-8000-000000000001', 'drinks', 'readable'),
  ('00000000-0000-4000-8000-000000000002', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'share');
insert into profiles values
  ('00000000-0000-4000-8000-0000000000b1', 'Ines Park', 'ines'),
  ('00000000-0000-4000-8000-0000000000b2', 'Omar Diaz', 'omar'),
  ('00000000-0000-4000-8000-0000000000b3', 'Lena Wu', 'lena');
-- Accounts the owner added: Ines is in, Omar hasn't answered, Lena can't.
insert into itinerary_invitations (itinerary_id, invitee_id, status, joined_via) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000b1', 'accepted', 'owner'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000b2', 'pending', 'owner'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000b3', 'declined', 'owner');
-- Guests who answered holding the share link.
insert into guest_rsvps (itinerary_id, guest_token, first_name, response, joined_via, held) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000c1', 'Maya', 'going', 'share_link', false),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000c2', 'Dev', 'maybe', 'share_link', false),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000c3', 'Mo', 'no', 'share_link', false),
  ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-0000000000c1', 'Maya', 'going', 'share_link', false),
  ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-0000000000c4', 'Waiting', 'going', 'share_link', true);

create or replace function pg_temp.seen(p_trip int, p_uid text, p_guest text, p_share text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('test.uid', coalesce(p_uid, ''), true);
  select coalesce(string_agg(n, ',' order by n collate "C"), '') || ' /' || count(*)
    into v
  from (select case when first_name = '' then '_' else first_name end as n from trip_whos_in(('00000000-0000-4000-8000-00000000000' || p_trip)::uuid, p_guest::uuid, p_share)) x;
  return v;
end $$;

do $$
declare
  share constant text := 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  b constant text := '00000000-0000-4000-8000-0000000000b';
  c constant text := '00000000-0000-4000-8000-0000000000c';
  r text;
begin
  -- The readable address, no link: nothing at all.
  r := pg_temp.seen(1, null, null, null);
  if r <> ' /0' then raise exception 'a stranger without the link should get nothing, got %', r; end if;
  r := pg_temp.seen(1, null, null, 'drinks');
  if r <> ' /0' then raise exception 'the readable address is not the share link, got %', r; end if;

  -- Holding the share link, not answered: every answer, no names.
  r := pg_temp.seen(1, null, null, share);
  if r <> '_,_,_,_,_ /5' then raise exception 'the share link before answering should give counts only, got %', r; end if;
  r := pg_temp.seen(1, null, c || '9', share);
  if r <> '_,_,_,_,_ /5' then raise exception 'a new device with the share link should get counts only, got %', r; end if;

  -- Answered "i'm in" or "maybe": first names.
  r := pg_temp.seen(1, null, c || '1', share);
  if r <> 'Dev,Ines,Lena,Maya,Mo /5' then raise exception 'a guest who is in should see first names, got %', r; end if;
  r := pg_temp.seen(1, null, c || '2', share);
  if r <> 'Dev,Ines,Lena,Maya,Mo /5' then raise exception 'a guest who is a maybe should see first names, got %', r; end if;
  -- ...also when they come back without the link in the address.
  r := pg_temp.seen(1, null, c || '1', null);
  if r <> 'Dev,Ines,Lena,Maya,Mo /5' then raise exception 'a guest who is in keeps the names without the link, got %', r; end if;

  -- Answered "can't": counts, and their own name.
  r := pg_temp.seen(1, null, c || '3', share);
  if r <> 'Mo,_,_,_,_ /5' then raise exception 'a guest who can''t should see only their own name, got %', r; end if;

  -- Accounts the owner added.
  r := pg_temp.seen(1, b || '1', null, null);
  if r <> 'Dev,Ines,Lena,Maya,Mo /5' then raise exception 'an invited person who is in should see first names, got %', r; end if;
  r := pg_temp.seen(1, b || '2', null, null);
  if r <> '_,_,_,_,_ /5' then raise exception 'an invited person who has not answered should get counts only, got %', r; end if;
  r := pg_temp.seen(1, b || '2', null, share);
  if r <> '_,_,_,_,_ /5' then raise exception 'an invited person with the link who has not answered should get counts only, got %', r; end if;
  r := pg_temp.seen(1, b || '3', null, share);
  if r <> 'Lena,_,_,_,_ /5' then raise exception 'an invited person who can''t should see only their own name, got %', r; end if;

  -- The owner always sees names, held answers too.
  r := pg_temp.seen(1, '00000000-0000-4000-8000-0000000000a1', null, null);
  if r <> 'Dev,Ines,Lena,Maya,Mo /5' then raise exception 'the owner should see every name, got %', r; end if;
  r := pg_temp.seen(2, '00000000-0000-4000-8000-0000000000a1', null, null);
  if r <> 'Maya,Waiting /2' then raise exception 'the owner should see held answers, got %', r; end if;

  -- "ask me first": someone waiting for the owner's ok sees their own name only.
  r := pg_temp.seen(2, null, c || '4', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  if r <> 'Waiting,_ /2' then raise exception 'a held guest should see only their own name, got %', r; end if;
end $$;
