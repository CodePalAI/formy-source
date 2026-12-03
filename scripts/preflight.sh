#!/usr/bin/env bash
#
# Formy preflight: run formy-ci.yml's suite on this machine, then ship to main.
#
# Formy is changed only by Copilot agents on one workstation, pushing straight
# to main. GitHub Actions used to run all of formy-ci.yml for every one of
# those pushes, as deploy-prod.yml's `ci` job: the largest line of a
# $200+/month Actions bill, re-running on 2-core hosted runners a suite this
# machine finishes far faster. This script runs that suite here instead, and
# --push records the result on the commit in a form deploy-prod.yml accepts in
# place of its own `ci` job.
#
# Usage
#   scripts/preflight.sh --push         verify HEAD, then push it to main (the normal way to ship)
#   scripts/preflight.sh                verify HEAD without pushing
#   scripts/preflight.sh --only a,b     re-run some jobs while fixing them (never attests)
#   scripts/preflight.sh --check <rev>  exit 0 when <rev>'s tree has a local pass stamp
#   scripts/preflight.sh --env-blocked  exit 0 while this machine is recorded as unable to run the suite
#   scripts/preflight.sh --policy       print this machine's release policy; exit 0 when its releases are orchestrated
#   scripts/preflight.sh --approved <rev>  exit 0 when <rev> may go to main from this machine
#   scripts/preflight.sh --list         list the jobs
#
# Options
#   --rev <rev>    verify <rev> instead of HEAD (not with --push)
#   --full         run every job even when only documentation changed
#   --fail-fast    stop starting new steps after the first failure
#
# What runs. Jobs mirror formy-ci.yml. Wherever a job is a list of commands,
# the commands are read from formy-ci.yml at the revision under test, so the
# two cannot drift apart silently:
#   guardrails       every single-line `run:` of the job, the upstream fetch
#                    and the shell-parse loop; first, the gitleaks scan
#                    deploy-prod.yml's prepare-source job gives the public
#                    source archive, which no formy-ci job runs
#                    (scripts/scan-public-source.sh)
#   backend          builds the evidence verifier, then the whole Pest suite,
#                    --parallel, with FORMY_REQUIRE_PLANE_VERIFIER=1
#   evidence-plane   the evidence service's npm checks and vectors, then
#                    terraform fmt/init/validate of every infra/evidence-plane
#                    root module
#   migrations       migrate, the pending check and both email checks on a
#                    throwaway Postgres cluster; the partition check; every
#                    isolated Postgres suite (--backend=local, several at once)
#   mcp-harness      the job's `node --test` command, in an owned linked
#                    worktree with its own installs, as the job does
#   mcp-ingress      terraform fmt/init/validate and scripts/test-mcp-ingress.py
#   frontend-checks  every single-line `run:` of the job: lint, capability
#                    manifest, contrast, real-browser tests
#   frontend-tests   the unit suite once per timezone of the job's `for tz in`
#                    loop, unsharded
# frontend-build is not mirrored: a deploy's build-client job compiles the same
# revision before anything ships (formy-ci's caller_builds_client).
#
# Scope. When every file changed against origin/main is documentation
# (docs/**, *.prompt.md, the rule deploy-prod.yml uses to skip a deploy), only
# guardrails run and nothing is attested: the push ships no code of its own,
# and the cloud runs its claim guards on it regardless. A moved file counts at
# its old path too, so moving code into docs/ is not documentation. Anything
# else runs everything.
#
# Where. Never in your worktree. It runs in a clean, detached checkout of the
# exact commit with shared objects, at ~/.cache/formy-preflight/checkout
# (FORMY_PREFLIGHT_HOME). Dependencies are installed the way CI installs them,
# and the environment is scrubbed of your shell's variables (TZ=UTC, CI=true).
# One run at a time per machine: later runs queue on a lock, which --push
# holds until its push lands.
#
# Disk. A run's logs stay a week, under runs/ in FORMY_PREFLIGHT_HOME. Its
# Postgres clusters go as soon as it is done with them, their servers stopped
# first, whether the run passes, fails or is interrupted; the migrations job's
# server.log stays with the logs. Later runs remove what a run killed outright
# leaves: the isolated suites' clusters as the next run starts, the migrations
# job's once it is a day old. FORMY_PREFLIGHT_KEEP_PG=1 keeps the migrations
# job's cluster (runs/<run>/postgres/data) for debugging, for that day.
# Terraform providers live once, in terraform-plugin-cache/ there, which holds
# the versions the verified commit's lock files pin; the checkout's .terraform
# directories only link to it and go with every clean.
#
# Attestation. A passing full run writes a stamp for the commit's *tree* under
# $(git rev-parse --git-common-dir)/formy-preflight/stamps, shared by every
# worktree. --push then adds a `Formy-Preflight: <tree>` trailer to the tip
# commit (a message-only amend, so the tree does not change) and pushes. The
# pre-push hook refuses code pushes to main without that trailer and a
# matching stamp. deploy-prod.yml skips its cloud CI only when the tip's
# trailer names the tip's own tree, or the tip reaches such a commit through
# documentation-only commits. Web merges, bots and `FORMY_CLOUD_CI=1 git push`
# get cloud CI.
#
# Main moves. Runs queue on the lock while other agents ship, so --push
# rebases a clean worktree onto a moved origin/main (after queueing, and again
# if the push is refused because main moved during the suite) and verifies
# the rebased tree. A conflict stops the run for the agent to resolve.
#
# When this machine cannot run the suite. A missing tool, or a Chromium that
# cannot launch, is the machine's problem rather than the change's.
# Preflight records it beside the pass stamps
# (<git common dir>/formy-preflight/environment-blocked), and --push then
# ships for cloud CI by itself. The record lasts three hours, or until a
# reboot, and a full run that finds the machine healthy clears it.
# The pre-push hook accepts `FORMY_CLOUD_CI=1` only while such a record
# stands. `FORMY_CLOUD_CI=user` is for a push the user explicitly asked to
# send to cloud CI, and `FORMY_CLOUD_CI=release`, accepted only where
# releases are orchestrated, for the release driver's push of a release a
# local preflight would hold up (AGENTS.md, "Pushing to main").
#
# Orchestrated machines. Where ~/.config/formy/release-policy (in the
# account's own home, whatever $HOME says, and outside every checkout;
# FORMY_RELEASE_POLICY_FILE for tests) says mode=orchestrated, or cannot be
# read, one
# release driver ships every change after the release orchestrator's review
# (AGENTS.md, "Pushing to main"), and two more rules hold:
#  - An update to main goes through, from --push or the pre-push hook, only
#    while the orchestrator's GO is live: release-go beside the policy, with
#    tree=<the approved tree> and expires=<epoch, 12 hours at most>. --push
#    refuses at once without one, and before verifying when main's move or a
#    PATCHES.md seam makes another tree; the push that lands uses it up.
#  - A run of any job beyond guardrails is a heavy job: it runs only under
#    the slot of the policy's heavy_dir/heavy-run.sh (an ancestor process
#    holds it), then waits for the Mac-wide lock (mac_lock) to be the
#    bridge's and for the host (min_free_gb, health_file, critical_file).
# Without that file nothing here changes. Deleting it is the off switch.
#
# Toolchain: Node matching client/.nvmrc (its exact version when installed,
# otherwise the same major), PHP 8.3 with composer, PostgreSQL server
# binaries, Terraform, python3, a reachable Docker daemon (colima is found
# automatically), gitleaks at the version deploy-prod.yml pins (without it,
# its image runs in Docker) and a Chromium that can launch. Overrides:
# FORMY_NODE_BIN, FORMY_PHP_BIN, DOCKER_HOST, FORMY_PREFLIGHT_PG_JOBS,
# FORMY_PREFLIGHT_VITEST_WORKERS, FORMY_PREFLIGHT_PEST_PROCESSES,
# FORMY_PREFLIGHT_KEEP_PG (see Disk).

set -uo pipefail

TRAILER_KEY="Formy-Preflight"
JOBS_ALL="guardrails backend evidence-plane migrations mcp-harness mcp-ingress frontend-checks frontend-tests"
TAB="$(printf '\t')"

say() { printf '[preflight] %s\n' "$*"; }
warn() { printf '[preflight] WARNING: %s\n' "$*" >&2; }
die() {
  printf '[preflight] ERROR: %s\n' "$*" >&2
  exit 1
}

usage() {
  sed -n '3,/^$/p' "$0" | sed -E 's/^# ?//'
}

is_docs_path() {
  case "$1" in
    docs/* | *.prompt.md) return 0 ;;
    *) return 1 ;;
  esac
}

short() {
  printf '%s' "$1" | cut -c1-12
}

# --- Stamps (dependency-free: the pre-push hook calls --check) --------------

stamp_dir() {
  local common
  common="$(git rev-parse --git-common-dir 2>/dev/null)" || return 1
  common="$(cd "$common" && pwd -P)" || return 1
  printf '%s/formy-preflight/stamps\n' "$common"
}

tree_of() {
  git rev-parse --verify --quiet "$1^{tree}"
}

stamp_valid() {
  local file
  file="$(stamp_dir)/$1" || return 1
  [ -f "$file" ] && grep -qx 'result=pass' "$file" && grep -qx 'scope=full' "$file"
}

# --- Environment record (dependency-free: the pre-push hook calls --env-blocked)

PREFLIGHT_HOME="${FORMY_PREFLIGHT_HOME:-$HOME/.cache/formy-preflight}"
# Beside the pass stamps: every worktree of this clone shares it, and a
# push's environment cannot point the pre-push hook at a different one.
ENV_BLOCKED="$(stamp_dir 2>/dev/null)"
ENV_BLOCKED="${ENV_BLOCKED:+${ENV_BLOCKED%/stamps}/environment-blocked}"
# A record that this machine cannot run the suite lapses after this long, so a
# problem fixed without a reboot is noticed; a reboot voids it at once.
ENV_BLOCKED_TTL=10800

# Changes on every reboot. The known Chromium failure (a wedged macOS
# power-management service) lasts until one.
boot_id() {
  local id
  id="$(sysctl -n kern.boottime 2>/dev/null | sed -nE 's/.*sec = ([0-9]+).*/\1/p')"
  [ -n "$id" ] || id="$(awk '$1 == "btime" { print $2 }' /proc/stat 2>/dev/null)"
  printf '%s\n' "$id"
}

# Succeeds, printing the recorded reason, while a current record says this
# machine cannot run the suite: `FORMY_CLOUD_CI=1 git push` is honoured then.
environment_blocked() {
  local epoch boot
  [ -f "$ENV_BLOCKED" ] || return 1
  epoch="$(sed -n 's/^epoch=//p' "$ENV_BLOCKED")"
  boot="$(sed -n 's/^boot=//p' "$ENV_BLOCKED")"
  case "$epoch" in '' | *[!0-9]*) return 1 ;; esac
  [ $(($(date +%s) - epoch)) -lt "$ENV_BLOCKED_TTL" ] || return 1
  [ -z "$boot" ] || [ "$boot" = "$(boot_id)" ] || return 1
  sed -n 's/^reason=//p' "$ENV_BLOCKED"
}

if [ "${1:-}" = "--env-blocked" ]; then
  if blocked_reason="$(environment_blocked)"; then
    say "this machine cannot run the suite: $blocked_reason (recorded $(sed -n 's/^since=//p' "$ENV_BLOCKED"))"
    exit 0
  fi
  say "no current record that this machine cannot run the suite"
  exit 1
fi

if [ "${1:-}" = "--check" ]; then
  [ -n "${2:-}" ] || die "--check needs a revision"
  check_tree="$(tree_of "$2")" || die "unknown revision: $2"
  if stamp_valid "$check_tree"; then
    say "tree $(short "$check_tree") passed preflight at $(sed -n 's/^finished_at=//p' "$(stamp_dir)/$check_tree")"
    exit 0
  fi
  say "tree $(short "$check_tree") has no preflight pass stamp"
  exit 1
fi

# --- Release policy (dependency-free: the pre-push hook calls --approved) ------

# The account's own home, from the user database rather than $HOME: a
# command's HOME=... cannot move this machine's policy.
account_home() {
  local user home
  user="$(id -un 2>/dev/null)"
  case "$user" in '' | *[!A-Za-z0-9._-]*) return 1 ;; esac
  eval "home=~$user"
  case "$home" in /*) printf '%s\n' "$home" ;; *) return 1 ;; esac
}

# Machine-local and outside every checkout: no file, no policy, and nothing in
# this section changes what preflight or the pre-push hook do.
RELEASE_POLICY="${FORMY_RELEASE_POLICY_FILE:-$(account_home || printf '%s' "$HOME")/.config/formy/release-policy}"
RELEASE_GO="$(dirname "$RELEASE_POLICY")/release-go"
# A GO lives a working day at most, so a stale one never ships another tree.
RELEASE_GO_TTL=43200

policy_value() {
  [ -f "$RELEASE_POLICY" ] || return 0
  sed -n "s/^$1=//p" "$RELEASE_POLICY" 2>/dev/null | tail -1
}

# A path from the policy, a leading ~/ read as the account's home.
policy_path() {
  local value
  value="$(policy_value "$1")"
  case "$value" in "~/"*) value="$(account_home || printf '%s' "$HOME")/${value#\~/}" ;; esac
  printf '%s' "$value"
}

# A whole number from the policy, or $2 when it has none.
policy_number() {
  local value
  value="$(policy_value "$1")"
  case "$value" in '' | *[!0-9]*) value="$2" ;; esac
  printf '%s' "$value"
}

# The policy exists but cannot be read, or its directory cannot be searched.
policy_unreadable() {
  if [ -f "$RELEASE_POLICY" ]; then
    [ ! -r "$RELEASE_POLICY" ]
  else
    [ -d "${RELEASE_POLICY%/*}" ] && [ ! -x "${RELEASE_POLICY%/*}" ]
  fi
}

# A policy this account cannot read still stands: the guard fails closed.
orchestrated() {
  policy_unreadable && return 0
  [ "$(policy_value mode)" = orchestrated ]
}

# Prints the tree the release orchestrator approved for one push to main,
# while that GO is live.
approved_tree() {
  local tree expires now
  [ -f "$RELEASE_GO" ] || return 1
  tree="$(sed -n 's/^tree=//p' "$RELEASE_GO" | tail -1)"
  expires="$(sed -n 's/^expires=//p' "$RELEASE_GO" | tail -1)"
  now="$(date +%s)"
  case "$tree" in '' | *[!0-9a-f]*) return 1 ;; esac
  [ "${#tree}" -eq 40 ] || return 1
  case "$expires" in '' | *[!0-9]*) return 1 ;; esac
  [ "$now" -lt "$expires" ] && [ $((expires - now)) -le "$RELEASE_GO_TTL" ] || return 1
  printf '%s\n' "$tree"
}

# What to do instead of pushing, on an orchestrated machine.
handoff() {
  local who
  who="$(policy_value handoff)"
  say "This machine's Formy releases are orchestrated: the release orchestrator reviews every change, and"
  say "one release driver composes, verifies and pushes it. Do not push to main or run --push here:"
  say "  1. Commit your work on your branch."
  say "  2. Message the release orchestrator${who:+ ($who)} with the range on main"
  say "     (origin/main..<your SHA>), a summary of the change, every migration or config change it"
  say "     makes, and the light checks you ran."
  say "Heavy jobs (a preflight, a full Pest, Vitest or Playwright run, an image build, a terraform plan)"
  say "run only through heavy-run.sh. scripts/preflight.sh --policy shows this machine's policy."
}

if [ "${1:-}" = "--policy" ]; then
  if ! orchestrated; then
    say "releases from this machine are not orchestrated (no mode=orchestrated in $RELEASE_POLICY): ship as AGENTS.md, \"Pushing to main\", says"
    exit 1
  fi
  say "releases from this machine are orchestrated ($RELEASE_POLICY)"
  handoff
  heavy_dir="$(policy_path heavy_dir)"
  [ -z "$heavy_dir" ] || say "heavy jobs: $heavy_dir/heavy-run.sh \"<team: what>\" -- <command>"
  if approved="$(approved_tree)"; then
    say "the release orchestrator's GO is live for tree $(short "$approved")"
  else
    say "no GO from the release orchestrator is live"
  fi
  exit 0
fi

if [ "${1:-}" = "--approved" ]; then
  [ -n "${2:-}" ] || die "--approved needs a revision"
  orchestrated || exit 0
  case "$2" in
    *[!0]*) ;;
    *)
      say "main is never deleted from this machine"
      exit 1
      ;;
  esac
  check_tree="$(tree_of "$2")" || die "unknown revision: $2"
  if approved="$(approved_tree)" && [ "$approved" = "$check_tree" ]; then
    say "the release orchestrator's GO names tree $(short "$check_tree")"
    exit 0
  fi
  if [ -n "${approved:-}" ]; then
    say "the release orchestrator's GO names tree $(short "$approved"), not this tree $(short "$check_tree")."
  else
    say "no GO from the release orchestrator is live."
  fi
  handoff
  exit 1
fi

# --- Arguments --------------------------------------------------------------

# As given, for the heavy-run.sh line a refused run prints.
PREFLIGHT_ARGS=""
for arg in "$@"; do
  PREFLIGHT_ARGS="$PREFLIGHT_ARGS $(printf '%q' "$arg")"
done

mode=verify
rev=HEAD
only=""
full=0
fail_fast=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --push) mode=push ;;
    --rev)
      [ "$#" -ge 2 ] || die "--rev needs a value"
      rev="$2"
      shift
      ;;
    --rev=*) rev="${1#--rev=}" ;;
    --only)
      [ "$#" -ge 2 ] || die "--only needs a value"
      only="$2"
      shift
      ;;
    --only=*) only="${1#--only=}" ;;
    --full) full=1 ;;
    --fail-fast) fail_fast=1 ;;
    --list)
      printf '%s\n' $JOBS_ALL
      exit 0
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *) die "unknown option: $1 (see --help)" ;;
  esac
  shift
done

[ "$mode" = verify ] || [ "$rev" = HEAD ] || die "--push always ships HEAD; drop --rev"
[ "$mode" = verify ] || [ -z "$only" ] || die "--push needs the whole suite; drop --only"

selected_jobs=""
if [ -n "$only" ]; then
  for job in $(printf '%s' "$only" | tr ',' ' '); do
    case " $JOBS_ALL " in
      *" $job "*) selected_jobs="$selected_jobs $job" ;;
      *) die "unknown job '$job' (jobs: $JOBS_ALL)" ;;
    esac
  done
fi

WORKTREE="$(git rev-parse --show-toplevel 2>/dev/null)" || die "run this inside a Formy checkout"
cd "$WORKTREE" || exit 1
COMMIT="$(git rev-parse --verify --quiet "$rev^{commit}")" || die "unknown revision: $rev"
TREE="$(tree_of "$COMMIT")"

# On an orchestrated machine --push starts only for the tree the release
# orchestrator approved: refused here, it has rebased, committed and run nothing.
refuse_push() {
  [ -z "${RUN_DIR:-}" ] || rmdir "$RUN_DIR" 2>/dev/null
  printf '[preflight] ERROR: %s\n' "$1" >&2
  handoff >&2
  exit 1
}
if [ "$mode" = push ] && orchestrated; then
  approved="$(approved_tree)" || refuse_push "no GO from the release orchestrator is live, so nothing was pushed."
  [ "$approved" = "$TREE" ] || refuse_push "the release orchestrator's GO names tree $(short "$approved"), not HEAD's tree $(short "$TREE"), so nothing was pushed."
fi

STAMPS="$(stamp_dir)" || die "cannot locate the git common directory"
COMMON_DIR="${STAMPS%/formy-preflight/stamps}"
CHECKOUT="$PREFLIGHT_HOME/checkout"
TF_PLUGIN_CACHE="$PREFLIGHT_HOME/terraform-plugin-cache"
LOCK="$PREFLIGHT_HOME/lock"
PG_JOBS="${FORMY_PREFLIGHT_PG_JOBS:-6}"
VITEST_WORKERS="${FORMY_PREFLIGHT_VITEST_WORKERS:-}"
PEST_PROCESSES="${FORMY_PREFLIGHT_PEST_PROCESSES:-}"
KEEP_PG="${FORMY_PREFLIGHT_KEEP_PG:-}"
RUN_STARTED="$(date +%s)"
RUN_DIR="$PREFLIGHT_HOME/runs/$(date +%Y%m%d-%H%M%S)-$(printf '%s' "$COMMIT" | cut -c1-8)"
mkdir -p "$RUN_DIR" || die "cannot create $RUN_DIR"

# --- Processes ----------------------------------------------------------------

# Every PID descended from $1, including $1, from one process-table snapshot.
descendants() {
  ps -A -o pid= -o ppid= | awk -v root="$1" '
    { parent[$1] = $2; order[NR] = $1 }
    END {
      keep[root] = 1
      grew = 1
      while (grew) {
        grew = 0
        for (i = 1; i <= NR; i++) {
          p = order[i]
          if (!(p in keep) && (parent[p] in keep)) { keep[p] = 1; grew = 1 }
        }
      }
      for (p in keep) print p
    }'
}

kill_tree() {
  local pids
  pids="$(descendants "$1")"
  # shellcheck disable=SC2086
  [ -z "$pids" ] || kill "-${2:-TERM}" $pids 2>/dev/null
  return 0
}

# For short probes only: the alarm reaches the exec'd process, not its children.
with_timeout() {
  local seconds="$1"
  shift
  perl -e 'alarm shift @ARGV; exec @ARGV or die "exec: $!\n"' "$seconds" "$@"
}

# run_limited <seconds> <log> <command...>: a watchdog that ends the whole
# process tree, because a hung browser or database outlives a killed parent.
run_limited() {
  local limit="$1" log="$2" pid dog rc
  shift 2
  "$@" >>"$log" 2>&1 &
  pid=$!
  (
    sleep "$limit"
    printf '\n[preflight] timed out after %ss\n' "$limit" >>"$log"
    kill_tree "$pid" TERM
    sleep 15
    kill_tree "$pid" KILL
  ) >/dev/null 2>&1 &
  dog=$!
  wait "$pid"
  rc=$?
  kill_tree "$dog" KILL
  wait "$dog" 2>/dev/null
  return "$rc"
}

duration() {
  printf '%dm%02ds' $(($1 / 60)) $(($1 % 60))
}

# --- Lock ---------------------------------------------------------------------

LOCK_HELD=0
LANE_PIDS=""

lock_owner_alive() {
  local pid started
  pid="$(sed -n 's/^pid=//p' "$LOCK/owner" 2>/dev/null)"
  started="$(sed -n 's/^started=//p' "$LOCK/owner" 2>/dev/null)"
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null || return 1
  [ "$(ps -o lstart= -p "$pid" 2>/dev/null)" = "$started" ]
}

# A run writes its owner record in one go once it holds the lock, `since=`
# last. Until that line is there the record says nothing about its run: it
# is still being written, or its writer died first.
lock_owner_recorded() {
  grep -q '^since=' "$LOCK/owner" 2>/dev/null
}

lock_is_ours() {
  [ "$(sed -n 's/^pid=//p' "$LOCK/owner" 2>/dev/null)" = "$$" ]
}

# Seconds since the lock directory was created (0 when it cannot be read).
# GNU's form goes first. GNU stat reads BSD's `-f` as "report on the file
# system" and `%m` as one more file, so the BSD form prints a file-system
# report for the lock rather than a time; BSD stat rejects `-c` and falls
# through to its own form. Anything but a plain number counts as unreadable.
lock_age() {
  local made
  made="$(stat -c %Y "$LOCK" 2>/dev/null || stat -f %m "$LOCK" 2>/dev/null)" || made=""
  case "$made" in
    '' | *[!0-9]*) echo 0 ;;
    *) echo $(( $(date +%s) - made )) ;;
  esac
}

acquire_lock() {
  local waited=0 owner since
  [ "$LOCK_HELD" = 0 ] || return 0
  mkdir -p "$PREFLIGHT_HOME"
  # Worked out before taking the lock, so the record lands in one write with
  # nothing forked between the two. The record used to follow line by line,
  # with a `ps` for the start time after the pid: a waiter reading it then
  # found a live pid with no start time, judged the run dead and took its
  # lock.
  owner="$(printf 'pid=%s\nstarted=%s\nworktree=%s\ncommit=%s' "$$" "$(ps -o lstart= -p $$)" "$WORKTREE" "$COMMIT")"
  while :; do
    since="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    mkdir "$LOCK" 2>/dev/null && break
    if lock_owner_recorded && ! lock_owner_alive; then
      warn "removing a stale lock: $(tr '\n' ' ' <"$LOCK/owner")"
      rm -rf "$LOCK"
      continue
    fi
    # An owner record is written just after the directory is made. Judge a
    # lock without a whole one by the directory's own age, not by how long
    # this run has waited: a waiter that had queued for a while used to
    # delete a lock another run had taken a moment earlier, and two runs then
    # shared the checkout (an unclean checkout, npm ci failing with ENOTEMPTY).
    if ! lock_owner_recorded && [ "$(lock_age)" -ge 30 ]; then
      rm -rf "$LOCK"
      continue
    fi
    if [ $((waited % 60)) -eq 0 ]; then
      say "waiting for another preflight run: $(sed -nE 's/^(worktree|commit|since)=//p' "$LOCK/owner" 2>/dev/null | tr '\n' ' ')"
    fi
    sleep 5
    waited=$((waited + 5))
  done
  LOCK_HELD=1
  printf '%s\nsince=%s\n' "$owner" "$since" >"$LOCK/owner"
}

cleanup() {
  local rc=$? pid
  trap - EXIT INT TERM HUP
  for pid in $LANE_PIDS; do
    kill_tree "$pid" TERM
  done
  # Postgres runs only under the lock. A run cut short leaves the migrations
  # job's server shutting down and its cluster on disk.
  [ "$LOCK_HELD" = 0 ] || release_postgres "$RUN_DIR/postgres"
  # A run whose lock another run took in the meantime leaves that run's lock,
  # harness and isolated suites' clusters alone: removing them let a third
  # run in beside it.
  [ "$LOCK_HELD" = 0 ] || ! lock_is_ours || {
    remove_harness
    remove_mcp_clusters
    rm -rf "$LOCK"
  }
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

# --- Toolchain ------------------------------------------------------------------

NODE_BIN=""
NODE_VERSION=""
PHP_BIN=""
PHP_VERSION=""
TOOL_BIN=""
PG_VERSION=""
TF_VERSION=""
DOCKER_ENDPOINT=""
TOOLCHAIN_FOR=""

job_selected() {
  case " $selected_jobs " in *" $1 "*) return 0 ;; *) return 1 ;; esac
}

any_selected() {
  local job
  for job in "$@"; do
    job_selected "$job" && return 0
  done
  return 1
}

find_node() {
  local want="$1" exact="$2" pass candidate version
  for pass in exact major; do
    for candidate in \
      "${FORMY_NODE_BIN:-}" \
      "$(command -v node 2>/dev/null)" \
      "/opt/homebrew/opt/node@$want/bin/node" \
      "/usr/local/opt/node@$want/bin/node" \
      "$HOME"/.cache/formy-node/node-v"$want".*/bin/node \
      "$HOME"/.nvm/versions/node/v"$want".*/bin/node \
      "$HOME"/.local/share/fnm/node-versions/v"$want".*/installation/bin/node \
      "$HOME"/.volta/tools/image/node/"$want".*/bin/node; do
      [ -n "$candidate" ] && [ -x "$candidate" ] || continue
      version="$("$candidate" -p 'process.versions.node' 2>/dev/null)" || continue
      [ "${version%%.*}" = "$want" ] || continue
      [ "$pass" = major ] || [ "$version" = "$exact" ] || continue
      [ -x "$(dirname "$candidate")/npm" ] || continue
      NODE_BIN="$candidate"
      NODE_VERSION="$version"
      return 0
    done
  done
  return 1
}

find_php() {
  local candidate
  for candidate in \
    "${FORMY_PHP_BIN:-}" \
    "$(command -v php 2>/dev/null)" \
    /opt/homebrew/opt/php@8.3/bin/php \
    /usr/local/opt/php@8.3/bin/php; do
    [ -n "$candidate" ] && [ -x "$candidate" ] || continue
    [ "$("$candidate" -r 'echo PHP_MAJOR_VERSION.".".PHP_MINOR_VERSION;' 2>/dev/null)" = "8.3" ] || continue
    PHP_BIN="$candidate"
    PHP_VERSION="$("$candidate" -r 'echo PHP_VERSION;')"
    return 0
  done
  return 1
}

docker_answers() {
  DOCKER_HOST="$1" with_timeout 10 docker version --format '{{.Server.Version}}' >/dev/null 2>&1
}

# The default Docker context can point at a daemon that is not running (and
# hangs rather than failing), so try the known sockets and remember the one
# that answered.
find_docker() {
  local candidate context_host cached=""
  command -v docker >/dev/null 2>&1 || return 1
  if [ -n "${DOCKER_HOST:-}" ]; then
    docker_answers "$DOCKER_HOST" || return 1
    DOCKER_ENDPOINT="$DOCKER_HOST"
    return 0
  fi
  [ ! -f "$PREFLIGHT_HOME/docker-host" ] || cached="$(cat "$PREFLIGHT_HOME/docker-host")"
  context_host="$(with_timeout 10 docker context inspect --format '{{.Endpoints.docker.Host}}' 2>/dev/null)"
  for candidate in "$cached" \
    "unix://$HOME/.colima/default/docker.sock" \
    "unix://$HOME/.orbstack/run/docker.sock" \
    "$context_host" \
    "unix://$HOME/.docker/run/docker.sock" \
    "unix://$HOME/.rd/docker.sock" \
    "unix:///var/run/docker.sock"; do
    [ -n "$candidate" ] || continue
    case "$candidate" in unix://*) [ -S "${candidate#unix://}" ] || continue ;; esac
    if docker_answers "$candidate"; then
      DOCKER_ENDPOINT="$candidate"
      printf '%s\n' "$candidate" >"$PREFLIGHT_HOME/docker-host"
      return 0
    fi
  done
  return 1
}

# The usual reason no Docker daemon answers here: colima is installed but
# stopped. Several runs may try at once before the lock, so the daemon is
# polled whether or not this `colima start` was the one that won.
start_colima() {
  command -v colima >/dev/null 2>&1 || return 1
  say "no Docker daemon answered; starting colima"
  with_timeout 300 colima start >>"$RUN_DIR/setup-colima.log" 2>&1
  for _ in 1 2 3 4 5 6; do
    find_docker && return 0
    sleep 5
  done
  return 1
}

discover_toolchain() {
  local missing="" pinned want tool dir extra="" gitleaks_pin
  [ "$TOOLCHAIN_FOR" != "$selected_jobs" ] || return 0
  pinned="$(git show "$COMMIT:client/.nvmrc" 2>/dev/null | tr -d '[:space:]v')"
  want="${pinned%%.*}"
  [ -n "$want" ] || die "cannot read client/.nvmrc at $COMMIT"
  if find_node "$want" "$pinned"; then
    [ "$NODE_VERSION" = "$pinned" ] || [ "$pinned" = "$want" ] \
      || say "note: using Node $NODE_VERSION; CI runs client/.nvmrc's $pinned. Set FORMY_NODE_BIN to a $pinned build for exact parity."
  else
    missing="$missing
  - Node $want with npm (client/.nvmrc): brew install node@$want, or set FORMY_NODE_BIN."
  fi
  if any_selected backend migrations; then
    find_php || missing="$missing
  - PHP 8.3: brew install php@8.3, or set FORMY_PHP_BIN."
    command -v composer >/dev/null 2>&1 || missing="$missing
  - composer: brew install composer."
  fi
  if job_selected migrations; then
    for tool in initdb postgres pg_isready psql; do
      command -v "$tool" >/dev/null 2>&1 || missing="$missing
  - PostgreSQL server binary '$tool': brew install postgresql@16."
    done
    PG_VERSION="$(postgres --version 2>/dev/null | sed -E 's/.* ([0-9]+(\.[0-9]+)*).*/\1/')"
  fi
  if any_selected mcp-ingress evidence-plane; then
    if command -v terraform >/dev/null 2>&1; then
      TF_VERSION="$(terraform version 2>/dev/null | sed -nE '1s/^Terraform v//p')"
    else
      missing="$missing
  - terraform: brew install hashicorp/tap/terraform."
    fi
  fi
  if job_selected mcp-ingress; then
    command -v python3 >/dev/null 2>&1 || missing="$missing
  - python3."
    find_docker || start_colima || missing="$missing
  - a reachable Docker daemon for test-mcp-ingress.py: start one (colima start), or set DOCKER_HOST."
  fi
  # The guardrails' public source scan: gitleaks at the version deploy-prod.yml
  # pins, or Docker to run that image (scripts/scan-public-source.sh).
  if job_selected guardrails; then
    gitleaks_pin="$(git show "$COMMIT:.github/workflows/deploy-prod.yml" 2>/dev/null \
      | grep -oE 'zricethezav/gitleaks:v[0-9]+(\.[0-9]+)*' | head -n1)"
    gitleaks_pin="${gitleaks_pin##*:v}"
    [ -n "$gitleaks_pin" ] && [ "$(gitleaks version 2>/dev/null | sed 's/^v//')" = "$gitleaks_pin" ] \
      || find_docker || start_colima || missing="$missing
  - gitleaks ${gitleaks_pin:-(the version deploy-prod.yml pins)} for the public source scan: brew install gitleaks, or start a Docker daemon (colima start)."
  fi
  if [ -n "$missing" ]; then
    environment_failure toolchain "missing tools: $(printf '%s' "$missing" | sed -nE 's/^  - ([^:]*).*/\1/p' | tr '\n' ';' | sed 's/;$//; s/;/, /g')" \
      "this machine cannot run the selected jobs:$missing
Install what is listed, then run this again."
  fi

  # A private bin dir, first on PATH, so `php` is 8.3 even for composer's
  # `#!/usr/bin/env php`, whichever php Homebrew links by default. It belongs
  # to this run. Every queued run discovers its toolchain before it takes the
  # lock, and while the directory was shared, a queued run that needed no PHP
  # deleted the shim under the run holding the lock. That run's Pest and
  # migration lanes then fell through to Homebrew's PHP 8.5 and failed for
  # reasons unrelated to the change being verified (seen on 2026-10-10).
  TOOL_BIN="$RUN_DIR/bin"
  mkdir -p "$TOOL_BIN"
  [ -z "$PHP_BIN" ] || ln -sf "$PHP_BIN" "$TOOL_BIN/php"
  # Not git: the Copilot app's bundled git only works with the GIT_EXEC_PATH
  # the app injects, so steps use the system git further down PATH.
  for tool in composer terraform docker postgres python3 gitleaks; do
    dir="$(dirname "$(command -v "$tool" 2>/dev/null || echo /usr/bin/true)")"
    case ":$extra:" in *":$dir:"*) ;; *) extra="$extra:$dir" ;; esac
  done

  # Every step runs under this environment and nothing else: no tokens,
  # NODE_OPTIONS, DB_* overrides or local TZ from the calling shell reach the
  # suite. It matches the hosted runner where that matters: UTC, C.UTF-8, CI.
  CLEAN_ENV=(
    "HOME=$HOME"
    "USER=${USER:-$(id -un)}"
    "LOGNAME=${LOGNAME:-$(id -un)}"
    "SHELL=/bin/bash"
    "PATH=$TOOL_BIN:$(dirname "$NODE_BIN")${extra}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
    "TMPDIR=${TMPDIR:-/tmp}"
    "LANG=C.UTF-8"
    "TERM=dumb"
    "TZ=UTC"
    "CI=true"
    "GIT_TERMINAL_PROMPT=0"
    "NUXT_TELEMETRY_DISABLED=1"
    "CHECKPOINT_DISABLE=1"
    "TF_PLUGIN_CACHE_DIR=$TF_PLUGIN_CACHE"
  )
  [ -z "$DOCKER_ENDPOINT" ] || CLEAN_ENV[${#CLEAN_ENV[@]}]="DOCKER_HOST=$DOCKER_ENDPOINT"
  TOOLCHAIN_FOR="$selected_jobs"

  if [ -n "$PG_VERSION" ] && [ "${PG_VERSION%%.*}" != 16 ]; then
    warn "PostgreSQL $PG_VERSION here; CI and production run 16."
  fi
}

run_clean() {
  env -i "${CLEAN_ENV[@]}" "$@"
}

# --- formy-ci.yml extraction ----------------------------------------------------

CI_YML="$CHECKOUT/.github/workflows/formy-ci.yml"

ci_job_block() {
  awk -v job="$1" '
    $0 == "  " job ":" { inside = 1; next }
    inside && /^  [a-z][a-z0-9-]*:$/ { exit }
    inside { print }
  ' "$CI_YML"
}

ci_single_runs() {
  ci_job_block "$1" | awk '/^        run: / && !/^        run: [|>]/ { sub(/^        run: /, ""); print }'
}

# --- Steps ------------------------------------------------------------------------

STEP_NO=0
LOG=""

# Sets LOG to a fresh per-step log under the job's directory, so a failure
# report can show that step's own output.
next_log() {
  STEP_NO=$((STEP_NO + 1))
  mkdir -p "$RUN_DIR/$1"
  LOG="$RUN_DIR/$1/$(printf '%02d' "$STEP_NO")-$(printf '%s' "$2" | tr -cs 'A-Za-z0-9._' '-' | cut -c1-60 | sed 's/-*$//').log"
}

# record <job> <label> <rc> <started-epoch> <log>
record() {
  local job="$1" label="$2" rc="$3" took
  took=$(($(date +%s) - $4))
  if [ "$rc" -eq 0 ]; then
    say "  ok    $job › $label ($(duration "$took"))"
  else
    say "  FAIL  $job › $label ($(duration "$took"), exit $rc)"
    printf '%s\t%s\n' "$label" "$5" >>"$RUN_DIR/$job.failed"
    [ "$fail_fast" = 0 ] || : >"$RUN_DIR/abort"
  fi
  return "$rc"
}

aborted() {
  [ -e "$RUN_DIR/abort" ] || return 1
  printf '%s (not started: --fail-fast)\t-\n' "$2" >>"$RUN_DIR/$1.failed"
  return 0
}

# step <job> <label> <timeout-seconds> <command...>, from the current directory.
step() {
  local job="$1" label="$2" limit="$3" started
  shift 3
  ! aborted "$job" "$label" || return 1
  next_log "$job" "$label"
  started="$(date +%s)"
  run_limited "$limit" "$LOG" "$@"
  record "$job" "$label" "$?" "$started" "$LOG"
}

missing_ci_commands() {
  next_log "$1" "read formy-ci.yml"
  printf 'no %s found in %s\n' "$2" "$CI_YML" >"$LOG"
  record "$1" "read formy-ci.yml" 1 "$(date +%s)" "$LOG"
}

# --- Jobs ---------------------------------------------------------------------------

job_guardrails() {
  local command failed=0 commands
  commands="$(ci_single_runs guardrails)"
  [ -n "$commands" ] || {
    missing_ci_commands guardrails "single-line run: steps in the guardrails job"
    return 1
  }
  # First, deploy-prod's prepare-source scan, which no formy-ci job runs:
  # gitleaks over this commit's public source archive. A finding there stops
  # every deploy from main, and only after the push (13a8bb66b, 2026-10-20);
  # here it stops the push. The archive script refuses a dirty worktree: no
  # preflight step changes a tracked file, and this runs first in case one
  # ever does.
  step guardrails "public source archive scan (gitleaks)" 900 \
    run_clean bash scripts/scan-public-source.sh "$RUN_DIR" || failed=1
  # formy-ci's "Add upstream remote and fetch main" (the remote is added when
  # the checkout is created).
  step guardrails "fetch upstream main" 300 run_clean git fetch --quiet upstream main --no-tags || failed=1
  while IFS= read -r command; do
    step guardrails "$(printf '%s' "$command" | sed -E 's#^(bash|node) scripts/##')" 600 run_clean bash -c "$command" || failed=1
  done <<EOF
$commands
EOF
  # formy-ci's shell-parse loop. `sh` is dash on the runner; macOS ships dash too.
  step guardrails "shell scripts parse" 300 run_clean bash -c '
    set -euo pipefail
    sh_checker="$(command -v dash || echo sh)"
    found=0
    for f in docker/* scripts/*.sh; do
      # docker/ also holds directories (docker/formy-pdf): not scripts.
      [ -f "$f" ] || continue
      shebang="$(head -n1 "$f")"
      case "$shebang" in
        *bash) checker=bash ;;
        *" sh"|*/sh) checker="$sh_checker" ;;
        *) continue ;;
      esac
      found=$((found + 1))
      "$checker" -n "$f"
    done
    test "$found" -gt 0
    echo "Parsed $found shell scripts"' || failed=1
  return "$failed"
}

# `pest --parallel` starts a ParaTest process on every core, as on formy-ci's
# runners. On a machine other work shares, FORMY_PREFLIGHT_PEST_PROCESSES caps
# them; anything but a positive count keeps ParaTest's own default.
pest_processes() {
  case "$PEST_PROCESSES" in
    '' | *[!0-9]* | 0) ;;
    *) printf '%s\n' "$PEST_PROCESSES" ;;
  esac
}

job_backend() {
  local processes
  # formy-ci's "Build evidence verifier": the cross-language evidence tests
  # hand PHP-built packages to the TypeScript verifier, and
  # FORMY_REQUIRE_PLANE_VERIFIER turns a missing build into a failure.
  cd "$CHECKOUT/services/evidence-plane" || return 1
  step backend "npm ci (evidence plane)" 900 run_clean npm ci || return 1
  step backend "build evidence verifier" 300 run_clean npm run build || return 1
  cd "$CHECKOUT/api" || return 1
  processes="$(pest_processes)"
  step backend "pest --parallel" 5400 run_clean FORMY_LOCAL_SEED=false FORMY_REQUIRE_PLANE_VERIFIER=1 \
    php -d memory_limit=-1 ./vendor/bin/pest --parallel "--passthru-php=-d memory_limit=-1" \
    ${processes:+"--processes=$processes"}
}

# formy-ci's evidence-plane "Validate ..." steps, one per Terraform root module.
plane_validate() {
  step evidence-plane "terraform validate ($1)" 900 run_clean \
    bash -c 'cd "infra/evidence-plane/$1" && terraform init -backend=false && terraform validate' _ "$1"
}

# Runs before backend in the same lane: both install and build
# services/evidence-plane, and backend's Pest reads the built verifier.
job_evidence_plane() {
  local failed=0
  cd "$CHECKOUT/services/evidence-plane" || return 1
  step evidence-plane "npm ci" 900 run_clean npm ci || return 1
  step evidence-plane "format:check" 300 run_clean npm run format:check || failed=1
  step evidence-plane "typecheck" 600 run_clean npm run typecheck || failed=1
  step evidence-plane "npm test" 1200 run_clean npm test || failed=1
  step evidence-plane "vectors:check" 300 run_clean npm run vectors:check || failed=1
  step evidence-plane "build" 300 run_clean npm run build || failed=1
  cd "$CHECKOUT" || return 1
  step evidence-plane "terraform fmt -check" 120 run_clean terraform fmt -check -recursive infra/evidence-plane || failed=1
  plane_validate envs/production || failed=1
  plane_validate envs/staging || failed=1
  plane_validate bootstrap || failed=1
  plane_validate org || failed=1
  return "$failed"
}

PG_PID=""
PG_PORT=""
PG_ROOT=""

# The `postgres:16` that formy-ci's schema group starts
# (scripts/ci/start-postgres.sh): user and password postgres,
# database formy_email_test, on loopback TCP only. Runs in the job's own shell
# so the server is its child: stop_postgres can wait for it, and a killed
# lane takes the server down with it.
start_postgres() {
  local tries=0
  PG_ROOT="$RUN_DIR/postgres"
  mkdir -p "$PG_ROOT"
  printf 'postgres\n' >"$PG_ROOT/pwfile"
  run_clean initdb --pgdata="$PG_ROOT/data" --username=postgres --pwfile="$PG_ROOT/pwfile" \
    --auth-local=trust --auth-host=scram-sha-256 --encoding=UTF8 --no-locale || return 1
  PG_PORT="$(run_clean node -e 'const s = require("net").createServer(); s.listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close() })')" || return 1
  env -i "${CLEAN_ENV[@]}" postgres -D "$PG_ROOT/data" -p "$PG_PORT" -c listen_addresses=127.0.0.1 \
    -c unix_socket_directories= -c fsync=off >"$PG_ROOT/server.log" 2>&1 &
  PG_PID=$!
  until run_clean pg_isready --quiet -h 127.0.0.1 -p "$PG_PORT"; do
    tries=$((tries + 1))
    if [ "$tries" -ge 60 ] || ! kill -0 "$PG_PID" 2>/dev/null; then
      cat "$PG_ROOT/server.log"
      return 1
    fi
    sleep 1
  done
  run_clean PGPASSWORD=postgres psql -h 127.0.0.1 -p "$PG_PORT" -U postgres -d postgres \
    -v ON_ERROR_STOP=1 -q -c 'CREATE DATABASE formy_email_test'
}

stop_postgres() {
  if [ -n "$PG_PID" ]; then
    kill -INT "$PG_PID" 2>/dev/null
    wait "$PG_PID" 2>/dev/null
    PG_PID=""
  fi
  [ -z "$PG_ROOT" ] || release_postgres "$PG_ROOT"
}

# release_postgres <root>: the end of the migrations job's cluster, from
# stop_postgres when the job is done with it, pass or fail, and from cleanup
# when the run is cut short. The cluster is about 120 MB a run, so it goes
# unless FORMY_PREFLIGHT_KEEP_PG=1; its server never outlives the run, and
# <root>/server.log stays with the logs.
release_postgres() {
  if [ "$KEEP_PG" = 1 ]; then
    halt_postgres "$1/data"
  else
    discard_postgres "$1"
  fi
}

# discard_postgres <root>: deletes the cluster in <root>/data, and the password
# file initdb read, once no server runs on it.
discard_postgres() {
  halt_postgres "$1/data" && rm -rf "$1/data" "$1/pwfile"
}

# Stops whatever server still runs on data directory $1, and waits until it
# has: a fast shutdown, then an immediate one, then SIGKILL, each given ten
# seconds. Fails only if a server is running on it after all three.
halt_postgres() {
  local signal pid tries
  for signal in INT QUIT KILL; do
    pid="$(postmaster_of "$1")" || return 0
    kill "-$signal" "$pid" 2>/dev/null
    tries=0
    while [ "$tries" -lt 50 ] && postmaster_of "$1" >/dev/null; do
      sleep 0.2
      tries=$((tries + 1))
    done
  done
  ! postmaster_of "$1" >/dev/null || {
    warn "the Postgres server on $1 would not stop; leaving its data"
    return 1
  }
}

# The pid of the server running on data directory $1, from its postmaster.pid,
# while that pid is still a postgres started with -D $1. A killed server
# leaves the file behind, and its pid can be reused; a stopped one that is not
# yet reaped shows as <defunct>.
postmaster_of() {
  local pid cmdline real
  pid="$(sed -n 1p "$1/postmaster.pid" 2>/dev/null)"
  case "$pid" in '' | *[!0-9]*) return 1 ;; esac
  cmdline="$(ps -o command= -p "$pid" 2>/dev/null) "
  real="$(cd "$1" 2>/dev/null && pwd -P)"
  case "$cmdline" in
    *" -D $1 "* | *" -D ${real:-$1} "*) printf '%s\n' "$pid" ;;
    *) return 1 ;;
  esac
}

PENDING_CHECK='
if ! status="$(php artisan migrate:status)"; then
  echo "could not read migration status"
  exit 1
fi
pending="$(printf "%s\n" "$status" | grep -cE "Pending[[:space:]]*$")" || true
if [ "$pending" -ne 0 ]; then
  echo "$pending migration(s) still pending after a successful migrate"
  printf "%s\n" "$status" | grep -E "Pending[[:space:]]*$"
  exit 1
fi
echo "Schema is up to date ($pending pending)"'

suite_id() {
  printf '%s' "$1" | shasum | cut -c1-12
}

pg_suite_one() {
  local command="$1" id label log started rc
  id="$(suite_id "$command")"
  label="${command#php -d memory_limit=-1 ../scripts/test-mcp-oauth-postgres.php}"
  label="isolated ${label# }"
  [ "$label" != "isolated " ] || label="isolated (default suite)"
  log="$RUN_DIR/migrations/isolated-$id.log"
  ! aborted migrations "$label" || return 1
  mkdir -p "$RUN_DIR/migrations"
  printf '%s --backend=local\n' "$command" >"$log"
  started="$(date +%s)"
  run_limited 1200 "$log" run_clean bash -c "$command --backend=local"
  rc=$?
  printf '%s %s\n' "$id" $(($(date +%s) - started)) >>"$PREFLIGHT_HOME/postgres-suite-durations"
  record migrations "$label" "$rc" "$started" "$log"
}

# Longest first by last recorded duration, so the slowest suites do not start
# last; suites never timed before go first.
pg_suites_ordered() {
  local command
  while IFS= read -r command; do
    [ -z "$command" ] || printf '%s\t%s\n' "$(suite_id "$command")" "$command"
  done | awk -F '\t' -v durations="$PREFLIGHT_HOME/postgres-suite-durations" '
    BEGIN { while ((getline line < durations) > 0) { split(line, f, " "); last[f[1]] = f[2] } }
    { printf "%d\t%s\n", (($1 in last) ? last[$1] : 99999), $2 }
  ' | sort -t "$TAB" -k1,1nr | cut -f2-
}

# pg_suite_one over stdin, at most $PG_JOBS at a time. bash 3.2 has no
# `wait -n`, so poll.
pg_suites_pool() {
  local command pid running="" alive failed=0 count next=0 total
  local -a queue=()
  while IFS= read -r command; do
    [ -z "$command" ] || queue[${#queue[@]}]="$command"
  done
  total=${#queue[@]}
  while [ "$next" -lt "$total" ] || [ -n "$running" ]; do
    alive=""
    count=0
    for pid in $running; do
      if kill -0 "$pid" 2>/dev/null; then
        alive="$alive $pid"
        count=$((count + 1))
      else
        wait "$pid" || failed=1
      fi
    done
    running="$alive"
    while [ "$next" -lt "$total" ] && [ "$count" -lt "$PG_JOBS" ]; do
      pg_suite_one "${queue[$next]}" &
      running="$running $!"
      next=$((next + 1))
      count=$((count + 1))
    done
    [ -z "$running" ] || sleep 1
  done
  return "$failed"
}

# The isolated suites' clusters, one per suite in .e2e/mcp-postgres/<id> of
# the checkout. test-mcp-oauth-postgres.php stops and deletes its own in a
# finally block that a killed suite never reaches, leaving its server shutting
# down and its cluster in the checkout. For the lock holder only: the
# checkout is its.
remove_mcp_clusters() {
  local runtime
  for runtime in "$CHECKOUT"/.e2e/mcp-postgres/*; do
    [ -d "$runtime" ] || continue
    halt_postgres "$runtime/data" && rm -rf "$runtime"
  done
  return 0
}

job_migrations() {
  local failed=0 suites started db
  cd "$CHECKOUT/api" || return 1
  suites="$(ci_job_block migrations \
    | grep -E '^[[:space:]]*(run: )?php -d memory_limit=-1 \.\./scripts/test-mcp-oauth-postgres\.php' \
    | sed -E 's/^[[:space:]]*(run: )?//')"
  [ -n "$suites" ] || {
    missing_ci_commands migrations "isolated Postgres suites in the migrations job"
    return 1
  }

  step migrations "artisan key:generate" 120 run_clean php artisan key:generate --force --no-interaction || return 1
  if aborted migrations "start Postgres"; then
    failed=1
  else
    next_log migrations "start Postgres"
    started="$(date +%s)"
    start_postgres >"$LOG" 2>&1
    if record migrations "start Postgres (formy_email_test)" "$?" "$started" "$LOG"; then
      db="DB_CONNECTION=pgsql DB_HOST=127.0.0.1 DB_PORT=$PG_PORT DB_DATABASE=formy_email_test DB_USERNAME=postgres DB_PASSWORD=postgres CACHE_STORE=array QUEUE_CONNECTION=sync SESSION_DRIVER=array"
      # shellcheck disable=SC2086
      step migrations "artisan migrate" 1200 run_clean $db php -d memory_limit=-1 artisan migrate --force --no-interaction \
        && step migrations "no migrations left pending" 300 run_clean $db bash -c "$PENDING_CHECK" \
        && step migrations "email startup (EmailStartupTest)" 600 run_clean APP_ENV=local $db MAIL_MAILER=array \
          "FORMY_EMAIL_SENDER_NAME=Formy CI" "FORMY_EMAIL_SENDER_ADDRESS=1 Example Street" \
          FORMY_EMAIL_SENDER_CONTACT=support@example.test MAIL_FROM_ADDRESS=support@formy.co.il \
          php -d memory_limit=-1 vendor/bin/phpunit --no-configuration --bootstrap vendor/autoload.php \
          --fail-on-warning --fail-on-risky tests/Postgres/EmailStartupTest.php \
        && step migrations "AI usage transaction isolation (AiUsageTransactionIsolationTest)" 600 run_clean $db \
          php -d memory_limit=-1 vendor/bin/phpunit --no-configuration --bootstrap vendor/autoload.php \
          --fail-on-warning --fail-on-risky tests/Postgres/AiUsageTransactionIsolationTest.php \
        && step migrations "enterprise statistics triggers (EnterpriseStatisticsTriggersTest)" 600 run_clean APP_ENV=local $db MAIL_MAILER=array \
          php -d memory_limit=-1 vendor/bin/phpunit --no-configuration --bootstrap vendor/autoload.php \
          --fail-on-warning --fail-on-risky tests/Postgres/EnterpriseStatisticsTriggersTest.php \
        && step migrations "email runtime (test-email-postgres.sh)" 600 run_clean DB_HOST=127.0.0.1 \
          "DB_PORT=$PG_PORT" DB_DATABASE=formy_email_test DB_USERNAME=postgres DB_PASSWORD=postgres \
          bash ../scripts/test-email-postgres.sh \
        || failed=1
    else
      failed=1
    fi
    stop_postgres
  fi

  step migrations "check-mcp-postgres-partitions.mjs" 300 run_clean node ../scripts/check-mcp-postgres-partitions.mjs || failed=1
  say "  ...   migrations › $(printf '%s\n' "$suites" | grep -c .) isolated Postgres suites, $PG_JOBS at a time"
  printf '%s\n' "$suites" | pg_suites_ordered | pg_suites_pool || failed=1
  return "$failed"
}

# The harness refuses to run outside a linked worktree (its `.git` must be a
# file), so, like formy-ci, it gets an owned one with its own installs.
HARNESS="$PREFLIGHT_HOME/mcp-harness"

remove_harness() {
  git -C "$CHECKOUT" worktree remove --force "$HARNESS" >/dev/null 2>&1
  rm -rf "$HARNESS"
  git -C "$CHECKOUT" worktree prune >/dev/null 2>&1
  return 0
}

job_mcp_harness() {
  local command rc=1
  command="$(ci_single_runs mcp-harness | grep -E '^node --test ')"
  [ -n "$command" ] || {
    missing_ci_commands mcp-harness "'node --test' command in the mcp-harness job"
    return 1
  }
  remove_harness
  if step mcp-harness "create owned harness worktree" 120 git -C "$CHECKOUT" worktree add --detach "$HARNESS" HEAD &&
    cd "$HARNESS" &&
    step mcp-harness "npm ci (harness scripts/mcp-consumer)" 600 \
      run_clean npm ci --ignore-scripts --no-audit --no-fund --prefix scripts/mcp-consumer &&
    cd "$HARNESS/client" &&
    step mcp-harness "npm ci (harness client)" 1800 run_clean npm ci --ignore-scripts --no-audit --no-fund &&
    cd "$HARNESS"; then
    step mcp-harness "node --test (maintained harness contracts)" 240 run_clean bash -c "$command"
    rc=$?
  fi
  cd "$CHECKOUT" || true
  remove_harness
  return "$rc"
}

job_mcp_ingress() {
  step mcp-ingress "terraform fmt -check" 120 run_clean terraform fmt -check infra/terraform/alb.tf || return 1
  step mcp-ingress "terraform init -backend=false" 900 run_clean terraform -chdir=infra/terraform init \
    -backend=false -input=false -lockfile=readonly || return 1
  step mcp-ingress "terraform validate" 300 run_clean terraform -chdir=infra/terraform validate || return 1
  step mcp-ingress "test-mcp-ingress.py" 900 run_clean python3 scripts/test-mcp-ingress.py
}

job_frontend_checks() {
  local command failed=0 commands
  cd "$CHECKOUT/client" || return 1
  commands="$(ci_single_runs frontend-checks | grep -vE '^(npm ci|npx playwright install)( |$)')"
  [ -n "$commands" ] || {
    missing_ci_commands frontend-checks "single-line run: steps in the frontend-checks job"
    return 1
  }
  while IFS= read -r command; do
    step frontend-checks "$command" 2400 run_clean bash -c "$command" || failed=1
  done <<EOF
$commands
EOF
  return "$failed"
}

# Vitest defaults to a fork per core but one. A full run starts frontend-tests
# while the backend lane's `pest --parallel` already holds a process on every
# core, so the machine is asked for two suites' worth of CPU and memory at
# once. What gives first is Vitest's main process, which transforms modules
# and records results for every fork: once it falls a minute behind, forks
# abandon its RPC ("Timeout calling onTaskUpdate") and fail a run whose tests
# all passed. Half the cores keeps it responsive, and this lane still finishes
# well inside the backend lane. formy-ci.yml gives Vitest a runner of its own,
# so it uses every CPU of a two-CPU runner and all but one of a larger one.
vitest_workers() {
  local cores
  case "$VITEST_WORKERS" in
    '' | *[!0-9]* | 0) ;;
    *) printf '%s\n' "$VITEST_WORKERS"; return ;;
  esac
  cores="$("$NODE_BIN" -p 'require("node:os").availableParallelism()' 2>/dev/null)"
  case "$cores" in '' | *[!0-9]* | 0 | 1) cores=2 ;; esac
  if job_selected backend; then
    printf '%s\n' $((cores / 2))
  else
    printf '%s\n' $((cores - 1))
  fi
}

job_frontend_tests() {
  local tz failed=0 zones workers
  cd "$CHECKOUT/client" || return 1
  zones="$(ci_job_block frontend-tests | sed -nE 's/^ *for tz in (.+); do$/\1/p' | head -n1)"
  [ -n "$zones" ] || {
    missing_ci_commands frontend-tests "'for tz in ...' loop in the frontend-tests job"
    return 1
  }
  workers="$(vitest_workers)"
  for tz in $zones; do
    step frontend-tests "npm run test (TZ=$tz)" 3600 run_clean TZ="$tz" npm run test -- \
      "--maxWorkers=$workers" "--minWorkers=$workers" || failed=1
  done
  return "$failed"
}

run_job() {
  local job="$1" started rc
  job_selected "$job" || return 0
  started="$(date +%s)"
  (cd "$CHECKOUT" && "job_$(printf '%s' "$job" | tr '-' '_')")
  rc=$?
  printf '%s %s\n' "$([ "$rc" -eq 0 ] && echo pass || echo FAIL)" $(($(date +%s) - started)) >"$RUN_DIR/$job.result"
  return 0
}

lane() {
  local job
  for job in "$@"; do
    run_job "$job"
  done
}

# --- Checkout and dependencies --------------------------------------------------

prepare_checkout() {
  local attempt
  # Before the clean below deletes their data: a run that died without its
  # cleanup can leave isolated suites' servers running in the checkout.
  remove_mcp_clusters
  for attempt in 1 2; do
    if [ -d "$CHECKOUT/.git" ] && [ "$(git -C "$CHECKOUT" config --get formy.preflightSource 2>/dev/null)" != "$COMMON_DIR" ]; then
      rm -rf "$CHECKOUT"
    fi
    if [ ! -d "$CHECKOUT/.git" ]; then
      say "creating the preflight checkout at $CHECKOUT (first run only)"
      rm -rf "$CHECKOUT"
      git clone --quiet --shared --no-checkout "$COMMON_DIR" "$CHECKOUT" || die "could not clone $COMMON_DIR"
      git -C "$CHECKOUT" config formy.preflightSource "$COMMON_DIR"
      git -C "$CHECKOUT" remote add upstream https://github.com/OpnForm/OpnForm.git
    fi
    if git -C "$CHECKOUT" -c advice.detachedHead=false checkout --quiet --force --detach "$COMMIT" >>"$RUN_DIR/setup.log" 2>&1; then
      break
    fi
    # A shared clone borrows objects from the main repository, and `git gc`
    # there can drop the ones it needs; a fresh clone is cheap.
    [ "$attempt" = 1 ] || die "could not check out $COMMIT in $CHECKOUT (see $RUN_DIR/setup.log)"
    rm -rf "$CHECKOUT"
  done
  # The .terraform directories go too. Their providers are links into
  # TF_PLUGIN_CACHE, which git clean removes without following, and which
  # terraform init makes again in seconds.
  git -C "$CHECKOUT" clean -ffdxq -e /api/vendor/ -e /client/node_modules/ \
    -e /scripts/mcp-consumer/node_modules/ || die "could not clean $CHECKOUT"
  [ "$(git -C "$CHECKOUT" rev-parse HEAD)" = "$COMMIT" ] || die "the checkout is not at $COMMIT"
  [ -z "$(git -C "$CHECKOUT" status --porcelain)" ] || die "the checkout at $CHECKOUT is not clean"
  # formy-ci's checkout fetches every branch, so its origin/main is the main
  # the commit ships onto, and the page images check compares the commit with
  # their merge base (client/scripts/seo/page-images/branch-stale.mjs). This
  # clone is made once and never fetches, so its own origin/main stays where
  # the first run found it: point it at the main this run judged scope by.
  [ -z "${base:-}" ] || git -C "$CHECKOUT" update-ref refs/remotes/origin/main "$base" \
    || die "could not point the checkout's origin/main at $(short "$base")"
  ! any_selected mcp-ingress evidence-plane || prepare_terraform_cache
  # formy-ci's backend and migrations jobs: "Prepare environment".
  cp "$CHECKOUT/api/.env.example" "$CHECKOUT/api/.env"
}

# One copy of each Terraform provider for all the root modules the jobs init:
# with TF_PLUGIN_CACHE_DIR, terraform init installs a provider into the cache
# and links .terraform/providers to it. Since Terraform 1.4 it takes a cached
# provider only when it matches a checksum in the root's .terraform.lock.hcl
# and downloads it again otherwise, so the cache never edits a lock file. Two
# lanes' inits could install the same new provider at once, which Terraform
# does not guard against; at worst that fails a step, and the rerun downloads
# the damaged entry again. Versions no lock file in this commit pins go, so a
# provider bump does not leave the old one on disk.
prepare_terraform_cache() {
  local pinned entry
  mkdir -p "$TF_PLUGIN_CACHE" || die "cannot create $TF_PLUGIN_CACHE"
  pinned="$(cd "$CHECKOUT" && git ls-files '*.terraform.lock.hcl' | xargs awk '
    /^provider "/ { split($0, part, "\""); provider = part[2] }
    /^  version *=/ && provider != "" { split($0, part, "\""); print provider "/" part[2]; provider = "" }
  ')" || die "could not read the Terraform lock files in $CHECKOUT"
  for entry in "${TF_PLUGIN_CACHE:?}"/*/*/*/*; do
    [ -d "$entry" ] || continue
    printf '%s\n' "$pinned" | grep -qxF "${entry#"$TF_PLUGIN_CACHE"/}" || rm -rf "$entry"
  done
}

install_dependencies() {
  local composer_pid="" rc=0
  if any_selected backend migrations; then
    say "installing PHP dependencies (composer install)"
    (cd "$CHECKOUT/api" && run_limited 1800 "$RUN_DIR/setup-composer.log" \
      run_clean composer install --no-interaction --no-progress --prefer-dist) &
    composer_pid=$!
  fi
  if any_selected frontend-checks frontend-tests; then
    say "installing client dependencies (npm ci)"
    (cd "$CHECKOUT/client" && run_limited 1800 "$RUN_DIR/setup-npm.log" run_clean npm ci) || rc=1
  fi
  if [ "$rc" = 0 ] && job_selected frontend-tests; then
    (cd "$CHECKOUT" && run_limited 600 "$RUN_DIR/setup-npm.log" \
      run_clean npm ci --ignore-scripts --no-audit --no-fund --prefix scripts/mcp-consumer) || rc=1
  fi
  if [ "$rc" = 0 ] && job_selected frontend-checks; then
    (cd "$CHECKOUT/client" && run_limited 1200 "$RUN_DIR/setup-npm.log" run_clean npx playwright install chromium) || rc=1
  fi
  if [ -n "$composer_pid" ]; then
    wait "$composer_pid" || {
      rc=1
      warn "composer install failed; see $RUN_DIR/setup-composer.log"
    }
  fi
  [ "$rc" = 0 ] || die "installing dependencies failed; see $RUN_DIR/setup-*.log"
}

probe_chromium() {
  local log="$RUN_DIR/setup-chromium.log"
  (cd "$CHECKOUT/client" && run_limited 90 "$log" run_clean node --input-type=module -e "
    import { chromium } from '@playwright/test'
    const browser = await chromium.launch({ timeout: 60000 })
    const page = await browser.newPage()
    await page.setContent('<p>ok</p>')
    await browser.close()
    console.log('chromium launched')
  ") && return 0
  environment_failure chromium "Chromium cannot launch (the known macOS cause, a wedged power-management service, clears on reboot)" \
    "Chromium cannot launch on this machine, so the browser tests cannot run (see $log).
A known cause on macOS is a wedged power-management service that hangs every
new Chromium at startup (IORegisterForSystemPower); rebooting clears it."
}

write_stamp() {
  local tmp
  mkdir -p "$STAMPS" || return 1
  tmp="$STAMPS/.$TREE.$$"
  {
    echo "result=pass"
    echo "scope=full"
    echo "tree=$TREE"
    echo "commit=$COMMIT"
    echo "finished_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    echo "duration_s=$(($(date +%s) - RUN_STARTED))"
    echo "node=$NODE_VERSION"
    echo "php=$PHP_VERSION"
    echo "postgres=$PG_VERSION"
    echo "terraform=$TF_VERSION"
    echo "host=$(hostname -s 2>/dev/null)"
    echo "logs=$RUN_DIR"
  } >"$tmp" && mv -f "$tmp" "$STAMPS/$TREE" || return 1
  find "$STAMPS" -type f -mtime +30 -delete 2>/dev/null
  return 0
}

print_failures() {
  local job="$1" label log shown=0
  while IFS="$TAB" read -r label log; do
    say "                   ✗ $label"
    [ "$shown" -lt 4 ] && [ "$log" != - ] && [ -f "$log" ] || continue
    shown=$((shown + 1))
    tail -n 40 "$log" | sed 's/^/                     │ /'
  done <"$RUN_DIR/$job.failed"
}

# Retention: a Postgres cluster for a day (one a run killed outright never
# discarded, or one FORMY_PREFLIGHT_KEEP_PG kept), the rest of a run
# directory, its logs, for a week.
sweep_runs() {
  local data
  find "$PREFLIGHT_HOME/runs" -mindepth 3 -maxdepth 3 -type d -path '*/postgres/data' -mmin +1440 2>/dev/null \
    | while IFS= read -r data; do
      discard_postgres "${data%/data}"
    done
  find "$PREFLIGHT_HOME/runs" -mindepth 1 -maxdepth 1 -type d -mtime +7 -exec rm -rf {} + 2>/dev/null
}

run_suite() {
  local job result rc=0 pid
  require_heavy_slot
  discover_toolchain
  acquire_lock
  say "verifying $(git rev-parse --short "$COMMIT") (tree $(short "$TREE")):$selected_jobs"
  say "node $NODE_VERSION${PHP_VERSION:+, php $PHP_VERSION}${PG_VERSION:+, postgres $PG_VERSION}${TF_VERSION:+, terraform $TF_VERSION}${DOCKER_ENDPOINT:+, docker at $DOCKER_ENDPOINT}"
  say "logs: $RUN_DIR"
  prepare_checkout
  install_dependencies
  ! job_selected frontend-checks || probe_chromium
  # Every tool and a launching Chromium: whatever this machine had recorded
  # against itself no longer holds.
  [ "$scope" != full ] || rm -f "$ENV_BLOCKED"

  (lane guardrails mcp-harness) &
  LANE_PIDS="$!"
  (lane evidence-plane backend migrations) &
  LANE_PIDS="$LANE_PIDS $!"
  (lane frontend-checks frontend-tests mcp-ingress) &
  LANE_PIDS="$LANE_PIDS $!"
  for pid in $LANE_PIDS; do
    wait "$pid"
  done
  LANE_PIDS=""

  say "──────────── summary ($(duration $(($(date +%s) - RUN_STARTED)))) ────────────"
  for job in $JOBS_ALL; do
    job_selected "$job" || continue
    result="$(cat "$RUN_DIR/$job.result" 2>/dev/null)"
    [ -n "$result" ] || result="FAIL 0"
    say "$(printf '%-16s %-4s %s' "$job" "${result%% *}" "$(duration "${result##* }")")"
    if [ "${result%% *}" != pass ]; then
      rc=1
      [ ! -f "$RUN_DIR/$job.failed" ] || print_failures "$job"
    fi
  done
  sweep_runs
  return "$rc"
}

# --- Scope --------------------------------------------------------------------------

# Sets scope (full | docs | partial) and selected_jobs from $base.
decide_scope() {
  local changed path
  if [ -n "$only" ]; then
    scope=partial
    return
  fi
  scope=full
  if [ "$full" = 0 ] && [ -n "${base:-}" ] && git merge-base --is-ancestor "$base" "$COMMIT" 2>/dev/null; then
    changed="$(git diff --no-renames --name-only "$base" "$COMMIT")"
    if [ -n "$changed" ]; then
      scope=docs
      while IFS= read -r path; do
        is_docs_path "$path" || {
          scope=full
          break
        }
      done <<EOF
$changed
EOF
    fi
  fi
  if [ "$scope" = docs ]; then
    selected_jobs=" guardrails"
  else
    selected_jobs=" $JOBS_ALL"
  fi
}

# Push mode: HEAD must extend origin/main, or the push would be rejected (and
# its checks would describe a tree nobody deploys). With many agents shipping,
# main often moves while a run queues or verifies, so a clean worktree is
# rebased onto it, and the rebased tree is the one verified. A conflict stops
# the run for the agent to resolve.
sync_with_main() {
  git fetch --quiet origin main || die "could not fetch origin/main"
  base="$(git rev-parse origin/main)"
  if [ "$base" = "$COMMIT" ]; then
    say "HEAD is origin/main already; nothing to push."
    exit 0
  fi
  if git merge-base --is-ancestor "$base" "$COMMIT"; then
    return 0
  fi
  [ -z "$(git status --porcelain --untracked-files=no)" ] || die "origin/main has moved, and uncommitted changes keep this worktree from being rebased onto it. Commit or stash them, then run this again; it rebases for you."
  say "origin/main moved to $(git rev-parse --short "$base"); rebasing HEAD onto it"
  if ! git rebase --quiet "$base" >>"$RUN_DIR/rebase.log" 2>&1; then
    git rebase --abort >/dev/null 2>&1
    die "HEAD does not rebase cleanly onto origin/main (see $RUN_DIR/rebase.log); nothing was pushed. Resolve it, then run this again:
  git rebase origin/main    # fix the conflicts, then git rebase --continue
  scripts/preflight.sh --push"
  fi
  COMMIT="$(git rev-parse HEAD)"
  TREE="$(tree_of "$COMMIT")"
  if [ "$base" = "$COMMIT" ]; then
    say "every commit of HEAD is on origin/main already; nothing to push."
    exit 0
  fi
}

# Push mode: commit a PATCHES.md seam for any upstream file HEAD edits outside
# the allowlist, as the pre-push hook would, but before verifying, so the tree
# that ships is the tree that passed check-patches.sh.
allowlist_patches() {
  local before="$COMMIT"
  bash scripts/auto-allowlist-patches.sh || die "scripts/check-patches.sh cannot run in this checkout; fix what it reports above, then run this again"
  [ "$(git rev-parse HEAD)" != "$before" ] || return 0
  COMMIT="$(git rev-parse HEAD)"
  TREE="$(tree_of "$COMMIT")"
  say "curate that PATCHES.md entry in a later commit if the edits belong to a named seam"
}

# --- When this machine cannot run the suite ---------------------------------

# $1: toolchain | chromium. $2: one line saying what is wrong and what fixes it.
record_environment_blocked() {
  local tmp="$ENV_BLOCKED.$$"
  [ -n "$ENV_BLOCKED" ] && mkdir -p "$(dirname "$ENV_BLOCKED")" || return 1
  {
    echo "kind=$1"
    echo "reason=$2"
    echo "since=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    echo "epoch=$(date +%s)"
    echo "boot=$(boot_id)"
    echo "commit=$COMMIT"
    echo "logs=$RUN_DIR"
  } >"$tmp" && mv -f "$tmp" "$ENV_BLOCKED"
}

# The machine, not the change, cannot run the suite. The record is what lets
# `FORMY_CLOUD_CI=1 git push` through the pre-push hook until it lapses, and
# --push acts on it straight away.
environment_failure() {
  record_environment_blocked "$1" "$2" || warn "could not record this at $ENV_BLOCKED"
  [ "$mode" = push ] || die "$3
This is recorded, so the pre-push hook accepts FORMY_CLOUD_CI=1 git push for now;
scripts/preflight.sh --push falls back to that by itself."
  printf '[preflight] ERROR: %s\n' "$3" >&2
  cloud_push "$2"
}

# Push mode on a machine that cannot run the suite: ship HEAD the way
# `FORMY_CLOUD_CI=1 git push` does. With no attestation on the tip,
# deploy-prod.yml runs all of formy-ci.yml on GitHub Actions before deploying.
cloud_push() {
  local attempt remote_main
  say "──────────── falling back to cloud CI ────────────"
  say "this machine cannot run the suite: $1"
  say "Pushing without an attestation, so deploy-prod.yml runs formy-ci.yml on GitHub"
  say "Actions before it deploys: the cost preflight exists to avoid. Tell the user in"
  say "your handoff that local preflight is blocked, and why."
  # A trailer this machine never verified would make deploy-prod.yml skip the
  # cloud CI this push exists for, and the pre-push hook refuses it.
  if [ -n "$(git log -1 --format="%(trailers:key=$TRAILER_KEY,valueonly)" HEAD)" ]; then
    git log -1 --format=%B HEAD | sed "/^$TRAILER_KEY:/d" \
      | git commit --quiet --amend --only --no-verify --allow-empty -F - \
      || die "could not remove the $TRAILER_KEY trailer from HEAD"
    say "removed HEAD's unverified $TRAILER_KEY trailer"
  fi
  for attempt in 1 2 3; do
    say "pushing $(git rev-parse --short HEAD) to origin/main for cloud CI"
    FORMY_CLOUD_CI=1 git push origin HEAD:main
    remote_main="$(git ls-remote origin refs/heads/main | cut -f1)"
    if [ -n "$remote_main" ] && [ "$remote_main" = "$(git rev-parse HEAD)" ]; then
      say "pushed: origin/main is $(git rev-parse --short HEAD); GitHub Actions runs the suite before the deploy"
      use_up_go
      exit 0
    fi
    [ -n "$remote_main" ] && [ "$remote_main" != "$base" ] || die "the push failed; origin/main is ${remote_main:-unknown}, nothing was pushed"
    [ "$attempt" -lt 3 ] || break
    sync_with_main
    allowlist_patches
    require_approved_tree
  done
  die "origin/main kept moving; nothing was pushed. Run scripts/preflight.sh --push again."
}

# --- Orchestrated machines: the GO and the heavy slot ------------------------

# The tree --push would verify and ship must still be the approved one: main's
# move or a PATCHES.md seam makes another tree, which needs its own review.
require_approved_tree() {
  local approved
  [ "$mode" = push ] && orchestrated || return 0
  approved="$(approved_tree)" || refuse_push "the release orchestrator's GO is no longer live, so nothing was pushed."
  [ "$approved" = "$TREE" ] || refuse_push "the tree to push is now $(short "$TREE"), not the approved $(short "$approved") (origin/main moved, or a PATCHES.md seam was added), so nothing was pushed. It needs a new verify and a new GO."
}

# A GO is good for the one push that lands.
use_up_go() {
  ! orchestrated || rm -f "$RELEASE_GO"
}

# Succeeds when process $1 is this run or one of its ancestors.
runs_under() {
  local pid=$$ hops=0
  while [ -n "$pid" ] && [ "$pid" -gt 1 ] && [ "$hops" -lt 64 ]; do
    [ "$pid" = "$1" ] && return 0
    pid="$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')"
    hops=$((hops + 1))
  done
  return 1
}

# Prints what keeps this machine from starting a heavy job now; nothing when
# it may. A configured check that cannot read what it checks is "not ready".
host_not_ready() {
  local need free dir health state critical
  need="$(policy_number min_free_gb 0)"
  if [ "$need" -gt 0 ]; then
    # Preflight's home may not exist yet: its nearest existing parent is on
    # the same disk.
    dir="$PREFLIGHT_HOME"
    while [ ! -d "$dir" ] && [ "$dir" != / ] && [ "$dir" != . ]; do
      dir="$(dirname "$dir")"
    done
    free="$(df -Pk "$dir" 2>/dev/null | awk 'NR == 2 { print int($4 / 1048576) }')"
    case "$free" in
      '' | *[!0-9]*)
        echo "the free disk under $dir cannot be read"
        return 0
        ;;
    esac
    if [ "$free" -lt "$need" ]; then
      echo "$free GB of disk free, $need GB needed"
      return 0
    fi
  fi
  health="$(policy_path health_file)"
  if [ -n "$health" ]; then
    if [ ! -r "$health" ]; then
      echo "$health is missing or cannot be read"
      return 0
    fi
    state="$(sed -n 's/.*state=\([a-z]*\).*/\1/p' "$health" | tail -1)"
    if [ "$state" != ok ]; then
      echo "$health says state=${state:-(none)}"
      return 0
    fi
  fi
  critical="$(policy_path critical_file)"
  [ -z "$critical" ] || [ ! -e "$critical" ] || echo "$critical exists"
}

# Refuses a run before it has taken anything: no lock, no checkout, no logs.
refuse_run() {
  [ -z "${RUN_DIR:-}" ] || rmdir "$RUN_DIR" 2>/dev/null
  die "$1"
}

# On an orchestrated machine a run of any job beyond guardrails is a heavy
# job, one at a time Mac-wide: it runs only under heavy-run.sh's slot, judged
# from the process tree rather than from anything a caller can set, and starts
# once the Mac-wide lock is the bridge's and the host is ready.
HEAVY_SLOT_HELD=0
require_heavy_slot() {
  local job heavy=0 dir owner lock bridge waited=0 limit said="" reason
  [ "$HEAVY_SLOT_HELD" = 0 ] && orchestrated || return 0
  for job in $selected_jobs; do
    [ "$job" = guardrails ] || heavy=1
  done
  [ "$heavy" = 1 ] || return 0
  # Its slot, lock and host settings are unknown: nothing heavy starts.
  ! policy_unreadable || refuse_run "this machine's release policy ($RELEASE_POLICY) cannot be read, so no heavy job starts here. Tomer, or the release driver on his word, fixes it."
  dir="$(policy_path heavy_dir)"
  if [ -n "$dir" ]; then
    owner="$(sed -n 's/^pid=//p' "$dir/lock/owner" 2>/dev/null | head -1)"
    case "$owner" in '' | *[!0-9]*) owner=0 ;; esac
    { [ "$owner" -gt 1 ] && runs_under "$owner"; } || refuse_run "on this machine a run beyond guardrails is a heavy job, and heavy jobs run one at a time in heavy-run.sh's slot. Queue it with:
  $dir/heavy-run.sh \"<team: what>\" -- scripts/preflight.sh$PREFLIGHT_ARGS
Light checks (one test file, lint, --only guardrails) need no slot."
  fi
  lock="$(policy_path mac_lock)"
  if [ -n "$lock" ]; then
    limit=$(($(policy_number mac_lock_wait_min 60) * 60))
    while :; do
      bridge="$(sed -n 's/^bridge_pid=//p' "$lock/owner" 2>/dev/null | head -1)"
      case "$bridge" in '' | *[!0-9]*) ;; *) ! kill -0 "$bridge" 2>/dev/null || break ;; esac
      [ "$waited" -lt "$limit" ] || refuse_run "the Mac-wide heavy lock ($lock) did not come to the Formy bridge within $((limit / 60)) minutes; held by: $(tr '\n' ' ' <"$lock/owner" 2>/dev/null || echo nobody)"
      [ -n "$said" ] || say "waiting for the Mac-wide heavy lock ($lock): $(tr '\n' ' ' <"$lock/owner" 2>/dev/null || echo free)"
      said=1
      sleep 10
      waited=$((waited + 10))
    done
  fi
  waited=0
  said=""
  limit=$(($(policy_number host_wait_min 15) * 60))
  while reason="$(host_not_ready)" && [ -n "$reason" ]; do
    [ "$waited" -lt "$limit" ] || refuse_run "this machine is not ready for a heavy job: $reason"
    [ -n "$said" ] || say "waiting until this machine is ready for a heavy job: $reason"
    said=1
    sleep 30
    waited=$((waited + 30))
  done
  HEAVY_SLOT_HELD=1
}

# --- Verify and push -------------------------------------------------------------

# Runs the suite on $COMMIT unless its tree already passed. A failure ends the
# run.
verify() {
  if [ "$scope" = full ] && stamp_valid "$TREE"; then
    say "tree $(short "$TREE") already passed preflight at $(sed -n 's/^finished_at=//p' "$STAMPS/$TREE"); not re-running"
    return 0
  fi
  [ "$scope" != docs ] || say "only documentation changed against origin/main: running guardrails only (deploy-prod does not deploy docs-only pushes)"
  if ! run_suite; then
    say "preflight FAILED. Fix what failed, commit, and run it again. Logs: $RUN_DIR"
    if grep -q '^check-patches\.sh' "$RUN_DIR/guardrails.failed" 2>/dev/null; then
      say "check-patches.sh: scripts/auto-allowlist-patches.sh records the files it lists as a PATCHES.md seam (--push runs it first)."
    fi
    [ "$mode" = verify ] || say "nothing was pushed."
    exit 1
  fi
  if [ "$scope" = full ]; then
    write_stamp || die "could not write the pass stamp to $STAMPS"
    say "PASS: stamped tree $TREE"
  else
    say "PASS${only:+ (a partial run never attests)}"
  fi
}

# Attests the verified tree on the tip and pushes HEAD to main. Returns 1 when
# main moved first, so the caller can rebase and verify again.
attest_and_push() {
  local attested push_rc remote_main
  if [ "$scope" = full ]; then
    [ "$(git rev-parse HEAD)" = "$COMMIT" ] || die "HEAD moved during the run (it was $(git rev-parse --short "$COMMIT")); nothing was pushed. Run this again to verify the new HEAD."
    attested="$(git log -1 --format="%(trailers:key=$TRAILER_KEY,valueonly)" HEAD | awk 'NF { v = $1 } END { print v }')"
    if [ "$attested" != "$TREE" ]; then
      git -c "trailer.$TRAILER_KEY.ifexists=replace" commit --quiet --amend --only --no-edit --no-verify \
        --allow-empty --trailer "$TRAILER_KEY: $TREE" || die "could not add the $TRAILER_KEY trailer to HEAD"
      [ "$(git rev-parse 'HEAD^{tree}')" = "$TREE" ] || die "adding the trailer changed HEAD's tree; refusing to push"
    fi
    COMMIT="$(git rev-parse HEAD)"
  fi
  say "pushing $(git rev-parse --short HEAD) to origin/main"
  git push origin HEAD:main
  push_rc=$?
  remote_main="$(git ls-remote origin refs/heads/main | cut -f1)"
  if [ -n "$remote_main" ] && [ "$remote_main" = "$(git rev-parse HEAD)" ]; then
    if [ "$scope" = full ] && [ "$(git rev-parse 'HEAD^{tree}')" != "$TREE" ]; then
      warn "the pre-push hook added a commit on top; deploy-prod runs cloud CI for it"
    fi
    say "pushed: origin/main is $(git rev-parse --short HEAD)"
    use_up_go
    exit 0
  fi
  if [ -n "$remote_main" ] && [ "$remote_main" != "$base" ]; then
    say "origin/main moved to $(printf '%s' "$remote_main" | cut -c1-9) while this ran; the push was refused"
    return 1
  fi
  die "push failed (exit $push_rc); origin/main is ${remote_main:-unknown}, nothing was pushed"
}

# --- Main -----------------------------------------------------------------------------

if [ "$mode" = push ]; then
  [ -z "$(git status --porcelain --untracked-files=no)" ] || warn "uncommitted changes are neither verified nor pushed"
  git_dir="$(git rev-parse --git-dir)"
  for marker in rebase-merge rebase-apply MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD; do
    [ ! -e "$git_dir/$marker" ] || die "finish or abort the in-progress $marker first"
  done
  sync_with_main
  allowlist_patches
  decide_scope
  require_approved_tree
  # Chromium stays wedged until a reboot, and finding that out again would
  # mean queueing behind every other run first.
  if [ "$scope" = full ] && ! stamp_valid "$TREE" && blocked_reason="$(environment_blocked)" \
    && grep -qx 'kind=chromium' "$ENV_BLOCKED"; then
    cloud_push "$blocked_reason (recorded $(sed -n 's/^since=//p' "$ENV_BLOCKED"))"
  fi
  # Fail on a missing tool before queueing behind another run, not after.
  [ "$scope" = full ] && stamp_valid "$TREE" || {
    require_heavy_slot
    discover_toolchain
  }
  acquire_lock
  first_base="$base"
  sync_with_main
  if [ "$base" != "$first_base" ]; then
    allowlist_patches
    decide_scope
  fi
  require_approved_tree
else
  git fetch --quiet origin main 2>/dev/null || warn "could not fetch origin/main; judging scope against the last fetched copy"
  base="$(git rev-parse --verify --quiet origin/main)"
  decide_scope
fi

verify
[ "$mode" = push ] || exit 0

# The lock keeps other preflight runs out, but not a plain docs-only push, a
# cloud-CI push or a web edit, so main can still move while the suite runs.
attempt=1
until attest_and_push; do
  [ "$attempt" -lt 3 ] || die "origin/main moved during each of $attempt verifications; nothing was pushed. Run scripts/preflight.sh --push again."
  attempt=$((attempt + 1))
  sync_with_main
  allowlist_patches
  decide_scope
  require_approved_tree
  RUN_STARTED="$(date +%s)"
  RUN_DIR="$PREFLIGHT_HOME/runs/$(date +%Y%m%d-%H%M%S)-$(printf '%s' "$COMMIT" | cut -c1-8)"
  mkdir -p "$RUN_DIR" || die "cannot create $RUN_DIR"
  say "verifying the rebased HEAD (attempt $attempt of 3)"
  verify
done
