---
version: 1
slug: "es-integrations-mondayintegrationbody-vue-4ddc9dca"
primary_target: "client/components/pages/integrations/MondayIntegrationBody.vue"
related_targets: ["client/pages/integrations/[slug].vue","client/data/integrations/meta.he.js","client/public/files/formy-to-monday.blueprint.json"]
---

# Surface brief: Formy → monday.com guide (`/integrations/how-to-connect-your-form-with-monday`)

Mode: Read (a setup guide) that closes with a Persuade action. Audience: Israeli monday.com users (operations leads, office managers, small-business owners) who collect intake forms, declarations or signed documents and want each one on a board; second, search and AI answer engines asked "does Formy work with monday?". Job: understand that it works today through Make, set it up from a ready scenario, and trust what lands on the board (item, columns, signed PDF). Action: download the Make blueprint, or start a form in Formy (`guide_monday_integration` refs).

This is an extension of the incumbent integration-article world rendered by `pages/integrations/[slug].vue` (white sheet, Rubik, ink text, brand-blue actions, rounded-xl hairline cards, brand-50 step wells, the gradient CTA band). It is not a new visual world and does not change DESIGN.md.

Constraints that bind every edit:
- No native monday connector, marketplace app or Make directory app is claimed. The route is Formy's Make card → Make Custom webhook → monday "Create an Item".
- No monday logo or monday colours; the brand is named "monday.com" only. The item preview is Formy-drawn, synthetic, and labelled as an illustration.
- Approved exception: one FAQ question carries the Hebrew transliteration in parentheses after the brand ("ל-monday.com (מאנדיי)"), because the owner's brief targets that query verbatim: 'Target Hebrew searches such as "חיבור טופס ל-monday", "טפסים למאנדיי" and "monday טופס חתימה".' The brand itself is still written "monday.com".
- The referral link (`try.monday.com/j6s45bdg8eik`) carries `rel="sponsored noopener"`, and the Hebrew disclosure sits directly under it.
- `pdf_url` is promised only when the form turns on PDF + "צירוף לאוטומציות", and the 7-day link life is stated where the link column is mapped.
- Signatures are the basic electronic-signature tier with an evidence trail; WorkForms is described only from monday's own docs.
- B2 Hebrew, RTL with LTR-isolated English UI labels, works at 390 px, 44 px targets, WCAG 2.1 AA / IS 5568.

## Direction contract

THESIS: "One response becomes one monday item, signature included." The page owns the moment a monday user sees their own form response arrive as a board item with the signed PDF one click away. It refuses the integration-catalogue default of logo rows and benefit bullets, and the pretend native-app pitch.

OWN-WORLD: The incumbent integration-article sheet: white ground, Rubik, ink ramp, brand-blue actions, rounded-xl ink-100 hairline cards, brand-50 numbered wells, one gradient CTA band. New: a three-node flow strip (Formy → Make → monday.com) of ink labels on brand-tint wells joined by hairline arrows; a "response → item" figure pairing a paper response card with an item row of label/value cells in Formy's palette under a quiet "המחשה" tag; a blueprint download tile in the paper-tile family.

STORY: The visitor understands that Formy connects to monday.com today through Make, with nothing to install; believes it from the item preview, the exact keys Formy sends and a downloadable scenario; then downloads the blueprint or opens a form in Formy.

FIRST VIEWPORT: Phone 390: back link, the route's H1, one answer-first paragraph, the flow strip as three compact nodes on one row, then two stacked full-width actions: "הורדת תרחיש מוכן ל-Make" (primary) and "פתיחת טופס ב-Formy" (outline). Desktop 1440 inside the 48rem article column: H1, answer paragraph, flow strip, the two actions side by side; the item preview begins just below.

FORM: Extension of the incumbent integration-article world, first on the list because the family must stay recognisable beside the Make and Webhook guides. No seed (extension, no concept tournament). Code-led; no comp.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

Signature element: the response → item preview, which doubles as the column-mapping explainer.
Motion grammar: none beyond the incumbent hover/focus transitions; nothing animates on scroll; reduced motion changes nothing.

## Rollout
Phase A shipped the route unlisted (`noindex, follow`, no index card, no sitemap entry, no inbound links) on 2026-10-15. Phase B listed it on 2026-10-16 at Tomer's request, before his live Make + monday test, which is still outstanding; the guide carries no "tested on" line until it passes.

## Unresolved
- The exact monday v2 "Create an Item" module key in the blueprint is evidence-based, not account-verified; the live import is the check.
