#!/usr/bin/env bash
# Checks the guest answer rules of story 56 against a throwaway Postgres.
# Needs DATABASE_URL pointing at a test database it may fill.
#   DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres scripts/test-guest-answers.sh
# Set SKIP_109=1 to run the checks without migration 109 (they fail).
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?set DATABASE_URL to a test database}"
run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$1" >/dev/null; }
run supabase/tests/guest_answers/00_schema.sql
run supabase/migrations/082_guest_rsvps.sql
run supabase/migrations/108_names_on_the_plan.sql
[ -n "${SKIP_109:-}" ] || run supabase/migrations/109_guest_answers.sql
run supabase/tests/guest_answers/01_checks.sql
echo "guest answers: all checks passed"
