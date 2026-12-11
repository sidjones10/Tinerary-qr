#!/usr/bin/env bash
# Checks story 83's "answers off" rule against a throwaway Postgres.
#   DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres scripts/test-answers-off.sh
# Set SKIP_111=1 to run the checks without migration 111 (they fail).
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?set DATABASE_URL to a test database}"
run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$1" >/dev/null; }
run supabase/tests/guest_answers/00_schema.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "alter table itineraries add column if not exists invitations_enabled boolean not null default true" >/dev/null
run supabase/migrations/082_guest_rsvps.sql
run supabase/migrations/108_names_on_the_plan.sql
run supabase/migrations/109_guest_answers.sql
[ -n "${SKIP_111:-}" ] || run supabase/migrations/111_answers_off.sql
run supabase/tests/answers_off/01_checks.sql
echo "answers off: all checks passed"
