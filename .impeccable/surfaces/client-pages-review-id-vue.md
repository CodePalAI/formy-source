---
version: 1
slug: "client-pages-review-id-vue"
primary_target: "client/pages/review/[id].vue"
related_targets: ["client/pages/review/index.vue","client/pages/review.vue","client/components/review","client/lib/review"]
---

# Surface brief: "עין שנייה" — proposal review ("Light table")

Primary target: `client/pages/review/[id].vue` (the review workspace). Related: `client/pages/review/index.vue` (intake and queue), `client/pages/review.vue` (shell), `client/components/review/**`, `client/lib/review/**`.
Mode: **Operate**. Visual authority: Formy's established world (DESIGN.md, `client/css/tokens.css`). This brief adds a surface inside that world; it does not rebrand anything.

## Job and audience
- **Users:** back-office staff of an Israeli insurance agency (the first customer). Hebrew, desktop-first, many proposals a day, accountable for every miss. They check signed proposals (הצעת ביטוח) before they go to the insurer.
- **Job:** drop one or many PDFs; within about a minute decide "send / return to agent" for each, with every problem pinned on its page, and send the agent one message that lists the fixes.
- **Success:** the decision in under 60 seconds per proposal, trusted because the proof is on the page (exact marks, zoomed evidence, the checklist of what passed).
- **Must stay true:** any insurer, any product, 2–40 pages. Nothing assumes the four sample forms: carrier and product are identified text with a confidence; an unknown form says "טופס לא מוכר — נבדק לפי הכללים הכלליים". Never a card number; IDs masked in lists. Failures never look like a result.

## Direction contract
THESIS: The document is the hero and the AI a meticulous proof-reader. The proposal's own pages lie on a calm light table and every problem is a hairline reticle on the exact spot, numbered in reading order; refuses the category default of a results report beside a tiny PDF, a chat, or a dashboard of scores.
OWN-WORLD: Formy tokens: Rubik, white sheets on `surface-sunken`, hairline ink edges, one soft offset sheet shadow, brand-500 for the one primary action. Marks are 1.5px corner-tick reticles with a small numbered tag: red-600 blocking, amber-600 review, a dashed reticle for a lead not yet verified, a filled tag once seen. Verdict as a sentence in heavy ink, never a banner.
STORY: Staff see at once whether this proposal may go, see each problem where it sits, lift a page to read one closely with its evidence and fix, mark what they handled, and send the agent the generated message; a corrected file re-checks against the old one.
FIRST VIEWPORT: Desktop 1440×900 RTL. Top ~80px verdict strip on white: start side file name, form chip (carrier · product · pages) and people chips; end side the verdict sentence (red-700 heavy), counts "9 חוסמים · 2 לבדיקה · 38 עברו", primary "הודעה לסוכן", "בדיקה חוזרת", overflow. Below, the light table fills the main area with finding pages at readable-thumbnail size and clean runs folded into a slim stack; the ~360px course card docks at the start edge: numbered findings by page, then summary, agent message, passed checks.
FORM: "Light table" — locked by Tomer (2026-10-19) from a three-structure surface round run in the coordinator session (Light table / Return slip / Split inspector); code-led. No concept roll ran in this build session and no seed key exists: the structure was picked by Tomer from that round and handed down as DIRECTION.md. Recorded adaptations: the file name heads the breadcrumb trail (the repo requires one on every dashboard page) instead of repeating in the strip, whose title is the identified form; the table does not settle back under a lifted page (it would move the drop target mid-flight). Signature interaction: "Lift" — a page lifts off the table into a reading view (shared-element move ~420ms `cubic-bezier(.77,0,.175,1)`, table under a 40% veil), framing the finding at ~2× with its detail card docked; ↓/↑ j/k jump instantly; Esc drops it back in 200ms ease-out; the canvas re-renders crisp after every move. Motion grammar: reveal ease-out `cubic-bezier(.23,1,.32,1)` 180–240ms, reticles stagger 30–50ms once per open, hover row↔reticle 120ms colour/opacity only, press `scale(.97)`; reduced motion: no lift transform, crossfade. Live analysis: sheets appear as pages are drawn, a hairline scan line over the page being read, leads drop as they arrive, the strip shows the real stage then resolves into the verdict.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Scale and responsive
- 12+ pages: finding pages stay large, clean runs fold, a thin page rail at the end edge lists every page with red/amber dots; 40 pages stay navigable.
- ≤768px: verdict strip, then the findings list first (cards with crop thumbnails); tap opens the page full-screen zoomed to the spot with a bottom sheet; the table becomes a horizontal page strip.

## Queue (`/review`)
Calm drop zone (multi-PDF) above a list. Each row: a tiny strip of its page thumbnails with red/amber dots, the form chip, people, agent, the verdict sentence or the live stage, time. Filters לא להגשה / לבדיקה / מוכן / בעיבוד; search by name, ID, agent.

## Accessibility and copy
The findings list is the source of truth (semantic list, buttons); canvas marks are `aria-hidden` mirrors. Visible focus, 44px targets, AA contrast (text red-700, amber-800; marks may use 600 stops). Mixed Hebrew and digits isolated (`dir="ltr"` runs for IDs, dates, numbers). Verdicts: `לא להגשה` · `לבדיקה לפני הגשה` · `מוכן להגשה`. Owners: `סוכן` · `לקוח` · `משרד`.

## Refuse
Confetti, chat bubbles, fake progress, spinner in a void, modal-first flows, red banners, gradient text, emoji icons, cards in cards, eyebrow kickers.
