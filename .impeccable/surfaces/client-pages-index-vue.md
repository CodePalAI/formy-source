---
version: 1
slug: "client-pages-index-vue"
primary_target: "client/pages/index.vue"
related_targets: ["client/components/landing/LandingHero.vue","client/components/pricing/Tiers.vue","client/composables/useLandingContent.js"]
---

# Surface brief: Formy homepage (`/`)

Mode: Persuade (homepage + shared pricing tiers). Audience: non-technical Israeli small-business owners on a phone first. Job: recognise the paper form they already use, start it in Formy in one click, or, as an organisation, leave a phone number for a callback.

This is an extension of the incumbent landing world (Rubik, white and cool-ink sheets, brand-blue actions, the indigo/cyan hero glow, rounded-xl hairline cards, inline `LandingIcon` glyphs). It is not a rebrand. The critique found the look is not the conversion problem: the vocabulary and structure are. The page spoke SaaS (Slack, Notion, Zapier, CRM webhooks, abstract "jobs") and hid the 200+ real templates behind `/templates`.

Constraints that bind every edit:
- No invented proof. The only numbers allowed are server-derived (live template count, plan-matrix quotas).
- Every capability chip or channel shown is verified in code or `api/config/plans.php`.
- Every signup CTA carries a stable snake_case `ref` (`home_*` / `pricing_*`).
- Self-hosted mode keeps login CTAs and hides gated public features.
- The hero H1 stays the LCP element and stays CSS-revealed. Below-the-fold sections stay lazily hydrated.

## Direction contract

THESIS: "Find your form, not a feature list." The page owns the moment a business owner sees the exact paper they fill every week (health declaration, work log, rental contract, house-committee protocol) and starts it already built. It refuses the SaaS feature tour: abstract job cards, integration-logo rows and capability essays ahead of the visitor's own form.

OWN-WORLD: The incumbent Formy sheet. White and cool-ink surfaces, Rubik, brand-600 blue for every action, one indigo/cyan glow reserved for the hero, rounded-xl cards with ink-200 hairlines, and inline `LandingIcon` glyphs in brand-50 wells. New: "form tiles" read as small paper sheets. Each has a top rule, an icon well, a plain-Hebrew name and a one-line "what's inside", grouped under three cluster headings. Pricing gains one ink-950 organisation band.

STORY: First, the visitor understands that Formy turns the forms they already use into digital, signable Hebrew forms, as simple as writing in a word processor. Then they believe it from real evidence: a live template count, real template previews, and honest Free limits. Then they act: pick a tile and land in the editor with that template, browse the live shelf, or, as an organisation, leave name and phone.

FIRST VIEWPORT:
- Desktop 1440: two columns, RTL.
  - Start column: an outcome-first H1 (~3.5rem), with no eyebrow above it (the craft floor bans eyebrows); one line of subcopy carrying the word-processor idea; a primary "start free" CTA (`home_hero`) beside a secondary "pick a ready form" link to `#start`; a quiet brand line with the live template count; then three compact use-case clusters that anchor-link into the grid.
  - End column: the existing palette-to-form assembly mock, which is the signature interaction.
- Mobile 390: the H1, subcopy and both CTAs sit inside the first screen. The clusters follow, then the mock.

FORM: An extension of the incumbent world, first on the list because the brand must be kept. No new seed (no concept tournament on an extension). Code-led, with no image generation available.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

Signature interaction: the hero palette-to-form assembly mock (kept). Its CTAs still seed the editor.
Motion grammar: CSS-keyframe reveal for the hero only. Below the fold, the existing `data-reveal` fade-up runs once. Chip filtering swaps content with no layout animation. All motion is off under `prefers-reduced-motion`.

## Section order (target)

1. Hero: outcome H1, word-processor line, 3 clusters, verified channel row, assembly mock.
2. Capability strip: verified chips only. The AI form builder leads as the one linked chip (hidden on closed self-hosted installs, like the signing round); tier-gated chips name their lowest plan from the live matrix.
3. "Which form do you need?": 12 tiles in 3 clusters, each a real public template. Refs `home_start_<slug>`.
4. Live templates shelf: SSR featured set, type chips, preview modal, use CTA. Refs `home_templates_<slug>` / `home_templates_all`.
5. Build scene (kept, trimmed).
6. Topic hubs (kept, hydrate-never).
7. Pricing: shared tiers, where the Unlimited card becomes "organisations: get a quote" (`home_org_quote` / `pricing_org_quote`). Then the organisation band with the short callback form (`home_org_callback`), the capability cards and the final CTA.
8. FAQ (kept, JSON-LD).
9. Contact: the long brief form stays as the secondary path.

Removed: the abstract buyer-jobs pair, the static 8-category cards (replaced by the live shelf) and the Slack/Notion/Zapier flow outputs.
