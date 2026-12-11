#!/usr/bin/env bash
# Checks story 36's account deletion rules against a throwaway Postgres.
#   DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres scripts/test-account-deletion.sh
# Set SKIP_116=1 to run the checks without migration 116 (they fail).
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?set DATABASE_URL to a test database}"
run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$1" >/dev/null; }
run supabase/tests/account_deletion/00_schema.sql
[ -n "${SKIP_116:-}" ] || run supabase/migrations/116_honest_account_deletion.sql
run supabase/tests/account_deletion/01_checks.sql
echo "account deletion: all checks passed"
