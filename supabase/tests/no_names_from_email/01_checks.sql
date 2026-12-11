-- Story 70: no name or handle is made from an email address, and existing ones are put aside, not deleted.
do $$
declare
  lauren uuid := 'a0000000-0000-4000-8000-000000000001';
  dani uuid := 'a0000000-0000-4000-8000-000000000002';
  maya uuid := 'a0000000-0000-4000-8000-000000000003';
  jt uuid := 'a0000000-0000-4000-8000-000000000004';
  fresh uuid := 'b0000000-0000-4000-8000-000000000001';
  typed uuid := 'b0000000-0000-4000-8000-000000000002';
  r record;
  n int;
begin
  -- Existing accounts: cleared on the profile, kept word for word aside.
  select * into r from profiles where id = lauren;
  if r.name is not null or r.username is not null then raise exception 'FAIL lauren still shows %/%', r.name, r.username; end if;
  if r.bio <> 'keep me' then raise exception 'FAIL the rest of the profile changed'; end if;
  select * into r from profile_names_from_email where user_id = lauren;
  if r.old_name <> 'laurenmartinez0929' or r.old_username <> 'laurenmartinez0929_a0000000' then raise exception 'FAIL old values not kept: %/%', r.old_name, r.old_username; end if;

  select * into r from profiles where id = dani;
  if r.username is not null then raise exception 'FAIL dani still has handle %', r.username; end if;
  if r.name is distinct from '' then raise exception 'FAIL dani''s empty name changed to %', r.name; end if;

  select * into r from profiles where id = jt;
  if r.name is not null then raise exception 'FAIL jt still shows %', r.name; end if;

  select * into r from profiles where id = maya;
  if r.name <> 'Maya Okafor' or r.username <> 'mayao' then raise exception 'FAIL a typed name was touched: %/%', r.name, r.username; end if;
  if exists (select 1 from profile_names_from_email where user_id = maya) then raise exception 'FAIL maya was flagged'; end if;

  select count(*) into n from profile_names_from_email;
  if n <> 3 then raise exception 'FAIL expected 3 flagged accounts, got %', n; end if;
  select count(*) into n from profiles;
  if n <> 4 then raise exception 'FAIL a profile was deleted: % left', n; end if;

  -- New accounts: nothing from the email, whatever the app sends.
  insert into auth.users (id, email, raw_user_meta_data) values (fresh, 'new.person@example.com', '{"name": "new.person", "username": "new.person"}');
  select * into r from profiles where id = fresh;
  if r.name is not null or r.username is not null then raise exception 'FAIL a new account got %/% from its email', r.name, r.username; end if;

  insert into auth.users (id, email, raw_user_meta_data) values (typed, 'riley@example.com', '{"name": "Riley Stone", "username": "mayao"}');
  select * into r from profiles where id = typed;
  if r.name <> 'Riley Stone' then raise exception 'FAIL a typed name was not kept as typed: %', r.name; end if;
  if r.username is not null then raise exception 'FAIL a taken username should be left empty, not fail sign-up: %', r.username; end if;

  -- Giving a name marks the account as named.
  update profiles set name = 'Lauren' where id = lauren;
  select named_at into r from profile_names_from_email where user_id = lauren;
  if r.named_at is null then raise exception 'FAIL named_at was not set'; end if;

  -- Running the migration again changes nothing for someone who has named themselves.
end $$;
