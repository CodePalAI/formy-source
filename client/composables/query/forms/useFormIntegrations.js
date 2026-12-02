import { useQueryClient, useQuery, useMutation } from '@tanstack/vue-query'
import { formsApi } from '~/api/forms'
import integrationsList from '~/data/forms/integrations.json'
import { computed, readonly, ref, toValue } from 'vue'
import { useAuth } from '~/composables/query/useAuth.js'
import { useFeatureFlag } from '~/composables/useFeatureFlag.js'
import { handlePlanLimitError, handlePlanLimitWarning } from '~/composables/usePlanLimitUpgrade'
import { workspaceHasPlanFeature } from '~/lib/plan/feature-gates'
import { integrationIsVisible, integrationRequiredFeature, integrationRequiresUpgrade } from '~/lib/plan/integration-gates'
import { integrationListRefreshInterval } from '~/lib/integrations/health.js'

function composeMutationOptions(internal, options) {
  const { onError: userOnError, onSuccess: userOnSuccess, ...rest } = options || {}
  return {
    ...rest,
    onError: (err, vars, context) => {
      internal.onError?.(err, vars, context)
      const handled = handlePlanLimitError(err)
      if (!handled && typeof userOnError === 'function') {
        return userOnError(err, vars, context)
      }
    },
    onSuccess: (data, vars, context) => {
      return Promise.resolve(internal.onSuccess?.(data, vars, context)).then(() => {
        handlePlanLimitWarning(data)
        return userOnSuccess?.(data, vars, context)
      })
    }
  }
}

export function useFormIntegrations() {
  const queryClient = useQueryClient()
  const { t } = useI18n()
  const { user } = useAuth()
  const { data: userData } = user()
  const { current: currentWorkspace } = useCurrentWorkspace()

  // Static integrations data
  const integrations = ref(new Map())

  // Initialize integrations from JSON
  const initIntegrations = () => {
    if (integrations.value.size === 0) {
      integrations.value = new Map(Object.entries(integrationsList))
    }
  }

  // Computed property for available integrations based on user subscription and feature flags
  const availableIntegrations = computed(() => {
    if (!userData.value) return integrations.value

    const enrichedIntegrations = new Map()
    for (const [key, integration] of integrations.value.entries()) {
      // Formy: visibility is decoupled from configuration. Always include each
      // integration so self-hosters discover the full registry; gate clickability
      // via `is_configured` (env-driven) and `requires_subscription` (plan-driven).
      // An integration switched off deployment-wide stays hidden — unless this
      // workspace holds an account override for it, which is the whole point of
      // granting one.
      if (!integrationIsVisible(
        integration,
        useFeatureFlag(`integrations.${key}`, true),
        currentWorkspace.value,
      )) continue
      enrichedIntegrations.set(key, {
        ...integration,
        id: key,
        name: integration.name_key ? t(integration.name_key) : integration.name,
        // Driven by the registry's `required_feature`, not by an `is_pro` key
        // that no registry entry has ever defined.
        requires_subscription: integrationRequiresUpgrade(
          integration,
          workspaceHasPlanFeature(currentWorkspace.value, integrationRequiredFeature(integration)),
        ),
        is_configured: useFeatureFlag(`integrations_configured.${key}`, key !== 'sms'),
      })
    }
    return enrichedIntegrations
  })

  // Computed property for integrations grouped by section
  const integrationsBySection = computed(() => {
    const groupedObject = {}
    for (const [key, integration] of availableIntegrations.value.entries()) {
      const sectionName = integration.section_name
      if (!groupedObject[sectionName]) {
        groupedObject[sectionName] = {}
      }
      groupedObject[sectionName][key] = integration
    }
    return groupedObject
  })

  // TanStack Query functions
  const list = (formId, options = {}) => {
    const { enabled = true, ...queryOptions } = options
    return useQuery({
      queryKey: computed(() => ['forms', toValue(formId), 'integrations']),
      queryFn: ({ queryKey }) => formsApi.integrations.list(queryKey[1], options),
      refetchInterval: integrationListRefreshInterval,
      refetchIntervalInBackground: false,
      ...queryOptions,
      enabled: computed(() => !!toValue(formId) && toValue(enabled)),
    })
  }

  const integrationEvents = (formId, integrationId, options = {}) => {
    const { enabled = true, ...queryOptions } = options
    return useQuery({
      queryKey: computed(() => ['forms', toValue(formId), 'integrations', toValue(integrationId), 'events']),
      queryFn: ({ queryKey }) => formsApi.integrations.events(queryKey[1], queryKey[3], options),
      ...queryOptions,
      enabled: computed(() => !!(toValue(formId) && toValue(integrationId)) && toValue(enabled)),
    })
  }

  const sheetsLinkOptions = (formId) => useQuery({
    queryKey: computed(() => ['forms', toValue(formId), 'integrations', 'sheets-link-options']),
    queryFn: ({ queryKey }) => formsApi.integrations.googleSheets.linkOptions(queryKey[1]),
    enabled: computed(() => !!toValue(formId)),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
  })

  function cacheIntegration(formId, integration, { insert = false } = {}) {
    const listKey = ['forms', formId, 'integrations']
    // A GET started before this mutation must not resurrect a deleted row or
    // replace newly saved settings with its older snapshot.
    return queryClient.cancelQueries({ queryKey: listKey, exact: true }).then(() => {
      const current = queryClient.getQueryData(listKey)
      const matches = candidate => String(candidate.id) === String(integration.id)
      // A delayed update may arrive after deletion; only creation can add a row.
      if (insert || current?.some(matches)) {
        queryClient.setQueryData([...listKey, integration.id], integration)
        queryClient.setQueryData(listKey, (old = []) => old.some(matches)
          ? old.map(candidate => matches(candidate) ? { ...candidate, ...integration } : candidate)
          : [...old, integration],
        )
      }
      invalidateEmailFieldStatuses(formId)
      queryClient.invalidateQueries({ queryKey: [...listKey, 'sheets-link-options'], exact: true })
      if (integration.integration_id === 'google_drive') {
        queryClient.invalidateQueries({ queryKey: [...listKey, 'sheets-link-options'], exact: true })
      }
    })
  }

  const createIntegration = (formId, options = {}) => {
    const internal = {
      onSuccess: (response) => {
        const newIntegration = response.form_integration
        return cacheIntegration(newIntegration.form_id, newIntegration, { insert: true })
      }
    }
    return useMutation({
      mutationFn: (data) => formsApi.integrations.create(toValue(formId), data),
      ...composeMutationOptions(internal, options)
    })
  }

  const updateIntegration = (formId, integrationId, options = {}) => {
    return useMutation({
      mutationFn: (data) => formsApi.integrations.update(toValue(formId), toValue(integrationId), data),
      ...composeMutationOptions({
        onSuccess: (response) => {
          const updatedIntegration = response.form_integration
          return cacheIntegration(updatedIntegration.form_id, updatedIntegration)
        },
      }, options),
    })
  }

  /**
   * Pause or resume without touching the settings. Deliberately its own
   * endpoint: the update mutation revalidates every field, so a row whose
   * configuration has drifted out of validity could not be switched off.
   */
  const setIntegrationStatus = (options = {}) => {
    const internal = {
      onSuccess: (response, { formId }) => cacheIntegration(formId, response.form_integration),
    }

    return useMutation(composeMutationOptions(internal, {
      mutationFn: ({ formId, integrationId, status }) =>
        formsApi.integrations.setStatus(formId, integrationId, status),
      ...options,
    }))
  }

  const sheetsColumnAction = (formId, integrationId, action, options = {}) => useMutation({
    mutationFn: data => action === 'preflight'
      ? formsApi.integrations.googleSheets.columnPreflight(toValue(formId), toValue(integrationId))
      : formsApi.integrations.googleSheets.columnAction(toValue(formId), toValue(integrationId), action, data),
    ...composeMutationOptions({
      onSuccess: response => response.form_integration
        ? cacheIntegration(response.form_integration.form_id, response.form_integration)
        : undefined,
    }, options),
    retry: false,
  })

  const deleteIntegration = (options = {}) => {
    return useMutation({
      mutationFn: ({ formId, integrationId, expectedRevision }) => formsApi.integrations.delete(formId, integrationId, expectedRevision),
      ...composeMutationOptions({
        onSuccess: (_, { formId, integrationId }) => {
          const listKey = ['forms', formId, 'integrations']
          return queryClient.cancelQueries({ queryKey: listKey, exact: true }).then(() => {
            queryClient.removeQueries({
              queryKey: listKey,
              predicate: query => query.queryKey.length > listKey.length
                && String(query.queryKey[listKey.length]) === String(integrationId),
            })
            queryClient.setQueryData(listKey, (old) => old?.filter(
              integration => String(integration.id) !== String(integrationId),
            ))
            invalidateEmailFieldStatuses(formId)
          })
        },
      }, options),
    })
  }

  /**
   * Demand for what the catalogue does not have yet. Nothing to cache or
   * invalidate — the answer is an email to us, not a change to the form.
   */
  const requestIntegration = (options = {}) => {
    return useMutation({
      mutationFn: (data) => formsApi.integrations.request(data),
      ...options,
    })
  }

  /**
   * The editor sidebar asks a different endpoint whether an email field is
   * having a copy sent to it. Without this, editing or pausing a notification
   * here left that panel claiming the opposite for up to five minutes.
   */
  const invalidateEmailFieldStatuses = (formId) => {
    queryClient.invalidateQueries({ queryKey: ['forms', toValue(formId), 'email-fields'] })
  }

  const invalidateIntegrations = (formId) => {
    const formIdValue = toValue(formId)
    queryClient.invalidateQueries({ queryKey: ['forms', formIdValue, 'integrations'] })
  }

  // Invalidate all integration-related queries for a form
  const invalidateAllIntegrations = (formId) => {
    const formIdValue = toValue(formId)
    queryClient.invalidateQueries({ 
      queryKey: ['forms', formIdValue, 'integrations']
    })
  }

  // Get a specific integration from cache
  const getIntegrationById = (formId, integrationId) => {
    const formIdValue = toValue(formId)
    const integrationIdValue = toValue(integrationId)
    const listKey = ['forms', formIdValue, 'integrations']
    const current = queryClient.getQueryData(listKey)
    return current
      ? current.find(integration => String(integration.id) === String(integrationIdValue))
      : queryClient.getQueryData([...listKey, integrationIdValue])
  }

  // Utility function to get all integrations by form ID from cache
  const getAllByFormId = (formId) => {
    const formIdValue = toValue(formId)
    const queryData = queryClient.getQueryData(['forms', formIdValue, 'integrations'])
    return queryData || []
  }

  // Initialize integrations on first use
  initIntegrations()

  return {
    // Static data
    integrations: readonly(integrations),
    availableIntegrations,
    integrationsBySection,
    
    // TanStack Query functions
    list,
    integrationEvents,
    createIntegration,
    updateIntegration,
    setIntegrationStatus,
    sheetsColumnAction,
    sheetsLinkOptions,
    deleteIntegration,
    requestIntegration,
    invalidateIntegrations,
    invalidateAllIntegrations,
    
    // Utility functions
    getAllByFormId,
    getIntegrationById,
    initIntegrations,
  }
} 