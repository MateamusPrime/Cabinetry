#!/usr/bin/env bash
# Set up Cabinetry cloud sync on a self-hosted Supabase (docker compose).
#
# Run on the server that hosts Supabase:
#
#   bash setup-cabinetry.sh [path/to/migration.sql]
#
# With no path, the migration is downloaded from the Cabinetry repo on GitHub.
#
# What it does, in order, stopping at the first problem:
#   1. Finds the Supabase database and API (PostgREST) containers.
#   2. Applies the migration: creates the `cabinetry` schema and its jobs
#      table. Nothing outside that schema is created, changed or dropped.
#   3. Adds `cabinetry` to PGRST_DB_SCHEMAS in the Supabase .env (after
#      copying the .env to a timestamped backup) and recreates only the API
#      container so it serves the new schema. That restart takes a few
#      seconds, during which the API answers nothing for any app on it.
#   4. Prints the URL and anon key to give the Cabinetry build.
#
# Running it again is safe: the migration is idempotent and the .env is left
# alone if `cabinetry` is already listed.
set -euo pipefail

MIGRATION_URL="https://raw.githubusercontent.com/MateamusPrime/Cabinetry/main/supabase/migrations/20261205000000_cabinetry_schema.sql"

say() { printf '\n== %s\n' "$*"; }
die() { printf '\nSTOPPED: %s\n' "$*" >&2; exit 1; }

DOCKER=(docker)
if ! docker ps >/dev/null 2>&1; then
  sudo -n docker ps >/dev/null 2>&1 || die "cannot run docker (tried with and without sudo)"
  DOCKER=(sudo -n docker)
fi

say "Finding the Supabase containers"
find_container() { "${DOCKER[@]}" ps --format '{{.Names}} {{.Image}}' | awk -v pat="$1" '$2 ~ pat {print $1; exit}'; }
DB=$(find_container 'supabase/postgres')
REST=$(find_container 'postgrest/postgrest')
[ -n "$DB" ] || die "no running supabase/postgres container found"
[ -n "$REST" ] || die "no running postgrest container found"
echo "database: $DB"
echo "api:      $REST"

say "Applying the migration"
TMP=""
if [ $# -ge 1 ]; then
  SQL="$1"
else
  TMP=$(mktemp)
  curl -fsSL "$MIGRATION_URL" -o "$TMP" || die "could not download the migration"
  SQL="$TMP"
fi
"${DOCKER[@]}" exec -i "$DB" psql -v ON_ERROR_STOP=1 -U postgres -d postgres < "$SQL"
[ -n "$TMP" ] && rm -f "$TMP"
"${DOCKER[@]}" exec "$DB" psql -tA -U postgres -d postgres \
  -c "select 'cabinetry.jobs is ready (' || count(*) || ' rows)' from cabinetry.jobs"

say "Exposing the cabinetry schema to the API"
label() { "${DOCKER[@]}" inspect "$REST" --format "{{ index .Config.Labels \"$1\" }}"; }
DIR=$(label com.docker.compose.project.working_dir)
PROJECT=$(label com.docker.compose.project)
SERVICE=$(label com.docker.compose.service)
FILES=$(label com.docker.compose.project.config_files)
[ -n "$DIR" ] && [ -f "$DIR/.env" ] || die "could not find the Supabase .env (looked in '$DIR')"
ENV="$DIR/.env"
echo "compose project: $PROJECT ($DIR), service: $SERVICE"

CURRENT=$(grep -E '^PGRST_DB_SCHEMAS=' "$ENV" | tail -n1 | cut -d= -f2- | tr -d '"'"'" || true)
[ -n "$CURRENT" ] || die "PGRST_DB_SCHEMAS is not set in $ENV; add cabinetry to the API's schema list by hand"
if printf '%s' "$CURRENT" | tr ',' '\n' | tr -d ' ' | grep -qx cabinetry; then
  echo "already exposed: $CURRENT"
else
  BACKUP="$ENV.bak.$(date +%Y%m%d%H%M%S)"
  cp -p "$ENV" "$BACKUP" 2>/dev/null || sudo -n cp -p "$ENV" "$BACKUP"
  NEW="$CURRENT,cabinetry"
  if [ -w "$ENV" ]; then
    sed -i "s|^PGRST_DB_SCHEMAS=.*|PGRST_DB_SCHEMAS=$NEW|" "$ENV"
  else
    sudo -n sed -i "s|^PGRST_DB_SCHEMAS=.*|PGRST_DB_SCHEMAS=$NEW|" "$ENV"
  fi
  echo "PGRST_DB_SCHEMAS: $CURRENT -> $NEW (backup: $BACKUP)"

  COMPOSE_ARGS=(-p "$PROJECT" --project-directory "$DIR")
  IFS=',' read -ra CFG <<< "$FILES"
  for f in "${CFG[@]}"; do COMPOSE_ARGS+=(-f "$f"); done
  "${DOCKER[@]}" compose "${COMPOSE_ARGS[@]}" up -d --no-deps "$SERVICE"
  sleep 5
fi
"${DOCKER[@]}" exec "$DB" psql -tA -U postgres -d postgres -c "notify pgrst, 'reload schema'" >/dev/null

say "Values for the Cabinetry build"
get() { grep -E "^$1=" "$ENV" | tail -n1 | cut -d= -f2- | tr -d '"'"'"; }
echo "VITE_SUPABASE_URL=$(get SUPABASE_PUBLIC_URL || true)"
echo "VITE_SUPABASE_ANON_KEY=$(get ANON_KEY || true)"
echo
echo "Sign-in emails link back to the address the app is opened from. Add the"
echo "Cabinetry site address to ADDITIONAL_REDIRECT_URLS in $ENV (comma"
echo "separated) and recreate the auth service, or the link will land on SITE_URL."
