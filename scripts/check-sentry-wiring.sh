#!/usr/bin/env bash
#
# CI guard: Sentry must stay wired to every tier we run.
#
# This exists because the production frontend reported nothing at all for an
# entire release cycle and nobody noticed. `client/runtimeConfig.js` resolves
# the browser DSN at BUILD time behind a `NUXT_PUBLIC_ENV === 'production'`
# gate, but neither docker/Dockerfile.client nor deploy-prod.yml sets
# NUXT_PUBLIC_ENV — so the image baked an empty DSN. The ECS task's
# `NUXT_PUBLIC_ENV=production` corrected `public.env` but could not re-run the
# build-time resolver. The live site served `SENTRY_DSN_PUBLIC:""` next to
# `env:"production"`, and `Sentry.init({ dsn: '' })` is a silent no-op: no
# browser errors, no SSR errors, no session replay, no frontend traces, and no
# warning anywhere. The backend reported normally the whole time, which made the
# dashboards look healthy.
#
# Every assertion below corresponds to a way that failure can come back:
#
#   1. The Nuxt task must inject the DSN at RUNTIME (the only layer that works).
#   2. The Laravel tiers must keep queue-job transactions on, otherwise the
#      worker — where every email, webhook and integration call runs — has no
#      performance data.
#   3. The scheduler is a singleton on FARGATE_SPOT; every scheduled command
#      must be covered by a monitoring channel or its death is undetectable.
#      Note this is deliberately NOT "every command carries ->sentryMonitor()".
#      Sentry bills cron monitors per seat and this org owns one: registering a
#      tenth monitor does not add monitoring, it flips nine of them to
#      `disabled` and rejects their check-ins as `over_quota` — which is
#      indistinguishable from healthy silence. The earlier version of this guard
#      enforced exactly that and stayed green while the thing it guarded was
#      switched off. Coverage now means the watchdog (which reports through the
#      un-metered error channel) *or* one of the few native monitor seats.
#   4. api / queue / scheduler must stay distinguishable in the Sentry UI.
#
# Exits 0 if everything is wired, non-zero otherwise.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

CLIENT_TF="infra/terraform/service_client.tf"
COMMON_TF="infra/terraform/service_common.tf"
SENTRY_CONFIG="api/config/sentry.php"
CONSOLE_KERNEL="api/app/Console/Kernel.php"

failures=()

require_file() {
  if [ ! -f "$1" ]; then
    failures+=("$1 is missing")
    return 1
  fi
}

# ── 1. Browser + Nitro SSR DSN is injected at runtime ────────────────────
if require_file "$CLIENT_TF"; then
  if ! grep -q 'NUXT_PUBLIC_SENTRY_DSN_PUBLIC' "$CLIENT_TF"; then
    failures+=("$CLIENT_TF does not set NUXT_PUBLIC_SENTRY_DSN_PUBLIC — the Nuxt image bakes an EMPTY DSN, so the browser and SSR SDKs would initialise disabled and report nothing")
  fi
  for rate in TRACES REPLAY ERROR_REPLAY; do
    if ! grep -q "NUXT_PUBLIC_SENTRY_${rate}_SAMPLE_RATE" "$CLIENT_TF"; then
      failures+=("$CLIENT_TF does not set NUXT_PUBLIC_SENTRY_${rate}_SAMPLE_RATE")
    fi
  done
fi

# The runtime override is only reachable because the key exists in the baked
# runtime config. If the key is renamed or dropped there, Nitro's applyEnv has
# nothing to override and the task variable silently does nothing.
if [ -f client/runtimeConfig.js ]; then
  if ! grep -q 'SENTRY_DSN_PUBLIC:' client/runtimeConfig.js; then
    failures+=("client/runtimeConfig.js no longer declares a SENTRY_DSN_PUBLIC key; Nitro can only override runtime-config keys that already exist, so NUXT_PUBLIC_SENTRY_DSN_PUBLIC would be ignored")
  fi
fi

# Both SDK entry points must go through the shared resolver, which is what
# turns a missing DSN from a silent no-op into a logged error.
for cfg in client/sentry.client.config.ts client/sentry.server.config.ts; do
  if [ -f "$cfg" ] && ! grep -q 'resolveRuntimeDsn' "$cfg"; then
    failures+=("$cfg does not use resolveRuntimeDsn() from lib/sentry/dsn.js; a missing DSN would fail silently again")
  fi
done

# ── 2. Queue jobs are traced ─────────────────────────────────────────────
if require_file "$SENTRY_CONFIG"; then
  if ! grep -q "SENTRY_TRACE_QUEUE_ENABLED', true" "$SENTRY_CONFIG"; then
    failures+=("$SENTRY_CONFIG must default queue_job_transactions to true; the queue worker is where every email, webhook, integration call and PDF render runs")
  fi
  if ! grep -q "'server_name'" "$SENTRY_CONFIG"; then
    failures+=("$SENTRY_CONFIG must set server_name so api/queue/scheduler events are distinguishable")
  fi
fi

if require_file "$COMMON_TF"; then
  if ! grep -q 'SENTRY_TRACE_QUEUE_ENABLED", value = "true"' "$COMMON_TF"; then
    failures+=("$COMMON_TF must set SENTRY_TRACE_QUEUE_ENABLED=true for the Sentry-enabled task environment")
  fi
  # ── 4. Per-tier attribution ────────────────────────────────────────────
  for tier in formy-api formy-queue formy-scheduler; do
    if ! grep -q "SENTRY_SERVER_NAME\", value = \"$tier\"" "$COMMON_TF"; then
      failures+=("$COMMON_TF does not tag a tier as '$tier' via SENTRY_SERVER_NAME")
    fi
  done
fi

for pair in "infra/terraform/service_api.tf:api_environment_web" \
            "infra/terraform/service_queue.tf:api_environment_queue" \
            "infra/terraform/scheduler.tf:api_environment_scheduler"; do
  file="${pair%%:*}"
  want="${pair##*:}"
  if [ -f "$file" ] && ! grep -q "local\.$want" "$file"; then
    failures+=("$file must use local.$want so its Sentry events carry the right SENTRY_SERVER_NAME")
  fi
done

# ── 3. Every scheduled command is covered by a monitoring channel ────────
if require_file "$CONSOLE_KERNEL"; then
  scheduled="$(grep -cE '\$schedule->command\(' "$CONSOLE_KERNEL" || true)"
  covered="$(grep -cE '\$this->monitor\(\$schedule->command\(' "$CONSOLE_KERNEL" || true)"

  if [ "$scheduled" -eq 0 ]; then
    failures+=("$CONSOLE_KERNEL: could not find any \$schedule->command(...) entries; this guard needs updating")
  elif [ "$scheduled" -ne "$covered" ]; then
    failures+=("$CONSOLE_KERNEL schedules $scheduled command(s) but only $covered are wrapped in \$this->monitor(); an unmonitored scheduled command can stop running forever without a single alert")
  fi

  # The watchdog is the channel that covers everything not holding a seat, so
  # its own absence would silently un-monitor the whole scheduler.
  if ! grep -qE "scheduler:watchdog" "$CONSOLE_KERNEL"; then
    failures+=("$CONSOLE_KERNEL must schedule scheduler:watchdog; it is the only monitor for every command without a native Sentry cron seat")
  fi

  # Re-adding a blanket ->sentryMonitor() is the exact regression that took the
  # scheduler dark: it exhausts the single seat and disables the others.
  bare_monitors="$(grep -cE '^[[:space:]]*->sentryMonitor\(' "$CONSOLE_KERNEL" || true)"
  if [ "$bare_monitors" -gt 0 ]; then
    failures+=("$CONSOLE_KERNEL calls ->sentryMonitor() directly $bare_monitors time(s); route native monitors through \$this->monitor() so they stay inside the org's cron-monitor seat budget")
  fi
fi

# ── 5. The alert rules still match the tags the app actually sets ────────
# Capturing an event is only half of monitoring; something has to notice it.
# Four of the five rules in infra/terraform-sentry match on a tag the
# application sets on purpose, because Formy's expensive failures are quiet
# (a feature that fails open trickles, it does not spike) and would never trip
# Sentry's volume-based "high priority" heuristics.
#
# That makes the tag name a contract across two repos' worth of distance:
# rename the tag in PHP and the rule keeps existing, keeps looking healthy in
# the Sentry UI, and silently matches nothing forever. Assert both ends.
ALERTS_TF="infra/terraform-sentry/alerts.tf"

if require_file "$ALERTS_TF"; then
  # tag name -> the file that is supposed to set it
  tag_sources=(
    "fail_open_operation:api/app/Service/Observability/FailOpenReporter.php"
    "scheduler_watchdog_reason:api/app/Service/Observability/SchedulerWatchdog.php"
    "paddle_webhook_signature_reason:api/app/Http/Middleware/VerifyPaddleWebhookSignature.php"
    "queue_watchdog_reason:api/app/Service/Observability/QueueWatchdog.php"
  )

  for pair in "${tag_sources[@]}"; do
    tag="${pair%%:*}"
    src="${pair##*:}"

    if [ -f "$src" ] && ! grep -q "setTag('$tag'" "$src"; then
      failures+=("$src no longer sets the '$tag' tag, but $ALERTS_TF still alerts on it; the rule would match nothing and the failure it guards would go unnoticed")
    fi

    if ! grep -q "\"$tag\"" "$ALERTS_TF"; then
      failures+=("$ALERTS_TF has no alert rule matching the '$tag' tag, so $src can set it forever without notifying anyone")
    fi
  done

  # The import blocks are what stop an apply from duplicating the live rules
  # instead of adopting them. Losing them would not fail a plan — it would
  # quietly create a second copy of every alert.
  #
  # Counted across the whole module, not just alerts.tf, so a new file (like
  # filters.tf) cannot add an unadopted resource unnoticed.
  #
  # Every rule here predates the module and is adopted, with ONE documented
  # exception: a rule this module is the first to declare has nothing to import,
  # because it does not exist in Sentry until the first apply creates it. Those
  # are listed below by resource address rather than waived by loosening the
  # count, so adding a genuinely new rule stays a deliberate, reviewable act and
  # a *forgotten* import block is still caught.
  #
  # Once a listed rule has been applied it exists in state and is never
  # recreated, so entries may be left in place; they are not load-bearing after
  # the first apply.
  created_here=(
    "sentry_alert.queue_watchdog"
  )

  sentry_tf_dir="$(dirname "$ALERTS_TF")"
  rule_count="$(cat "$sentry_tf_dir"/*.tf | grep -cE '^resource "sentry_' || true)"
  import_count="$(cat "$sentry_tf_dir"/*.tf | grep -cE '^import \{' || true)"

  created_here_count=0
  for address in ${created_here[@]+"${created_here[@]}"}; do
    type="${address%%.*}"
    name="${address##*.}"

    if grep -qE "^resource \"$type\" \"$name\"" "$sentry_tf_dir"/*.tf; then
      created_here_count=$((created_here_count + 1))
    else
      failures+=("$sentry_tf_dir has no '$address' resource, but check-sentry-wiring still exempts it from the import-block count; drop the stale entry or the exemption will mask a genuinely unadopted rule")
    fi
  done

  if [ "$((rule_count - created_here_count))" -ne "$import_count" ]; then
    failures+=("$sentry_tf_dir declares $rule_count Sentry resource(s) and exempts $created_here_count as created-here, but has $import_count import block(s); a resource without an import block is recreated rather than adopted, duplicating the live alert")
  fi
fi

# 5. The Nitro server bundle must INLINE lib/sentry/*, not externalise it.
#
# Both `sentry.server.config.ts` (dsn.js) and the `/_e` tunnel route
# (tunnel.js) import first-party files from `client/lib/sentry/`. Left to
# itself Nitro externalises them and emits a relative specifier with the wrong
# depth — `../../../../../../lib/sentry/dsn.js`, six directories above
# `.nuxt/dev`, outside the project entirely. Nothing fails at build time: the
# build reports success and then *every* SSR render dies with
# `Cannot find module '/lib/sentry/dsn.js'`, so `nuxt dev` answers 500 on every
# route. It is a Sentry-shaped failure that takes the whole frontend with it,
# which is why it is guarded here.
#
# This used to pin the exact `lib/sentry` regex. That spelling was a patch on
# one directory, and the identical failure came back through
# `lib/forms/computed/` and `lib/forms/pdf/` as soon as the server bundle
# reached them, so the config now inlines the whole first-party `lib/` — which
# contains `lib/sentry` by construction. Assert the property (nothing under
# `lib/` is externalised) rather than the spelling, so the guard keeps holding
# whichever of the two forms the config uses.
if ! grep -Eq 'inline: \[(/\[\\\\/\]lib\[\\\\/\]sentry\[\\\\/\]/|FIRST_PARTY_LIB_DIR)' client/nuxt.config.ts; then
  failures+=("client/nuxt.config.ts no longer inlines lib/sentry into the Nitro bundle (nitro.externals.inline expects either the lib/sentry regex or FIRST_PARTY_LIB_DIR, which covers it); without it Nitro emits an unresolvable relative import and every SSR render returns 500 while the build still reports success")
fi

# The general form is only equivalent if it really does resolve to this app's
# own lib/. A `FIRST_PARTY_LIB_DIR` pointing anywhere else would satisfy the
# grep above while inlining nothing.
if grep -q 'inline: \[FIRST_PARTY_LIB_DIR' client/nuxt.config.ts; then
  if ! grep -q "const FIRST_PARTY_LIB_DIR = fileURLToPath(new URL('./lib/', import.meta.url))" client/nuxt.config.ts; then
    failures+=("client/nuxt.config.ts inlines FIRST_PARTY_LIB_DIR but no longer resolves it to the app's own lib/ directory, so lib/sentry may not be covered after all")
  fi
fi

if [ "${#failures[@]}" -gt 0 ]; then
  echo "check-sentry-wiring: FAIL — ${#failures[@]} gap(s) in observability wiring:" >&2
  for f in "${failures[@]}"; do
    echo "  - $f" >&2
  done
  echo >&2
  echo "Sentry failures are silent by construction: a disabled SDK throws nothing" >&2
  echo "and logs nothing, so the only signal is the absence of events — which" >&2
  echo "looks exactly like a healthy system. Keep these assertions passing." >&2
  exit 1
fi

echo "check-sentry-wiring: OK — browser, SSR, API, queue and scheduler are all instrumented."
