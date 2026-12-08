---
version: 1
slug: "client-pages-forms-slug-show-batch-fill-vue"
primary_target: "client/pages/forms/[slug]/show/batch-fill.vue"
related_targets: ["client/components/batch-fill","client/lib/batch-fill","client/pages/forms/[slug]/show.vue","client/components/open/forms/components/form-components/AiChatBatchFillCard.vue"]
---

# Surface brief: Batch fill tab ("The Ledger")

Primary target: `client/pages/forms/[slug]/show/batch-fill.vue`
Related: `client/components/batch-fill/**`, `client/lib/batch-fill/**`, the tab in `client/pages/forms/[slug]/show.vue`, the FormChat card `AiChatBatchFillCard.vue`.
Mode: **Operate**. Visual authority: Formy's established world (DESIGN.md, `client/css/tokens.css`, PRODUCT.md principles). This is a whole new surface inside that world, not a rebrand.

## Job and audience
- **Who arrives.** A form owner who issues the same document to a stable group again and again. The reference case is a volunteer house-committee treasurer, often on a phone, with 10 to 60 apartments, who knows Excel but no technical terms. Other owners: kindergarten and club fees, course certificates, attendance and membership confirmations.
- **Scene.** Once a month, after money comes in, they work out who paid and give each payer a numbered receipt. Today that is one form at a time, or a paper receipt book.
- **Job.** Keep the roster once. Each month, tick who is in this round, say what is the same for everyone, and get one ordinary response per row: its own running number, PDF, email copy and integrations. Nobody receives a link.

## Outcome and proof
- **Success moment.** The treasurer opens the tab on the 1st and sees every apartment with its last receipt. One tap filters to "no response since 1.11". They tick the payers, set "עבור: נובמבר 2026", and confirm a sheet that says exactly what will happen. Each row then turns into "#143 · PDF" in list order, and one ZIP holds all the receipts.
- **Product truth to show.** The form's own fields as columns. Real running numbers, from the pipeline and the parallel session's formatter. Real message counts and SMS credits. Morning named before it issues anything. Every claim on this surface is computed by the server.
- **Anti-goals.**
  - A second responses table.
  - A spreadsheet clone with formulas.
  - A wizard that makes a monthly repeat user click through five steps.
  - Any path where the owner signs, or seems to sign, for someone else.
  - Any message that leaves without the confirm sheet having named it.

## Selected direction: The Ledger (ledger in place)
**Decision record.**
- The concept seed was run with scope surface, mode operate, key 168cb300. It dealt three of seven grounded structures:
  - a draft stack (the lead);
  - a stepper;
  - a ledger in place.
- The user delegated the choice: "think hard, do research and find the best choice for me".

**Why the ledger.** The research report is summarised here, with the sources named.
- **This is a repeated monthly task by the same Excel-literate person.**
  - NN/g ("Wizards"; heuristic #7): wizards suit novices and infrequent tasks, and become "annoying and overly controlling" when repeated. They make it hard to compare across steps or to stop and resume.
  - GOV.UK groups questions for users "who need to repeat and switch between tasks quickly".
- **Spreadsheet merge tools keep each row's status in the roster.** YAMM's merge status column and Google's Apps Script mail merge do this, and re-runs skip rows that are already done. Word keeps the document tied to the list "for your next bulk mailing".
- **Israeli house-committee apps already show this job as a ledger.** שכנים, Vaadly and הלובי use apartments × months tables, colour-coded paid or overdue, with "סימון תשלום בלחיצה, כולל הפקת קבלה ממוספרת". QuickBooks batch invoicing is a grid with one row per invoice.
- **None of the tools reviewed uses a stack of document cards as its main batch screen.** Cards are less scannable than lists, which matters at 60 rows.
- **The stepper would make the user re-pick the same people every month.** That is exactly the repetition cost NN/g warns about.

**Structure.** One roster grid is the whole tab. Its rows are the list. Its columns, in reading order, are:
1. the tick;
2. the list's columns, with the first one sticky;
3. the values shared by every row, shown muted as inherited;
4. a status column.

Above the grid sits the shared-values panel "ערכים לכל השורות", then one toolbar line holding the status filter, search, and the selection count. Below it, one sticky bar holds the count, the totals and the single primary action. The run happens on the same rows: after confirmation each ticked row's status cell walks from pending to created ("#143 · PDF · תגובה") or failed ("סכום חסר · ניסיון חוזר"). Editing the list is a deliberate mode of the same grid ("עריכת הרשימה": columns, rows, paste, import, undo, then save or cancel). It is never an accident of typing in a run.

**Raises taken from the structures not chosen.**
- *From the draft stack: the output is tangible before it exists.*
  - Ticked rows show their expected number in the status cell, a quiet "#143 צפוי" in list order, so the numbering is read before it is confirmed.
  - "תצוגה מקדימה" opens the exact PDF (`buildPdfDocument` and `PdfDocumentRenderer`) with that number.
  - The preview pages record by record through the ticked rows (‹ ›, the way Word's merge preview does), so the treasurer can check three receipts in ten seconds.
  - A row that carries an override shows a small "רק בסבב הזה" mark, its draft marker.
- *From the stepper: the first time is taught, and the commit is checked.*
  - The empty state is a short numbered path in one screen: "1. מדביקים את הרשימה · 2. מסמנים מי בסבב · 3. Formy יוצרת תגובה לכל שורה". It ends in a ready paste box. This is a one-time guided setup, as in Autocrat.
  - The confirmation is a mandatory check-answers sheet, as in GOV.UK. Its numbered sections give count, numbers, totals, shared values, overrides and messages. Its button names the action: "יצירת 12 תגובות".
  - Nothing else steps.

**Risk controls the research surfaced.**
- **Selection scope is always stated.** The bar reads "12 נבחרו · ₪4,200 · 3 מוסתרים בסינון". "בחירת כל המסוננים" says what it covers.
- **One-off and permanent are visibly different.** An override is marked "רק בסבב הזה". List editing is a separate mode with its own header, save and cancel.
- **The default view answers the monthly question.** The "בלי תגובה מאז" filter is on, set to the 1st of the month in Israel time. Shared values the owner is likely to reuse are prefilled and labelled "מהפעם הקודמת". Values likely to change by period are only suggested.
- **Partial failure keeps each row's status.** "ניסיון חוזר רק לשורות שנכשלו". A number is allocated only when its response commits, so a failed row leaves no gap.
- **Phones never stack sheets.** Moving from the row sheet to the preview replaces the sheet; it doesn't stack another on top. From 640px the preview is a non-modal side panel, as the users inspector is, so the grid stays usable beside it.
- **RTL.** The frozen column is the start (right-hand) column.

**Signature interaction: the ledger turns into receipts.**
- The status column carries the run. It is fixed width, so nothing shifts.
- The cell moves from "#143 צפוי" (ink-muted) to a spinner, then to "✓ #143" in done green.
  - The check scales from 0.6 to 1 and fades in over `--dur` on `--ease-out`.
  - A failure sets the reason and a retry in the same cell.
- The sticky bar's progress line counts "נוצרו 7 מתוך 12".
- At the end, one summary strip above the grid offers "הורדת כל ה-PDF (ZIP)", "פתיחה בתגובות" and "סבב חדש".
- Under reduced motion every state change is instant.

**Motion grammar.** Motion conveys state only.
- The created check and the progress fill.
- Sheets enter and leave on `--dur-slow` and `--ease-out`.
- Buttons get `:active` press feedback.
- Selected rows change their tint over `--dur-fast`, with transitions rather than keyframes so they can be interrupted.
- The active cell moves instantly under the keyboard.
- Nothing moves on load.

## FIRST VIEWPORT (desktop 1280×800, an eligible form with a 32-row list, 1 November)
- **Header line.** List meta "הרשימה · 32 שורות · נשמרה לפני 3 ימים". At the inline end, "עריכת הרשימה" (outline) and an overflow menu: CSV download, delete the list, help.
- **The panel "ערכים לכל השורות"** is expanded:
  - "תאריך קבלת התשלום: היום".
  - "עבור" is empty, with the suggestion chip "בפעם הקודמת: אוקטובר 2026", which fills it only on a tap.
  - "סוג התשלום" and "התקבל על ידי" are filled and tagged "מהפעם הקודמת".
  - "מספר קבלה · אוטומטי".
- **The toolbar**:
  - the filter chip "בלי תגובה מאז 1.11.2026", which is on;
  - search;
  - "בחירת כל המסוננים";
  - the count "0 מתוך 18 נבחרו".
- **The grid's** first visible rows and sticky header.
- **The sticky bar** is quiet until something is ticked. Then it reads "12 נבחרו · סכום ₪4,200" next to "תצוגה מקדימה" and "בדיקה ויצירה".

## Layout and responsiveness
- **≥1024px.** A full grid inside the show page's `max-w-6xl` column. Above 100 rows it is virtualised (`@tanstack/vue-virtual`). Rows are 44px. The header is sticky; the tick and the first list column are sticky at the inline start. The grid frame is rounded-xl with a hairline edge, and its header sits on muted surface.
  - Numeric columns: tabular numerals, end-aligned.
  - Emails, phones, numbers and dates are bidi-isolated (`lib/bidi.js`, `<bdi>`).
  - Long names truncate, with the full text in a tooltip and in the row sheet.
- **640 to 1023px.** The same grid, scrolling horizontally inside its frame with the sticky first column. The panel collapses to a one-line summary.
- **<640px.** Rows become cards:
  - a 44px tick zone at the inline start;
  - the first column value, clamped to 2 lines;
  - a secondary line of the other values joined by "·";
  - a status line.

  Tapping a card opens a `UDrawer` bottom sheet with that row's values for this round: one-off overrides, a preview button, and "לעדכן גם ברשימה". The panel collapses to a summary that names any missing required shared value. The filter chips scroll in one row. The sticky bar keeps count, totals and the primary action. The confirm sheet is a full-height drawer.

## States and ranges
Every state is designed:
- **First run, no list.** The empty state teaches the numbered path, holds a ready paste box (Excel or Google Sheets), offers CSV, contacts and manual entry, and offers a CSV template built from the eligible fields.
- **Import preview before commit.** Detected header mapping (field chips, editable). Normalised values ("1,450" → 1450, "₪350" → 350). Problems shown per cell: unknown option, invalid email or date, a ragged row. Then "הוספה לרשימה" or "החלפת הרשימה".
- **Loading.** A skeleton of the panel, the toolbar and 8 rows.
- **Validation errors after "בדיקה".** A cell gets a red 700 underline, an icon and its message. The bar reads "3 שורות עם שגיאות · מעבר לראשונה", and the first error takes focus.
- **Partial failure.** A summary of what was created and what failed. Failed rows stay editable as overrides, with "ניסיון חוזר ל-2 שורות".
- **Run paused.** On the invite-cap hourly allowance it says "ממשיך אוטומטית ב-22:00", with cancel. If the form changed, it offers "בדיקה מחדש והמשך". It also pauses if the plan changed or permission was lost.
- **Plan-locked (Free).** The tab is visible. The state explains the feature in one paragraph with a static sample of the ledger, and the upgrade goes through `usePlanLimitUpgrade`. Checkout never opens when the deployment can't provide the feature.
- **Ineligible form.** The blocking reasons are listed in plain Hebrew. A signing form points to "שליחה מרוכזת" ("the owner never signs on someone's behalf"). A list that already exists stays readable, with this notice.
- **Readonly.** The tab is hidden and a direct URL is blocked.
- **Concurrent edit (409).** A banner names who saved and when, with "טעינת הגרסה העדכנית" or "שמירה בכל זאת".
- **Network failure.** The run continues on the server, and the page shows "מנסה להתחבר שוב" and resumes polling.
- **Ranges.** 1 row: sums and counts in the singular. 500 ticked: virtualised, with the totals still live. A 1,000-row list cap.

## Copy
Hebrew first, plain words, consistent with existing terms: תגובות, שליחה מרוכזת, שליחת עותק מהטופס, Morning. English translations go in `en.json`.
- The tab is "מילוי מרוכז", the list "הרשימה", a run "סבב".
- The primary action is "בדיקה ויצירה". After a clean check, the sheet's action is "יצירת 12 תגובות".
- The confirm sheet's sections, in order:
  1. "מה ייווצר": count, expected numbers, list order, and the public-interleave caveat.
  2. "מה יישלח": switches with counts for owner notifications, copies to the email field, and SMS with credits left.
  3. "מה יפעל בכל תגובה": integrations, with Morning as a warning alert and a required acknowledgement.
  4. "חשוב לדעת": a response can be deleted later; a message that was sent can't be recalled.

## Interaction contract (grid)
- `role="grid"`, a single tab stop, roving focus. Arrows follow RTL visual order.
- Keys:
  - Home and End go to the row's ends; Ctrl+Home and Ctrl+End go to the grid's ends.
  - Space ticks the row.
  - Enter or F2 edits the cell. Typing starts an edit that replaces the value.
  - Esc cancels the edit.
  - Delete clears the cell (list mode only, undoable).
  - Ctrl+Z and Ctrl+Shift+Z undo and redo.
  - Ctrl+V pastes a block at the active cell. In list mode it writes values; in a run it writes overrides.
- One floating editor; a cell never becomes an input.
- Assistive technology:
  - Rows carry `aria-selected` while a round is being set up; invalid cells carry `aria-invalid` and `aria-describedby`.
  - A polite status region reads the count and totals, debounced. Progress is announced at milestones and at completion.
  - Sheets are labelled dialogs that trap and return focus.
- Every target is at least 44px.

## Constraints
- Nuxt UI v3, existing tokens and components. Use `UDrawer` for phone sheets, the bulk-send sticky bar pattern for the bar, and `UAlert` colours from `app.config.ts`. No new global tokens and no new type family, hue or radius stop.
- Server data only for counts, numbers, capacity and consequences.
- Don't build numbering: use the pipeline value and the parallel session's formatter.
- Data is personal: no names in analytics, nothing in URLs, CSV download is client-side.
- Reuse `lib/bulk-send/recipients.js` parsing (extended with a `reserved` option), not a fork.

## Workflow
Impeccable new-work section 3, "Create a whole surface inside an established world". The seed was dealt and the choice delegated by the user, then decided after research. Code-led: no image generation is available without a third-party service, so no comps. The finish reviewer audits the FIRST VIEWPORT, the signature interaction and the motion grammar in behaviour. Order: build, then critique → audit → harden (a11y-israel, emil-design-eng) → polish, in bounded passes, then the detector, the finish review and its fixes, and the documenter if DESIGN.md gains reusable patterns (the ledger status cell, the grid's keyboard contract).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
