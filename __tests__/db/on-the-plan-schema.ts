/** Tinerary's plan tables, rules and functions as they were live before story 91. Migrations 123, 130 and 132 run on top. */
export const ON_THE_PLAN_SCHEMA = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE profiles (id uuid PRIMARY KEY, name text, username text, is_admin boolean DEFAULT false, role text);
CREATE TABLE itineraries (
  id uuid PRIMARY KEY, user_id uuid, title text, description text, location text,
  is_public boolean DEFAULT true, show_on_discover boolean DEFAULT false,
  invitations_enabled boolean DEFAULT true, start_date timestamptz, currency text,
  photos_public boolean NOT NULL DEFAULT false,
  extras_photos boolean NOT NULL DEFAULT false, extras_packing boolean NOT NULL DEFAULT false,
  extras_expenses boolean NOT NULL DEFAULT false, extras_comments boolean NOT NULL DEFAULT false
);
CREATE TABLE activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid REFERENCES itineraries(id) ON DELETE CASCADE,
  user_id uuid, title text, description text, location text, order_index int
);
CREATE TABLE itinerary_attendees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, role text, joined_at timestamptz DEFAULT now(),
  UNIQUE (itinerary_id, user_id)
);
CREATE TABLE itinerary_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, inviter_id uuid, invitee_id uuid, status text,
  rsvp_note text, guest_count int DEFAULT 1, created_at timestamptz DEFAULT clock_timestamp(),
  updated_at timestamptz DEFAULT now(), expires_at timestamptz
);
CREATE TABLE guest_rsvps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid NOT NULL, guest_token uuid NOT NULL,
  first_name text NOT NULL, response text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (itinerary_id, guest_token)
);
CREATE TABLE guest_rsvps_removed (
  id uuid PRIMARY KEY, itinerary_id uuid NOT NULL, guest_token uuid NOT NULL, first_name text NOT NULL, response text NOT NULL,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, removed_at timestamptz NOT NULL DEFAULT now(), removed_by uuid
);
CREATE TABLE guest_rsvp_rate (key text, window_start timestamptz, hits int DEFAULT 0, PRIMARY KEY (key, window_start));
CREATE TABLE trip_addresses (address text PRIMARY KEY, itinerary_id uuid NOT NULL, kind text NOT NULL);
CREATE TABLE event_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, url text, caption text,
  day int, width int, height int, taken_at timestamptz, created_at timestamptz DEFAULT now(), hidden_at timestamptz);
CREATE TABLE packing_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, name text, quantity int,
  created_at timestamptz DEFAULT now(), hidden_at timestamptz);
CREATE TABLE packing_ticks (item_id uuid, user_id uuid);
CREATE TABLE comments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, content text,
  created_at timestamptz DEFAULT now(), hidden_at timestamptz);
CREATE TABLE expenses (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, title text, description text,
  amount numeric, currency text, date date, category text, paid_by_user_id uuid, created_at timestamptz DEFAULT now(), hidden_at timestamptz);
CREATE TABLE expense_splits (expense_id uuid, user_id uuid, amount numeric, is_paid boolean);
CREATE TABLE expense_payments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, from_user uuid, to_user uuid,
  amount numeric, created_at timestamptz DEFAULT now(), hidden_at timestamptz);

CREATE FUNCTION is_itinerary_cohost(p_itinerary_id uuid, p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (SELECT 1 FROM itinerary_attendees WHERE itinerary_id = p_itinerary_id AND user_id = p_user_id AND role IN ('admin', 'owner'))
$$;
CREATE FUNCTION itinerary_is_shareable(p_itinerary_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (SELECT 1 FROM itineraries i WHERE i.id = p_itinerary_id AND i.is_public = true)
$$;
CREATE FUNCTION trip_first_name(p_user_id uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT split_part(coalesce((SELECT name FROM profiles WHERE id = p_user_id), 'someone'), ' ', 1)
$$;
CREATE FUNCTION trip_is_going(p_itinerary_id uuid, p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION tidy_first_name(p_name text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT btrim(regexp_replace(coalesce(p_name, ''), '\\s+', ' ', 'g'))
$$;
CREATE FUNCTION guest_rsvp_rate_take(p_key text, p_window timestamptz, p_limit integer) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
-- As live before story 91 (099, 130): typing a name made you "group".
CREATE FUNCTION trip_extras_role(p_itinerary_id uuid, p_guest_token uuid DEFAULT NULL) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
  select case
    when i.user_id = auth.uid() then 'owner'
    when exists (select 1 from itinerary_attendees a where a.itinerary_id = i.id and a.user_id = auth.uid() and a.role in ('owner', 'admin')) then 'owner'
    when exists (select 1 from itinerary_invitations v where v.itinerary_id = i.id and v.invitee_id = auth.uid() and v.status in ('accepted', 'tentative'))
      or (p_guest_token is not null and exists (select 1 from guest_rsvps g where g.itinerary_id = i.id and g.guest_token = p_guest_token and g.response in ('going', 'maybe')))
      then 'group'
    when itinerary_is_shareable(i.id) then 'visitor'
    else null
  end
  from itineraries i where i.id = p_itinerary_id
$$;
-- As live before story 91 (109): any visitor could answer with a first name.
CREATE FUNCTION guest_rsvp_respond(p_itinerary_id uuid, p_guest_token uuid, p_first_name text, p_response text)
RETURNS TABLE (first_name text, response text) LANGUAGE sql SECURITY DEFINER AS $$
  INSERT INTO guest_rsvps (itinerary_id, guest_token, first_name, response) VALUES (p_itinerary_id, p_guest_token, p_first_name, p_response)
  ON CONFLICT (itinerary_id, guest_token) DO UPDATE SET response = excluded.response
  RETURNING first_name, response
$$;
-- As live before story 91 (071): any signed-in person could answer any plan.
CREATE FUNCTION rsvp_to_event(p_itinerary_id uuid, p_response text, p_note text DEFAULT NULL, p_guest_count integer DEFAULT 1)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$
  INSERT INTO itinerary_invitations (itinerary_id, invitee_id, status) VALUES (p_itinerary_id, auth.uid(), p_response);
  SELECT jsonb_build_object('success', true)
$$;

ALTER TABLE itineraries ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_open ON itineraries FOR SELECT USING (is_public OR user_id = auth.uid());
CREATE POLICY write_own ON itineraries FOR ALL USING (user_id = auth.uid());
ALTER TABLE activities ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_open ON activities FOR SELECT USING (
  EXISTS (SELECT 1 FROM itineraries i WHERE i.id = activities.itinerary_id AND (i.is_public OR i.user_id = auth.uid()))
);
CREATE POLICY write_own ON activities FOR ALL USING (
  EXISTS (SELECT 1 FROM itineraries i WHERE i.id = activities.itinerary_id AND i.user_id = auth.uid())
);
-- As live (the gap story 90 flagged): attendees and invitations of a public plan readable by anyone.
ALTER TABLE itinerary_attendees ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_public ON itinerary_attendees FOR SELECT USING (
  EXISTS (SELECT 1 FROM itineraries i WHERE i.id = itinerary_attendees.itinerary_id AND (i.is_public OR i.user_id = auth.uid()))
);
ALTER TABLE itinerary_invitations ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_public ON itinerary_invitations FOR SELECT USING (
  EXISTS (SELECT 1 FROM itineraries i WHERE i.id = itinerary_invitations.itinerary_id AND (i.is_public OR i.user_id = auth.uid()))
);
CREATE POLICY write_any ON itinerary_invitations FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated;
GRANT SELECT ON itineraries, activities, itinerary_attendees, itinerary_invitations TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON itineraries, activities, itinerary_invitations TO authenticated;
`
