#!/usr/bin/env bash
#
# Waits until formy-api runs this release, so the workers roll only after it.
#
# infra/terraform runs this between the api's update and the updates of the
# services that run the api image as workers (formy-queue,
# formy-queue-documents, formy-scheduler): terraform_data.api_rollout, which
# they depend on. Those workers do not migrate; their entrypoint waits up to
# 300s for the api to have migrated and then exits, so a worker that rolls
# before the api is left waiting on a migration that may never run. On
# 30 Oct 2026 an apply failed at aws_lb, after the queue and the scheduler had
# rolled and before the api had, and both waited until the migration was run
# by hand.
#
# Returns 0 once the api's deployment of TASK_DEFINITION has COMPLETED: every
# task of it booted (in the api entrypoint, only after this release's
# migrations ran and nothing is left pending), passed its health checks and
# replaced the previous release. Returns 1 when that deployment FAILED, when
# ECS rolled it back or replaced it, or when it did not complete within
# TIMEOUT_SECONDS. A failure stops the apply before any worker is touched.
#
# Env: CLUSTER, SERVICE, TASK_DEFINITION; TIMEOUT_SECONDS (default 1200),
# POLL_SECONDS (default 10), MISSING_GRACE_SECONDS (default 60: how long a
# deployment that was never listed may take to appear).
set -euo pipefail
shopt -s inherit_errexit 2>/dev/null || true

export AWS_PAGER=""

: "${CLUSTER:?CLUSTER is required}"
: "${SERVICE:?SERVICE is required}"
: "${TASK_DEFINITION:?TASK_DEFINITION is required}"
TIMEOUT_SECONDS="${TIMEOUT_SECONDS:-1200}"
POLL_SECONDS="${POLL_SECONDS:-10}"
MISSING_GRACE_SECONDS="${MISSING_GRACE_SECONDS:-60}"

note() { echo "$*" >&2; }
err() { echo "::error title=api rollout::$*" >&2; }

started=$SECONDS
deadline=$((started + TIMEOUT_SECONDS))
seen=0
last=""

while true; do
  # One line per deployment: task definition, status, rolloutState,
  # running/desired. A failed call is retried until the deadline.
  if deployments="$(aws ecs describe-services --cluster "$CLUSTER" --services "$SERVICE" \
    --query 'services[0].deployments[].[taskDefinition,status,rolloutState,runningCount,desiredCount]' \
    --output text 2>&1)"; then
    ours="$(awk -v td="$TASK_DEFINITION" '$1 == td && $2 == "PRIMARY" { print; exit }' <<<"$deployments")"
    if [ -z "$ours" ]; then
      ours="$(awk -v td="$TASK_DEFINITION" '$1 == td { print; exit }' <<<"$deployments")"
    fi
    if [ -n "$ours" ]; then
      seen=1
      read -r _ status rollout running desired <<<"$ours"
      if [ "$rollout" = "FAILED" ]; then
        err "$SERVICE's deployment of $TASK_DEFINITION FAILED, so the workers stay on the previous release. A failed migration stops the api task; see /ecs/formy/api."
        exit 1
      fi
      if [ "$status" = "PRIMARY" ] && [ "$rollout" = "COMPLETED" ]; then
        note "$SERVICE runs $TASK_DEFINITION ($running/$desired tasks): its migrations ran, the workers may roll."
        exit 0
      fi
      last="$status/$rollout, $running/$desired running"
    elif [ "$seen" = 1 ] || [ $((SECONDS - started)) -ge "$MISSING_GRACE_SECONDS" ]; then
      # ECS lists a deployment once UpdateService has returned, so one that
      # is gone was rolled back or replaced.
      err "$SERVICE has no deployment of $TASK_DEFINITION (ECS rolled it back or replaced it), so the workers stay on the previous release. Deployments: $(tr '\n' ';' <<<"$deployments")"
      exit 1
    else
      last="no deployment of it listed yet"
    fi
  else
    last="describe-services failed: $(tr '\n' ' ' <<<"$deployments")"
  fi

  if [ "$SECONDS" -ge "$deadline" ]; then
    err "$SERVICE did not complete its deployment of $TASK_DEFINITION within ${TIMEOUT_SECONDS}s ($last), so the workers stay on the previous release."
    exit 1
  fi
  note "Waiting for $SERVICE to run $TASK_DEFINITION: $last"
  sleep "$POLL_SECONDS"
done
