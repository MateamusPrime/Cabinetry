#!/usr/bin/env bash
# Set up Cabinetry cloud sync on a self-hosted Supabase (docker compose).
#
# Run on the server that hosts Supabase:
#
#   sudo bash setup-cabinetry.sh [path/to/migration.sql ...]
#
# Once it has run, these do one thing each and change nothing else:
#
#   --give-plan EMAIL PLAN [UNTIL]   set an account's plan; UNTIL is an optional
#                                    end date
#   --start-plans WHEN               set the date plans apply from: "now", a date
#                                    (YYYY-MM-DD, US Central) or "off" for none
#   --check-key                      check the key the site's Worker uses, and say
#                                    why if the API turns it down
#   --server-key                     print the key the site's Worker uses, and
#                                    nothing else
#
# sudo is needed wherever the Supabase .env is readable only by root (the
# usual case for a server install). Without sudo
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
#      its shop standards, clients, saved cabinets and plans tables. Nothing
#      outside that schema is created, changed or dropped, except one new
#      database role, cabinetry_server, that can only read a plan and record a
#      payment.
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
  20261231000000_plans.sql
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

# With --server-key only the key may reach stdout: the rest goes to stderr.
exec 3>&1
[ "${1:-}" = --server-key ] && exec 1>&2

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

# One statement with its values passed as psql variables, never pasted into
# the SQL.
run_sql() {
  local sql="$1"; shift
  local vars=()
  for v in "$@"; do vars+=(-v "$v"); done
  printf '%s\n' "$sql" | "${DOCKER[@]}" exec -i "$DB" psql -qtA -v ON_ERROR_STOP=1 "${vars[@]}" -U postgres -d postgres
}

b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
SIGN='import hashlib,hmac,os,sys; sys.stdout.buffer.write(hmac.new(os.environ["JWT_SECRET"].encode(), sys.stdin.buffer.read(), hashlib.sha256).digest())'
# A key for the database role cabinetry_server, signed the way the API expects.
make_server_key() {
  local secret now head body
  secret=$(env_get JWT_SECRET)
  [ -n "$secret" ] || die "JWT_SECRET is not set in $ENV"
  now=$(date +%s)
  head=$(printf '{"alg":"HS256","typ":"JWT"}' | b64url)
  body=$(printf '{"role":"cabinetry_server","iss":"supabase","iat":%s,"exp":%s}' "$now" "$((now + 315360000))" | b64url)
  # The secret goes in through the environment, so it never shows in the
  # server's list of running commands.
  printf '%s.%s.%s' "$head" "$body" "$(printf '%s.%s' "$head" "$body" |
    JWT_SECRET="$secret" python3 -c "$SIGN" | b64url)"
}
# Ask the API something with that key. Prints the body, then the HTTP status on
# a line of its own (000 when nothing answered).
call_with_key() {
  local url
  url=$(env_get SUPABASE_PUBLIC_URL)
  # Headers go in through stdin, so the key never shows in the process list.
  printf 'apikey: %s\nAuthorization: Bearer %s\n' "$(env_get ANON_KEY)" "$1" |
    curl -sS --max-time 15 -w '\n%{http_code}\n' -X POST "${url%/}/rest/v1/rpc/plan_rollout" -H @- \
    -H 'Content-Type: application/json' -H 'Content-Profile: cabinetry' -d '{}' 2>&1 || true
}
# True when the API accepts that key and answers with it.
check_server_key() {
  local answer
  answer=$(call_with_key "$1")
  [ "$(tail -n1 <<< "$answer")" = 200 ] && [[ "$answer" == *starts_at* ]]
}
# Say why the API turned the key down. Prints no key and no secret, only
# whether they match.
explain_server_key() {
  local answer secret used anon signed hook
  answer=$(call_with_key "$1")
  echo "the API answered: $(tail -n1 <<< "$answer") $(sed '$d' <<< "$answer" | tr '\n' ' ' | cut -c1-400)"
  secret=$(env_get JWT_SECRET)
  used=$("${DOCKER[@]}" inspect "$REST" --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's/^PGRST_JWT_SECRET=//p')
  case "$used" in
    "$secret") echo "signing secret: the API uses the one in the .env" ;;
    '') echo "signing secret: not in the API container's settings" ;;
    '{'* | '['*) echo "signing secret: the API uses a set of keys ($(grep -o '"kty" *: *"[A-Za-z]*"' <<< "$used" | sort | uniq -c | tr -s ' \n' ' '))" ;;
    *) echo "signing secret: the API uses a DIFFERENT one from the .env" ;;
  esac
  anon=$(env_get ANON_KEY)
  signed=$(printf '%s' "${anon%.*}" | JWT_SECRET="$secret" python3 -c "$SIGN" | b64url)
  if [ "$signed" = "${anon##*.}" ]; then echo "anon key: signed with the .env secret"; else echo "anon key: NOT signed with the .env secret"; fi
  hook=$("${DOCKER[@]}" inspect "$REST" --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's/^PGRST_DB_PRE_REQUEST=//p')
  [ -n "$hook" ] || hook=$(run_sql "select split_part(c, '=', 2) from pg_db_role_setting s join pg_roles r on r.oid = s.setrole, unnest(s.setconfig) c where r.rolname = 'authenticator' and c like 'pgrst.db_pre_request=%' limit 1;")
  echo "check run before each API request: ${hook:-none}"
  echo "role: $(run_sql "select case when pg_has_role('authenticator', 'cabinetry_server', 'member') then 'the API may use cabinetry_server' else 'the API may NOT use cabinetry_server' end;")"
}

case "${1:-}" in
  --give-plan)
    [ $# -ge 3 ] || die "use: --give-plan EMAIL PLAN [UNTIL]"
    say "Changing one account's plan"
    run_sql "select cabinetry.give_plan(:'email', :'plan', nullif(:'until', '')::timestamptz, 'given with setup-cabinetry.sh');" \
      "email=$2" "plan=$3" "until=${4:-}"
    exit 0 ;;
  --start-plans)
    [ $# -eq 2 ] || die "use: --start-plans now | DATE | off"
    say "Setting the plan start date"
    case "$2" in
      off) WHEN="" ;;
      # A plain date means midnight Central; the server's own clock is UTC,
      # which would start plans the evening before.
      ????-??-??) WHEN="$2 00:00 America/Chicago" ;;
      *) WHEN="$2" ;;
    esac
    run_sql "select cabinetry.start_plans(nullif(:'at', '')::timestamptz);" "at=$WHEN"
    exit 0 ;;
  --server-key)
    KEY=$(make_server_key)
    check_server_key "$KEY" || die "the API did not accept the key. Run this script with no options first, then try again"
    printf '%s' "$KEY" >&3
    echo "The key works and was printed."
    exit 0 ;;
  --check-key)
    say "Checking the key for the site's Worker"
    KEY=$(make_server_key)
    if check_server_key "$KEY"; then echo "ok: the API accepts it"; exit 0; fi
    explain_server_key "$KEY"
    die "the API does not accept the Worker's key" ;;
  --*) die "unknown option: $1" ;;
esac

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
  -c "select 'cabinetry.cabinet_library is ready (' || count(*) || ' rows)' from cabinetry.cabinet_library" \
  -c "select 'cabinetry plans are ready (' || case when cabinetry.plans_on() then 'switched on' else 'not switched on' end || ')'"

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

say "Checking the key for the site's Worker"
for i in 1 2 3 4 5 6; do
  KEY=$(make_server_key)
  if check_server_key "$KEY"; then echo "ok: the API accepts it (print it with --server-key)"; break; fi
  if [ "$i" = 6 ]; then
    explain_server_key "$KEY"
    die "the API does not accept the Worker's key yet. Everything else is set up"
  fi
  sleep 3
done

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
