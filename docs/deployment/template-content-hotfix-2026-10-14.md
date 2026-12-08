# Template content hotfix 2026-10-14 (D1): deploy runbook

The templates-integration (TI) ship corrects 16 system template rows in production with `formy:apply-template-content`. Use this runbook to check the rows before the push, read the deploy log, verify the result and, if it is ever needed, roll back. Production has no shell and no ECS exec, so every check is read-only: the public API, the deploy log and a read-only DB snippet.

The tools are in `docs/deployment/template-content-hotfix-2026-10-14/`:

- `d1-check.py` is a read-only checker against production's public API, with three modes: `pre`, `post` and `html`. Run it from a scratch directory outside the checkout: `pre` saves `d1-baseline.json` there, and `post` reads it back.
- `d1-verify-snippet.php` is an optional DB-side check for an operator, run through `infra/prod-readonly/run.sh`.

The commands below assume:

```bash
CHECKOUT=<checkout of the commit you ship>
TOOLS=$CHECKOUT/docs/deployment/template-content-hotfix-2026-10-14
FILE=$CHECKOUT/api/resources/data/forms/templates/content-hotfix-2026-10-14.json
mkdir -p ~/d1-checks && cd ~/d1-checks
```

## What ships (with TI, in one deploy)

| Piece | Effect |
| --- | --- |
| `api/app/Console/Commands/Formy/ApplyTemplateContentCommand.php` | `formy:apply-template-content <file>`, with `--dry-run`, `--rollback` and `--only=<slugs>`. |
| `2026_10_14_180000_create_template_content_snapshots_table` | Adds `template_content_snapshots`, which holds the old values for a rollback. |
| `2026_10_14_180100_apply_template_content_hotfix` | Runs `formy:apply-template-content` on `api/resources/data/forms/templates/content-hotfix-2026-10-14.json`. |
| Data: 16 entries | 10 full entries: car-sale, the 5 vehicle templates, form-101, form-116, form-119, rental. 6 structure-only entries, each moving field ids off the guide anchors they duplicated: form-1345, form-135, form-5329, health-declaration, employment-agreement (1 id) and termination-letter (2 ids). |
| `api/tests/Feature/Templates/TemplateContentHotfixTest.php` | Guards the file and the command before the push. It checks that no retired phrase or old National Insurance name comes back, and that no field id equals an anchor on its page while the anchors stay. A structure-only entry may change only the ids it moves. It also covers the edit and ownership guards, dry runs, idempotence, and the rollback. |

The command:
- writes a row only if it exists, `creator_id` is null and `updated_at == created_at`;
- writes only the columns that differ (canonical JSON), in a locked transaction, after taking a snapshot;
- never touches `updated_at`, so sitemap lastmod and the admin "edited" signal stay as they are;
- is idempotent: a second run reports `unchanged`.

## Shipped on 2026-10-16

- **Push:** main 56ec5a028 (tree 92fe2dde3), deploy-prod run 38893155719. The run's conclusion reads "failure" only because the IndexNow announce, which runs after the smoke tests, refused its size cap (135 URLs > 132).
- **Deploy log**, 11:41:19 UTC: migrations `2026_10_14_180000` and `2026_10_14_180100` ran, then `Template content hotfix: Updated 16 template(s), unchanged 0, skipped 0.`
- **Post-checks:** `post` 16/16 OK; `html` 35 pages, 0 markers.
- **The D2 refresh** ([its runbook](template-content-refresh-2026-10-16.md)) rewrites 6 of these rows with the copy their pages render now: rental, form-119, and the handover, inspection, trade-in and damage-report vehicle templates. Once it has run:
  - `d1-check.py post` reports those rows as `equals_entry=NO`, and flags rental for "חוק חתימה אלקטרונית", which D2's FAQ cites correctly. Check them with `d2-check.py`.
  - D1's rollback skips them until D2 is rolled back.

## 1. Pre-check (within about 1 h before the TI push)

```bash
python3 $TOOLS/d1-check.py pre --file $FILE
```

Expected output: 16 `OK` lines and `16/16 rows will be written`. This saves `d1-baseline.json`, which `post` compares against.

Ship-day runs on 2026-10-16, against 9355c0473 (tree 92fe2dde3, shipped as main 56ec5a028): 16/16 OK at 13:00, 13:32 and 13:47 IDT.

| Slugs | Row ids |
| --- | --- |
| car-sale | 6 |
| the 5 vehicle templates | 44, 45, 41, 46, 43 |
| form-101, form-116, form-119 | 15, 16, 17 |
| rental | 36 |
| form-1345 | 18 |
| form-135 | 59 |
| form-5329 | 22 |
| health-declaration | 60 |
| employment-agreement | 11 |
| termination-letter | 39 |

- All 16 rows are system rows and unedited.
- Markers in the rows before the ship: "מחייב משפטית" (car-sale), "מד אוץ" (all 6 vehicle templates), "חוק חתימה אלקטרונית" (rental).

| `pre` shows | Meaning | Action |
| --- | --- | --- |
| `unedited=False` | Someone edited the row through the admin panel after it was seeded. | The command skips it ("edited after seeding"). Decide whether that's acceptable before the push. |
| `creator=<id>` | The row belongs to a user. | The command skips it. This shouldn't happen for these slugs; investigate. |
| `will_change=-` | The row already holds the file's values. | Fine; it will be reported as `unchanged`. |
| `owned=True` | The slug is served from its owned file, so the API doesn't show the row. | Rely on the deploy log (step 3). |

## 2. During the deploy

1. The first new API task runs `migrate --force --isolated` at boot. The other tasks wait for `Schema is up to date`, for up to 300 s (`docker/php-fpm-entrypoint`).
2. Each migration runs in one Postgres transaction.
   - The command fails only on an unreadable or invalid file. If it does, the migration throws and nothing is written: no snapshot, no row change.
   - The task then exits, the deploy fails, and the old tasks keep serving. Fix forward.
3. Skips do not fail the deploy; they're logged.

## 3. Deploy log (CloudWatch `/ecs/formy/api`, about 5 min after rollout)

```bash
aws logs filter-log-events --log-group-name /ecs/formy/api --start-time <deploy start, epoch ms> \
  --filter-pattern '"Template content hotfix"' --query 'events[].message' --output text
```

- Expect one `update <slug> (<columns>)` line per slug, followed by indented per-field diffs.
- The last line should read exactly: `Template content hotfix: Updated 16 template(s), unchanged 0, skipped 0.`
- Only one task logs these lines: the one that holds the `--isolated` lock.

| `skip <slug>: …` | Meaning | Action |
| --- | --- | --- |
| `no templates row` | There's no prod row for the slug. | None: the page and API serve the repo copy. |
| `owned by a user` | `creator_id` is set. | Investigate. Never overwrite it. |
| `edited after seeding (…)` | An admin edited the row. | That edit wins. If it should be replaced, ship a reviewed follow-up file. |
| `changed while applying` | A write landed between the read and the lock. | Re-apply with a follow-up migration (see Rollback for its form). |

## 4. Post-checks

1. **API** (T+5 min), from the directory where you ran `pre`:

   ```bash
   python3 $TOOLS/d1-check.py post --file $FILE
   ```

   - Expect 16 OK lines with `equals_entry=yes other_columns=kept updated_at=kept markers=-`, and the closing line `all rows as expected`.
   - In the rows (not the HTML scan), `markers` also covers the old National Insurance name "המוסד לביטוח לאומי". Migration 2026_10_14_120000 removed it, form-135's structure included, and D1 must not bring it back. `TemplateContentHotfixTest` guards the same thing before the push.
   - The exit code is 1 if any row needs a look.
   - For an owned slug, it prints `served from its owned file`. Confirm that slug's `update` line in the deploy log instead.

2. **DB side** (optional; this needs an operator with production AWS credentials). From `$CHECKOUT`:

   ```bash
   infra/prod-readonly/run.sh docs/deployment/template-content-hotfix-2026-10-14/d1-verify-snippet.php <dir outside any checkout>
   ```

   This is read-only. `run.sh` gives the snippet a read-only session (see `infra/prod-readonly/README.md`), and the only commands the snippet runs are the shipped command's own dry runs. Expected results:
   - both migrations ran, in the same batch;
   - 16 snapshots with `source = content-hotfix-2026-10-14`;
   - 16 rows, each with `system` and `unedited` set;
   - the apply dry run prints `Would update 0 template(s), unchanged 16, skipped 0.`;
   - the rollback dry run prints `Would restore 16 template(s), skipped 0.`, which means the rollback is armed.

   It was tested end to end on a migrated SQLite copy whose database file was read-only, so any write would have failed. It printed 10/10 there, because the local catalog already had the 4 new ids. That run predates the employment-agreement and termination-letter entries.

3. **HTML** (within 1 h, once the swr pages have refreshed):

   ```bash
   python3 $TOOLS/d1-check.py html --file $FILE --checkout $CHECKOUT
   ```

   - It scans `/templates` and the detail pages of the hotfix slugs plus the pages that list one of them as related. Expect 0 markers.
   - The baseline on 2026-10-15 was already 0 markers on 32 pages (14 slugs then): the HTML no longer carries the raw rows' text. So this is a regression check, not proof of the fix. The fix shows in the API, in agents and in the DB-direct readers.

## Rollback (production has no shell and no ECS exec)

- **A rollback is unlikely to be needed.**
  - The new values are copy corrections.
  - Existing forms keep their own copy of the structure: no model links a form to a template row.
  - "Use this template" builds from the content file on TI.
- **To roll back, ship a follow-up migration through preflight.**
  - It uses the same `runCommand` body as `180100`, with `['--rollback' => true]`, plus `'--only' => 'slug,slug'` for a partial rollback.
  - It restores only rows that still hold this file's values (a later edit wins), consumes the snapshot, and leaves `updated_at` alone.
  - Before shipping it, check it with the snippet's rollback dry run.
- **Don't use `migrate:rollback`.**
  - It reverts the whole last batch, which is every TI migration from that deploy.
  - After any later deploy it no longer reaches this migration at all.

## Interplay with Formy-owned files

- If a hotfix slug gets an owned file before the TI ship, the migration still corrects its prod row. That row's content is then legacy (see `client/data/templates/README.md`), and the API serves the file.
- `TemplateContentHotfixTest` is ownership-proof: owned hotfix slugs are expected to report "skip: no templates row" in the test DB, where they're never seeded.

## The moved field ids and the live page

- The field ids render in the browser, not in the SSR HTML, so `html` can't see them; `post` checks the rows.
- A non-owned page renders its field ids from the row, unless the content file's `he.structure` items carry ids; then the overlay decides.
  - form-1345, form-135, health-declaration (no `he.structure`) and form-116, form-119 (overlay items without ids): the row move fixes the page.
  - form-101, form-5329, employment-agreement and termination-letter: their overlay items carry ids, and their files carry the new ids.
- At the ship (main 56ec5a028), every structure layer of these 9 content files has the new ids and none of the old ones. form-116's and termination-letter's renames, and the employment-agreement and termination-letter video branches, landed with the new ids before the ship.
