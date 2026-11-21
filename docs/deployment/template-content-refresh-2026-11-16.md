# Template content refresh 2026-11-16 (D6): deploy runbook

## Bounded persisted-claims followup (2026-11-21)

The followup is based on released tree `89570abbcb73535fdc343e08e32bbacea3a9e205`.
Only the release orchestrator may release it. It adds
`2026_11_21_050000_apply_template_claims_refresh`, using the existing command and
snapshot table, with no configuration, schema, customer form, submission,
signature, PDF or email changes. It writes exactly five source columns:
car-sale (id 6) description; employment (id 11) description and its complete
12-question array (only answer index 4 changes); rental (id 36) description and
its complete 16-question array (only answer index 1 changes). Client fallback
and persisted copy intentionally differ; do not synchronize their whole bodies.
The three client files change only the approved copy, not `last_reviewed`.

The new file `content-refresh-2026-11-21.json` binds each entry to its slug and
production id before even treating it as unchanged. Existing creator and seed
timestamp guards remain. A full after match is unchanged; otherwise every
`expected_before` hash must match before any column is written. A partial-after
row skips in full. Identity, creator, seed and before guards are checked again
under the write lock. A mismatch logs only slug, column and 12-character hash
prefixes (or expected/found ids), writes no snapshot, and does not prevent other
entries from applying. Skips retain command exit status zero and are logged
line by line by the migration. Invalid payloads fail the migration.

`ApplyTemplateContentCommand::contentHash()` is the authoritative hash routine:
SHA-256 of raw string bytes, or the existing recursively key-sorted canonical
JSON encoding for JSON columns. Whitespace/key order in JSON do not count;
string whitespace does. SQL NULL never matches a guard. Legacy refresh entries
have only `slug` and `columns`; all historical refresh files are tested against
the strict entry-key allowlist (`slug`, `columns`, `id`, `expected_before`).
`id` and `expected_before` must both be present or both be absent.
Hash guards must cover exactly the written columns and contain lowercase
64-character hexadecimal hashes.

Before derivation (full hashes are pinned in the new payload and test fixture):

| Slug | Column | Source | SHA-256 |
| --- | --- | --- | --- |
| car-sale-agreement-form-template | description | 2026-10-14 hotfix | `769255fd9fb3a51a82eabc0988c6999280941bdd1dfecb4ca870cc555d9ab08b` |
| employment-agreement-form-template | description | historical public API capture; approved seed exception | `ca2478c7e36dfc939e68f27180860f0d66fb0f8e948021f4f22757cdc3ef9565` |
| employment-agreement-form-template | questions | same API capture, full array | `05812da896d162946d9114fd68c40e8abfcd93ac2eb3b775e1344d55ad292c71` |
| rental-agreement-form-template | description | 2026-10-16 refresh | `bd4108a80ad9b68676a06a8d359afe63b0f1d60efc6e0d080fb887a68fbe9d47` |
| rental-agreement-form-template | questions | same refresh, full array | `e8a4ca0c0d39ecb5ed057152c09064c015aff0971fac68592740c2a6bc6c32e7` |

Fresh public GETs on 2026-11-21 at 13:25:27-28 UTC returned HTTP 200 and
`X-Cache: Miss from cloudfront` for all three. The command's hash routine
confirmed all five current public API columns match these before hashes.
Response body SHA-256 values, in car-sale/employment/rental order:
`0bd0c136591af74caa0293a2ed6c03c22fa1e71177dfb3c32b684be1f46a2e32`,
`541b7132871542ee618813a4796589de7fc14e44cbc0f30537622c0415cca480`,
`05cc825a914286ba1854457a3c5dfe44e67741337cb8e0fa8bee5e8db2515d1e`.
Only public `/api/templates/<slug>` GETs were used; no production DB or task
execution was used.

Scanning name, short description, description, questions and structure of all
three post-refresh records for `תיפסל`, `לפי חוק חתימה אלקטרונית`, `חותמת זמן`,
`מסלול תיעוד`, `תעודת השלמ`, `קביל`, `מאושרת` finds exactly six occurrences:
car-sale description has one `קביל` in the explicit no-guarantee qualification
and one `מאושרת` denying certified-signature status; rental description and
question index 1 each have the same two legitimate negative qualifications.
All six are retained deliberately. Employment has no matches; no other column
has a match. This is not a legal certification or a fresh legal-source review.

The targeted tests parse all three after descriptions and car-sale/rental before
descriptions with the production HTML5 parser, reject parser errors, comments,
unsafe elements/attributes/URLs, and preserve anchors without purifying whole
descriptions. All written FAQ answers must equal default `Purify::clean()` and
have only plain trimmed `question` plus `answer`. Actual client resolution uses
`resolveTemplateDetail`, `templatePageTransform` and `applyTemplatePageOverride`
for API and fallback routes, with retired claims/toggle copy absent.
The fresh replay test explicitly migrates all paths except this migration,
snapshots the whole templates table, and derives identity skips from runtime
ids rather than assuming production ids. Production ids must never be changed
to make fresh CI apply: employment/rental currently seed as 27/71, not 11/36.
The separate positive fixture rekeys only the isolated test database.

### Rollback of the followup

Local migration `down()` is reversible using the existing snapshots. It restores
only fields actually written, never timestamps, and requires the bound id/slug
and **all** after columns still to match. An edited row is skipped and logged.
Earlier refresh rollbacks cannot overwrite this followup's values.

Production rollback is a **new reviewed forward release**, not a production
`migrate:rollback`, command invocation, DB edit, or RunTask. Prepare a new file
swapping this file's before/after columns, guarded by all current after hashes,
and a new migration reviewed and released by the orchestrator. The unwired
`api/tests/fixtures/template-claims-forward-rollback.json` demonstrates this
shape and is tested for clean-row restoration and edited-row skips; it is not
referenced by any deploy migration. A production reversal requires a fresh
review and the normal release gates.

D6 takes out of the API's template records the claims their pages no longer make. It works on two kinds of record:

- **The upstream records.** The API passes on 84 English records from OpnForm's catalog, which no refresh can write (`TemplateController::show` and `index`). Read from production on 2026-11-15 after R9, 60 of them offered a Zapier integration as a feature of the product ("webhook or Zapier integration" and two variants, 105 times), while Formy's Zapier app is off outside a short pilot list (`api/config/services.php:244-264`). Nine records, four of them outside the 60, made other claims: eight offered analytics (Basic and up, `api/config/plans.php:377`) or file uploads (Lite and up, `:264`) with no plan named, or payment in the form (a Stripe connection, a payment gateway, taking payments, or selling tickets or collecting donations online), though no plan can take a payment in a form today, and legal-petition said its template meets legal standards. The API now edits those lines out as it serves each record, and once per catalog refresh it reads the records against the edits and reports what no longer matches to Sentry.
- **Nine database rows.** Five still made a claim their pages no longer make: appointment-request and graduation-rsvp-guest-registration offered the same Zapier integration in their English descriptions; personal-trainer-agreement said a form can also take the payment; work-log's form said its photos and signature depend on the plan, where only photos do (Lite and up); and political-petition's description had a dash and a comma together. Four differ from their pages or content files with no claim: rental-extension-addendum's row is older than its page, freelance-service-agreement's lacks two things its content file has, the link to the subcontractor agreement and the words "בתבנית הזו", and its page shows the row's description, and gym-health-declaration's and mortgage-pre-approval-application's forms drifted from their content files.

D6 writes the rows with D1's command, guards and deploy path. [The D1 runbook](template-content-hotfix-2026-10-14.md) describes them: the command, what happens during the deploy, the `skip` lines and why production has no shell. [The D5 runbook](template-content-refresh-2026-11-15.md) is the model for this one, which covers only what differs. The decision log is the D6 section of [B8.2's log](../seo/decision-log/2026-11-15-other-plan-gates-named.md#d6-template-rows-and-upstream-records-2026-11-16).

`docs/deployment/template-content-refresh-2026-11-16/d6-check.py` is the read-only checker, with D5's three modes: `pre`, `post` and `html`. Run it from a scratch directory outside the checkout.

```bash
CHECKOUT=<checkout of the commit you ship>
TOOLS=$CHECKOUT/docs/deployment/template-content-refresh-2026-11-16
FILE=$CHECKOUT/api/resources/data/forms/templates/content-refresh-2026-11-16.json
EDITS=$CHECKOUT/api/resources/data/forms/templates/upstream-claim-edits.json
mkdir -p ~/d6-checks && cd ~/d6-checks
```

## What ships

| Piece | Effect |
| --- | --- |
| `api/resources/data/forms/templates/upstream-claim-edits.json` | The edits for the upstream records. One rule turns "webhook or Zapier integration" (and "webhook and", "webhooks or") into "webhook integration", with the number of matches it expects in each of the 60 records, 105 in all. Twenty-six edits in nine records drop or reword a phrase, or name the plan. Two structure changes: purchase-order's form gets `save_for_later` false, and session-booking-and-payment's text field named for Stripe gets the follow-up name and help its page shows. Five residual entries name the readings that must be gone after the edits: a Zapier integration in any wording (four patterns), Stripe, payments taken in the form or a payment gateway, system or integration, analytics, and file uploads that don't name Lite. Each entry says why. |
| `api/app/Service/Templates/UpstreamClaimEdits.php`, `UpstreamClaimsDrifted.php` | Apply the file in `TemplateController::servedUpstreamTemplate`, the one path an upstream record takes to `index` and `show`. They run on the records as they leave the API, after the catalog cache and the last-good store, so the deploy needs no cache flush and the edits apply from the first request. `TemplateController::auditClaimEdits` reads each catalog that a refresh fetches against the file, each record as the API serves it (without OpnForm's links): a rule, edit or structure change that matches a different number of times than the file expects (`count`), or a residual pattern that still matches (`residual`). Each kind found raises one Sentry event per refresh (fingerprint `upstream-template-claims` and the kind, tag `upstream_template_claims`, level error) and one log warning. The records are served either way. If the API can't read the file (missing, not JSON, or not as the schema says), it serves the records as upstream wrote them, and a record whose edits fail at run time goes out the same way; each refresh reports why to Sentry. The catalog is fresh for an hour (`CATALOG_TTL`), so the audit runs once after each API boot (the first template request on a new task starts a refresh) and then at most once an hour; a refresh that fails serves the stale or last good catalog and audits nothing. |
| `api/tests/Feature/Templates/UpstreamClaimEditsTest.php` | 74 tests. Every slug the file names is served from upstream. The rule edits a description, an FAQ answer and an FAQ nested a level down. Twenty-one wordings of a Zapier integration are flagged in a description, an FAQ answer and a form field, and seventeen sentences that name Zapier beside webhooks pass. Eight wordings of payments in the form, analytics and uploads without their plan are flagged, and six sentences pass: a payment question, manual payments, the form's own payment help, analytics software, an upload that names Lite and a link to the analytics page. Counts, allowances, and a file it can't read: the audit refuses it, and the API serves the records unedited and reports it once per refresh. The controller: the API serves the edited records; a drifted record raises two Sentry events in one refresh (a count and a residual); a cached request raises none, and neither does a refresh whose records all match; a record with no content file is never read; the audit reads each record as the API serves it, without OpnForm's links; and it runs on the refreshes that come after a response, a stale catalog's and the first after a boot. |
| `client/test/unit/no-upstream-brand.test.ts` | The brand guard allows the edits file's one pattern that names OpnForm, which finds a record offering OpnForm's own Zapier integration in upstream's words. The API never serves the file. |
| `api/resources/data/forms/templates/content-refresh-2026-11-16.json` | 9 entries with all 5 columns. Five are the page render of `/templates/<slug>` as this change ships it (its `source_commit`, `bc4df250b`, plus this change's edits): the production row merged with the content file's fallback, then the Hebrew layer, then the page override, with the empty `rows`/`columns`/`options` arrays the renderer adds left out. freelance-service-agreement's description, which its page shows straight from the row, takes the content file's. appointment-request's and graduation-rsvp-guest-registration's are their rows with the rule applied. gym-health-declaration's and mortgage-pre-approval-application's are their rows with their content files' forms. |
| `2026_11_16_050000_apply_template_content_refresh_d6` | Runs `formy:apply-template-content` on that file and logs each output line with the prefix `Template content refresh: `. Its `down()` runs `--rollback`. |
| `api/tests/Feature/Templates/TemplateContentRefreshD6Test.php` | 12 tests. It pins the columns D6 changes against the digests of production's rows read on 2026-11-15 after R9, and that no claim line the rows held comes back. A fresh database seeds the rows as the entries read, the API serves them so, and a second run changes nothing. form-101's and form-501's fallbacks are production's rows. The rollback gives rows 34 and 49 D5's copy back, and D5's rollback leaves them alone while they hold D6's. A failed command fails the migration. |
| `api/tests/Feature/Templates/TemplateContentRefreshB82Test.php` | D5's checks leave rows 34 and 49 to D6's test, and its rollback check rolls back D6 first. form-250's marker spans a table cell in the row, so it is now matched in the row's prose, tags out, as `d5-check.py` reads a row; the test shows on production's row before D5 that the marker is found that way and not in the raw text. |
| `client/test/nuxt/gsc-recovery-template-fields.spec.ts` | Expects health-declaration's Hebrew layer to carry its page file's 11 questions, where it expected the layer's own 8. |
| 12 content files in `client/data/templates/content/` | The fallback layers of the six of the nine whose entries differ from them take the entries, so a database seeded from the files (local, CI, a new environment) gets the rows production gets. form-101's and form-501's fallbacks take the rows production already has (D4's, except that form-501's form leaves out the row's `"language": "he"`, which keeps its three stills current). rental-agreement's fallback drops a lease-end reminder that Formy doesn't send. The Hebrew layers: political-petition's description and work-log's form, as in their rows; session-booking-and-payment's field help, which no longer offers a card field "on an eligible account"; and health-declaration's and personal-trainer-agreement's FAQ, which take their page files' questions. freelance-service-agreement's fallback description reads "ומסלול Lite כולל 25 לתקופת חיוב חודשית או 300 לתקופה שנתית", as its row does. |
| `client/pages/features/payment-forms.vue` | The related-link card to the Stripe guide says "כרגע אין גבייה בתוך הטופס; המדריך מתאר את החיבור ואת תנאי הזכאות", where it offered the connection "לחשבון זכאי". |
| `client/scripts/generate-sitemap-lastmod.mjs` | freelance-service-agreement's page is dated by the refresh file too (`TEMPLATE_PAGE_DATA_SOURCES`), because it shows the row's description. |
| `client/data/seo/lastmod-neutral-manifests/template-rows-d6-2026-11-16.json` | Keeps the dates of the eight template pages whose content files change and whose render doesn't. |
| `docs/seo/images/template-field-hints-2026-11.json` | Two labels that point at fallbacks that are now Hebrew (cybersecurity-incident-report and hardware-or-software-purchase-request) say `"he"`, not `"en"`. Only `template-field-hints.test.ts` reads the file. |

| Slug | Row id | Columns D6 writes | What changes |
| --- | --- | --- | --- |
| personal-trainer-agreement-form-template | 32 | short_description, description, questions, structure | The guide and the FAQ (8 → 9 entries) follow the page, which has said since 2026-10-16 that in-form payment isn't available ("גבייה בתוך הטופס אינה זמינה כרגע ב-Formy"); gone: "Formy גם מאפשרת להוסיף שדה תשלום". The guide gains the Consumer Protection Law's cancellation rights. In the form, the phone and email placeholders lose "לדוגמה:" (the two ID-number ones keep it, as the page does), and one help text, the opening text, the thank-you text and the PDF settings follow the page, and it gains `language` he. |
| political-petition-form-template | 34 | description | The dash before the comma after "במקום אחד" goes. D5 copied it from the page, which has it too until this change. |
| work-log-form-template | 49 | structure | The form's description: "תמונות (במסלול Lite ומעלה) וחתימה הן רשות", where it said "תמונות וחתימה הן רשות, בהתאם למסלול". |
| rental-extension-addendum-form-template | 62 | description, questions | The row is older than its page: the guide gains its section on the law (6 → 7 sections) and two FAQ answers follow the page, with the sources it cites. |
| freelance-service-agreement-form-template | 51 | description, questions | The guide gains the link to the subcontractor agreement, one of its sentences gains "בתבנית הזו", and its sentence on signed submissions reads "ומסלול Lite כולל 25 לתקופת חיוב חודשית או 300 לתקופה שנתית": the plan name and the number no longer run together, and the sentence names an annual plan's 300, where it gave 25 for any billing period. The page shows all three from the row. One FAQ answer follows the page. |
| appointment-request-form-template | 4 | description | "through our webhook or Zapier integration" becomes "through our webhook integration". The rest stays English. |
| graduation-rsvp-guest-registration-template | 24 | description | The same. |
| gym-health-declaration-form-template | 25 | structure | The form takes its content file's: six fields the row lacks (the privacy notice, a first visit, a minor, the parent's consent, the training types, the parent's signature), a doctor's certificate where it said "medical clearance" (two names), "Member's Signature" for "Signature", four help texts, the guardian's placeholder, a clause in the declaration, and the guardian's field moved among the minor's fields and shown only for a minor. The English prose stays. |
| mortgage-pre-approval-application-template | 31 | structure | One placeholder: "noa@example.com", where it said "למשל: noa@example.com". |

- **Five pages change.** political-petition's guide and work-log's form description change in their content files, which their pages show, and in their rows. session-booking-and-payment's page changes in a field's help, and `/features/payment-forms` in a card, from their files. freelance-service-agreement's page shows its row's description, which its Hebrew layer leaves to the row (`client/lib/templates/template-localization.js:267`), so its guide gains the link and the two wording fixes when the migration runs.
- **The other pages don't change.** Every other column D6 writes is one the page's Hebrew layer or page file replaces: each page renders the same with production's row (read on 2026-11-15 after R9) and with the entry. Each of the 84 upstream pages renders the same with the edited record, since its Hebrew layer covers the description, the FAQ and the form's words, and keeps its image hash.
- **Two figures hide until lane E draws them again.** work-log's form description is part of its page's image hash (`client/lib/seo/template-page-images.js:28`). gym-health-declaration's page shows the same form, but six of its fields gain a base record with empty `rows`, `columns` and `options` arrays, which moves the hash. Until the images are drawn from the new rows, both pages hide their phone figure and share card, and the gallery hides their card images. Lane E's D6 companion draws both against the rows this file writes, so it ships in the same push.
- **Existing forms are not affected.** A form keeps its own copy of the structure. purchase-order's record says `save_for_later` false wherever the API serves it; its page's Hebrew layer has said so since D5.
- **Dates.** The content files date their pages, and the commit names a Lastmod-Neutral manifest for the eight whose render doesn't change: appointment-request, graduation-rsvp-guest-registration, rental-extension-addendum, personal-trainer-agreement, rental-agreement, health-declaration, form-101 and form-501. political-petition, work-log, session-booking-and-payment and `/features/payment-forms` take D6's date from their files, and freelance-service-agreement from the refresh file and its content file. gym-health-declaration and mortgage-pre-approval-application keep theirs: no file of theirs changes, and their pages show the same form. `/features/payment-forms` keeps its check date: D6 changes one card, which is not a full check.

## 1. Pre-check (the release driver's step 0b, right before the push)

```bash
python3 $TOOLS/d6-check.py pre --file $FILE --edits $EDITS
```

- Expect 9 `OK` lines, then the `UPS` lines, then `9/9 rows will be written as the runbook expects`. This saves `d6-baseline.json`, which `post` reads back.
- Each `OK` line should show `source=db`, `creator=None`, `unedited=True`, `will_change` equal to the table's columns and `as_read_2026_11_15=yes`. The command writes only a row with no creator that nobody edited since seeding (`created_at` equals `updated_at`), and lane E draws the images from the rows as this file writes them, so a `BAD` line is a stop: don't push, and tell the release orchestrator which row and what it shows.
- `markers` counts the claim lines each row still holds: `1/1` for personal-trainer-agreement, political-petition, work-log, appointment-request and graduation-rsvp-guest-registration, `-` for the other four.
- The `UPS` lines count each rule, edit and structure change of the edits file in the upstream records the API serves: the Zapier rule 105 times in 60 records, each edit and structure change as often as the file expects (one of alumni-yearbook-submission's edits twice, the rest once). The last one gives the Zapier mentions the edits leave, all beside webhooks: 47.
- A `DIFF` line means upstream reworded a record since 2026-11-15: a count that differs, or a reading the edits don't remove. It is not a stop: the API serves the record either way, with the edits that still match, and reports the difference to Sentry. Send the lines to the coordinator with the hand-off.
- D1's runbook explains `unedited=False` and a creator.

Rehearsal: 2026-11-16 07:01:26 to 07:01:45 IST, with this change's files on `bc4df250b` after the second round of reviews (runs with earlier files passed at 01:54, 02:02, 04:10 and 05:36). The result was 9/9 OK, every row `source=db`, `creator=None`, `unedited=True` and `as_read_2026_11_15=yes`, the markers as above, every count as the file expects and 47 Zapier mentions.

## 2. Deploy log (CloudWatch `/ecs/formy/api`, about 5 min after rollout)

```bash
aws logs filter-log-events --log-group-name /ecs/formy/api --start-time <deploy start, epoch ms> \
  --filter-pattern '"Template content refresh"' --query 'events[].message' --output text
```

Expect one `update` line per slug, in the order of the table, each followed by indented per-field diffs:

```text
Template content refresh: update personal-trainer-agreement-form-template (short_description, description, questions, structure)
Template content refresh: update political-petition-form-template (description)
Template content refresh: update work-log-form-template (structure)
Template content refresh: update rental-extension-addendum-form-template (description, questions)
Template content refresh: update freelance-service-agreement-form-template (description, questions)
Template content refresh: update appointment-request-form-template (description)
Template content refresh: update graduation-rsvp-guest-registration-template (description)
Template content refresh: update gym-health-declaration-form-template (structure)
Template content refresh: update mortgage-pre-approval-application-template (structure)
Template content refresh: Updated 9 template(s), unchanged 0, skipped 0.
```

The `skip` lines and what to do about them are in D1's runbook, step 3. The upstream edits write nothing, so they have no line.

## 3. Post-checks

1. **API** (T+5 min), from the directory where you ran `pre`:

   ```bash
   python3 $TOOLS/d6-check.py post --file $FILE --edits $EDITS
   ```

   - Expect 9 OK lines with `equals_entry=yes updated_at=kept markers=- new=yes`.
   - Then the upstream records: as many as `pre` read (84), the Zapier phrase 0 left, each edit with `find=0` and its replacement in place, both structure changes `set`, 0 residual readings and 47 Zapier mentions.
   - The closing line is `all rows and records as expected`. The exit code is 1 if any line needs a look.

2. **HTML** (template pages aren't cached; the gallery is cached for up to 1 h), once lane E's companion is live:

   ```bash
   python3 $TOOLS/d6-check.py html --file $FILE --checkout $CHECKOUT
   ```

   - It scans `/templates`, `/features/payment-forms`, the 14 template pages whose rows or content files D6 changes and the pages that list one of them as related: 58 pages at this change's files. Expect 0 `BAD` lines: no page holds its old line or the Zapier phrase, each page that changes holds its new line, and every page carries its own address (`the page itself` names one that doesn't).
   - Then the gallery's card images: 179, with work-log, gym-health-declaration and R9's three (political-petition, alumni-testimonial-submission and hardware-or-software-purchase-request), which come back with lane E's R9 companion. If that companion hasn't shipped, the line shows 176 and names R9's three as absent: that is R9's, not D6's. D6's part of the line passes when work-log and gym-health-declaration are not among the absent.
   - Rehearsed against production before the deploy, 2026-11-16 07:01:50 to 07:03:42 IST, with the files after the second round of reviews: 58 pages and 7 `BAD` lines, all expected then (the same seven as at 04:10 and 05:36). Five pages held their old lines: political-petition, work-log, session-booking-and-payment and `/features/payment-forms` in their text, and personal-trainer-agreement in the page's data, which carries the row. freelance-service-agreement lacked its link and its new sentence on signed submissions, and the gallery listed 176 card images.

3. **Sentry** (from a few minutes after the rollout, once a template has been requested, and again after the first hourly refresh): no issue tagged `upstream_template_claims`, and no `UnexpectedValueException` or `JsonException` from `UpstreamClaimEdits`. If one opens, its context lists the first 50 findings. A `count` finding means upstream reworded a record: the API serves the record with the edits that still match. A `residual` finding means a record says something the file doesn't edit. Send either to the coordinator; the API keeps serving.

## Rollback

- **To roll back the rows, ship a follow-up migration through preflight.** It uses `2026_11_16_050000`'s `runCommand` body with `['--rollback' => true]`, plus `'--only' => 'slug,slug'` for a partial rollback. It gives each row that still holds D6's copy the copy it replaced, consumes the snapshot and leaves `updated_at` alone.
- **Roll back in layers.** Rows 34 and 49 (political-petition and work-log) hold D5's copy under D6's: to take them further back, roll back D6 first, then D5 (its runbook has the rest). The other seven rows have no earlier layer.
- **The upstream edits hold no data.** To stop one, remove its entry from `upstream-claim-edits.json` (and its expected count from the rule, if it's the rule) and ship that; the next request serves the record without it.
- **Don't use `migrate:rollback`.** It reverts the whole last batch, and after a later deploy it no longer reaches this migration at all.
