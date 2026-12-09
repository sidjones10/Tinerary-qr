// Which `profiles` columns the browser may read.
//
// The database grants the browser roles (anon, authenticated) SELECT on these
// columns only (migration 083). Selecting any other column of `profiles`, or
// `*`, with a browser or cookie-session client fails with "permission denied"
// and takes the whole query down with it, including a query on another table
// that merely embeds `profiles(...)`.
//
// To read the rest:
//   - a user's own row:   from("my_profile")
//   - any row, as admin:  from("admin_profiles")
//   - on the server:      a service-role client
//
// Keep this list in step with the GRANT in the migration.
//
// This is a string literal on purpose: the Supabase client works out the row
// type from the text passed to `.select()`, which it can only do for a literal.
/** Pass to `.select()` in place of "*" when reading someone else's profile. */
export const PUBLIC_PROFILE_COLUMNS =
  "id, name, username, avatar_url, avatar_path, bio, location, website, followers_count, following_count, is_verified, tier, account_tier, is_admin, role, created_at, updated_at" as const

export const PUBLIC_PROFILE_COLUMN_LIST: readonly string[] = PUBLIC_PROFILE_COLUMNS.split(", ")
