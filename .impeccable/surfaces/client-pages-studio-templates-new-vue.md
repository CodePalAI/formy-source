---
version: 1
slug: "client-pages-studio-templates-new-vue"
primary_target: "client/pages/studio/templates/new.vue"
related_targets: ["client/pages/studio/templates/[id].vue","client/components/studio/templates/TemplateQuickBuilder.vue","client/components/studio/templates/QuickImportSheet.vue"]
---

# Surface brief: the quick template builder ("בנייה מהירה")

Primary target: `client/pages/studio/templates/new.vue` (`?mode=quick`)
Related: `client/pages/studio/templates/[id].vue` (a builder template reopened), `client/components/studio/templates/TemplateQuickBuilder.vue`, `QuickPageStage.vue`, `QuickGroup.vue`, `QuickPageThumb.vue`, `client/lib/studio/quickTemplate.js`
Mode: **Operate**. Visual authority: Formy's established world (DESIGN.md) and the studio's ("The Library Map" brief). This brief extends them; it does not rebrand anything.

## Job and audience
Non-technical form owners (Hebrew, RTL) make their organisation's letterhead once, then every new form is written into it. Tomer (17.10, late): "more impressive, more control over the header, the footer and more, but keep it simple".

## Direction contract
Operate mode, no concept roll; world = DESIGN.md.
THESIS: the page is the stage. The template's real page, drawn by the engine, is the largest thing on screen, whole at 1280×800; the controls are a calm panel in the page's own order. Refuses the default settings-form-with-a-thumbnail.
OWN-WORLD: the studio's ink and brand-blue; the page as a drawn object (hairline + custom small shadow) on an ink-50 stage; groups as quiet hairline cards; pressed states at 0.97; one strong ease-out (`cubic-bezier(0.23,1,0.32,1)`).
STORY: pick a style (three real letterheads: רשמי, מודרני, מינימלי; pointing at one shows its page), type the organisation's name, and see it on the page; point at a part of the panel and its place on the page lights; click a place on the page and its group opens; name it and save.
FIRST VIEWPORT: the panel on the reading side (title, the three styles, the letterhead group open with logo and name), the whole A4 beside it with a one-line bar (hint, preview label or error) and the zoom; the name and save pinned at the panel's foot. On a phone: the page first, the groups under it, the save pinned, a way back to the page.
FORM: an operating tool: one stage, one panel, one primary action (save).
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.

## Decisions kept
- Groups: כותרת עליונה, גוף ועיצוב, הצהרה וחתימות, כותרת תחתונה, then the sticky name and save. One open at a time; closed, each says in one line what it holds.
- Styles fill only the look (layout, logo size, stamps, accent, font, numbering, frames, signature, page numbers, form number, gender note); the organisation's name, logo, lines and texts are never touched. "שיניתם פרטים, ולכן זה כבר סגנון משלכם" once anything differs.
- Motion: a new drawing softens the last page until the next has loaded, then settles once (200 ms); typed changes, a style previewed on hover and reduced motion swap without the blur.
- The engine has two fonts (Arial, Times New Roman), named as Word names them; seven accents, the lightest #64748b (4.8:1); a template that never chose one keeps the engine's black.
- Untouched: the Word template path, the organisation's own (legacy) template, the demo flows.

## R3: headers from an existing file, and described in words (18.10)
- Tomer: "uploading an image / PDF and using it as a footer/header, or AI to create the footer / header from free text". The page stays the stage: nothing new on screen until it is chosen.
- The letterhead and footer groups open on «בנייה כאן» | «מקובץ קיים». The file is the organisation's truth, so a band from a file prints exactly, at text width, on every page; the built fields stay saved and hidden, and choosing the file again brings the band back.
- One sheet serves both bands, because one file usually has both: a drop zone, «בחירת קובץ», «בחירה מהספרייה» (search by number or name, page thumbnails); while the engine reads, a page with a light passing down it; then the source page large, both bands lit. Each band's inner edge (where the body starts) and outer edge (the page's own edge) are sliders: dragged by pointer or finger, moved by arrow keys. A band not found is folded against its edge with a hint to drag it open. A strip of an image (the engine's `banner`) is one band, with «זו כותרת תחתונה». The bands' names sit beside the page where there is room, never over what the person is checking.
- Never a silent change to someone's header: what the engine took out (the source's own page number, form code, version date) is said in one line in the group, with «השארה כמו בקובץ». Keeping them turns off the template's own page numbers or form number, whichever the band now prints, and says so in the group. A scan has no text, so nothing is taken out and nothing is said; its outer edge is the way to leave a line out.
- A PDF or an image dropped on the Word path is not an error: it is offered to the quick builder, which opens with the file being read. Word stays the recommended path for Word files.
- «תיאור במילים» under the styles fills the builder's own fields (never a logo or an image) and says in one line what changed, with «ביטול». Its example is generic: no organisation's name in code.
- Phone: the sheet is full screen, the page first at the screen's width, the edges' grips sized for a finger, «שימוש בכותרות» pinned.

## R4: a Word file corrected on its own page (21.10)
- Demo verdict on the Word path: "so-so, many bugs, didn't recognize some stuff, too stiff with choices". The critique of the old flow scored 16/40 (`.impeccable/critique/2026-10-21T10-16-33Z__client-pages-studio-templates-id-vue.md`). The two P0s were a fallback presented as a decision, and no way to correct the reading.
- **The page is still the stage; corrections happen on it, not in a list.** Every block the engine read is one click: a small panel at the block with כותרת עליונה / כותרת תחתונה / הצהרה / חתימות / טקסט קבוע / להתעלם, «הטופס ייכנס כאן», and «כמו שזיהינו» once changed. A block left out is struck through and says «לא ייכלל».
- **Where the form goes is an area, never a line.** It is drawn with a drag (a finger too, while marking), moved by its name and resized by its edges (↑ ↓, with Shift for the height). What it covers is replaced: the body's blocks under it are left out, and put back when it moves off them. A suggestion under 0.02 high, on the footer or at the end of the last page is not shown. With no area, the card says «סמנו על העמוד…» with one click for «כל הגוף שבין הכותרות».
- **A whole form is said once.** For `layout: "full_form"`, one line says it is a whole form whose header and footer are kept, with the same way on.
- **Every warning gets one line and one action**: show the block on the page with its roles open, or mark the area. The area's own warnings belong to the area card.
- **Proof before the commit.** Each correction is saved a moment after it is made, and «כך ייראה טופס חדש» (a small live page) is drawn again beside the corrections and opens large. «שמירת התבנית» names the template and ends on the sample form.
- **One primary action per state:** «סימון על העמוד» while there is no area, «שמירת התבנית» once there is.
