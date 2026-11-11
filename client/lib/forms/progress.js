import blocksTypes from '~/data/blocks_types.json'

/**
 * Which questions the progress bar still counts against the respondent.
 *
 * This is the same predicate the submit path enforces, deliberately: a bar that
 * reads 100% and a form that accepts the submission should be answering one
 * question, not two that happen to agree most of the time.
 *
 * @param {Array<Object>} properties  the form's fields, authored order
 * @param {Map<String, {required: Boolean, hidden: Boolean}>|null} statesById
 *   resolved per-field state from the form manager, or null before the manager
 *   has produced any (server-rendered first paint, or a bar mounted without a
 *   manager in a preview)
 * @param {((field: Object, index: Number) => Boolean)|null} onRoute
 *   whether the field sits on a page the respondent's route reaches, or null
 *   when every page is on it
 * @returns {Array<Object>} the subset of `properties` the fraction is built on
 */
export function countableRequiredFields(properties, statesById, onRoute = null) {
  return (Array.isArray(properties) ? properties : []).filter((field, index) => {
    if (!field?.id) return false
    if (onRoute && !onRoute(field, index)) return false

    const resolved = statesById?.get?.(field.id)
    // No resolved state yet means logic has not run, not that logic said no —
    // so fall back to what the author typed rather than emptying the bar.
    if (!resolved) return !!field.required

    return !!resolved.required && !resolved.hidden
  })
}

/**
 * The pages the respondent's route passes through, as the answers stand.
 *
 * From the first page, each Next press follows the page break's `skip-to-page`
 * branch, or else the next page that renders anything — the walk
 * `advanceToNextRenderedPage` in useFormManager takes. The server walks the
 * same route (`FormPageReachability`) and does not enforce a question on a page
 * it jumps over, so a required field there must not hold the bar below 100% on
 * a form the server will accept.
 *
 * @param {Object|null} structure the form manager's structure adapter
 * @returns {Set<Number>|null} the reached page indexes, or null when the
 *   structure cannot say (every page then counts)
 */
export function routePageIndexes(structure) {
  const total = structure?.pageCount?.value
  if (typeof structure?.skipTargetForPage !== 'function'
    || typeof structure?.nextRenderedPage !== 'function'
    || !(total > 0)) return null

  const reached = new Set([0])
  for (let current = 0; current < total;) {
    const next = structure.skipTargetForPage(current) ?? structure.nextRenderedPage(current + 1)
    if (next === null || next === undefined || next <= current) break
    reached.add(next)
    current = next
  }

  return reached
}

/**
 * Whether a block asks the respondent something.
 *
 * Text, image, divider and the other `nf-*` blocks are content — a cover or a
 * heading — not a question, so they must not count toward "שאלה X מתוך Y".
 * `blocks_types.json` is the source of truth (`is_input`); a type it does not
 * list counts unless it is an `nf-*` layout block.
 */
export function isQuestionBlock(block) {
  const type = block?.type
  if (typeof type !== 'string' || !type) return false
  const definition = blocksTypes[type]
  if (definition) return definition.is_input !== false
  return !type.startsWith('nf-')
}

/**
 * Where the respondent stands among the questions in focused (one per screen)
 * mode, counting only screens that ask something.
 *
 * @param {Array<Object|null>} screenBlocks the block shown on each screen, in order
 * @param {Number} currentIndex the screen the respondent is on
 * @param {Boolean} [submitted=false] a submitted form reads as finished
 * @returns {{current: Number, total: Number}|null} null when the current screen
 *   is not a question (or the form has none), so no count is shown there
 */
export function focusedQuestionPosition(screenBlocks, currentIndex, submitted = false) {
  const screens = Array.isArray(screenBlocks) ? screenBlocks : []
  const total = screens.filter(isQuestionBlock).length
  if (total === 0) return null
  if (submitted) return { current: total, total }
  if (!isQuestionBlock(screens[currentIndex])) return null

  const current = screens.slice(0, currentIndex + 1).filter(isQuestionBlock).length
  return { current, total }
}

/**
 * `focusedQuestionPosition` read off a form manager's structure. A structure
 * that cannot say which block sits on each screen falls back to counting every
 * screen, rather than going silent about where the respondent is.
 *
 * @param {Object|null} structure the focused structure adapter
 * @param {Number} currentIndex the screen the respondent is on
 * @param {Boolean} [submitted=false]
 * @returns {{current: Number, total: Number}|null}
 */
export function focusedQuestionPositionFor(structure, currentIndex, submitted = false) {
  const pageCount = structure?.pageCount
  const total = Number((pageCount && typeof pageCount === 'object' && 'value' in pageCount ? pageCount.value : pageCount) ?? 0) || 1
  if (typeof structure?.getPageFields !== 'function') {
    return { current: submitted ? total : Math.min((currentIndex ?? 0) + 1, total), total }
  }
  const screens = Array.from({ length: total }, (_, i) => structure.getPageFields(i)?.[0] ?? null)
  return focusedQuestionPosition(screens, currentIndex ?? 0, submitted)
}
