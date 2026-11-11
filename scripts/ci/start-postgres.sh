#!/usr/bin/env bash
# Starts the Postgres that the schema checks in .github/workflows/formy-ci.yml
# share: Docker's official postgres:16 on 127.0.0.1:5432, with the database,
# user and password those steps use.
#
# A step rather than a service container. A service's image is pulled before
# the first step, from Docker Hub alone, and the job fails if Docker Hub turns
# the runner away; scripts/ci/pull-image.sh tries every registry that serves
# the image. It is published on loopback only, since a runner outside GitHub's
# fleet can have a public address.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
bash "$here/pull-image.sh" postgres:16

docker run -d --pull never --name formy-ci-postgres -p 127.0.0.1:5432:5432 \
  -e POSTGRES_DB=formy_email_test -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres \
  postgres:16 >/dev/null

# Ready once it takes TCP connections: the image's first start initialises the
# database with a server that listens on its socket only, then restarts it.
for _ in $(seq 1 60); do
  if docker exec formy-ci-postgres pg_isready -q -h 127.0.0.1 -U postgres -d formy_email_test; then
    echo "Postgres is up on 127.0.0.1:5432"
    exit 0
  fi
  sleep 2
done
docker logs formy-ci-postgres >&2 || true
echo "::error::Postgres did not take connections within 120 seconds" >&2
exit 1
