#!/usr/bin/env bash
# Set up Cabinetry cloud sync on a self-hosted Supabase (docker compose).
#
# Run on the server that hosts Supabase:
#
#   sudo bash setup-cabinetry.sh [path/to/migration.sql ...]
#
# sudo is needed wherever the Supabase .env is readable only by root (the
# usual case for a server install, such as /srv/supabase/.env). Without sudo
# the script tries `sudo -n` for each step that needs root and stops with a
# clear message if that isn't allowed.
#
# With no paths, every migration is downloaded from the Cabinetry repo on
# GitHub and applied in order. With paths, those files are applied in the
# order given.
#
# What it does, in order, stopping at the first problem:
#   1. Finds the Supabase database and API (PostgREST) containers.
#   2. Applies the migrations: creates the `cabinetry` schema, its jobs table,
#      its shop standards, clients and saved cabinets tables. Nothing outside that
#      schema is created, changed or dropped.
#   3. Adds `cabinetry` to PGRST_DB_SCHEMAS in the Supabase .env (after
#      copying the .env to a timestamped backup) and recreates only the API
#      container so it serves the new schema. That restart takes a few
#      seconds, during which the API answers nothing for any app on it.
#   4. Prints the URL and anon key to give the Cabinetry build, and the
#      commands for adding the site address to the allowed redirect URLs.
#
# Running it again is safe: the migrations are idempotent and the .env is
# left alone if `cabinetry` is already listed. A server set up before a new
# migration arrived gets it by running this again.
set -euo pipefail

MIGRATION_BASE="https://raw.githubusercontent.com/MateamusPrime/Cabinetry/main/supabase/migrations"
# In the order they must run.
MIGRATIONS=(
  20261205000000_cabinetry_schema.sql
  20261221000000_shop_standards.sql
  20261221010000_clients.sql
  20261221020000_cabinet_library.sql
)

say() { printf '\n== %s\n' "$*"; }
die() { printf '\nSTOPPED: %s\n' "$*" >&2; exit 1; }
rerun_with_sudo() { die "$1. Run it again with sudo: sudo bash $0${ARGS:+ $ARGS}"; }
ARGS="$*"

DOCKER=(docker)
if ! docker ps >/dev/null 2>&1; then
  sudo -n docker ps >/dev/null 2>&1 || rerun_with_sudo "cannot run docker (tried with and without sudo -n)"
  DOCKER=(sudo -n docker)
fi

say "Finding the Supabase containers"
# Matches the image name exactly (optionally after a registry prefix and
# followed by a tag or digest), so supabase/postgres does not also match
# supabase/postgres-meta, which has no psql.
image_pattern() { printf '(^|/)%s(:|@|$)' "$1"; }
find_container() {
  "${DOCKER[@]}" ps --format '{{.Names}} {{.Image}}' |
    awk -v pat="$(image_pattern "$1")" '$2 ~ pat {print $1; exit}'
}
DB=$(find_container 'supabase/postgres')
REST=$(find_container 'postgrest/postgrest')
AUTH=$(find_container 'supabase/gotrue')
[ -n "$DB" ] || die "no running supabase/postgres container found"
[ -n "$REST" ] || die "no running postgrest container found"
echo "database: $DB"
echo "api:      $REST"

say "Finding the Supabase .env"
label() { "${DOCKER[@]}" inspect "$1" --format "{{ index .Config.Labels \"$2\" }}"; }
DIR=$(label "$REST" com.docker.compose.project.working_dir)
PROJECT=$(label "$REST" com.docker.compose.project)
SERVICE=$(label "$REST" com.docker.compose.service)
FILES=$(label "$REST" com.docker.compose.project.config_files)
[ -n "$DIR" ] || die "the API container has no compose working directory label"
ENV="$DIR/.env"

# The .env is often readable only by root. Read and write it directly where
# that works, through sudo -n where it doesn't, and otherwise stop and say so
# rather than misreading an unreadable file as an empty one.
READ_AS=()
WRITE_AS=()
if ! [ -r "$ENV" ]; then
  if sudo -n test -r "$ENV" 2>/dev/null; then
    READ_AS=(sudo -n)
    WRITE_AS=(sudo -n)
    echo "$ENV is readable only by root; reading and changing it through sudo"
  elif [ -e "$ENV" ] || ! [ -x "$DIR" ]; then
    rerun_with_sudo "$ENV is readable only by root"
  else
    die "could not find the Supabase .env (looked in '$DIR')"
  fi
elif ! [ -w "$ENV" ] || ! [ -w "$DIR" ]; then
  WRITE_AS=(sudo -n)
fi
echo "env: $ENV"
env_read() { ${READ_AS[@]+"${READ_AS[@]}"} "$@"; }
env_write() { ${WRITE_AS[@]+"${WRITE_AS[@]}"} "$@"; }
# grep exits 1 when the key is missing (fine) and 2 when it can't read the file.
env_get() {
  { env_read grep -E "^$1=" "$ENV" || [ $? -eq 1 ]; } | tail -n1 | cut -d= -f2- | tr -d '"'"'"
}

COMPOSE_ARGS=(-p "$PROJECT" --project-directory "$DIR")
IFS=',' read -ra CFG <<< "$FILES"
for f in "${CFG[@]}"; do COMPOSE_ARGS+=(-f "$f"); done

say "Applying the migrations"
apply_sql() {
  "${DOCKER[@]}" exec -i "$DB" psql -v ON_ERROR_STOP=1 -U postgres -d postgres < "$1"
}
if [ $# -ge 1 ]; then
  for SQL in "$@"; do
    [ -r "$SQL" ] || die "cannot read $SQL"
    echo "-- $SQL"
    apply_sql "$SQL"
  done
else
  TMP=$(mktemp)
  trap 'rm -f "$TMP"' EXIT
  for NAME in "${MIGRATIONS[@]}"; do
    echo "-- $NAME"
    curl -fsSL "$MIGRATION_BASE/$NAME" -o "$TMP" || die "could not download $NAME"
    apply_sql "$TMP"
  done
fi
"${DOCKER[@]}" exec "$DB" psql -tA -U postgres -d postgres \
  -c "select 'cabinetry.jobs is ready (' || count(*) || ' rows)' from cabinetry.jobs" \
  -c "select 'cabinetry.shop_standards is ready (' || count(*) || ' rows)' from cabinetry.shop_standards" \
  -c "select 'cabinetry.clients is ready (' || count(*) || ' rows)' from cabinetry.clients" \
  -c "select 'cabinetry.cabinet_library is ready (' || count(*) || ' rows)' from cabinetry.cabinet_library"

say "Exposing the cabinetry schema to the API"
echo "compose project: $PROJECT ($DIR), service: $SERVICE"
CURRENT=$(env_get PGRST_DB_SCHEMAS) || die "could not read $ENV"
[ -n "$CURRENT" ] || die "PGRST_DB_SCHEMAS is not set in $ENV; add cabinetry to the API's schema list by hand"
if printf '%s' "$CURRENT" | tr ',' '\n' | tr -d ' ' | grep -qx cabinetry; then
  echo "already exposed: $CURRENT"
else
  BACKUP="$ENV.bak.$(date +%Y%m%d%H%M%S)"
  NEW="$CURRENT,cabinetry"
  env_write cp -p "$ENV" "$BACKUP" || rerun_with_sudo "could not back up $ENV"
  env_write sed -i "s|^PGRST_DB_SCHEMAS=.*|PGRST_DB_SCHEMAS=$NEW|" "$ENV" ||
    rerun_with_sudo "could not change $ENV"
  echo "PGRST_DB_SCHEMAS: $CURRENT -> $NEW (backup: $BACKUP)"

  "${DOCKER[@]}" compose "${COMPOSE_ARGS[@]}" up -d --no-deps "$SERVICE"
  sleep 5
fi
"${DOCKER[@]}" exec "$DB" psql -tA -U postgres -d postgres -c "notify pgrst, 'reload schema'" >/dev/null

say "Values for the Cabinetry build"
echo "VITE_SUPABASE_URL=$(env_get SUPABASE_PUBLIC_URL || true)"
echo "VITE_SUPABASE_ANON_KEY=$(env_get ANON_KEY || true)"

say "Allowing sign-in links back to the Cabinetry site"
# With Cabinetry's own sign-in service (setup-cabinetry-auth.sh), that service
# already sends links back to the Cabinetry site, so the shared one needs
# nothing.
RUNNING=$("${DOCKER[@]}" ps --format '{{.Names}}')
if printf '%s\n' "$RUNNING" | grep -qx cabinetry-auth; then
  echo "Cabinetry has its own sign-in service (cabinetry-auth), which already"
  echo "links back to the Cabinetry site. Nothing to change here."
else
  AUTH_SERVICE=auth
  # A container outside compose (such as cabinetry-auth) has no service label;
  # keep the default name rather than printing an empty one.
  if [ -n "$AUTH" ]; then
    FOUND=$(label "$AUTH" com.docker.compose.service || true)
    [ -n "$FOUND" ] && AUTH_SERVICE=$FOUND
  fi
  echo "Sign-in emails link back to the address the app is opened from. Add the"
  echo "Cabinetry site address to ADDITIONAL_REDIRECT_URLS (comma separated) in"
  echo "$ENV and recreate the auth service, or the link will land on SITE_URL:"
  echo
  echo "  sudo nano $(printf '%q' "$ENV")"
  printf '  sudo docker compose'
  printf ' %q' "${COMPOSE_ARGS[@]}" up -d --no-deps "$AUTH_SERVICE"
  echo
fi
