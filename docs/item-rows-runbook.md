# Item rows and repeatable groups runbook

Operational guide for repeatable field groups and the spreadsheet deliveries
they produce. Open this when an alert fires or a customer says rows are
missing. The design lives in the code comments; this is what to *do*.
The durable Sheets sections also cover ordinary one-row connections that
explicitly adopt verified Drive links.

## The one rule

**An append to Google Sheets cannot be taken back.**

A retry after a request that actually landed does not fix anything. It adds a
second set of amounts to a customer's books, and they find out when a total is
wrong rather than when the retry happened — usually weeks later, from their
bookkeeper. So:

- A delivery whose outcome was **never known** is never retried automatically,
  and there is no supported way to retry one by hand. It is reconciled by
  reading the sheet. See [Uncertain delivery](#uncertain-delivery).
- Only `failed_safe` and `blocked` may be resent, and only while the frozen
  answers still exist. `SheetsSubmissionDelivery::requeue()` enforces both; no
  caller can bypass it, including this runbook.
- Legacy appends use `RAW`; version 2 uses typed `AppendCells` values
  (`stringValue` and `numberValue`). Neither uses `USER_ENTERED`, which lets
  Google reinterpret an amount by the sheet's locale. Formula-looking answer
  text remains text, and numeric zero and negative amounts remain numbers.

### Investigating column ownership failures

`column_ownership_changed` is not proof that an owner edited the spreadsheet.
Read column-scoped developer metadata through `developerMetadata.search`;
the spreadsheet and sheet-level metadata arrays do not include those markers.
Google can omit `sheetId: 0` from column locations and first-tab receipts.
The snapshot reader normalizes that default only for a known dimension or
sheet location, never for a spreadsheet-level marker.

Deploy the corrected snapshot reader to API and queue workers before asking
an owner to recreate a connection whose markers are intact. This change only
reads metadata; it neither recreates columns nor retries blocked deliveries.
Keep normal ownership, receipt, destination, and frozen-payload checks for any
separately approved recovery.

### Waiting for Drive files is automatic

`sheets_drive_waiting` is a dependency wait, not a customer verification task.
Formy uploads/checks the files through the saved Drive connection before adding
the spreadsheet rows. Do not ask the owner to verify manually, resubmit the form,
reconnect Google, or change the file source just because this state is shown.
Check the exact Sheets delivery and its linked Drive receipt before diagnosing
an outage: a screenshot can predate a successful delivery.

The integration list refreshes active pending/processing/Drive-waiting Sheets
deliveries every 15 seconds while visible, and stops when work finishes or the
status request fails. **Refresh status** is a GET only, not a resend or receipt
reconciliation. Waiting guidance offers an unsent support draft; unavailable
files also link to the saved Drive connection. Paused and uncertain deliveries
never receive the automatic-wait guidance.

Terminal Drive reporting queues an after-commit wake-up for only the linked
`blocked/sheets_drive_waiting` Sheets deliveries. Frozen receipt/source/account,
form, submission and workspace checks still apply, as do pause, deletion,
suspension and normal delivery safeguards. This does not retry unrelated
blocked/failed deliveries or uncertain appends. The periodic recovery sweep
remains the fallback for missed events and races.

### Event history times

Event history returns `created_at` as an ISO-8601 UTC instant. The UI converts
it to the device's local time (including daylight saving) and names that zone
above the history. The raw UTC instant remains in the technical details.
The legacy `date` field is kept for API compatibility; older responses contain
UTC `YYYY-MM-DD HH:mm` without an offset, so the UI interprets that format as
UTC rather than as local time. Do not shift stored event timestamps to fix a
display offset.

The same instant-parsing rule applies to dashboard dates, submission tables,
cards and detail panels, version/activity histories, signing, bulk sends, and
Morning issuance history. Shared `client/lib/timestamps.js` accepts canonical
offset-bearing timestamps and legacy UTC SQL timestamps, including seconds and
microseconds. It does not interpret a bare calendar date as an event instant.
Invalid/missing timestamps remain unavailable instead of showing the Unix epoch
or today's date.

Keep these distinctions when investigating a report elsewhere in Formy:

- Customer-facing event times use the device timezone. Admin audit,
  subscription and form-record views retain their explicit `Asia/Jerusalem`
  reporting zone, including daylight-saving changes.
- Date-only analytics bucket labels stay on the reported calendar day, even on
  a device west of UTC. ISO bucket starts use the response's reporting timezone,
  including the overview signup chart. Form date/time answers and local scheduling inputs are
  **not** legacy UTC timestamps; do not append `Z` to them.
- PDF submission/signature-evidence stamps include their rendering timezone.
  A server-generated PDF may say UTC while a browser-printed copy uses the
  browser zone; compare the instant, not the clock digits. Missing submission
  timestamps are never replaced by the PDF generation date.

Moderator payment `creation_date` and workspace invitation `valid_until` now
serialize with explicit UTC offsets too. Payment views format those instants in
the backoffice reporting zone rather than printing the API timestamp directly.

### Changing files and shared-tab removal warnings

The saved file and tab remain fixed even while a connection is paused. The
destination section offers **Add a connection to another file**, opening the
existing creation flow in a separate browser tab so unsaved settings remain
intact. This does not pause the original connection, create a connection, or
replay responses. When replacing an active connection, pause it before
activating the new one to avoid sending to both destinations.

The visibility switch takes effect when settings are saved; hiding is not
deletion. Physical removal is a separate, disclosed action with a read-only
eligibility check followed by the existing explicit confirmation.

A `shared_tab` warning names and links only connections in the same workspace
that the current user may manage. Other connections still block removal
without exposing their names or identifiers. Paused connections still count
because they can resume; deleted connections and other known tabs do not.
Keep the columns hidden or review the linked connections. Do not suggest
manual column deletion, pausing as a way around this protection, or removing
columns as a prerequisite for connecting to another file.

## What this feature is

A form field of type **רשימת פריטים** (`repeater`) collects several entries in
one response: three budget lines on one invoice, four participants on one
registration. One person fills the form once.

A Google Sheets connection then chooses, **at connection creation only**, how
that lands:

| Row format | Behaviour |
| --- | --- |
| One row per response (default) | Grouped answers are flattened into the response's own row. Default Formy links retain the legacy path; explicit Drive links use durable first-completion delivery. |
| One row per item | One row per entry, each carrying the whole response's other answers. |

**The row format cannot be changed after the connection is created.** A sheet
whose header signature changes underneath a customer is a corrupted book. To
change format, create a second connection to a different tab.

### Reconnecting a previously used spreadsheet

Deleting a Sheets connection leaves its saved Google file available in the
**existing spreadsheet** picker for the same workspace and Google account,
as long as its source form still exists and setup previously completed.
For files with identical names, paste the desired file's full Google Sheets
address into **Choose by spreadsheet link** and select it. Matching uses the
file ID against the current account/workspace directory, never the filename.
Unknown links do not extend Google access or change a previous selection.
The tab fragment in the link is ignored; item-row setup still creates a fresh
tab. **Open it to check** opens the exact selected file before saving.
Setup failures show a readable explanation with collapsed technical details.
A Google `404` means the file is missing or inaccessible to Formy, not proof
that it was deleted. Do not ask the customer to recreate columns to fix access.
Choosing the file explicitly creates a new connection; it does not restore
the deleted connection or replay its pending, blocked, or failed deliveries.
A stale file ID in a **new spreadsheet** request is still discarded.

For item rows, the new connection always creates a fresh tab inside the chosen
file. Existing tabs and business data remain untouched. Already-configured
connections cannot be retargeted. If Google access has been revoked or the
file itself deleted, selection/setup reports an access error; the directory
does not grant new Google permissions.

Item-row and adopted ordinary connections deliver only the **first completed** response state. A
later edit does not rewrite rows that already exist. Delivery never backfills
history or rewrites historical business cells. The separate, gated
[tracking-column removal](#owner-initiated-tracking-column-removal) action
deletes only the two columns explicitly confirmed by the owner.

### Queued legacy responses after schema changes

Protocol 1 item deliveries also project the immutable schema saved at first
completion; today's schema only maintains live headers. Moving a root amount
into a list does not move its queued values: they still repeat in the original
root column, identified by its historical `retired_id`. New responses use the
new, group-qualified child identity. Renames do not revert live headers, and
owner columns stay blank. The writer does not edit or replay already delivered
rows, and a lost append acknowledgement remains `uncertain`.

When first completion carries a locked archived root, its definition must also
exist in the delivery's frozen `removed_properties`. Both protocols project
that saved value into its original owned column, never into a same-id child.
Active roots take precedence over older archived definitions; unanswered
archives create no columns. Version 2 neither creates missing historical
columns nor renames their headers from archived labels. An archived upload in
a Drive-linked delivery also needs its original verified attachment projection;
missing proof blocks delivery instead of falling back to Formy links.

`legacy_payload_unprojectable` means no response rows were sent: the saved
schema is missing/incompatible, or an original answered column is missing,
ambiguous, or no longer owned. Preserve the payload and investigate the
recorded column identity. An unambiguous recorded header can establish where
an existing legacy-owned historical column moved; a matching title alone
cannot adopt an unrelated column. Restore the known identity before a safe
retry, or export the saved response. Do not fabricate a snapshot from today's
form or latest response, recreate retired headers, or force an uncertain
delivery back into the queue. This repair needs updated delivery workers, not
a new migration or enabling the version 2 gates.

Limits, all in `App\Service\Forms\RepeaterSchema`:

| Limit | Value |
| --- | --- |
| Entries per group (default cap, owner may lower) | 20 |
| Entries per group (hard ceiling) | 100 |
| Child fields per group | 10 |
| Repeated cells per response, all groups summed | 1000 |
| Grouped answers per response | 1 MB |

## Kill switches

Two, for two different problems.

**Stop authoring new groups** — the feature itself is suspect:

```
FORMY_REPEATABLE_GROUPS_ENABLED=false
FEATURE_FLAGS_ENABLED=false
```

Both lines. A `repeatable_groups` account grant from `/admin/lookup`
deliberately beats the deployment flag for the account holding it, so the first
line alone stops everyone *except* the accounts you opened it for.
`FEATURE_FLAGS_ENABLED=false` withdraws every grant at once without deleting
any; setting it back restores them exactly.

This is additive and reversible. It stops new groups being authored. It does
**not** delete groups on saved forms, and forms that already have one keep
working.

**Stop writing to Google** — deliveries are the problem, not the field:

```
FORMY_SHEETS_ITEM_ROW_DELIVERY_SUSPENDED=true
```

This retains work rather than discarding it. Pending deliveries stay `pending`
with their payload intact, the sweep stops dispatching, and resume requests are
refused. Stranded claims are still settled, because a worker that died
mid-append leaves an ambiguity an operator needs to see now, not when the
switch returns. Turning it back off resumes everything on the next sweep, which
runs every five minutes.

This switch also holds ordinary connections adopted into the durable
protocol. Unadopted ordinary Formy-link connections retain their existing
legacy behavior; this is not a global switch for those unrelated senders.

Responses are never lost by either switch. They are always in Formy and always
exportable.

Set them, then redeploy the API **and the queue workers** — delivery happens on
the worker. On Formy Cloud: **Settings → Secrets and variables → Actions →
Variables**, then re-run **Deploy to Production**. Nothing changes until tasks
are replaced.

To stop one connection instead, switch it off in the form's Google Sheets
settings. That parks its responses; switching it back on sends them.

## Deployment ordering

Deliveries are handled by a queued job the workers must already know about.

1. **Migrate.** `create_sheets_submission_deliveries_table` only creates a new
   table. It changes no existing table and no existing column, so the running
   code neither reads nor writes it and the migration is safe to run ahead of
   any deploy.
2. **Deploy the queue workers.** A worker on old code cannot deserialize
   `DeliverSheetsItemRowsJob`; the job lands in `failed_jobs` while the
   delivery stays `pending`. Nothing is lost — the sweep redispatches it once
   workers are current — but the customer waits, and a stack of failed jobs
   during a rollout looks like an incident.
3. **Deploy the API.** Only now can a form get a group and a connection choose
   item rows.

Rolling back reverses it: API first, then workers. Leave the table. It is
additive, and dropping it would destroy the evidence of what was written to
customers' spreadsheets.

If step 2 and step 3 cannot be separated, set
`FORMY_REPEATABLE_GROUPS_ENABLED=false` for the rollout and turn it on once
workers are confirmed current. No group can be authored while it is off, so no
item-mode connection can exist.

### Version 2 and column-removal rollout

These are separate, **false-by-default** gates in `config/sheets.php`:

| Environment variable | Purpose |
| --- | --- |
| `SHEETS_RECEIPTS_ENABLED` | Permit the versioned atomic writer |
| `SHEETS_COMPATIBLE_WORKERS` | Operator acknowledgment that every API, setup job and delivery worker understands version 2 |
| `SHEETS_COLUMN_REMOVAL_ENABLED` | Expose explicit owner-initiated removal after the live acceptance gate |

Enabling the gates does **not** convert any existing connection. Row mode,
hidden-column preferences, destination IDs and historical deliveries stay put
unless the owner explicitly confirms removal. Explicit Drive-link selection
can separately adopt the receipt writer while retaining every column.

1. Apply `2026_09_14_090000_add_sheets_atomic_receipts`. Keep the gates off.
2. Deploy compatible readers, API and workers before permitting versioned
   writes or removal. Drain/replace legacy workers and setup jobs. Do not
   infer compatibility from an API deployment alone.
3. Verify the protocol against a separately authorized, **test-owned** Google
   file, using synthetic responses only. Required evidence includes: one
   atomic typed append plus marker, duplicate explicit-ID atomic rejection,
   lost-acknowledgment recovery without resend, positive-marker confirmation,
   cleanup after durable confirmation, real metadata-character limits, same
   file/tab physical deletion, preserved business/manual cells and formatting,
   missing-marker non-retry, reordered/renamed column ownership, and a
   first completion after conversion. Include Hebrew desktop/mobile
   confirmation and `gid=0` navigation checks.
4. Only after that evidence and compatible-worker verification may the
   deployment enable all three gates. Synthetic SDK/grid tests alone are
   **not** release approval; no production/customer resource is an acceptance
   fixture.

**Rollback:** disable new removals first. Keep a compatible writer for
already-converted connections, or set `SHEETS_RECEIPTS_ENABLED=false` to park
their deliveries. Never change their raw `google_sheets_v2` discriminator back
to `google_sheets`, recreate tracking headers, downgrade queued envelopes, or
drop receipt/migration evidence. The discriminator deliberately makes old
writer/setup queries unable to select a converted destination; current
clients still see `google_sheets`. The migration's `down()` refuses to remove
the evidence while versioned connections exist.

### Additional Drive-link rollout gate

Keep `SHEETS_DRIVE_LINKS_ENABLED=false` until the additional acceptance is
complete. It requires the receipt/worker gates above and both Drive gates:
`GOOGLE_DRIVE_INTEGRATION_ENABLED` and
`GOOGLE_DRIVE_DELIVERY_RECEIPTS_ENABLED`. Column removal is **not** required.

Apply `2026_09_14_100000_create_drive_submission_deliveries_table` and
`2026_09_14_110000_add_sheets_attachment_projection` after the atomic-receipt
migration, before deploying readers and workers supporting attachment
**envelope 3**. Drain old generic notification/setup jobs; a historical
notification without a compatible registered snapshot is deferred, not
reconstructed from today's response. A v2 reader that cannot understand
envelope 3 must refuse it, not emit Formy links.

Required additional evidence: real Google rich-text links with several files
in one cell, actual nested folder links and shared-drive behavior, one upload
reused across three item rows, ordinary-row append, retained and removed
tracking-column layouts, queue ordering/duplicate delivery and worker-loss
recovery, gates disabled before registration and before dispatch, source and
account changes, and an owner save/reload in Hebrew on desktop/mobile.
Local synthetic HTTP/grid tests and mocked browser settings are not live
Google or real queue-transport evidence. No customer resource is a fixture.

Rollback disables new choices and holds adopted deliveries. Receipt
registration still retains ownership for the explicitly bound Drive source
while its processing gates are off. Restore compatible gates to resume the
**same** receipt; do not run a generic upload, select a newer response,
downgrade the connection, or delete immutable evidence.

### Local PostgreSQL and Laravel worker evidence

The locally testable concurrency/worker checks use a new disposable database
inside the explicitly selected worktree container. They do not reset, migrate,
seed, or drop the running development database:

```bash
/opt/homebrew/opt/php@8.3/bin/php -d memory_limit=-1 \
  scripts/test-sheets-postgres.php \
  --container=opnform-codex-2196-db-1 --port=22196
```

The launcher reuses `test-drive-postgres.php`'s container/root/loopback checks,
private environment handling, name/OID/owner/random-marker verification,
isolated application caches, and exact cleanup. Its database names therefore
retain the `formy_drive_test_...` prefix; it does **not** rerun the Drive
concurrency suite. Without launcher ownership, the six Sheets cases skip before
Laravel boots.

This is actual Laravel `queue:work` execution: production jobs are serialized
into a PostgreSQL-backed database queue, reserved, deserialized and executed by
separate PHP processes. Queue lifecycle events and PostgreSQL lock waits are
observed. Only test-namespaced queue/failed-job/oracle tables are added to the
fresh database. Google uses the existing Sheets grid and Drive transport fakes;
the grid persists on an independent PostgreSQL connection so a worker's death
cannot roll back an already simulated remote commit. Native HTTP/socket
functions and external URL stream wrappers are disabled, unexpected HTTP
requests fail closed, and mail/notifications remain faked.

| Scenario | Observed invariant |
| --- | --- |
| Three duplicate serialized jobs contending on an actual PostgreSQL lock | One delivery claim, one receipt and one three-row append. |
| SIGKILL after preparation, before send permission | Expired queue redelivery does not settle the old claim; recovery rejects the unsent reservation before a fresh job appends once. |
| SIGKILL after a simulated atomic remote commit | Recovery marks uncertainty, then confirms the exact marker read-only without another append. |
| SIGKILL after send permission, without an observed remote commit | An absent marker does not permit requeue or reappend. |
| Confirmation and marker cleanup while the original worker remains alive | A duplicate job and the original worker's late ambiguous result cannot regain send permission or overwrite success. |
| Envelope 3 registered with the Drive receipt gate off | No Sheets claim or transport call while disabled/waiting; real Drive jobs verify one synthetic upload, then the same pinned receipt supplies one ordinary-row append. |

On 2026-09-14, PostgreSQL **16.14** / PHP **8.3.30** passed both fresh-database
runs. The instrumented run passed **6 cases / 544 assertions**, recording
**30 test participant subprocesses**, **18 Laravel queue workers**, **15 normal
worker stops**, **3 SIGKILLs**, **14 processed jobs**, and **3 expected
max-attempt failures**. Six synthetic append attempts produced five simulated
commits; the remaining attempt is the deliberately unobserved ambiguous send.
The initial run passed 6 cases / 555 assertions. Assertion counts include
readiness polling and can vary; the scenario and send counts are fixed.
Both test databases were identity-verified before removal and confirmed absent.

**Boundary:** queue reservation/claim timestamps are aged synthetically instead
of waiting for production timeouts. SIGKILL and Laravel's database-queue
redelivery/failure handling are real; the full 240-second timeout and other
deployment brokers (Redis/SQS), worker orchestration and visibility settings
are not proven here. Google atomicity, metadata limits, permissions, shared
drives and rich-text rendering still require separately authorized live
test-account evidence. No production flags or customer configuration are
enabled by this launcher, and these results are not deployment approval.

## Owner-initiated tracking-column removal

In the connection settings, **עמודות בגיליון** distinguishes:

- **Shown:** tracking columns exist and are visible.
- **Hidden:** `show_technical_columns=false` hides the existing columns.
  It does not delete them, and showing them again is still supported.
- **Removed:** the owner separately confirms
  **הסרת מזהה התגובה ומספר הפריט**. Formy physically deletes those two columns
  from the **existing file and existing tab**, and delivery switches to
  column-independent receipts. The visibility switch disappears instead of
  pretending it can unhide nonexistent columns. The preview stays free of
  those columns, even if an old visibility preference was `true`.

The confirmation names the actual file, tab, column titles and letters and
requires acknowledgment that deleting columns shifts references and can
break formulas or external reports. Business columns, manual columns,
historical responses and their formatting are not rewritten. The destination
action **פתיחת הגיליון** remains visible on mobile and desktop when its saved
URL is available, including tab ID zero; provisioning and access failures
remain visible rather than being presented as a completed connection.

Removal is a recoverable migration, not a generic settings save:

1. A read-only preflight verifies the saved destination, column ownership,
   tracking values/counts and metadata capacity. It requires an unprotected
   plain-grid tab, no Google Table, no other Formy connection sharing the
   tab, and at most 20,000 allocated grid rows. It does not repair missing
   headers.
2. The durable migration fence stops delivery claims/requeues before any
   mutation. First completions on an active connection are still registered
   with frozen answers/schema while delivery waits.
3. `DeleteDimension` operations and any needed column-ownership metadata plus one
   sheet-level migration marker are in **one atomic `batchUpdate`**. The
   one-shot sender permission is durably consumed before HTTP.
   Already-owned business and historical columns retain their existing
   permanent markers. Tracking-column reservations become retired only
   after definitive migration proof; no duplicate ownership is allocated.
4. Formy verifies the marker and target structure read-only before activating
   the new layout. Only provably unsent pending/blocked/failed-safe snapshots
   receive a compatible envelope projection; no completed, edited or
   historical response is replayed.
5. After an ambiguous result, **בדיקה חוזרת של ההסרה** checks only; it never
   repeats deletion. A missing marker is not proof that the original request
   cannot still arrive. Detected collaborator edits leave the connection in
   review, not “completed.”

A deferred migration can be cancelled safely before possible mutation, or
explicitly preflighted and confirmed again after its cause is fixed.
Cancellation restores the old protocol without rewriting answers. A sending,
uncertain or review migration cannot be cancelled or resent. Column reads
reduce collaborator races but are not a universal Google compare-and-swap:
avoid concurrent tab edits during removal.

**Legacy uncertainty deliberately defers conversion.** Seeing `R-<id>` rows
does not prove an old sender is closed, because old SDKs could retry writes.
Read-only review preserves that evidence; it does not mark the delivery safe
to resend or remove its tracking columns. Old queued envelopes without a
frozen schema also defer rather than borrowing today's schema. The useful
self-service exit is to cancel removal and retain the existing layout.

## Atomic receipt protocol

Each version 2 response uses one typed `AppendCells` plus one sheet-level
`createDeveloperMetadata` request in a single atomic batch. New owned columns,
when needed, are included in that batch too. Column ownership is durable
dimension metadata, not a title match: manual rename/reorder is preserved,
and a field moved into a child scope receives a new column identity rather
than reusing its historical top-level column.

- Explicit positive int32 `metadataId` values are reserved uniquely per
  spreadsheet. A create-ID collision rejects the whole batch; there is no
  append fallback or separate “append, then mark” call.
- The delivery claim and receipt `reserved → sending` compare-and-swap,
  plus a connection fence held from preparation through confirmation,
  authorize one sender. The fence never expires into permission to resend.
- GoogleOAuthClient's inherited three SDK retries are disabled for **all**
  Sheets adapters. HTTP redirects are also disabled and rejected as
  unconfirmed, because the SDK can otherwise decode a 3xx as success.
  Transport timeouts, 5xx, lost acknowledgments and a crash after possible
  dispatch remain ambiguous. Neither SDK, queue nor UI retries them.
- Marker keys are `f2d` (delivery/layout), `f2m` (migration) and `f2c`
  (permanent column ownership). Values are opaque, not answers. The database
  retains protocol, destination, generation, request hash, projection and
  counts after answer-payload purge.
- Quotas count **characters**, not bytes: 30,000 per sheet, with a separate
  spreadsheet-level allowance that cannot subsidize a full sheet. Local
  outstanding reservations count too. At most 100 outstanding commit
  markers per tab are permitted.
- The recovery sweep cleans at most **25** committed markers per pass,
  only with durable sender/commit evidence and a succeeded delivery or
  completed migration where applicable. It never deletes an ambiguous marker
  or column-ownership metadata. A separate indexed `cleanup_checked_at`
  rotates at most 25 candidates: never-examined first, then least recently
  checked and ID. Skipped connections and failed cleanup attempts advance
  only this cursor, not business/retention timestamps or sender evidence.
  A lost cleanup acknowledgment is checked read-only on a later scan; the
  reserved ID and durable evidence remain. Dry-runs do not rotate cleanup.
  Apply `2026_09_14_210000_add_sheets_receipt_cleanup_scan_cursor` before
  deploying the updated cleanup worker; no existing migration is changed.

An abandoned version 2 preparation that is provably **unsent** can have its
claim revoked under the same connection lock and be safely requeued with its
payload intact. A consumed send permission cannot. Read-only owner recheck
can also revoke an unsent layout preparation, but cannot resend a possibly
applied layout update.

## Verified Drive-link delivery

Owner settings are `data.attachment_link_mode` (`formy`, `drive_file`, or
`drive_folder`) and `data.drive_integration_id`. The owner-only read endpoint
`GET /open/forms/{form}/integrations/google-sheets/link-options` reports
capability and active same-form source context without contacting Google.
Cross-form/workspace bindings are rejected.

At first completion, Drive registers before Sheets in the submission
transaction. `SheetsAttachmentLinks::snapshot()` resolves the **exact**
`DriveDeliveryRegistrar::findForSnapshot()` match using original processed
answers, before URL formatting. It freezes the chosen mode, source
integration/account, Drive delivery ID, answer hash, schema, and stored-file
identities/positions in envelope 3. Settings edits never select “latest”
Drive receipts for that envelope.

`SheetsAttachmentProjection::prepare()` runs **before a sender claim or sheet
reservation**. Its DB-only resolver waits for a complete verified outcome.
Files must match both their frozen storage-identity keys and original answer
indexes. External URLs/data URIs are not claimed as uploads. Empty optional
fields need no Drive job, while deployment gates still hold opted-in work.
The complete link projection is persisted once; retries cannot substitute a
new folder or upload. Missing/partial/skipped outcomes do not become success.
The recovery sweep also records a dependency that changes from waiting to
unavailable, rather than leaving the owner looking at a permanent “waiting”
state. It queues once per state change, not once per poll. Waiting and
deployment-held snapshots are excluded from routine payload expiry; other
stale payloads are cleared only if their ledger state and last-update timestamp are unchanged,
so a retention sweep cannot erase a worker's newly resumed snapshot.

`SheetsLinkCell` writes typed `stringValue` plus `textFormatRuns`, with
UTF-16 offsets and explicit separator resets, in the same atomic append and
marker batch. There are no formulas or `USER_ENTERED` values. Multiple file
links remain individually clickable in source order. Folder mode deduplicates
only verified containing folders; mixed external URLs stay in place. Repeated
rows share these verified links without additional uploads. Numeric values,
blank cells and manual columns keep their positions.

The writer rechecks capability and source/account binding immediately before
consuming send permission. Once append might have happened, only positive
receipt proof can confirm it—never a second append or URL patch. A succeeded
delivery purges its attachment projection with its answer payload, including
confirmation while the sender is still in flight. Structural receipt and
sender evidence survive payload retention for later read-only confirmation.

Changing the owner setting affects future first completions only. A missing
exact receipt, source mismatch, expired snapshot or filtered historical
upload cannot be repaired by editing the response or reuploading through
Sheets. Restore a recoverable original Drive receipt using its own recovery
path, then let the Sheets sweep check it. Otherwise retain the response in
Formy and surface the unresolved state; never silently switch its URLs.

## Diagnostics

```
php artisan sheets:delivery-status                 # last 7 days, counts and causes
php artisan sheets:delivery-status --days=1 --stuck # what a human has to act on
php artisan sheets:delivery-status --workspace=123
php artisan sheets:delivery-status --integration=456
```

Safe on a shared screen: it reports ids, states, causes, row counts and the
response reference. It never prints an answer, a field name, an amount or a
filename. It always exits 0 — a customer's revoked Google token must not make
the scheduler treat a report as a failed command.

For legacy destinations, the reference (`R-<id>`) links a delivery to rows in
the owner's sheet. Converted destinations no longer contain that column:
use the connection's read-only delivery recheck, backed by its durable
metadata receipt, rather than telling an owner to search for a removed value.

## Alerts and what they mean

| Notification | Meaning | Throttle |
| --- | --- | --- |
| `SheetsRowsUncertainNotification` | We do not know whether rows landed | Once per delivery, 14 days |
| `SheetsDeliveryFailingNotification` | The connection is refusing writes | Once per connection *and cause*, daily |

Uncertain is alerted **per row and never collapsed**: each one is a separate
set of amounts that may or may not be in the sheet, and folding three into one
email is how the third is forgotten. Failing is the opposite — a revoked token
fails identically on every response, so per-row mail during one outage would
send an alert per invoice.

Self-healing causes (`destination_not_ready`, `network_unreachable`) are never
emailed. They clear on the next sweep with nobody doing anything, and mailing
about them is how a product teaches people to filter its mail.

## Delivery states

| State | Meaning | Retryable |
| --- | --- | --- |
| `pending` | Registered, waiting for a worker | — |
| `processing` | A worker holds the claim | — |
| `succeeded` | Rows confirmed by Google | — |
| `blocked` | Refused before writing; a condition must clear | Yes |
| `failed_safe` | Refused before writing; evidence nothing landed | Yes |
| `uncertain` | **Rows may or may not exist** | **Never** |
| `skipped` | Nothing to write | — |
| `cancelled` | The connection or form is gone | — |

## Causes

**Blocked** — waiting on something:

| Code | What happened | Fix |
| --- | --- | --- |
| `connection_paused` | Owner switched the connection off | They switch it on; parked rows are sent |
| `google_disconnected` | The Google account is no longer connected (401) | Reconnect it in the form's Google Sheets settings |
| `google_permission_denied` | Account connected, no edit access to this file (403) | Restore edit access in the file's sharing settings |
| `destination_missing` | Spreadsheet or tab not found (404) | Recreate or reconnect; see [Deleted destination](#deleted-destination) |
| `google_rate_limited` | Google is throttling (429) | Wait; it clears |
| `destination_not_ready` | Provisioning job has not finished | Nothing — the sweep retries |
| `column_migration_pending` | Removal has fenced this destination | Recheck the removal, or cancel only if still safely deferred |
| `sheets_protocol_unavailable` | Compatible writer is disabled/unavailable | Restore a compatible deployment; never use a legacy append |
| `sheets_sender_busy` | Another preparation or ambiguous write owns the connection | Read-only recheck; never expire the fence into a resend |
| `metadata_capacity` | Character or outstanding-marker limit reached | Confirm outstanding receipts and let bounded cleanup run |
| `column_ownership_changed` | An owned column's metadata is missing/ambiguous | Review the tab; never guess by header title |
| `technical_columns_missing` | A legacy tracking header was deleted or renamed ambiguously | Review the original layout; Formy does not recreate it |
| `sheets_drive_waiting` | Exact Drive receipt is not fully verified yet | Let Drive finish; the Sheets sweep checks DB-only evidence without taking a sender |
| `sheets_drive_disabled` | A required deployment/worker capability is off | Restore compatible gates; never use a legacy fallback |
| `sheets_drive_source_required` / `sheets_drive_source_unavailable` | The pinned same-form source is missing or unavailable | Restore the original source; choose a valid source for future responses |
| `sheets_drive_account_changed` | The source's Google account no longer matches the snapshot | Restore the original account; changing settings cannot redirect old work |
| `sheets_drive_files_unavailable` | Drive skipped, failed, partially uploaded or could not verify the required files | Check Drive conditions/history and recover the original receipt when possible |
| `sheets_drive_receipt_missing` / `sheets_drive_receipt_mismatch` | Exact receipt or file identities/positions do not match | Review durable evidence; never substitute by filename, folder or latest response |
| `sheets_drive_projection_invalid` | The frozen attachment envelope/projection is incompatible | Restore a compatible reader; do not rebuild from today's answers |

**Failed safe** — nothing was written:

| Code | What happened |
| --- | --- |
| `rejected_by_google` | Google refused the request outright (400). Most often the spreadsheet hit a limit of its own, such as its maximum cell count |
| `network_unreachable` | DNS failure, refused connection or TLS failure. The request never left |

**Uncertain** — the outcome is unknown:

| Code | What happened |
| --- | --- |
| `google_unavailable` | A 5xx. The write may have been applied and the acknowledgement lost |
| `no_response_from_google` | A timeout. Same ambiguity |
| `job_failed` | The job threw after the request may have gone out |
| `worker_lost` | The worker died holding the claim |
| `worker_abandoned` | The sweep found a claim whose worker never returned |
| `receipt_unconfirmed` | A version 2 batch may have committed; only positive receipt proof can confirm it |

**Cancelled** — nothing to do: `connection_removed`, `form_removed`,
`connection_unreadable`, `connection_changed`.

## Safe retry

When the cause was cleared outside anything Formy can observe — access restored
on Google's side, a tab recreated, a quota lifted:

```
php artisan sheets:retry-deliveries --integration=456 --dry-run
php artisan sheets:retry-deliveries --integration=456
```

`--integration` is mandatory. Retrying every connection at once would resend
rows whose cause nobody fixed.

This cannot resend an uncertain delivery, and it cannot resend one whose frozen
answers passed retention. It reports the latter count so a resend that did
nothing does not look like a bug.

The owner's own version of this is switching the connection off and back on in
the form's Google Sheets settings. Prefer telling them that: it needs no
operator, and it is the instruction the failure email already gives.

## Uncertain delivery

The rows may already be in the customer's sheet. **Do not resend. Do not offer
to resend.**

For a **version 2** connection, use its **read-only delivery recheck** in
Google Sheets settings. An exact marker match can confirm success even after
the frozen answers were purged. Missing or mismatched metadata leaves the
delivery uncertain and the sender fence intact. The action does not append,
change headers or clean markers.

For a **legacy** connection, the tracking columns still exist:

1. Get the reference from `sheets:delivery-status --stuck` (`R-<id>`).
2. The owner searches their sheet for that reference. The alert email already
   told them to, and how many rows to expect.
3. If the rows are there, nothing is needed. Mark nothing; the record stays
   `uncertain` and is informational.
4. If they are missing, the owner adds them from the response in Formy, or
   exports and pastes. Export the single response rather than re-sending.

A second copy of the same amounts is harder to find than a missing one. That
asymmetry is why this path is manual.

## Stalled queue or scheduler

Symptom: `pending` count climbing, `succeeded` flat.

1. `php artisan sheets:delivery-status --days=1` — confirm the shape.
2. Check `FORMY_SHEETS_ITEM_ROW_DELIVERY_SUSPENDED`. A suspension looks exactly
   like a stall, and the status command says `suspended` at the top precisely
   so nobody debugs a switch.
3. Check the queue worker is alive and consuming.
4. Check the scheduler runs `sheets:recover-deliveries`. It runs every five
   minutes, `withoutOverlapping()`, and is monitored. It redispatches pending
   deliveries whose job never reached the queue, so a worker restart that
   dropped jobs recovers on its own within minutes.
5. Deliveries are not lost by a stall. The payload is stored; the sweep finds
   them.

`sheets:recover-deliveries --dry-run` reports what it would do without writing.

Automatic eligibility scans rotate durably: Sheets examines at most 200
self-healing candidates per pass; Drive examines its configured blocked-row
batch (100 by default). Both ledgers have an indexed `recovery_checked_at`.
Never-examined rows come first explicitly on all supported databases, then the
least recently examined timestamp and delivery ID. Examining an ineligible row
advances only this scan cursor, so a full batch of deleted connections or expired
snapshots cannot permanently hide later recoverable work.

Eligibility, claim fences, retry limits and payload retention are unchanged.
Cursor writes bypass Eloquent's automatic `updated_at`; they do not change
claims, business timestamps or `next_attempt_at`. Dry-runs do not rotate the
scan, and explicit per-connection Sheets recovery retains its existing order.
Apply `2026_09_14_200000_add_delivery_recovery_scan_cursors` before deploying the
updated recovery workers. The migration adds nullable bookkeeping columns and
indexes only; it does not rewrite delivery payloads or enable any gate.

## Deleted destination

The spreadsheet or the tab is gone (`destination_missing`).

Formy will not improvise a new destination. The row format and the header
signature are the contract, and writing a customer's amounts into a file they
did not choose is worse than not writing them.

1. The owner recreates the file or picks a new one in the form's Google Sheets
   settings.
2. The new destination gets a fresh header. Historical rows are not backfilled
   — nothing here rewrites history.
3. Waiting rows are sent when they switch the connection off and on.
4. Rows past retention cannot be sent. Export instead.

## Export limits

Export is the correction path for everything above, and the answer to "can I
get the rows another way".

- **CSV and Excel** honour the row mode: item rows on request, one row per
  response otherwise. This is the supported way to produce item rows outside
  Google.
- **JSON, PDF and ZIP** stay record-level. A grouped answer is a list inside
  the record; it is not flattened. This is deliberate — a PDF of a response is
  a document, not a spreadsheet. Within that document, the PDF preview and
  export render grouped answers as numbered tables, including archived child
  values and the configured total. Blank printable forms show writing rows;
  unanswered submissions show the no-answer marker instead.
- Export always works. It does not depend on Google, on the connection state,
  or on either kill switch.
- Export reads the response, not the delivery payload, so it is unaffected by
  payload retention.

## Data retention

Frozen answers (`payload`) are what let a delivery be resent without
re-deriving values from a response that may have changed since. They are
cleared:

- immediately on outcomes that release them, and
- otherwise by `sheets:recover-deliveries` after **14 days**
  (`--payload-days`).

After that the delivery record keeps only ids, state, cause, counts and the
reference, plus versioned destination/receipt evidence where applicable.
Receipt reservations retain their answer-free schema projection and request
hash after payload purge and remote marker cleanup. They carry no answers.

**A delivery past retention can never be resent.** That is a deliberate trade:
a stale resend writes numbers the respondent already corrected.

## Customer data deletion

A deletion request must clear the frozen answers, not just the response.

1. Delete the responses as normal. Deliveries cascade with the integration and
   the form.
2. For a targeted case, `clearPayload()` on the affected deliveries removes the
   frozen answers while keeping the operational record.
3. Nothing in Formy can remove rows already in the customer's own Google
   spreadsheet. Tell them plainly: that file is theirs, and it is the only
   place a copy remains.
4. Telemetry and logs carry no answers by construction — the sanitizer
   allow-lists scalars, truncates strings and drops arrays wholesale — so there
   is nothing to purge there.

## Escalating

Include: the delivery id, the reference, the state, the cause, the connection
id, and the output of `sheets:delivery-status --stuck`.

Do **not** include: answers, amounts, supplier names, budget codes, filenames,
the customer's spreadsheet, or a screenshot of it.

Added 2026-09-06.
