#!/usr/bin/env bash
# Owner-only operator session for the protected signing evidence plane.
#
# Resuming the plane and releasing a legal hold reduce protection, so since the
# G09 review (F1) the Formy console cannot do either: the plane accepts them only
# from the formy-evidence-operator role. Run this on the owner's Mac after
# `aws sso login --sso-session formy` (browser sign-in with Touch ID).
#
# Usage: scripts/evidence-operator.sh <staging|production> <command> [hold-id]
#   status                  plane state, epoch and keys (read only)
#   log                     the last 20 control-log entries (read only)
#   holds                   every hold, active and released (read only)
#   resume                  resume a paused plane; asks what was fixed
#   release-hold <hold-id>  release one legal hold
#
# Every run opens an operator session, and AWS emails an "operator-session"
# alert for it. That alert is expected. One you did not cause is an incident.
#
# FORMY_EVIDENCE_SSO_PROFILE overrides the SSO profile (default
# formy-evidence-<environment>, permission set AdministratorAccess).
set -euo pipefail

usage() {
    sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//' >&2
    exit 64
}

fail() {
    echo "$*" >&2
    exit 1
}

[[ $# -ge 2 ]] || usage
environment=$1
action=$2
case "$environment" in
staging) account=280517746355 ;;
production) account=566741158617 ;;
*) usage ;;
esac
case "$action" in
status | log | holds | resume) [[ $# -eq 2 ]] || usage ;;
release-hold) [[ $# -eq 3 ]] || usage ;;
*) usage ;;
esac

region=il-central-1
profile=${FORMY_EVIDENCE_SSO_PROFILE:-formy-evidence-$environment}

for tool in aws curl jq uuidgen; do
    command -v "$tool" >/dev/null || fail "Missing tool: $tool"
done

sso_account=$(aws sts get-caller-identity --profile "$profile" --region "$region" --query Account --output text 2>/dev/null) ||
    fail "The AWS sign-in has expired. Run: aws sso login --sso-session formy"
[[ $sso_account == "$account" ]] ||
    fail "Profile $profile signs in to account $sso_account, not the $environment plane account $account."

# The role trusts only an Identity Center session that asks the il-central-1 STS
# endpoint, so the session is recorded where the operator-session alert sees it.
read -r access_key secret_key session_token < <(
    aws sts assume-role \
        --profile "$profile" \
        --region "$region" \
        --endpoint-url "https://sts.$region.amazonaws.com" \
        --role-arn "arn:aws:iam::$account:role/formy-evidence-operator" \
        --role-session-name "owner-$(date -u +%Y%m%dT%H%M%SZ)" \
        --duration-seconds 900 \
        --query 'Credentials.[AccessKeyId,SecretAccessKey,SessionToken]' \
        --output text
) || fail "Could not open the operator session."
[[ -n ${session_token:-} ]] || fail "Could not open the operator session."

api_id=$(
    env -u AWS_PROFILE -u AWS_DEFAULT_PROFILE \
        AWS_ACCESS_KEY_ID="$access_key" AWS_SECRET_ACCESS_KEY="$secret_key" AWS_SESSION_TOKEN="$session_token" \
        aws apigateway get-rest-apis --region "$region" \
        --query "items[?name=='formy-evidence-$environment'].id | [0]" --output text
)
[[ $api_id =~ ^[a-z0-9]{10}$ ]] || fail "The $environment plane API was not found."
base_url="https://$api_id.execute-api.$region.amazonaws.com/v1"

# Prints the response body; fails on anything but HTTP 2xx. The keys go to curl
# through a config file descriptor, never on its command line.
plane() {
    local method=$1 path=$2 body=${3-} response status
    local args=(-sS -X "$method" -w '\n%{http_code}' --aws-sigv4 "aws:amz:$region:execute-api")
    [[ -z $body ]] || args+=(-H 'content-type: application/json' --data-binary "$body")
    response=$(curl "${args[@]}" -K <(printf 'user = "%s:%s"\nheader = "x-amz-security-token: %s"\n' \
        "$access_key" "$secret_key" "$session_token") "$base_url$path") || fail "The plane could not be reached."
    status=${response##*$'\n'}
    response=${response%$'\n'*}
    if [[ $status != 2* ]]; then
        echo "$response" | jq . >&2 2>/dev/null || echo "$response" >&2
        fail "The plane answered HTTP $status. Nothing else was sent."
    fi
    printf '%s\n' "$response"
}

confirm() {
    local answer
    read -r -p "Type $environment to $1: " answer
    [[ $answer == "$environment" ]] || fail "Cancelled. Nothing changed."
}

new_change_ref() {
    uuidgen | tr '[:upper:]' '[:lower:]'
}

actor=$(jq -nc --arg display "Owner (operator session, $environment)" \
    '{id: "owner:operator", role: "owner", display: $display}')

case "$action" in
status)
    plane GET /status | jq .
    ;;
log)
    plane GET /control/log | jq '.[-20:]'
    ;;
holds)
    plane GET /holds | jq .
    ;;
resume)
    plane GET /status | jq '{environment, state, epoch, changed_at, reason_code}'
    echo "Before you resume: fix the cause of the pause, and check that every readiness check at /admin/signing-service is green except 'Plane running'."
    read -r -p "What was fixed (at least 20 characters): " remediation
    [[ ${#remediation} -ge 20 ]] || fail "Too short. Nothing changed."
    confirm "resume the $environment plane"
    change_ref=$(new_change_ref)
    plane POST /control/resume "$(jq -nc --argjson actor "$actor" --arg ref "$change_ref" --arg remediation "$remediation" \
        '{actor: $actor, change_ref: $ref, remediation: $remediation}')" | jq .
    echo "Resumed. Write this in the owner log; the plane keeps only the change reference:"
    printf '  change reference: %s\n  what was fixed: %s\n' "$change_ref" "$remediation"
    ;;
release-hold)
    hold_id=$(printf '%s' "$3" | tr '[:upper:]' '[:lower:]')
    [[ $hold_id =~ ^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$ ]] || fail "Not a hold id: $3"
    hold=$(plane GET /holds | jq -c --arg id "$hold_id" '.[] | select(.id == $id)')
    [[ -n $hold ]] || fail "No hold $hold_id on the $environment plane."
    echo "$hold" | jq .
    [[ $(echo "$hold" | jq -r '.released_at // empty') == "" ]] || fail "That hold is already released."
    confirm "release this hold"
    change_ref=$(new_change_ref)
    plane POST "/holds/$hold_id/release" "$(jq -nc --argjson actor "$actor" --arg ref "$change_ref" \
        '{actor: $actor, change_ref: $ref}')" | jq .
    echo "Released. Change reference $change_ref: write it in the owner log."
    echo "Formy sees the release at its next hourly hold sync (minute 35) and then sends any deletion that waited for it."
    ;;
esac
