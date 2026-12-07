import { useGuidedTour, resolveSteps, TOUR_WELCOME_MEDIA } from '~/composables/useGuidedTour.js'

/**
 * Guided tour of the bulk send wizard (`/bulk-send`), offered (never started
 * on its own) the first time a user opens it.
 *
 * The driver.js machinery lives in `useGuidedTour.js`; this file is just the
 * itinerary. See `docs/front-end/guided-tours.mdx`.
 *
 * ## Why this screen gets a tour at all
 *
 * It is the only screen in the product that spends the user's money, and the
 * only one built as a wizard. Both of those cut the same way: a person can see
 * a third of the screen and not know what the other two thirds are going to ask
 * of them, or what the bill at the end depends on. Two things in particular are
 * invisible from step one — that recipients can come from a saved group or a
 * pasted list rather than being typed one at a time, and that the bar under the
 * wizard is a live price, not a total printed after the fact.
 *
 * The mode switch is the other reason. Sending a form to be *filled in* and
 * sending one to be *signed* are different products to the person paying for
 * them, and it is chosen once, at the top of the first panel, by a control
 * small enough to be taken for decoration.
 *
 * ## Why it drives the wizard
 *
 * Steps two and three of the wizard are `v-show`-hidden behind step one, so a
 * tour that only points at things would be a tour of the form picker. Each step
 * here declares which panel it lives on, and the shared engine flips the wizard
 * there before highlighting anything — the user watches the screen they are
 * about to have to fill in, without having to fill it in first.
 *
 * That is also why every step declares a panel, including the ones on the first
 * panel: going *back* has to return the wizard as reliably as going forward.
 *
 * ## What it deliberately leaves out
 *
 * The past-sends history below the wizard is empty for exactly the audience
 * this tour has, and the per-source controls inside the recipients panel
 * (search, paging, save-as-group) explain themselves once someone is standing
 * in front of them. Seven screens is the ceiling; these are what came off.
 *
 * @typedef {import('~/composables/useGuidedTour.js').TourStepDefinition &
 *   { pane: number }} BulkSendStepDefinition
 *
 * @type {BulkSendStepDefinition[]}
 */
export const BULK_SEND_TOUR_STEPS = [
  // Opening screen: no element -> driver.js renders a centered modal.
  { key: 'welcome', element: null, media: TOUR_WELCOME_MEDIA, pane: 0 },
  { key: 'mode', element: '[data-tour="bulk-mode"]', side: 'bottom', align: 'start', pane: 0 },
  { key: 'form', element: '[data-tour="bulk-forms"]', side: 'top', align: 'center', pane: 0 },
  {
    key: 'recipients',
    element: '[data-tour="bulk-sources"]',
    side: 'bottom',
    align: 'start',
    pane: 1,
  },
  { key: 'review', element: '[data-tour="bulk-review"]', side: 'top', align: 'center', pane: 2 },
  // The action bar, not the review summary: the running count and price live in
  // the bar now, and it is the one element on the screen that is never scrolled
  // past. `side: 'top'` because the bar sits at the foot of the wizard, and
  // above it is above it in both writing directions.
  { key: 'cost', element: '[data-tour="bulk-cost"]', side: 'top', align: 'end', pane: 2 },
  { key: 'finish', element: null, pane: 2 },
]

/**
 * Bind the itinerary to a wizard.
 *
 * @param {(pane: number) => void} goToPane - move the wizard to a panel.
 * @returns {import('~/composables/useGuidedTour.js').TourStepDefinition[]}
 */
export function buildBulkSendSteps(goToPane) {
  return BULK_SEND_TOUR_STEPS.map(({ pane, ...step }) => ({
    ...step,
    enter: () => goToPane(pane),
  }))
}

/**
 * Resolve the bulk-send itinerary against a DOM probe. Exported for tests.
 *
 * Both probes are taken because the wizard's hidden panels are present but
 * unmeasurable, which is the whole point of the `enter` hook — see
 * `resolveSteps`.
 */
export function resolveBulkSendSteps(hasAnchor, hasNode = hasAnchor) {
  return resolveSteps(buildBulkSendSteps(() => {}), hasAnchor, hasNode)
}

/**
 * @param {(pane: number) => void} goToPane - move the wizard to a panel.
 */
export function useBulkSendTour(goToPane) {
  return useGuidedTour({
    steps: buildBulkSendSteps(goToPane),
    i18nPrefix: 'bulk_send.tour',
    // The help button in the page header, which holds the replay entry.
    replayAnchor: '[data-tour-replay="bulk-send"]',
  })
}
