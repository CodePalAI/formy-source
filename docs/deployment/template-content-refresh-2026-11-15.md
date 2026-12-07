# Template content refresh 2026-11-15 (D5): deploy runbook

D5 rewrites 28 system template rows in production with the copy their pages render now, and turns off "save and continue later" in the forms of five templates. The rows still held copy the pages had dropped, so the readers of the raw rows (the API, the MCP template tools and the AI template prompts) still served it, and where a page shows its row's words, so did the page:

- **25 rows offer a feature above Free without its plan, offer one Formy doesn't serve, or hedge on the plan** ([B8.2's decision log](../seo/decision-log/2026-11-15-other-plan-gates-named.md)). Twenty offer file uploads or photos with no plan named; uploads start at Lite (`api/config/plans.php:264`). Four offer Formy's Zapier app, which Formy doesn't serve; two more name Zapier beside webhooks, which is the webhook path. photo-video-publication-consent hedges on Free's 30 fields (`:137`, "עשויה לדרוש מסלול גבוה יותר"). maintenance-agreement hedges signing on the plan ("ובהתאם למסלול הנוכחי"), which every plan has (`:203`); Free allows 5 signed documents a calendar month and 3 signing steps (`:135`, `:170`). Two carry the lines B8.1 left to this change ([its log](../seo/decision-log/2026-11-14-plan-gated-features-named.md), "Template rows"): political-petition's "התראות לצוות" and pest-control-log's "נשלח אוטומטית למייל הלקוח".
  - **subcontractor-agreement's row** is one of the twenty: its summary offers the documents the contractor attaches with no plan named. Its content file names the plan since 84f5263d8, but the page's lead is the row's summary, so production's page still shows that line without it. The row also still relays the Ministry of Labor's pages on www.gov.il, which its page stopped citing on 2026-11-14.
  - **maintenance-agreement's row** holds its hedge in its description. Its content file has said signing is on every plan since 063db8d65 (in a sentence of its own since 4b85fba74), but the page has no Hebrew description or page file over the row's, so production's page still shows the hedge.
- **Six rows differ from their pages with no claim.** D5 syncs three of them:
  - **health-declaration's row** is older than its page (9 → 11 guide sections, 8 → 11 FAQ entries), and its form takes this change's `save_for_later` edit.
  - **game-merchandise-purchase and work-completion-confirmation** are the two of B8.1's eight sync templates that have a database row, and their rows still held the copy from before B8.1. Of B8.1's other six, construction-change-order has no row and five are served from the upstream catalog, which no refresh can write.
  - gym-health-declaration, mortgage-pre-approval-application and rental-extension-addendum are left for a later sync.
- **Five forms stop offering "save and continue later":** health-declaration, employee-onboarding, performance-evaluation, employee-performance-appraisal and purchase-order. Their structures already turn off autosave and partial responses (`auto_save` and `enable_partial_submissions` false); they now carry `"save_for_later": false` next to them. Only forms made after the deploy get it.

D5 uses D1's command, guards and deploy path. [The D1 runbook](template-content-hotfix-2026-10-14.md) describes them: the command, what happens during the deploy, the `skip` lines and why production has no shell. [The D2 runbook](template-content-refresh-2026-10-16.md) describes the layered rollback, and [the D4 runbook](template-content-refresh-2026-11-12.md) is the model for this one. This runbook covers only what differs.

`docs/deployment/template-content-refresh-2026-11-15/d5-check.py` is the read-only checker, with D2's three modes: `pre`, `post` and `html`. Run it from a scratch directory outside the checkout.

```bash
CHECKOUT=<checkout of the commit you ship>
TOOLS=$CHECKOUT/docs/deployment/template-content-refresh-2026-11-15
FILE=$CHECKOUT/api/resources/data/forms/templates/content-refresh-2026-11-15.json
mkdir -p ~/d5-checks && cd ~/d5-checks
```

## What ships

| Piece | Effect |
| --- | --- |
| `api/resources/data/forms/templates/content-refresh-2026-11-15.json` | 28 entries with all 5 columns, rendered from the page as this change ships it (the commit in its `source_commit`, 054c99e0b, plus this change's edit to health-declaration's form): the production row merged with the content file's fallback, then the Hebrew layer, then the page override, with the empty `rows`/`columns`/`options` arrays the renderer adds left out. With a row that holds its entry, each page renders exactly that entry. Three columns are ones the page shows straight from the row, and there the entry takes the content file's fallback: health-declaration's form, with this change's edit, subcontractor-agreement's summary, which names the plan for the documents, and maintenance-agreement's description, which has signing on every plan. |
| `2026_11_15_050000_apply_template_content_refresh_b82` | Runs `formy:apply-template-content` on that file and logs each output line with the prefix `Template content refresh: `. Its `down()` runs `--rollback`. |
| `api/tests/Feature/Templates/TemplateContentRefreshB82Test.php` | Pins the columns D5 changes against the digests of production's rows read on 2026-11-15, and that no claim line the rows held comes back. It checks that a fresh database seeds the rows as the entries read and that a second run changes nothing. A form made from each of the five templates gets `save_for_later` false, and a form made before the change keeps its own value. It also covers the layered rollback for the eleven rows D1, D2 or D4 wrote first. |
| `TemplateContentHotfixTest.php`, `TemplateContentRefreshTest.php`, `TemplateContentRefreshOfficialFormsTest.php` | D1's, D2's and D4's dry-run checks leave the rows D5 rewrites to D5's test, and their rollback checks roll back D5 first. |
| 26 content files in `client/data/templates/content/` | Each entry's `fallback` layer now equals its entry (subcontractor-agreement's and maintenance-agreement's already did), so a database seeded from the files (local, CI, a new environment) gets the rows production gets. |
| 5 content files | `"save_for_later": false` in the layer that carries `auto_save`: the `template.structure` of the three templates Formy owns, purchase-order's `he.structure` and health-declaration's `fallback.structure`. |
| `client/test/nuxt/gsc-recovery-template-fields.spec.ts`, `client/test/unit/template-route-seo.test.ts`, `client/test/unit/form-119-evidence-boundaries.test.ts`, `client/test/unit/photo-video-publication-consent-template.spec.ts`, `client/test/unit/appraisal-template-field-integrity.spec.ts`, `client/test/nuxt/purchase-order-template-defaults.spec.ts`, `client/test/e2e/purchase-order-template-defaults.spec.ts` | The first four read the fallbacks: health-declaration's fallback FAQ is now its page's 11 entries, not its Hebrew layer's 8, which a render without its page file still shows; form-119's fallback names its typed-name field "אישור בשם מלא", as its Hebrew layer does; and photo-video-publication-consent's guide gives Free's limit of 30 fields and the template's 51. The other three expect `save_for_later` false: in the appraisal template's form, in purchase-order's defaults and in the form the purchase-order end-to-end test creates. |

| Slug | Row id | Columns D5 writes | What changes |
| --- | --- | --- | --- |
| political-petition-form-template | 34 | all five | "Political Petition Form Template" becomes the page's Hebrew, "תבנית לטופס עצומה פוליטית": the guide (3 → 11 sections), the FAQ (6 → 8 entries) and a Hebrew right-to-left form (7 → 9 fields). Gone: "התראות לצוות" (B8.1) and "webhook or Zapier-style workflows". |
| pest-control-log-form-template | 33 | all five | "תבנית ליומן הדברה דיגיטלי" becomes "יומן הדברה דיגיטלי". The guide and FAQ name the plan next to photos ("(ממסלול לייט)"), and the report is a PDF "שאפשר למסור ללקוח", where the row said it is "נשלח אוטומטית למייל הלקוח" (B8.1). The sentences on what Formy offers (a copy of the template, a logo and branding) are dropped from the guide and the FAQ, and the summary follows the page. The form only gains `language` he. |
| alumni-awards-nomination-template | 1 | all five | "Alumni Awards Nomination Template" becomes "תבנית לטופס מועמדות לפרסי בוגרים": the guide (3 → 2 sections), the FAQ (5 → 4 entries) and a Hebrew form (11 → 13 fields). Gone: "webhooks and Zapier", and supporting files with no plan ("לקבל קבצים תומכים"). |
| alumni-testimonial-submission-form-template | 2 | all five | Becomes "תבנית לטופס המלצות בוגרים וסיפורי הצלחה": the guide (3 → 6 sections), the FAQ (5 → 6 entries) and a Hebrew form (6 → 11 fields). Gone: "webhooks and Zapier integration" and "תשובות וקבצים במקום אחד". |
| alumni-transcript-request-form-template | 3 | all five | Becomes "תבנית לטופס בקשת גיליון ציונים לבוגרים": the FAQ (5 → 4 entries) and a Hebrew form (12 → 11 fields). Gone: "supporting files in one clear flow" and "אפשר להוסיף העלאת מסמך מזהה". |
| contract-proposal-submission-form-template | 8 | all five | Becomes "תבנית לטופס הגשת הצעת חוזה": the page's Hebrew guide, an FAQ (0 → 4 entries) and a Hebrew form (14 fields). Gone: "and supporting files in one contract proposal intake form". The summary names the plan next to the documents ("(ממסלול לייט)"). |
| customer-onboarding-form-template | 9 | all five | Becomes "תבנית לטופס קליטת לקוח חדש": the guide (1 → 6 sections), the FAQ in Hebrew (5 entries) and a Hebrew form (11 fields). Gone: "business needs and documents" and "any documents you need". The summary and the guide name the plan next to the documents ("(ממסלול לייט)"). |
| cybersecurity-incident-report-form-template | 10 | all five | Becomes "תבנית לטופס דיווח על אירוע סייבר": the guide (4 → 3 sections), the FAQ (5 → 4 entries) and a Hebrew form (8 fields). Gone: "any screenshots, files, or logs" and "לקבל קבצים תומכים ולחבר". |
| form-116 | 16 | description | The guide names the plan next to the payslips and documents the client attaches, twice: "(מהמסלול לייט ומעלה)". |
| form-119 | 17 | description | The same, three times, next to the eligibility approval the employee attaches ("אישור הזכאות"). |
| form-1345 | 18 | description | The same, once, next to "וצירוף מסמכים". |
| form-1346 | 19 | description | The same, once, next to "מצרף מסמכים". |
| form-250 | 20 | description | "ומסמכים ותמונות (ממסלול לייט ומעלה)". |
| form-5329 | 22 | description | "(העלאת קבצים דורשת מסלול Lite ומעלה)", next to the documents the client attaches. |
| hardware-or-software-purchase-request-form-template | 26 | all five | Becomes "תבנית לטופס בקשת רכש חומרה או תוכנה": the guide (4 → 3 sections), the FAQ (5 → 4 entries) and a Hebrew form (8 → 13 fields). Gone: "webhook or Zapier integration". The guide and the FAQ name the plan next to the files ("(ממסלול לייט)"). |
| job-application-form-template | 28 | all five | Becomes "תבנית לטופס מועמדות לעבודה": an FAQ (0 → 4 entries) and a Hebrew form (9 fields). Gone: "webhook or Zapier integration". |
| maintenance-agreement-form-template | 61 | description | One sentence of the guide: the hedge on signing, "ובהתאם למסלול הנוכחי", becomes "חתימה זמינה בכל המסלולים, ובמסלול Free עד 5 מסמכים חתומים בחודש קלנדרי ועד 3 שלבי חתימה בסבב", as the content file has it. The guide is the row's description, which the page shows from the row, so the entry takes it from the content file. |
| photo-video-publication-consent-form-template | 58 | description | The hedge becomes the limit and the plan: Free allows 30 fields, so copying the whole template, "עם 51 השדות שבה, דורשת מסלול Lite ומעלה". The guide also takes what the page added since the row was written: section 2(6) of the Privacy Protection Law with a sample record, sections 33 and 35 of the Copyright Law, and other related forms. |
| trade-in-valuation-request-form-template | 41 | short_description, description, questions | Photos name their plan ("(ממסלול Lite)") in the summary, guide and FAQ. The paragraph on what Formy offers and the FAQ entry "למה כדאי להשתמש ב-Formy?" are dropped (FAQ 6 → 5). |
| transaction-dispute-resolution-form-template | 42 | all five | Becomes "תבנית לטופס בירור מחלוקת על עסקה": the guide (4 → 3 sections), the FAQ (5 → 4 entries) and a Hebrew form (8 fields). Gone: "webhook or Zapier integration" and "לקבל קבצים תומכים ולרכז". The guide and the FAQ name the plan next to the documents ("(ממסלול לייט)"). |
| vehicle-damage-report-form-template | 43 | short_description, description, questions, structure | Photos name their plan ("(ממסלול Lite ומעלה)") in the summary, guide and FAQ, and the sentences on what Formy offers are dropped. In the form, one placeholder follows the page ("למשל: צומת הרצל ובן גוריון, חיפה"). |
| vehicle-handover-form-template | 44 | description, questions | Photos name their plan ("(ממסלול Lite)") in the guide and FAQ, and the sentences on what Formy offers are dropped. |
| vehicle-inspection-checklist-form-template | 45 | short_description, description, questions | The same, with "(ממסלול Lite)" in the summary too. |
| work-log-form-template | 49 | short_description, description, questions, structure | The summary, the guide (8 → 11 sections) and the 6 FAQ entries follow the page, which leads with a blank log to print and names the plan next to photos ("Lite ומעלה"). In the form, the description, the thank-you text, 8 help texts, 7 placeholders and a text block follow the page, and it gains `language` he. |
| subcontractor-agreement-form-template | 65 | short_description, description, questions | The guide and an FAQ answer drop the Ministry of Labor and its three www.gov.il pages (6 mentions of "משרד העבודה" go). The four sources the page cites stay: three Knesset PDFs and the law on Nevo. The summary, the guide and the FAQ name the plan next to the documents the contractor attaches ("מצרף מסמכים (ממסלול לייט)"). The summary is the page's lead, which the page shows from the row, so the entry takes it from the content file. |
| health-declaration-form-template | 60 | description, questions, structure | The guide (9 → 11 sections) and the FAQ (8 → 11 entries) follow the page: the Ministry of Education's requirement for day camps, the notice at the top of the form, automatic deletion and where declarations are kept; the privacy question goes. The form gets `save_for_later` false. |
| game-merchandise-purchase-form-template | 23 | all five | "Game Merchandise Purchase Form Template" becomes "תבנית לטופס רכישת מרצ' גיימינג": a guide (0 → 9 sections), the FAQ (5 entries) and a Hebrew form (11 fields, one field id swapped for the page's). |
| work-completion-confirmation-form-template | 48 | short_description, description, questions, structure | The guide (1 → 8 sections) and an FAQ (0 → 9 entries) follow the page. In the form, the description, the buttons, the thank-you text, 10 help texts and 3 placeholders follow the page, and it gains `language` he. |
| employee-onboarding-form-template | none (owned) | none | Served from its content file, so the deploy changes the API's copy, not a row: the form gets `save_for_later` false. |
| performance-evaluation-form-template | none (owned) | none | The same. |
| employee-performance-appraisal-form-template | none (owned) | none | The same. |
| purchase-order-form-template | none (upstream 77) | none | Production serves upstream OpnForm's 2023 English record, which no refresh can write (`TemplateController::show`, `api/app/Http/Controllers/Forms/TemplateController.php:533-541`), so there is no entry. The page and "use this template" put the Hebrew layer's `he.structure` over it (`mergeTranslatedStructure`, `client/lib/templates/template-localization.js:191`), so a form made from the page gets `save_for_later` false. The API and the MCP tools keep upstream's record, with none of the three keys. |

- **25 pages don't change with the row.** Every column D5 writes for them is one their Hebrew layer or page file replaces, so the render is the same with either row (render-vs-row against production's rows, 2026-11-15).
- **health-declaration's page does, in one key.** It has no Hebrew form of its own, so its page, its form preview and "use this template" render the row's form. Until D5 runs they carry `save_for_later` true; nothing on the page shows it.
- **subcontractor-agreement's page does, in its lead.** It has no Hebrew summary and no page file, so its lead is the row's `short_description` (`templateLead`, `client/pages/templates/[slug].vue:1091`). Until D5 runs, production's page offers the documents there with no plan ("מצרף מסמכים וחותם"); after it, the lead says what its content file says.
- **maintenance-agreement's page does, in its guide.** It has no Hebrew description and no page file, so its guide is the row's `description` (`resolveInheritedProse`, `client/lib/templates/template-localization.js:267`; `safeTemplateDescription`, `client/pages/templates/[slug].vue:1105`). Until D5 runs, production's page hedges signing on the plan ("ובהתאם למסלול הנוכחי"); after it, the guide says what its content file says: signing on every plan, with Free's limits.
- **Existing forms are not affected.** A form keeps its own copy of the structure; `save_for_later` defaults to true only for a form that doesn't say (`api/app/Models/Forms/Form.php:222`). D5's test makes forms before the migration and checks that it leaves them as they were.
- **No page shows the setting.** A template page renders its form in template mode, where the "save and continue later" action never shows (`client/lib/forms/save-for-later.js:115`), and the key is not among the settings that make a phone figure (`TEMPLATE_IMAGE_SETTINGS`, `client/lib/seo/template-page-images.js:26`).
- **Five heroes and two figures hide until they are drawn again.** No form a template page renders changes, but the images check reads the content files (`templateContentInputs` and `templateFormInputs`, `client/lib/seo/template-page-images.js:75` and `:92`), so the new fallback layers make it count some images as older than their pages. A page that is not a template page hides such an image (`client/scripts/seo/page-images/stale.mjs:41-44`): the heroes of /solutions/agency-forms and /solutions/forms-for-accountants (customer-onboarding's phone), /solutions/digital-forms (work-log's), /solutions/field-service-forms (work-completion-confirmation's and work-log's) and /templates/israeli-government-forms (forms 116, 250 and 119), and the phone figures in /blog/form-116-explained and /blog/form-119-explained. Each comes back once it is drawn again after the deploy (`npm run seo:images:render -- --only <path>`). The check also warns for 21 template pages, which keep their images: a template page compares the form it renders with its images (`client/composables/useTemplatePageImages.js:28`), and that form doesn't change. The D5 report lists them.
- **Dates.** The lastmod generator doesn't read `api/resources`, so the refresh file moves no page's lastmod. The content files do date their pages. The commit changes 30 of them and names a Lastmod-Neutral manifest for the 25 of those pages whose render doesn't change (subcontractor-agreement's and maintenance-agreement's files are not among the 30: the lead of the one and the guide of the other change with the row, and the commits that changed their files dated their pages, 84f5263d8 and 4b85fba74). health-declaration's page, the three owned templates and purchase-order are left out of it, because the form they serve changes.

## 1. Pre-check (within about 1 h before the push)

```bash
python3 $TOOLS/d5-check.py pre --file $FILE
```

- Expect 28 `OK` lines, then 5 `SFL` lines, then `28/28 rows will be written as the runbook expects`. This saves `d5-baseline.json`, which `post` reads back.
- Each `OK` line should show `source=db`, `unedited=True`, `will_change` equal to the table's columns and `as_read_2026_11_15=yes`: the row still holds what it held when the file was cut.
- `markers` counts the claim lines each row still holds, as found/expected: `2/2` or `1/1` for each of the 25 claim rows but subcontractor-agreement, which shows `3/3`: its upload line, "מצרף מסמכים וחותם", and its two ministry markers, "www.gov.il" and "משרד העבודה". health-declaration, game-merchandise-purchase and work-completion-confirmation show `-`.
- The `SFL` lines show where each of the five templates is served from today, with the `save_for_later` the API serves: `source=owned` for the three owned templates, `source=db` for health-declaration and `source=upstream` for purchase-order, all `save_for_later=absent`.
- **`as_read_2026_11_15=NO: <columns>`:** something wrote the row after the file was cut. The command still writes it if the row is unedited (`unedited=True`), but find out what wrote it first.
- D1's runbook explains `unedited=False`, `creator=<id>` and `owned=True`.

Rehearsal: 2026-11-15 14:14:07 to 14:14:58 IST, with this change's file on the words' tip, the tree of 054c99e0b (earlier cuts passed at 05:52, 08:53 and 10:17 on earlier bases of the words, and at 11:06 and 11:56 on this base, before form-1346 and then maintenance-agreement joined). The result was 28/28 OK, every row `source=db` and `as_read_2026_11_15=yes`, the markers as above, and the five `SFL` lines as above.

## 2. Deploy log (CloudWatch `/ecs/formy/api`, about 5 min after rollout)

```bash
aws logs filter-log-events --log-group-name /ecs/formy/api --start-time <deploy start, epoch ms> \
  --filter-pattern '"Template content refresh"' --query 'events[].message' --output text
```

Expect one `update` line per slug, in the order of the table, each followed by indented per-field diffs:

```text
Template content refresh: update political-petition-form-template (name, short_description, description, questions, structure)
Template content refresh: update pest-control-log-form-template (name, short_description, description, questions, structure)
Template content refresh: update alumni-awards-nomination-template (name, short_description, description, questions, structure)
Template content refresh: update alumni-testimonial-submission-form-template (name, short_description, description, questions, structure)
Template content refresh: update alumni-transcript-request-form-template (name, short_description, description, questions, structure)
Template content refresh: update contract-proposal-submission-form-template (name, short_description, description, questions, structure)
Template content refresh: update customer-onboarding-form-template (name, short_description, description, questions, structure)
Template content refresh: update cybersecurity-incident-report-form-template (name, short_description, description, questions, structure)
Template content refresh: update form-116 (description)
Template content refresh: update form-119 (description)
Template content refresh: update form-1345 (description)
Template content refresh: update form-1346 (description)
Template content refresh: update form-250 (description)
Template content refresh: update form-5329 (description)
Template content refresh: update hardware-or-software-purchase-request-form-template (name, short_description, description, questions, structure)
Template content refresh: update job-application-form-template (name, short_description, description, questions, structure)
Template content refresh: update maintenance-agreement-form-template (description)
Template content refresh: update photo-video-publication-consent-form-template (description)
Template content refresh: update trade-in-valuation-request-form-template (short_description, description, questions)
Template content refresh: update transaction-dispute-resolution-form-template (name, short_description, description, questions, structure)
Template content refresh: update vehicle-damage-report-form-template (short_description, description, questions, structure)
Template content refresh: update vehicle-handover-form-template (description, questions)
Template content refresh: update vehicle-inspection-checklist-form-template (short_description, description, questions)
Template content refresh: update work-log-form-template (short_description, description, questions, structure)
Template content refresh: update subcontractor-agreement-form-template (short_description, description, questions)
Template content refresh: update health-declaration-form-template (description, questions, structure)
Template content refresh: update game-merchandise-purchase-form-template (name, short_description, description, questions, structure)
Template content refresh: update work-completion-confirmation-form-template (short_description, description, questions, structure)
Template content refresh: Updated 28 template(s), unchanged 0, skipped 0.
```

The `skip` lines and what to do about them are in D1's runbook, step 3. The owned templates and purchase-order have no line: they aren't in the file.

## 3. Post-checks

1. **API** (T+5 min), from the directory where you ran `pre`:

   ```bash
   python3 $TOOLS/d5-check.py post --file $FILE
   ```

   - Expect 28 OK lines with `equals_entry=yes updated_at=kept markers=-`.
   - Then 5 OK lines: `save_for_later=False` for the three owned templates (`source=owned`) and health-declaration (`source=db`), and purchase-order with `source=upstream`, whose page puts the Hebrew layer's false over upstream's record, which the script can't see.
   - The closing line is `all rows as expected`. The exit code is 1 if any line needs a look.

2. **HTML** (template pages aren't cached; the gallery is cached for up to 1 h):

   ```bash
   python3 $TOOLS/d5-check.py html --file $FILE --checkout $CHECKOUT
   ```

   - It scans `/templates`, the 28 template pages and the pages that list one of them as related: 64 pages at the file's commit. Expect 0 markers.
   - A page's own lines count only on that page: "webhook or Zapier integration" is also in upstream records this refresh can't write.
   - The pages already render their Hebrew layers and page files, so this mostly shows that nothing came back. Not rehearsed: the rehearsal read only the API.

3. **D1's, D2's and D4's DB snippets** (optional) now see the rows D5 rewrote as changed: their rollback dry runs skip them with `changed since this file was applied`. That is expected: D5's snapshots hold their copy.

## Rollback

- **To roll back, ship a follow-up migration through preflight.** It uses `2026_11_15_050000`'s `runCommand` body with `['--rollback' => true]`, plus `'--only' => 'slug,slug'` for a partial rollback. It gives each row that still holds D5's copy the copy it replaced, consumes the snapshot and leaves `updated_at` alone.
- **Roll back in layers.** While a row holds D5's copy, D4's, D2's and D1's rollbacks skip it. Eleven of these rows hold earlier copy under D5's: forms 116, 119, 1345, 1346, 250 and 5329 hold D4's, the trade-in and three vehicle templates hold D2's, and health-declaration holds D1's. Further down, D1's copy lies under all of them but forms 250 and 1346, and D2's between D4's and D1's for form-119. To take a row further back, roll back D5 first, then D4, D2 and D1; one migration can run them in that order.
- **Of the five forms' setting, a rollback reaches only health-declaration's, which is in its row.** The three owned templates' copy is their content files, and purchase-order's is its Hebrew layer: a revert of the content files takes them back. Forms made in between keep `save_for_later` false.
- **Don't use `migrate:rollback`.** It reverts the whole last batch, and after a later deploy it no longer reaches this migration at all.
