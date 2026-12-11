#!/usr/bin/env bash
# Story 70: checks handle_new_user() and the clean-up in migration 112 against a throwaway Postgres.
# Needs DATABASE_URL pointing at a test database it may fill.
#   DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres scripts/test-no-names-from-email.sh
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?set DATABASE_URL to a test database}"
run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$1" >/dev/null; }
run supabase/tests/no_names_from_email/00_schema.sql
run supabase/migrations/112_no_names_from_email.sql
# A second run must be harmless.
run supabase/migrations/112_no_names_from_email.sql
run supabase/tests/no_names_from_email/01_checks.sql
echo "no names from email: all checks passed"
