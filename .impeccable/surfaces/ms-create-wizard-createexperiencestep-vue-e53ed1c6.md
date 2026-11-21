---
version: 1
slug: "ms-create-wizard-createexperiencestep-vue-e53ed1c6"
primary_target: "client/components/pages/forms/create/wizard/CreateExperienceStep.vue"
related_targets: ["client/components/pages/forms/create/FormStylePreview.vue"]
---

Mode: Operate (a two-way decision inside the create wizard, blank path).

Intent: an Israeli small-business owner picks how people will fill the form in, without reading small print. The motion carries the difference, and the words are kept to a minimum.

Anatomy, per card:
- A brand-50 tray, edge to edge, holding a white sheet cropped at the bottom (FormStylePreview size="lg").
- The name (text-lg, bold) and one summary line (text-base, ink-600).
- A full-width button, "יצירת טופס רציף" / "יצירת טופס מסוג שלב-אחר-שלב": white with a brand-200 inset ring at rest, solid brand-600 on hover, active or focus.
- The whole card is clickable. The focus ring is drawn on the card.

Below the pair: a "מה ההבדל בין השניים?" disclosure (a grid-rows reveal, inert when closed) with a plain "when to pick which" per option, followed by one reassurance line (ink-500).

Refused: no caption, "demo" tag, default badge, feature ticks or disclaimer on the cards. Do not add labels back; put new explanation in the disclosure.

Motion:
- Cards enter once with an 80ms stagger.
- Each demo plays once when scrolled into view and again when chosen.
- An icon-only replay chip sits in the tray corner (44px on coarse pointers).
- Hover lift is 2px, on hover-capable devices only.
- Reduced motion shows the still frames.

Layout: 46rem wizard column, two columns from 640px up. On a 390x844 phone both buttons must sit above the sticky wizard footer, which is why the tray is 7rem on mobile.

Hebrew: no Latin tracking on Hebrew headings.
