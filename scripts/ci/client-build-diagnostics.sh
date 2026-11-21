#!/usr/bin/env bash
set -euo pipefail
umask 077

mode="${1-}"
output="${2-}"
builder="${3-}"
script="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"

case "$mode" in
  preflight|start|sample|snapshot|failure|stop|kernel) ;;
  *) echo "Unknown client diagnostic mode." >&2; exit 2 ;;
esac
if [[ $# -ne 3 || -z "${RUNNER_TEMP-}" || "$RUNNER_TEMP" != /* ||
      "$output" != "${RUNNER_TEMP%/}/formy-client-diagnostics" || -L "$output" ||
      ! "$builder" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$ ]]; then
  echo "Invalid client diagnostic arguments." >&2
  exit 2
fi
mkdir -p "$output"
container="buildx_buildkit_${builder}0"
if ! command -v timeout >/dev/null; then
  echo "GNU timeout is required for bounded diagnostics." >&2
  exit 2
fi

# Every probe has a time/output cap. Only allowlisted stdout is retained:
# arbitrary tool errors may contain endpoint credentials, so record exit codes.
probe() {
  local label="$1"
  shift
  printf '\n[%s] %s\n' "$(date -u +%FT%TZ)" "$label"
  local statuses
  set +e
  timeout --kill-after=1s 5s "$@" 2>/dev/null | head -c 2048
  statuses=("${PIPESTATUS[@]}")
  set -e
  printf '\nprobe_exit=%s output_cap_bytes=2048\n' "${statuses[0]}"
  if [[ "${statuses[1]}" -ne 0 ]]; then
    echo "Diagnostic output could not be written." >&2
    return 1
  fi
}

cgroup_snapshot() {
  local relative
  if ! relative="$(timeout --kill-after=1s 2s awk -F: '$1 == "0" {print $3}' /proc/self/cgroup 2>/dev/null)" ||
      [[ ! "$relative" =~ ^/[a-zA-Z0-9_./-]*$ || "$relative" == *".."* ]]; then
    echo "current_cgroup_v2=unavailable"
    return
  fi
  local field
  for field in memory.current memory.max memory.events memory.swap.current memory.swap.max; do
    probe "runner-${field}" cat "/sys/fs/cgroup${relative%/}/$field"
  done
}

snapshot() {
  probe host-memory awk '/^(MemTotal|MemFree|MemAvailable|Buffers|Cached|SwapTotal|SwapFree|Dirty|Writeback):/ {print}' /proc/meminfo
  probe host-swap awk 'NR > 1 {print "size_kib=" $3, "used_kib=" $4, "priority=" $5}' /proc/swaps
  probe host-cpu awk '$1 == "cpu" {print}' /proc/stat
  probe memory-pressure cat /proc/pressure/memory
  probe paging awk '/^(pswpin|pswpout|pgmajfault|oom_kill) / {print}' /proc/vmstat
  cgroup_snapshot
  probe disk-space df -B1 -P "$PWD" "$RUNNER_TEMP"
  probe buildkit-stats docker stats --no-stream --format 'cpu={{.CPUPerc}} memory={{.MemUsage}} memory_percent={{.MemPerc}} block_io={{.BlockIO}} pids={{.PIDs}}' "$container"
  probe buildkit-cgroup docker exec "$container" cat /sys/fs/cgroup/memory.current /sys/fs/cgroup/memory.max /sys/fs/cgroup/memory.events /sys/fs/cgroup/memory.swap.current /sys/fs/cgroup/memory.swap.max
}

# /proc stat field22 is the process start tick, not its command line. A PID
# alone is not ownership proof after the sampler exits and the PID is reused.
identity() {
  local stat fields
  stat="$(timeout --kill-after=1s 2s cat "/proc/$1/stat" 2>/dev/null)" || return 1
  read -r -a fields <<< "${stat##*) }"
  [[ "${fields[19]-}" =~ ^[0-9]+$ && "${fields[0]-}" =~ ^[A-Za-z]$ ]] || return 1
  printf '%s %s\n' "${fields[19]}" "${fields[0]}"
}

stop_sampler() {
  if [[ ! -f "$output/sampler.pid" ]]; then
    if [[ -f "$output/sampler-starting" ]]; then
      echo "Sampler identity was not recorded; refusing unverified termination. Job tracking and timeout remain active." >&2
      return 1
    fi
    echo "Sampler was not started."
    return
  fi
  local pid expected extra current
  read -r pid expected extra < "$output/sampler.pid"
  if [[ ! "$pid" =~ ^[1-9][0-9]{0,8}$ || "$pid" == 1 || ! "$expected" =~ ^[0-9]{1,20}$ || -n "$extra" ]]; then
    echo "Invalid sampler identity; refusing termination." >&2
    return 1
  fi
  if ! current="$(identity "$pid")"; then
    echo "Sampler no longer exists; no signal sent."
    return
  fi
  if [[ "${current% *}" != "$expected" ]]; then
    echo "Sampler PID was reused; refusing termination." >&2
    return 1
  fi
  if [[ "${current#* }" == Z || "${current#* }" == X ]]; then
    echo "Sampler already exited."
    return
  fi
  # Signal only the verified timeout supervisor, which owns the sampler group.
  if ! kill -TERM "$pid"; then
    echo "TERM failed; checking the recorded process before any escalation."
  fi
  local attempt
  for attempt in 1 2 3 4 5; do
    sleep 1
    if ! current="$(identity "$pid")" ||
        [[ "${current% *}" != "$expected" || "${current#* }" == Z || "${current#* }" == X ]]; then
      echo "Sampler stopped; no further signals needed."
      return
    fi
  done
  # Re-check start time immediately before escalation as well.
  if ! current="$(identity "$pid")"; then
    echo "Sampler exited before escalation; no further signal sent."
    return
  fi
  if [[ "${current% *}" != "$expected" ]]; then
    echo "Sampler PID changed; refusing escalation." >&2
    return 1
  fi
  if [[ "${current#* }" == Z || "${current#* }" == X ]]; then
    echo "Sampler already exited."
    return
  fi
  kill -KILL "$pid"
  echo "Sampler supervisor required bounded forced termination."
}

case "$mode" in
  preflight)
    date -u +%s > "$output/started-at"
    {
      probe system uname -srm
      probe node-version node --version
      probe docker-version docker version --format 'client={{.Client.Version}} server={{.Server.Version}}'
      probe docker-capacity docker info --format 'memory_bytes={{.MemTotal}} cpus={{.NCPU}} architecture={{.Architecture}}'
      probe buildx-version docker buildx version
      probe buildkit-version docker exec "$container" buildkitd --version
      snapshot
    } > "$output/preflight.txt"
    echo "Client preflight captured."
    ;;
  start)
    if [[ -e "$output/sampler.pid" ]]; then
      echo "Sampler identity already exists; refusing a duplicate sampler." >&2
      exit 1
    fi
    identity "$$" >/dev/null
    # Keep normal Actions process tracking. The timeout is shorter than the
    # job limit; neither this supervisor nor its children escape the job.
    timeout --kill-after=2s 43m bash "$script" sample "$output" "$builder" > "$output/samples.txt" 2>&1 &
    pid=$!
    printf '%s\n' "$pid" > "$output/sampler-starting"
    if ! current="$(identity "$pid")"; then
      echo "Sampler identity unavailable; no unverified signal sent. Job tracking and its timeout remain active." >&2
      exit 1
    fi
    printf '%s %s\n' "$pid" "${current% *}" > "$output/sampler.pid"
    echo "Client sampler started with a recorded process identity."
    ;;
  sample)
    # At most90 snapshots x13 probes x2048 bytes, plus small status markers:
    # under3MiB even if every probe fills its output allowance.
    for ((sample = 1; sample <= 90; sample++)); do
      printf '\nsample=%s\n' "$sample"
      snapshot
      sleep 30
    done
    ;;
  snapshot)
    snapshot
    ;;
  failure)
    {
      snapshot
      probe buildkit-state docker inspect --format 'status={{.State.Status}} exit_code={{.State.ExitCode}} oom_killed={{.State.OOMKilled}} started={{.State.StartedAt}} finished={{.State.FinishedAt}}' "$container"
      probe kernel-oom bash "$script" kernel "$output" "$builder"
    } > "$output/failure.txt"
    ;;
  kernel)
    read -r started < "$output/started-at"
    [[ "$started" =~ ^[0-9]+$ ]] || { echo "Invalid diagnostic start time." >&2; exit 2; }
    # Never persist raw kernel/BuildKit logs: retain only counts and recognised
    # victim names/PIDs, not arbitrary log text, arguments or credential data.
    timeout --kill-after=1s 5s journalctl --dmesg --since "@$started" --no-pager --output cat --lines 2000 \
      --grep 'Out of memory: Killed process' 2>/dev/null |
      awk '
        /Out of memory: Killed process/ {count++}
        match($0, /Killed process [0-9]+ \((node|buildkitd|Runner\.Worker|Runner\.Listener)\)/) {
          print "kernel_oom_event=" substr($0, RSTART, RLENGTH)
        }
        END {print "kernel_oom_messages=" count+0}
      '
    ;;
  stop)
    stop_sampler > "$output/cleanup.txt" 2>&1
    cat "$output/cleanup.txt"
    ;;
esac
