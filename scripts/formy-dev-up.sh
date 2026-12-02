#!/usr/bin/env bash
#
# Formy dev bootstrap. One-command Phase 0 entry point.
#
# - Creates api/.env and client/.env from upstream examples (via scripts/setup-env.sh --docker)
#   if they don't exist, generating APP_KEY and JWT_SECRET.
# - Layers Formy-specific env on top from .env.formy.example files.
# - Brings up Postgres + API + client + ingress via upstream docker-compose.dev.yml
#   with the docker-compose.formy.yml overlay (APP_NAME, FORMY_* env, Hebrew defaults).
# - Self-heals missing API vendor dependencies (composer container, only when required).
# - Waits for DB health, runs `php artisan migrate --seed`, prints URLs.
# - Keeps Redis out of local dev (sync queue, file cache/session).
#
# Idempotent: safe to re-run. Does not overwrite existing .env values.

if [ -z "${BASH_VERSION:-}" ]; then
  exec /usr/bin/env bash "$0" "$@"
fi

set -euo pipefail

SCRIPT_SOURCE="${BASH_SOURCE[0]:-$0}"
ROOT_DIR="$(cd "$(dirname "$SCRIPT_SOURCE")/.." && pwd)"
cd "$ROOT_DIR"

log() { printf '\n\033[1;32m==>\033[0m %s\n' "$*"; }

is_truthy() {
  case "${1:-}" in
    1|true|TRUE|True|yes|YES|on|ON)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

print_usage() {
  cat <<'EOF'
Usage: ./scripts/formy-dev-up.sh [--attach] [--no-attach] [--help]

  --attach, --follow-logs  Follow docker compose logs after bootstrap completes.
  --no-attach              Disable log following even if FORMY_DEV_ATTACH_LOGS is set.
  -h, --help               Show this help.

Environment:
  FORMY_DEV_ATTACH_LOGS=true   Same as --attach.
  FORMY_DEV_LOG_TAIL=200       Existing log lines to print before following.
EOF
}

ATTACH_LOGS=false
ATTACH_LOG_TAIL="${FORMY_DEV_LOG_TAIL:-200}"

if is_truthy "${FORMY_DEV_ATTACH_LOGS:-false}"; then
  ATTACH_LOGS=true
fi

while [ "$#" -gt 0 ]; do
  case "$1" in
    --attach|--follow-logs)
      ATTACH_LOGS=true
      ;;
    --no-attach)
      ATTACH_LOGS=false
      ;;
    -h|--help)
      print_usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      print_usage >&2
      exit 1
      ;;
  esac
  shift
done

is_port_free() {
  local port="$1"
  ! lsof -iTCP:"$port" -sTCP:LISTEN -n -P >/dev/null 2>&1
}

get_container_published_port() {
  local container="$1"
  local container_port="$2"

  docker port "$container" "${container_port}/tcp" 2>/dev/null | head -n1 | awk -F: '{print $NF}' || true
}

is_port_bound_to_container() {
  local port="$1"
  local container="$2"
  local container_port="$3"
  local current

  current="$(get_container_published_port "$container" "$container_port")"
  [ -n "$current" ] && [ "$current" = "$port" ]
}

pick_free_port() {
  local start="$1"
  local end="$2"
  local port

  for ((port=start; port<=end; port++)); do
    if is_port_free "$port"; then
      echo "$port"
      return 0
    fi
  done

  return 1
}

choose_port() {
  local var_name="$1"
  local default_start="$2"
  local default_end="$3"
  local container_name="$4"
  local container_port="$5"
  local requested="${!var_name:-}"
  local existing
  local picked

  # Reuse current container binding if already running (stable reruns).
  existing="$(get_container_published_port "$container_name" "$container_port")"
  if [ -n "$existing" ]; then
    printf -v "$var_name" '%s' "$existing"
    export "$var_name"
    return 0
  fi

  if [ -n "$requested" ]; then
    if is_port_bound_to_container "$requested" "$container_name" "$container_port" || is_port_free "$requested"; then
      printf -v "$var_name" '%s' "$requested"
      export "$var_name"
      return 0
    fi
    log "$var_name=$requested is already in use; selecting the next free port"
    default_start="$((requested + 1))"
  fi

  picked="$(pick_free_port "$default_start" "$default_end")" || {
    echo "Could not find a free port for $var_name in range $default_start-$default_end" >&2
    exit 1
  }

  printf -v "$var_name" '%s' "$picked"
  export "$var_name"
}

# --- 1. Base env from upstream ------------------------------------------------
if [ ! -f api/.env ] || [ ! -f client/.env ]; then
  log "Bootstrapping .env files via upstream scripts/setup-env.sh --docker"
  bash scripts/setup-env.sh --docker
else
  log ".env files already exist; skipping upstream setup-env.sh"
fi

# --- 2. Layer Formy overrides -------------------------------------------------
apply_formy_env() {
  local target="$1"
  local source="$2"
  [ -f "$source" ] || return 0
  while IFS= read -r line || [ -n "$line" ]; do
    [[ -z "$line" || "$line" =~ ^[[:space:]]*# ]] && continue
    local key="${line%%=*}"
    if grep -qE "^${key}=" "$target"; then
      local current
      current="$(grep -E "^${key}=" "$target" | head -n1)"
      if [ "$current" = "$line" ]; then
        continue
      fi
      if [[ "$OSTYPE" == "darwin"* ]]; then
        sed -i '' "s|^${key}=.*|${line}|" "$target"
      else
        sed -i "s|^${key}=.*|${line}|" "$target"
      fi
    else
      printf '\n%s\n' "$line" >> "$target"
    fi
  done < "$source"
}

log "Layering Formy env overrides"
apply_formy_env api/.env api/.env.formy.example
apply_formy_env client/.env client/.env.formy.example

# --- 3. Auth-default mode (local actor is opt-in) ----------------------------
if is_truthy "${FORMY_DEV_LOCAL_ACTOR:-false}"; then
  export FORMY_ACTOR_PROVIDER=local
  export NUXT_PUBLIC_AUTH_PROVIDER=local
  export NUXT_PUBLIC_LOCAL_ACTOR_MODE=true
  log "Local actor mode enabled (FORMY_DEV_LOCAL_ACTOR=true)"
else
  export FORMY_ACTOR_PROVIDER=auth
  export NUXT_PUBLIC_AUTH_PROVIDER=auth
  export NUXT_PUBLIC_LOCAL_ACTOR_MODE=false
  log "Auth-default mode enabled (set FORMY_DEV_LOCAL_ACTOR=true for local actor)"
fi

# --- 4. Pick free host ports --------------------------------------------------
choose_port FORMY_API_PORT 8082 8999 opnform-ingress 80
choose_port FORMY_UI_PORT 3300 3399 opnform-client 3000
choose_port FORMY_UI_HMR_PORT 24679 24779 opnform-client 24678
choose_port FORMY_DB_PORT 55432 55532 opnform-db 5432

log "Using host ports: API=$FORMY_API_PORT, UI=$FORMY_UI_PORT, UI_HMR=$FORMY_UI_HMR_PORT, DB=$FORMY_DB_PORT"

# --- 5. Docker compose up -----------------------------------------------------
COMPOSE_FILES=(-f docker-compose.dev.yml -f docker-compose.formy.yml)

log "Starting containers (no Redis; pg + api + client + ingress)"
docker compose "${COMPOSE_FILES[@]}" up -d

# --- 6. Wait for DB health ----------------------------------------------------
log "Waiting for Postgres to become healthy"
for i in {1..60}; do
  status=$(docker inspect --format '{{.State.Health.Status}}' opnform-db 2>/dev/null || echo "starting")
  if [ "$status" = "healthy" ]; then
    echo "Postgres healthy."
    break
  fi
  sleep 2
  [ "$i" -eq 60 ] && { echo "Postgres did not become healthy in time."; exit 1; }
done

# --- 7. Ensure API dependencies ------------------------------------------------
if [ ! -f api/vendor/autoload.php ] || [ ! -f api/vendor/laragear/two-factor/src/Models/TwoFactorAuthentication.php ]; then
  log "API vendor packages are incomplete; running composer install in a composer container"
  docker run --rm \
    -u "$(id -u):$(id -g)" \
    -v "$ROOT_DIR/api:/app" \
    -w /app \
    composer:2 \
    composer install --no-interaction --prefer-dist --ignore-platform-reqs
fi

# --- 8. Clear route/config caches --------------------------------------------
# Stale route/config cache can survive env flips and local branch switches.
# Always clear before migrating so runtime settings are applied immediately.
log "Clearing route/config/cache"
docker compose "${COMPOSE_FILES[@]}" exec -T api php artisan route:clear || true
docker compose "${COMPOSE_FILES[@]}" exec -T api php artisan config:clear || true
docker compose "${COMPOSE_FILES[@]}" exec -T api php artisan cache:clear || true

# --- 9. Migrate + seed --------------------------------------------------------
log "Running migrations and FormyLocalSeeder (FORMY_LOCAL_SEED=true)"
docker compose "${COMPOSE_FILES[@]}" exec -T api php artisan migrate --force --seed

# --- 10. Summary --------------------------------------------------------------
if [ "${NUXT_PUBLIC_LOCAL_ACTOR_MODE}" = "true" ]; then
  NEXT_STEP="Next: open http://localhost:${FORMY_UI_PORT} — you should land on the dashboard shell with no /setup or /register redirect."
else
  NEXT_STEP="Next: open http://localhost:${FORMY_UI_PORT} — sign in with local@formy.test / Abcd@1234 (set FORMY_DEV_LOCAL_ACTOR=true for no-login local actor mode)."
fi

cat <<EOF

$(tput bold)Formy is up.$(tput sgr0)

  Frontend:  http://localhost:${FORMY_UI_PORT}
  API:       http://localhost:${FORMY_API_PORT}         (via ingress)
  Postgres:  localhost:${FORMY_DB_PORT}           (user/db: forge)

  Redis:     not running in dev (queue=sync, cache=file, session=file)
  Seeded:    1 user, 1 workspace, 0 forms (setup_required = false)

$NEXT_STEP
EOF

if [ "$ATTACH_LOGS" = "true" ]; then
  log "Following compose logs (tail=${ATTACH_LOG_TAIL}). Press Ctrl+C to stop log streaming; containers keep running."
  set +e
  docker compose "${COMPOSE_FILES[@]}" logs -f --tail "$ATTACH_LOG_TAIL"
  rc=$?
  set -e

  if [ "$rc" -ne 0 ] && [ "$rc" -ne 130 ]; then
    exit "$rc"
  fi
fi
