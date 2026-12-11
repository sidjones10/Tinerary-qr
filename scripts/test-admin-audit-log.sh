#!/usr/bin/env bash
# Checks story 79's audit log triggers (migration 117) against a throwaway Postgres.
#   DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres scripts/test-admin-audit-log.sh
# Set SKIP_117=1 to run the checks without migration 117 (they fail).
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?set DATABASE_URL to a test database}"
run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$1" >/dev/null; }
psql "$DATABASE_URL" -q -c "drop table if exists auth.users cascade" >/dev/null 2>&1 || true
run supabase/tests/admin_audit_log/00_schema.sql
[ -n "${SKIP_117:-}" ] || run supabase/migrations/117_admin_audit_log.sql
run supabase/tests/admin_audit_log/01_checks.sql
echo "admin audit log: all checks passed"
