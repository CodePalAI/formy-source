#!/usr/bin/env bash
#
# Run one chat turn for the promptfoo harness.
#
# A wrapper rather than calling artisan directly, because promptfoo's `exec`
# provider does two things a bare command cannot survive:
#
#   1. It ignores `config.cwd`. The command runs in whatever directory
#      promptfoo was invoked from, so `php artisan` fails with "Could not open
#      input file: artisan". This script resolves the API root from its own
#      location instead, so it works from anywhere.
#
#   2. It appends three arguments, not one — the rendered prompt, then the
#      provider definition and the evaluation context, both as JSON. Artisan
#      rejects the extras. Taking `$1` alone drops them.
#
# The exit code is swallowed deliberately. `formy:eval-chat` exits non-zero when
# a turn fails, and promptfoo discards the output of a failed command — which
# would throw away the JSON that says *why*, and report every provider outage as
# an unexplained error. The harness reads the `error` field instead, so a failed
# turn arrives as data and is asserted on like any other result.
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

cd "$here/../../api" || exit 1

php artisan formy:eval-chat "${1:-}" || true
