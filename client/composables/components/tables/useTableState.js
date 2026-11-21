import { computed, toValue } from 'vue'
import { useTableColumnPreferences } from './useTableColumnPreferences'
import debounce from 'debounce'
import { useNuxtApp } from '#app'
import { submissionFields } from '~/lib/forms/submissionPresentation'
import { usePlanFeatureGate } from '~/composables/usePlanFeatureGate'
import { useCurrentWorkspace } from '~/composables/query/useCurrentWorkspace'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import { showsDraftResponses } from '~/lib/forms/save-for-later.js'
import {
  ATTRIBUTION_PARAMETERS,
  attributionColumnAccessor,
  attributionColumnId,
  detectedAttributionParameters,
} from '~/lib/forms/submissionAttribution'
import { BATCH_FILL_COLUMN_ID, batchFillColumnAccessor, rowsHaveBatchFill } from '~/lib/forms/batchFillProvenance'

const ACTIONS_COLUMN_WIDTH = 152
const SELECTION_COLUMN_WIDTH = 44
export const PINNED_COLUMN_MAX_WIDTH = 240

/**
 * Default visibility for a column the user has expressed no preference on:
 * removed fields and opt-in columns (campaign attribution) start hidden,
 * everything else starts visible.
 */
const defaultColumnVisibility = (col) => !col?.isRemoved && !col?.hiddenByDefault

// Provides a composable for managing the state of a table component, including column visibility, pinning, sizing, and wrapping.
// It synchronizes table state with user preferences (such as column order and visibility) and supports dynamic updates based on form structure and workspace context.

export function useTableState(form, withActions = false, rows = []) {
  // Internal preferences helper (hidden from consumers)
  const columnPreferences = useTableColumnPreferences(
    computed(() => form.value?.id || form.value?.slug)
  )

  const { getColumnPreference, setColumnPreference } = columnPreferences
  const { current: workspace } = useCurrentWorkspace()
  const planWorkspace = computed(() => formPlanWorkspace(toValue(form), workspace.value))
  const {
    isAllowed: canSeePartialSubmissions,
    requestUpgrade: requestPartialSubmissionsUpgrade,
  } = usePlanFeatureGate('partial_submissions', { workspace: planWorkspace })
  const {
    isAllowed: canSeeIpTracking,
    requestUpgrade: requestIpTrackingUpgrade,
  } = usePlanFeatureGate('ip_tracking', { workspace: planWorkspace })

  const t = (key, fallback) => {
    try {
      const i18n = useNuxtApp().$i18n
      if (i18n && typeof i18n.t === 'function') {
        const value = i18n.t(key)
        if (value && value !== key) return value
      }
    } catch {
      // i18n may not be available (e.g., in unit tests); fall through to fallback
    }
    return fallback
  }

  /* -------------------------------------------------------------------------- */
  /*                               Column config                               */
  /* -------------------------------------------------------------------------- */

  // Discovery metadata never enters TanStack's columns or export preferences:
  // a saved visibility preference must not reveal a forbidden data accessor.
  const lockedColumns = computed(() => [
    ...(!canSeePartialSubmissions.value ? [{
      id: 'status',
      header: t('forms.submissions.columns.status', 'Status'),
      feature: 'partial_submissions',
      locked: true,
    }] : []),
    ...(!canSeeIpTracking.value ? [{
      id: 'ip_address',
      header: t('forms.submissions.columns.ip_address', 'IP Address'),
      feature: 'ip_tracking',
      locked: true,
    }] : []),
  ])
  const isColumnLocked = (id) => lockedColumns.value.some(column => column.id === id)
  const requestColumnUpgrade = (id) => {
    if (id === 'status') requestPartialSubmissionsUpgrade()
    else if (id === 'ip_address') requestIpTrackingUpgrade()
  }

  // Computed column configurations (base definition for every column)
  const columnConfigurations = computed(() => {
    try {
      const baseColumns = submissionFields(form.value).filter(column => !isColumnLocked(column.id)).map(column => ({
        ...column,
        enableResizing: true,
        minSize: 100,
        maxSize: 500,
      }))

       // Add created_at column if not present
       if (!baseColumns.find(property => property.id === 'created_at')) {
         baseColumns.push({
           id: 'created_at',
           accessorKey: 'created_at',
           header: t('forms.submissions.columns.created_at', 'Created at'),
           type: 'date',
           enableResizing: true,
           minSize: 100,
           maxSize: 500,
         })
       }

       if (canSeePartialSubmissions.value && showsDraftResponses(form.value)) {
         if (!baseColumns.find(property => property.id === 'status')) {
           baseColumns.push({
            id: 'status',
            accessorKey: 'status',
            header: t('forms.submissions.columns.status', 'Status'),
            type: 'status',
            enableColumnFilter: true,
            filterFn: 'equals',
            enableResizing: true,
            minSize: 100,
            maxSize: 500,
           })
         }
       }

       // Where a routed document stands. The customer requirement this whole
       // feature exists for is seeing which stage each submission is at
       // without opening anything, so it is a column rather than only a
       // detail-drawer tab.
       if (form.value?.signing_flow_enabled ?? false) {
         if (!baseColumns.find(property => property.id === 'signing_status')) {
           baseColumns.push({
             id: 'signing_status',
             accessorKey: 'signing_status',
             header: t('signing.timeline.title'),
             type: 'signing_status',
             enableColumnFilter: true,
             filterFn: 'equals',
             enableResizing: true,
             minSize: 120,
             maxSize: 400,
           })
         }
       }

       if (canSeeIpTracking.value && (form.value?.enable_ip_tracking ?? false)) {
         if (!baseColumns.find(property => property.id === 'ip_address')) {
           baseColumns.push({
            id: 'ip_address',
            accessorKey: 'ip_address',
            header: t('forms.submissions.columns.ip_address', 'IP Address'),
            type: 'ip_address',
            enableResizing: true,
            minSize: 100,
            maxSize: 500,
           })
         }
       }

       // Campaign attribution columns, hidden by default and offered only when
       // they are relevant: a parameter this form has actually received, or one
       // the user already expressed a preference on. Defining all sixteen
       // unconditionally would bury the answers behind empty columns on the
       // vast majority of forms, which never run a campaign at all.
       //
       // The saved-preference clause is what keeps this stable across paging:
       // a column the user deliberately enabled stays available even on a page
       // where no row happens to carry that parameter.
       const readableRows = (toValue(rows) || [])
         .filter(row => canSeePartialSubmissions.value || row.status !== 'partial')
       const detected = new Set(detectedAttributionParameters(readableRows))
       const savedColumnPreferences = columnPreferences.preferences.value?.columns ?? {}

       ATTRIBUTION_PARAMETERS.forEach((parameter) => {
         const columnId = attributionColumnId(parameter)
         if (!detected.has(parameter) && !savedColumnPreferences[columnId]) return
         if (baseColumns.find(property => property.id === columnId)) return

         baseColumns.push({
           id: columnId,
           // Literal-key accessor: the id contains dots and TanStack would
           // otherwise resolve them as a nested path that does not exist.
           accessorFn: attributionColumnAccessor(parameter),
           header: t(`forms.submissions.attribution.${parameter}`, parameter),
           type: 'text',
           hiddenByDefault: true,
           enableResizing: true,
           minSize: 100,
           maxSize: 500,
         })
       })

       // Formy batch fill: who created a response from the form's list. Offered
       // once a row carries it (or the owner already chose to show it), and
       // shown by default, because on a form that uses batch fill it is the
       // difference between a response someone sent and one the owner made.
       if ((rowsHaveBatchFill(readableRows) || savedColumnPreferences[BATCH_FILL_COLUMN_ID])
         && !baseColumns.find(property => property.id === BATCH_FILL_COLUMN_ID)) {
         baseColumns.push({
           id: BATCH_FILL_COLUMN_ID,
           accessorFn: batchFillColumnAccessor,
           header: t('forms.submissions.columns.batch_fill', 'Created by batch fill, by'),
           type: 'text',
           enableResizing: true,
           minSize: 120,
           maxSize: 400,
         })
       }

       return baseColumns
    } catch (error) {
      console.error('Error in columnConfigurations computed:', error)
      return []
    }
  })

  /* -------------------------------------------------------------------------- */
  /*                       Writable computed bridges (reactive)                 */
  /* -------------------------------------------------------------------------- */

  // Column visibility
  const columnVisibility = computed({
    get() {
      // Establish dependency on the entire preferences object
      const prefs = columnPreferences.preferences.value
      const visibility = {}
      const configCols = columnConfigurations.value || []
      configCols.forEach(col => {
        const pref = prefs.columns[col.id] || {}
        // Use preference if set, otherwise fall back to the column's default.
        const visible = pref.visible !== null && pref.visible !== undefined ? pref.visible : defaultColumnVisibility(col)
        visibility[col.id] = visible
      })
      lockedColumns.value.forEach(column => { visibility[column.id] = false })
      return visibility
    },
    set(newVisibility) {
      const locked = lockedColumns.value.find(column => newVisibility[column.id] === true)
      if (locked) {
        requestColumnUpgrade(locked.id)
        return
      }
      Object.entries(newVisibility).forEach(([columnId, visible]) => {
        if (isColumnLocked(columnId)) return
        const pref = getColumnPreference(columnId)
        const currentVisible = pref.visible !== null && pref.visible !== undefined 
          ? pref.visible 
          : defaultColumnVisibility(columnConfigurations.value.find(c => c.id === columnId))
        if (currentVisible !== visible) {
          setColumnPreference(columnId, { visible })
        }
      })
    }
  })

  // Column pinning
  const columnPinning = computed({
    get() {
      const pinning = { left: ['select'], right: ['actions'] }
      const visible = orderedColumns.value.filter(col => columnVisibility.value[col.id] !== false)
      const pinned = visible.find(col => getColumnPreference(col.id).pinned === 'left')
        || visible.find(col => !col.isRemoved && !col.hiddenByDefault)
      // One identity column keeps context without freezing most of a narrow viewport.
      if (pinned) pinning.left.push(pinned.id)
      return pinning
    },
    set(newPinning) {
      const { left = ['select'], right = [] } = newPinning || {}
      const lockedId = [...left, ...right].find(isColumnLocked)
      if (lockedId) {
        requestColumnUpgrade(lockedId)
        return
      }
      const configCols = columnConfigurations.value || []

      // First, clear pinning for all applicable columns (except actions)
      configCols.forEach(col => {
        if (['actions', 'select'].includes(col.id)) return
        setColumnPreference(col.id, { pinned: false })
      })

      const pinnedId = left.find(id => !['actions', 'select'].includes(id))
      if (pinnedId) setColumnPreference(pinnedId, { pinned: 'left', visible: true })
      // Note: actions column pinning is handled automatically in the getter
    }
  })

  // Column sizing (table column resize)
  const columnSizing = computed({
    get() {
      const savedSizing = columnPreferences.preferences.value.globalSizing ?? {}
      const sizing = {}
      for (const col of tableColumns.value) {
        if (col.id === 'select') sizing[col.id] = SELECTION_COLUMN_WIDTH
        else if (col.id === 'actions') sizing[col.id] = ACTIONS_COLUMN_WIDTH
        else {
          const width = Number.isFinite(savedSizing[col.id]) ? savedSizing[col.id] : 200
          const maximum = columnPinning.value.left.includes(col.id)
            ? Math.min(col.maxSize ?? 500, PINNED_COLUMN_MAX_WIDTH)
            : (col.maxSize ?? 500)
          sizing[col.id] = Math.min(Math.max(width, col.minSize ?? 80), maximum)
        }
      }
      return sizing
    },
    set(newSizing) {
      columnPreferences.setColumnSizing(newSizing)
    }
  })

  // Debounced resize handler to avoid excessive localStorage writes
  const debouncedSetColumnSizing = debounce((newSizing) => {
    columnPreferences.setColumnSizing(newSizing)
  }, 50) // 150ms debounce

  // Handle individual column resize - simple preference saving
  const handleColumnResize = (columnId, size) => {
    if (isColumnLocked(columnId)) {
      requestColumnUpgrade(columnId)
      return
    }
    size = Math.min(Math.max(size, 80), 700)
    const currentSizing = columnSizing.value || {}
    const newSizing = {
      ...currentSizing,
      [columnId]: size
    }
    
    // Update the reactive state immediately for smooth UX
    columnSizing.value = newSizing
    
    // Save to preferences with debounce
    debouncedSetColumnSizing(newSizing)
  }



  // Column wrapping (read-only)
  const columnWrapping = computed(() => {
    const prefs = columnPreferences.preferences.value
    const wrapping = {}
    const configCols = columnConfigurations.value || []
    configCols.forEach(col => {
      const pref = prefs.columns[col.id] || {}
      wrapping[col.id] = pref.wrapped ?? false
    })
    return wrapping
  })

  /* -------------------------------------------------------------------------- */
  /*                              Column ordering                               */
  /* -------------------------------------------------------------------------- */

  // Column order for TanStack Table (array of column IDs)
  const columnOrder = computed({
    get() {
      try {
        // Return all column IDs in the correct order
        const cols = tableColumns.value || []
        return cols.map(col => col.id)
      } catch (error) {
        console.error('Error in columnOrder computed:', error)
        return []
      }
    },
    set(newOrder) {
      const lockedId = newOrder.find(isColumnLocked)
      if (lockedId) {
        requestColumnUpgrade(lockedId)
        return
      }
      try {
        // newOrder is an array of column IDs
        // Filter out 'select' and 'actions' columns as they're managed separately
        const dataColumnIds = newOrder.filter(id => !['select', 'actions'].includes(id))
        
        // Update preferences for each column based on the new order
        dataColumnIds.forEach((id, index) => {
          columnPreferences.setColumnPreference(id, { order: index })
        })
        
        // Give high order numbers to columns not in the new order
        const allColumnIds = columnConfigurations.value.map(c => c.id)
        allColumnIds.forEach(id => {
          if (!dataColumnIds.includes(id)) {
            columnPreferences.setColumnPreference(id, { order: 9999 })
          }
        })
      } catch (error) {
        console.error('Error in columnOrder setter:', error)
      }
    }
  })

  // Helper function to set a specific column to a specific index (used by drag-and-drop)
  const setColumnOrder = (columnId, newIndex) => {
    if (isColumnLocked(columnId)) {
      requestColumnUpgrade(columnId)
      return
    }
    try {
      // Get current column order
      const currentOrder = columnOrder.value
      
      // Find the column in the current order
      const currentIndex = currentOrder.indexOf(columnId)
      if (currentIndex === -1) return
      
      // Create new order by moving the column
      const newOrder = [...currentOrder]
      newOrder.splice(currentIndex, 1)
      newOrder.splice(newIndex, 0, columnId)
      
      // Update via columnOrder setter (triggers TanStack Table update)
      columnOrder.value = newOrder
    } catch (error) {
      console.error('Error in setColumnOrder:', error)
    }
  }

  // Ordered columns for display (read-only getter)
  const orderedColumns = computed(() => {
    try {
      const prefs = columnPreferences.preferences.value
      const configCols = columnConfigurations.value || []
      const columns = Array.isArray(configCols) ? [...configCols] : []

      // Sort by order preference, then by original position
      columns.sort((a, b) => {
        const prefA = prefs.columns[a.id] || {}
        const prefB = prefs.columns[b.id] || {}

        const orderA = prefA.order ?? 9999
        const orderB = prefB.order ?? 9999

        if (orderA !== orderB) {
          return orderA - orderB
        }

        // Fallback to original order
        return configCols.indexOf(a) - configCols.indexOf(b)
      })

      return columns
    } catch (error) {
      console.error('Error in orderedColumns computed:', error)
      return []
    }
  })

  // Final array of columns to be passed to the table component
  const tableColumns = computed(() => {
    try {
      // Ensure we have a valid array to work with  
      const cols = orderedColumns.value && Array.isArray(orderedColumns.value) ? [...orderedColumns.value] : []

      // Add actions columns
      if (import.meta.client && withActions) {
        cols.unshift({
          id: 'select',
          accessorKey: 'select',
          header: t('forms.submissions.actions.select_all'),
          enableResizing: false,
          size: SELECTION_COLUMN_WIDTH,
          meta: {
            class: {
              th: 'submission-selection-column',
              td: 'submission-selection-column'
            }
          }
        })

        cols.push({
          id: 'actions',
          accessorKey: 'actions',
          header: t('forms.submissions.actions.title', 'Actions'),
          enableResizing: false,
          size: ACTIONS_COLUMN_WIDTH,
          meta: {
            class: {
              th: 'submission-actions-column',
              td: 'submission-actions-column'
            }
          }
        })
      }

      return cols ?? []
    } catch (error) {
      console.error('Error in tableColumns computed:', error)
      return []
    }
  })

  /* -------------------------------------------------------------------------- */
  /*                              Helper functions                              */
  /* -------------------------------------------------------------------------- */

  // Toggle column visibility
  const toggleColumnVisibility = (columnId) => {
    if (isColumnLocked(columnId)) {
      requestColumnUpgrade(columnId)
      return
    }
    const currentVisibility = columnVisibility.value[columnId]
    columnVisibility.value = {
      ...columnVisibility.value,
      [columnId]: !currentVisibility
    }
  }

  // Toggle column wrapping
  const toggleColumnWrapping = (columnId) => {
    if (isColumnLocked(columnId)) {
      requestColumnUpgrade(columnId)
      return
    }
    setColumnPreference(columnId, { wrapped: !(columnWrapping.value[columnId] || false) })
  }

  // Toggle column pinning
  const toggleColumnPin = (columnId) => {
    if (isColumnLocked(columnId)) {
      requestColumnUpgrade(columnId)
      return
    }
    const pref = getColumnPreference(columnId) || {}
    
    if (pref.pinned === 'left') {
      // If currently pinned, just unpin it
      setColumnPreference(columnId, { pinned: false })
    } else {
      // If not currently pinned, first unpin all other columns, then pin this one
      const configCols = columnConfigurations.value || []
      configCols.filter(col => col.id !== columnId && getColumnPreference(col.id).pinned)
        .forEach(col => setColumnPreference(col.id, { pinned: false }))
      
      // Pin the target column and make it visible
      setColumnPreference(columnId, { pinned: 'left', visible: true })
    }
  }

  /* -------------------------------------------------------------------------- */
  /*                              Public API                                   */
  /* -------------------------------------------------------------------------- */

  return {
    // Columns
    tableColumns,
    orderedColumns,
    availableColumns: computed(() => [...orderedColumns.value, ...lockedColumns.value]),
    lockedColumns,
    planWorkspace,
    canSeePartialSubmissions,
    canSeeIpTracking,
    requestPartialSubmissionsUpgrade,
    requestColumnUpgrade,
    setColumnOrder,

    // Preferences (writable computeds)
    columnVisibility,
    columnPinning,
    columnWrapping,
    columnSizing,
    columnOrder, // TanStack Table column order state
    viewMode: columnPreferences.viewMode,
    
    // Preference helpers (for components)
    getColumnPreference,
    setColumnPreference,
    resetPreferences: columnPreferences.resetPreferences,
    resetColumn: columnPreferences.resetColumn,
    toggleColumnVisibility: toggleColumnVisibility,
    toggleColumnWrapping,
    toggleColumnPin: toggleColumnPin,
    handleColumnResize,
  }
}
