#!/usr/bin/env bash
# Product stills for blog figures, from a local stack that behaves like production.
#
#   heavy-run.sh "images: blog stills build" -- client/scripts/seo/page-images/captures/run-blog-stills.sh build
#   heavy-run.sh "images: blog stills capture" -- client/scripts/seo/page-images/captures/run-blog-stills.sh capture [--only id,id] [--keep-db] [--trace]
#
# (heavy-run.sh is ~/.cache/formy-heavy/heavy-run.sh on Tomer's Mac; run both from the repository root.)
#
# build    the production client build (client/.output), the same as the image's.
# capture  one stack session: PostgreSQL (the checkout's codex-worktree container),
#          migrated afresh with the E2E seed (--keep-db only migrates, keeping
#          earlier runs' forms; a fresh database also renews the Lite plan's 25
#          signed responses a month), the API on `php -S` with workers, the built
#          client on node (and the same build once more as the PDF renderer, see
#          below), then blog-stills.mjs (seed, then every still; --trace keeps
#          every step's end screen in logs/steps), then everything stops again
#          (trap EXIT). The database volume is kept; scripts/codex-worktree-destroy.sh
#          removes it. Stills, manifest.json and contact-sheet.png go to
#          $FORMY_STILLS_OUT/<run id>/ (default ~/.cache/formy-lanee/captures).
#
# The PDF renderer is a second process of the same client build whose public app
# URL is production's (https://formy.co.il): a signed PDF's certificate prints
# its verify link on that URL, as production's PDFs do. The API calls it
# (POST /__pdf/render), and one scene loads a page from it: the embed code names
# the app's address, so blog-stills.mjs opens that share page in a browser of
# its own that resolves formy.co.il to this process (FORMY_STILLS_PRODUCTION_UI).
# Its port is 44000 + the checkout's codex hash, outside the codex-worktree port
# ranges.
#
# The stack is local only: the API and the client listen on 127.0.0.1, and
# blog-stills.mjs refuses any other host. Env knobs (defaults in brackets):
#   FORMY_NODE_BIN   [~/.cache/formy-node/node-v<client/.nvmrc>-darwin-arm64/bin/node]
#   FORMY_PHP_BIN    [/opt/homebrew/opt/php@8.3/bin/php]
#   FORMY_PDF_TOOLS  [~/.cache/formy-lanee/pdf-tools/node_modules] a node_modules with puppeteer
#                    (mkdir -p ~/.cache/formy-lanee/pdf-tools && cd $_ && PUPPETEER_SKIP_DOWNLOAD=true npm i puppeteer@25.13.0)
#   FORMY_PDF_CHROME [Playwright's Chromium for client/node_modules/playwright]
#   FORMY_STILLS_OUT [~/.cache/formy-lanee/captures]
#   FORMY_STILLS_PDF_PORT [44000 + the codex hash] the PDF renderer's port
#   FORMY_STILLS_TMP [~/.cache/formy-lanee/tmp] TMPDIR for the build, PDF rendering and pdftoppm
set -euo pipefail

HERE=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(git -C "$HERE" rev-parse --show-toplevel)
API="$ROOT/api"
CLIENT="$ROOT/client"
NODE_VERSION=$(tr -d '[:space:]v' <"$CLIENT/.nvmrc")
NODE_BIN=${FORMY_NODE_BIN:-$HOME/.cache/formy-node/node-v$NODE_VERSION-darwin-arm64/bin/node}
PHP_BIN=${FORMY_PHP_BIN:-/opt/homebrew/opt/php@8.3/bin/php}
PDF_TOOLS=${FORMY_PDF_TOOLS:-$HOME/.cache/formy-lanee/pdf-tools/node_modules}
OUT_ROOT=${FORMY_STILLS_OUT:-$HOME/.cache/formy-lanee/captures}
WORK_TMP=${FORMY_STILLS_TMP:-$HOME/.cache/formy-lanee/tmp}
BUILD_STAMP="$CLIENT/.output/blog-stills-build.json"
API_WORKERS=6

die() { echo "run-blog-stills: $*" >&2; exit 1; }
say() { echo "[run-blog-stills $(date +%H:%M:%S)] $*"; }

[ -x "$NODE_BIN" ] || die "no node at $NODE_BIN (set FORMY_NODE_BIN)"
[ -x "$PHP_BIN" ] || die "no php at $PHP_BIN (set FORMY_PHP_BIN)"
[ "$("$NODE_BIN" -v)" = "v$NODE_VERSION" ] || die "node $("$NODE_BIN" -v) is not client/.nvmrc's v$NODE_VERSION"
mkdir -p "$WORK_TMP"
export TMPDIR="$WORK_TMP"
export PATH="$(dirname "$PHP_BIN"):$(dirname "$NODE_BIN"):$PATH"
unset SENTRY_AUTH_TOKEN

# codex-worktree-lib.sh finds the checkout from $0, so it runs as a script in scripts/.
codex() {
  CODEX_NODE_BIN="$NODE_BIN" sh -c "set -eu; . '$ROOT/scripts/codex-worktree-lib.sh'; $1" "$ROOT/scripts/run-blog-stills"
}

set_env_key() {
  local file=$1 key=$2 value=$3
  grep -v "^$key=" "$file" >"$file.blog-stills" || true
  printf '%s=%s\n' "$key" "$value" >>"$file.blog-stills"
  mv "$file.blog-stills" "$file"
}

# What the build reads: the client tree at HEAD without its tests and scripts,
# plus any uncommitted change outside client/scripts and client/test.
client_build_key() {
  {
    git -C "$ROOT" ls-tree HEAD client/ | grep -v -E $'\tclient/(test|scripts)$'
    git -C "$ROOT" status --porcelain -- client | grep -v -E '^.. "?client/(test|scripts)/' || true
  } | shasum | awk '{ print $1 }'
}

default_chrome() {
  local revision
  revision=$("$NODE_BIN" -e "const b = require('$CLIENT/node_modules/playwright-core/browsers.json').browsers.find((x) => x.name === 'chromium'); process.stdout.write(b.revision)")
  echo "$HOME/Library/Caches/ms-playwright/chromium-$revision/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
}

build() {
  codex write_codex_env_files
  say "production client build (node $("$NODE_BIN" -v)); key $(client_build_key)"
  local started=$SECONDS key
  key=$(client_build_key)
  (
    cd "$CLIENT"
    set -a
    . ./.env.codex
    set +a
    NODE_OPTIONS="--max-old-space-size=5632" "$NODE_BIN" ./scripts/build.mjs
  )
  printf '{"key":"%s","head":"%s","builtAt":"%s","seconds":%s}\n' "$key" "$(git -C "$ROOT" rev-parse HEAD)" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$((SECONDS - started))" >"$BUILD_STAMP"
  say "built in $((SECONDS - started)) s"
}

API_PID=
CLIENT_PID=
PDF_PID=
PDF_PORT=
DB_STARTED=

listeners() { lsof -nP -iTCP:"$1" -sTCP:LISTEN -t 2>/dev/null || true; }

stop_group() {
  local pid=$1
  [ -n "$pid" ] || return 0
  kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
}

# Frees a port, but only from processes this checkout started.
free_port() {
  local port=$1 pid cwd
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    [ -n "$(listeners "$port")" ] || return 0
    for pid in $(listeners "$port"); do
      cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')
      case "$cwd" in
        "$ROOT"*) kill -TERM "$pid" 2>/dev/null || true ;;
        *) echo "run-blog-stills: port $port is held by pid $pid ($cwd), not this checkout" >&2; return 1 ;;
      esac
    done
    sleep 1
  done
  [ -z "$(listeners "$port")" ]
}

teardown() {
  local status=$?
  set +e
  trap - EXIT INT TERM
  say "stopping the stack"
  stop_group "$CLIENT_PID"
  stop_group "$PDF_PID"
  stop_group "$API_PID"
  sleep 1
  free_port "$CODEX_APP_PORT"
  [ -n "$PDF_PORT" ] && free_port "$PDF_PORT"
  free_port "$CODEX_API_PORT"
  [ -n "$DB_STARTED" ] && codex 'codex_compose stop db' >/dev/null 2>&1
  # The API's cached config would pin this run's paths and env for the next host Pest run.
  rm -f "$API"/bootstrap/cache/*.php
  say "stack stopped (database volume kept)"
  exit "$status"
}

wait_url() {
  local url=$1 label=$2 log=$3 seconds=$4 code
  for _ in $(seq "$seconds"); do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$url" || true)
    case "$code" in [1-4][0-9][0-9]) return 0 ;; esac
    sleep 1
  done
  tail -40 "$log" >&2
  die "$label did not answer at $url"
}

capture() {
  local fresh_db=1 args=()
  while [ $# -gt 0 ]; do
    case "$1" in
      --fresh-db) fresh_db=1 ;;
      --keep-db) fresh_db=0 ;;
      *) args+=("$1") ;;
    esac
    shift
  done
  [ ! -e /tmp/mac-critical ] || die "/tmp/mac-critical exists; not starting the stack"
  [ -f "$API/vendor/autoload.php" ] || die "api/vendor is missing: composer install in api/ (heavy)"
  [ -f "$CLIENT/.output/server/index.mjs" ] || die "no client build: run '$0 build' (heavy)"
  [ -f "$BUILD_STAMP" ] && [ "$(sed -n 's/.*"key":"\([0-9a-f]*\)".*/\1/p' "$BUILD_STAMP")" = "$(client_build_key)" ] \
    || die "the client build is not of this client tree: run '$0 build' (heavy)"
  [ -d "$PDF_TOOLS/puppeteer" ] || die "no puppeteer in $PDF_TOOLS (see the header)"
  local chrome=${FORMY_PDF_CHROME:-$(default_chrome)}
  [ -x "$chrome" ] || die "no Chrome at $chrome (set FORMY_PDF_CHROME)"

  codex write_codex_env_files
  # shellcheck disable=SC1091
  . "$ROOT/.e2e/codex/env"
  local run_id logs pdf_secret
  run_id=${FORMY_STILLS_RUN_ID:-$(TZ=Asia/Jerusalem date +%Y%m%d-%H%M%S)}
  logs="$OUT_ROOT/$run_id/logs"
  mkdir -p "$logs"
  pdf_secret=$(openssl rand -hex 24)

  # As production: plans exist (pricing is on when a Paddle key is set; no Paddle
  # call is made), share links show the real domain, and responses render as PDF.
  local api_env="$API/.env.codex" client_env="$CLIENT/.env.codex"
  set_env_key "$api_env" PADDLE_API_KEY codex-only-dummy-paddle-key
  set_env_key "$api_env" PRICING_ENABLED true
  set_env_key "$api_env" FRONT_URL https://formy.co.il
  set_env_key "$api_env" FORMY_PDF_ENABLED true
  set_env_key "$api_env" FORMY_PDF_DRIVER browsershot
  set_env_key "$api_env" FORMY_PDF_NODE_BINARY "$NODE_BIN"
  set_env_key "$api_env" FORMY_PDF_NPM_BINARY "$(dirname "$NODE_BIN")/npm"
  set_env_key "$api_env" FORMY_PDF_NODE_MODULE_PATH "$PDF_TOOLS"
  set_env_key "$api_env" FORMY_PDF_CHROME_PATH "\"$chrome\""
  PDF_PORT=${FORMY_STILLS_PDF_PORT:-$((CODEX_APP_PORT + 12000))}
  set_env_key "$api_env" FORMY_PDF_NUXT_INTERNAL_BASE "http://127.0.0.1:$PDF_PORT"
  set_env_key "$api_env" FORMY_PDF_SIGNING_SECRET "$pdf_secret"
  set_env_key "$api_env" FORMY_PDF_TIMEOUT 90
  set_env_key "$client_env" NUXT_FORMY_PDF_SIGNING_SECRET "$pdf_secret"
  # The product switches that shape these screens, as formy.co.il reports them
  # (GET /api/content/feature-flags, 2026-11-12): a self-hosted build with public
  # sign-up and the upstream v2 surfaces on. Official upstream templates stay
  # off, as they are on any stack that is not self-hosted (no catalog fetch).
  set_env_key "$api_env" SELF_HOSTED true
  set_env_key "$api_env" SHOW_OFFICIAL_TEMPLATES false
  set_env_key "$api_env" FORMY_ALLOW_PUBLIC_REGISTRATION true
  for flag in INPUT_MASKS SELECT_OPTION_IMAGES SDK_BRIDGE AUTO_NEXT OVERLAY_SCROLLBARS; do
    set_env_key "$api_env" "FORMY_V2_$flag" true
  done
  # The feature pages' integrations, as production offers them: Morning is on,
  # and Google Sheets is listed once an OAuth client is set. These client
  # values are stand-ins that never reach Google: the scenes connect no
  # account (the Sheets scene's account is a local database row).
  set_env_key "$api_env" MORNING_INTEGRATION_ENABLED true
  set_env_key "$api_env" GOOGLE_CLIENT_ID codex-only-dummy-google-client
  set_env_key "$api_env" GOOGLE_CLIENT_SECRET codex-only-dummy-google-secret

  trap teardown EXIT INT TERM
  say "database (compose project $CODEX_COMPOSE_PROJECT)"
  DB_STARTED=1
  codex ensure_codex_database
  rm -f "$API"/bootstrap/cache/*.php
  if [ "$fresh_db" = 1 ] || ! codex database_is_migrated; then
    say "migrate:fresh --seed (E2ETestSeeder)"
    (cd "$API" && APP_ENV=codex "$PHP_BIN" artisan migrate:fresh --seed '--seeder=Database\Seeders\E2ETestSeeder' --force --env=codex) >"$logs/migrate.log" 2>&1
  else
    say "migrate"
    (cd "$API" && APP_ENV=codex "$PHP_BIN" artisan migrate --force --env=codex) >"$logs/migrate.log" 2>&1
  fi

  free_port "$CODEX_API_PORT" || die "API port $CODEX_API_PORT is busy"
  free_port "$CODEX_APP_PORT" || die "UI port $CODEX_APP_PORT is busy"
  free_port "$PDF_PORT" || die "PDF renderer port $PDF_PORT is busy"
  # Each server gets its own process group (set -m) for teardown to stop whole;
  # disown keeps bash from reporting their ends.
  set -m
  # php -S with workers: a PDF render calls back into the API while a request is open.
  (
    cd "$API/public"
    exec env APP_ENV=codex PHP_CLI_SERVER_WORKERS=$API_WORKERS "$PHP_BIN" -d max_execution_time=180 -d memory_limit=512M \
      -S "127.0.0.1:$CODEX_API_PORT" "$API/vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php"
  ) >"$logs/api.log" 2>&1 &
  API_PID=$!
  disown "$API_PID"
  (
    cd "$CLIENT"
    set -a
    . ./.env.codex
    set +a
    exec env NODE_ENV=production NITRO_HOST=127.0.0.1 NITRO_PORT="$CODEX_APP_PORT" HOST=127.0.0.1 PORT="$CODEX_APP_PORT" \
      "$NODE_BIN" .output/server/index.mjs
  ) >"$logs/client.log" 2>&1 &
  CLIENT_PID=$!
  disown "$CLIENT_PID"
  (
    cd "$CLIENT"
    set -a
    . ./.env.codex
    set +a
    exec env NODE_ENV=production NUXT_PUBLIC_APP_URL=https://formy.co.il NITRO_HOST=127.0.0.1 NITRO_PORT="$PDF_PORT" HOST=127.0.0.1 PORT="$PDF_PORT" \
      "$NODE_BIN" .output/server/index.mjs
  ) >"$logs/pdf-renderer.log" 2>&1 &
  PDF_PID=$!
  disown "$PDF_PID"
  set +m
  say "API $CODEX_API_BASE_URL (pid $API_PID), UI $CODEX_APP_URL (pid $CLIENT_PID), PDF renderer http://127.0.0.1:$PDF_PORT (pid $PDF_PID)"
  wait_url "$CODEX_API_HEALTH_URL" "the API" "$logs/api.log" 120
  wait_url "$CODEX_APP_HEALTH_URL" "the UI" "$logs/client.log" 120
  wait_url "http://127.0.0.1:$PDF_PORT/robots.txt" "the PDF renderer" "$logs/pdf-renderer.log" 120
  for path in /login /forms/create /templates; do curl -s -o /dev/null --max-time 60 "$CODEX_APP_URL$path" || true; done
  curl -s --max-time 20 "$CODEX_API_BASE_URL/content/feature-flags" >"$logs/feature-flags.json" || true

  say "stills -> $OUT_ROOT/$run_id"
  (
    cd "$CLIENT"
    export FORMY_STILLS_COMMAND="client/scripts/seo/page-images/captures/run-blog-stills.sh capture${args[*]+ ${args[*]}}"
    export FORMY_STILLS_PRODUCTION_UI="http://127.0.0.1:$PDF_PORT"
    "$NODE_BIN" scripts/seo/page-images/captures/blog-stills.mjs \
      --base-url "$CODEX_APP_URL" --api-url "$CODEX_API_BASE_URL" --out "$OUT_ROOT/$run_id" \
      --php "$PHP_BIN" ${args[@]+"${args[@]}"}
  ) 2>&1 | tee "$logs/stills.log"
}

case "${1:-}" in
  build) shift; build "$@" ;;
  capture) shift; capture "$@" ;;
  *) sed -n '2,25p' "$0"; exit 2 ;;
esac
