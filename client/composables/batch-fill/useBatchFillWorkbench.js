import { computed, reactive, ref, shallowRef, watch } from 'vue'
import { useBatchFill } from '~/composables/query/useBatchFill'
import { createHistory, newRowKey } from '~/lib/batch-fill/grid-model.js'
import { initialSharedValues, PERIOD_NAME } from '~/lib/batch-fill/shared-values.js'
import { israelMonthStart, lacksResponseSince } from '~/lib/batch-fill/status.js'
import { hiddenSelected, selectionTotals, selectVisible } from '~/lib/batch-fill/selection.js'
import { isRunActive, itemsByRow } from '~/lib/batch-fill/runs.js'

/**
 * Everything the batch fill tab holds while the owner works: the saved list
 * and the draft of it being edited, which rows are ticked, the values shared
 * by every row and each row's one-off changes, the dry run's verdict, and the
 * run in progress.
 *
 * Kept out of the components so the grid, the cards, the sheet and the bar
 * read one state and cannot drift apart.
 */
export function useBatchFillWorkbench(formRef) {
  const formId = computed(() => formRef.value?.id ?? null)
  const api = useBatchFill(formId)
  const stateQuery = api.state()
  const state = computed(() => stateQuery.data.value ?? null)

  const saveListMutation = api.saveList()
  const deleteListMutation = api.deleteList()
  const checkMutation = api.check()
  const startRunMutation = api.startRun()
  const retryMutation = api.retryRun()
  const resumeMutation = api.resumeRun()
  const cancelMutation = api.cancelRun()

  // ---- fields ---------------------------------------------------------------

  const fieldsById = computed(() => {
    const map = new Map()
    for (const field of formRef.value?.properties ?? []) {
      if (field?.id) map.set(field.id, field)
    }
    return map
  })

  const writableIds = computed(() => state.value?.fields?.writable ?? [])
  const writableFields = computed(() => writableIds.value.map(id => fieldsById.value.get(id)).filter(Boolean))
  const automaticFields = computed(() => (state.value?.fields?.automatic ?? [])
    .map(id => fieldsById.value.get(id)).filter(Boolean))

  const list = computed(() => state.value?.list ?? null)
  const hasList = computed(() => !!list.value)

  // ---- editing the list ---------------------------------------------------

  const editing = ref(false)
  const draft = reactive({ columns: [], rows: [] })
  const history = createHistory()
  const historyTick = ref(0)
  const conflict = shallowRef(null)

  const columnIds = computed(() => (editing.value ? draft.columns : (list.value?.columns ?? [])))
  const columns = computed(() => columnIds.value.map(id => fieldsById.value.get(id)).filter(Boolean))
  const sharedFields = computed(() => writableFields.value.filter(field => !columnIds.value.includes(field.id)))
  const numericFields = computed(() => [...columns.value, ...sharedFields.value].filter(field => field.type === 'number'))

  const rows = computed(() => (editing.value ? draft.rows : (list.value?.rows ?? [])))

  function snapshot() {
    return {
      columns: [...draft.columns],
      rows: draft.rows.map(row => ({ ...row, values: { ...row.values } })),
    }
  }

  function restore(saved) {
    draft.columns = saved.columns
    draft.rows = saved.rows
    historyTick.value++
  }

  /** Before any edit: what undo brings back. */
  function remember() {
    history.push(snapshot())
    historyTick.value++
  }

  const canUndo = computed(() => historyTick.value >= 0 && history.canUndo)
  const canRedo = computed(() => historyTick.value >= 0 && history.canRedo)

  function undo() {
    const previous = history.undo(snapshot())
    if (previous) restore(previous)
  }

  function redo() {
    const next = history.redo(snapshot())
    if (next) restore(next)
  }

  const serverSignature = computed(() => JSON.stringify({
    columns: list.value?.columns ?? [],
    rows: (list.value?.rows ?? []).map(row => [row.key, row.values]),
  }))
  const dirty = computed(() => editing.value && JSON.stringify({
    columns: draft.columns,
    rows: draft.rows.map(row => [row.key, row.values]),
  }) !== serverSignature.value)

  /**
   * What a new list starts with: the text, email, phone and number fields,
   * which are what usually differ from one person to the next. The owner adds
   * or removes columns in a click.
   */
  function defaultColumns() {
    const preferred = writableFields.value.filter(field => ['text', 'email', 'phone_number', 'number'].includes(field.type)
      && !field.hidden
      && !PERIOD_NAME.test(String(field.name ?? '')))
    return (preferred.length ? preferred : writableFields.value).slice(0, 4).map(field => field.id)
  }

  function startEditing() {
    const source = list.value
    draft.columns = source ? [...source.columns] : defaultColumns()
    draft.rows = (source?.rows ?? []).map(row => ({
      key: row.key,
      values: { ...(row.values ?? {}) },
      source: row.source ?? 'manual',
      contact_id: row.contact_id ?? null,
    }))
    history.clear()
    historyTick.value++
    conflict.value = null
    editing.value = true
  }

  function stopEditing() {
    editing.value = false
    history.clear()
    historyTick.value++
    conflict.value = null
  }

  function addRow(values = {}, source = 'manual') {
    remember()
    const row = { key: newRowKey(), values: { ...values }, source, contact_id: null }
    draft.rows = [...draft.rows, row]
    return row
  }

  function addRows(incoming, { replace = false, columns: wanted = null } = {}) {
    remember()
    if (wanted) {
      draft.columns = [...new Set([...(replace ? [] : draft.columns), ...wanted])]
    }
    const mapped = incoming.map(row => ({
      key: row.key ?? newRowKey(),
      values: { ...(row.values ?? {}) },
      source: row.source ?? 'paste',
      contact_id: row.contact_id ?? null,
    }))
    draft.rows = replace ? mapped : [...draft.rows, ...mapped]
  }

  function removeRows(keys) {
    const doomed = new Set(keys)
    if (!draft.rows.some(row => doomed.has(row.key))) return
    remember()
    draft.rows = draft.rows.filter(row => !doomed.has(row.key))
  }

  function setCell(key, fieldId, value) {
    const index = draft.rows.findIndex(candidate => candidate.key === key)
    if (index < 0) return
    const row = draft.rows[index]
    if (String(row.values[fieldId] ?? '') === String(value ?? '')) return
    remember()
    const values = { ...row.values }
    if (value === '' || value === null || value === undefined) delete values[fieldId]
    else values[fieldId] = value
    const next = [...draft.rows]
    next[index] = { ...row, values }
    draft.rows = next
  }

  /** Several cells at once (a paste), as one step of undo. */
  function setCells(changes) {
    if (!changes.length) return
    remember()
    const byKey = new Map(draft.rows.map(row => [row.key, { ...row, values: { ...row.values } }]))
    for (const { key, field, after } of changes) {
      const row = byKey.get(key)
      if (!row) continue
      if (after === undefined || after === '') delete row.values[field]
      else row.values[field] = after
    }
    draft.rows = draft.rows.map(row => byKey.get(row.key))
  }

  function setColumns(ids) {
    remember()
    draft.columns = [...ids]
  }

  /**
   * Save the draft against the version it was loaded from. A conflict keeps
   * the draft on screen and says who saved, so nothing typed is lost.
   */
  function saveList({ force = false } = {}) {
    const version = force && conflict.value
      ? conflict.value.current_version
      : (list.value?.version ?? 0)
    return saveListMutation.mutateAsync({
      version,
      columns: draft.columns,
      rows: draft.rows.map(row => ({
        key: row.key,
        values: row.values,
        source: row.source,
        contact_id: row.contact_id,
      })),
    }).then((response) => {
      stopEditing()
      return response
    }).catch((error) => {
      const data = error?.data ?? error?.response?._data
      if (data?.code === 'list_conflict') conflict.value = data
      throw error
    })
  }

  function reloadAfterConflict() {
    conflict.value = null
    return stateQuery.refetch().then(() => startEditing())
  }

  function deleteList() {
    return deleteListMutation.mutateAsync({ version: list.value?.version ?? 0 }).then(() => {
      selected.value = new Set()
      stopEditing()
    })
  }

  // ---- a round: selection, shared values, one-off changes -------------------

  const selected = ref(new Set())
  const overrides = ref({})
  const sharedValues = ref({})
  const sharedOrigins = ref({})
  const suggestions = ref({})
  const filter = reactive({ on: true, since: israelMonthStart(), search: '' })
  const checkResult = shallowRef(null)

  function resetRound() {
    const initial = initialSharedValues(sharedFields.value, {
      last: state.value?.last_run?.shared_values ?? null,
      previous: state.value?.previous_run?.shared_values ?? null,
    })
    sharedValues.value = initial.values
    sharedOrigins.value = initial.origins
    suggestions.value = initial.suggestions
    overrides.value = {}
    selected.value = new Set()
    checkResult.value = null
  }

  watch(
    () => `${state.value?.last_run?.uuid ?? ''}|${sharedFields.value.map(field => field.id).join(',')}`,
    () => resetRound(),
    { immediate: true },
  )

  function setShared(fieldId, value) {
    sharedValues.value = { ...sharedValues.value, [fieldId]: value }
    const origins = { ...sharedOrigins.value }
    delete origins[fieldId]
    sharedOrigins.value = origins
    invalidateCheck()
  }

  function useSuggestion(fieldId) {
    if (!(fieldId in suggestions.value)) return
    setShared(fieldId, suggestions.value[fieldId])
    sharedOrigins.value = { ...sharedOrigins.value, [fieldId]: 'previous' }
  }

  function setOverride(key, fieldId, value) {
    const row = { ...(overrides.value[key] ?? {}), [fieldId]: value }
    overrides.value = { ...overrides.value, [key]: row }
    invalidateCheck(key)
  }

  function clearOverride(key, fieldId) {
    const row = { ...(overrides.value[key] ?? {}) }
    delete row[fieldId]
    const next = { ...overrides.value }
    if (Object.keys(row).length) next[key] = row
    else delete next[key]
    overrides.value = next
    invalidateCheck(key)
  }

  /** A one-off change made permanent: written to the list and saved. */
  function applyOverrideToList(key, fieldId) {
    const value = overrides.value[key]?.[fieldId]
    const source = list.value
    if (!source) return Promise.resolve()
    return saveListMutation.mutateAsync({
      version: source.version,
      columns: source.columns,
      rows: source.rows.map(row => ({
        key: row.key,
        values: row.key === key ? { ...row.values, [fieldId]: value } : row.values,
        source: row.source,
        contact_id: row.contact_id,
      })),
    }).then(() => clearOverride(key, fieldId))
  }

  /** The value a row will submit for a field in this round. */
  function effectiveValue(row, fieldId) {
    const own = overrides.value[row.key]
    if (own && fieldId in own) return own[fieldId]
    if (columnIds.value.includes(fieldId)) return row.values?.[fieldId]
    return sharedValues.value[fieldId]
  }

  function isOverridden(key, fieldId) {
    return !!overrides.value[key] && fieldId in overrides.value[key]
  }

  // ---- filter and selection -----------------------------------------------

  const visibleRows = computed(() => {
    const term = filter.search.trim().toLowerCase()
    return rows.value.filter((row) => {
      if (!editing.value && filter.on && !lacksResponseSince(row, filter.since)) return false
      if (!term) return true
      return Object.values(row.values ?? {}).some(value => String(value ?? '').toLowerCase().includes(term))
    })
  })
  const visibleKeys = computed(() => visibleRows.value.map(row => row.key))

  function toggleRow(key) {
    const next = new Set(selected.value)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    selected.value = next
    invalidateCheck()
  }

  function selectAllVisible() {
    selected.value = selectVisible(selected.value, visibleKeys.value)
    invalidateCheck()
  }

  function clearSelection() {
    selected.value = new Set()
    invalidateCheck()
  }

  const selectedRows = computed(() => rows.value.filter(row => selected.value.has(row.key)))
  const selectedCount = computed(() => selectedRows.value.length)
  const hiddenSelectedCount = computed(() => hiddenSelected(selected.value, visibleKeys.value))
  const totals = computed(() => selectionTotals({
    rows: rows.value,
    selected: selected.value,
    fields: numericFields.value,
    shared: sharedValues.value,
    overrides: overrides.value,
  }))

  // ---- the dry run ----------------------------------------------------------

  const errorsByRow = computed(() => {
    const map = new Map()
    for (const row of checkResult.value?.rows ?? []) {
      const errors = row.errors ?? {}
      if (Object.keys(errors).length) map.set(row.key, errors)
    }
    return map
  })

  function invalidateCheck(key = null) {
    if (!checkResult.value) return
    if (key === null) {
      checkResult.value = null
      return
    }
    checkResult.value = {
      ...checkResult.value,
      ok: false,
      stale: true,
      rows: (checkResult.value.rows ?? []).map(row => (row.key === key ? { ...row, errors: {} } : row)),
    }
  }

  function roundPayload(options = {}) {
    const keys = rows.value.filter(row => selected.value.has(row.key)).map(row => row.key)
    return {
      list_version: list.value?.version,
      form_revision: state.value?.form_revision ?? formRef.value?.definition_revision,
      shared_values: Object.fromEntries(sharedFields.value.map(field => [field.id, sharedValues.value[field.id] ?? null])),
      rows: keys.map(key => ({ key, overrides: overrides.value[key] ?? {} })),
      options,
    }
  }

  function check(options = {}) {
    return checkMutation.mutateAsync(roundPayload(options)).then((result) => {
      checkResult.value = result
      return result
    })
  }

  // ---- the run --------------------------------------------------------------

  const runUuid = ref(null)
  const runQuery = api.run(runUuid)
  const run = computed(() => runQuery.data.value?.run
    ?? (state.value?.active_run?.uuid && state.value.active_run.uuid === runUuid.value ? state.value.active_run : null))
  const runItems = computed(() => itemsByRow(run.value))
  const runActive = computed(() => isRunActive(run.value))

  watch(() => state.value?.active_run?.uuid, (uuid) => {
    if (uuid && !runUuid.value) runUuid.value = uuid
  }, { immediate: true })

  watch(() => run.value?.status, (status, previous) => {
    if (previous && isRunActive({ status: previous }) && !isRunActive({ status })) api.invalidate()
  })

  function startRun({ idempotencyKey, messages, acknowledgeMorning }) {
    return startRunMutation.mutateAsync({
      ...roundPayload({ messages }),
      idempotency_key: idempotencyKey,
      acknowledge_morning: acknowledgeMorning,
    }).then((response) => {
      runUuid.value = response?.run?.uuid ?? null
      return response
    })
  }

  function retryFailed(items = []) {
    return retryMutation.mutateAsync({ uuid: runUuid.value, items })
  }

  function resumeRun() {
    return resumeMutation.mutateAsync({ uuid: runUuid.value, form_revision: formRef.value?.definition_revision })
  }

  function cancelRun() {
    return cancelMutation.mutateAsync({ uuid: runUuid.value })
  }

  /** Back to the roster for the next round, the finished run left behind. */
  function newRound() {
    runUuid.value = null
    return api.invalidate().then(() => resetRound())
  }

  return {
    api,
    stateQuery,
    state,
    fieldsById,
    writableFields,
    automaticFields,
    sharedFields,
    columns,
    columnIds,
    numericFields,
    list,
    hasList,
    rows,
    editing,
    draft,
    dirty,
    conflict,
    canUndo,
    canRedo,
    undo,
    redo,
    startEditing,
    stopEditing,
    defaultColumns,
    addRow,
    addRows,
    removeRows,
    setCell,
    setCells,
    setColumns,
    saveList,
    reloadAfterConflict,
    deleteList,
    savingList: computed(() => saveListMutation.isPending.value),
    selected,
    overrides,
    sharedValues,
    sharedOrigins,
    suggestions,
    filter,
    visibleRows,
    visibleKeys,
    selectedRows,
    selectedCount,
    hiddenSelectedCount,
    totals,
    toggleRow,
    selectAllVisible,
    clearSelection,
    setShared,
    useSuggestion,
    setOverride,
    clearOverride,
    applyOverrideToList,
    effectiveValue,
    isOverridden,
    resetRound,
    checkResult,
    errorsByRow,
    check,
    checking: computed(() => checkMutation.isPending.value),
    runUuid,
    run,
    runItems,
    runActive,
    // The run goes on on the server; polling it failed, and keeps trying.
    runReconnecting: computed(() => runQuery.isError.value && isRunActive(run.value)),
    startRun,
    starting: computed(() => startRunMutation.isPending.value),
    retryFailed,
    retrying: computed(() => retryMutation.isPending.value),
    resumeRun,
    cancelRun,
    newRound,
  }
}
