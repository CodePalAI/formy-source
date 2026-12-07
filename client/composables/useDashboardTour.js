import { useGuidedTour, resolveSteps, TOUR_WELCOME_MEDIA } from '~/composables/useGuidedTour.js'

/**
 * Guided tour of the dashboard. Never started on its own: the one tour Formy
 * offers is the builder's, and this one is replayed from the user menu.
 *
 * The driver.js machinery lives in `useGuidedTour.js`; this file is just the
 * itinerary. See `docs/front-end/guided-tours.mdx`.
 *
 * The audience is non-technical, so the tour is deliberately small: six screens
 * at most, and four for a brand-new workspace, because steps whose anchor is
 * absent are dropped before the tour starts.
 *
 * @type {import('~/composables/useGuidedTour.js').TourStepDefinition[]}
 */
export const DASHBOARD_TOUR_STEPS = [
  // Opening screen: no element -> driver.js renders a centered modal.
  { key: 'welcome', element: null, media: TOUR_WELCOME_MEDIA },
  { key: 'create', element: '[data-tour="create-form"]', side: 'bottom', align: 'end' },
  // Exactly one of these two matches: the quick-start launchpad only renders for
  // an empty workspace, the forms list only once forms exist.
  { key: 'quickstart', element: '[data-tour="quick-start"]', side: 'top', align: 'center' },
  { key: 'forms', element: '[data-tour="forms-list"]', side: 'top', align: 'center' },
  {
    key: 'organize',
    element: '[data-tour="forms-toolbar"]',
    side: 'bottom',
    align: 'start',
    // Searching and filtering is meaningless with nothing to search, so this
    // step is skipped entirely for a brand-new workspace.
    requires: '[data-tour="forms-list"]',
  },
  { key: 'insights', element: '[data-tour="insights-tab"]', side: 'bottom', align: 'start' },
  { key: 'finish', element: null },
]

/** Resolve the dashboard itinerary against a DOM probe. Exported for tests. */
export function resolveDashboardSteps(hasAnchor) {
  return resolveSteps(DASHBOARD_TOUR_STEPS, hasAnchor)
}

export function useDashboardTour() {
  return useGuidedTour({
    steps: DASHBOARD_TOUR_STEPS,
    i18nPrefix: 'dashboard.tour',
    // The user menu in the sidebar, which holds the replay entry.
    replayAnchor: '[data-tour-replay="dashboard"]',
  })
}
