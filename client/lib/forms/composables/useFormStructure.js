import { computed, toValue } from 'vue'
import { conditionsMet } from '../FormLogicConditionChecker'
import { isProviderPaymentBlock } from '../payments/resolvePaymentAmount.js'

/**
 * @fileoverview Composable responsible for analyzing and managing the structural aspects of a form,
 * including page breaks, field grouping, page boundaries, and determining field locations.
 */
export function useFormStructure(formConfig, managerState, formData, fieldState) {
  const form = computed(() => toValue(formConfig) || { properties: [] })

  /**
   * Checks if a field is hidden based on centralized field state service.
   */
  const isFieldHidden = (field) => {
    try {
      return !!fieldState.getState(field).hidden
    } catch (e) {
      console.error("Error checking if field is hidden:", field?.id, e)
      return field?.hidden || false // Fallback
    }
  }

  /**
   * Does this field actually put something on screen?
   *
   * Not the same question as `isFieldHidden`. `OpenFormField` renders a field
   * when `showHidden || !hidden`, because the editor and preview deliberately
   * show hidden fields with an indicator so the author can still see them.
   * `hiddenIndicator` already carries `showHiddenFields && hidden`, so reading
   * it here keeps this in step with the renderer without this composable
   * needing the strategy.
   *
   * Page breaks never render as content — they are the split itself.
   */
  const isFieldRendered = (field) => {
    if (!field || field.type === 'nf-page-break') return false
    try {
      const state = fieldState.getState(field)
      return !state.hidden || !!state.hiddenIndicator
    } catch (e) {
      console.error("Error checking if field renders:", field?.id, e)
      return !field?.hidden
    }
  }

  /**
   * Splits the form into the pages it actually renders.
   *
   * Groups and boundaries come out of a single pass deliberately. They used to
   * be computed by two functions applying different rules: grouping dropped any
   * run of properties containing nothing renderable (two page breaks in a row,
   * or a trailing one), while boundaries kept it. The two then disagreed about
   * how many pages exist, and every index derived from boundaries — which page
   * a field is on, where a new block gets inserted — pointed at the wrong page.
   * Deriving both here keeps them in step by construction.
   *
   * `pageOfIndex` maps each property index to the page that renders it.
   * Properties in a dropped run have no page of their own, so they are
   * attributed to the page that absorbs them: the following one, or the last
   * one when the run trails the form.
   *
   * @returns {{groups: Array<Array<Object>>, boundaries: Array<{start: Number, end: Number}>, pageOfIndex: Array<Number>}}
   */
  const calculatePages = () => {
    const properties = form.value.properties || []
    if (properties.length === 0) {
      return { groups: [[]], boundaries: [{ start: 0, end: -1 }], pageOfIndex: [] }
    }

    const groups = []
    const boundaries = []
    const pageOfIndex = new Array(properties.length)
    let currentGroup = []
    let startIndex = 0
    let hasRenderable = false // any non-page-break field in this group
    let orphaned = []

    const flush = (endIndex) => {
      if (currentGroup.length === 0) return

      if (hasRenderable) {
        const pageIndex = groups.length
        groups.push([...currentGroup])
        boundaries.push({ start: startIndex, end: endIndex })
        for (let i = startIndex; i <= endIndex; i++) pageOfIndex[i] = pageIndex
        for (const i of orphaned) pageOfIndex[i] = pageIndex
        orphaned = []
      } else {
        for (let i = startIndex; i <= endIndex; i++) orphaned.push(i)
      }

      currentGroup = []
      hasRenderable = false
      startIndex = endIndex + 1
    }

    properties.forEach((field, index) => {
      currentGroup.push(field)
      if (field.type !== 'nf-page-break') hasRenderable = true

      // Split only on non-hidden page breaks
      if (field.type === 'nf-page-break' && !isFieldHidden(field)) {
        flush(index)
      }

      // Last item safety
      if (index === properties.length - 1) {
        flush(index)
      }
    })

    // Ensure at least one page exists
    if (groups.length === 0) {
      groups.push([])
      boundaries.push({ start: 0, end: properties.length - 1 })
    }

    // A trailing run that never found a following page falls to the last one.
    for (const i of orphaned) pageOfIndex[i] = groups.length - 1

    return { groups, boundaries, pageOfIndex }
  }

  /**
   * Reactive computed property holding the page split.
   */
  const pages = computed(calculatePages)

  /**
   * Reactive computed property holding the field groups.
   */
  const fieldGroups = computed(() => pages.value.groups)

  /**
   * Reactive computed property holding the total number of pages.
   */
  const pageCount = computed(() => {
    const groups = fieldGroups.value
    const count = groups ? groups.length : 0
    return count
  })

  /**
   * Reactive computed property holding the page boundaries.
   */
  const pageBoundaries = computed(() => pages.value.boundaries)

  /**
   * Does this page put anything on screen right now?
   *
   * A page break splits the form structurally, so the page it opens exists even
   * once logic has hidden every block on it — `calculatePages` counts hidden
   * fields on purpose, because a page that starts hidden is still a real page
   * that logic can reveal. But "exists" and "is a step the respondent should be
   * walked through" are different questions, and only the first one had an
   * answer here. Hiding every field on a page was the only way an author could
   * express "skip this page", and it produced a step with nothing on it but a
   * Next button instead.
   */
  const isPageRendered = (pageIndex) => {
    const fields = fieldGroups.value?.[pageIndex]
    if (!Array.isArray(fields)) return false
    return fields.some(isFieldRendered)
  }

  /**
   * First page at or after `from` that renders something, or `null` when the
   * rest of the form is empty. `null` rather than a clamped index, so callers
   * have to decide what "nowhere left to go" means instead of silently landing
   * on a blank page.
   */
  const nextRenderedPage = (from) => {
    const total = pageCount.value ?? 0
    for (let i = Math.max(0, from); i < total; i++) {
      if (isPageRendered(i)) return i
    }
    return null
  }

  /** Last page at or before `from` that renders something, or `null`. */
  const previousRenderedPage = (from) => {
    const start = Math.min(from, (pageCount.value ?? 0) - 1)
    for (let i = start; i >= 0; i--) {
      if (isPageRendered(i)) return i
    }
    return null
  }

  /**
   * The page a given page break opens, read from the pages as they stand right
   * now rather than from the authored order.
   *
   * Pages are identified by their opening break because that is the only handle
   * that survives editing: an index moves the moment a block is dragged, while
   * the break keeps its id. Reading the live groups also means a break that
   * logic has hidden — which merges the page away — correctly opens nothing.
   */
  const pageOpenedByBreak = (breakId) => {
    if (!breakId) return null
    const groups = fieldGroups.value || []
    for (let i = 1; i < groups.length; i++) {
      const previous = groups[i - 1]
      const closing = previous[previous.length - 1]
      if (closing?.type === 'nf-page-break' && closing.id === breakId) return i
    }
    return null
  }

  /**
   * Where this page's Next button leads when the author has branched it.
   *
   * The rule lives on the page break because the break *is* the branch point —
   * it is the block that owns the Next button — and answering "where does this
   * page go?" should mean opening that one block rather than auditing every
   * field on the page.
   *
   * Returns null, meaning "advance normally", for every way the jump could be
   * unsafe or meaningless: conditions unmet, a destination that no longer
   * exists, or a backward target. Backward jumps are refused rather than
   * honoured because a respondent cannot tell a loop from a frozen form.
   */
  const skipTargetForPage = (pageIndex) => {
    const fields = fieldGroups.value?.[pageIndex]
    if (!Array.isArray(fields) || fields.length === 0) return null

    const closing = fields[fields.length - 1]
    if (closing?.type !== 'nf-page-break') return null

    const logic = closing.logic
    if (!Array.isArray(logic?.actions) || !logic.actions.includes('skip-to-page')) return null
    if (!logic.skipTo) return null

    try {
      if (!conditionsMet(logic.conditions, toValue(formData) || {})) return null
    } catch (e) {
      console.error('Error evaluating skip-to-page conditions:', closing?.id, e)
      return null
    }

    const target = pageOpenedByBreak(logic.skipTo)
    if (target === null || target <= pageIndex) return null

    return isPageRendered(target) ? target : nextRenderedPage(target)
  }

  /**
   * Reactive computed property for the page break field ending the current page.
   */
  const currentPageBreak = computed(() => {
    const groups = fieldGroups.value
    if (!managerState || !groups) return null

    const currentPageIndex = managerState.currentPage
    if (currentPageIndex < 0 || currentPageIndex >= groups.length) return null

    const currentPageFields = groups[currentPageIndex] || []
    if (currentPageFields.length === 0) return null

    const lastField = currentPageFields[currentPageFields.length - 1]
    // It's the current page break only if it's a page break and *not hidden*
    return (lastField && lastField.type === 'nf-page-break' && !isFieldHidden(lastField)) ? lastField : null
  })

  /**
   * Reactive computed property for the page break field ending the previous page.
   */
  const previousPageBreak = computed(() => {
    const groups = fieldGroups.value
    if (!managerState || !groups || managerState.currentPage <= 0) return null

    // The page break behind the one we'd actually land on, not the one behind
    // us in raw index order — this supplies the Back button's label, and with
    // skipped pages in between those are no longer the same page.
    const previousPageIndex = previousRenderedPage(managerState.currentPage - 1)
    if (previousPageIndex === null || previousPageIndex >= groups.length) return null

    const previousPageFields = groups[previousPageIndex] || []
    if (previousPageFields.length === 0) return null

    const lastField = previousPageFields[previousPageFields.length - 1]
    // It's the previous page break only if it's a page break and *not hidden*
    return (lastField && lastField.type === 'nf-page-break' && !isFieldHidden(lastField)) ? lastField : null
  })

  /**
   * Reactive computed property indicating if the current page is the last one.
   */
  const isLastPage = computed(() => {
    if (managerState?.currentPage === undefined || managerState?.currentPage === null || pageCount.value === undefined) {
      // console.warn('[useFormStructure] isLastPage: Invalid state, returning default true.');
      return true // Default true for safety in simple forms
    }
    // Trailing pages that render nothing are not steps. Comparing against
    // `pageCount - 1` kept offering Next on a form whose remaining pages were
    // all hidden, so the respondent had to click through blank steps to reach
    // a submit button that should already have been in front of them.
    return nextRenderedPage(managerState.currentPage + 1) === null
  })

  /**
   * Reactive computed property checking if current page has a payment block
   */
  const currentPageHasPaymentBlock = computed(() => {
    if (managerState?.currentPage === undefined || managerState?.currentPage === null) return false
    
    return hasPaymentBlock(managerState.currentPage)
  })

  /**
   * Reactive computed property returning the payment block from the current page, if any
   */
  const currentPagePaymentBlock = computed(() => {
    if (managerState?.currentPage === undefined || managerState?.currentPage === null) return undefined
    
    return getPaymentBlock(managerState.currentPage)
  })

  /**
   * Gets the fields for a specific page index.
   * @param {Number} pageIndex - The index of the page.
   * @returns {Array<Object>} Array of field objects for the page.
   */
  const getPageFields = (pageIndex) => {
    const groups = fieldGroups.value
    if (!groups) {
      console.warn("useFormStructure: getPageFields called but fieldGroups is undefined.")
      return []
    }
    return groups[pageIndex] || []
  }

  /**
   * Determines the page index for a given field index within the form properties array.
   * @param {Number} fieldIndex - The index of the field in the form.properties array.
   * @returns {Number} The page index (0-based).
   */
  const getPageForField = (fieldIndex) => {
    // Basic validation for field index
    if (fieldIndex === null || fieldIndex === undefined || 
        typeof fieldIndex !== 'number' || isNaN(fieldIndex) || fieldIndex < 0) {
      console.warn(`Invalid field index passed to getPageForField: ${fieldIndex}`)
      return 0 // Default to first page for invalid indexes
    }

    const properties = form.value.properties || []
    if (properties.length === 0 || fieldIndex >= properties.length) {
      return 0 // Default to first page
    }

    // Read the page off the same pass that built the pages, so a property in a
    // run that renders no page of its own still resolves to the page that
    // absorbs it instead of falling through to a warning.
    return pages.value.pageOfIndex[fieldIndex] ?? 0
  }

  /**
   * The inherited Stripe block, which charges in the browser before the page
   * is sent. A provider (Cardcom) block charges after the submission is saved,
   * on the provider's own page, so the page's Stripe step skips it.
   */
  const isBrowserPaymentBlock = (field) => field?.type === 'payment' && !isProviderPaymentBlock(field) && !isFieldHidden(field)

  /**
   * Checks if a given page contains a visible (non-hidden) Stripe payment block.
   * @param {Number} pageIndex - The page index.
   * @returns {Boolean} True if a visible Stripe payment block exists on the page.
   */
  const hasPaymentBlock = (pageIndex) => {
    return getPageFields(pageIndex).some(isBrowserPaymentBlock)
  }

  /**
   * Gets the visible (non-hidden) Stripe payment block field object from a given page.
   * @param {Number} pageIndex - The page index.
   * @returns {Object|undefined} The payment field object or undefined if not found or hidden.
   */
  const getPaymentBlock = (pageIndex) => {
    return getPageFields(pageIndex).find(isBrowserPaymentBlock)
  }

   /**
   * Determines the target index in the flat form.properties array for drag/drop operations.
   * @param {number} currentFieldPageIndex - The relative index of the field within the current page's field list.
   * @param {number} selectedFieldIndex - The original flat index of the field being dragged (often not needed here).
   * @param {number} currentPageIndex - The index of the page where the drop occurs.
   * @returns {number} The absolute index in the form.properties array.
   */
    const getTargetDropIndex = (relativeDropIndex, targetPageIndex) => {
      const groups = fieldGroups.value
      if (!groups) return relativeDropIndex // Fallback

      let precedingFields = 0
      for(let i = 0; i < targetPageIndex; i++) {
          precedingFields += groups[i]?.length || 0
      }
      return precedingFields + relativeDropIndex
  }

  /**
   * Sets the current page to the page containing the specified field.
   * @param {Number} fieldIndex - The index of the field in the form.properties array.
   * @returns {Number} The page index that was set.
   */
  const setPageForField = (fieldIndex) => {
    // Get the page index, with additional validation
    const pageIndex = getPageForField(fieldIndex)
    
    // Ensure we have a valid numeric page index
    if (typeof pageIndex !== 'number' || isNaN(pageIndex) || pageIndex < 0) {
      console.warn('[useFormStructure] setPageForField: Invalid page index', pageIndex)
      return
    }
    
    // Update the manager state with validated page index - DON'T USE toValue HERE
    if (managerState && managerState.currentPage !== undefined) {
      managerState.currentPage = pageIndex
    }
    
    return pageIndex
  }

  /**
   * Determines the correct index to insert a new field.
   * Considers selected field index and current page boundaries.
   * @param {Number|null} selectedFieldIndex - The index of the currently selected field in form.properties.
   * @param {Number} currentPageIndex - The current page index.
   * @param {Number|null} [explicitIndex=null] - An explicitly provided insert index.
   * @param {boolean} [insertOnSamePage=false] - If true, ensures insertion happens on the current page, even before a page break.
   * @returns {Number} The calculated index for insertion.
   */
  const determineInsertIndex = (selectedFieldIndex, currentPageIndex, explicitIndex = null, insertOnSamePage = false) => {
    if (explicitIndex !== null && typeof explicitIndex === 'number') {
      return explicitIndex
    }

    if (selectedFieldIndex !== null && selectedFieldIndex !== undefined && selectedFieldIndex >= 0) {
      return selectedFieldIndex + 1
    }

    const properties = form.value.properties || []
    if (properties.length === 0) {
      return 0
    }

    const boundaries = pageBoundaries.value
    // Use managerState directly without toValue
    const pageIdx = currentPageIndex ?? managerState?.currentPage ?? 0 // Use provided or state page index

    if (!boundaries || boundaries.length === 0 || pageIdx >= boundaries.length || pageIdx < 0) {
      // Fallback to end of the form if boundaries/page index is invalid
      return properties.length
    }

    const currentBoundary = boundaries[pageIdx]
    const endOfPageIdx = currentBoundary.end

    if (insertOnSamePage) {
        const lastField = properties[endOfPageIdx]
        if (lastField?.type === 'nf-page-break' && !isFieldHidden(lastField)) {
            return endOfPageIdx // Insert before the page break
        }
    }
    
    // Insert at the end of the current page (index after the last field of that page)
    return currentBoundary.end + 1
  }

  // --- Exposed API --- 
  return {
    // Reactive Computed Properties
    fieldGroups,
    pageCount,
    pageBoundaries,
    currentPageBreak,
    previousPageBreak,
    isLastPage,
    currentPage: computed(() => managerState?.currentPage ?? 0),
    currentPageHasPaymentBlock,
    currentPagePaymentBlock,

    // Methods
    getPageFields,    // Get fields for a specific page
    getPageForField,  // Find which page a field index belongs to
    hasPaymentBlock,  // Check if a page has a payment block
    getPaymentBlock,  // Get the payment block from a page
    isFieldHidden,    // Check if a specific field is hidden by state
    isFieldRendered,  // Check if a field actually renders (honours showHiddenFields)
    isPageRendered,   // Check if a page renders anything at all
    nextRenderedPage, // First page at/after an index that renders something
    previousRenderedPage, // Last page at/before an index that renders something
    pageOpenedByBreak,    // Page index a given page break opens, or null
    skipTargetForPage,    // Branch target for a page's Next button, or null
    getTargetDropIndex, // Calculate absolute index for drag/drop
    determineInsertIndex, // Calculate where to insert a new field
    setPageForField // Set the current page to the page containing the specified field
  }
} 