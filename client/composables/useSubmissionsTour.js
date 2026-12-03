import { useGuidedTour, resolveSteps, TOUR_WELCOME_MEDIA } from '~/composables/useGuidedTour.js'

/**
 * Guided tour of a form's results screen (`/forms/{slug}/show/submissions`),
 * offered (never started on its own) the first time a user opens one of their
 * forms.
 *
 * The driver.js machinery lives in `useGuidedTour.js`; this file is just the
 * itinerary. See `docs/front-end/guided-tours.mdx`.
 *
 * ## Why this screen gets a tour at all
 *
 * It is the screen a user lands on every time afterwards, and the only one
 * where the thing they came for — the answers people sent — sits next to four
 * capabilities they have no reason to suspect exist. The tab strip in
 * particular is easy to read as page furniture rather than as navigation, so a
 * user can collect responses for weeks without ever finding the analytics or
 * the share link. That single misreading is what this tour exists to prevent.
 *
 * ## What it deliberately leaves out
 *
 * Column management, full-screen, refresh and bulk deletion are all reachable
 * from the same toolbar and all self-evident once someone has a reason to look
 * for them. Pointing at them here would spend a first-time user's attention on
 * housekeeping instead of on the two things that are genuinely non-obvious:
 * the other tabs, and that the responses can leave the product as a file.
 *
 * ## How it shrinks
 *
 * A form with no responses yet cannot be searched, filtered or exported, so
 * those steps drop and the table step is replaced by one that says where the
 * responses will appear and how to go get some. Six screens at most, four for
 * a form that has not been answered yet.
 *
 * @type {import('~/composables/useGuidedTour.js').TourStepDefinition[]}
 */
export const SUBMISSIONS_TOUR_STEPS = [
  // Opening screen: no element -> driver.js renders a centered modal.
  { key: 'welcome', element: null, media: TOUR_WELCOME_MEDIA },
  { key: 'sections', element: '[data-tour="form-sections"]', side: 'bottom', align: 'start' },
  // Exactly one of the next two runs. `responses` needs the result summary,
  // which only renders once the form has been answered; `awaiting` needs the
  // table's empty state, and stands down again as soon as a filter is what
  // emptied the table — "nothing has come in yet" would be a lie there.
  {
    key: 'responses',
    element: '[data-tour="submissions-table"]',
    side: 'top',
    align: 'center',
    requires: '[data-tour="submissions-count"]',
  },
  {
    key: 'awaiting',
    element: '[data-tour="submissions-empty"]',
    side: 'top',
    align: 'center',
    forbids: '[data-tour="submissions-count"]',
  },
  {
    key: 'find',
    element: '[data-tour="submissions-search"]',
    side: 'bottom',
    align: 'start',
    requires: '[data-tour="submissions-count"]',
  },
  {
    key: 'export',
    element: '[data-tour="submissions-export"]',
    side: 'bottom',
    align: 'end',
    requires: '[data-tour="submissions-count"]',
  },
  { key: 'finish', element: null },
]

/** Resolve the results-screen itinerary against a DOM probe. Exported for tests. */
export function resolveSubmissionsSteps(hasAnchor) {
  return resolveSteps(SUBMISSIONS_TOUR_STEPS, hasAnchor)
}

export function useSubmissionsTour() {
  return useGuidedTour({
    steps: SUBMISSIONS_TOUR_STEPS,
    i18nPrefix: 'forms.submissions.tour',
    // The help button in the form's header, which holds the replay entry.
    replayAnchor: '[data-tour-replay="submissions"]',
  })
}
