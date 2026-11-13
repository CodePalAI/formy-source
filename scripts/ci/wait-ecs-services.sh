#!/usr/bin/env bash
#
# Waits until ECS services run the task definitions a deploy just applied.
# deploy-prod.yml's wait-web (formy-api, formy-client) and wait-workers
# (formy-queue, formy-scheduler) jobs call it.
#
#   CLUSTER=<cluster> bash scripts/ci/wait-ecs-services.sh \
#     formy-api=<task definition arn> formy-client=<task definition arn>
#
# A service is stable when it runs the expected task definition, its primary
# rollout has COMPLETED, its desired task count is running and the previous
# deployment is gone. The services are polled together, in one
# describe-services call every WAIT_POLL_SECONDS (5).
#
# It fails, printing the services' recent state, as soon as a rollout FAILED
# or a service settled on another task definition (the circuit breaker rolled
# it back), and after WAIT_TIMEOUT_SECONDS (1200, 20 minutes) otherwise.

set -euo pipefail

: "${CLUSTER:?CLUSTER is required}"
timeout_seconds="${WAIT_TIMEOUT_SECONDS:-1200}"
poll_seconds="${WAIT_POLL_SECONDS:-5}"

if [ "$#" -eq 0 ]; then
  echo "usage: CLUSTER=<cluster> $0 <service>=<task definition>..." >&2
  exit 2
fi

services=()
expected=()
for pair in "$@"; do
  service="${pair%%=*}"
  task_definition="${pair#*=}"
  if [ "$service" = "$pair" ] || [ -z "$service" ] || [ -z "$task_definition" ]; then
    echo "::error::Expected <service>=<task definition>, got \"$pair\": Terraform reported no task definition for it."
    exit 2
  fi
  services+=("$service")
  expected+=("$task_definition")
done

print_service_state() {
  aws ecs describe-services \
    --cluster "$CLUSTER" \
    --services "${services[@]}" \
    --query 'services[].{name:serviceName,taskDefinition:taskDefinition,desired:desiredCount,running:runningCount,pending:pendingCount,deployments:deployments[].{id:id,status:status,rolloutState:rolloutState,rolloutStateReason:rolloutStateReason,taskDefinition:taskDefinition,desired:desiredCount,running:runningCount,pending:pendingCount,failed:failedTasks},events:events[0:8].[createdAt,message]}' \
    --output json
}

fail() {
  echo "::error::$1 Recent service state follows."
  print_service_state
  exit 1
}

deadline=$((SECONDS + timeout_seconds))
while true; do
  # The backticks are JMESPath literals, not command substitution.
  # shellcheck disable=SC2016
  snapshot=$(aws ecs describe-services \
    --cluster "$CLUSTER" \
    --services "${services[@]}" \
    --query 'services[].[serviceName,taskDefinition,desiredCount,runningCount,length(deployments),deployments[?status==`PRIMARY`]|[0].rolloutState]' \
    --output text)

  pending_services=""
  for i in "${!services[@]}"; do
    svc="${services[$i]}"
    want="${expected[$i]}"

    line=$(awk -v s="$svc" '$1 == s' <<<"$snapshot")
    if [ -z "$line" ]; then
      fail "$svc was not returned by describe-services."
    fi
    read -r _ actual_td desired running deployment_count rollout <<<"$line"

    if [ "$rollout" = "FAILED" ]; then
      fail "$svc deployment rollout FAILED (expected $want)."
    fi

    if [ "$rollout" = "COMPLETED" ] && [ "$deployment_count" = "1" ] && [ "$actual_td" != "$want" ]; then
      fail "$svc stabilized on $actual_td instead of $want; ECS most likely rolled the deployment back."
    fi

    if [ "$actual_td" = "$want" ] \
      && [ "$rollout" = "COMPLETED" ] \
      && [ "$deployment_count" = "1" ] \
      && [ "$running" = "$desired" ]; then
      continue
    fi

    pending_services="${pending_services} ${svc}(rollout=${rollout},running=${running}/${desired},deployments=${deployment_count})"
  done

  if [ -z "$pending_services" ]; then
    echo "Stable on the expected task definitions: ${services[*]}."
    exit 0
  fi

  if [ "$SECONDS" -ge "$deadline" ]; then
    fail "Timed out after $((timeout_seconds / 60)) minutes waiting for:${pending_services}."
  fi

  echo "Waiting for:${pending_services}"
  sleep "$poll_seconds"
done
