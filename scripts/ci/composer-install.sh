#!/usr/bin/env bash
# Installs the API's Composer dependencies for CI, and starts over when an
# attempt stalls.
#
#   (cd api && bash ../scripts/ci/composer-install.sh)
#
# A healthy install takes about 20 seconds on every runner. Three took 11 to
# 12 minutes on Ubicloud runners on 13 and 14 Nov 2026 (Postgres tests:
# consent in run 43406263773, native in 43552912480 and sdk in 43635245383):
# every download started at once, then nothing more for minutes. Composer
# retries a download that times out, but one that still receives now and then
# runs for 300 seconds before it does (CURLOPT_TIMEOUT; its stall check,
# COMPOSER_HTTP_STALL_TIMEOUT, catches only silence), and each of those stalls
# took about two such waits. A fresh attempt opens fresh connections, so this
# script stops an attempt that runs past FORMY_COMPOSER_ATTEMPT_SECONDS and
# tries again, three times in all.
#
# Stopping an attempt is safe. timeout signals Composer's whole process group;
# Composer cleans up its downloads on SIGTERM, keeps every finished download
# in its cache for the next attempt, and empties a package's directory before
# it extracts the package there.
#
# Env:
#   FORMY_COMPOSER_ATTEMPT_SECONDS  how long one attempt may run (default 120)
#   FORMY_COMPOSER_RETRY_PAUSE      seconds before the second attempt, doubled
#                                   before the third (default 5)
set -euo pipefail

limit="${FORMY_COMPOSER_ATTEMPT_SECONDS:-120}"
pause="${FORMY_COMPOSER_RETRY_PAUSE:-5}"

if [ "$#" -ne 0 ]; then
  echo "usage: bash scripts/ci/composer-install.sh (run it in api/)" >&2
  exit 2
fi
case "$limit" in
  '' | *[!0-9]* | 0*)
    echo "::error::FORMY_COMPOSER_ATTEMPT_SECONDS must be a whole number of seconds, at least 1" >&2
    exit 2
    ;;
esac
case "$pause" in
  '' | *[!0-9]*)
    echo "::error::FORMY_COMPOSER_RETRY_PAUSE must be a whole number of seconds" >&2
    exit 2
    ;;
esac

# Runners have GNU timeout; a Mac may not, and then an attempt is unbounded.
bounded() {
  if command -v timeout >/dev/null 2>&1; then
    timeout -k 10 "$limit" "$@"
  else
    "$@"
  fi
}

for attempt in 1 2 3; do
  status=0
  bounded composer install --no-interaction --no-progress --prefer-dist || status=$?
  if [ "$status" -eq 0 ]; then
    exit 0
  fi
  if [ "$status" -eq 124 ] || [ "$status" -eq 137 ]; then
    echo "::warning::composer install did not finish within $limit seconds (attempt $attempt of 3)" >&2
  else
    echo "::warning::composer install failed with exit code $status (attempt $attempt of 3)" >&2
  fi
  if [ "$attempt" != 3 ]; then
    sleep $((attempt * pause))
  fi
done
echo "::error::composer install did not succeed in 3 attempts" >&2
exit 1
