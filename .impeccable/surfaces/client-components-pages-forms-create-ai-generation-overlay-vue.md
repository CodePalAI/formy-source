---
version: 1
slug: "client-components-pages-forms-create-ai-generation-overlay-vue"
primary_target: "client/components/pages/forms/create/AiGenerationOverlay.vue"
related_targets: ["client/components/pages/forms/create/CreateFormAiComposer.vue","client/public/img/social-preview.svg","client/css/tokens.css"]
---

# AI form generation wait

Mode: Wait. One person has handed Formy a description and can do nothing but
watch until a form exists. The surface owns the whole screen for fifteen to
ninety seconds and then hands control back. Build path: code-led, no comp, no
shipping raster assets. The user pinned the direction explicitly; nothing here
was chosen unattended.

## Direction contract

THESIS: A full-bleed brand scene, not a white card with a spinner in it. While
Formy is thinking, the product *is* the waiting screen, so the wait should look
like Formy at its most confident rather than like a modal interruption to it.

OWN-WORLD: This is not a new visual language. Every value traces to material
already committed in this repository — the deep indigo/blue gradient stack, the
cyan accent with dark navy text on it, the emerald confirmation tone, and the
six-armed rounded asterisk, all lifted from `client/public/img/social-preview.svg`,
with every colour resolved through `--color-brand-*` / `--color-accent-*` and
every size snapped to the `--text-*` ramp in `client/css/tokens.css`. Hebrew,
RTL and Rubik are unchanged. This is the one dark state in a light-only product,
and it is scoped to this overlay; it is not a theme and does not generalise.

STORY: Say what is being built, name the step under way, show honest progress
against it, keep proving the run is alive when it outruns its own estimate, and
mark the finish unmistakably. The user's stated requirement was that they must
*always* feel something is happening — so liveness is a correctness property
here, not decoration.

FIRST VIEWPORT: The full viewport is the scene. A lit asterisk mark, the title,
one line of subtitle, the step list with the active row spinning, a hint line,
and a footer holding elapsed time above a progress rail. There is no card, no
border, no floating panel. The signature move is the accent swap: cyan drives
the spinner, rail, markers and halo throughout the run, and on completion the
entire scene turns emerald at once. That swap *is* the completion moment — no
separate banner announces it.

FORM: User-pinned direction (C), full-bleed brand scene, chosen from three
offered alternatives against a screenshot of the incumbent card. No concept-seed
round was run, because the direction was named by the user and reuses committed
brand material rather than proposing a new one.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Required behavior

- Preserve every contract in `client/test/nuxt/ai-generation-overlay.spec.ts`:
  `.ai-step[data-state]`, `.ai-rail__fill` sized by inline `inline-size`, the
  `.ai-hint` visibility toggle, both `data-testid` hooks, `role="dialog"`
  labelled by the `h2`, `role="progressbar"` with `aria-valuenow` **absent**
  until completion, one polite live region, no `aria-busy="true"`, and no
  `<button>` in the tree at all when the run is not cancellable.
- Escape and Tab stay trapped; other keys must not be `preventDefault`ed.
- Body scroll stays locked for the duration and is released on unmount.
- Nothing may imply a finished run before `completed` is true — including
  decorative state under reduced motion.

## Design decisions worth keeping

The scrim over the gradient is load-bearing, not atmosphere. The bright end of
the brand gradient tops out near 3.2:1 against the body text tone, so the field
is darkened under the type column rather than the type being lightened away from
brand colour.

Text on the accent is dark, never white — `--color-accent-900` reads 5.05:1 on
the cyan and 4.75:1 on the emerald, where white reads about 1.9:1 on both. The
social preview already made this call; the overlay follows it.

Every decorative dimension is clamped in `vmin`. As raw percentages the blooms
and halo look correct on a laptop and then stretch across a 390px-tall landscape
phone, dragging the cyan glow under the narration at 2.3:1. This was found by
measurement, not by looking.

Motion is layered at distinct tempos — spinner 1.05s, rail sheen 2.1s, 2D mark
sweep 3.2s, halo 4.8s, blooms 46s and 58s, and the 3D scene's own slow drift —
so that no two elements ever pulse in lockstep and something is always visibly
in flight. The 2D mark's rotating light is a conic gradient spinning *inside* a
static mask of the asterisk, because rotating the masked element would spin the
glyph itself.

### The 3D mark (facelift, 2026)

The centrepiece is the brand asterisk as a lit object (`AiGenerationMark.vue`
and `client/lib/ai-generation/mark-scene.js`, plain three.js because the stack
is Vue). It is extruded from the same path as the 2D mark (`mark-path.js`), so
the fallback and the object can never drift apart. The mark has a cyan-to-slate
vertex gradient with clearcoat and thin-film iridescence, lit by an environment
built from brand colours only. It turns one sixth of a revolution per phase,
which lands on an identical silhouette, so it reads as a dial clicking rather
than a loader. One field card per phase rides a tilted orbit, lit while its
phase runs and checked once it is done. The orbit's arc fills with the rail's
own honest estimate.

Loading rules: the module is a dynamic import 160ms after mount and never runs
on the server. The 2D mark is shown until the first frame, and again on context
loss, without WebGL, or under Save-Data. Reduced motion renders single still
frames. DPR is capped at 2 (1.75 on touch) and steps down when frames run long.
The scene pauses on `visibilitychange`, and shaders compile with
`compileAsync` only where `KHR_parallel_shader_compile` exists (elsewhere it
only warns). The chunk is about 148 KB gzipped and loads on this screen only.

The oversized asterisk watermark was removed: at the bottom corner it read as
muddy, and the lit mark now carries the brand. Depth comes from hairline rings
around the mark and a fine grain over the field, which also hides banding on
the navy stops. The 2D completion seal is hidden while the 3D scene is showing,
because there the cards turning emerald already say the run is done.

Reduced motion removes the ambient layers outright rather than slowing them,
because this project's global rule collapses all durations to 0.001ms — a 46s
drift under that rule becomes an instant jump, which is worse than stillness.
The rail and the emerald swap survive, because they carry meaning.

`.ai-stage` centres with `margin: auto` rather than `align-items: center`: a
flex-centred child cannot be scrolled above once the content overflows its
container, which silently hides the first steps on short screens.

## Implementation evidence

Verified programmatically in WebKit against the real component rather than by
inspection, across fifteen conditions: desktop working/late/complete/LTR/focused,
2560-wide, 390x844 phone in three states, 320x568, 1024x520, 844x390 landscape,
reduced motion in two states, and forced high contrast. Each condition asserts
layout, the running-animation inventory, completion-seal state, and true
pixel-sampled contrast — screenshotting with text hidden, sampling a grid behind
each text box, and compositing the text colour over the worst pixel found.

All fifteen pass. The measured contrast floor is 5.25:1 and the ceiling 15.86:1.

Three real defects were found this way and fixed: the reduced-motion rule was
printing the completion seal on screen for the entire wait; short viewports were
cramped until a `max-height: 740px` tier was added; and the unclamped decorative
sizes were putting the cyan glow behind the narration in landscape. A fourth
apparent failure was a measurement artifact — the sampler was reading pixels past
the scroll container's clip — and was corrected in the rig, not the component.

The impeccable design hook raised three findings during the build, all accepted:
a spring overshoot easing was replaced with `cubic-bezier(0.16, 1, 0.3, 1)`; a
48px blueprint grid background was dropped as a generated-UI tell and replaced
with Formy's own oversized-asterisk watermark, which the brand assets already
use as a composition device; and drifted colours, radii and font sizes were
snapped back to tokens. The mechanical detector now reports no findings.

`client/test/nuxt/ai-generation-overlay.spec.ts` passes 11/11 and
`create-form-ai-composer.spec.ts` 49/49, with no unhandled errors. The active-row
auto-scroll guards on `typeof row.scrollIntoView === 'function'`, which jsdom
does not implement. Lint is clean. The stale AI-dialog assertions in
`client/test/e2e/form-create-workspace.spec.ts` — which still referenced the
removed `.ai-card` and `.ai-progress-fill` — were updated to the new scene;
nothing under `test/e2e` runs in CI.

Verification used a temporary standalone Vite harness mounting the real
component with stubbed Nuxt globals and a controllable time shim. It was deleted
before commit. Playwright's chromium build segfaults in this environment; WebKit
was used. No shipping raster assets were produced or replaced.

### Facelift verification (2026)

Verified in Chromium (swiftshader WebGL) through a temporary Vite harness that
mounts the real component. Twenty conditions were captured: 1440x900 and
1920x1080 desktop, 768x1024 tablet, 375x812 and 320x568 phones, 844x390
landscape, reduced motion and `prefers-contrast: more`, each across the
working, late, attached-files and complete states. Every condition reached
`data-gl="ready"` with no console errors and no horizontal overflow. The stage
fits above the footer at 320x568, 375x667, 375x812, 844x390 and 1024x520 once a
compact portrait tier was added below 600px tall. Pixel-sampled worst-case
contrast: pending step 4.78:1, cancel 9.6:1, elapsed 11.97:1, hint 8.6:1. The
mechanical detector reports no findings. `ai-generation-overlay.spec.ts` and
`create-form-ai-composer.spec.ts` pass 82/82, and the new
`test/unit/ai-generation-mark-path.test.ts` passes 4/4. The e2e assertions on
the removed watermark now target `.ai-mark__halo`; they were not run (nothing
under `test/e2e` runs in CI).

## Finish handoffs

No independent finish review or documenter pass was run for this surface. The
evidence above is self-reported measurement, not a reviewer's verdict.
`DESIGN.md` was deliberately not modified: this is one scoped state, not a
product-wide rebrand, and promoting its dark palette to the design system would
misrepresent a light-only product.
