import { useGuidedTour, resolveSteps, TOUR_WELCOME_MEDIA } from '~/composables/useGuidedTour.js'

/**
 * Guided tour of the form builder, auto-started the first time a user reaches
 * the editor — whether that is straight after creating a form or by opening an
 * existing one.
 *
 * The driver.js machinery lives in `useGuidedTour.js`; this file is just the
 * itinerary. See `docs/front-end/guided-tours.mdx`.
 *
 * ## Why these six things and not more
 *
 * The builder is the most capable screen in the product, which makes it the
 * easiest one to drown someone in. The tour therefore answers only the
 * questions that block a first-time user from shipping a form:
 *
 *   1. what is this list                      -> `fields`
 *   2. how do I add something                 -> `add`
 *   3. can I just ask for it                  -> `ai-chat`
 *   4. what is that panel on the right        -> `preview`
 *   5. how do I make it real                  -> `publish`
 *
 * `ai-chat` earns a step where the settings gear does not, despite sitting
 * beside it: a control that edits the form by conversation is not something
 * anyone goes looking for, and its icon says "AI" without saying what it will
 * do to the form in front of them. Left undiscovered it is simply unused, which
 * is the one outcome a tour exists to prevent. Everything else in the editor is
 * either self-labelling or something a user goes looking for only once they
 * already have a form — so it is left to be discovered rather than pushed.
 * Ceiling is seven screens including both bookends.
 *
 * Steps whose anchor is absent are dropped before the tour starts, so a blank
 * form loses `fields` and a phone loses `preview` without any extra branching.
 * `ai-chat` used to be dropped on a phone too, which cancelled this step on the
 * device where the button was hardest to find; it renders at every width now.
 *
 * @type {import('~/composables/useGuidedTour.js').TourStepDefinition[]}
 */
export const FORM_BUILDER_TOUR_STEPS = [
  // Opening screen: no element -> driver.js renders a centered modal.
  { key: 'welcome', element: null, media: TOUR_WELCOME_MEDIA },
  // Absent on a blank form, where the pane shows its empty state instead and
  // the `add` step below lands on that empty state's own button.
  { key: 'fields', element: '[data-tour="fields-list"]', side: 'bottom', align: 'start' },
  { key: 'add', element: '[data-tour="add-field"]', side: 'top', align: 'center' },
  // Sits in the navbar's start cluster, and collapses into the overflow menu
  // below `sm`. The button element is still in the DOM there, just
  // `display:none`, so this step drops itself only because the anchor probe
  // measures a bounding box rather than testing for existence.
  { key: 'ai-chat', element: '[data-tour="ai-chat"]', side: 'bottom', align: 'start' },
  // The preview pane is a desktop affordance; on a phone it lives behind a tab
  // and is not rendered, so this step drops itself.
  { key: 'preview', element: '[data-tour="preview"]', side: 'bottom', align: 'center' },
  { key: 'publish', element: '[data-tour="publish"]', side: 'bottom', align: 'end' },
  { key: 'finish', element: null },
]

/** Resolve the builder itinerary against a DOM probe. Exported for tests. */
export function resolveFormBuilderSteps(hasAnchor) {
  return resolveSteps(FORM_BUILDER_TOUR_STEPS, hasAnchor)
}

export function useFormBuilderTour() {
  return useGuidedTour({
    steps: FORM_BUILDER_TOUR_STEPS,
    i18nPrefix: 'editor.tour',
    // The navbar help menu, which holds the replay entry.
    replayAnchor: '[data-tour-replay="form-builder"]',
  })
}
