#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  printf 'Docker Compose is required to run the API test suite.\n' >&2
  exit 1
fi

if ! docker compose ps --status running --services | grep -qx 'api'; then
  printf 'The API container is not running. Start the development stack first:\n\n  docker compose -f docker-compose.dev.yml up -d\n\n' >&2
  exit 1
fi

expected_php_version="$(tr -d '[:space:]' < "$ROOT_DIR/.php-version")"
actual_php_version="$(docker compose exec -T api php -r 'echo PHP_MAJOR_VERSION, ".", PHP_MINOR_VERSION;')"
if [[ "$actual_php_version" != "$expected_php_version" ]]; then
  printf 'API PHP version mismatch: expected %s, found %s.\n' "$expected_php_version" "$actual_php_version" >&2
  exit 1
fi

# Several suites read files that live outside ./api and resolve them as
# siblings of the app root. Those siblings arrive as bind mounts declared in
# docker-compose.dev.yml, so a container started from the plain
# docker-compose.yml runs the suite happily and then fails deep inside an
# unrelated-looking assertion with "file does not exist". Check up front and
# say which command to run, rather than letting the person debug a test that
# is not broken.
missing_siblings=()
for sibling in \
  client/test/fixtures \
  client/i18n/lang \
  client/pages \
  client/composables \
  client/data/templates \
  client/public/files \
  docs \
  infra/terraform \
  services/docs-engine/app/generate \
  docker/php-fpm-entrypoint \
  docker/Dockerfile.api \
  .github/workflows/deploy-prod.yml
do
  if ! docker compose exec -T api test -e "/usr/share/nginx/${sibling}" 2>/dev/null; then
    missing_siblings+=("$sibling")
  fi
done

if (( ${#missing_siblings[@]} > 0 )); then
  printf 'The running API container is missing files the test suite reads:\n' >&2
  printf '  - %s\n' "${missing_siblings[@]}" >&2
  printf '\nThis happens when the container was started without the development\ncompose file. Recreate it with:\n\n  docker compose -f docker-compose.dev.yml up -d api\n\n' >&2
  exit 1
fi

cache_prefix="/tmp/formy-test-$$"
cache_files=(
  "${cache_prefix}-config.php"
  "${cache_prefix}-events.php"
  "${cache_prefix}-packages.php"
  "${cache_prefix}-routes.php"
  "${cache_prefix}-services.php"
)
compiled_views_path="${cache_prefix}-views"

cleanup_test_caches() {
  local exit_code=$?
  docker compose exec -T api rm -f "${cache_files[@]}" >/dev/null 2>&1 || true
  docker compose exec -T api rm -rf "$compiled_views_path" >/dev/null 2>&1 || true
  exit "$exit_code"
}
trap cleanup_test_caches EXIT

docker compose exec -T api mkdir -p "$compiled_views_path"

docker compose exec -T \
  -e MAIL_MAILER=array \
  -e LOG_CHANNEL=null \
  -e APP_CONFIG_CACHE="${cache_files[0]}" \
  -e APP_EVENTS_CACHE="${cache_files[1]}" \
  -e APP_PACKAGES_CACHE="${cache_files[2]}" \
  -e APP_ROUTES_CACHE="${cache_files[3]}" \
  -e APP_SERVICES_CACHE="${cache_files[4]}" \
  -e VIEW_COMPILED_PATH="$compiled_views_path" \
  api vendor/bin/pest \
  --fail-on-deprecation \
  --fail-on-phpunit-deprecation \
  --fail-on-warning \
  --fail-on-notice \
  "$@"