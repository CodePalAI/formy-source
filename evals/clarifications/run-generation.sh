#!/usr/bin/env bash
#
# Run one clarification generation for the promptfoo harness.
#
# This harness was documented as the thing you run before and after editing the
# clarification prompt, and it could not run at all — every case failed with
# "Could not open input file: artisan". Two undocumented behaviours of
# promptfoo's `exec` provider, both of which a bare command walks straight into:
#
#   1. `config.cwd` is ignored. The command runs in whatever directory promptfoo
#      was invoked from, so relative paths in the config are decoration. This
#      script resolves the API root from its own location instead, so it works
#      from anywhere.
#
#   2. It appends three arguments, not one — the rendered prompt, then the
#      provider definition and the evaluation context, both as JSON. Artisan
#      rejects the extras. Taking `$1` alone drops them.
#
# The exit code is swallowed for the same reason as the chat harness: promptfoo
# discards the output of a failed command, so a non-zero exit throws away the
# JSON explaining why and reports it as an unexplained error instead.
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

cd "$here/../../api" || exit 1

php artisan formy:eval-clarifications "${1:-}" || true
