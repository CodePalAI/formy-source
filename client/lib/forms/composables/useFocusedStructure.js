import { computed, toValue } from 'vue'
import { isProviderPaymentBlock } from '../payments/resolvePaymentAmount.js'

export function useFocusedStructure(formConfig, managerState, formData, fieldState) {
  const form = computed(() => toValue(formConfig) || { properties: [] })

  const isFieldHidden = (field) => {
    try {
      return !!fieldState.getState(field).hidden
    } catch {
      return !!field?.hidden
    }
  }

  const visibleProperties = computed(() => {
    const properties = form.value.properties || []
    // Focused: one field per page; exclude hidden fields so slides are never empty
    return properties.filter(field => !isFieldHidden(field))
  })

  const fieldGroups = computed(() => {
    const properties = visibleProperties.value || []
    if (properties.length === 0) return [[]]
    return properties.map(field => [field])
  })

  const pageCount = computed(() => {
    const groups = fieldGroups.value
    return groups ? groups.length : 0
  })

  const isLastPage = computed(() => {
    if (managerState?.currentPage === undefined || managerState?.currentPage === null || pageCount.value === undefined) {
      return true
    }
    return managerState.currentPage === pageCount.value - 1
  })

  const getPageFields = (pageIndex) => {
    const groups = fieldGroups.value
    if (!groups) return []
    return groups[pageIndex] || []
  }

  /**
   * Focused mode builds its pages from `visibleProperties`, so a hidden field
   * never gets a page in the first place and every page here renders by
   * construction. These exist so the manager can walk pages the same way in
   * both presentation styles rather than branching on the style at each call.
   */
  const isPageRendered = (pageIndex) => getPageFields(pageIndex).length > 0

  const nextRenderedPage = (from) => {
    const total = pageCount.value ?? 0
    for (let i = Math.max(0, from); i < total; i++) {
      if (isPageRendered(i)) return i
    }
    return null
  }

  const previousRenderedPage = (from) => {
    const start = Math.min(from, (pageCount.value ?? 0) - 1)
    for (let i = start; i >= 0; i--) {
      if (isPageRendered(i)) return i
    }
    return null
  }

  /**
   * Focused mode puts one field on a page and has no page breaks, so there is
   * no block to hang a branch on and nothing to branch past. Present so the
   * manager can ask both structures the same question.
   */
  const pageOpenedByBreak = () => null
  const skipTargetForPage = () => null

  // Only the inherited Stripe block charges in the browser before sending; a
  // provider (Cardcom) block charges after the submission is saved.
  const isBrowserPaymentBlock = (field) => field?.type === 'payment' && !isProviderPaymentBlock(field) && !isFieldHidden(field)

  const hasPaymentBlock = (pageIndex) => {
    return getPageFields(pageIndex).some(isBrowserPaymentBlock)
  }

  const getPaymentBlock = (pageIndex) => {
    return getPageFields(pageIndex).find(isBrowserPaymentBlock)
  }

  const currentPageHasPaymentBlock = computed(() => {
    if (managerState?.currentPage === undefined || managerState?.currentPage === null) return false
    return hasPaymentBlock(managerState.currentPage)
  })

  const currentPagePaymentBlock = computed(() => {
    if (managerState?.currentPage === undefined || managerState?.currentPage === null) return undefined
    return getPaymentBlock(managerState.currentPage)
  })

  // Utilities used by editor/drag in classic; provide no-ops or simple mapping
  const getPageForField = (fieldIndex) => {
    const allProperties = form.value.properties || []
    const visible = visibleProperties.value || []
    
    // Get the field from the full properties array
    const field = allProperties[fieldIndex]
    
    // If field is hidden, return current page (don't change it)
    if (field && isFieldHidden(field)) {
      return managerState?.currentPage ?? 0
    }
    
    // Find the index of this field in visible properties
    const visibleIndex = visible.findIndex(f => f?.id === field?.id)
    
    if (visibleIndex >= 0) {
      return visibleIndex
    }
    
    // Fallback
    if (visible.length === 0) return 0
    return Math.min(fieldIndex, visible.length - 1)
  }

  const setPageForField = (fieldIndex) => {
    const pageIndex = getPageForField(fieldIndex)
    if (typeof pageIndex === 'number' && !isNaN(pageIndex) && pageIndex >= 0) {
      if (managerState && managerState.currentPage !== undefined) managerState.currentPage = pageIndex
    }
    return pageIndex
  }

  const getTargetDropIndex = (relativeDropIndex, _targetPageIndex) => {
    // In focused mode, the VueDraggable renders ALL form.properties (not filtered)
    // So the indices from Vue Draggable are ALREADY absolute indices!
    // We just need to clamp them to valid range
    const properties = form.value.properties || []
    
    const absoluteIndex = Math.max(0, Math.min(relativeDropIndex, properties.length))
    return absoluteIndex
  }

  const determineInsertIndex = (selectedFieldIndex, currentPageIndex, explicitIndex = null, _insertOnSamePage = false) => {
    if (explicitIndex !== null && typeof explicitIndex === 'number') return explicitIndex
    if (selectedFieldIndex !== null && selectedFieldIndex !== undefined && selectedFieldIndex >= 0) return selectedFieldIndex + 1
    const properties = visibleProperties.value || []
    if (properties.length === 0) return 0
    const pageIdx = currentPageIndex ?? managerState?.currentPage ?? 0
    return Math.max(0, Math.min(properties.length, pageIdx + 1))
  }

  return {
    fieldGroups,
    pageCount,
    isLastPage,
    currentPage: computed(() => managerState?.currentPage ?? 0),
    currentPageHasPaymentBlock,
    currentPagePaymentBlock,
    getPageFields,
    getPageForField,
    hasPaymentBlock,
    getPaymentBlock,
    getTargetDropIndex,
    determineInsertIndex,
    setPageForField,
    isFieldHidden,
    isPageRendered,
    nextRenderedPage,
    previousRenderedPage,
    pageOpenedByBreak,
    skipTargetForPage
  }
}


