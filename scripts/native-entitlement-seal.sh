#!/usr/bin/env bash
#
# Production operations on the sealed native entitlement state.
#
# The state row is sealed against a fingerprint of the deployed plan, price and
# feature-flag configuration (api/app/Service/Plans/NativeEntitlementManifest.php).
# A release that changes the fingerprint leaves every NativeEntitlementRoots
# caller failing, paid upgrades among them, until `native-entitlements:advance`
# re-seals it. A re-seal holds the entitlement write freeze
# (api/app/Service/Plans/NativeEntitlementFreeze.php) instead of draining the
# writers: while it holds, only billing and entitlement writes are refused or
# deferred (a retryable 503 "billing_updating", Paddle and AppSumo webhooks
# included, and queued entitlement jobs wait), and forms, submissions and the
# rest of the API keep serving. It lapses by itself FREEZE_MINUTES after it was
# last taken. This script is what .github/workflows/deploy-prod.yml (the seal
# gate and `reseal: true`) and .github/workflows/native-entitlement-reseal.yml
# run. The runbook is docs/development/mcp-durable-operations.mdx, "Re-sealing
# after a configuration change".
#
#   gate-definition plan <plan.json>
#       Print a task definition for `check`, built from the formy-queue task
#       definition in `terraform show -json` output: the next release's image,
#       environment and secrets. Exits 4 when the plan does not know it yet.
#   gate-definition live <task-definition>
#       The same, from a registered task definition.
#   check <gate-definition.json>
#       First compare the native entitlement authority generation it sets
#       (FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION, 0 when unset) with the
#       one formy-api, formy-queue, formy-scheduler and formy-queue-documents
#       run now: a release never changes it, only `set-generation` below does.
#       Then register it, run `native-entitlements:check --deploy-gate` once
#       against the sealed production state, and delete it. Read-only. Exits 0
#       when the configuration matches the seal, 3 when it would be stale, 5
#       when the release changes the writer generation or the authority
#       generation (no re-seal can adopt either), and 1 when it could not tell.
#   freeze <holder> [queue-task-definition]
#       One-off task from that task definition (default: the one formy-queue
#       runs now) running `native-entitlements:freeze --holder=<holder>
#       --minutes=$FREEZE_MINUTES`. It returns once every entitlement write
#       already in flight has finished. Prints the task definition it used, for
#       `unfreeze`. Fails when another holder holds the freeze.
#   await-release <api> <queue> <scheduler>
#       Read-only. Wait up to AWAIT_TIMEOUT_SECONDS until formy-api, formy-queue
#       and formy-scheduler each run only that task definition (one deployment,
#       rollout COMPLETED, the desired count running). Fails at once when a
#       rollout FAILED or ECS rolled one back to another task definition.
#   advance-frozen <queue-task-definition> <holder>
#       One-off task from this release's queue task definition: the api
#       entrypoint migrates, then `native-entitlements:freeze --extend`
#       (extends the holder's freeze; fails when it lapsed, was lifted or is
#       another's, so a lapse never goes unnoticed), `native-entitlements:advance
#       --under-freeze`, `native-entitlements:check --strict`,
#       `native-entitlements:unfreeze` and `native-entitlements:retry-failed`.
#       Only run it once `await-release` passed, so every writer already runs
#       the configuration it seals. A failed retry after a good seal is a
#       warning, not a failed re-seal.
#   restart
#       Force a new deployment of formy-api, formy-queue and formy-scheduler on
#       the task definitions they run, and wait as `await-release` does, so no
#       task keeps what it read at boot from before the re-seal. Rolling: the
#       API stays up.
#   unfreeze <holder> [queue-task-definition...]
#       Wait for (then stop) any freeze or re-seal task still running, then run
#       `native-entitlements:unfreeze --holder=<holder>` from the first task
#       definition that can (default: the one formy-queue runs now). Lifting a
#       freeze that already lapsed or was lifted is success; another holder's
#       freeze is left alone with a warning. Run it whenever `freeze` started
#       and `advance-frozen` did not finish.
#
# The full writer drain. The subcommands below are the procedure re-seals used
# before the freeze, and what a drained activation in
# docs/development/mcp-durable-operations.mdx ("Native profiles and deployment
# gates") still uses: switching the authority generation
# (docs/development/mcp-generation-one-activation.mdx) is one. No workflow
# runs them, and none may.
#
#   drain
#       Put up the maintenance rule (below), then scale formy-queue and
#       formy-scheduler, then formy-api, to zero and wait until none of their
#       tasks is left (lastStatus STOPPED, not just a desired status of
#       STOPPED, which flips first). Scales nothing when the rule cannot go up.
#   set-generation <0|1>
#       Only after `drain` (the maintenance rule up, formy-api, formy-queue and
#       formy-scheduler at zero tasks): register a copy of the task definition
#       each of formy-api, formy-queue, formy-scheduler and formy-queue-documents
#       runs, with FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION set to that
#       value and nothing else changed, and point the service at it. The three
#       writers stay at zero tasks; formy-queue-documents, which the drain
#       leaves running, rolls onto its copy. A service that already runs the
#       generation keeps its task definition, so a second run finishes what a
#       first left half done. Prints the queue task definition, for `advance`.
#       Then commit the same generation in infra/terraform
#       (native_entitlement_authority_generation): until then `check` stops
#       every deploy. The runbook is
#       docs/development/mcp-generation-one-activation.mdx.
#   set-generation 0 --rolling
#       The emergency rollback without a drain: the same for generation 0,
#       with the writers serving, then wait as `await-release` does for
#       formy-api, formy-queue and formy-scheduler. Refused while the
#       maintenance rule is up (use the drained form) and for generation 1.
#   advance <queue-task-definition>
#       One-off task from that queue task definition: the api entrypoint
#       migrates, then `down`, `native-entitlements:advance
#       --acknowledge-writer-drain`, `up`, `native-entitlements:check`, and
#       `native-entitlements:retry-failed`. Only run it after `drain`. A failed
#       retry after a good seal is a warning, not a failed re-seal.
#   restore <api> <queue> <scheduler>
#       Wait for any re-seal task to stop, then set the three desired counts
#       back, wait up to MAINTENANCE_HOLD_SECONDS for a healthy formy-api
#       target, and always take the maintenance rule down. Run it whenever
#       `drain` has started, whatever happened after; on counts it cannot use
#       it restores the Terraform defaults and fails.
#   untouched <api> <queue> <scheduler>
#       Read-only. Exits 0 when no maintenance rule is up, formy-api,
#       formy-queue and formy-scheduler all still ask for exactly these counts
#       and no re-seal task is listed (running, or stopped within the hour ECS
#       keeps it): no drain reached the writers. Exits 1 when the maintenance
#       rule is still up, a writer asks for another count or a re-seal task is
#       listed (one starts only after a drain), and 2 on counts it cannot use
#       or when ECS or ELB cannot tell.
#
# The maintenance rule. While the writers are drained, a rule on the shared
# ALB's HTTPS listener (formy-alb; CodePal's hosts are on it too) answers
# formy.co.il and www.formy.co.il `/api/*` itself: 503, application/json,
# {"code":"maintenance","retry_after":30,...}. A fixed response cannot set a
# Retry-After header, so the delay is in the body. Public form pages show
# "Formy is being updated" and retry, and the client does not report it to
# Sentry (client/lib/api-maintenance.js, client/lib/sentry/apiFailure.js). It
# is found by its tag, formy:purpose=reseal-maintenance, so putting it up and
# taking it down are both idempotent. Priority 90 sits after the www redirect
# (50) and before every API forward (100+); infra/terraform must leave it free
# (a test checks). The formy-reseal-maintenance-rule-lingering alarm fires when
# one outlives every drain. A freeze re-seal never puts it up.
#
# Env: CLUSTER, and for the one-off tasks SUBNETS (JSON array) and
# SECURITY_GROUP; when either is unset, the one-off tasks use formy-queue's
# own network configuration (the recovery jobs rely on that). API_SERVICE,
# QUEUE_SERVICE, SCHEDULER_SERVICE and QUEUE_DOCUMENTS_SERVICE default to
# formy-api, formy-queue, formy-scheduler and formy-queue-documents; ALB_NAME
# and API_TARGET_GROUP to formy-alb and formy-api;
# FREEZE_MINUTES to 120 (1 to 120), longer than the deploy job's 90-minute
# timeout, so the freeze cannot lapse while the job that took it still runs.
# The single-quoted jq queries and in-container shell are literal on purpose.
# shellcheck disable=SC2016
set -euo pipefail
# Bash 4.4+ (the Actions runners); macOS's 3.2, where the tests also run, lacks
# it. Every substitution whose failure matters is checked explicitly anyway.
shopt -s inherit_errexit 2>/dev/null || true

export AWS_PAGER=""

API_SERVICE="${API_SERVICE:-formy-api}"
QUEUE_SERVICE="${QUEUE_SERVICE:-formy-queue}"
SCHEDULER_SERVICE="${SCHEDULER_SERVICE:-formy-scheduler}"
# Document Studio's worker: not an entitlement writer, and not drained, but
# the same environment, so it runs the same authority generation.
QUEUE_DOCUMENTS_SERVICE="${QUEUE_DOCUMENTS_SERVICE:-formy-queue-documents}"
GATE_FAMILY="${GATE_FAMILY:-formy-native-entitlement-gate}"
DRAIN_TIMEOUT_SECONDS="${DRAIN_TIMEOUT_SECONDS:-600}"
GATE_TIMEOUT_SECONDS="${GATE_TIMEOUT_SECONDS:-600}"
ADVANCE_TIMEOUT_SECONDS="${ADVANCE_TIMEOUT_SECONDS:-900}"
STOP_TIMEOUT_SECONDS="${STOP_TIMEOUT_SECONDS:-300}"
FREEZE_TIMEOUT_SECONDS="${FREEZE_TIMEOUT_SECONDS:-600}"
AWAIT_TIMEOUT_SECONDS="${AWAIT_TIMEOUT_SECONDS:-1800}"
FREEZE_MINUTES="${FREEZE_MINUTES:-120}"
POLL_SECONDS="${POLL_SECONDS:-10}"
RETRY_SECONDS="${RETRY_SECONDS:-5}"
ALB_NAME="${ALB_NAME:-formy-alb}"
API_TARGET_GROUP="${API_TARGET_GROUP:-formy-api}"
MAINTENANCE_HOLD_SECONDS="${MAINTENANCE_HOLD_SECONDS:-300}"
MAINTENANCE_PRIORITY=90
MAINTENANCE_HOSTS='["formy.co.il","www.formy.co.il"]'
MAINTENANCE_PATHS='["/api/*"]'
MAINTENANCE_RETRY_AFTER=30
MAINTENANCE_TAG_KEY=formy:purpose
MAINTENANCE_TAG_VALUE=reseal-maintenance
STALE_EXIT=3
UNKNOWN_DEFINITION_EXIT=4
# native-entitlements:check --deploy-gate: the release changes the writer
# generation. `check` also exits with it when the release changes the
# authority generation.
GENERATION_EXIT=5
# api/config/native-entitlements.php. 0 when unset.
GENERATION_VARIABLE=FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION
# The in-container exit code for "sealed, but the failed-job retry failed".
RETRY_FAILED_EXIT=4
# The in-container exit code for "sealed, but the freeze is still held".
UNFREEZE_FAILED_EXIT=6
# native-entitlements:unfreeze: another holder's freeze, left alone.
HELD_BY_OTHER_EXIT=2
ADVANCE_STARTED_BY=native-entitlement-advance
FREEZE_STARTED_BY=native-entitlement-freeze
UNFREEZE_STARTED_BY=native-entitlement-unfreeze
# NativeEntitlementFreeze::HOLDER_PATTERN. It is also what keeps a holder safe
# to put in the one-off task's shell command.
HOLDER_PATTERN='^[A-Za-z0-9][A-Za-z0-9:._/-]{0,119}$'

err() { echo "::error::$*" >&2; }
note() { echo "$*" >&2; }

require_env() {
  local name
  for name in "$@"; do
    if [ -z "${!name:-}" ]; then
      err "native-entitlement-seal.sh needs $name."
      exit 1
    fi
  done
}

network_configuration() {
  if [ -n "${SUBNETS:-}" ] && [ -n "${SECURITY_GROUP:-}" ]; then
    jq -cn --argjson subnets "$SUBNETS" --arg sg "$SECURITY_GROUP" \
      '{awsvpcConfiguration:{subnets:$subnets,securityGroups:[$sg],assignPublicIp:"DISABLED"}}'
    return
  fi
  # A recovery job may not know the layout: formy-queue's own will do.
  local network
  network="$(aws ecs describe-services --cluster "$CLUSTER" --services "$QUEUE_SERVICE" \
    --query 'services[0].networkConfiguration' --output json)" || network=""
  if ! jq -ce '.awsvpcConfiguration | select((.subnets | length) > 0 and (.securityGroups | length) > 0)
      | {awsvpcConfiguration: {subnets, securityGroups, assignPublicIp: "DISABLED"}}' <<<"${network:-null}" 2>/dev/null; then
    err "native-entitlement-seal.sh needs SUBNETS and SECURITY_GROUP, and could not read $QUEUE_SERVICE's network configuration instead."
    return 1
  fi
}

# run_task <task-definition> <started-by> [overrides-json] -> task ARN
run_task() {
  local task_definition="$1" started_by="$2" overrides="${3:-}" args task_arn network
  network="$(network_configuration)" || return 1
  args=(--cluster "$CLUSTER" --task-definition "$task_definition" --launch-type FARGATE
    --network-configuration "$network" --started-by "$started_by"
    --query 'tasks[0].taskArn' --output text)
  [ -z "$overrides" ] || args+=(--overrides "$overrides")
  task_arn="$(aws ecs run-task "${args[@]}")"
  if [ -z "$task_arn" ] || [ "$task_arn" = "None" ]; then
    err "ECS did not start the $started_by task from $task_definition."
    return 1
  fi
  printf '%s\n' "$task_arn"
}

# wait_stopped <task-arn> <seconds>: until lastStatus is STOPPED.
wait_stopped() {
  local task_arn="$1" deadline=$((SECONDS + $2)) status
  while true; do
    status="$(aws ecs describe-tasks --cluster "$CLUSTER" --tasks "$task_arn" \
      --query 'tasks[0].lastStatus' --output text)" || status="unknown"
    [ "$status" != "STOPPED" ] || return 0
    [ "$SECONDS" -lt "$deadline" ] || return 1
    sleep "$POLL_SECONDS"
  done
}

# wait_task <task-arn> <seconds>: until STOPPED. On timeout, stop it and wait
# for that to land too: a task ECS was only asked to stop is still running.
wait_task() {
  wait_stopped "$1" "$2" && return 0
  err "$1 did not finish within ${2}s; stopping it."
  aws ecs stop-task --cluster "$CLUSTER" --task "$1" --reason "native-entitlement-seal timeout" >/dev/null || true
  wait_stopped "$1" "$STOP_TIMEOUT_SECONDS" || err "$1 has still not stopped ${STOP_TIMEOUT_SECONDS}s after stop-task."
  return 1
}

# task_exit <task-arn> <container>: "<exitCode> <stopCode> <reason>"
task_exit() {
  aws ecs describe-tasks --cluster "$CLUSTER" --tasks "$1" --output json \
    | jq -r --arg c "$2" '.tasks[0] as $t | ($t.containers[] | select(.name == $c)) as $k
        | "\($k.exitCode // "none") \($t.stopCode // "none") \($t.stoppedReason // "") \($k.reason // "")"'
}

# print_task_logs <task-definition> <container> <task-arn>: best effort.
print_task_logs() {
  local options group prefix stream
  options="$(aws ecs describe-task-definition --task-definition "$1" --output json \
    | jq -c --arg c "$2" '.taskDefinition.containerDefinitions[] | select(.name == $c) | .logConfiguration.options // {}')" || return 0
  group="$(jq -r '."awslogs-group" // empty' <<<"$options")"
  prefix="$(jq -r '."awslogs-stream-prefix" // empty' <<<"$options")"
  [ -n "$group" ] && [ -n "$prefix" ] || return 0
  stream="${prefix}/$2/${3##*/}"
  echo "::group::$2 task output ($group $stream)"
  aws logs get-log-events --log-group-name "$group" --log-stream-name "$stream" \
    --limit 120 --query 'events[].message' --output text 2>/dev/null | tr '\t' '\n' || true
  echo "::endgroup::"
}

gate_definition() {
  local source="${1:-}" ref="${2:-}" shape
  case "$source" in
    plan)
      shape="$(jq -c '
        [.resource_changes[]? | select(.address == "aws_ecs_task_definition.queue" and .change.after != null) | .change.after][0]
        | select(. != null and (.container_definitions | type) == "string")
        | {cpu, memory, executionRoleArn: .execution_role_arn, taskRoleArn: .task_role_arn,
           runtimePlatform: ((.runtime_platform // [])[0]
             | if . == null then null else {operatingSystemFamily: .operating_system_family, cpuArchitecture: .cpu_architecture} end),
           container: (.container_definitions | fromjson | .[0])}' "$ref")" || shape=""
      ;;
    live)
      shape="$(aws ecs describe-task-definition --task-definition "$ref" --output json \
        | jq -c '.taskDefinition | {cpu, memory, executionRoleArn, taskRoleArn, runtimePlatform,
            container: .containerDefinitions[0]}')" || shape=""
      ;;
    *)
      err "gate-definition takes plan <plan.json> or live <task-definition>."
      exit 1
      ;;
  esac
  if [ -z "$shape" ] || ! jq -e '
      (.cpu | type) == "string" and (.memory | type) == "string"
      and (.executionRoleArn | type) == "string" and (.taskRoleArn | type) == "string"
      and (.container.image | type) == "string" and (.container.logConfiguration.options | type) == "object"' \
      >/dev/null <<<"$shape"; then
    err "The formy-queue task definition is not fully known ($source $ref), so the seal gate cannot build the next release's configuration."
    exit "$UNKNOWN_DEFINITION_EXIT"
  fi
  # The image's own entrypoint would migrate the production schema before the
  # release is approved; the gate only reads. Mounts and health checks are
  # irrelevant to the answer and dropped.
  jq --arg family "$GATE_FAMILY" '
    {family: $family, networkMode: "awsvpc", requiresCompatibilities: ["FARGATE"],
     cpu, memory, executionRoleArn, taskRoleArn,
     containerDefinitions: [.container
       | del(.mountPoints, .healthCheck, .portMappings, .dependsOn, .volumesFrom)
       | .name = "gate"
       | .essential = true
       | .entryPoint = ["php", "-d", "memory_limit=1G", "artisan"]
       | .command = ["native-entitlements:check", "--deploy-gate", "--no-interaction"]
       | .logConfiguration.options["awslogs-stream-prefix"] = "native-entitlement-gate"]}
    + (if .runtimePlatform == null then {} else {runtimePlatform} end)' <<<"$shape"
}

check() {
  require_env CLUSTER
  local definition="${1:?check takes a gate definition file}" registered task_arn exit_code stop_code reason generation_check
  # Before anything is registered, so a refusal leaves nothing to clean up.
  generation_check=0
  check_generation "$definition" || generation_check=$?
  [ "$generation_check" = 0 ] || return "$generation_check"
  registered="$(aws ecs register-task-definition --cli-input-json "file://$definition" \
    --query 'taskDefinition.taskDefinitionArn' --output text)"
  # shellcheck disable=SC2064
  trap "aws ecs deregister-task-definition --task-definition '$registered' >/dev/null 2>&1 && aws ecs delete-task-definitions --task-definitions '$registered' >/dev/null 2>&1 || true" EXIT

  task_arn="$(run_task "$registered" native-entitlement-gate)" || return 1
  note "Seal gate task: $task_arn"
  wait_task "$task_arn" "$GATE_TIMEOUT_SECONDS" || return 1
  read -r exit_code stop_code reason <<<"$(task_exit "$task_arn" gate)"
  print_task_logs "$registered" gate "$task_arn"

  case "$exit_code" in
    0) note "The release's configuration matches the sealed native entitlement state."; return 0 ;;
    "$STALE_EXIT") note "The release's configuration does not match the sealed native entitlement state."; return "$STALE_EXIT" ;;
    "$GENERATION_EXIT") err "The release changes the native entitlement writer generation, which no re-seal can adopt."; return "$GENERATION_EXIT" ;;
    *) err "The seal gate could not tell (exit=$exit_code, stop=$stop_code, reason=$reason)."; return 1 ;;
  esac
}

require_holder() {
  if [[ ! "${1:-}" =~ $HOLDER_PATTERN ]]; then
    err "A freeze holder is 1 to 120 letters, digits and : . _ / - starting with a letter or digit (got '${1:-}')."
    return 1
  fi
}

require_freeze_minutes() {
  if [[ ! "$FREEZE_MINUTES" =~ ^[1-9][0-9]{0,2}$ ]] || [ "$FREEZE_MINUTES" -gt 120 ]; then
    err "FREEZE_MINUTES must be 1 to 120 (got '$FREEZE_MINUTES')."
    return 1
  fi
}

# live_task_definition <service>: the task definition the service runs now.
live_task_definition() {
  local task_definition
  task_definition="$(aws ecs describe-services --cluster "$CLUSTER" --services "$1" \
    --query 'services[0].taskDefinition' --output text)" || task_definition=""
  if [[ "$task_definition" != arn:* ]]; then
    err "ECS did not say which task definition $1 runs."
    return 1
  fi
  printf '%s\n' "$task_definition"
}

# definition_generation: the authority generation the task definition on
# stdin (a taskDefinition object, or a gate definition) runs: its first
# container's FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION, "0" when unset.
definition_generation() {
  jq -r --arg name "$GENERATION_VARIABLE" \
    '[.containerDefinitions[0].environment[]? | select(.name == $name) | .value][0] // "0" | tostring'
}

# service_generation <service>: "<generation> <task-definition>" for what the
# service runs now. Fails when ECS cannot say, or the value is not 0 or 1.
service_generation() {
  local task_definition generation
  task_definition="$(live_task_definition "$1")" || return 1
  generation="$(aws ecs describe-task-definition --task-definition "$task_definition" --output json \
    | jq '.taskDefinition' | definition_generation)" || generation=""
  if [[ ! "$generation" =~ ^[01]$ ]]; then
    err "Could not read the native entitlement authority generation $1 runs ($task_definition: '${generation}')."
    return 1
  fi
  printf '%s %s\n' "$generation" "$task_definition"
}

# check_generation <gate-definition.json>: a release runs the authority
# generation production runs, or it stops here. Only the drained
# `set-generation` changes it: a rolling deploy would have processes of both
# generations writing entitlements side by side.
check_generation() {
  local want service generation task_definition differ=""
  want="$(definition_generation <"$1")" || want=""
  if [[ ! "$want" =~ ^[01]$ ]]; then
    err "The release sets $GENERATION_VARIABLE to '${want}', but the native entitlement authority generation is 0 or 1 (docs/development/mcp-generation-one-activation.mdx). Nothing was registered or run."
    return "$GENERATION_EXIT"
  fi
  for service in "$API_SERVICE" "$QUEUE_SERVICE" "$SCHEDULER_SERVICE" "$QUEUE_DOCUMENTS_SERVICE"; do
    read -r generation task_definition <<<"$(service_generation "$service")" || generation=""
    if [ -z "$generation" ]; then
      err "Could not tell whether the release changes the native entitlement authority generation. Nothing was registered or run."
      return 1
    fi
    [ "$generation" = "$want" ] || differ+=" $service runs $generation (${task_definition##*/});"
  done
  if [ -n "$differ" ]; then
    err "The release runs native entitlement authority generation $want, but in production${differ%;}. A deploy never changes it: switch it with the drained activation or its rollback (docs/development/mcp-generation-one-activation.mdx), then commit the generation production runs in infra/terraform (native_entitlement_authority_generation). Nothing was registered or run."
    return "$GENERATION_EXIT"
  fi
  note "The release runs native entitlement authority generation $want, as production does."
}

# one_off <task-definition> <started-by> <script> <timeout-seconds>: run the
# script in the queue container of a one-off task, and leave its exit code in
# ONE_OFF_EXIT (its stop code and reason in ONE_OFF_STOP and ONE_OFF_REASON).
# Fails when the task did not start or did not finish in time. The task's
# output goes to stderr, keeping stdout for what the subcommand prints.
one_off() {
  local task_definition="$1" started_by="$2" script="$3" seconds="$4" overrides task_arn
  ONE_OFF_EXIT=none ONE_OFF_STOP=none ONE_OFF_REASON=""
  overrides="$(jq -cn --arg script "$script" '{containerOverrides:[{name:"queue",command:["sh","-c",$script]}]}')"
  task_arn="$(run_task "$task_definition" "$started_by" "$overrides")" || return 1
  note "$started_by task: $task_arn"
  wait_task "$task_arn" "$seconds" || return 1
  read -r ONE_OFF_EXIT ONE_OFF_STOP ONE_OFF_REASON <<<"$(task_exit "$task_arn" queue)"
  print_task_logs "$task_definition" queue "$task_arn" >&2
  ONE_OFF_TASK="$task_arn"
}

freeze() {
  require_env CLUSTER
  local holder="${1:-}" task_definition="${2:-}"
  require_holder "$holder" || return 1
  require_freeze_minutes || return 1
  if [ -z "$task_definition" ]; then
    task_definition="$(live_task_definition "$QUEUE_SERVICE")" || return 1
  fi
  # The live task definition: its schema is already migrated, and its
  # entrypoint has nothing to apply. The command waits for every entitlement
  # write in flight before it returns.
  one_off "$task_definition" "$FREEZE_STARTED_BY" \
    "php artisan native-entitlements:freeze --holder=$holder --minutes=$FREEZE_MINUTES" \
    "$FREEZE_TIMEOUT_SECONDS" || return 1
  if [ "$ONE_OFF_EXIT" != 0 ]; then
    err "Entitlement writes are not frozen (exit=$ONE_OFF_EXIT, stop=$ONE_OFF_STOP, reason=$ONE_OFF_REASON)."
    return 1
  fi
  note "Entitlement writes frozen by $holder for up to $FREEZE_MINUTES minutes ($ONE_OFF_TASK)."
  printf '%s\n' "$task_definition"
}

# await_services <service=task-definition>...: wait until each service runs
# only that task definition, rolled out, with its desired count running.
await_services() {
  local deadline=$((SECONDS + AWAIT_TIMEOUT_SECONDS)) pair names=() want='{}' snapshot report failed pending
  for pair in "$@"; do
    names+=("${pair%%=*}")
    want="$(jq -c --arg s "${pair%%=*}" --arg td "${pair#*=}" '. + {($s): $td}' <<<"$want")"
  done
  while true; do
    snapshot="$(aws ecs describe-services --cluster "$CLUSTER" --services "${names[@]}" --output json)" || snapshot='{}'
    # One line per service: <name> <done|pending|failed|replaced> <detail>.
    report="$(jq -r --argjson want "$want" '
      (.services // [])[] | . as $s | ($s.deployments // []) as $d
      | ([$d[] | select(.status == "PRIMARY")][0] // {}) as $p
      | "rollout=\($p.rolloutState // "none"),running=\($s.runningCount)/\($s.desiredCount),deployments=\($d | length)" as $detail
      | select($want | has($s.serviceName))
      | if ($p.rolloutState // "") == "FAILED" then "\($s.serviceName) failed \($detail)"
        elif $s.taskDefinition != $want[$s.serviceName] then "\($s.serviceName) replaced \($s.taskDefinition)"
        elif ($d | length) == 1 and $p.taskDefinition == $want[$s.serviceName]
          and ($p.rolloutState // "COMPLETED") == "COMPLETED"
          and $s.desiredCount > 0 and $s.runningCount == $s.desiredCount then "\($s.serviceName) done \($detail)"
        else "\($s.serviceName) pending \($detail)" end' <<<"$snapshot" 2>/dev/null)" || report=""
    failed="$(awk '$2 == "failed" || $2 == "replaced" {print}' <<<"$report")"
    if [ -n "$failed" ]; then
      while read -r name state detail; do
        if [ "$state" = failed ]; then
          err "The $name rollout FAILED ($detail)."
        else
          err "$name runs $detail instead of $(jq -r --arg s "$name" '.[$s]' <<<"$want"): ECS most likely rolled the deployment back."
        fi
      done <<<"$failed"
      return 1
    fi
    pending=""
    for pair in "$@"; do
      if ! awk -v s="${pair%%=*}" '$1 == s && $2 == "done" {found = 1} END {exit !found}' <<<"$report"; then
        pending+=" $(awk -v s="${pair%%=*}" '$1 == s {print $1 "(" $3 ")"; found = 1} END {if (!found) print s "(unknown)"}' <<<"$report")"
      fi
    done
    if [ -z "$pending" ]; then
      note "${names[*]} each run only their expected task definition."
      return 0
    fi
    if [ "$SECONDS" -ge "$deadline" ]; then
      err "Timed out after ${AWAIT_TIMEOUT_SECONDS}s waiting for:$pending."
      return 1
    fi
    note "Waiting for:$pending"
    sleep "$POLL_SECONDS"
  done
}

await_release() {
  require_env CLUSTER
  local api="${1:-}" queue="${2:-}" scheduler="${3:-}"
  if [[ "$api" != arn:* || "$queue" != arn:* || "$scheduler" != arn:* ]]; then
    err "await-release takes the api, queue and scheduler task definition ARNs (got '$api' '$queue' '$scheduler')."
    return 1
  fi
  await_services "$API_SERVICE=$api" "$QUEUE_SERVICE=$queue" "$SCHEDULER_SERVICE=$scheduler"
}

advance_frozen() {
  require_env CLUSTER
  local task_definition="${1:-}" holder="${2:-}" script
  if [[ "$task_definition" != arn:* ]]; then
    err "advance-frozen takes this release's queue task definition ARN and the freeze holder."
    return 1
  fi
  require_holder "$holder" || return 1
  require_freeze_minutes || return 1
  # The command is not `queue:work`, so the api entrypoint role applies: it
  # migrates this release's schema first (await-release saw the api apply it
  # already). `--extend` only extends the freeze this holder still holds: when
  # it lapsed, was lifted or another holder took it, the re-seal fails rather
  # than silently taking a fresh one. The advance itself then checks that the
  # freeze is still this holder's, inside the transaction that seals.
  script="php artisan native-entitlements:freeze --holder=$holder --minutes=$FREEZE_MINUTES --extend"
  script+=" && php artisan native-entitlements:advance --under-freeze=$holder"
  script+=' && php artisan native-entitlements:check --strict; rc=$?;'
  script+=" if [ \"\$rc\" -eq 0 ]; then php artisan native-entitlements:unfreeze --holder=$holder || rc=$UNFREEZE_FAILED_EXIT; fi;"
  script+=" if [ \"\$rc\" -eq 0 ]; then php artisan native-entitlements:retry-failed || rc=$RETRY_FAILED_EXIT; fi;"
  script+=' exit "$rc"'
  one_off "$task_definition" "$ADVANCE_STARTED_BY" "$script" "$ADVANCE_TIMEOUT_SECONDS" || return 1
  case "$ONE_OFF_EXIT" in
    0) ;;
    "$RETRY_FAILED_EXIT")
      echo "::warning::The state is re-sealed and entitlement writes are back, but native-entitlements:retry-failed failed. Retry the failed HandleSubscriptionCreated jobs by hand (queue:retry)." >&2
      ;;
    "$UNFREEZE_FAILED_EXIT")
      err "The state is re-sealed, but the freeze held by $holder could not be lifted; unfreeze lifts it."
      return 1
      ;;
    *)
      err "The re-seal task failed (exit=$ONE_OFF_EXIT, stop=$ONE_OFF_STOP, reason=$ONE_OFF_REASON)."
      return 1
      ;;
  esac
  note "Native entitlement state re-sealed under the freeze by $ONE_OFF_TASK."
}

restart() {
  require_env CLUSTER
  local service task_definition want=() attempt
  for service in "$API_SERVICE" "$QUEUE_SERVICE" "$SCHEDULER_SERVICE"; do
    task_definition="$(live_task_definition "$service")" || return 1
    want+=("$service=$task_definition")
  done
  for service in "$API_SERVICE" "$QUEUE_SERVICE" "$SCHEDULER_SERVICE"; do
    for attempt in 1 2 3 4 5; do
      if aws ecs update-service --cluster "$CLUSTER" --service "$service" --force-new-deployment \
          --query 'service.serviceName' --output text >/dev/null; then
        continue 2
      fi
      [ "$attempt" = 5 ] || sleep "$RETRY_SECONDS"
    done
    err "Could not start a new deployment of $service."
    return 1
  done
  await_services "${want[@]}"
}

# settle_tasks <started-by>...: give those one-off tasks STOP_TIMEOUT_SECONDS
# to finish by themselves, then stop what is left and give it as long again.
settle_tasks() {
  local started_by left deadline=$((SECONDS + STOP_TIMEOUT_SECONDS)) stopping=0 arns arn
  while true; do
    left=""
    for started_by in "$@"; do
      [ "$(live_tasks --started-by "$started_by")" = "0" ] || left+=" $started_by"
    done
    [ -n "$left" ] || return 0
    if [ "$SECONDS" -ge "$deadline" ]; then
      if [ "$stopping" = 1 ]; then
        err "Tasks started by$left have not stopped ${STOP_TIMEOUT_SECONDS}s after stop-task."
        return 1
      fi
      for started_by in $left; do
        arns="$(aws ecs list-tasks --cluster "$CLUSTER" --started-by "$started_by" --desired-status RUNNING \
          --query 'taskArns' --output json 2>/dev/null | jq -r '.[]?' 2>/dev/null)" || arns=""
        for arn in $arns; do
          note "Stopping $started_by task $arn before lifting the freeze."
          aws ecs stop-task --cluster "$CLUSTER" --task "$arn" --reason "entitlement write freeze lifting" >/dev/null || true
        done
      done
      stopping=1
      deadline=$((SECONDS + STOP_TIMEOUT_SECONDS))
    fi
    sleep "$POLL_SECONDS"
  done
}

unfreeze() {
  require_env CLUSTER
  local holder="${1:-}" task_definition candidates=()
  require_holder "$holder" || return 1
  shift
  for task_definition in "$@"; do
    [ -z "$task_definition" ] || candidates+=("$task_definition")
  done
  if [ "${#candidates[@]}" = 0 ]; then
    task_definition="$(live_task_definition "$QUEUE_SERVICE")" || return 1
    candidates+=("$task_definition")
  fi
  # A freeze or re-seal task still running would take the freeze again after
  # it is lifted here.
  settle_tasks "$FREEZE_STARTED_BY" "$ADVANCE_STARTED_BY" \
    || echo "::warning::A freeze or re-seal task may still be running; lifting the freeze anyway." >&2
  for task_definition in "${candidates[@]}"; do
    one_off "$task_definition" "$UNFREEZE_STARTED_BY" \
      "php artisan native-entitlements:unfreeze --holder=$holder" "$FREEZE_TIMEOUT_SECONDS" || continue
    case "$ONE_OFF_EXIT" in
      0)
        note "Entitlement writes are no longer frozen by $holder."
        return 0
        ;;
      "$HELD_BY_OTHER_EXIT")
        echo "::warning::Entitlement writes are frozen by another holder, not $holder; that freeze was left alone." >&2
        return 0
        ;;
      *) err "native-entitlements:unfreeze failed from $task_definition (exit=$ONE_OFF_EXIT, stop=$ONE_OFF_STOP, reason=$ONE_OFF_REASON)." ;;
    esac
  done
  err "Could not lift the entitlement write freeze held by $holder. It lapses by itself at most $FREEZE_MINUTES minutes after it was last taken; to lift it now, see \"Lifting a freeze by hand\" in docs/development/mcp-durable-operations.mdx."
  return 1
}

# live_tasks <list-tasks filter...>: how many matching tasks have not reached
# STOPPED, or "?" when ECS could not say. Never 0 on an error: that would end
# a drain early.
live_tasks() {
  local running stopped listed arn arns=() count=0 chunk i
  running="$(aws ecs list-tasks --cluster "$CLUSTER" "$@" --desired-status RUNNING \
    --query 'taskArns' --output json)" || { echo "?"; return 0; }
  stopped="$(aws ecs list-tasks --cluster "$CLUSTER" "$@" --desired-status STOPPED \
    --query 'taskArns' --output json)" || { echo "?"; return 0; }
  listed="$(jq -rn --argjson a "$running" --argjson b "$stopped" '($a // []) + ($b // []) | unique | .[]')" \
    || { echo "?"; return 0; }
  while IFS= read -r arn; do
    [ -z "$arn" ] || arns+=("$arn")
  done <<<"$listed"
  for ((i = 0; i < ${#arns[@]}; i += 100)); do
    chunk="$(aws ecs describe-tasks --cluster "$CLUSTER" --tasks "${arns[@]:i:100}" \
      --query 'length(tasks[?lastStatus!=`STOPPED`])' --output text)" || { echo "?"; return 0; }
    [[ "$chunk" =~ ^[0-9]+$ ]] || { echo "?"; return 0; }
    count=$((count + chunk))
  done
  echo "$count"
}

scale() {
  aws ecs update-service --cluster "$CLUSTER" --service "$1" --desired-count "$2" \
    --query 'service.[serviceName,desiredCount]' --output text
}

# https_listener: the shared ALB's HTTPS listener ARN.
https_listener() {
  local alb listener
  alb="$(aws elbv2 describe-load-balancers --names "$ALB_NAME" \
    --query 'LoadBalancers[0].LoadBalancerArn' --output text)" || return 1
  [[ "$alb" == arn:* ]] || return 1
  listener="$(aws elbv2 describe-listeners --load-balancer-arn "$alb" \
    --query 'Listeners[?Port==`443`].ListenerArn | [0]' --output text)" || return 1
  [[ "$listener" == arn:* ]] || return 1
  printf '%s\n' "$listener"
}

# maintenance_rules <listener>: the ARNs of the rules tagged as the re-seal's
# maintenance rule, one per line (none: empty). Fails when ELB cannot say.
maintenance_rules() {
  local listed arn arns=() i tagged found=""
  listed="$(aws elbv2 describe-rules --listener-arn "$1" \
    --query 'Rules[?IsDefault==`false`].RuleArn' --output json)" || return 1
  listed="$(jq -r '.[]' <<<"$listed")" || return 1
  while IFS= read -r arn; do
    [ -z "$arn" ] || arns+=("$arn")
  done <<<"$listed"
  for ((i = 0; i < ${#arns[@]}; i += 20)); do
    tagged="$(aws elbv2 describe-tags --resource-arns "${arns[@]:i:20}" --output json \
      | jq -r --arg k "$MAINTENANCE_TAG_KEY" --arg v "$MAINTENANCE_TAG_VALUE" \
        '.TagDescriptions[] | select(any(.Tags[]?; .Key == $k and .Value == $v)) | .ResourceArn')" || return 1
    found+="$tagged"$'\n'
  done
  sed '/^$/d' <<<"$found"
}

maintenance_body() {
  jq -cn --argjson retry "$MAINTENANCE_RETRY_AFTER" \
    '{code: "maintenance", retry_after: $retry, message: "Formy is being updated. Please try again in a few minutes."}'
}

manual_removal() {
  echo "Find it with: aws elbv2 describe-rules --listener-arn \"\$(aws elbv2 describe-listeners --load-balancer-arn \"\$(aws elbv2 describe-load-balancers --names $ALB_NAME --query 'LoadBalancers[0].LoadBalancerArn' --output text)\" --query 'Listeners[?Port==\`443\`].ListenerArn | [0]' --output text)\" --query \"Rules[?Priority=='$MAINTENANCE_PRIORITY'].RuleArn\" --output text, check its tag (aws elbv2 describe-tags --resource-arns <rule-arn>: $MAINTENANCE_TAG_KEY=$MAINTENANCE_TAG_VALUE), then aws elbv2 delete-rule --rule-arn <rule-arn>."
}

# add_maintenance_rule: put the rule up, or find it already up.
add_maintenance_rule() {
  local listener="" rules conditions actions arn attempt
  conditions="$(jq -cn --argjson hosts "$MAINTENANCE_HOSTS" --argjson paths "$MAINTENANCE_PATHS" \
    '[{Field: "host-header", HostHeaderConfig: {Values: $hosts}}, {Field: "path-pattern", PathPatternConfig: {Values: $paths}}]')"
  actions="$(jq -cn --arg body "$(maintenance_body)" \
    '[{Type: "fixed-response", FixedResponseConfig: {StatusCode: "503", ContentType: "application/json", MessageBody: $body}}]')"
  for attempt in 1 2 3 4 5; do
    # A create that timed out may still have landed: look before every try.
    if listener="$(https_listener)" && rules="$(maintenance_rules "$listener")"; then
      if [ -n "$rules" ]; then
        note "The maintenance rule is up on $ALB_NAME: $(tr '\n' ' ' <<<"$rules")"
        return 0
      fi
      if arn="$(aws elbv2 create-rule --listener-arn "$listener" --priority "$MAINTENANCE_PRIORITY" \
        --conditions "$conditions" --actions "$actions" \
        --tags "[{\"Key\":\"$MAINTENANCE_TAG_KEY\",\"Value\":\"$MAINTENANCE_TAG_VALUE\"}]" \
        --query 'Rules[0].RuleArn' --output text)" && [[ "$arn" == arn:* ]]; then
        note "Maintenance rule up on $ALB_NAME: formy.co.il/api/* answers 503 maintenance ($arn)."
        return 0
      fi
    fi
    sleep $((attempt * RETRY_SECONDS))
  done
  err "Could not put the maintenance rule up on $ALB_NAME (priority $MAINTENANCE_PRIORITY, ${listener:-no HTTPS listener found}). Nothing was drained."
  return 1
}

# remove_maintenance_rule: take every tagged rule down; none is success.
remove_maintenance_rule() {
  local listener rules arn attempt deleted removed=0
  for attempt in 1 2 3 4 5 6; do
    # Deleted only once a fresh listing no longer shows it.
    if listener="$(https_listener)" && rules="$(maintenance_rules "$listener")"; then
      if [ -z "$rules" ]; then
        if [ "$removed" = 1 ]; then
          note "The maintenance rule is down on $ALB_NAME."
        else
          note "No maintenance rule is up on $ALB_NAME."
        fi
        return 0
      fi
      deleted=1
      for arn in $rules; do
        if aws elbv2 delete-rule --rule-arn "$arn" >/dev/null; then
          removed=1
        else
          deleted=0
        fi
      done
      [ "$deleted" = 0 ] || continue
    fi
    sleep $((attempt * RETRY_SECONDS))
  done
  err "The maintenance rule may still be up on $ALB_NAME, so formy.co.il/api/* answers 503 maintenance: $(manual_removal)"
  return 1
}

# wait_for_api: until formy-api has a healthy target, so the maintenance rule
# comes down onto an API that answers rather than onto the ALB's own 503.
wait_for_api() {
  local deadline=$((SECONDS + MAINTENANCE_HOLD_SECONDS)) group healthy
  group="$(aws elbv2 describe-target-groups --names "$API_TARGET_GROUP" \
    --query 'TargetGroups[0].TargetGroupArn' --output text)" || group=""
  [[ "$group" == arn:* ]] || return 1
  while true; do
    healthy="$(aws elbv2 describe-target-health --target-group-arn "$group" \
      --query 'length(TargetHealthDescriptions[?TargetHealth.State==`healthy`])' --output text)" || healthy=""
    [[ ! "$healthy" =~ ^[1-9][0-9]*$ ]] || return 0
    [ "$SECONDS" -lt "$deadline" ] || return 1
    sleep "$POLL_SECONDS"
  done
}

drain() {
  require_env CLUSTER
  # First, so respondents get a calm 503 rather than the ALB's own.
  add_maintenance_rule || return 1
  scale "$QUEUE_SERVICE" 0
  scale "$SCHEDULER_SERVICE" 0
  scale "$API_SERVICE" 0
  local deadline=$((SECONDS + DRAIN_TIMEOUT_SECONDS)) remaining service n
  while true; do
    remaining=""
    for service in "$QUEUE_SERVICE" "$SCHEDULER_SERVICE" "$API_SERVICE"; do
      n="$(live_tasks --service-name "$service")"
      [ "$n" = "0" ] || remaining="$remaining $service($n)"
    done
    if [ -z "$remaining" ]; then
      note "Writers drained: no $API_SERVICE, $QUEUE_SERVICE or $SCHEDULER_SERVICE task is left."
      return 0
    fi
    if [ "$SECONDS" -ge "$deadline" ]; then
      err "Writers still running after ${DRAIN_TIMEOUT_SECONDS}s:$remaining."
      return 1
    fi
    note "Waiting for tasks to stop:$remaining"
    sleep "$POLL_SECONDS"
  done
}

advance() {
  require_env CLUSTER
  local task_definition="${1:?advance takes the queue task definition}" overrides task_arn exit_code stop_code reason script
  # The command is not `queue:work`, so the api entrypoint role applies: it
  # migrates this release's schema first, with every writer stopped. The
  # maintenance driver is `file`, so `down` covers only this container; the
  # drain is what makes the advance safe.
  script='php artisan down && php artisan native-entitlements:advance --acknowledge-writer-drain; rc=$?; php artisan up;'
  script+=' if [ "$rc" -eq 0 ]; then php artisan native-entitlements:check || rc=$?; fi;'
  script+=" if [ \"\$rc\" -eq 0 ]; then php artisan native-entitlements:retry-failed || rc=$RETRY_FAILED_EXIT; fi;"
  script+=' exit "$rc"'
  overrides="$(jq -cn --arg script "$script" '{containerOverrides:[{name:"queue",command:["sh","-c",$script]}]}')"
  task_arn="$(run_task "$task_definition" "$ADVANCE_STARTED_BY" "$overrides")" || return 1
  note "Re-seal task: $task_arn"
  wait_task "$task_arn" "$ADVANCE_TIMEOUT_SECONDS" || return 1
  read -r exit_code stop_code reason <<<"$(task_exit "$task_arn" queue)"
  print_task_logs "$task_definition" queue "$task_arn"
  case "$exit_code" in
    0) ;;
    "$RETRY_FAILED_EXIT")
      echo "::warning::The state is re-sealed, but native-entitlements:retry-failed failed. Retry the failed HandleSubscriptionCreated jobs by hand (queue:retry)." >&2
      ;;
    *)
      err "The re-seal task failed (exit=$exit_code, stop=$stop_code, reason=$reason)."
      return 1
      ;;
  esac
  note "Native entitlement state re-sealed by $task_arn."
}

# wait_for_advance: no re-seal task may still be running when writers return.
wait_for_advance() {
  local deadline=$((SECONDS + STOP_TIMEOUT_SECONDS)) n arns arn
  while true; do
    n="$(live_tasks --started-by "$ADVANCE_STARTED_BY")"
    [ "$n" != "0" ] || return 0
    if [ "$SECONDS" -ge "$deadline" ]; then
      err "A re-seal task is still running after ${STOP_TIMEOUT_SECONDS}s; restoring the writers anyway rather than leave production down."
      return 1
    fi
    arns="$(aws ecs list-tasks --cluster "$CLUSTER" --started-by "$ADVANCE_STARTED_BY" --desired-status RUNNING \
      --query 'taskArns' --output json 2>/dev/null | jq -r '.[]?' 2>/dev/null)" || arns=""
    for arn in $arns; do
      note "Stopping re-seal task $arn before restoring the writers."
      aws ecs stop-task --cluster "$CLUSTER" --task "$arn" --reason "writers restoring" >/dev/null || true
    done
    sleep "$POLL_SECONDS"
  done
}

restore() {
  require_env CLUSTER
  local api="${1:-}" queue="${2:-}" scheduler="${3:-}" failed="" invalid=0 service count attempt pair
  if [[ ! "$api" =~ ^[1-9][0-9]*$ || ! "$queue" =~ ^[1-9][0-9]*$ || "$scheduler" != "1" ]]; then
    invalid=1
    err "restore needs positive api and queue counts and a scheduler count of 1 (got api=$api queue=$queue scheduler=$scheduler)."
    api="${api:-2}" queue="${queue:-2}"
    [[ "$api" =~ ^[1-9][0-9]*$ ]] || api=2
    [[ "$queue" =~ ^[1-9][0-9]*$ ]] || queue=2
    scheduler=1
    err "Restoring the Terraform defaults instead: api=$api queue=$queue scheduler=$scheduler."
  fi
  wait_for_advance || invalid=1
  for pair in "$API_SERVICE:$api" "$QUEUE_SERVICE:$queue" "$SCHEDULER_SERVICE:$scheduler"; do
    service="${pair%%:*}" count="${pair##*:}"
    for attempt in 1 2 3 4 5; do
      if scale "$service" "$count"; then
        continue 2
      fi
      sleep $((attempt * RETRY_SECONDS))
    done
    failed="$failed $service=$count"
  done
  # Hold the calm 503 until the API answers again, but never past
  # MAINTENANCE_HOLD_SECONDS, and take the rule down whatever happened.
  if [[ "$failed" != *"$API_SERVICE="* ]] && ! wait_for_api; then
    note "No healthy $API_TARGET_GROUP target within ${MAINTENANCE_HOLD_SECONDS}s; taking the maintenance rule down anyway."
  fi
  remove_maintenance_rule || invalid=1
  if [ -n "$failed" ]; then
    err "Could not restore:$failed. Run: aws ecs update-service --cluster $CLUSTER --service <name> --desired-count <n>"
    return 1
  fi
  note "Restored $API_SERVICE=$api $QUEUE_SERVICE=$queue $SCHEDULER_SERVICE=$scheduler."
  return "$invalid"
}

untouched() {
  require_env CLUSTER
  local api="${1:-}" queue="${2:-}" scheduler="${3:-}" listed name count pair want seen=0 running stopped reseals listener rules
  if [[ ! "$api" =~ ^[1-9][0-9]*$ || ! "$queue" =~ ^[1-9][0-9]*$ || "$scheduler" != "1" ]]; then
    err "untouched needs positive api and queue counts and a scheduler count of 1 (got api=$api queue=$queue scheduler=$scheduler)."
    return 2
  fi
  # A runner that died between putting the rule up and scaling leaves the
  # counts untouched while every API call answers 503.
  if ! listener="$(https_listener)" || ! rules="$(maintenance_rules "$listener")"; then
    err "Could not read the listener rules on $ALB_NAME, so cannot tell whether the maintenance rule is up."
    return 2
  fi
  if [ -n "$rules" ]; then
    err "The re-seal maintenance rule is still up on $ALB_NAME ($(tr '\n' ' ' <<<"$rules")): formy.co.il/api/* answers 503 maintenance. Restoring takes it down."
    return 1
  fi
  # A runner that died after the in-job restore leaves the counts looking
  # untouched; the re-seal task it ran after its drain is still listed.
  running="$(aws ecs list-tasks --cluster "$CLUSTER" --started-by "$ADVANCE_STARTED_BY" --desired-status RUNNING \
    --query 'taskArns' --output json)" \
    && stopped="$(aws ecs list-tasks --cluster "$CLUSTER" --started-by "$ADVANCE_STARTED_BY" --desired-status STOPPED \
      --query 'taskArns' --output json)" \
    && reseals="$(jq -rn --argjson a "$running" --argjson b "$stopped" '($a // []) + ($b // []) | length')" \
    && [[ "$reseals" =~ ^[0-9]+$ ]] || {
    err "Could not list the re-seal tasks."
    return 2
  }
  if [ "$reseals" != "0" ]; then
    note "$reseals re-seal task(s) are listed, running or recently stopped: a drain happened."
    return 1
  fi
  listed="$(aws ecs describe-services --cluster "$CLUSTER" --services "$API_SERVICE" "$QUEUE_SERVICE" "$SCHEDULER_SERVICE" \
    --query 'services[].[serviceName,desiredCount]' --output text)" || {
    err "Could not read the writers' desired counts."
    return 2
  }
  for pair in "$API_SERVICE:$api" "$QUEUE_SERVICE:$queue" "$SCHEDULER_SERVICE:$scheduler"; do
    name="${pair%%:*}" want="${pair##*:}"
    count="$(awk -F '\t' -v name="$name" '$1 == name { print $2 }' <<<"$listed")"
    if [[ ! "$count" =~ ^[0-9]+$ ]]; then
      err "ECS reported no desired count for $name."
      return 2
    fi
    if [ "$count" != "$want" ]; then
      note "$name asks for $count tasks, not $want: a drain reached it."
      return 1
    fi
    seen=$((seen + 1))
  done
  note "$API_SERVICE=$api $QUEUE_SERVICE=$queue $SCHEDULER_SERVICE=$scheduler and no re-seal task: no drain reached the writers."
  [ "$seen" = 3 ]
}

# with_generation <generation>: the register-task-definition input for a copy
# of the task definition `describe-task-definition --include TAGS` printed on
# stdin, FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION set in every container
# and nothing else changed. ECS rejects a key it does not take rather than
# drop it, so an unknown one fails the registration instead of changing it.
with_generation() {
  jq --arg name "$GENERATION_VARIABLE" --arg value "$1" '
    (.tags // []) as $tags
    | .taskDefinition
    | del(.taskDefinitionArn, .revision, .status, .requiresAttributes, .compatibilities,
          .registeredAt, .registeredBy, .deregisteredAt)
    | .containerDefinitions |= map(
        if any(.environment[]?; .name == $name)
        then .environment |= map(if .name == $name then .value = $value else . end)
        else .environment = ((.environment // []) + [{name: $name, value: $value}])
        end)
    | if ($tags | length) > 0 then .tags = $tags else . end'
}

# writers_drained_now: the maintenance rule is up and formy-api, formy-queue
# and formy-scheduler ask for, and run, no task.
writers_drained_now() {
  local listener rules listed service count n
  if ! listener="$(https_listener)" || ! rules="$(maintenance_rules "$listener")"; then
    err "Could not read the listener rules on $ALB_NAME, so cannot tell whether the writers are drained. Nothing was changed."
    return 1
  fi
  if [ -z "$rules" ]; then
    err "The maintenance rule is not up, so the writers are not drained: run \`drain\` first. Nothing was changed."
    return 1
  fi
  listed="$(aws ecs describe-services --cluster "$CLUSTER" --services "$API_SERVICE" "$QUEUE_SERVICE" "$SCHEDULER_SERVICE" \
    --query 'services[].[serviceName,desiredCount]' --output text)" || listed=""
  for service in "$API_SERVICE" "$QUEUE_SERVICE" "$SCHEDULER_SERVICE"; do
    count="$(awk -F '\t' -v name="$service" '$1 == name { print $2 }' <<<"$listed")"
    n="$(live_tasks --service-name "$service")"
    if [ "$count" != "0" ] || [ "$n" != "0" ]; then
      err "$service asks for ${count:-?} task(s) and runs ${n} not STOPPED, so the writers are not drained: run \`drain\` first. Nothing was changed."
      return 1
    fi
  done
}

# switch_service <service> <generation>: point the service at a copy of the
# task definition it runs, with that generation, unless it runs it already.
# Prints the task definition it runs afterwards.
switch_service() {
  local service="$1" generation="$2" current task_definition described input registered=""
  read -r current task_definition <<<"$(service_generation "$service")" || current=""
  [ -n "$current" ] || return 1
  if [ "$current" = "$generation" ]; then
    note "$service already runs generation $generation: $task_definition"
    printf '%s\n' "$task_definition"
    return 0
  fi
  input="$(mktemp)"
  if described="$(aws ecs describe-task-definition --task-definition "$task_definition" --include TAGS --output json)" \
      && with_generation "$generation" <<<"$described" >"$input"; then
    registered="$(aws ecs register-task-definition --cli-input-json "file://$input" \
      --query 'taskDefinition.taskDefinitionArn' --output text)" || registered=""
  fi
  rm -f "$input"
  if [[ "$registered" != arn:* ]]; then
    err "Could not register a copy of $task_definition with generation $generation, so $service still runs generation $current."
    return 1
  fi
  current="$(aws ecs describe-task-definition --task-definition "$registered" --output json \
    | jq '.taskDefinition' | definition_generation)" || current=""
  if [ "$current" != "$generation" ]; then
    err "$registered says generation '${current}', not $generation, so $service was not pointed at it."
    return 1
  fi
  if ! aws ecs update-service --cluster "$CLUSTER" --service "$service" --task-definition "$registered" \
      --query 'service.[serviceName,taskDefinition]' --output text >/dev/null; then
    err "Could not point $service at $registered."
    return 1
  fi
  note "$service now runs $registered: $task_definition with $GENERATION_VARIABLE=$generation."
  printf '%s\n' "$registered"
}

set_generation() {
  require_env CLUSTER
  local generation="${1:-}" mode="${2:-}" service registered queue="" want=() listener rules
  if [[ ! "$generation" =~ ^[01]$ ]] || [ "$#" -gt 2 ] || { [ -n "$mode" ] && [ "$mode" != "--rolling" ]; }; then
    err "set-generation takes 0 or 1, drained, or 0 --rolling (got '$*')."
    return 1
  fi
  if [ "$mode" = "--rolling" ]; then
    if [ "$generation" != 0 ]; then
      err "Only the rollback to generation 0 may roll; generation 1 needs the full writer drain. Nothing was changed."
      return 1
    fi
    if ! listener="$(https_listener)" || ! rules="$(maintenance_rules "$listener")"; then
      err "Could not read the listener rules on $ALB_NAME. Nothing was changed."
      return 1
    fi
    if [ -n "$rules" ]; then
      err "The maintenance rule is up, so the writers are drained: run set-generation 0 without --rolling, then advance and restore. Nothing was changed."
      return 1
    fi
  else
    writers_drained_now || return 1
  fi

  # formy-queue-documents last: it is the one that rolls while drained.
  for service in "$API_SERVICE" "$QUEUE_SERVICE" "$SCHEDULER_SERVICE" "$QUEUE_DOCUMENTS_SERVICE"; do
    if ! registered="$(switch_service "$service" "$generation")"; then
      err "Stopped at $service. Every service before it runs generation $generation: run set-generation $* again to finish."
      return 1
    fi
    [ "$service" != "$QUEUE_SERVICE" ] || queue="$registered"
    [ "$service" = "$QUEUE_DOCUMENTS_SERVICE" ] || want+=("$service=$registered")
  done

  if [ "$mode" = "--rolling" ]; then
    await_services "${want[@]}" || return 1
    note "Rolled back to native entitlement authority generation 0. Commit native_entitlement_authority_generation = 0 in infra/terraform, or the next deploy stops at the seal gate."
  else
    note "Every service runs native entitlement authority generation $generation. Next: advance $queue, then restore."
  fi
  printf '%s\n' "$queue"
}

command="${1:-}"
shift || true
case "$command" in
  gate-definition) gate_definition "$@" ;;
  check) check "$@" ;;
  drain) drain ;;
  advance) advance "$@" ;;
  restore) restore "$@" ;;
  untouched) untouched "$@" ;;
  set-generation) set_generation "$@" ;;
  freeze) freeze "$@" ;;
  await-release) await_release "$@" ;;
  advance-frozen) advance_frozen "$@" ;;
  restart) restart ;;
  unfreeze) unfreeze "$@" ;;
  *)
    err "Usage: native-entitlement-seal.sh gate-definition|check|freeze|await-release|advance-frozen|restart|unfreeze|drain|set-generation|advance|restore|untouched (see the header)."
    exit 1
    ;;
esac
