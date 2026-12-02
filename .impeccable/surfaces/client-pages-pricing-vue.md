---
version: 1
slug: "client-pages-pricing-vue"
primary_target: "client/pages/pricing.vue"
related_targets: ["client/components/pricing/Tiers.vue","client/components/pricing/PricingCycleToggle.vue","client/components/pricing/PricingCompare.vue","client/components/pricing/PricingOrgCallbackForm.vue","client/components/landing/LandingProofPricing.vue"]
---

# Surface brief: Formy pricing (`/pricing`)

Mode: Persuade (a whole surface inside the established Formy marketing world). Audience: Israeli small-business owners, phone first, who arrive asking "which plan, and what will it cost me?". Job: compare four plans at a glance, trust the terms, act on a card's button. Organisations open the callback form under the Unlimited strip.

Decision record: on 2026-10-19 Tomer Gal (CTO) rejected the shipped finder version ("pricing now feels complicated, a lot of wording, a lot of complication. i hate it"), then a surface roll (seed 06582f30: Staircase, One small table, One question: "i hate all of these, i want it simpler yet powerful"). On 2026-10-20 he locked "Clean and light" from the category standard shown in three looks: "light looks good, lets go with this". The direction is locked: no concept roll, no decision page. Comp-led build.

Approved comp: `.impeccable/mocks/decision/canon-light.webp` (desktop 1440 fold beside mobile 390 fold, a code-rendered prototype). Its two halves at native size, `canon-light-desktop-fold.png` (1440×900) and `canon-light-mobile-fold.png` (390×664 @2x), sit beside it and are the measured references. Exact values live in the prototype CSS (`mock.css` + `mock2.css` in the coordinator's `v3-classic/` folder).

## Direction contract

THESIS: "Simpler yet powerful": the pricing page everyone already knows, cut to the bone. The page owns one glance: four plans, four big prices, four strong lines each. It refuses the tool-heavy pricing page (finder, 3D stack, stacked notes and bands) and the clever metaphor.

OWN-WORLD: the incumbent Formy marketing sheet.
- Rubik, a white ground and ink hairlines.
- Brand-blue actions, with the text-safe gradient only on the recommended card's button and ribbon.
- Emerald for savings and the trial.
- White 20px-radius cards with ink-200 hairlines. The recommended card wears a 2px brand-500 ring and a soft blue glow.
- No night band on `/pricing`, no blur glows, no 3D.

STORY:
1. Understand in one line: start free, upgrade when needed, and forms and responses are unlimited on every plan.
2. Compare four cards at a glance.
3. Trust four short points.
4. Act on the card's button.
5. The full comparison and the FAQ stay folded below.

FIRST VIEWPORT:
- **Desktop 1440×900:** a centred one-line H1, one sub line, then the yearly/monthly switch with the saving. Below them, four equal cards (Free, Lite, Basic recommended, Pro), each with name, tagline, price, button and all four lines above the fold.
- **Mobile 390×844:** H1 on two lines, the sub line, the switch, then the Free card with name and price on one row, its button and its lines. The cards stack.

FORM: the category standard at full craft.
- The roll (seed 06582f30, surface, persuade) dealt Staircase, One small table and One question. The user rejected all three and steered: "i want it simpler yet powerful".
- The standard was then shown in three looks. On 2026-10-20 the user locked "Clean and light": "light looks good, lets go with this".
- Approved comp: `.impeccable/mocks/decision/canon-light.webp`, a code-rendered prototype.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Signature interaction: the cycle switch

The thumb slides on transform (240ms, `cubic-bezier(0.23,1,0.32,1)`), and the four prices swap with a short blur crossfade (out 90ms, in 160ms, at most 4px of travel) on tabular numerals, with nothing moving around them. The billed line changes with them ("בחיוב שנתי" / "בחיוב חודשי"), and so does the price on the other cycle beside it, which every paid card states so that the page shows each price its structured data quotes (2026-11-02). The first paint never animates.

## Motion grammar

One curve, `cubic-bezier(0.23,1,0.32,1)`, on transform and opacity only. Card hover lifts 3px with its shadow on a pseudo-element faded by opacity, fine pointers only. Buttons press to 0.97. FAQ and disclosure chevrons rotate over 200ms. Reduced motion: no transforms, instant changes.

## Section order

1. Hero (white): H1, sub, cycle switch with the saving.
2. Four cards, then the light Unlimited strip; "דברו איתנו" opens the callback form inline under the strip (`#org-quote`).
3. Trust row: four items with emerald checks.
4. Links row: the nonprofit and student discount (the claim flow), and the full comparison, folded and kept in the SSR DOM (`#compare`).
5. FAQ: at most nine folded questions, then the WhatsApp line.

## Anchors that must keep working

`#tier-<key>` (each card), `#plans` (the cards), `#org-quote` (opens the callback form), `#compare` (opens the comparison), `#faq` (the FAQ), `#faq-signed-docs`, `#faq-trial`, `#faq-ai-assistants` (the Claude and ChatGPT answer, where the installation serves MCP), `#faq-discount` and `#nonprofit-discount` (the discount answer), `#faq-checkout` and `#before-you-pay` (the payment answer). A targeted answer or fold opens on arrival and on every in-page jump.

## Constraints

Every number from the live plan matrix; every capability line gated on the flag that unlocks it. `usePlanCta` keeps the CTA behaviour (guest register with plan and cycle, signed-in subscription modal, checkout evidence, refs). Self-hosted sells nothing: no strip, links or trial, CTAs go to login. JSON-LD FAQPage matches the visible questions; Product offers and Breadcrumb stay. The H1 is the SSR LCP element, with no layout shift. At most 235 visible words by default (230 until 2026-11-11; see the decisions below).

## Decisions made in the build

- The measured gates ran on the comp's desktop half at its own pixels (`canon-light-desktop-fold.png`); the side-by-side composite cannot be diffed against a 1440 capture. Final diff 98%, every region a match.
- Rubik as in the comp's source CSS; the font ranker read the Hebrew as Latin capitals and suggested a light face, which was rejected.
- From 1024px each card is a subgrid of one 8-row row, so a wrapped tagline or line moves the same row in all four cards; the comp's 3px step under Basic's trial line is levelled on purpose (the brief: reserve its height so the lines align).
- 1024–1279: the price is min(3.25rem, 4.4vw) with 20px insets; 1024–1139 also tightens gaps and sets the lines at 0.875rem, so every allowance line holds one row.
- The help launcher steps aside while the cards fill the bottom 20% of the viewport, through the shared `support-launcher-suppressed` hook (the proposal-review lift uses it too).
- Eight FAQ answers, as the brief lists; the signing-step definition the old FAQ carried moved to the comparison's participant note, and its full text stays as `pricing.signing_steps.answer` for `/about`.
- 2026-11-11: a ninth answer, "אפשר לחבר את Formy ל-Claude או ל-ChatGPT?" (`#faq-ai-assistants`), after a paying customer asked it from `/pricing` and found no answer, with a comparison row "חיבור ל-Claude ול-ChatGPT" that reads the same on every plan. Both show only where the installation serves MCP. Production stood at 228 visible words and no natural phrasing of the question fits in two, so the budget rises from 230 to the 235 it needs, and no further. The answer's page links are `.pp-link` inside the sentence, and every question and answer keeps a Hebrew prefix on the line of its Latin word (`PricingKeptText`).
- The callback form is `PricingOrgCallbackForm` (night in the homepage and partners bands, light under the /pricing strip); the homepage keeps its own night band.
