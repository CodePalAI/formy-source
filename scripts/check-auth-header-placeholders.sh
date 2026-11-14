#!/usr/bin/env bash

# Every `Authorization:` example in the repository must name its credential
# with a placeholder, not with a literal-looking token.
#
# Why this is a CI guard and not a style preference: the public source archive
# published on every deploy is scanned by gitleaks, whose `curl-auth-header`
# rule fires on any sufficiently token-shaped credential in an auth header. It
# cannot tell `Bearer YOUR_API_TOKEN` from a real key, and it should not have
# to. When it fires, `publish-source` fails, and because `deploy` needs it,
# nothing reaches ECS — a documentation placeholder stops a production deploy.
#
# That is a bad place to learn about it: the archive is only built after the
# whole image-build and test pipeline has run, roughly twenty minutes into a
# deploy, on main, after merge. This check runs in the PR guardrails job in
# milliseconds and catches the same mistake before it is merged.
#
# The convention is the one the API reference already used in ~40 files:
# wrap the credential in angle brackets. Interpolations are also accepted,
# because a snippet that substitutes a real value at runtime is not a literal:
#
#   Authorization: Bearer <api_token>     ok — the documented convention
#   Authorization: Bearer {api_token}     ok — Mintlify-style placeholder
#   Authorization: Bearer $API_TOKEN      ok — shell variable
#   Authorization: Bearer ${token}        ok — template interpolation
#   Authorization: Bearer YOUR_API_TOKEN  rejected — gitleaks reads this as a key
#
# The check is deliberately narrow. It is not a secret scanner; gitleaks and
# TruffleHog still run on the archive and remain the real gate. This only
# enforces the placeholder convention that keeps them quiet.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

# A credential is "literal" when the first character after the auth scheme is
# not one that opens a placeholder or an interpolation. Quotes, backslashes and
# newlines end the value, so a snippet that closes the string immediately after
# the scheme (`"Authorization: Bearer "` + variable) is not matched either.
PATTERN='Authorization[[:space:]]*:[[:space:]]*(Bearer|Basic|Token)[[:space:]]+[^"'"'"'`\\<{$[:space:]]'

# Only text formats a human writes examples in. Lockfiles, fixtures recorded
# from real traffic and vendored code are not documentation and are covered by
# the archive scan instead.
INCLUDE=(
  '*.md' '*.mdx' '*.vue' '*.ts' '*.js' '*.mjs'
  '*.php' '*.yml' '*.yaml' '*.json' '*.sh' '*.http'
)

# `git grep` rather than `ls-files | xargs grep`: it takes pathspecs directly,
# only ever looks at tracked files, and exits 1 on no-match without ever
# reading stdin. Piping into xargs has a portability trap — given an empty
# list, GNU xargs still runs the command once with no file operand, at which
# point grep reads standard input instead of exiting.
#
# This file is excluded from its own pathspec because the comment block above
# has to show the form being rejected in order to explain the rule. Nothing
# else is exempt: a counter-example written anywhere else should fail, and the
# author should decide deliberately whether to reword it or widen this list.
# gitleaks does not object to the line above — its `curl-auth-header` rule
# wants a curl invocation nearby — so the archive scan stays clean either way.
matches="$(
  git grep -nEI -e "$PATTERN" \
    -- "${INCLUDE[@]}" ':(exclude)scripts/check-auth-header-placeholders.sh' \
    || true
)"

if [ -n "$matches" ]; then
  echo "::error::Authorization example(s) use a literal credential instead of a placeholder." >&2
  echo >&2
  echo "$matches" | sed 's/^/  /' >&2
  echo >&2
  cat >&2 <<'EOF'
gitleaks reads a token-shaped credential in an auth header as a real key and
fails the `publish-source` job, which blocks the production deploy.

Use the placeholder convention the API reference already uses:

  Authorization: Bearer <api_token>

See scripts/check-auth-header-placeholders.sh for the accepted forms.
EOF
  exit 1
fi

echo "check-auth-header-placeholders.sh: OK (no literal credentials in Authorization examples)"
