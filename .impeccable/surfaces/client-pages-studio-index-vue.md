---
version: 1
slug: "client-pages-studio-index-vue"
primary_target: "client/pages/studio/index.vue"
related_targets: ["client/pages/studio/runs/[id].vue","client/pages/studio/documents/[id].vue"]
---

# Surface brief: Document Studio library ("The Library Map")

Primary target: `client/pages/studio/index.vue`
Related: `client/pages/studio/runs/[id].vue`, `client/pages/studio/documents/[id].vue`, `client/components/studio/**`
Mode: **Operate**. Visual authority: Formy's established world (DESIGN.md). This brief extends that world; it does not rebrand anything.

## Job and audience
- **Daily users:** BTL's forms team, a few non-technical editors who own about 600 fill-and-print forms (PDF/DOC/DOCX) in 33 folders. They know their forms by number and folder, not by technical terms.
- **Monday demo:** Aviv Hassidim, Michal, Lior and Shaul (BTL digital/forms). They decide whether this replaces months of manual editing.
- **Job:** ask anything about the whole library, then turn the answer into a safe bulk change inside the original files, with proof and undo.

## Outcome and proof
- **Success moment (chosen by Tomer):** they ask anything, the matching forms light up across the library, and one more sentence turns it into a safe bulk change.
- **Proof we can show:**
  - real counts from their public forms (see `golden-requests.md`): 154 mention fax without WhatsApp, 130 carry 04-8812345, and 322 use two or more ID-number wordings inside one form;
  - before/after crops with QA grades;
  - live per-form results;
  - undo.
- **Anti-goal (Tomer):** a generic ChatGPT clone, meaning a chat box with text bubbles. The library is the stage; the conversation is a trail.

## Selected direction: The Library Map
**Structure.** The whole library is always on screen as one map:
- folder blocks packed by size, each made of small page-shaped cells, one per form;
- above the map, a request bar and an answer line;
- beside it, only for something asked, a column: an answer's details (wordings, folders, quotes, imports), the docked plan, or the person's own saved questions ("השאלות שלי"). With nothing asked, there is no column and the map takes the full width.

**One geometry carries everything.** The same cells show answers (lit), saved questions (lit), clarify options (lit on hover), plan rules (lit on hover), selection (ring) and run state (flip to 🟢/🟡/🔴). There is no separate legend panel; the answer line is the legend.

**Signature interaction: the light-up.**
- When an answer, saved question or hovered option resolves, the matching cells take brand-action blue in one quick ripple across the folders, staggered by folder order and capped so the whole sweep ends within 300 ms (`cubic-bezier(0.23,1,0.32,1)`; instant under reduced motion). The rest stay ink-mist.
- During a run, each cell flips to its grade the moment its result lands.
- One exception to the 300 ms ripple, the run lens: a past request opened on the map from the history ("על המפה") sweeps its grades in along the same path, four times as wide, the last page turning within about a second; instant under reduced motion. It is the History moment of the demo, and the only page-load motion on this surface.
- Open a changed form and its old phrase visibly becomes the new one, a single cross-fade on the highlighted region.

**Interpretation sentence.** The answer line renders the code-built reading of the request as chips: count, phrase, not-phrase, folder scope, language. Editing a chip re-runs the query with no model call, instantly. This is the trust feature.

**Review as a course.** The yellow forms are a numbered course (1/12, 2/12…) walked with ← →. Each stop is a twin-column before/after (BeforeAfterViewer) with a rail of change markers between the columns and QA and legal notes in the margin.

## Calm pass (Thursday evening, Tomer: "it looks overwhelming")
A distill and quieter pass inside this contract; the thesis stands. Before: `demo-A-full.png`.
- **No checks at rest, ever.** The five built-in checks were Tomer's example questions, not things to watch unasked. A column appears only for something asked, or for the person's own saved questions, a quiet one-line list ("השאלות שלי": name and tabular count, ✕ on hover or focus; no big numbers, bars or "מתוך 564").
- **A calm map.** Cells are flat pages in one light ink-mist tone, 2 px corners (below the UI radius scale on purpose: a 10–22 px page at 4 px reads as a pill), 2 px gaps, no folded corner. Folder blocks get room (16 px down a column, 20 px across), tightening only when a column beside the map would otherwise push a page out of view. Folder names are 12.5 px medium, muted, never cut (they wrap, up to three lines, and the fit gives them the height); counts are tabular and lighter.
- **One primary action.** No helper lines; the scope line ("הבקשה תתייחס ל…") shows only with a selection and carries its count, ZIP export and clear; four short examples on one quiet text line, asked on a click, no counts until asked.

## The answered state (Friday 16.10, Tomer: "make it better in all aspects")
Distill → clarify → quieter on the moment after an answer, the critique's three P1s (27/40), inside this contract.
- **The request bar is a search box.** The question stays in it; "ניקוי" (and Esc, when nothing else is open) returns to the calm map. No trail row, no "+" or clock: the examples and the last five questions open from the empty bar; "בקשות קודמות" keeps the history.
- **Said once.** One sentence replaces the pill, the headline and the "הבנו את הבקשה כך" chips: "251 טפסים מזכירים «ביטוח לאומי» ולא «הביטוח הלאומי»". The count leads, "מתוך N" is gone, folder and language appear only when set, "+ תנאי" only on hover or focus.
- **One primary action.** "שינוי בטפסים האלה…" writes the next request about the answer's forms, with the scope said in words under the bar; nothing is selected for the person, ever.
- **Quieter state.** Lit is the brand fill alone; chosen is a hairline inside the page (white on a lit one); focus keeps the outer brand ring. The column beside the map opens for answers that are lists (wordings, folders, imports) or on "פירוט"; a plain answer leaves the map its full width. The answer line reserves one row, not three.

## One panel for a change (Friday 16.10, Drop C)
The change → preview → run → results path stays beside the map, in the dock, a column wider while it works (16rem at 1280, 20rem at 1440); the request's page keeps working for history, email and links.
- **Plan:** the legal-name decision leads (as on the request's page), then each change with a switch (saved at once), then "לא שונה אוטומטית". The forms the change was asked about stay lit; pointing at a change narrows the light.
- **Foot, always in view:** "הפקה ובדיקה" (then its three forms as grade marks, each opening before/after over the page), the email choice, "הפעלה על N מסמכים".
- **Run:** the same panel, named for the request, shows progress and "עצירת הבקשה" while the map flips; then the results: counts by grade, the course over the page (← → Esc), "אישור כל המאומתים" as the one solid action, and "ביטול כל הבקשה" always in sight.
- **Switch:** `runtimeConfig.public.studio.inlineRun` (infra's FORMY_STUDIO_INLINE_RUN); only an explicit false restores the route-based flow. Phones keep the plan-only sheet either way.

## Drop C finish review (Friday 16.10)
- **One filled action at a time, in the foot too.** Until a fresh check exists, "בדיקה על 3 טפסים" is filled and the run outlined ("מומלץ לבדוק קודם"); the email is one checkbox line. The plan above it shows whole at 1280×800 (no facts line; one line per legal choice; compact change rows), else "עוד למטה" says what is below.
- **Nothing decided for the person.** The legal choice has no preselection; the run waits for it ("קודם: מה עושים בשם המשפטי").
- **The map stays the stage while running:** the asked forms stay lit until each turns to its grade; the panel counts from the same snapshot as the map.
- **Counts as one list** (cell swatch, word, number at the end; zero rows quiet; hover picks out a grade's forms). The closing beat: after approval or undo, "«…»: 468 (היה 480)".
- **A change's mark is a highlighter** on its own line: a tint over the words and one line under them, the engine's 3 pt padding trimmed off top and bottom. No edge above or beside it, so on a tightly set page nothing reads as the line above struck through (B's real-engine check, 16.10).

## Scope and boundaries
**Release #2 (Thursday evening):**
- the Library Map component:
  - folder blocks and cells;
  - a hover/focus card with DocThumb, title, form code, folder, and the matched snippet when lit;
  - keyboard navigation, selection and the light-up;
- the request bar with 5 real example chips (4 quiet examples since the calm pass);
- the answer line in every turn state;
- the checks column, falling back to today's KPIs until `/checks` lands (retired in the calm pass: no default checks);
- the conversation trail (chips under the request bar that restore a past answer's light-up);
- a Map/Table toggle that keeps LibraryTable as the table view.

**Release #3 (Sunday morning):**
- the plan panel docked on the library, in the column beside the map while open, with rule hover lighting its cells;
- live run flips on the map;
- the review course with twin columns, change rail and margin notes;
- mobile polish;
- the finish review and documenter.

**Untouched:** the upload flow, the runs/documents routes and APIs, the access gate, export, undo semantics, and the Formy sidebar and header. AskComposerModal is retired in favour of the inline request bar; no modal as the primary path.

**Anti-goals:**
- chat bubbles as the main surface;
- decorative motion;
- colour on inactive cells;
- invented counts (every number comes from the API);
- engineering vocabulary in the UI ("rule", "regex", "JSON", "engine").

## States and ranges
- **Documents:** 0 (empty: a large upload panel, and the request bar shows its chips but stays disabled until the first upload), 1–20, 564 (typical), up to 2,000 (`runs.max_documents`).
  - Cells shrink to fit the whole library in the viewport, to a minimum of about 10×13 px.
  - Above about 1,200 documents, folders show aggregated blocks that expand on click.
- **Folders:** 1–60. Unfoldered files go in "ללא תיקייה".
- **Turn states:**
  - idle;
  - thinking (live step labels from the API, plus cancel);
  - question (one sentence that leads with the count, its phrases the editable tokens; one primary action "שינוי בטפסים האלה…", then "שמירת השאלה" and "⋯": Excel list, ZIP, open as a list, select on the map);
  - clarify (a question plus option buttons with counts; hover lights the option's cells);
  - unsupported (an honest message plus alternatives);
  - change (the plan summary "N כללים · N טפסים · צפי 🟢/🟡/🔴" plus "פתיחת התוכנית");
  - error (retry; if the model is unavailable, offer a literal search with no AI).
- **Cell states:** rest, lit, dim, selected, focused, processing, green, yellow, red, missing preview. Grade colours always pair with a shape or icon in the hover card and are mirrored in counts, never colour alone.

## Interaction and layout
**1440×900, RTL:**
- the Formy sidebar on the right;
- the request bar across the top of the content area;
- the answer line beneath it;
- the map filling the centre;
- a column (about 260 px) on the left only while something asked is shown or the person has saved questions; otherwise the map fills the width.
- the library's size ("564 טפסים · 33 תיקיות") and the Map/Table and upload controls, small and ghost, on the studio's tab row.

The whole library is visible without scrolling at 564 documents.

**Map behaviour:**
- Folder blocks pack largest-first. Each block header shows the folder name, total, and lit count when lit.
- The map is one keyboard grid: roving tabindex, arrows move between cells, Enter opens the cell's inspector, Space toggles selection.
- Every cell has an aria-label: "טופס 972 · הודעה על שינוי פרטים · תואם לשאלה".
- The table view is the full screen-reader alternative.

**Under 768 px:** folders become rows of wrapping cell strips, the column follows the map (saved questions keep their quiet list), the examples line scrolls with a fading end, and the plan panel becomes a full-height sheet.

**Motion:** 150–250 ms state transitions, the light-up ripple ≤ 300 ms total, no page-load choreography, and reduced motion means instant. The hover card grows from its cell (origin-aware, `scale(.97)` plus opacity, 150 ms ease-out, never from 0) on a first pointer hover only; between cells and from the keyboard it is simply there. Buttons and examples press to `scale(.97)`. Transitions name their properties, never `all`.

## Constraints and open decisions
- Nuxt 3 and Nuxt UI only, with DESIGN.md tokens. Hebrew copy follows Formy's glossary tests.
- Performance: 2,000 cells must render and re-colour without jank. Use one element per cell with class toggles, no per-cell component instances or watchers. Virtualise only beyond about 1,200.
- API shapes: chat turns, steps, checks and DSL per SPEC-v2.1 §1–§4. Build against the mock until C lands them (404 fallbacks).
- **Builder must not invent:** counts, saved questions (there are no defaults; the person saves their own), or the WhatsApp text and number. The phone in the chip is a placeholder Tomer replaces.

## Direction contract
THESIS: The library is the stage: every form on one map, and every answer, saved question and run lights up in place; only answers bring colour. It refuses the category default of a chat column with text bubbles beside a file table.
OWN-WORLD: Formy's world: Rubik, white and cool-neutral surfaces, hairline divisions, Nuxt UI controls. Brand-action blue is reserved for the active request's matches; green, amber and red appear only as run grades; everything at rest is ink-mist.
STORY: An editor asks in plain Hebrew and sees the reading as an editable sentence. The matching forms light up across folders. One more sentence makes it a change with counts and a forecast, approval runs it, the forms flip green, and the few yellow ones are walked one by one.
FIRST VIEWPORT: At 1440×900 the sidebar sits right; the studio's tab row carries the library's size and the small Map/Table and upload controls. The request bar "מה תרצו לעשות?" runs full-width with four quiet examples on one line under it, and the Library Map below takes the full width with 33 folder blocks and all 564 cells visible, no column at rest. The request bar is the primary action.
FORM: The Library Map, position 3 of 7 on the ordered list (assigned by the roll), raised by the split-flap, orienteering, centre-rail, metro and guide-map lines. Seed key e7517a24.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
