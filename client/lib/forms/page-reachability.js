import FormLogicPropertyResolver from './FormLogicPropertyResolver.js'
import { conditionsMet } from './FormLogicConditionChecker'
import { withSelectOptionNames } from './select-option-names.js'

/**
 * Which questions sit on a page the respondent's route never reached.
 *
 * A page break can carry a `skip-to-page` rule, so a respondent can be sent
 * from page 1 to page 4 and never see what was on 2 and 3. This walks the
 * route `useFormStructure` and `routePageIndexes` walk, as a pure function of
 * the form and the answers, so the response can be worked out without a
 * mounted form.
 *
 * Keep in sync with `App\Service\Forms\FormPageReachability`.
 */

const SKIP_ACTION = 'skip-to-page'

/**
 * Ids of the fields on pages this route never reached.
 *
 * @param {Object} form - the form, with `properties`
 * @param {Object} values - the answers, computed and rule-set values merged in
 * @returns {Set<string>}
 */
export function unreachedFieldIds(form, values) {
  // A focused form shows one question at a time and has no page to branch
  // past: the browser ignores a skip rule there.
  if (form?.presentation_style === 'focused' && !form?.document_template) return new Set()

  const properties = Array.isArray(form?.properties) ? form.properties : []
  const data = withSelectOptionNames(properties, values && typeof values === 'object' ? values : {})
  const pages = pagesOf(properties, data)
  const unreached = new Set()
  if (pages.length < 2) return unreached

  const reached = walk(pages, data)
  pages.forEach((page, index) => {
    if (reached.has(index)) return
    for (const field of page) {
      if (field.id != null) unreached.add(String(field.id))
    }
  })
  return unreached
}

// Pages each closed by their own visible break, as `calculatePages` splits
// them: a run with nothing but page breaks in it is no page at all.
function pagesOf(properties, values) {
  const pages = []
  let page = []
  let hasContent = false
  for (const field of properties) {
    if (!field || typeof field !== 'object' || Array.isArray(field)) continue
    page.push(field)
    const isBreak = field.type === 'nf-page-break'
    hasContent = hasContent || !isBreak
    if (isBreak && !isHidden(field, values)) {
      if (hasContent) pages.push(page)
      page = []
      hasContent = false
    }
  }
  if (hasContent) pages.push(page)
  return pages
}

// Each Next goes where the page's branch sends it, or else to the next page
// with anything on screen. A skip only goes forward, so the walk ends.
function walk(pages, values) {
  const reached = new Set([0])
  for (let current = 0; current < pages.length;) {
    const next = skipTargetForPage(pages, current, values) ?? nextRenderedPage(pages, current + 1, values)
    if (next === null || next <= current) break
    reached.add(next)
    current = next
  }
  return reached
}

function skipTargetForPage(pages, pageIndex, values) {
  const page = pages[pageIndex] || []
  const closing = page[page.length - 1]
  if (closing?.type !== 'nf-page-break') return null

  const logic = closing.logic
  if (!Array.isArray(logic?.actions) || !logic.actions.includes(SKIP_ACTION) || !logic.skipTo) return null

  try {
    if (!conditionsMet(logic.conditions, values)) return null
  } catch {
    // The browser advances normally past a branch it cannot read.
    return null
  }

  const target = pageOpenedByBreak(pages, logic.skipTo)
  if (target === null || target <= pageIndex) return null

  return isRendered(pages[target], values) ? target : nextRenderedPage(pages, target, values)
}

function pageOpenedByBreak(pages, breakId) {
  for (let i = 1; i < pages.length; i++) {
    const previous = pages[i - 1]
    const closing = previous[previous.length - 1]
    if (closing?.type === 'nf-page-break' && String(closing.id ?? '') === String(breakId)) return i
  }
  return null
}

function nextRenderedPage(pages, from, values) {
  for (let i = Math.max(0, from); i < pages.length; i++) {
    if (isRendered(pages[i], values)) return i
  }
  return null
}

// A page break is the split, not content.
function isRendered(page, values) {
  return page.some((field) => field.type !== 'nf-page-break' && !isHidden(field, values))
}

// Hidden as the browser's field state reads it: a PDF-only block is never on
// the web form, and a rule that cannot be read leaves the field as the author
// set it.
function isHidden(field, values) {
  if (field?.pdf_display_mode === 'pdf_only') return true
  try {
    return !!new FormLogicPropertyResolver(field, values).isHidden()
  } catch {
    return !!field?.hidden
  }
}
