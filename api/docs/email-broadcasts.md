# Reviewed email broadcasts

The existing broadcast dispatcher remains the only campaign engine. All HTTP
endpoints below require API authentication and the existing global-admin
middleware. Paths are relative to the API origin, not prefixed with `/api`.

## Audience options and previews

`GET /admin/email-broadcasts/options` retains `filters`, `segments`, and
`default_throttle`. Template choices are active templates with
`{uuid,key,name,category}`.

The additional `presets` array contains `{key,label,description,filter}`, with
an optional `featured: true` on the few the emails rail shows directly; the
rest are searchable in the campaign editor's audience picker. The filter is
editable data using the existing catalogue:

| Key | Clauses in `filter.all` |
| --- | --- |
| `no_forms` | `forms_count: {max:0}` |
| `new_users_7d` | `registered_days_ago: {max:7}` |
| `new_users_24h` | `registered_days_ago: {max:1}` |
| `unverified_email` | `email_verified: false` |
| `stalled_signups` | `registered_days_ago: {min:3}`, `forms_count: {max:0}` |
| `onboarding_second_week` | `registered_days_ago: {min:7,max:30}` |
| `forms_without_submissions` | `forms_count: {min:1}`, `has_submissions: false` |
| `unpublished_forms` | `forms_count: {min:1}`, `has_published_form: false` |
| `live_and_collecting` | `has_published_form: true`, `has_submissions: true` |
| `power_users` | `forms_count: {min:5}`, `has_submissions: true` |
| `active_last_7d` | `last_seen_days_ago: {max:7}` |
| `slipping_away` | `forms_count: {min:1}`, `last_seen_days_ago: {min:14,max:60}` |
| `inactive_30d` | `registered_days_ago: {min:30}`, `last_seen_days_ago: {min:30}` |
| `dormant_90d` | `registered_days_ago: {min:90}`, `last_seen_days_ago: {min:90}` |
| `free_plan` | `plan: ["free"]` |
| `upgrade_candidates` | `plan: ["free"]`, `forms_count: {min:1}`, `has_submissions: true` |
| `trialing` | `subscription_status: ["trialing"]` |
| `paying_customers` | `subscription_status: ["active","trialing"]` |
| `past_due` | `subscription_status: ["past_due"]` |
| `paused_subscription` | `subscription_status: ["paused"]` |
| `canceled_subscription` | `subscription_status: ["canceled"]` |
| `admins` | `is_admin: true` |

A `subscription_status` preset matches accounts holding a subscription in that
state, so an account that resubscribed after canceling matches both
`canceled_subscription` and `paying_customers`. `free_plan` is the absence of
an active, trialing, or past-due subscription. `admins` matches the configured
`opnform.admin_emails` list, and matches nobody when none are configured.

Each clause is `{key,value}`; clauses are ANDed. An explicit `{all:[]}` means
everyone; an empty object is invalid. Form activity is based on existing,
non-soft-deleted forms whose `creator_id` is the user, **not workspace
membership**. Submission activity includes partial submissions. A minimum-only
last-seen range includes NULL/never-active accounts; the inactive preset also
requires sufficient account age. A maximum last-seen bound excludes NULL.

`POST /admin/email-broadcasts/preview` accepts:

```json
{
  "template_key": "optional.saved.template",
  "segment_uuid": "optional-uuid",
  "filter": {"all": [{"key": "forms_count", "value": {"max": 0}}]},
  "page": 1,
  "per_page": 25,
  "q": "",
  "eligibility": "all"
}
```

A selected segment wins over inline criteria. `per_page` is 1–100.
`eligibility` is `all`, `eligible`, or `excluded`; the latter two require a
template. Unknown/deleted selected templates, missing segments, invalid filters,
and malformed pagination produce ordinary 422 validation errors.

The response is unwrapped:

```json
{
  "count": 12,
  "sample": [{"id": 1, "name": "Reader", "email": "reader@example.test"}],
  "category": "marketing",
  "matched_count": 14,
  "eligible_count": 9,
  "excluded_count": 5,
  "excluded_by_reason": {"user_blocked": 2, "preference": 3},
  "recipients": {
    "data": [{
      "id": 1,
      "name": "Reader",
      "email": "reader@example.test",
      "eligible": true,
      "exclusion_reason": null
    }],
    "current_page": 1,
    "last_page": 1,
    "per_page": 25,
    "total": 14
  }
}
```

- `count` and the first-ten `sample` preserve the legacy baseline, excluding
  blocked accounts and NULL emails. They are **not delivery eligibility**.
- `matched_count` is criteria matches before account/address/consent exclusions.
- `eligible_count` is unique normalized addresses the current materialization
  and consent rules can mail. The first unblocked, nonblank account in ID order
  owns a duplicate address; another account's preference does not replace it.
- `excluded_count = matched_count - eligible_count`. Each excluded row has
  exactly one reason, and reason counts reconcile to that total.
- Without a template, category, eligibility counts, row eligibility, and row
  exclusion reasons are NULL; `excluded_by_reason` is `{}`. Unknown is not zero.
- `q` matches name/email case-insensitively. It and `eligibility` affect only the
  inspected paginator, **not the aggregate cohort counts**.
- Ordering is stable by ID. The projection streams 500-row chunks and batches
  suppression/preferences queries. It renders no messages and retains only
  counts, hashes, an address-deduplication set, a sample, and the requested page.

Exclusion reasons are mutually exclusive in this order:
`user_unavailable`, `user_blocked`, `missing_email`, `user_email_changed`,
`acceptance_unknown`, `invalid_email`, `duplicate_email`, then the existing
consent reason (`hard_bounce`, `complaint`, `unsubscribe`, `manual`, `invalid`,
or `preference`). Unavailable/changed/uncertain reasons apply to locked rows.
Active suppression scope and expiration semantics are unchanged. Marketing
and lifecycle use preferences; no preference row means subscribed.

## Saved review and approval

`POST /admin/email-broadcasts/{uuid}/review` accepts:

```json
{"action": "send"}
```

Actions are `send`, `schedule`, and `resume`. Scheduling also requires a future
`scheduled_at`. The response is:

```text
fingerprint: 64-character lowercase SHA-256
reviewed_at: ISO timestamp
broadcast: ordinary broadcast resource, unwrapped
template: {uuid,key,name,version,category,status,from_name,from_email,
           reply_to,default_locale} | null
sender: {from:{address,name?}|null,reply_to:[{address,name?}]} | null
preview: {subject,html,locale,preheader,recipient:{id,name,email}} | null
audience: the complete preview envelope above
can_proceed: boolean
blockers: stable string codes
delivery: {
  held, reason, deliverability_reason, next_opening_at,
  timezone, broadcasts_enabled, scheduler_last_success_at,
  membership, legacy_unpinned
}
```

`sender` is the effective From and all Reply-To destinations, including inherited
defaults. Template sender fields alone may be NULL. Approved templates show
their approved version/category, while `template.status` reflects the live
template's kill-switch status.

The preview uses the saved campaign and the same context builder and renderer
as dispatch, with the first eligible real user. User/recipient identity cannot
be overridden by campaign context. Template validation additionally checks the
actual render context, not just trigger-registry example data. No transport,
message ledger, recipient, tracking, or approval writes occur during review.
Review includes the first 25 audience rows; use the existing paginated recipient
endpoint to inspect a locked campaign beyond that sample. The standalone preview
endpoint pages live criteria and must not be mislabeled as a resumed campaign's
locked membership.

Preview links become `#email-preview`; executable/refresh markup is removed.
An embedded CSP disables all network loads and scripts (data-URI images and
inline styles remain allowed). External images are therefore intentionally
disabled. Clients should still display this HTML in a sandboxed frame.

Stable blocker codes:

```text
invalid_state
broadcasts_disabled
invalid_schedule
template_unavailable
template_inactive
template_invalid
template_unrenderable
sender_invalid
invalid_audience
eligibility_unknown
empty_audience
no_eligible_recipients
```

Malformed requests fail normal validation before review; `invalid_schedule`
also protects service-level callers and a schedule becoming invalid during
approval. Resume requires a paused, already-materialized campaign.

`POST /admin/email-broadcasts/{uuid}/transition` retains the existing actions.
HTTP `send`, `schedule`, and `resume` now **require** `review_fingerprint`.
Use exactly the action/time that was reviewed:

```json
{"action":"send","review_fingerprint":"<fingerprint from review>"}
```

- Missing/malformed fingerprint: standard 422 validation error.
- Changed review: **409**, `code:"review_stale"`, with
  `errors.review_fingerprint`; refresh the review rather than retrying blindly.
- Matching but blocked review: **422**, `code:"review_blocked"`, `blockers`,
  and field-keyed `errors`.
- Pause, stop, and unschedule need no fingerprint.

Validation occurs inside the authoritative broadcast transaction, before
approval/recipient writes commit and before any drain. Canonical hashing binds
the saved campaign, action/time, effective template content and sender settings,
criteria, materialized identities, eligibility, and relevant delivery settings.
It catches same-count audience substitutions and edits that do not bump a
template version. Immediate starts verify the actual written address/name/user
digest before commit; a mismatch rolls back approval and all recipient rows.

## Frozen configuration versus membership

Migration `2026_09_12_100000_add_email_broadcast_dispatch_snapshot.php` adds
nullable JSON `dispatch_snapshot` and `uncertain_count`. Apply it to the
isolated local API database before exercising these endpoints in a browser.
Do not remove this snapshot column while reviewed campaigns are scheduled or
in flight; doing so removes their frozen approvals.

Approval stores the full template, effective criteria, sender envelope,
presentation defaults, selected mailer name, approval actor/time, and schema
version. It does **not** store transport credentials. Later shared-template
edits cannot change this content, sender, locale, label, branding, or criteria.
The live original template UUID must still exist and remain active: deleting,
archiving, or replacing that identity stops an in-flight send.

- `current_snapshot`: an unscheduled review of the current cohort.
- `at_start`: a scheduled campaign evaluates **membership at execution** using
  frozen criteria/configuration. Users can enter or leave before execution.
- `locked`: sending/resumed campaigns use the stored recipient rows, never a
  newly resolved cohort. Resume review inspects outstanding rows only.

Saving any editable scheduled campaign atomically makes it a draft, clears its
schedule and approval, and requires another review. Unschedule does the same.
A scheduler with an obsolete due-list entry rechecks scheduled/due state under
the broadcast lock; it cannot start that edited draft. If the scheduler wins
the lock and starts first, the edit is rejected.

The public broadcast resource adds only `effective_audience_filter`,
`approved_at`, `approved_template_version`, `approved_template_uuid`,
`membership`, and `uncertain_count`; full duplicated template HTML is not
exposed in list/detail resources.

Legacy rows with NULL snapshots retain existing internal scheduler/CLI behavior;
they do not acquire fictitious historical approvals. A real admin review on
resume can pin the remaining legacy dispatch going forward, with approval time
now and internal `legacy_started:true`. `delivery.legacy_unpinned` identifies
already-materialized campaigns lacking such an approval.

## Holds, outcomes, and counters

A deliverability breaker or send-window closure is a visible hold, not a false
claim that the transport or worker is healthy. Eligible recipients remain
eligible and approval can still proceed while held. `broadcasts_enabled:false`
is an explicit approval blocker.

`delivery.reason` is `broadcasts_disabled`, `deliverability_paused`,
`quiet_hours`, `shabbat`, `holiday`, or NULL. Disabled broadcasts take priority
over breaker/window holds and report `held:true`. `deliverability_reason` is
the underlying `manual`, `bounce_rate`, or `complaint_rate` breaker reason.
A disabled engine or breaker has no predicted opening time; a window hold can
provide `next_opening_at`. `delivery.timezone` is the current configured
send-window timezone, not the administrator's browser timezone. The scheduler
timestamp is the last recorded successful `formy:email:run-broadcasts` run, not
a live worker guarantee. A missing timestamp is NULL, not a diagnosed hold.
These reads never call `QueueWatchdog::sweep()` or write heartbeat state.

Manual campaign pause sets `status:paused`/`paused_at`; it is separate from
global deliverability pause. Temporary global/window holds leave the campaign
`sending` with pending rows. Indeterminate acceptance pauses a live campaign
with `stopped_reason:"acceptance_unknown"`. Resume clears that campaign reason;
it does not bypass global policy or retry uncertain recipients.

`POST /admin/email-broadcasts/{uuid}/test` retains `{email}` and returns
`{sent,reason,outcome,message_uuid}`. Outcomes are `accepted`, `refused`, or
`uncertain`; only accepted means `sent:true`. The actual test address's account
preferences are checked, never the administrator's. Diagnostics bypass the
bulk breaker/window, **not consent**, and create no campaign recipients or
campaign-attributed ledger rows.

Transport confirmation and accepted ledger evidence are distinguished from a
call merely returning. Consent refusals retain the exact reason. Renderer
failure is `template_unrenderable`; definite recorded send failure is
`delivery_failed`; explicit cancellation is `cancelled`. A null transport result
without proof is `no_transport_confirmation`, and an ambiguous transport
exception is `transport_acceptance_unknown`.

Stale claims with no recorded attempt can be reclaimed. Existing accepted
evidence settles `sent`; suppressed/cancelled/failed evidence settles its real
outcome. Queued/sending/unknown evidence becomes recipient `uncertain`, not
`sent` or a blind retry. Newly recovered uncertainty and the campaign's
`acceptance_unknown` pause commit atomically, before any additional recipient
can be claimed. A reviewed resume permits the remaining eligible recipients
to continue; previously acknowledged uncertain rows neither re-pause the
campaign nor get retried. Newly uncertain attempts still trigger another pause.
Uncertain rows remain inspectable, including after
cancellation. Subsequent provider observations appear in the ledger/delivery
projection; this change does not add an automatic uncertain-recipient retry or
late-proof reconciliation workflow.

`GET /admin/email-broadcasts/{uuid}/recipients` keeps its **raw Laravel
paginator** and `q`, `status`, `per_page` controls. `status` additionally accepts
`uncertain`. Rows retain `id,email,name,status,skip_reason,error,sent_at,
message_uuid,opened,clicked` and add `delivery_status,delivered_at,bounced_at,
complained_at` from the linked ledger. Missing ledger evidence is NULL.

Broadcast detail is `{data,engagement,delivery}`; `delivery` uses the same
inexpensive projection as review, without audience enumeration, message
validation/rendering, or health-state writes. Its holds apply to the approved
category while window policy remains live. Create/update/transition resources
remain unwrapped. A completed campaign's `sent` state means all recipients were
resolved, **not that every email was delivered**.

The existing resource field `progress` is the percentage **processed**:
`(sent_count + failed_count + skipped_count + uncertain_count) / total_recipients`,
rounded to one decimal (NULL without a recipient denominator). `remaining`
excludes all four outcomes and counts only pending/claimed work. For example,
eight accepted plus two uncertain recipients is 100% processed with zero
remaining, not 100% accepted or delivered. A newly uncertain campaign remains
paused even when all recipients are processed; after a reviewed resume, earlier
uncertainty does not prevent the remaining work from finishing.

Campaign `engagement` now contains:

```text
total, attempted, accepted, delivered, opened, clicked, bounced, complained,
rate_denominator:"accepted",
open_rate, click_rate, bounce_rate, complaint_rate
```

`total` is all campaign-linked ledger rows. `attempted` retains the global ledger
definition (everything except suppressed/shadow/cancelled, including queued).
`accepted` requires `sent_at` or an accepted/later status
(`sent`, `delivered`, `bounced`, `complained`). `delivered` requires actual
`delivered_at`. Engagement counts require their corresponding observation
timestamps. Rates use **accepted**, rounded to one decimal, and are NULL with no
accepted denominator. Opens/clicks alone do not prove inbox delivery.

Existing operations envelopes remain unchanged:

- Messages list: `{data,links,meta}`; message detail is unwrapped.
- Message summary:
  `{window_days,category,total,attempted,counts,rates,engagement,top_templates,deliverability}`.
- Broadcast summary:
  `{total,by_status,in_flight,pending_recipients,overdue}`.
- Automation summary: `{total,by_status,active_runs,due_now}`.
- Segment detail: `{segment,count,sample}`; segment list is a raw paginator.

Implementation lives in `EmailAudiencePreview`, `EmailBroadcastReview`,
`EmailBroadcastContext`, and the existing resolver, dispatcher, consent service,
template mailer, controller/resources/models. Focused acceptance coverage is in
`tests/Feature/Admin/Backoffice/EmailBroadcastReviewTest.php`; existing broadcast,
segment, deliverability, template, and ledger regressions remain authoritative.

### Changed backend files

All paths in this list are relative to `api/`.

- HTTP: `routes/api.php`,
  `app/Http/Controllers/Admin/Backoffice/EmailBroadcastController.php`,
  `app/Http/Resources/Admin/Backoffice/EmailBroadcastResource.php`.
- Models: `app/Models/Email/EmailBroadcast.php`,
  `app/Models/Email/EmailBroadcastRecipient.php`.
- Audience: `app/Service/Email/EmailAudienceResolver.php`,
  `app/Service/Email/EmailAudiencePreview.php`,
  `app/Service/Email/EmailConsentService.php`.
- Review/dispatch: `app/Service/Email/EmailBroadcastReview.php`,
  `app/Service/Email/EmailBroadcastContext.php`,
  `app/Service/Email/EmailBroadcastDispatcher.php`.
- Shared rendering/send seams: `app/Service/Email/EmailTemplateValidator.php`,
  `app/Service/Email/TemplateMailer.php`,
  `app/Mail/Email/RenderedTemplateMail.php`.
- Schema: `database/migrations/2026_09_12_100000_add_email_broadcast_dispatch_snapshot.php`.
- Tests: `tests/TestHelpers/EmailBroadcastTestHelpers.php`,
  `tests/Feature/Admin/Backoffice/EmailBroadcastReviewTest.php`,
  `tests/Feature/Admin/Backoffice/EmailBroadcastTest.php`,
  `tests/Feature/Admin/Backoffice/EmailSegmentReferenceRegressionTest.php`,
  `tests/Feature/Email/EmailBroadcastDispatcherTest.php`,
  `tests/Feature/Email/EmailBroadcastSafetyRegressionTest.php`,
  `tests/Feature/Email/EmailDeliverabilityGuardTest.php`.
- Contract documentation: `docs/email-broadcasts.md`.
- Browser fixtures: `../scripts/email-workbench-fixtures.php`,
  `tests/Feature/Email/EmailWorkbenchFixturesTest.php`.

## Owned codex browser fixtures

From the checkout root, with PHP 8.3:

```sh
/opt/homebrew/opt/php@8.3/bin/php scripts/email-workbench-fixtures.php create api/storage/app/email-workbench-browser.json
/opt/homebrew/opt/php@8.3/bin/php scripts/email-workbench-fixtures.php cleanup api/storage/app/email-workbench-browser.json
```

The script bootstraps only the regular `api/.env.codex` file, bypassing cached
configuration and alternative environment files. Both actions refuse writes
unless `APP_ENV=codex`, the actual connected PostgreSQL database matches
`opnform_codex_<number>`, and the default and optional-category mailers actually
use `Illuminate\Mail\Transport\LogTransport`. Creation additionally requires the
dispatch-snapshot migration. No production/default safeguards are changed.

The manifest must be a `.json` file in an existing directory inside this
checkout, not a symlink. Creation reserves it exclusively, with mode 0600, and
never overwrites an existing manifest. It persists the complete ownership
record before committing fixture rows. Cleanup leaves the immutable manifest
in place; use a new filename for another dataset. If creation fails, do not
reuse or overwrite its manifest without checking the failed attempt first.

Each unique `email-workbench-<random hex>` dataset has seven `example.test`
accounts under `manifest.users`, each with `id`, `name`, and `email`:

| Key | Setup |
| --- | --- |
| `eligible` | No authored forms |
| `opted_out` | No forms; lifecycle **and** marketing preferences disabled |
| `blocked` | No forms; `blocked_at` populated |
| `creator` | Owns an existing draft form without submissions |
| `teammate` | Member of creator's new workspace; no authored forms |
| `deleted_form` | Owns only a soft-deleted form |
| `partial_form` | Owns an existing draft form with one partial submission |

The manifest records database, prefix, workspace/form/submission/preference IDs,
and exact membership IDs and roles. All three workspaces are new and owned by
fixture users; the seeded administrator's workspace is never used. Creation
preserves Eloquent UUID/slug hooks while suppressing registration, recovery,
form-lifecycle, telemetry, and audit side effects. No email is sent or enrollment
created. Synthetic account passwords are random and are not recorded.

`manifest.expected.no_forms` explicitly lists five fixture IDs matching the
criteria **before** account exclusions: eligible, opted_out, blocked, teammate,
and deleted_form. `eligible_no_forms` lists eligible, teammate, and deleted_form
for lifecycle/marketing. These expectations come from setup, not the resolver
under test. Scope browser targeting to the manifest IDs or unique prefix;
other codex users are not part of those expectations.

Cleanup locks and revalidates recorded identities/ownership markers, then
checks foreign-key references and legacy owner columns without constraints.
Unexpected workspace members, forms, submissions, or related records cause
an all-or-nothing refusal. First remove explicitly owned browser-created
campaigns, recipient rows, and automation links through their available
cleanup paths. The message API has no DELETE endpoint: the fixture script
handles eligible orphaned ledger rows and their events in a dedicated phase
of the **same cleanup transaction**, before deleting fixture records.

Ledger cleanup discovers candidates by exact manifest user IDs **or** exact
manifest emails, never by a prefix-wide delete. Every candidate must satisfy
all of these checks; a single mismatch refuses the entire cleanup:

- `to_email` is an exact manifest email and `user_id` agrees with that identity.
- The retained `template_key` starts with `e2e.` and has a suffix, or is the
  unique fixture prefix (optionally followed by `.`/`-` and a suffix). The
  template itself may already have been deleted.
- `provider` is literally `log` or `array`; `mailer` is either null (legacy
  stamping) or one of those same non-delivering names. Null/unknown provider
  evidence, delivering names, and custom aliases are not guessed safe.
- There are no remaining automation links, live broadcast sources, recipient
  rows, or other foreign-key references. Unknown polymorphic sources refuse
  cleanup; a retained source ID for an already-deleted broadcast is allowed.
- Message/event metadata cannot contradict the transport or recipient
  ownership. Additional recipients must be the same exact synthetic address;
  resend links must stay entirely within the validated owned message set.
  Incoming resend references from unowned messages/events also block cleanup.

Only validated, locked message/event IDs and recorded fixture IDs are deleted,
including the soft-deleted form, without broad User/Workspace model hooks.
The JSON `deleted` result includes `email_messages` and `email_message_events`
counts. The script never deletes campaigns, automations, unrelated messages,
or templates. Any refusal leaves ledger, events, and fixtures unchanged;
cleanup remains idempotent when those owned rows are already absent.

### Send windows during log-only tests

There is **no environment knob that disables the entire send window**.
In the isolated `.env.codex`, these existing flags disable calendar holds:

```dotenv
FORMY_EMAIL_RESPECT_SHABBAT=false
FORMY_EMAIL_RESPECT_HOLIDAYS=false
```

They leave the hardcoded 21:00–08:00 quiet hours in
`FORMY_EMAIL_TIMEZONE` (default `Asia/Jerusalem`) intact. Reload only the local
API configuration/workers after changing the local environment. A process-local
`config(['email.send_window.categories' => []])` fully bypasses the window for a
PHP test process, but does not change separate HTTP workers. The fixture script
does not alter these settings.
