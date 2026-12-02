# Template content refresh 2026-11-12 (D4): deploy runbook

D4 rewrites 11 system template rows in production with the copy their pages render now. Their rows still held copy the pages had dropped, so the readers of the raw rows (the API, the MCP template tools and the AI template prompts) still served it:

- **Four National Insurance pages, revised on 2026-11-12** against the Institute's own pages and forms ([the decision log](../seo/decision-log/2026-11-12-official-forms-btl.md)): the termination letter, the employment confirmation letter, form-250 and form-501. Their rows still said that form-250's treatment is paid "על חשבון הביטוח הלאומי", which the page no longer says, and wrote both letters "for National Insurance", with a stamp their signature fields don't take.
- **Seven tax and customs form pages, revised between 2026-11-05 and 2026-11-07:** forms 101, 116, 119, 135, 1345, 1346 and 5329. Two of their rows (1345 and 1346) were still named "טופס X מקוון", and form-5329's row ("טופס 5329 דיגיטלי") still held the old 16-field form.

D4 uses D1's command, guards and deploy path. [The D1 runbook](template-content-hotfix-2026-10-14.md) describes them: the command, what happens during the deploy, the `skip` lines and why production has no shell. [The D2 runbook](template-content-refresh-2026-10-16.md) describes the layered rollback. This runbook covers only what differs.

`docs/deployment/template-content-refresh-2026-11-12/d4-check.py` is the read-only checker, with D2's three modes: `pre`, `post` and `html`. Run it from a scratch directory outside the checkout.

```bash
CHECKOUT=<checkout of the commit you ship>
TOOLS=$CHECKOUT/docs/deployment/template-content-refresh-2026-11-12
FILE=$CHECKOUT/api/resources/data/forms/templates/content-refresh-2026-11-12.json
mkdir -p ~/d4-checks && cd ~/d4-checks
```

## What ships

| Piece | Effect |
| --- | --- |
| `api/resources/data/forms/templates/content-refresh-2026-11-12.json` | 11 entries with all 5 columns, exported from the page render as this change ships it (the commit in its `source_commit`, plus this change's edits to the two letters, form-250 and form-501): the production row merged with the content file's fallback, then the Hebrew layer, then the page override, with the empty `rows`/`columns`/`options` arrays the renderer adds left out. The confirmation letter's `structure` is its content file's fallback form, because its page has no Hebrew form of its own. The export checked that a row holding these columns renders the same page. |
| `2026_11_12_200000_apply_template_content_refresh_official_forms` | Runs `formy:apply-template-content` on that file and logs each output line with the prefix `Template content refresh: `. Its `down()` runs `--rollback`. |
| `api/tests/Feature/Templates/TemplateContentRefreshOfficialFormsTest.php` | Pins the columns D4 changes against the digests of the production rows read on 2026-11-12, the letters' form edits, and that no retired phrase comes back and no field id lands on a guide anchor. It also checks that a fresh database seeds the letters as their rows now read, and covers the layered rollback in both directions. |
| `TemplateContentHotfixTest.php`, `TemplateContentRefreshTest.php` | D1's and D2's dry-run checks leave the rows D4 rewrites to D4's test, and their rollback checks roll back D4 first. |
| `NationalInsurancePublicNameMigrationTest.php`, `api/tests/fixtures/national-insurance-name-catalog.json` | The 2026-10-14 rename migration's test seeded the four rows it rewrites from their content files, and the letters' files no longer hold the strings it replaces. It now seeds them from the fixture: the four records as the content files held them at a12769603, B1 on main. |
| `client/data/templates/content/termination-letter-template.json`, `employment-confirmation-letter-template.json` | The letters' form edits (below). Each file's `fallback` layer equals its entry, so a database seeded from the files (local, CI, a new environment) gets the rows production gets. |

| Slug | Row id | Columns D4 writes | What changes |
| --- | --- | --- | --- |
| termination-letter-template | 39 | short_description, description, questions, structure | The summary drops the letter as proof "מול ביטוח לאומי", and the description and FAQ (9 → 7 entries) follow the page. In the form, the date field becomes "תאריך מתן ההודעה" and is required, a hearing-date field shows when the dismissal's hearing was held, the hearing question's options follow the page, the reason's help cites s. 2(ג) of the Prior Notice Law, the opening drops the stamp, and the form gets PDF settings. |
| employment-confirmation-letter-template | 12 | short_description, description, questions, structure | The summary drops "לביטוח לאומי" and the stamp, and the description and FAQ (12 → 3 entries) follow the page. In the form, the opening drops the stamp, the signature field is "חתימת מורשה החתימה" with no stamp, the purpose help sends an unemployment claim to National Insurance's own forms (בל/1514, or pages 5 and 6 of בל/1500), the salary help no longer names National Insurance, and the form gets PDF settings, so the thank-you page offers the signed letter as a PDF, as the page says. |
| form-250 | 20 | short_description, description, questions, structure | The summary, the guide (1 → 12 sections) and the FAQ (0 → 10 entries) follow the page, which no longer says that treatment is paid "על חשבון הביטוח הלאומי". The form's description says that the official בל/250 is filled in and signed separately, and its help texts, buttons and thank-you text follow the page's form. |
| form-501 | 21 | all five | "טופס 501 מקוון" becomes "טופס 501 - תביעת מעסיק להחזרת תגמולי מילואים". The summary no longer promises a salary table for the six months before the service, and the guide (8 → 10 sections) and FAQ (6 → 9 entries) follow the page. The form's description says it gathers the main information the claim needs ("עיקר המידע הנדרש"), and the signature field is "אישור בשם מלא". |
| form-101 | 15 | description, questions, structure | The guide (31 → 21 sections) and FAQ (34 → 5 entries) follow the page. The signature field is "אישור בשם מלא". |
| form-116 | 16 | short_description, description, questions, structure | The summary and guide (27 → 11 sections) follow the page: the Tax Authority's online service first, the PDF for those it doesn't serve. FAQ 12 → 9 entries. The signature field is "אישור בשם מלא". |
| form-119 | 17 | short_description, description, questions, structure | The summary, guide (23 → 12 sections) and FAQ (6 → 9 entries) follow the page. The signature field is "אישור בשם מלא"; D2's corrections to the form stay. |
| form-135 | 59 | name, description, questions | The name's dash becomes a hyphen. The guide (9 → 13 sections) and FAQ follow the page. The form doesn't change. |
| form-1345 | 18 | all five | "טופס 1345 מקוון" becomes "טופס 1345 - דיווח בעקבות חוות דעת מומחה". The summary, guide (1 → 8 sections) and FAQ (0 → 4 entries) follow the page. The signature field is "אישור בשם מלא". |
| form-1346 | 19 | all five | "טופס 1346 מקוון" becomes "טופס 1346 - דיווח על נקיטת עמדה חייבת בדיווח". The summary, guide (1 → 9 sections) and FAQ (0 → 4 entries) follow the page. The signature field is "אישור בשם מלא". |
| form-5329 | 22 | all five | "טופס 5329 דיגיטלי" becomes "שאלון הכנה לטופס 5329". The summary, guide (1 → 11 sections) and FAQ (0 → 9 entries) follow the page, and the form becomes the page's preparation questionnaire (16 → 77 fields, by the official form's sections), whose thank-you text says it is not a submission to the Tax Authority. |

- **Ten pages don't change with the row.** They read their content files' Hebrew layer, and the render is the same with either row; form-5329's differs only in the empty arrays the merge adds.
- **The confirmation letter's page does.** Its content file has no Hebrew form, so its page, its form preview and "Use this template" render the row's form. Until D4 runs they still show the opening with the stamp and the "חתימה וחותמת מורשה החתימה" field.
- **Existing forms are not affected.** A form keeps its own copy of the structure.
- **The template images.** A page shows its phone figure and share card only while their recorded hash matches its form ([`useTemplatePageImages`](../../client/composables/useTemplatePageImages.js)). Three first screens change:
  - D4 changes two: the confirmation letter's (its opening and description) and form-5329's (the same picture: its first fields gain the empty arrays the merge adds).
  - The web change changes form-501's from the web deploy, whether or not D4 has run: the form's description now says "עיקר המידע הנדרש".
  - The three pages hide their figure and card until lane E's image commit re-renders them. That commit ships in the same release as this change, or in the next release if it isn't ready. Nothing in git changes for form-5329, so lane E's run reaches it only with `--live-drift` or `--only /templates/form-5329 --force`.
  - The termination letter's first screen doesn't change, but its content inputs do (`templateContentInputs`): the images check warns until lane E updates its record. It also warns for the volunteer page, from B1, until lane E's image commit for B1 records it. No other page's first screen changes.
  - Cards of other pages that picture these forms keep the old picture until lane E's render: they are redrawn, not hidden. They are the home card once lane E's B3 is live, and the government forms hub's card, which on main pictures form-501.
- **Dates.** The lastmod generator doesn't read `api/resources`, so the file moves no page's lastmod. The web changes that ship with it (the letters, form-250, form-501 and the volunteer form's page) change what the pages say. Their `last_reviewed` is 2026-11-12, the day their words became final, and stays that day if the release is later. Their content files' commit date moves the visible date, `dateModified` and `lastmod` when the release ships.

## 1. Pre-check (within about 1 h before the push)

```bash
python3 $TOOLS/d4-check.py pre --file $FILE
```

- Expect 11 `OK` lines, then `11/11 rows will be written as the runbook expects`. This saves `d4-baseline.json`, which `post` reads back.
- Each line should show `unedited=True`, `will_change` equal to the table's columns and `as_read_2026_11_12=yes`: the row still holds what it held when the file was cut.
- `markers` lists the retired phrases each row still holds: termination "להוסיף חותמת", "לביטוח לאומי", "תאריך המכתב" and "אין חובה חוקית לפרט"; the confirmation letter "להוסיף חותמת", "לביטוח לאומי" and "חתימה וחותמת מורשה החתימה"; form-250 "על חשבון הביטוח הלאומי". The other 8 rows show `-`.
- **`as_read_2026_11_12=NO: <columns>`:** something wrote the row after the file was cut. The command still writes it if the row is unedited (`unedited=True`), but find out what wrote it first.
- D1's runbook explains `unedited=False`, `creator=<id>` and `owned=True`.

Rehearsal: 2026-11-12 18:00 IST, against main adc787d1a. The result was 11/11 OK, every row `as_read_2026_11_12=yes`, with the markers as above.

## 2. Deploy log (CloudWatch `/ecs/formy/api`, about 5 min after rollout)

```bash
aws logs filter-log-events --log-group-name /ecs/formy/api --start-time <deploy start, epoch ms> \
  --filter-pattern '"Template content refresh"' --query 'events[].message' --output text
```

Expect one `update` line per slug, in the order of the table, each followed by indented per-field diffs:

```text
Template content refresh: update termination-letter-template (short_description, description, questions, structure)
Template content refresh: update employment-confirmation-letter-template (short_description, description, questions, structure)
Template content refresh: update form-250 (short_description, description, questions, structure)
Template content refresh: update form-501 (name, short_description, description, questions, structure)
Template content refresh: update form-101 (description, questions, structure)
Template content refresh: update form-116 (short_description, description, questions, structure)
Template content refresh: update form-119 (short_description, description, questions, structure)
Template content refresh: update form-135 (name, description, questions)
Template content refresh: update form-1345 (name, short_description, description, questions, structure)
Template content refresh: update form-1346 (name, short_description, description, questions, structure)
Template content refresh: update form-5329 (name, short_description, description, questions, structure)
Template content refresh: Updated 11 template(s), unchanged 0, skipped 0.
```

The `skip` lines and what to do about them are in D1's runbook, step 3.

## 3. Post-checks

1. **API** (T+5 min), from the directory where you ran `pre`:

   ```bash
   python3 $TOOLS/d4-check.py post --file $FILE
   ```

   Expect 11 OK lines with `equals_entry=yes updated_at=kept markers=-`, then the closing line `all rows as expected`. The exit code is 1 if any row needs a look.

2. **HTML** (template pages aren't cached; the gallery is cached for up to 1 h):

   ```bash
   python3 $TOOLS/d4-check.py html --file $FILE --checkout $CHECKOUT
   ```

   - It scans `/templates`, the 11 template pages and the pages that list one of them as related: 15 pages at the file's commit. Expect 0 markers.
   - A page's own phrases count only on that page: "לביטוח לאומי" is also part of the official name, "המוסד לביטוח לאומי", which the form-250, form-501 and form-101 pages use.
   - Before the ship, the confirmation letter's page shows its row's phrases in the form it renders. A 0 there shows D4 reached the page.

3. **D1's and D2's DB snippets** (optional) now see the rows D4 rewrote as changed: their rollback dry runs skip them with `changed since this file was applied`. That is expected: D4's snapshots hold their copy.

## Rollback

- **To roll back, ship a follow-up migration through preflight.** It uses `2026_11_12_200000`'s `runCommand` body with `['--rollback' => true]`, plus `'--only' => 'slug,slug'` for a partial rollback. It gives each row that still holds D4's copy the copy it replaced, consumes the snapshot and leaves `updated_at` alone.
- **Roll back in layers.** While a row holds D4's copy, D2's and D1's rollbacks skip it. Seven of these rows hold D1's copy under D4's (form-101, 116, 119, 135, 1345, 5329 and the termination letter), and form-119 holds D2's between them. To take a row further back, roll back D4 first, then D2, then D1; one migration can run them in that order.
- **Don't use `migrate:rollback`.** It reverts the whole last batch, and after a later deploy it no longer reaches this migration at all.
