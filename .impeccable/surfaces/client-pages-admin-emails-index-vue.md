---
version: 1
slug: "client-pages-admin-emails-index-vue"
primary_target: "client/pages/admin/emails/index.vue"
related_targets: ["client/pages/admin/emails/broadcasts/[uuid].vue","client/pages/admin/emails/broadcasts/index.vue","client/components/backoffice/emails/AudienceBuilder.vue","client/pages/admin/emails/segments/[uuid].vue"]
---

# Admin email operations

Mode: Operate. Technical administrators target groups, prepare mail, control
sending, and investigate delivery. Extend the established Formy admin world.
Build path: code-led, with no approved comp or planned shipping raster assets.
The user explicitly delegated implementation decisions; no new approval is
implied by this unattended direction selection.

## Direction contract

THESIS: A master/detail email operations desk, not a passive wall of delivery
statistics. Audience selection and accountable sending sit beside investigation.

OWN-WORLD: Keep Rubik, Hebrew/RTL, white and cool-neutral working surfaces, blue
primary actions, restrained semantic status colors, and existing Nuxt controls.
The use scene is an administrator working in a normally lit office, reading
addresses and delivery evidence; inherit the product's light working canvas.

STORY: Choose a concrete cohort, refine its criteria, inspect the actual audience
and exclusions, prepare and test the content, then review before sending or
scheduling. Follow real recipient outcomes without confusing acceptance with
delivery, or matched accounts with eligible recipients.

FIRST VIEWPORT: A compact section header and visible new-email action. A dense
delivery strip and searchable ledger form the main workspace; an action rail
exposes targeting shortcuts and current campaign work. On phones, the rail
becomes a compact action/disclosure row rather than pushing evidence below a
stack of cards. The signature interaction is a saved-campaign review that binds
content, recipient scope and delivery settings before a consequential action.
Inspection keeps its place; motion communicates state rather than arrival.
On phones, delivery metrics open on demand so the first message rows are not
pushed out by summary statistics. Holds and failed reads remain visible.

FORM: Assigned candidate 4, master/detail operations desk, seed e3228c05,
surface/operate. Ranked structures: workflow launchpad (1), campaign inbox (2),
audience-first home (3), master/detail operations desk (4), health-first incident
queue (5), full-page preparation pipeline (6), scheduled-work outbox (7).
The dealt hand was 4, 5, 7. Execute its lead within the incumbent identity.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Required behavior

- Preserve ledger, templates, automations, broadcasts, saved audiences,
  suppressions, user journeys, and existing admin-only authorization.
- Expose useful product-activity cohorts, including no created forms, with exact
  server-defined semantics and editable criteria.
- Preview is read-only. Saving is not sending. A failed, stale, or unknown
  audience cannot masquerade as an approved target set.
- Retain consent, suppression, blocked-account, rate, send-window, duplicate and
  deliverability protections. Testing must not enroll the campaign audience.
- Surface initial failures and retained-but-stale reads with recovery; preserve
  unsaved edits, keyboard context, and named action targets.
- Develop and verify against isolated loopback data and non-delivering mail
  transports. No production messages are sent by this implementation task.

## Hook classification

`BackofficeTabs.vue` retains the incumbent active tab's bottom underline and
rounded top focus treatment. The border-accent finding is an intentional
navigation state, not a colored card accent; no hook suppression was added.

## Implementation evidence

The saved-campaign review now binds effective sender/reply-to, exact criteria,
saved rendered content, batch size and timing to a server fingerprint. Unknown
metadata cannot enable approval. Recipient outcomes distinguish accepted,
confirmed delivery, skipped, failed and uncertain results; uncertain recipients
are never retried automatically. This extends the existing dispatcher and its
consent, suppression, send-window and reputation controls.

The isolated production build exercised 26 maintained email browser workflows
and one batched capture scenario using real local API records and the
non-delivering log transport.
The first desktop/mobile inspection identified an unanchored visually hidden
native select causing 2px RTL overflow, incorrect desktop filter auto-placement,
cropped mobile status cells, and oversized modal headings. These were addressed
in one correction batch, together with the phone summary disclosure.

The independent finish review requested five material safety and recovery
corrections, not a replacement visual direction. The frontend corrections
keep one campaign deletion dialog, retain an inspectable test result and its
attempted address, require acknowledgement before repeating an uncertain test,
and expose failed targeting reads outside the collapsed phone disclosure.
The unknown-result regression caught inherited mutation retries; all
email-producing client actions now explicitly disable automatic retries.
The corrected browser run passed all 27 scenarios. The final client check passed
447 tests across 23 files, plus lint and a production build.
The backend corrections atomically pause newly recovered uncertainty before
further claims, preserve explicit reviewed resumption, and reconcile progress
and runnable remaining counts. Six new regressions failed before the fixes and
passed afterward; the backend owner reported 199 tests / 1,288 assertions
passing across the affected campaign, delivery and fixture suites.
After those backend edits, the five affected real-browser send, outcome,
stale-review, scheduling and resumption workflows passed again. The earlier
27-scenario capture run predates that backend-only correction.

`email-test-uncertain-mobile.png` and
`email-test-request-unknown-mobile.png` show controlled client-response
regressions, not actual provider uncertainty. The exact-message link points to a
real isolated log-transport test message. `email-rail-errors-mobile.png` likewise
shows injected read failures and verified recovery. The original 14 desktop,
phone, detail, approval and light-policy captures were refreshed together.

The incumbent application uses a light-only design system. The supplemental
`emails-light-policy.png` shows that policy under a saved dark preference; it is
not evidence of a newly introduced dark theme. Third-party browser requests are
blocked during local verification, including the seeded account's remote avatar.
No shipping raster assets were produced or replaced.

## Finish handoffs

The independent reviewer marked all five material findings resolved and returned
`ship` for that bounded fix list, with no remaining material fix-batch
regressions. This is not a claim of universal flawlessness.

The documenter merged only observed email scope, portal color ownership,
compact-shell reuse and the existing light-only policy into `DESIGN.md` and its
sidecar. Incumbent tokens, component examples, named rules and north star were
preserved; schema, references, source bindings and narrative parity were checked.
No further UI changes or captures were made.

Guarded cleanup removed the seven owned synthetic users and their related
fixtures, including 34 log-only messages and events. A repeated cleanup reported
zero remaining owned rows; the immutable manifest was retained. The local API
was restored with Shabbat/holiday protection and the normal 21:00-08:00 window.
Implementation and review were local-only and sent no production mail.
Publishing and deployment are separate release actions.
