#!/usr/bin/env bash
# Cabinetry's own sign-in service, beside the one another app (Cards on the
# Loose) already runs on the same self-hosted Supabase.
#
# Both share one database, so accounts are the same everywhere. This second
# copy of the Supabase sign-in service (GoTrue) only changes what Cabinetry's
# sign-in emails look like: its own sender name and address, its own subject
# lines, its own email (served from the Cabinetry site, see
# public/auth-email/), and links that land back on Cabinetry.
#
# Run on the Supabase server, with sudo:
#
#   sudo bash setup-cabinetry-auth.sh --from noreply@yourdomain.com
#
# Options:
#   --from ADDRESS       sender address for Cabinetry's sign-in emails (required)
#   --sender-name NAME   sender name shown in the inbox (default: Cabinetry)
#   --site URL           the Cabinetry site (default below)
#   --port N             local port for the service (default 9998)
#   --remove             take the service and its proxy route away again
#
# What it does, in order, stopping at the first problem:
#   1. Finds the running Supabase sign-in container and copies its settings
#      (database, JWT secret, mail server, captcha, rate limits) into a
#      root-only file, /srv/cabinetry-auth/auth.env, replacing only what makes
#      the emails Cabinetry's. Nothing is printed from it.
#   2. Starts container "cabinetry-auth" from the same image, on the same
#      docker network, listening on 127.0.0.1 only.
#   3. Adds one route to the public API site in Caddy,
#      https://<api host>/cabinetry-auth/v1/ -> that container, in whichever
#      file holds that site (the Caddyfile or a file it imports, such as
#      conf.d/*.caddy), checks the config, and reloads Caddy (a reload keeps
#      every site up). A route already added by hand is left as it is.
#   4. Prints the VITE_SUPABASE_AUTH_URL to give the Cabinetry build.
#
# It never touches the existing sign-in container, the API gateway or the
# database settings, so the other app's sign-in keeps working as it is.
# Running it again replaces the Cabinetry service with fresh settings.
set -euo pipefail

SITE="https://cabinetry.mwfranzen55.workers.dev"
SENDER_NAME="Cabinetry"
FROM=""
PORT=9998
REMOVE=0
NAME="cabinetry-auth"
ENVFILE="/srv/cabinetry-auth/auth.env"
ROUTE="/cabinetry-auth/v1"
CADDYFILE="${CADDYFILE:-/etc/caddy/Caddyfile}"
MARK_BEGIN="# >>> cabinetry-auth (added by setup-cabinetry-auth.sh)"
MARK_END="# <<< cabinetry-auth"

say() { printf '\n== %s\n' "$*"; }
die() { printf '\nSTOPPED: %s\n' "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --from) FROM="${2:-}"; shift 2 ;;
    --sender-name) SENDER_NAME="${2:-}"; shift 2 ;;
    --site) SITE="${2:-}"; shift 2 ;;
    --port) PORT="${2:-}"; shift 2 ;;
    --remove) REMOVE=1; shift ;;
    *) die "unknown option: $1" ;;
  esac
done
SITE="${SITE%/}"

[ "$(id -u)" -eq 0 ] || die "this needs root. Run it again with sudo: sudo bash $0 $*"
command -v docker >/dev/null || die "docker is not installed here"

caddy_ready() { command -v caddy >/dev/null && [ -f "$CADDYFILE" ] && systemctl is-active --quiet caddy; }

# The Caddyfile and every file its import lines pull in (for example
# `import conf.d/*.caddy`, where a server often keeps one file per site).
# Snippet imports name no file and are skipped.
caddy_files() {
  local dir pat f
  dir=$(dirname "$CADDYFILE")
  printf '%s\n' "$CADDYFILE"
  awk '/^[[:space:]]*import[[:space:]]+/ {print $2}' "$CADDYFILE" | while read -r pat; do
    case "$pat" in /*) ;; *) pat="$dir/$pat" ;; esac
    for f in $pat; do [ -f "$f" ] && printf '%s\n' "$f"; done
  done | awk '!seen[$0]++'
}

# Backups go outside the Caddy folder, so an import glob can never load one.
backup_caddy_file() {
  local f="$1" b
  install -d -m 700 /srv/cabinetry-auth/caddy-backups
  b="/srv/cabinetry-auth/caddy-backups/$(basename "$f").$(date +%Y%m%d%H%M%S)"
  cp -p "$f" "$b"
  printf '%s' "$b"
}

caddy_reload_or_restore() {
  local file="$1" backup="$2"
  if ! caddy validate --config "$CADDYFILE" --adapter caddyfile >/dev/null 2>&1; then
    cp -p "$backup" "$file"
    die "the changed Caddy config did not validate, so the original is back in place (nothing was reloaded)"
  fi
  systemctl reload caddy
}

remove_marked_block() { sed -i "\|^[[:space:]]*$MARK_BEGIN\$|,\|^[[:space:]]*$MARK_END\$|d" "$1"; }

if [ "$REMOVE" = 1 ]; then
  say "Removing Cabinetry's sign-in service"
  docker rm -f "$NAME" >/dev/null 2>&1 && echo "container $NAME removed" || echo "no $NAME container"
  if caddy_ready; then
    for f in $(caddy_files); do
      grep -qF "$MARK_BEGIN" "$f" || continue
      BACKUP=$(backup_caddy_file "$f")
      remove_marked_block "$f"
      caddy_reload_or_restore "$f" "$BACKUP"
      echo "Caddy route removed from $f (backup: $BACKUP)"
    done
    for f in $(caddy_files); do
      grep -qF "$ROUTE/*" "$f" &&
        echo "note: $f still routes $ROUTE/ (added by hand); take those lines out yourself, then: sudo systemctl reload caddy"
    done
  fi
  rm -f /srv/cabinetry-auth/auth.env
  echo "Done. Cabinetry falls back to the shared sign-in once VITE_SUPABASE_AUTH_URL is removed from its build."
  exit 0
fi

[ -n "$FROM" ] || die "give the sender address: sudo bash $0 --from noreply@yourdomain.com"
printf '%s' "$FROM" | grep -qE '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' || die "'$FROM' is not an email address"
printf '%s' "$PORT" | grep -qE '^[0-9]+$' || die "--port must be a number"
case "$SITE" in https://*) ;; *) die "--site must start with https://" ;; esac

say "Finding the Supabase sign-in container"
SRC=$(docker ps --format '{{.Names}} {{.Image}}' |
  awk '$1 != "'"$NAME"'" && $2 ~ /(^|\/)supabase\/gotrue(:|@|$)/ {print $1; exit}')
[ -n "$SRC" ] || die "no running supabase/gotrue container found"
IMAGE=$(docker inspect -f '{{.Config.Image}}' "$SRC")
NET=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}' "$SRC" | sed '/^$/d' | head -n1)
[ -n "$NET" ] || die "could not tell which docker network $SRC is on"
echo "copying settings from: $SRC ($IMAGE, network $NET)"

TMP=$(mktemp)
trap 'rm -f "$TMP" "$TMP.new"' EXIT
chmod 600 "$TMP"
docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$SRC" | sed '/^$/d' > "$TMP"
if grep -vqE '^[A-Za-z_][A-Za-z0-9_]*=' "$TMP"; then
  die "a setting on $SRC spans several lines, which this script can't copy safely"
fi
val() { grep -E "^$1=" "$TMP" | tail -n1 | cut -d= -f2- || true; }

API_EXT=$(val API_EXTERNAL_URL)
API_EXT="${API_EXT%/}"
case "$API_EXT" in https://*) ;; *) die "API_EXTERNAL_URL on $SRC is '$API_EXT', not a public https address" ;; esac
HOST=$(printf '%s' "$API_EXT" | sed -E 's|^https://([^/:]+).*|\1|')
INNER_PORT=$(val GOTRUE_API_PORT)
INNER_PORT="${INNER_PORT:-9999}"
[ -n "$(val GOTRUE_SMTP_HOST)" ] || die "$SRC has no mail server set (GOTRUE_SMTP_HOST), so there is nothing to send with"
CORS=$(val GOTRUE_CORS_ALLOWED_HEADERS)

say "Checking that the Cabinetry email templates are live"
for t in magic-link confirmation; do
  curl -fsSL --max-time 20 "$SITE/auth-email/$t" | grep -q 'TokenHash' ||
    die "$SITE/auth-email/$t is not the Cabinetry email template yet; deploy the Cabinetry site first"
  echo "ok: $SITE/auth-email/$t"
done

say "Writing $ENVFILE (root-only)"
# Keep everything except what makes emails look and link like the other app's,
# its social sign-in providers, and any hook that would send mail instead.
awk -F= '
  $1 == "HOSTNAME" { next }
  $1 ~ /^(GOTRUE_SITE_URL|GOTRUE_URI_ALLOW_LIST|API_EXTERNAL_URL|GOTRUE_SMTP_ADMIN_EMAIL|GOTRUE_SMTP_SENDER_NAME|GOTRUE_CORS_ALLOWED_HEADERS)$/ { next }
  $1 ~ /^GOTRUE_MAILER_(TEMPLATES|SUBJECTS|URLPATHS)_/ { next }
  $1 ~ /^GOTRUE_HOOK_SEND_(EMAIL|SMS)_/ { next }
  $1 ~ /^GOTRUE_EXTERNAL_/ && $1 !~ /^GOTRUE_EXTERNAL_(EMAIL|PHONE|ANONYMOUS_USERS)_/ { next }
  { print }
' "$TMP" > "$TMP.new"
cat >> "$TMP.new" <<EOF
GOTRUE_SITE_URL=$SITE
GOTRUE_URI_ALLOW_LIST=$SITE,$SITE/**
API_EXTERNAL_URL=$API_EXT
GOTRUE_SMTP_ADMIN_EMAIL=$FROM
GOTRUE_SMTP_SENDER_NAME=$SENDER_NAME
GOTRUE_MAILER_TEMPLATES_MAGIC_LINK=$SITE/auth-email/magic-link
GOTRUE_MAILER_TEMPLATES_CONFIRMATION=$SITE/auth-email/confirmation
GOTRUE_MAILER_SUBJECTS_MAGIC_LINK=Your Cabinetry sign-in link
GOTRUE_MAILER_SUBJECTS_CONFIRMATION=Confirm your Cabinetry account
GOTRUE_MAILER_SUBJECTS_RECOVERY=Reset your Cabinetry sign-in
GOTRUE_MAILER_SUBJECTS_EMAIL_CHANGE=Confirm your new Cabinetry email
GOTRUE_MAILER_SUBJECTS_INVITE=You're invited to Cabinetry
GOTRUE_MAILER_URLPATHS_CONFIRMATION=$ROUTE/verify
GOTRUE_MAILER_URLPATHS_INVITE=$ROUTE/verify
GOTRUE_MAILER_URLPATHS_RECOVERY=$ROUTE/verify
GOTRUE_MAILER_URLPATHS_EMAIL_CHANGE=$ROUTE/verify
GOTRUE_CORS_ALLOWED_HEADERS=${CORS:+$CORS,}apikey,x-client-info
EOF
install -d -m 700 /srv/cabinetry-auth
install -m 600 "$TMP.new" "$ENVFILE"
echo "sender: $SENDER_NAME <$FROM>; links back to $SITE"

say "Starting container $NAME"
docker rm -f "$NAME" >/dev/null 2>&1 || true
if command -v ss >/dev/null && ss -ltn | awk '{print $4}' | grep -qE "[:.]$PORT\$"; then
  die "port $PORT is already in use here; pick another with --port"
fi
docker run -d --name "$NAME" --restart unless-stopped --network "$NET" \
  -p "127.0.0.1:$PORT:$INNER_PORT" --env-file "$ENVFILE" "$IMAGE" >/dev/null
for i in $(seq 1 30); do
  if curl -fsS --max-time 2 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then break; fi
  [ "$i" = 30 ] && { docker logs --tail 30 "$NAME" >&2 || true; die "$NAME did not answer on 127.0.0.1:$PORT/health within 30 seconds (its last log lines are above)"; }
  sleep 1
done
echo "$NAME is up on 127.0.0.1:$PORT"

say "Routing https://$HOST$ROUTE/ to it in Caddy"
BLOCK="$(printf '    %s\n    handle_path %s/* {\n        reverse_proxy 127.0.0.1:%s\n    }\n    %s' "$MARK_BEGIN" "$ROUTE" "$PORT" "$MARK_END")"
if ! caddy_ready; then
  echo "Caddy isn't running as a system service with $CADDYFILE here, so add this inside the"
  echo "site block for $HOST yourself, then reload Caddy:"
  echo
  echo "$BLOCK"
  die "the service is running, but it has no public route yet"
fi
FILES=$(caddy_files)
HAND=""
for f in $FILES; do
  if grep -qF "$MARK_BEGIN" "$f"; then
    # Ours from an earlier run: take it out, and put it back below with
    # this run's port.
    BACKUP=$(backup_caddy_file "$f")
    remove_marked_block "$f"
    echo "replacing the route this script added before in $f (backup: $BACKUP)"
  elif grep -qF "$ROUTE/*" "$f"; then
    HAND="$f"
  fi
done
if [ -n "$HAND" ]; then
  echo "already routed: $HAND has a $ROUTE/* route (added by hand), so Caddy is left as it is"
  echo "(it must send $ROUTE/* to 127.0.0.1:$PORT with the $ROUTE prefix stripped)"
else
  # The site block whose address list names the API host, opening on that
  # line, in the Caddyfile or any file it imports.
  FOUND=""
  for f in $FILES; do
    for n in $(awk -v h="$HOST" '
      /^[^#[:space:]][^#]*\{[[:space:]]*$/ {
        addr = $0; sub(/\{[[:space:]]*$/, "", addr); gsub(/,/, " ", addr)
        k = split(addr, a, /[[:space:]]+/)
        for (i = 1; i <= k; i++) {
          x = a[i]; sub(/^https?:\/\//, "", x); sub(/:[0-9]+$/, "", x)
          if (x == h) { print NR; break }
        }
      }' "$f"); do
      FOUND="$FOUND$f:$n
"
    done
  done
  FOUND=$(printf '%s' "$FOUND" | sed '/^$/d')
  if [ "$(printf '%s\n' "$FOUND" | sed '/^$/d' | wc -l)" != 1 ]; then
    echo "Add this inside the site block for $HOST yourself, then: sudo systemctl reload caddy"
    echo
    echo "$BLOCK"
    die "could not find exactly one site block for $HOST in $CADDYFILE or the files it imports (Caddy unchanged)"
  fi
  SITEFILE="${FOUND%:*}"
  LINE="${FOUND##*:}"
  BACKUP=$(backup_caddy_file "$SITEFILE")
  BLOCKFILE=$(mktemp)
  printf '%s\n' "$BLOCK" > "$BLOCKFILE"
  sed -i "${LINE}r $BLOCKFILE" "$SITEFILE"
  rm -f "$BLOCKFILE"
  caddy_reload_or_restore "$SITEFILE" "$BACKUP"
  echo "route added in $SITEFILE and Caddy reloaded (backup: $BACKUP)"
fi
sleep 2
if curl -fsS --max-time 10 "https://$HOST$ROUTE/health" >/dev/null 2>&1; then
  echo "ok: https://$HOST$ROUTE/health answers"
else
  echo "note: https://$HOST$ROUTE/health did not answer from this server; check it from a browser"
fi

say "Value for the Cabinetry build"
echo "VITE_SUPABASE_AUTH_URL=https://$HOST$ROUTE"
echo
echo "Your sign-in service's mail account must be allowed to send as $FROM."
echo "If the Caddy config is also kept in another repo, copy the cabinetry-auth"
echo "lines there too, or a later deploy of that file will drop the route."
