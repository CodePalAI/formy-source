import { formsApi } from '~/api/forms'
import { watch, onBeforeUnmount, ref, toValue } from 'vue'
import cloneDeep from '~/lib/cloneDeep.js'
import { pruneInactiveRepeaterAnswers } from '~/lib/forms/repeater-submission.js'
import { confirmPublicSubmission, publicSubmissionPayload, SubmissionVersionError } from '~/lib/forms/submission-revision.js'

export function usePartialSubmission(formConfig, formDataRef, pending, attribution = null) {
  let syncTimeout = null
  let dataWatcher = null
  let inFlight = null
  let queued = false
  let active = false
  const lastError = ref(null)

  const clearTimeoutIfSet = () => {
    if (syncTimeout) clearTimeout(syncTimeout)
    syncTimeout = null
  }

  const performSync = (context) => {
    const config = toValue(formConfig)
    if (!pending.isCurrentContext(context)) {
      throw new SubmissionVersionError('submission_version_conflict')
    }
    if (!config?.enable_partial_submissions) return Promise.resolve()
    const data = pruneInactiveRepeaterAnswers(config, cloneDeep(toValue(formDataRef)))
    if (!data || !Object.values(data).some(value => value !== null && value !== undefined && value !== ''
      && (!Array.isArray(value) || value.length > 0))) return Promise.resolve()

    // The version this save goes out under, with its send key and try.
    const base = pending.markSubmissionAttempt()
    const payload = publicSubmissionPayload(base, {
      ...data, is_partial: true,
      ...(Object.keys(toValue(attribution) || {}).length > 0
        ? { tracking_parameters: cloneDeep(toValue(attribution)) } : {}),
    })
    return formsApi.submissions.answer(config.slug, payload, {
      retry: 0, ...(base.etag ? { headers: { 'If-Match': base.etag } } : {}),
    }).then(response => {
      const version = confirmPublicSubmission(response, base, { partial: true })
      if (!pending.isCurrentContext(context)) {
        throw new SubmissionVersionError('submission_version_conflict')
      }
      pending.setSubmissionVersion(version)
      lastError.value = null
    })
  }

  const syncImmediately = () => {
    clearTimeoutIfSet()
    if (!active) return inFlight || Promise.resolve()
    if (pending.versionIssue.value) return Promise.reject(new SubmissionVersionError())
    if (inFlight) {
      queued = true
      return inFlight
    }
    const context = pending.captureContext()
    const drain = () => Promise.resolve().then(() => performSync(context)).then(() => {
      if (queued && active) {
        queued = false
        return drain()
      }
    })
    inFlight = drain().catch(error => {
      queued = false
      if (pending.isCurrentContext(context)) {
        lastError.value = error
        pending.recordSubmissionFailure(error)
      }
      throw error
    }).finally(() => { inFlight = null })
    return inFlight
  }

  const backgroundSync = () => {
    syncImmediately().catch(error => {
      if (pending.versionIssue.value) lastError.value = error
    })
  }

  const debouncedSync = () => {
    clearTimeoutIfSet()
    if (!active || pending.versionIssue.value) return
    syncTimeout = setTimeout(backgroundSync, 2000)
  }

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') backgroundSync()
  }

  const startSync = () => {
    if (active || import.meta.server || pending.versionIssue.value) return
    active = true
    dataWatcher = watch(formDataRef, debouncedSync, { deep: true })
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', debouncedSync)
    debouncedSync()
  }

  const stopSync = () => {
    active = false
    queued = false
    clearTimeoutIfSet()
    dataWatcher?.()
    dataWatcher = null
    if (import.meta.client) {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', debouncedSync)
    }
    return inFlight || Promise.resolve()
  }

  onBeforeUnmount(() => {
    stopSync().catch(error => { lastError.value = error })
  })

  return {
    startSync,
    stopSync,
    syncToServer: debouncedSync,
    syncImmediately,
    getSubmissionHash: pending.getSubmissionHash,
    clearSubmissionHash: () => pending.setSubmissionHash(null),
    lastError,
  }
}
