/**
 * Why a page break renders nothing.
 *
 * A page break only produces a page when the run of properties it closes has
 * something to render. Two arrangements silently produce no page at all, and
 * the editor gives no sign of it — the author drops a break in, sees the block
 * appear in the list, and reasonably assumes a page now exists:
 *
 *   - a break that is the last property in the form: nothing follows it, so no
 *     page opens after it and its button never renders (the final page shows
 *     the submit button instead);
 *   - a break whose run contains only other breaks: there is nothing to put on
 *     the page it would close.
 *
 * The "renderable" test mirrors `calculatePages` in `useFormStructure`
 * exactly, including counting hidden fields: a page whose blocks all start
 * hidden is still a real page, because logic can reveal them — that is how a
 * scored questionnaire shows one result paragraph out of several.
 */
export const PAGE_BREAK_TRAILING = 'trailing'
export const PAGE_BREAK_EMPTY = 'empty'

const isVisibleBreak = (property) => property?.type === 'nf-page-break' && !property?.hidden

/**
 * @param {Array<Object>} properties - The form's properties, in order.
 * @param {String} fieldId - Id of the page break to inspect.
 * @returns {String|null} One of the PAGE_BREAK_* reasons, or null when the
 *   break does open a page.
 */
export function inertPageBreakReason(properties, fieldId) {
  const list = Array.isArray(properties) ? properties : []
  const index = list.findIndex((property) => property?.id === fieldId)
  if (index === -1) return null

  // A hidden break is not a split at all, so it is not misleading either.
  if (!isVisibleBreak(list[index])) return null

  if (index === list.length - 1) return PAGE_BREAK_TRAILING

  let start = 0
  for (let i = index - 1; i >= 0; i--) {
    if (isVisibleBreak(list[i])) {
      start = i + 1
      break
    }
  }

  const closes = list.slice(start, index)
  if (!closes.some((property) => property?.type !== 'nf-page-break')) {
    return PAGE_BREAK_EMPTY
  }

  return null
}

/**
 * The pages a form splits into, as the author sees them.
 *
 * Mirrors `calculatePages` in `useFormStructure` — including counting hidden
 * blocks, for the reason given above — but works from the authored properties
 * alone, with no respondent and no resolved field state. The editor needs the
 * same page list to offer "skip to…" targets, and deriving it a second time by
 * eye is how the two drift apart.
 *
 * A page is identified by the break that *opens* it, because that is the only
 * stable handle: page indices move the moment a block is dragged, while the
 * break carries a uuid that survives reordering. The first page is opened by
 * nothing, so its `openedBy` is null.
 *
 * @param {Array<Object>} properties - The form's properties, in order.
 * @returns {Array<{index: Number, openedBy: String|null, name: String|null}>}
 */
export function formPages(properties) {
  const list = Array.isArray(properties) ? properties : []
  const pages = []

  let currentGroup = []
  let hasRenderable = false
  let openedBy = null

  const flush = (closingBreakId) => {
    if (currentGroup.length === 0) return

    if (hasRenderable) {
      const named = currentGroup.find(
        (property) => property?.type !== 'nf-page-break' && property?.name,
      )
      pages.push({ index: pages.length, openedBy, name: named?.name ?? null })
      // Only a run that became a page hands the next one its opening break. A
      // dropped run is absorbed by the page that follows, which is still
      // opened by the last break that actually split something.
      openedBy = closingBreakId
    }

    currentGroup = []
    hasRenderable = false
  }

  list.forEach((property, index) => {
    currentGroup.push(property)
    if (property?.type !== 'nf-page-break') hasRenderable = true

    if (isVisibleBreak(property)) flush(property.id)
    if (index === list.length - 1) flush(null)
  })

  return pages
}

/**
 * Index of the page the given break opens, or null when it opens none — the
 * break was deleted, hidden, or is one of the inert arrangements above.
 */
export function pageIndexForBreakId(properties, breakId) {
  if (!breakId) return null
  const page = formPages(properties).find((entry) => entry.openedBy === breakId)
  return page ? page.index : null
}
