#!/usr/bin/env bash
#
# CI guard: the hosted service never runs customers' custom code on its own
# address. Production runs the API with SELF_HOSTED=true, so the single env
# var CUSTOM_CODE_ENABLE_SELF_HOSTED would run every form's custom code on
# formy.co.il. It must stay unset or false wherever the deployment is
# defined (infra/, docker/, .github/), and its default in api/config must
# stay false.
#
# Exits 0 if clean, non-zero on any assignment that is not plainly false, or
# on any reference whose value cannot be read here (a variable or a secret).

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

FLAG="CUSTOM_CODE_ENABLE_SELF_HOSTED"
SELF="scripts/check-custom-code-hosted.sh"
failures=()

# A plain false, in the spellings these files use.
is_false_assignment() {
  local line="$1"
  # Terraform: { name = "FLAG", value = "false" } (or "0" / "")
  local terraform_false='name[[:space:]]*=[[:space:]]*"'"${FLAG}"'"[[:space:]]*,[[:space:]]*value[[:space:]]*=[[:space:]]*"(false|0)?"'
  if [[ "$line" =~ $terraform_false ]]; then
    return 0
  fi
  # Shell, Dockerfile ENV, YAML: FLAG=false, FLAG: false, FLAG: "false", ENV FLAG=false
  if [[ "$line" =~ ${FLAG}[[:space:]]*[:=][[:space:]]*[\"\']?(false|0)?[\"\']?[[:space:]]*(#.*)?$ ]]; then
    return 0
  fi
  return 1
}

# The tracked files first, so a git failure (or a checkout with none of
# these directories) fails the check instead of passing it on no files.
if ! files="$(git ls-files -z -- infra docker .github | tr '\0' '\n')"; then
  echo "check-custom-code-hosted: FAIL — git ls-files failed; cannot see the deployment files." >&2
  exit 1
fi
if [ -z "$files" ]; then
  echo "check-custom-code-hosted: FAIL — no tracked files under infra/, docker/ or .github/." >&2
  exit 1
fi
# git grep exits 1 when nothing matches, which is the clean case; anything
# above 1 is an error.
set +e
matches="$(git grep -I -n -F "$FLAG" -- infra docker .github)"
grep_status=$?
set -e
if [ "$grep_status" -gt 1 ]; then
  echo "check-custom-code-hosted: FAIL — git grep failed (exit $grep_status)." >&2
  exit 1
fi

while IFS= read -r match; do
  [ -z "$match" ] && continue
  file="${match%%:*}"
  rest="${match#*:}"
  line_number="${rest%%:*}"
  line="${rest#*:}"
  [ "$file" = "$SELF" ] && continue
  trimmed="$(printf '%s' "$line" | sed -E 's/^[[:space:]]+//')"
  # Comments only mention it.
  case "$trimmed" in
    \#*|//*) continue ;;
  esac
  if ! is_false_assignment "$line"; then
    failures+=("$file:$line_number: $trimmed")
  fi
done <<<"$matches"

# The application default must stay false.
config_line="$(grep -n -F "$FLAG" api/config/opnform.php || true)"
if [ -z "$config_line" ]; then
  failures+=("api/config/opnform.php: $FLAG is no longer read; update this guard with where it moved")
elif ! printf '%s' "$config_line" | grep -Eq "env\('${FLAG}',[[:space:]]*false\)"; then
  failures+=("api/config/opnform.php: the default of $FLAG must be false: ${config_line#*:}")
fi

if [ "${#failures[@]}" -gt 0 ]; then
  echo "check-custom-code-hosted: FAIL — $FLAG must stay unset or false for the hosted service:" >&2
  for failure in "${failures[@]}"; do
    echo "  $failure" >&2
  done
  echo "Customer custom code runs only on a verified custom domain. Setting this flag in production would run it on formy.co.il." >&2
  exit 1
fi

echo "check-custom-code-hosted: OK — $FLAG is unset or false in infra/, docker/ and .github/, and defaults to false."
