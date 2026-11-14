import { computed, toValue } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { batchFillApi } from '~/api/batch-fill'
import { isRunActive } from '~/lib/batch-fill/runs.js'

/**
 * A form's batch fill: its state (eligibility, plan, the saved list with each
 * row's last response, any run in progress), and the mutations that change it.
 *
 * A run is polled while it is going, and once it ends the state and the form
 * are refreshed together: rows have a new "last response", the form a new
 * response count.
 *
 * @param {import('vue').Ref<number|null>|number|null} formId
 */
export function useBatchFill(formId) {
  const queryClient = useQueryClient()
  const id = computed(() => toValue(formId) ?? null)
  const stateKey = computed(() => ['batch-fill', id.value])

  const state = (options = {}) => useQuery({
    queryKey: stateKey,
    queryFn: () => batchFillApi.state(id.value),
    enabled: computed(() => !!id.value),
    staleTime: 0,
    ...options,
  })

  const setList = (list) => {
    queryClient.setQueryData(stateKey.value, previous => (previous ? { ...previous, list } : previous))
  }

  /** The form (its tab flags and response count) and its responses. */
  const invalidateForm = () => queryClient.invalidateQueries({
    queryKey: ['forms'],
    predicate: query => query.queryKey[1] === id.value || query.state.data?.id === id.value,
  })

  const invalidate = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: stateKey.value }),
    invalidateForm(),
  ])

  const saveList = (options = {}) => useMutation({
    mutationFn: data => batchFillApi.saveList(id.value, data),
    onSuccess: (response) => {
      setList(response?.list ?? null)
      invalidateForm()
    },
    ...options,
  })

  const deleteList = (options = {}) => useMutation({
    mutationFn: data => batchFillApi.deleteList(id.value, data),
    onSuccess: () => {
      setList(null)
      invalidateForm()
    },
    ...options,
  })

  const normalize = (options = {}) => useMutation({
    mutationFn: data => batchFillApi.normalize(id.value, data),
    ...options,
  })

  const check = (options = {}) => useMutation({
    mutationFn: data => batchFillApi.check(id.value, data),
    ...options,
  })

  const runKey = uuid => ['batch-fill', id.value, 'run', uuid]

  const setRun = (run) => {
    if (!run?.uuid) return
    queryClient.setQueryData(runKey(run.uuid), { run })
  }

  const startRun = (options = {}) => useMutation({
    mutationFn: data => batchFillApi.runs.create(id.value, data),
    onSuccess: response => setRun(response?.run),
    ...options,
  })

  /**
   * One run, polled while it is going. Polling stops by itself once the run
   * ends or pauses, and picks up again if a retry or resume reopens it.
   */
  const run = (uuid, options = {}) => useQuery({
    queryKey: computed(() => runKey(toValue(uuid))),
    queryFn: () => batchFillApi.runs.get(id.value, toValue(uuid)),
    enabled: computed(() => !!id.value && !!toValue(uuid)),
    refetchInterval: query => (isRunActive(query.state.data?.run) && query.state.data?.run?.status !== 'paused' ? 1500 : false),
    refetchIntervalInBackground: false,
    ...options,
  })

  const runAction = action => (options = {}) => useMutation({
    mutationFn: ({ uuid, ...data }) => batchFillApi.runs[action](id.value, uuid, data),
    onSuccess: (response) => {
      setRun(response?.run)
      invalidate()
    },
    ...options,
  })

  return {
    stateKey,
    state,
    saveList,
    deleteList,
    normalize,
    check,
    startRun,
    run,
    retryRun: runAction('retry'),
    resumeRun: runAction('resume'),
    cancelRun: runAction('cancel'),
    invalidate,
    invalidateForm,
    setList,
  }
}
