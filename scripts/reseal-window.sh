#!/usr/bin/env bash
#
# Refuses a native entitlement re-seal outside its window.
#
# A re-seal freezes billing and entitlement writes
# (scripts/native-entitlement-seal.sh): for the 20 to 40 minutes of a deploy's
# rollout, owners cannot upgrade, change plans or redeem a license, and are
# asked to try again in a few minutes. Forms and the rest of the API keep
# serving. It may only start in the hours when the fewest people use Formy,
# measured in Israel time, where they are. .github/workflows/deploy-prod.yml
# asks when a `reseal: true` run starts and again right before its freeze,
# which comes after cloud CI and the image builds;
# .github/workflows/native-entitlement-reseal.yml asks right before its freeze.
# The window, the traffic behind it and the override are in
# docs/development/mcp-durable-operations.mdx, "The re-seal window".
#
#   reseal-window.sh check
#
# Env:
#   RESEAL_WINDOW_START, RESEAL_WINDOW_END
#       HH:MM, Israel time (Asia/Jerusalem, so daylight saving is followed). A
#       freeze may start from START up to, not including, END. END before START
#       spans midnight. The workflows set both, in one place each.
#   RESEAL_WINDOW_OVERRIDE
#       "true" lets a run outside the window go ahead, with a warning: the
#       workflow_dispatch input `reseal_outside_window_override`.
#   RESEAL_WINDOW_HINT
#       Optional. Appended to the refusal (what the refusal left untouched).
#   RESEAL_WINDOW_NOW
#       Epoch seconds to judge instead of now. Tests only.
#
# Exits 0 inside the window or when overridden, 1 outside it (or when the
# Israel time cannot be read), and 2 when the window itself is malformed.
set -euo pipefail

ZONE=Asia/Jerusalem

summary() {
  [ -z "${GITHUB_STEP_SUMMARY:-}" ] || printf '%s\n\n' "$*" >>"$GITHUB_STEP_SUMMARY"
}

# minutes <HH:MM>: minutes since midnight, or fails.
minutes() {
  [[ "$1" =~ ^([01][0-9]|2[0-3]):([0-5][0-9])$ ]] || return 1
  echo $((10#${BASH_REMATCH[1]} * 60 + 10#${BASH_REMATCH[2]}))
}

# israel_time <epoch>: "HH:MM <abbreviation> <offset> <weekday>" in Asia/Jerusalem.
israel_time() {
  TZ="$ZONE" date -d "@$1" '+%H:%M %Z %z %A' 2>/dev/null \
    || TZ="$ZONE" date -r "$1" '+%H:%M %Z %z %A'
}

check() {
  local start="${RESEAL_WINDOW_START:-}" end="${RESEAL_WINDOW_END:-}" override="${RESEAL_WINDOW_OVERRIDE:-false}"
  local hint="${RESEAL_WINDOW_HINT:-}" now="${RESEAL_WINDOW_NOW:-}" from to local_time zone offset weekday at inside=0 why

  if ! from="$(minutes "$start")" || ! to="$(minutes "$end")" || [ "$from" = "$to" ]; then
    echo "::error title=Re-seal window::The re-seal window is malformed (RESEAL_WINDOW_START=$start, RESEAL_WINDOW_END=$end): set both to distinct HH:MM times, Israel time." >&2
    return 2
  fi
  [ -n "$now" ] || now="$(date +%s)"
  if [[ ! "$now" =~ ^[0-9]+$ ]]; then
    echo "::error title=Re-seal window::RESEAL_WINDOW_NOW must be epoch seconds (got $now)." >&2
    return 2
  fi

  # Never a fixed UTC offset: Israel moves between +02:00 (IST) and +03:00
  # (IDT). A runner without the zone database would silently judge UTC, so the
  # zone has to prove it resolved.
  if read -r local_time zone offset weekday <<<"$(israel_time "$now")" \
    && [[ "$local_time" =~ ^[0-9]{2}:[0-9]{2}$ ]] \
    && { [ "$zone $offset" = "IST +0200" ] || [ "$zone $offset" = "IDT +0300" ]; }; then
    at="$(minutes "$local_time")"
    if [ "$from" -lt "$to" ]; then
      [ "$at" -lt "$from" ] || [ "$at" -ge "$to" ] || inside=1
    else
      [ "$at" -lt "$from" ] && [ "$at" -ge "$to" ] || inside=1
    fi
    why="It is $local_time on $weekday in Israel ($zone, UTC${offset:0:3}:${offset:3:2})."
  else
    why="This runner could not tell the time in Israel ($ZONE resolved to '${local_time:-} ${zone:-} ${offset:-}'), so it cannot tell whether the re-seal window is open."
  fi

  if [ "$inside" = 1 ]; then
    echo "::notice title=Re-seal window::$why The re-seal window ($start-$end Israel time) is open."
    summary "**Re-seal window open.** $why Re-seals may start $start-$end Israel time."
    return 0
  fi
  if [ "$override" = "true" ]; then
    echo "::warning title=Re-seal window overridden::$why A re-seal outside its window ($start-$end Israel time) is going ahead because reseal_outside_window_override is set. Owners changing their billing are asked to try again in a few minutes until it is done."
    summary "**Re-seal window overridden.** $why The re-seal runs outside $start-$end Israel time because \`reseal_outside_window_override\` is set."
    return 0
  fi
  echo "::error title=Re-seal window::$why A re-seal freezes billing and entitlement writes, and owners who upgrade, change plans or redeem a license meanwhile are asked to try again in a few minutes, so it may only start between $start and $end Israel time, when Formy is quietest. Run it again inside that window, or, if waiting costs more than that, run it with reseal_outside_window_override checked.${hint:+ $hint}" >&2
  summary "**Refused: outside the re-seal window.** $why Re-seals may start only $start-$end Israel time (docs/development/mcp-durable-operations.mdx, \"The re-seal window\"). Run again inside the window, or check \`reseal_outside_window_override\`.${hint:+ $hint}"
  return 1
}

case "${1:-}" in
  check) check ;;
  *)
    echo "::error::Usage: reseal-window.sh check (see the header)." >&2
    exit 2
    ;;
esac
