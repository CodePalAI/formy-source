#!/usr/bin/env bash
#
# CI guard for marketing claims that outrun the implementation.
#
# 1. SSO/OIDC/SAML — Formy intentionally ships SSO as a future
#    Auth0/WorkOS/Formy-owned integration.
# 2. Messaging claims beyond what production runs. Customer WhatsApp is not
#    provisioned (/content/feature-flags messaging.whatsapp=false). SMS is
#    live for paying workspaces through Micropay, with credits and recorded
#    recipient permission, but only as the form notification integration,
#    signing-round delivery and the signer one-time code: never a scheduled
#    reminder, and a one-time code is never identity verification. See
#    docs/competitive/positioning-and-claims.md §3 for the verified state.
# 3. Understating shipped signing — the inverse failure, and one we actually
#    shipped: marketing kept calling multi-signer rounds, per-recipient
#    tracking and automatic reminders "נמצא בפיתוח" for weeks after they went
#    live, so prospects were told the product was weaker than it is.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

violations=()

# Every template page's own copy: its video's title, description and
# transcript, its page override and its cover's alt text, one file per
# template (client/data/templates/README.md). That is about 255 public pages,
# written template by template, so the families below that guard public copy
# read it as well: signature, legal tier, Google files and privacy. It is all
# JSON, so each of their greps includes *.json.
TEMPLATE_COPY="client/data/templates"

if matches=$(grep -nE "'sso'[[:space:]]*=>[[:space:]]*true" api/config/plans.php 2>/dev/null); then
  violations+=("api/config/plans.php enables the SSO plan feature:
$matches")
fi

SCAN_TARGETS=(
  "client/composables/useLandingContent.js"
  "client/pages/index.vue"
  "client/pages/pricing.vue"
  "client/components/landing"
  "client/components/pages/pricing"
)

CLAIMS=(
  "SSO ו-SAML / OIDC"
  "SSO ו-SAML לארגונים"
  "התחברות ארגונית מלאה במסלול עסקי"
  "SAML single sign-on (SSO)"
)

for claim in "${CLAIMS[@]}"; do
  if matches=$(grep -nR -F --include='*.js' --include='*.ts' --include='*.vue' "$claim" "${SCAN_TARGETS[@]}" 2>/dev/null); then
    violations+=("Marketing surface advertises disabled SSO claim '$claim':
$matches")
  fi
done

# --- Signature: one-time codes sold as identity checks ------------------------
#
# Multi-signer rounds, ordered routing, per-recipient tracking and automatic
# reminders all shipped and are deliberately NOT listed here — see the
# understatement guard below, which now enforces the opposite.
#
# Sending the signing link over SMS also shipped and is live for paying
# workspaces, so the invitation and reminder claims that used to sit in this
# list have been removed. Both paths run through SigningNotifier::inviteGroup(),
# which the reminder sweep re-invites through, so a reminder inherits the
# channel its invitation used. Proven in SigningDeliveryChannelTest rather
# than assumed — this list was last wrong precisely because a claim was
# reasoned about instead of tested.
#
# The signer one-time code can also travel by SMS now: SignerIdentityVerifier
# sends it over the routed participant's SMS channel when that number has
# recorded permission and the plan has credits, and by email otherwise
# (IndependentChannelRoutingTest). What stays blocked is selling that code as
# identity verification, two-factor authentication or an unconditional "SMS
# OTP": it shows access to a phone or an inbox, not who someone is, and that
# is the claim a regulated buyer would rely on.
#
# Scanned broadly rather than page-by-page: the previous list named only
# features/, solutions/, templates/ and index.vue, so compare/, pricing.vue,
# home.vue, industry.vue, tools/ and integrations/ could each have carried a
# signing claim with nothing checking them. i18n/lang is still excluded on
# purpose — gated product strings are not public claims.

SIGNATURE_SCAN_TARGETS=(
  "client/pages"
  "client/components"
  "client/composables"
  "client/data/seo"
  # The workflow guides at /guides keep their copy here (SEO #29); the
  # legal-tier, Google, privacy and region lists below read it too.
  "client/data/guides"
  "client/lib/billing"
  "$TEMPLATE_COPY"
)

SIGNATURE_CLAIMS=(
  "קוד חד-פעמי ב-SMS"
  "אימות בהודעת SMS"
  "אימות זהות ב-SMS"
  "OTP ב-SMS"
  "אימות דו-שלבי ב-SMS"
)

# --- Messaging: WhatsApp is built, but not provisioned for customers --------
#
# A different category from the list above, and the distinction is the whole
# reason this section exists separately.
#
# The WhatsApp claims below describe code that EXISTS and is tested: Formy can
# send a signing invitation, and chase it with a reminder, over WhatsApp
# (SigningNotifier::deliverOverPhone, MessageDispatcher, MetaCloudProvider).
#
# They stay blocked because capability is not availability: production reports
# messaging.whatsapp=false. FORMY_WHATSAPP_ENABLED and
# META_WHATSAPP_SENDER_READY are on, but only for Formy's own welcome message
# to new account holders (META_WHATSAPP_WELCOME_TEMPLATE). A customer
# workspace would also need an approved invitation template
# (META_WHATSAPP_INVITATION_TEMPLATE) and a place in
# FORMY_MESSAGING_PILOT_WORKSPACE_IDS (WhatsApp has no all-workspaces
# release); codes would need META_WHATSAPP_AUTHENTICATION_ENABLED.
# Advertising it meanwhile would be false in exactly the way this whole script
# exists to prevent — and worse than the usual way, because the code review
# would show the feature working.
#
# TO UNBLOCK: configure those for customer workspaces, confirm a real message
# reaches a consenting recipient, check that /content/feature-flags reports
# messaging.whatsapp=true, then delete this list.
#
# Note the current page copy — "משתפים את הקישור בוואטסאפ", share the link —
# is accurate today and needs no change: the user forwarding a link is not the
# same claim as Formy sending one.
#
# SMS left this list on 2026-10-16. It is provisioned (Micropay, approved
# sender 0533531067, FORMY_SMS_ALL_WORKSPACES=true, messaging.sms=true), so
# "Formy sends SMS" is true within docs/competitive/positioning-and-claims.md
# §3: from Lite, from monthly credits, to numbers with recorded permission.

PROVISIONING_PENDING_CLAIMS=(
  "שליחה אוטומטית בוואטסאפ"
  "שולחת אוטומטית בוואטסאפ"
  "Formy שולחת בוואטסאפ"
  "תזכורות בוואטסאפ"
  "תזכורת אוטומטית בוואטסאפ"
)

for claim in "${PROVISIONING_PENDING_CLAIMS[@]}"; do
  if matches=$(grep -nR -F --include='*.js' --include='*.ts' --include='*.vue' --include='*.json' "$claim" "${SIGNATURE_SCAN_TARGETS[@]}" 2>/dev/null); then
    violations+=("Marketing surface advertises WhatsApp, which is built but not provisioned for customers — '$claim'.
/content/feature-flags reports messaging.whatsapp=false, so Formy sends no WhatsApp for customers.
See the PROVISIONING_PENDING_CLAIMS block in this script for how to unblock:
$matches")
  fi
done

# --- Messaging: SMS reminders ------------------------------------------------
#
# SMS is live, but Formy sends no scheduled reminders: nothing before an
# appointment, a deadline or any time the owner picks. The only automatic SMS
# follow-up is the signing-round reminder, which re-sends a request on the
# channel it was invited on (72 hours apart, at most three times). These
# slogans read as appointment reminders, so describe the signing reminder
# specifically instead.

SMS_REMINDER_CLAIMS=(
  "תזכורות ב-SMS"
  "תזכורת אוטומטית ב-SMS"
)

for claim in "${SMS_REMINDER_CLAIMS[@]}"; do
  if matches=$(grep -nR -F --include='*.js' --include='*.ts' --include='*.vue' --include='*.json' "$claim" "${SIGNATURE_SCAN_TARGETS[@]}" 2>/dev/null); then
    violations+=("Marketing surface advertises SMS reminders — '$claim'.
Formy sends no scheduled or appointment reminders. The only automatic SMS
follow-up is a signing-round reminder on a step invited by SMS; say exactly
that (docs/competitive/positioning-and-claims.md §3):
$matches")
  fi
done


for claim in "${SIGNATURE_CLAIMS[@]}"; do
  if matches=$(grep -nR -F --include='*.js' --include='*.ts' --include='*.vue' --include='*.json' "$claim" "${SIGNATURE_SCAN_TARGETS[@]}" 2>/dev/null); then
    violations+=("Marketing surface sells a one-time code as an identity check or an unconditional SMS OTP — '$claim':
$matches
The code shows access to the phone or inbox it reached, not who someone is,
and it goes by SMS only when the step uses SMS and the number has recorded
permission. Describe it that way (docs/competitive/positioning-and-claims.md §3).")
  fi
done

# --- Signature: understating what already shipped ---------------------------
#
# The inverse of every check above, and the one that actually bit us: signing
# rounds shipped on 12 Aug, but the send-for-signature FAQ went on telling
# prospects that ordered rounds, per-recipient tracking and automatic
# reminders were "נמצא בפיתוח". Marketing that undersells a live feature costs
# real deals and is just as wrong as marketing that oversells a dead one.
#
# Each entry pairs a shipped capability with the file that proves it. If the
# proof file ever disappears the pair should be reconsidered — not silently
# deleted.

UNDERSTATEMENT_MARKERS=(
  "סבב חתימות"
  "סדר חותמים"
  "תזכורות אוטומטיות"
  "מעקב סטטוס"
)

SHIPPED_PROOFS=(
  "api/app/Services/Signing/SigningFlowService.php"
  "api/app/Console/Commands/ProcessSigningReminders.php"
  "client/components/signing/SigningTimeline.vue"
  "api/app/Services/Messaging/MessageDispatcher.php"
)

ROADMAP_WORDING="נמצא בפיתוח|נמצאים בפיתוח|נמצאת בפיתוח|אינו זמין כרגע|אינם זמינים כרגע|אינה זמינה כרגע|טרם הושק"

missing_proof=()
for proof in "${SHIPPED_PROOFS[@]}"; do
  [ -f "$proof" ] || missing_proof+=("$proof")
done

if [ "${#missing_proof[@]}" -gt 0 ]; then
  violations+=("Signing capability proof files are gone, so the understatement guard cannot be trusted:
${missing_proof[*]}
Either restore them or revisit which signing capabilities this repo still ships.")
else
  for marker in "${UNDERSTATEMENT_MARKERS[@]}"; do
    while IFS= read -r hit; do
      [ -n "$hit" ] || continue
      file="${hit%%:*}"
      line="${hit#*:}"
      line="${line%%:*}"

      # Prose wraps, so a capability and its disclaimer can land on different
      # lines. Look one line either side before deciding.
      start=$(( line > 1 ? line - 1 : 1 ))
      window=$(sed -n "${start},$(( line + 1 ))p" "$file" 2>/dev/null)

      # Here-string, not `printf | grep -q`: grep -q exits on its first match
      # and closes the pipe, printf takes EPIPE, and `set -o pipefail` turns
      # that into a pipeline failure. Piping here would silently *drop*
      # violations; the doc guard below had the mirrored bug and invented them.
      if grep -qE "$ROADMAP_WORDING" <<<"$window"; then
        violations+=("Marketing surface still calls shipped signing capability '$marker' unreleased — $file:$line:
$(head -3 <<<"$window")
This shipped: see ${SHIPPED_PROOFS[0]}. Describe it in the present tense.")
      fi
    done < <(grep -nR -F --include='*.js' --include='*.ts' --include='*.vue' --include='*.json' "$marker" "${SIGNATURE_SCAN_TARGETS[@]}" 2>/dev/null || true)
  done
fi

# --- Signature: legal-tier compliance claims --------------------------------
#
# Israel's Electronic Signature Law (תשס"א-2001) recognises three tiers. Our
# published copy deliberately claims only the basic tier ("חתימה אלקטרונית
# רגילה") and tells readers that a dedicated tool is needed for the secure and
# certified tiers. That is a conservative position we can defend today.
#
# The multi-signer chain makes the stack *technically* target the secure tier
# (מאובטחת): unique to the signer, sole control, identity verification and
# tamper-evidence. Meeting the technical properties is not the same as being
# entitled to say so in marketing — and there is an unverified 2024 amendment
# that may have moved the tier definitions.
#
# So this is a tripwire, not a retroactive failure: none of the phrases below
# appear today. Whoever writes the first one gets sent to the sign-off runbook
# instead of shipping the claim.

COMPLIANCE_SCAN_TARGETS=(
  "client/pages"
  "client/components"
  "client/data/seo/blog-posts.js"
  "client/data/guides"
  "client/composables/useLandingContent.js"
  "client/i18n/lang"
  "$TEMPLATE_COPY"
  # What the form assistant tells owners about signing comes from here, so
  # the assistant is held to the same legal-tier line as the marketing.
  "client/data/capabilities.js"
  "client/data/capability-knowledge"
)

COMPLIANCE_CLAIMS=(
  "Formy מספקת חתימה אלקטרונית מאובטחת"
  "Formy מציעה חתימה אלקטרונית מאובטחת"
  "חתימה אלקטרונית מאובטחת ב-Formy"
  "חתימה אלקטרונית מאושרת ב-Formy"
  "עומדת בדרישות חתימה אלקטרונית מאובטחת"
  "עומד בדרישות חתימה אלקטרונית מאובטחת"
  "עומדים בדרישות חתימה אלקטרונית מאובטחת"
  "תואם eIDAS"
  "תואמת eIDAS"
  "eIDAS compliant"
  "eIDAS-compliant"
  "qualified electronic signature"
  "advanced electronic signature"
)

for claim in "${COMPLIANCE_CLAIMS[@]}"; do
  if matches=$(grep -nR -F --include='*.js' --include='*.ts' --include='*.vue' --include='*.json' "$claim" "${COMPLIANCE_SCAN_TARGETS[@]}" 2>/dev/null); then
    violations+=("Marketing surface asserts a signature legal tier that has not been signed off by counsel — '$claim':
$matches
See docs/signing-legal-signoff.md before publishing this claim.")
  fi
done

# --- Documentation: the same claims, in Markdown ----------------------------
#
# Every scan above filters on --include='*.js|ts|vue|json', so README.md and
# docs/ were never examined at all. That is precisely how the README came to
# advertise SSO/OIDC as "shipped and live in production" while every plan has
# 'sso' => false and the endpoints return sso_disabled.
#
# Docs legitimately need to *name* these capabilities in order to explain that
# they are absent or planned. So this does not ban the words — it requires a
# disclaimer within one line of them.

DOC_SCAN_TARGETS=(
  "README.md"
  "docs"
)

DOC_CLAIMS=(
  "OIDC"
  "SAML"
  "SCIM"
  "PAdES"
  "certified signature"
  "qualified signature"
)

# Case-insensitive, and tolerant of Markdown emphasis: the disclaimer is very
# often bolded ("**not** enabled"), so a trailing-space match would miss it.
# "not[^a-zA-Z]" matches "not ", "not*" and "not**" without matching
# "notation" or "nothing".
DOC_BOUNDARY="not[^a-zA-Z]|never|without|disabled|roadmap|planned|future|unavailable|absent|has no|have no|there is no|with no|instead of|לא |אין |בפיתוח|מתוכנן"

for claim in "${DOC_CLAIMS[@]}"; do
  while IFS= read -r hit; do
    [ -n "$hit" ] || continue
    file="${hit%%:*}"
    line="${hit#*:}"
    line="${line%%:*}"

    # Markdown wraps hard, so the negation routinely lands on a neighbouring
    # line from the capability it negates.
    start=$(( line > 1 ? line - 1 : 1 ))
    window=$(sed -n "${start},$(( line + 1 ))p" "$file" 2>/dev/null)

    # See the note on the understatement guard above: `printf | grep -q` under
    # `set -o pipefail` reports failure whenever grep matches early enough to
    # close the pipe first, and here that inverted `!` turned a *satisfied*
    # boundary into a violation. It failed CI on positioning-and-claims.md,
    # whose window says "**unavailable**", while passing locally — the race is
    # timing-dependent, so a here-string is the fix rather than a retry.
    if ! grep -qiE "$DOC_BOUNDARY" <<<"$window"; then
      violations+=("Documentation names '$claim' with no availability boundary — $file:$line:
$(head -3 <<<"$window")
Say plainly that it is unavailable or planned, or CI cannot tell this apart
from a shipping claim.")
    fi
    # PATCHES.md names these capabilities in order to record their *removal*,
    # so scanning it yields only noise. It sits at the repo root and so is out
    # of scope today; the filter is kept correct in case scope ever widens.
  done < <(grep -nR -F --include='*.md' --include='*.mdx' "$claim" "${DOC_SCAN_TARGETS[@]}" 2>/dev/null | grep -v '^PATCHES\.md:' || true)
done

# --- Google: files Formy did not create ------------------------------------
#
# Formy holds the `drive.file` OAuth scope, which reaches only files the app
# itself created. "Choose an existing spreadsheet/folder" is therefore false
# about anything made outside Formy, and it is not a hypothetical: the site FAQ
# said exactly that, a customer followed it, found no such control, and wrote
# in. The answer was true of Formy-created files and silent about the rest,
# which is the only part that mattered to the person reading it.
#
# The claim itself is fine — it is what the product does — so this does not ban
# the phrase. It requires the boundary to travel with it: the same passage has
# to say whose files are on offer.

GOOGLE_EXISTING_CLAIMS=(
  "גיליון קיים"
  "תיקייה קיימת"
  "existing spreadsheet"
  "existing folder"
)

# Any of these, near the claim, means the limitation was stated.
GOOGLE_BOUNDARY='ש-Formy יצרה|ש-Formy יוצרת|שנוצר\S* על ידי Formy|created by Formy|Formy created|drive\.file|לא מבקש\S* גישה|do(es)? not ask for access'

GOOGLE_SCAN_TARGETS=(
  "client/pages"
  "client/components"
  "client/composables"
  "client/data/seo"
  "client/data/guides"
  "client/data/integrations"
  "$TEMPLATE_COPY"
)

for claim in "${GOOGLE_EXISTING_CLAIMS[@]}"; do
  while IFS= read -r hit; do
    [ -z "$hit" ] && continue
    file="${hit%%:*}"
    line="${hit#*:}"
    line="${line%%:*}"

    # Wide enough for the caveat to sit in a neighbouring sentence or attribute.
    start=$(( line > 3 ? line - 3 : 1 ))
    window=$(sed -n "${start},$(( line + 3 ))p" "$file" 2>/dev/null)

    if ! grep -qiE "$GOOGLE_BOUNDARY" <<<"$window"; then
      violations+=("Offers an existing Google file with no word on whose — $file:$line:
$(head -2 <<<"$window")
Formy holds the drive.file scope and cannot see files it did not create. Say so
in the same passage, or a reader goes looking for a control that is not there.")
    fi
  done < <(grep -nR -F --include='*.js' --include='*.ts' --include='*.vue' --include='*.json' "$claim" "${GOOGLE_SCAN_TARGETS[@]}" 2>/dev/null || true)
done

# --- Privacy and compliance: controls that do not exist ---------------------
#
# The privacy pages were the worst offenders this script had not been pointed
# at. `client/pages/features/privacy-compliance.vue` listed nine "capabilities"
# and fed every one of them into schema.org as an InStock software feature.
# Four were fiction: sensitive-field masking with a separate reveal permission,
# a "frozen" restriction-of-processing status, account-level privacy defaults,
# and a data-subject/registry reporting pack. A fifth described the internal
# AdminAuditLog as a customer-reviewable, CSV-exportable log; it is staff-only
# (`admin.backoffice.audit-logs.*`, behind the `admin` middleware).
#
# Two more claims were worse than fiction because a buyer would act on them:
#   - "periodic penetration tests" in the privacy policy, contradicted by
#     docs/security/information-security-policy.md §13, which states plainly
#     that there is no independent penetration test.
#   - Enterprise choice of storage region / EU residency. Production is a
#     single region, us-east-1, hard-coded in infra/terraform/variables.tf and
#     .github/workflows/deploy-prod.yml with no tfvars override anywhere.
#
# These are blocked by exact phrase because each names a specific control a
# privacy-sensitive customer would rely on. If one of them ships, delete its
# line here in the same change that ships it.

PRIVACY_SCAN_TARGETS=(
  "client/pages/privacy-policy.vue"
  "client/pages/features"
  "client/pages/solutions"
  "client/data/guides"
  "client/composables/useLandingContent.js"
  "$TEMPLATE_COPY"
)

PRIVACY_CLAIMS=(
  "בדיקות חדירה תקופתיות"
  "מבחני חדירה תקופתיים"
  "הסתרת ערכים רגישים בצפייה בתגובות"
  "הרשאת חשיפה נפרדת"
  'סטטוס "מוקפא" לתגובה'
  "מדיניות retention ברירת מחדל לחשבון"
  "מונה נושאי מידע פעילים"
  "בחירת אזור גיאוגרפי לאחסון"
  "אחסון ב-EU"
  "ייצוא היומן ל-CSV"
)

for claim in "${PRIVACY_CLAIMS[@]}"; do
  if matches=$(grep -nR -F --include='*.js' --include='*.ts' --include='*.vue' --include='*.json' "$claim" "${PRIVACY_SCAN_TARGETS[@]}" 2>/dev/null); then
    violations+=("Privacy surface advertises a control Formy does not have — '$claim':
$matches
See the PRIVACY_CLAIMS block in this script. A privacy claim is the one kind a
customer cannot verify for themselves, so it has to be true on the page.")
  fi
done

# Where the data physically sits, asserted rather than asked. The check above
# only fires on pages that pose the question as a heading, which let five
# separate pages state a European region in passing — inside a comparison
# table, a feature card, an uptime blurb — and every one of them was wrong.
#
# Production has only ever been us-east-1. These phrases have no truthful use:
# unlike "field-level encryption", nobody writes "eu-central-1" to deny it, so
# a plain substring match is safe here and needs no negation handling.
REGION_CLAIMS=(
  "eu-central-1"
  "eu-west-1"
  "AWS באירופה"
  "מאוחסנים באירופה"
  "מאוחסן באירופה"
  "Data Residency"
  "פרנקפורט"
)
REGION_CLAIM_TARGETS=(
  "client/pages"
  "client/data/guides"
  "client/composables/useLandingContent.js"
  "$TEMPLATE_COPY"
)
for claim in "${REGION_CLAIMS[@]}"; do
  if matches=$(grep -nR -F --include='*.js' --include='*.ts' --include='*.vue' --include='*.json' "$claim" "${REGION_CLAIM_TARGETS[@]}" 2>/dev/null); then
    violations+=("Claims data is stored in Europe — '$claim':
$matches
Production is a single region, us-east-1, in the United States. There is no
EU region, no Frankfurt, and no secondary-region replication. A reader plans
their compliance around this sentence, so it cannot be aspirational.")
  fi
done

# Two claims we have to be able to *deny* on the page as well as avoid making.
# A plain substring match cannot tell "there is no field-level encryption" from
# "field-level encryption", and the honest copy says the former — so matching
# on the phrase alone would punish the correction and reward silence.
#
# So: flag an occurrence only when nothing negates it just before. The window is
# the text preceding the phrase on its own line, which is where the negation
# sits in Hebrew ("אין כיום מסך יומן גישה", "ואין הצפנה ברמת השדה").
NEGATABLE_CLAIMS=(
  "יומן גישה"
  "הצפנה ברמת השדה"
  "הצפנה מקצה לקצה"
  "מתעדת מי ניגש"
)
NEGATION="אין|ללא|אינו|אינה|אינם|אי אפשר|לא "

while IFS= read -r hit; do
  [ -z "$hit" ] && continue
  file="${hit%%:*}"
  rest="${hit#*:}"
  line="${rest%%:*}"
  text="${rest#*:}"

  for claim in "${NEGATABLE_CLAIMS[@]}"; do
    case "$text" in
      *"$claim"*) ;;
      *) continue ;;
    esac
    before="${text%%"$claim"*}"
    if ! grep -qE "($NEGATION)[^.!?]*$" <<<"$before"; then
      violations+=("States a privacy control Formy does not have — '$claim' at $file:$line:
$(sed -n "${line}p" "$file" | cut -c1-160)
There is no customer-facing access log: AdminAuditLog is staff-only, behind the
admin middleware, and nothing records per-record reads. There is no field-level
or end-to-end encryption. Both may be *denied* on the page — this check ignores
a negated occurrence — but not offered.")
    fi
  done
done < <(grep -nR -E --include='*.js' --include='*.ts' --include='*.vue' --include='*.json' \
  "$(IFS='|'; echo "${NEGATABLE_CLAIMS[*]}")" "${REGION_CLAIM_TARGETS[@]}" 2>/dev/null || true)

# --- Privacy: the audit log we have is not the one marketing described -------
#
# This block exists because the NEGATABLE_CLAIMS list above did not catch a
# real, shipped-to-production overstatement, and the reason is worth recording.
#
# That list pins "יומן גישה" — access log. The marketing copy said
# "יומן פעולות" — action log. Different noun, same promise, and the guard
# walked straight past claims that Formy keeps a "יומן פעולות מלא" the customer
# can rely on for חוק הגנת הפרטיות compliance, plus a "ייצוא דוחות תאימות"
# that has never existed in any form.
#
# What actually exists: AdminAuditLog, reachable only through
# client/pages/admin/audit.vue and the admin.backoffice.audit-logs.* routes,
# both admin-gated, plus the moderator.lookup.activity support-desk slice.
# All three are Formy staff surfaces. A customer cannot open, filter or export
# any of them, and nothing records a per-record read.
#
# So the *internal* framing is honest and must stay usable — the feature cards
# on privacy-compliance.vue already say "יומן פעולות פנימי" and spell out that
# it "אינו מסך שניתן לצפייה או לייצוא עצמי בהטפסים שלי". That wording is
# correct and this check deliberately does not flag it. Only the variants that
# promise completeness, per-form coverage, an upgrade tier or a compliance
# export are blocked, because those are the ones a buyer plans around.
#
# TO UNBLOCK: R2 is the release that makes a customer-readable, exportable
# audit trail real. When it ships, delete the specific entries below rather
# than widening the negation window.
# These are regexes, not literals, and that is load-bearing. The first version
# of this check matched the exact string "יומן פעולות מלא" and missed
# features/index.vue, which said "יומן פעולות (audit log) מלא" — the same
# promise with a gloss wedged into the middle. Allow intervening text, but stop
# at sentence punctuation so the qualifier has to belong to the same claim.
#
# The space before the qualifier group is also load-bearing: "מלא" (full) is
# a substring of "ממלא" (the respondent), so a boundary-free pattern flags
# the perfectly honest phrase "מחיקה לפי בקשת ממלא".
OVERSTATED_PRIVACY_CLAIMS=(
  "(יומן|לוג) פעולות[^,.!?<]{0,40} (מלא|מורחב|לכל טופס|לכל הגשה)"
  "ייצוא[^,.!?<]{0,20}דוחות תאימות"
  "דוח תאימות"
  "DPA חתום"
  "הסכם עיבוד מידע חתום"
)

for claim in "${OVERSTATED_PRIVACY_CLAIMS[@]}"; do
  if matches=$(grep -nR -E --include='*.js' --include='*.ts' --include='*.vue' --include='*.json' "$claim" "${REGION_CLAIM_TARGETS[@]}" 2>/dev/null); then
    violations+=("Advertises a privacy artefact Formy does not produce — '$claim':
$matches
The audit log is staff-only (AdminAuditLog, admin-gated routes); customers
cannot open or export it, and no compliance report exists. No DPA has been
agreed or signed. Describe the log as 'יומן פעולות פנימי' and say plainly that
it is not a screen in the dashboard — that wording passes this check.")
  fi
done

# The storage region is a fact a reader will plan around. Any page that raises
# data location at all has to name the real one rather than gesture at "secure
# cloud infrastructure".
REGION_TOPIC="איפה הנתונים שלי מאוחסנים|היכן מאוחסן המידע|מיקום אחסון המידע"

while IFS= read -r hit; do
  [ -z "$hit" ] && continue
  file="${hit%%:*}"
  line="${hit#*:}"
  line="${line%%:*}"

  window=$(sed -n "${line},$(( line + 6 ))p" "$file" 2>/dev/null)

  if ! grep -qiE "us-east-1|ארצות הברית" <<<"$window"; then
    violations+=("Answers where data is stored without naming the region — $file:$line:
$(head -2 <<<"$window")
Production is a single region, us-east-1, in the United States. There is no
region choice and no EU or Israeli residency option. Say so here.")
  fi
done < <(grep -nRE --include='*.js' --include='*.ts' --include='*.vue' --include='*.json' "$REGION_TOPIC" "${PRIVACY_SCAN_TARGETS[@]}" 2>/dev/null || true)

# --- Plans: a hedge that names no plan ---------------------------------------
#
# Public copy that promises a plan-gated feature names the plan it needs
# (docs/seo/decision-log/2026-11-14-plan-gated-features-named.md). These two
# hedges only ever stood in for that name, so no public line needs them.
#
# The broader hedges ("לפי מסלול", "לפי המסלול", "בהתאם למסלול") are not
# listed: most of their lines caption plan tables or limits that really
# differ by plan, so client/test/unit/seo-entitlement-claims.test.ts reads
# them in context instead. capabilities.js and capability-knowledge/ feed the
# in-app assistant and the changelog is history, so neither is scanned.
PLAN_HEDGES=(
  "כפופים ליכולות המסלול"
  "במסלול שכולל אותם"
)

PLAN_HEDGE_TARGETS=(
  "client/pages"
  "client/components"
  "client/composables"
  "client/data"
  "client/lib/billing"
  "client/public/llms.txt"
  "client/i18n/lang/he.json"
)

for hedge in "${PLAN_HEDGES[@]}"; do
  if matches=$(grep -nR -F --include='*.js' --include='*.ts' --include='*.vue' --include='*.json' --include='*.txt' \
      --exclude='capabilities.js' --exclude-dir='capability-knowledge' --exclude-dir='changelog' \
      "$hedge" "${PLAN_HEDGE_TARGETS[@]}" 2>/dev/null); then
    violations+=("Public copy hedges a plan without naming it: '$hedge'
$matches
Name the plan the feature needs, as api/config/plans.php has it (for example 'מ-Basic').")
  fi
done

if [ "${#violations[@]}" -eq 0 ]; then
  echo "check-commercial-claims: OK — no SSO, unimplemented-signature, unapproved legal-tier, unbounded Google-file, overstated-privacy or nameless plan-hedge claims found."
  exit 0
fi

echo "check-commercial-claims: FAIL — unimplemented capabilities are advertised as currently available:" >&2
printf '%s\n\n' "${violations[@]}" >&2
echo "Use roadmap/future wording (e.g. 'נמצא בפיתוח') until the capability actually ships." >&2
exit 1