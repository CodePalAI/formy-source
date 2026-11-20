---
version: 1
slug: "client-pages-employees-index-vue"
primary_target: "client/pages/employees/index.vue"
related_targets: ["client/pages/k/[token].vue","client/components/employees"]
---

# Surface brief: Employee onboarding ("The Route")

Primary target: `client/pages/employees/index.vue`
Related: `client/pages/employees/**`, `client/pages/k/[token].vue` (the hire's portal), `client/components/employees/**`
Mode: **Operate** for the HR console; the portal is a mobile task flow (Operate, phone-first). Visual authority: Formy's established world (DESIGN.md, `client/css/tokens.css`). This brief extends that world; it does not rebrand anything.

## Job and audience
- **HR (מנהל/ת קליטה, רכז/ת, בודק/ת):** a large education employer onboarding seasonal waves of hundreds of workers (kindergarten teachers, assistants, after-school instructors). Today they collect a CRM-bundled scan and search inside it for the ID. Job: send each hire the right contract and checklist, see who is stuck where, review each document by its index number, and download exactly one document (e.g. only the ID) or the whole file.
- **The hire:** a new worker on a modest Android phone, Hebrew, often not technical. Job: complete every required item in one sitting or several, by camera or file, without paper.
- **Demo:** Tomer shows it live on his own production account to a prospective customer of ~2,500 workers. Every interaction must be real and saved; sample data is labelled "דוגמה".

## Unresolved decisions
- None blocking. Signature is never certified e-signature; Form 101 is an upload of the official route's output only.

## Direction contract
THESIS: Every hire is one route of index-numbered stations, the contract first and then each required document, ending at "קליטה הושלמה". The same route is the HR register row, the spine of the employee file, and the hire's checklist on the phone. It refuses the category default: a status kanban of identical cards beside a separate documents table, and a portal that is one big upload box.

OWN-WORLD: Formy's world unchanged: Rubik, white working plane on the dashboard canvas, action blue, the ink ramp, hairlines. The route's own material: a 2px mist track carrying station marks, each a small rounded square printed with the catalog index number in tabular figures, its state told by fill and glyph together (dashed mist = missing, blue tint = received, amber dot = waiting for review, done green check = approved, red bang = returned). Filed pages are paper tiles at the 14px corner with the 3px top rule. Sticky chrome is translucent white over the content.

STORY: HR sees in one glance who is stuck at which station, opens a hire, reads each document under its index number beside what Formy extracted from it, approves or returns one item, and downloads only the ID. The hire walks the same route on a phone, one station at a time, and finishes with every station checked.

FIRST VIEWPORT: Desktop console: title "קליטת עובדים" with the primary "קליטת עובד/ת" at the inline end; under it one segmented status strip whose six segments are counts and filters; then the register, two thirds wide, each row a name, an LTR ID, a contract chip and the route line of stations; at the inline end a "דורש טיפול" rail. Phone portal: organisation name, "שלום {שם}", "3 מתוך 9 הושלמו", the vertical route with the next station raised, and one full-width primary "להמשיך" naming that station.

FORM: The route (journey line), position 7 on the ordered list of seven structures, dealt lead of surface seed 9e1ce84b; run unattended, code-led. Signature interaction: the station flip, a critically damped spring morph of a station's fill and glyph whenever its state changes, and smart filing, where uploaded pages travel from the tray into their station.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
