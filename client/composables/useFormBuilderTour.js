import { useGuidedTour, resolveSteps } from '~/composables/useGuidedTour.js'

/**
 * The short tour of the form builder: three or four stops, offered, never
 * started on its own.
 *
 * The editor offers it once, on a person's first visit (see `FormEditor.vue`
 * and `EditorTourOffer.vue`); "not now" counts as seen, and the navbar help
 * menu replays it. The driver.js machinery lives in `useGuidedTour.js`; this
 * file is just the itinerary. See `docs/front-end/guided-tours.mdx`.
 *
 * ## Why these and not more
 *
 * The builder is the most capable screen in the product, which makes it the
 * easiest one to drown someone in. The tour answers only what blocks a first
 * form from going out:
 *
 *   1. how do I add something                 -> `add`
 *   2. can I just ask for it                  -> `ai-chat`
 *   3. what is that panel                     -> `preview`
 *   4. how do I make it real                  -> `publish`
 *
 * The offer stands in for the welcome screen and the last step says where the
 * replay lives, so neither bookend is needed. Steps whose anchor is absent are
 * dropped before the tour starts: a phone loses `preview`, which lives behind
 * a tab there, and `ai-chat`, which folds into the overflow menu.
 *
 * @type {import('~/composables/useGuidedTour.js').TourStepDefinition[]}
 */
export const FORM_BUILDER_TOUR_STEPS = [
  { key: 'add', element: '[data-tour="add-field"]', side: 'top', align: 'center' },
  // Sits in the navbar's start cluster, and collapses into the overflow menu
  // below `sm`. The button element is still in the DOM there, just
  // `display:none`, so this step drops itself only because the anchor probe
  // measures a bounding box rather than testing for existence.
  { key: 'ai-chat', element: '[data-tour="ai-chat"]', side: 'bottom', align: 'start' },
  { key: 'preview', element: '[data-tour="preview"]', side: 'bottom', align: 'center' },
  { key: 'publish', element: '[data-tour="publish"]', side: 'bottom', align: 'end' },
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
