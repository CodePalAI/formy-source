import { useGuidedTour, resolveSteps, TOUR_WELCOME_MEDIA } from '~/composables/useGuidedTour.js'

/**
 * Guided tour of the address book (`/contacts`), offered (never started on its
 * own) the first time a user opens it.
 *
 * The driver.js machinery lives in `useGuidedTour.js`; this file is just the
 * itinerary. See `docs/front-end/guided-tours.mdx`.
 *
 * ## Why this screen gets a tour at all
 *
 * An address book looks like it explains itself, and that is precisely the
 * problem: it looks like a place to type in people one at a time. Two of the
 * three things that make it worth having are folded into a single ⋯ button —
 * importing a file, and the groups that turn a list into an audience — and the
 * third, that any of this feeds a bulk send, is on a different screen entirely.
 * A user who never opens that menu will hand-type two hundred contacts, or,
 * more likely, give up and decide the product is not for them.
 *
 * So the tour ends by pointing off this page. The address book is not the
 * destination; it is the thing that makes the next screen worth using, and the
 * last step says so.
 *
 * ## How it shrinks
 *
 * An empty book cannot be searched or sorted, so the search step drops and the
 * list step is replaced by one that says what to put here and how. The
 * replacement is anchored to the first-run empty card specifically, not to any
 * empty list: somebody who has simply mistyped a search gets neither step,
 * because "your address book is empty" would be false and "here is your list"
 * would be pointing at a shrug.
 *
 * ## What it deliberately leaves out
 *
 * Sorting, paging, per-row editing and the select-all checkbox are ordinary
 * list mechanics. The row step mentions that rows can be ticked, because that
 * is what unlocks the bulk actions, and leaves the rest to be discovered.
 *
 * @type {import('~/composables/useGuidedTour.js').TourStepDefinition[]}
 */
export const CONTACTS_TOUR_STEPS = [
  // Opening screen: no element -> driver.js renders a centered modal.
  { key: 'welcome', element: null, media: TOUR_WELCOME_MEDIA },
  { key: 'add', element: '[data-tour="contacts-add"]', side: 'bottom', align: 'end' },
  { key: 'tools', element: '[data-tour="contacts-tools"]', side: 'bottom', align: 'end' },
  // Filtering a list of nothing is not a feature. `requires` the populated
  // list rather than forbidding the empty card, so it also stands down on the
  // "nothing matched" state, where the controls are already the user's problem.
  {
    key: 'find',
    element: '[data-tour="contacts-filters"]',
    side: 'bottom',
    align: 'start',
    requires: '[data-tour="contacts-list"]',
  },
  // Exactly one of the next two runs, and on a filtered-empty list neither
  // does: `contacts-empty` is on the first-run card only. `forbids` makes the
  // exclusivity a property of the tour rather than a happy accident of the
  // template's `v-else-if` chain.
  { key: 'list', element: '[data-tour="contacts-list"]', side: 'top', align: 'center' },
  {
    key: 'empty',
    element: '[data-tour="contacts-empty"]',
    side: 'top',
    align: 'center',
    forbids: '[data-tour="contacts-list"]',
  },
  // The payoff, and the only step that points somewhere else on purpose.
  // `side: 'bottom'` because the sidebar changes edges between LTR and RTL and
  // below a nav item is below it in both.
  { key: 'send', element: '[data-tour="nav-bulk-send"]', side: 'bottom', align: 'start' },
  { key: 'finish', element: null },
]

/** Resolve the address-book itinerary against a DOM probe. Exported for tests. */
export function resolveContactsSteps(hasAnchor) {
  return resolveSteps(CONTACTS_TOUR_STEPS, hasAnchor)
}

export function useContactsTour() {
  return useGuidedTour({
    steps: CONTACTS_TOUR_STEPS,
    i18nPrefix: 'contacts.tour',
    // The help button in the page header, which holds the replay entry.
    replayAnchor: '[data-tour-replay="contacts"]',
  })
}
