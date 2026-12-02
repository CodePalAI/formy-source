# Template content refresh 2026-10-16 (D2): deploy runbook

D2 rewrites 6 system template rows in production with the copy their pages render now. The D1 hotfix, which shipped on 2026-10-16 with main 56ec5a028, wrote these rows from their pages as they were when its file was cut, and the 6 pages were revised before it shipped. So the readers of the raw rows (the API, the MCP template tools and the AI template prompts) still serve the older copy. Rental and form-119 carry the corrections of substance; the 4 vehicle templates catch up on structure and copy.

D2 uses D1's command, guards and deploy path. [The D1 runbook](template-content-hotfix-2026-10-14.md) describes them: the command, what happens during the deploy, the `skip` lines and why production has no shell. This runbook covers only what differs.

`docs/deployment/template-content-refresh-2026-10-16/d2-check.py` is the read-only checker, with the same three modes as `d1-check.py`: `pre`, `post` and `html`. Run it from a scratch directory outside the checkout.

```bash
CHECKOUT=<checkout of the commit you ship>
TOOLS=$CHECKOUT/docs/deployment/template-content-refresh-2026-10-16
FILE=$CHECKOUT/api/resources/data/forms/templates/content-refresh-2026-10-16.json
D1_FILE=$CHECKOUT/api/resources/data/forms/templates/content-hotfix-2026-10-14.json
mkdir -p ~/d2-checks && cd ~/d2-checks
```

## What ships

| Piece | Effect |
| --- | --- |
| `api/resources/data/forms/templates/content-refresh-2026-10-16.json` | 6 entries with all 5 columns, exported at 56ec5a028 from the page render: `fetchTemplateDetail` over the production row, then the page override. The export checked that a row holding these columns renders the same page. |
| `2026_10_16_120000_apply_template_content_refresh` | Runs `formy:apply-template-content` on that file and logs each output line with the prefix `Template content refresh: `. Its `down()` runs `--rollback`. |
| `api/tests/Feature/Templates/TemplateContentRefreshTest.php` | Pins the columns D2 changes in a row that holds D1's copy, and the corrections themselves. It checks that no retired phrase comes back and that no field id lands on a guide anchor. It also covers the layered rollback in both directions. |
| `TemplateContentHotfixTest.php`, `client/test/unit/template-field-anchor-ids.test.ts` | D1's dry-run check leaves the 6 refreshed rows to D2's test, and its rollback check rolls back D2 first. The client's anchor guard covers `content-refresh-*.json` too. |
| `client/data/templates/content/rental-agreement-form-template.json` | A commit of its own: the Hebrew layer's `seo_title`, `seo_description` and `questions` take the page override's copy, which the page already shows. The page doesn't change, and its `__NUXT_DATA__` loses the retired copy. See [The rental content file](#the-rental-content-file). |

| Slug | Row id | Columns D2 writes | What changes |
| --- | --- | --- | --- |
| rental-agreement-form-template | 36 | short_description, description, questions, structure | The summary drops "מעודכנת ל-2026", "בחינם" and "נספח הארכה". The description and the FAQ (15 → 16 entries) follow the page, which was rewritten against the Rental and Borrowing Law (the residential rules in ss. 25א–25טו, such as the limits on securities in s. 25י) and cites the Electronic Signature Law for signing digitally. In the structure, "הסכם שכירות" becomes "חוזה שכירות" in the title, heading and buttons, and the signature help reads "אישור תנאי החוזה.". The thank-you text no longer promises that both parties receive a copy: it offers the PDF, and the form gets PDF settings. |
| form-119 | 17 | description, structure | The form's opening text says that filling it in here submits nothing to the Tax Authority. The declaration adds that the credit points were not claimed through another employer or body, and the signature help asks for the full name. The description links to the video guides. |
| vehicle-handover-form-template | 44 | description, questions, structure | One odometer field: `…-vehicle-odometer` goes, `…-odometer-reading` stays, and `…-vehicle-color` is added. The photos field accepts several files, and the form gets PDF settings. The description and FAQ say that photo uploads need the Lite plan, and the FAQ says existing damage is described, not marked. |
| vehicle-inspection-checklist-form-template | 45 | description, questions, structure | The form can be filled in again (`re_fillable`), the photos field accepts several files, and the form gets PDF settings. The description and FAQ say that photo uploads need Lite, and the description's checklist no longer names the air conditioning twice. |
| trade-in-valuation-request-form-template | 41 | description, questions, structure | The photos field accepts several files, and the form's heading no longer breaks "טרייד-אין" at the hyphen. The description and FAQ say that photo uploads need Lite. |
| vehicle-damage-report-form-template | 43 | description, questions, structure | The photos field accepts several files. The description and FAQ say that photo uploads need Lite, and the description's link to the report-forms hub is removed. |

- **The pages don't change.** They read their content files, and the render is the same with either row; handover's differs only in empty arrays that the render adds. The rental page's `__NUXT_DATA__` drops the row's old description and the content file's old FAQ (see `html`).
- **Existing forms are not affected.** A form keeps its own copy of the structure, and "Use this template" builds from the content file.
- **Lastmod-neutral.** The lastmod generator doesn't read `api/resources`, so D2 adds no IndexNow URLs. The rental content-file commit carries the `Lastmod-Neutral: true` trailer, because it changes nothing the page shows, so rental's lastmod stays put too.

## 1. Pre-check (within about 1 h before the push)

```bash
python3 $TOOLS/d2-check.py pre --file $FILE --previous $D1_FILE
```

- Expect 6 `OK` lines, then `6/6 rows will be written`. This saves `d2-baseline.json`, which `post` reads back.
- Each line should show `unedited=True`, `will_change` equal to the table's columns and `holds_previous=yes`, which means the row still holds D1's copy.
- `markers` lists the rental row's retired phrases: "מעודכנת ל-2026", "מעודכן ל-2026", "גם כשאין חובה פורמלית" and "בתבנית אפשר ליצור הסכם הארכה". The other 5 rows show `-`.
- **`holds_previous=NO: <columns>`:** something other than D1 wrote the row. The command still writes it if the row is unedited (`unedited=True`), but find out what wrote it first.
- D1's runbook explains `unedited=False`, `creator=<id>` and `owned=True`.

Rehearsal: 2026-10-16 15:13 IDT, at 56ec5a028. The result was 6/6 OK, every row `holds_previous=yes`, with the markers as above.

## 2. Deploy log (CloudWatch `/ecs/formy/api`, about 5 min after rollout)

```bash
aws logs filter-log-events --log-group-name /ecs/formy/api --start-time <deploy start, epoch ms> \
  --filter-pattern '"Template content refresh"' --query 'events[].message' --output text
```

Expect one `update` line per slug, in the order of the table, each followed by indented per-field diffs:

```text
Template content refresh: update rental-agreement-form-template (short_description, description, questions, structure)
Template content refresh: update form-119 (description, structure)
Template content refresh: update vehicle-handover-form-template (description, questions, structure)
Template content refresh: update vehicle-inspection-checklist-form-template (description, questions, structure)
Template content refresh: update trade-in-valuation-request-form-template (description, questions, structure)
Template content refresh: update vehicle-damage-report-form-template (description, questions, structure)
Template content refresh: Updated 6 template(s), unchanged 0, skipped 0.
```

The `skip` lines and what to do about them are in D1's runbook, step 3.

## 3. Post-checks

1. **API** (T+5 min), from the directory where you ran `pre`:

   ```bash
   python3 $TOOLS/d2-check.py post --file $FILE
   ```

   Expect 6 OK lines with `equals_entry=yes other_columns=kept updated_at=kept markers=-`, then the closing line `all rows as expected`. The exit code is 1 if any row needs a look.

2. **HTML** (template pages aren't cached; the gallery is cached for up to 1 h):

   ```bash
   python3 $TOOLS/d2-check.py html --file $FILE --checkout $CHECKOUT
   ```

   - It scans `/templates`, the 6 template pages and the pages that list one of them as related: 20 pages at 56ec5a028. Expect 0 markers.
   - Before the ship, the rental page shows 4 markers, all in `__NUXT_DATA__`, which the page override hides from the markup:
     - "בתבנית אפשר ליצור הסכם הארכה" is in the row's description. The content file's Hebrew layer has no description, so the page payload carries the row's. D2 replaces it, so a 0 here shows D2 reached the page payload.
     - "גם כשאין חובה פורמלית", "בתבנית אפשר להפיק הסכם הארכה" and "עותק מתועד עם חותמת זמן לכל צד" are in the content file's old FAQ (`he.questions`). A 0 for them shows the content-file commit is live.
   - The other markers are D1's retired phrases, so for them this is a regression check.

3. **D1's DB snippet** (optional) now reports these 6 rows as D2 left them. Its apply dry run prints `Would update 6 template(s), unchanged 10, skipped 0.`, and its rollback dry run prints `Would restore 10 template(s), skipped 6.`, the 6 skips reading `changed since this file was applied`. That is expected: D2's snapshots hold the D1 copy.

## Rollback

- **To roll back, ship a follow-up migration through preflight.** It uses `2026_10_16_120000`'s `runCommand` body with `['--rollback' => true]`, plus `'--only' => 'slug,slug'` for a partial rollback. It gives each row that still holds D2's copy its D1 copy back, consumes the snapshot and leaves `updated_at` alone.
- **Roll back in layers.** While a row holds D2's copy, D1's rollback skips it (`changed since this file was applied`). To take a row back to its pre-D1 copy, roll back D2 first, then D1; one migration can run both, in that order.
- **Don't use `migrate:rollback`.** It reverts the whole last batch, and after a later deploy it no longer reaches this migration at all.

## The rental content file

The rental page shows its page override, which hides the content file's Hebrew layer from the markup. The page payload (`__NUXT_DATA__`) still carried that layer, so crawlers and agents that read the payload found copy the page had retired. A commit of its own sets three keys of `he` to the override's copy, verbatim:

- `seo_title` and `seo_description` drop "2026", "מעודכנת ל-2026", "חינם"/"בחינם" and "נספח הארכה".
- `questions` (15 → 16 entries) drops the old FAQ. It said:
  - that a written lease is not formally required ("גם כשאין חובה פורמלית");
  - that the template produces an extension agreement;
  - that two to three months' rent is the usual security, without the limits in s. 25י;
  - that each party gets a documented, time-stamped copy.

What it changes and what it doesn't:

- **The page doesn't change.** Rendered over the production row of 2026-10-16 and over the D2 row, the page's template after the override is identical before and after the commit. Only the payload's `seo_title`, `seo_description` and `questions` differ.
- **No other reader sees these keys for this page.** The gallery, the hubs and the related cards read the name, the summary and the image. The API reads only a local template's fallback layer. The nightly uniqueness audit (`client/scripts/seo-content-uniqueness.mjs`) reads `he`, and now sees the page's copy.
- **Lastmod-neutral.** The commit carries `Lastmod-Neutral: true`, because it changes nothing the page shows.
- **The fallback layer keeps its old copy.** Its `seo_title`, `seo_description` and `description` still carry "מעודכנת ל-2026"/"מעודכן ל-2026", "בחינם" and "בתבנית אפשר ליצור הסכם הארכה". The page uses that layer only when the API fails, and the API seeds it only into a database that lacks the row (`formy:seed-local-templates` is insert-only, and production has row 36). The `html` mode leaves the two 2026 phrases out for that reason.
