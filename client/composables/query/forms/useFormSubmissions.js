import { useQueryClient, useQuery, useMutation, keepPreviousData } from '@tanstack/vue-query'
import { formsApi } from '~/api/forms'
import { toSubmissionRow } from '~/lib/forms/submission-row.js'
import {
  confirmOwnerSubmission, confirmSubmissionDeletion, ownerSubmissionPayload, submissionSelectionPayload, SubmissionVersionError,
} from '~/lib/forms/submission-revision.js'
import { useFormStats } from './useFormStats'

export function useFormSubmissions() {
  const queryClient = useQueryClient()
  const { invalidateStats } = useFormStats()

  const invalidateRelatedFormData = (formId) => {
    const isFormDetail = ({ queryKey, state }) => {
      if (queryKey.length === 2) return queryKey[1] === formId
      return ['private', 'public'].includes(queryKey[1])
        && (state.data?.id === formId || (queryKey.length === 3 && queryKey[2] === formId))
    }
    const details = queryClient.getQueryCache().findAll({ queryKey: ['forms'], predicate: isFormDetail })
    const workspaceIds = new Set(details
      .map(query => query.state.data?.workspace_id)
      .filter(id => id !== undefined && id !== null))

    return Promise.all([
      invalidateStats(formId),
      queryClient.invalidateQueries({
        queryKey: ['forms'],
        predicate: (query) => {
          if (isFormDetail(query)) return true
          if (query.queryKey[1] === 'list') return workspaceIds.has(query.queryKey[2])
          if (query.queryKey[1] === 'dashboard') {
            return !!query.state.data?.pages?.some(page => page.data?.some(form => form.id === formId))
          }
          return false
        }
      })
    ])
  }

  const submissions = (formId, options = {}) => {
    return useQuery({
      queryKey: ['forms', formId, 'submissions', options.filters],
      queryFn: () => formsApi.submissions.list(formId, options),
      enabled: !!formId,
      onSuccess: (data) => {
        data?.forEach(submission => {
          queryClient.setQueryData(['submissions', submission.id], submission)
        })
      },
      ...options
    })
  }

  const paginatedSubmissions = (formId, page = ref(1), filters = ref({}), options = {}) => {
    return useQuery({
      queryKey: ['forms', formId, 'submissions', { page: page.value, ...filters.value }],
      queryFn: () => formsApi.submissions.list(formId, { page: page.value, ...filters.value }),
      enabled: !!formId,
      keepPreviousData: true,
      onSuccess: (data) => {
        data?.data?.forEach(submission => {
          queryClient.setQueryData(['submissions', submission.id], submission)
        })
      },
      ...options
    })
  }

  const paginatedList = (formId, options = {}) => {
    const page = ref(1)
    const search = ref('')
    const status = ref('all')
    const paymentStatus = ref('all')
    const perPage = ref(100)

    // Query key changes trigger refetch
    const queryKey = computed(() => [
      'forms',
      toValue(formId),
      'submissions',
      'paginated',
      page.value,
      search.value,
      status.value,
      perPage.value,
      paymentStatus.value
    ])

    const query = useQuery({
      queryKey,
      queryFn: () => {
        const params = {
          page: page.value,
          per_page: perPage.value
        }

        if (search.value) {
          params.search = search.value
        }

        if (status.value !== 'all') {
          params.status = status.value
        }

        if (paymentStatus.value !== 'all') {
          params.payment_status = paymentStatus.value
        }

        return formsApi.submissions.list(toValue(formId), { query: params })
      },
      placeholderData: keepPreviousData,
      staleTime: 30000, // 30 seconds
      enabled: computed(() => !!toValue(formId)),
      ...options
    })

    // Computed properties
    // The table renders `record.data`, which is keyed by field id. Routing
    // state lives outside it deliberately — a question whose id happened to be
    // "signing" would otherwise overwrite it — so it is attached here under a
    // key no field id can take.
    //
    // The pinned group definitions travel the same way. A group answer is
    // keyed by child field id and is unreadable without the definition that
    // named those ids; read against today's form, a response collected in
    // March is relabelled by a column added in July.
    const submissions = computed(() =>
      query.data.value?.data?.map(toSubmissionRow) || []
    )

    const pagination = computed(() => query.data.value?.meta || null)

    // Edits and deletions can remove the last result on the current page.
    watch([pagination, query.isSuccess, query.isPlaceholderData], ([meta, isSuccess, isPlaceholderData]) => {
      if (!meta || !isSuccess || isPlaceholderData) return
      const lastPage = Math.max(1, meta.last_page)
      if (page.value > lastPage) page.value = lastPage
    })

    // Actions that reset to page 1
    const setSearch = (value) => {
      search.value = value
      page.value = 1
    }

    const setStatus = (value) => {
      status.value = value
      page.value = 1
    }

    const setPaymentStatus = (value) => {
      paymentStatus.value = value
      page.value = 1
    }

    const setPage = (value) => {
      page.value = value
    }

    // Reset when form changes
    watch(() => toValue(formId), () => {
      page.value = 1
      search.value = ''
      status.value = 'all'
      paymentStatus.value = 'all'
    })

    return {
      // Data
      submissions,
      pagination,

      // States
      isLoading: query.isLoading,
      isFetching: query.isFetching,
      isError: query.isError,
      error: query.error,
      isPlaceholderData: query.isPlaceholderData,

      // Current values (readonly)
      page: readonly(page),
      search: readonly(search),
      status: readonly(status),
      paymentStatus: readonly(paymentStatus),

      // Actions
      setSearch,
      setStatus,
      setPaymentStatus,
      setPage,
      refetch: (...args) => Promise.all([
        query.refetch(...args),
        invalidateRelatedFormData(toValue(formId))
      ]).then(([result]) => result)
    }
  }

  const submissionDetailById = (formId, id, options = {}) => {
    return useQuery({
      queryKey: ['forms', formId, 'submissions', id],
      queryFn: () => formsApi.submissions.fetch(formId, id, options),
      enabled: !!(formId && id),
      onSuccess: (data) => {
        queryClient.setQueryData(['forms', formId, 'submissions', id], data)
      },
      ...options
    })
  }

  const submissionDetail = (slug, submissionId, options = {}) => {
    return useQuery({
      queryKey: ['submissions', submissionId],
      queryFn: () => formsApi.submissions.get(slug, submissionId, options),
      enabled: !!(slug && submissionId),
      ...options
    })
  }

  const updateSubmission = (options = {}) => {
    return useMutation({
      retry: false,
      mutationFn: ({ formId, submissionId, data, version }) => {
        const payload = ownerSubmissionPayload(version, data)
        if (version.formId !== formId || version.submissionId !== submissionId) {
          throw new SubmissionVersionError('submission_version_conflict')
        }
        return formsApi.submissions.update(formId, submissionId, payload, { headers: { 'If-Match': version.etag } })
          .then(response => confirmOwnerSubmission(response, version))
      },
      onSuccess: (updatedSubmission, { formId, submissionId }) => {
      // Update in paginated submissions cache (main cache used by UI)
      queryClient.setQueriesData(
        { queryKey: ['forms', formId, 'submissions', 'paginated'] },
        (oldData) => {
          if (!oldData?.data) return oldData
          
          return {
            ...oldData,
            data: oldData.data.map(record => 
              record.id === submissionId && record.submission_revision <= updatedSubmission.data.submission_revision
                ? updatedSubmission.data
                : record
            )
          }
        }
      )
      return invalidateSubmissions(formId)
      },
      ...options
    })
  }

  const deleteSubmission = (options = {}) => {
    return useMutation({
      retry: false,
      mutationFn: ({ formId, submissionId, version }) => {
        const payload = ownerSubmissionPayload(version)
        if (version.formId !== formId || version.submissionId !== submissionId) {
          throw new SubmissionVersionError('submission_version_conflict')
        }
        return formsApi.submissions.delete(formId, submissionId, payload, { headers: { 'If-Match': version.etag } })
          .then(response => confirmSubmissionDeletion(response, {
            formRevision: version.formRevision, submissionIds: [submissionId],
          }))
      },
      onSuccess: (_, { formId, submissionId }) => {
      // Remove from paginated submissions cache (main cache used by UI)
      queryClient.setQueriesData(
        { queryKey: ['forms', formId, 'submissions', 'paginated'] },
        (oldData) => {
          if (!oldData?.data) return oldData
          
          return {
            ...oldData,
            data: oldData.data.filter(record => 
              record.data.id !== submissionId
            )
          }
        }
      )
      return invalidateSubmissions(formId)
      },
      ...options
    })
  }

  const deleteMultiSubmissions = (options = {}) => {
    return useMutation({
      retry: false,
      mutationFn: (selection) => {
        const payload = submissionSelectionPayload(selection)
        return formsApi.submissions.deleteMulti(selection.formId, payload)
          .then(response => confirmSubmissionDeletion(response, {
            formRevision: payload.expected_form_revision, submissionIds: payload.submissionIds,
          }))
      },
      onSuccess: (_, { formId, submissionIds }) => {
      // Remove multiple submissions from paginated submissions cache
      queryClient.setQueriesData(
        { queryKey: ['forms', formId, 'submissions', 'paginated'] },
        (oldData) => {
          if (!oldData?.data) return oldData
          
          return {
            ...oldData,
            data: oldData.data.filter(record => 
              !submissionIds.includes(record.data.id)
            )
          }
        }
      )
      return invalidateSubmissions(formId)
      },
      ...options
    })
  }
  

  const exportSubmissions = (options = {}) => {
    return useMutation({
      mutationFn: ({ formId, data }) => formsApi.submissions.export(formId, data),
      ...options
    })
  }

  const invalidateSubmissions = (formId) => {
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: ['forms', formId, 'submissions'] }),
      invalidateRelatedFormData(formId)
    ])
  }

  const invalidateSubmission = (submissionId) => {
    queryClient.invalidateQueries({ queryKey: ['submissions', submissionId] })
  }

  return {
    submissions,
    paginatedSubmissions,
    paginatedList,
    submissionDetail,
    submissionDetailById,
    updateSubmission,
    deleteSubmission,
    deleteMultiSubmissions,
    exportSubmissions,
    invalidateSubmissions,
    invalidateSubmission,
  }
} 