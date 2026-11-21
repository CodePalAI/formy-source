#!/usr/bin/env bash
# The API's Pest suite, split for formy-ci.yml's backend shards.
#
#   bash scripts/backend-test-shard.sh INDEX COUNT
#       writes api/phpunit.shard.xml: api/phpunit.xml whose test suites
#       exclude every test file of the other shards
#   bash scripts/backend-test-shard.sh --check
#       proves, for one to four shards, that every test file the suites
#       select lands in exactly one shard, and that each shard's written
#       config excludes exactly the other shards' files (formy-ci's
#       guardrails job runs this, and so does scripts/preflight.sh)
#
# Pest 3 has no --shard. A shard is the suites' own file list, sorted by path
# and dealt out in turn, so every directory's tests, slow ones included,
# spread evenly over the shards.
#
# A shard keeps the suites' directories and excludes the other shards' files,
# rather than listing its own: Pest runs a suite of <file> entries only under
# --parallel and finds no tests without it, and a file this script failed to
# list would then run nowhere. Excluded instead, such a file runs in every
# shard. The suites are read from phpunit.xml, and one this script cannot
# enumerate fails the build.
set -euo pipefail

api="$(cd "$(dirname "$0")/../api" && pwd)"
config="$api/phpunit.xml"

fail() {
  echo "backend-test-shard: $*" >&2
  exit 1
}

# The directories of the test suites, without a trailing slash. Only a
# <directory suffix="Test.php"> is understood; any other element inside
# <testsuites> fails closed.
suite_dirs() {
  awk '
    /<testsuites>/ { inside = 1; next }
    /<\/testsuites>/ { inside = 0; next }
    !inside || /^[[:space:]]*$/ { next }
    /^[[:space:]]*<testsuite name="[^"]*">[[:space:]]*$/ || /^[[:space:]]*<\/testsuite>[[:space:]]*$/ { next }
    /^[[:space:]]*<directory suffix="Test\.php">[^<]+<\/directory>[[:space:]]*$/ {
      sub(/^[[:space:]]*<directory suffix="Test\.php">/, "")
      sub(/<\/directory>[[:space:]]*$/, "")
      sub(/\/+$/, "")
      print
      next
    }
    { print "unsupported test suite entry: " $0 > "/dev/stderr"; bad = 1 }
    END { exit bad }
  ' "$config"
}

test_files() {
  local dirs dir
  dirs="$(suite_dirs)" || fail "$config has a test suite this script cannot list"
  [ -n "$dirs" ] || fail "no test suites in $config"
  while IFS= read -r dir; do
    [ -d "$api/$dir" ] || fail "test suite directory $dir does not exist"
  done <<<"$dirs"
  while IFS= read -r dir; do
    (cd "$api" && find "$dir" -type f -name '*Test.php')
  done <<<"$dirs" | LC_ALL=C sort -u
}

# Files on stdin; prints those of shard $1 of $2.
shard_of() {
  awk -v index_="$1" -v count="$2" '(NR - 1) % count == index_ - 1'
}

count_lines() {
  if [ -z "$1" ]; then echo 0; else printf '%s\n' "$1" | grep -c .; fi
}

# Writes to $4 the phpunit.xml of shard $1 of $2 whose files are $3: the
# suites of $config, each followed by the other shards' files inside it.
write_shard() {
  local others="$work/others"
  printf '%s\n' "$files" | LC_ALL=C comm -23 - <(printf '%s\n' "$3") >"$others"
  awk -v others="$others" '
    BEGIN { while ((getline file < others) > 0) if (file != "") excluded[++n] = file }
    /<testsuites>/ { inside = 1 }
    /<\/testsuites>/ { inside = 0 }
    { print }
    inside && /<directory suffix="Test\.php">/ {
      dir = $0
      sub(/^[[:space:]]*<directory suffix="Test\.php">/, "", dir)
      sub(/<\/directory>[[:space:]]*$/, "", dir)
      sub(/\/+$/, "", dir)
      for (i = 1; i <= n; i++) if (index(excluded[i], dir "/") == 1) print "      <exclude>" excluded[i] "</exclude>"
    }
  ' "$config" >"$4"
}

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

files="$(test_files)"
total="$(count_lines "$files")"
[ "$total" -gt 0 ] || fail "the test suites select no files"
# The paths go into XML unescaped.
if printf '%s\n' "$files" | grep -q '[^A-Za-z0-9_./-]'; then
  fail "a test file path holds a character this script does not write into XML"
fi

if [ "${1:-}" = "--check" ]; then
  for count in 1 2 3 4; do
    joined=""
    for index in $(seq 1 "$count"); do
      part="$(printf '%s\n' "$files" | shard_of "$index" "$count")"
      [ -n "$part" ] || fail "shard $index/$count would run no tests"
      joined+="$part"$'\n'
      # The config the shard would run, written as CI writes it: it must
      # exclude every file of the other shards and nothing else.
      write_shard "$index" "$count" "$part" "$work/shard.xml"
      excluded="$(sed -n 's#^[[:space:]]*<exclude>\(.*\)</exclude>[[:space:]]*$#\1#p' "$work/shard.xml" | LC_ALL=C sort)"
      [ "$excluded" = "$(LC_ALL=C sort "$work/others")" ] && [ "$(count_lines "$excluded")" -eq $((total - $(count_lines "$part"))) ] ||
        fail "shard $index/$count's config excludes $(count_lines "$excluded") files, not the $((total - $(count_lines "$part"))) of the other shards"
    done
    [ "$(printf '%s' "$joined" | LC_ALL=C sort)" = "$files" ] ||
      fail "$count shards do not run every test file exactly once"
  done
  echo "backend-test-shard: each of $total test files runs in exactly one shard of 1 to 4, and each shard's config excludes exactly the others' files"
  exit 0
fi

[ $# -eq 2 ] || fail "usage: $0 INDEX COUNT | $0 --check"
index="$1"
count="$2"
case "$index$count" in *[!0-9]*) fail "INDEX and COUNT must be numbers" ;; esac
[ "$count" -ge 1 ] && [ "$index" -ge 1 ] && [ "$index" -le "$count" ] || fail "shard $index/$count does not exist"

part="$(printf '%s\n' "$files" | shard_of "$index" "$count")"
[ -n "$part" ] || fail "shard $index/$count would run no tests"
write_shard "$index" "$count" "$part" "$api/phpunit.shard.xml"

echo "backend-test-shard: shard $index/$count runs $(count_lines "$part") of $total test files and excludes the rest (api/phpunit.shard.xml)"
