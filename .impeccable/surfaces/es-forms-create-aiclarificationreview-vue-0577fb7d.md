---
version: 1
slug: "es-forms-create-aiclarificationreview-vue-0577fb7d"
primary_target: "client/components/pages/forms/create/AiClarificationReview.vue"
related_targets: ["client/components/pages/forms/create/AiClarificationCard.vue","client/components/pages/forms/create/AiReviewFormPreview.vue"]
---

# AI form ready — decisions review

Mode: Operate. One non-technical business owner has just watched Formy build a
form and must either accept the two or three calls the generator made or change
them, then move on. Build path: code-led, no comp, no shipping raster assets.
The user chose the direction ("The Reveal") from three offered options.

## Direction contract

THESIS: The build landing. The form itself is the hero, drawn on a phone the way
a customer will meet it; the decisions are light settings that are already set.

OWN-WORLD: Formy's committed light chrome — Rubik, white surface, brand blue,
cyan accent tints, the six-armed asterisk as a watermark. The emerald seal is
the one borrowed note from the preceding generation overlay, whose completion
turns emerald; it carries the "done" moment across the hand-off.

FIRST VIEWPORT: Desktop — seal, "הטופס שלכם מוכן", one sentence, the decision
list and one solid-blue continue button on the start side; a sticky soft-blue
stage with the phone on the end side. Mobile — heading, a cropped stage the
phone peeks out of, then decisions, with the action in a fixed bottom bar.

SIGNATURE: Fields cascade into the phone on first paint (70ms stagger, blur +
lift, ease-out), and the seal's check draws in. Reduced motion removes both.

## Rules worth keeping

- The continue button is the only solid blue on screen. Selected pills are a
  tint with a check, never a filled shape that reads as a call to action.
- One way forward until something changes; "continue without changes" appears
  only after a change or an apply error, where it is a different choice.
- Only the selected answer's consequence is visible; every option still carries
  its own description through `aria-describedby`.
- "משהו אחר" is a quiet text button under the hint, not a third pill.
- A pending change is shown on the phone (dashed "יתעדכן" chip, ring, caption)
  because the preview cannot reflect it until the model applies it; a picked
  cover image shows immediately.
- Questions are labelled by a paragraph via `aria-labelledby`, not a legend,
  so wrapped questions stay next to their answers.

## Evidence

WebKit captures at 1440, 1024, 390 and 320 wide; no horizontal overflow; the
first question and its first pill sit above the mobile bar at 390x844. One
finish-review pass (8 fixes) applied. `impeccable detect` clean. Vitest:
ai-clarification-review 13/13, ai-clarification-card 14/14,
creation-wizard-journey 11/11; locale audits pass.
