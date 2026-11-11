#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR/api"

: "${DB_DATABASE:?Set DB_DATABASE to a disposable test database.}"
: "${DB_USERNAME:?Set DB_USERNAME for the disposable test database.}"
: "${DB_PASSWORD:?Set DB_PASSWORD for the disposable test database.}"
export DB_CONNECTION=pgsql DB_HOST="${DB_HOST:-127.0.0.1}" DB_PORT="${DB_PORT:-5432}"
export DATABASE_URL= DB_URL= FORMY_EMAIL_TEST_DATABASE=pgsql

case "$DB_HOST" in
  127.0.0.1|localhost|::1) ;;
  *)
    echo "Refusing destructive tests against a non-loopback database host." >&2
    exit 1
    ;;
esac

if [ "$DB_DATABASE" != formy_email_test ]; then
  echo "Refusing destructive tests outside the disposable formy_email_test database." >&2
  exit 1
fi

# phpunit.xml's <server> values override shell DB_CONNECTION/DB_DATABASE.
# Derive a temporary configuration beside it so all other settings and
# relative paths stay identical, without making normal tests use a real DB.
config="$(mktemp "$ROOT_DIR/api/.phpunit-email-postgres.XXXXXX")"
trap 'rm -f "$config"' EXIT
php -r '
    $document = new DOMDocument();
    $document->load("phpunit.xml");
    foreach ($document->getElementsByTagName("server") as $server) {
        $name = $server->getAttribute("name");
        if (in_array($name, ["DB_CONNECTION", "DB_DATABASE"], true)) {
            $server->setAttribute("value", getenv($name));
            $server->setAttribute("force", "true");
        }
    }
    $document->save($argv[1]);
' "$config"

if [ "$#" -eq 0 ] || [[ "$1" == -* ]]; then
  set -- \
    tests/Feature/Email \
    tests/Feature/Admin/Backoffice/Email*Test.php \
    tests/Feature/TestingDatabaseSafetyTest.php \
    "$@"
fi

php -d memory_limit=-1 vendor/bin/pest --configuration "$config" "$@"
