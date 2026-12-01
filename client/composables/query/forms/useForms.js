import { useQueryClient, useQuery, useMutation } from '@tanstack/vue-query'
import { computed, toValue } from 'vue'
import { formsApi } from '~/api/forms'
import { savedFormFromResponse } from '~/lib/forms/definition-revision'
import { useIsAuthenticated } from '~/composables/useAuthFlow'
import { formDetailKey, useFormDetail } from './useFormDetail'
import { isFormPathSegment } from '~/lib/forms/form-path-segment.js'
import { useFormsListCache } from './useFormsList'
import { useDashboardFormsCache } from './useDashboardForms'
import { handlePlanLimitError, handlePlanLimitWarning, handlePlanStripWarnings } from '~/composables/usePlanLimitUpgrade'
import { handleEmailVerificationError, handleEmailVerificationWarning } from '~/composables/useEmailVerificationRequired'
import { useFormPresence } from '~/composables/useFormPresence'
import { useAmplitude } from '~/composables/useAmplitude'
import { usePlanTrialArrival } from '~/composables/usePlanTrialArrival'
import { applySignedAllowanceToCache } from '~/lib/billing/signed-allowance.js'

/**
 * Which fields the saved form asks to collect suggested values on.
 *
 * The panel that reports this reads a *derived* list, so it has to be refetched
 * after a save — but rebuilding it is the most expensive path in the feature
 * (up to 500 submissions, JSON-decoded, with a server cache keyed on
 * `updated_at` that every save invalidates by definition). The editor autosaves
 * every two seconds while an author types option labels, so invalidating on
 * each save meant a guaranteed cold rebuild on a timer.
 *
 * The answer only changes when a suggestions switch is toggled, which this
 * signature captures exactly.
 */
function suggestionFieldSignature(form) {
  return (form?.properties ?? [])
    .filter((property) => property?.suggest_past_answers)
    .map((property) => property?.id)
    .sort()
    .join(',')
}

const lastSuggestionSignature = new Map()

/**
 * Compose a mutation's default callbacks with caller-provided ones so the
 * shared plan-limit interceptor runs regardless of whether the callsite
 * supplies its own onError/onSuccess. Internal defaults always run first
 * (cache rollback, cache writes), then the plan-limit handler, then the
 * caller's callback (unless the plan-limit handler already absorbed the
 * error — in which case the caller's onError is skipped so we don't double
 * surface the failure).
 */
function composeMutationOptions(internal, options) {
  const {
    onError: userOnError,
    onSuccess: userOnSuccess,
    handleGateErrors = true,
    ...rest
  } = options || {}
  return {
    ...rest,
    onError: (err, vars, context) => {
      try { internal.onError && internal.onError(err, vars, context) } catch { /* ignore */ }
      const handled = handleGateErrors
        ? handlePlanLimitError(err) || handleEmailVerificationError(err)
        : false
      if (!handled && typeof userOnError === 'function') {
        userOnError(err, vars, context)
      }
    },
    onSuccess: (data, vars, context) => {
      try { internal.onSuccess && internal.onSuccess(data, vars, context) } catch { /* ignore */ }
      // The editor's publish button explains a kept draft itself (the code
      // step, the plan dialog), so a second toast would only repeat it.
      const gateWarningsHandled = vars?.suppressPublishGateWarnings === true
      // Soft-coerce path: surface the educational toast + CTA.
      if (!gateWarningsHandled) handlePlanLimitWarning(data)
      // The same save, one step harder: values the plan does not carry were
      // not just refused, they were removed from the stored form.
      //
      // Background saves remain non-interrupting. The editor reconciles the
      // canonical response; explicit saves, publishes, duplicates and moves
      // additionally report any stripped settings.
      if (!vars?.suppressPlanStripWarnings) {
        handlePlanStripWarnings(data)
      }
      // Email-verification soft-coerce path: form saved, but stayed private.
      if (!gateWarningsHandled) handleEmailVerificationWarning(data)
      if (typeof userOnSuccess === 'function') {
        userOnSuccess(data, vars, context)
      }
    }
  }
}

export function useForms() {
  const queryClient = useQueryClient()
  const { isAuthenticated } = useIsAuthenticated()
  const formsListCache = useFormsListCache()
  const dashboardCache = useDashboardFormsCache()
  const { markHasForms, refreshFormPresence } = useFormPresence()

  const detailKey = formDetailKey
  const detailByIdKey = (scope, id) => ['forms', scope, id]
  const scopeFor = (usePrivate) => usePrivate ? 'private' : 'public'
  const isQueryEnabled = (id, optionEnabled, usePrivate) => computed(() => {
    return isFormPathSegment(toValue(id)) && !!toValue(optionEnabled) && (!usePrivate || isAuthenticated.value)
  })

  const detail = (slug, options = {}) => useFormDetail(slug, options)

  const detailById = (id, options = {}) => {
    const { usePrivate = false, enabled = true, requestOptions = {}, ...queryOptions } = options
    const scope = scopeFor(usePrivate)
    const nuxtApp = useNuxtApp()

    return useQuery({
      queryKey: detailByIdKey(scope, id),
      queryFn: () => nuxtApp.runWithContext(() => {
        if (usePrivate) {
          return formsApi.getById(toValue(id), requestOptions)
        }
        return formsApi.publicGetById(toValue(id), requestOptions)
      }),
      enabled: isQueryEnabled(id, enabled, usePrivate),
      onSuccess: (form) => {
        if (form) {
          queryClient.setQueryData(['forms', form.id], form)
          queryClient.setQueryData(detailByIdKey(scope, form.id), form)
          queryClient.setQueryData(detailKey(scope, form.slug), form)
        }
      },
      ...queryOptions,
    })
  }

  // Form Mutations
  const create = (options = {}) => {
    const { logEvent } = useAmplitude()
    return useMutation({
      // Takes an envelope rather than the payload, matching `update` below, so
      // a caller can pass flags that belong to the mutation rather than to the
      // form. `suppressPlanStripWarnings` is one: without somewhere to put it,
      // the only route was the request body.
      mutationFn: ({ data }) => formsApi.create(data).then((response) => {
        savedFormFromResponse(response)
        return response
      }),
      ...composeMutationOptions({
        onSuccess: (response, { data }) => {
          const newForm = response.form
          if (response.marketing_event) {
            useMarketingConversions().track(response.marketing_event)
          }
          formsListCache.add(newForm.workspace_id)
          // Cache the new form
          queryClient.setQueryData(['forms', newForm.id], newForm)
          queryClient.setQueryData(detailKey('private', newForm.slug), newForm)
          markHasForms()
          if (response.users_first_form === true) {
            const option = data.template_source?.slug
              ? 'template'
              : data.ai_form_completion_ids?.length ? 'ai' : 'blank'
            logEvent('onboarding_first_draft_created', { option })
          }
        }
      }, options)
    })
  }

  const update = (formId, options = {}) => {
    return useMutation({
      mutationFn: ({ requestFormId = toValue(formId), data, signal }) => {
        const expectedRevision = data.definition_revision
        return formsApi.update(requestFormId, data, { signal }).then((response) => {
          savedFormFromResponse(response, requestFormId, expectedRevision)
          return response
        })
      },
      ...composeMutationOptions({
        onSuccess: (updatedForm) => {
          const form = updatedForm.form
          // The first edit or publish of a draft the editor kept by itself can
          // be the account's first authored form.
          if (updatedForm.marketing_event) {
            useMarketingConversions().track(updatedForm.marketing_event)
          }
          // Update individual form cache
          queryClient.setQueryData(['forms', form.id], form)
          if (form.slug) {
            queryClient.setQueryData(detailKey('private', form.slug), form)
          }

          // Update in workspace lists
          formsListCache.update(form.workspace_id, form)

          // Which fields collect suggested values is derived from the *saved*
          // form, so the panel that reports it stays wrong until this is
          // refetched — an author who just switched the setting on keeps being
          // told to save a form they have now saved several times.
          //
          // Only when the answer can actually have changed, though: see
          // `suggestionFieldSignature`. Keyed off the response rather than
          // `requestFormId`, which is only whatever the caller happened to
          // pass — the mutationFn defaults it, `onSuccess` does not.
          const signature = suggestionFieldSignature(form)
          if (lastSuggestionSignature.get(form.id) !== signature) {
            lastSuggestionSignature.set(form.id, signature)
            queryClient.invalidateQueries({
              queryKey: ['forms', form.id, 'past-answer-suggestions']
            })
          }
        }
      }, options)
    })
  }

  const remove = (options = {}) => {
    return useMutation({
      mutationFn: ({ id, expectedRevision }) => formsApi.delete(id, expectedRevision),
      onSuccess: (_, { id: deletedId }) => {
      // The per-form `['forms', id]` detail cache is only populated once a
      // form's detail/edit page has been visited. When deleting straight
      // from the dashboard list it isn't there, so we must NOT gate the
      // list-cache cleanup on it — otherwise the deleted card lingers on
      // screen (and a second click 404s on the already-trashed form).
      const deletedForm = queryClient.getQueryData(['forms', deletedId])

      if (deletedForm) {
        invalidateDetail(deletedForm)
      }

      // Strip the row from every active workspace forms-list variant.
      // Prefer the workspace-scoped helper when we know the workspace,
      // otherwise fall back to the workspace-agnostic removal by id.
      if (deletedForm?.workspace_id != null) {
        formsListCache.remove(deletedForm.workspace_id, deletedId)
      } else {
        formsListCache.removeEverywhere(deletedId)
      }
      queryClient.invalidateQueries({ queryKey: ['forms', 'list'] })
      queryClient.invalidateQueries({ queryKey: ['workspace-activity'] })
      // Only the server can say whether that was the account's last form
      // anywhere, and the answer decides where the next sign-in lands.
      refreshFormPresence()
      },
      ...options
    })
  }

  const duplicate = (options = {}) => {
    return useMutation({
      mutationFn: ({ id, expectedRevision }) => formsApi.duplicate(id, expectedRevision),
      ...composeMutationOptions({
        onSuccess: (response) => {
          const duplicatedForm = response.new_form
          // Add to workspace forms list
          formsListCache.add(duplicatedForm.workspace_id)
          // Cache the duplicated form
          queryClient.setQueryData(['forms', duplicatedForm.id], duplicatedForm)
          queryClient.setQueryData(detailKey('private', duplicatedForm.slug), duplicatedForm)
          // A copy of a live signature form is live too; the server states
          // the account's fresh balance, which the pages read from here.
          applySignedAllowanceToCache(queryClient, duplicatedForm.workspace_id, response.signed_allowance)
          markHasForms()
        }
      }, options)
    })
  }

  /**
   * Acknowledge the record of what a save removed.
   *
   * Deliberately outside `composeMutationOptions`: its `onSuccess` reports
   * stripped features, and this is the request that clears them. Routing the
   * acknowledgement through the reporter is how a dismissal announces itself.
   */
  const dismissStrippedFeatures = (options = {}) => {
    return useMutation({
      mutationFn: (id) => formsApi.dismissStrippedFeatures(id),
      ...options,
      onSuccess: (response, id) => {
        const form = response?.form
        if (form) {
          queryClient.setQueryData(['forms', id], form)
          if (form.slug) queryClient.setQueryData(detailKey('private', form.slug), form)
        }
        if (typeof options.onSuccess === 'function') options.onSuccess(response, id)
      }
    })
  }

  const regenerateLink = (options = {}) => {
    return useMutation({
      mutationFn: ({ id, option, expectedRevision }) => formsApi.regenerateLink(id, option, expectedRevision),
      onSuccess: ({ form: updatedForm }, { id }) => {
      queryClient.setQueryData(['forms', id], (old) => {
        return old ? { ...old, ...updatedForm } : updatedForm
      })
      if (updatedForm.slug) {
        queryClient.setQueryData(detailKey('private', updatedForm.slug), (old) => {
          return old ? { ...old, ...updatedForm } : updatedForm
        })
      }
      },
      ...options
    })
  }

  const updateWorkspace = (options = {}) => {
    return useMutation({
      mutationFn: ({ id, workspaceId, data }) => formsApi.updateWorkspace(id, workspaceId, data),
      ...composeMutationOptions({
        onSuccess: ({ form: updatedForm }, { id, workspaceId: newWorkspaceId }) => {
          const oldForm = queryClient.getQueryData(['forms', id])
          const oldWorkspaceId = oldForm?.workspace_id

          // Update form cache
          queryClient.setQueryData(['forms', id], updatedForm)
          if (updatedForm.slug) {
            queryClient.setQueryData(detailKey('private', updatedForm.slug), updatedForm)
          }

          // Remove from old workspace list
          if (oldWorkspaceId) {
            formsListCache.remove(oldWorkspaceId, id)
            queryClient.invalidateQueries({ queryKey: ['forms', 'list', oldWorkspaceId] })
          } else {
            formsListCache.removeEverywhere(id)
            queryClient.invalidateQueries({ queryKey: ['forms', 'list'] })
          }

          // Add to new workspace list
          formsListCache.add(newWorkspaceId)
          queryClient.invalidateQueries({ queryKey: ['workspace-activity'] })
        }
      }, options)
    })
  }

  // Asset Upload Mutation
  const uploadAsset = (options = {}) => {
    return useMutation({
      mutationFn: (data) => formsApi.assets.upload(data, options),
      ...options
    })
  }

  /**
   * Formy MVP dashboard: rename a form by id.
   * Optimistically patches every active dashboard query + Phase 4 forms-list
   * query and rolls back on error so both `/home` (new) and `/home-backup`
   * (MVP) stay snappy.
   */
  const rename = (options = {}) => {
    return useMutation({
      mutationFn: ({ id, title, expectedRevision }) => formsApi.dashboard.rename(id, title, expectedRevision),
      onMutate: async ({ id, title, workspaceId: requestedWorkspaceId }) => {
        await dashboardCache.cancelInFlight()
        const snap = dashboardCache.snapshot()
        // Phase 4 — also cancel + snapshot the forms-list caches for every
        // workspace we currently have a cache entry in, since the Phase 4
        // `/home` may be displaying this form.
        const existing = snap
          .map(([, data]) => data?.pages?.flatMap(p => p?.data ?? []))
          .flat()
          .find((f) => f?.id === id)
        const workspaceId = requestedWorkspaceId ?? existing?.workspace_id ?? null
        let listSnap = null
        if (workspaceId) {
          await formsListCache.cancelInFlight(workspaceId)
          listSnap = formsListCache.snapshot(workspaceId)
          formsListCache.update(workspaceId, { id, title })
        }
        dashboardCache.updateForm({ id, title })
        return { snap, listSnap, workspaceId }
      },
      onError: (_err, _vars, context) => {
        if (context?.snap) dashboardCache.restore(context.snap)
        if (context?.listSnap) formsListCache.restore(context.listSnap)
      },
      onSuccess: (form) => {
        dashboardCache.updateForm(form)
        if (form.workspace_id) {
          formsListCache.update(form.workspace_id, form)
          queryClient.invalidateQueries({ queryKey: ['forms', 'list', form.workspace_id] })
          queryClient.invalidateQueries({ queryKey: ['workspace-activity', form.workspace_id] })
        }
        queryClient.setQueryData(['forms', form.id], (old) => old ? { ...old, ...form } : form)
        if (form.slug) {
          queryClient.setQueryData(detailKey('private', form.slug), (old) => old ? { ...old, ...form } : form)
        }
      },
      ...options,
    })
  }

  /**
   * Formy MVP dashboard: flip publish/draft visibility on a form.
   * Stamps `published_at` optimistically on first publish so the column
   * doesn't flicker.
   */
  const togglePublish = (options = {}) => {
    const { expectTrial } = usePlanTrialArrival()
    return useMutation({
      // The response is the list row plus, when a signature form went live,
      // the account's `signed_allowance`. That is a statement about the
      // account, not a form field, so it rides along non-enumerably: callers
      // read `form.signedAllowance`, and no cache ever stores it on a form.
      mutationFn: ({ id, visibility, expectedRevision }) => formsApi.dashboard.setVisibility(id, visibility, expectedRevision)
        .then((response) => {
          if (!response || typeof response !== 'object' || !('signed_allowance' in response)) return response
          const { signed_allowance: signedAllowance, ...form } = response
          Object.defineProperty(form, 'signedAllowance', { value: signedAllowance, enumerable: false })
          return form
        }),
      onMutate: async ({ id, visibility, workspaceId: requestedWorkspaceId }) => {
        await dashboardCache.cancelInFlight()
        const snap = dashboardCache.snapshot()
        const patch = { id, visibility }
        // First-publish optimistic stamp — server is source of truth and will
        // overwrite via onSuccess; this just avoids an empty cell flicker.
        const existing = snap
          .map(([, data]) => data?.pages?.flatMap(p => p?.data ?? []))
          .flat()
          .find((f) => f?.id === id)
        if (visibility === 'public' && existing && !existing.published_at) {
          patch.published_at = new Date().toISOString()
        }
        const workspaceId = requestedWorkspaceId ?? existing?.workspace_id ?? null
        let listSnap = null
        if (workspaceId) {
          await formsListCache.cancelInFlight(workspaceId)
          listSnap = formsListCache.snapshot(workspaceId)
          formsListCache.update(workspaceId, patch)
        }
        dashboardCache.updateForm(patch)
        return { snap, listSnap, workspaceId }
      },
      ...composeMutationOptions({
        onError: (_err, _vars, context) => {
          if (context?.snap) dashboardCache.restore(context.snap)
          if (context?.listSnap) formsListCache.restore(context.listSnap)
        },
        onSuccess: (form) => {
          dashboardCache.updateForm(form)
          if (form.workspace_id) {
            formsListCache.update(form.workspace_id, form)
            queryClient.invalidateQueries({ queryKey: ['forms', 'list', form.workspace_id] })
            applySignedAllowanceToCache(queryClient, form.workspace_id, form.signedAllowance)
          }
          queryClient.setQueryData(['forms', form.id], (old) => old ? { ...old, ...form } : form)
          if (form.slug) {
            queryClient.setQueryData(detailKey('private', form.slug), (old) => old ? { ...old, ...form } : form)
          }
          // The list resource carries no fields, so whether the form collects
          // signatures is read from the cached full form.
          if (form.visibility === 'public') {
            expectTrial({
              ...queryClient.getQueryData(['forms', form.id]),
              ...(form.slug ? queryClient.getQueryData(detailKey('private', form.slug)) : null),
              ...form,
            })
          }
        }
      }, options)
    })
  }

  // Zapier Webhook Mutations
  const createZapierWebhook = (options = {}) => {
    return useMutation({
      mutationFn: (data) => formsApi.zapier.store(data),
      ...options
    })
  }

  const deleteZapierWebhook = (options = {}) => {
    return useMutation({
      mutationFn: (id) => formsApi.zapier.delete(id),
      ...options
    })
  }

  const invalidateAll = () => {
    queryClient.removeQueries({ queryKey: ['forms', 'list'], exact: false })
  }

  const invalidateDetail = (form) => {
    if (form.id) {
      queryClient.removeQueries({ queryKey: ['forms', form.id] })
      queryClient.removeQueries({ queryKey: detailByIdKey('public', form.id) })
      queryClient.removeQueries({ queryKey: detailByIdKey('private', form.id) })
    }
    if (form.slug) {
      queryClient.removeQueries({ queryKey: detailKey('public', form.slug) })
      queryClient.removeQueries({ queryKey: detailKey('private', form.slug) })
    }
  }

  return {
    // Queries
    detail,
    detailById,

    // Form Mutations
    create,
    update,
    remove,
    duplicate,
    dismissStrippedFeatures,
    regenerateLink,
    updateWorkspace,
    rename,
    togglePublish,
    
    // Other Mutations
    uploadAsset,
    createZapierWebhook,
    deleteZapierWebhook,
    
    // Utilities
    invalidateAll,
    invalidateDetail
  }
}
