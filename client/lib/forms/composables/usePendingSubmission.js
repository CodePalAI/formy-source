import { hash } from "~/lib/utils.js"
import { watchThrottled } from "@vueuse/core"
import { computed, getCurrentScope, onScopeDispose, ref, shallowRef, toValue, watch } from 'vue'
import { pruneInactiveRepeaterAnswers } from '../repeater-submission.js'
import {
  formResponsesAreAlwaysNew, newPublicSubmissionVersion, nextSendAttempt, publicSubmissionPayload,
  sendKeyUsable, submissionFailureKind, SubmissionVersionError,
} from '../submission-revision.js'

const PENDING_SUBMISSION_METADATA_KEYS = ['submission_hash', 'submission_version', 'submission_sync_state']

function pickPendingSubmissionMetadata(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {}
  }

  return PENDING_SUBMISSION_METADATA_KEYS.reduce((metadata, key) => {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      metadata[key] = value[key]
    }

    return metadata
  }, {})
}

/**
 * Composable for managing pending form submission data and timer in localStorage.
 * Includes throttled auto-saving of form data.
 *
 * @param {import('vue').Ref<Object>} formConfig - Reactive reference to the form configuration object.
 * @param {import('vue').ComputedRef<Object>} formDataRef - Computed reference to the reactive form data object.
 */
export function usePendingSubmission(formConfig, formDataRef) {
  const config = computed(() => toValue(formConfig)) // Ensure reactivity to config changes
  const submissionVersion = shallowRef(null)
  const versionIssue = ref(null)
  // A send whose answer never arrived may still have landed. Where the browser
  // can write, that is kept in the draft as `unconfirmed`; where it cannot, it
  // is only remembered here, for as long as the page stays open.
  const sendMayHaveLanded = ref(false)
  // What the respondent should be told, and what a send is checked against.
  const responseIssue = computed(() => (sendMayHaveLanded.value ? 'unconfirmed' : versionIssue.value))
  // A version keeps its send key until a send under it is answered: the
  // version the server confirms carries none. A fresh version that replaces
  // an unanswered new response (the form changed since, the draft could not
  // be used) takes its key over, so the next send updates whatever an earlier
  // try stored instead of storing it a second time.
  let carriedSendKey = null
  const keyOfNewSend = version => (version && version.submissionHash === null && sendKeyUsable(version)
    ? { sendKey: version.sendKey, sendAttempt: version.sendAttempt, sendFirstAt: version.sendFirstAt } : null)
  const freshVersion = () => Object.freeze({
    ...newPublicSubmissionVersion(config.value), ...(keyOfNewSend(submissionVersion.value) ?? carriedSendKey ?? {}),
  })
  // A send whose reply was lost is repeated under its key: the server answers
  // with what the first try stored rather than storing it twice. Only a send
  // with no usable key (one from before keys, or over six days old) still
  // asks the respondent whether to send it as a new response.
  const canRetryBySendKey = () => responseIssue.value === 'unconfirmed' && sendKeyUsable(submissionVersion.value)
  const retriesBySendKey = computed(() => canRetryBySendKey())
  let restoring = false
  let activeContext = null
  let contextGeneration = 0
  let disposed = false

  // The fragment is left out: in-page anchors such as the skip-to-content link
  // change it mid-fill, and a changed key would strand the draft and block submit.
  const storageKey = () => config.value && typeof window !== 'undefined'
    ? config.value.form_pending_submission_key + "-" + hash(window.location.href.split('#')[0]) : ""
  const context = () => ({
    key: storageKey(), formId: config.value?.id, formRevision: config.value?.definition_revision,
    generation: contextGeneration,
  })
  const isCurrentContext = (expected = activeContext) => !disposed && (expected === null
    || expected.generation === contextGeneration && expected.key === storageKey() && expected.formId === config.value?.id
      && expected.formRevision === config.value?.definition_revision)
  if (getCurrentScope()) onScopeDispose(() => { disposed = true })

  const formPendingSubmissionKey = computed(storageKey)

  const formPendingSubmissionTimerKey = computed(() => {
    return formPendingSubmissionKey.value ? formPendingSubmissionKey.value + "-timer" : ""
  })

  const enabled = computed(() => {
    // Auto-save is enabled if the feature is turned on in the config
    return config.value?.auto_save ?? false
  })

  // Draft + submission_hash share the same storage key; allow reads/writes when either
  // auto-save or partial submissions need metadata (hash) persisted without full draft sync.
  const canUsePendingStorage = computed(() => {
    return enabled.value || (config.value?.enable_partial_submissions ?? false)
  })

  // Internal function to save data to localStorage
  const saveData = (value) => {
    if (!isCurrentContext()) return false
    if (import.meta.server || !canUsePendingStorage.value || !storageKey()) return true
    if (versionIssue.value === 'unreadable') return false
    try {
      if (value === null) window.localStorage.removeItem(storageKey())
      else window.localStorage.setItem(storageKey(), JSON.stringify(versionIssue.value
        ? value : pruneInactiveRepeaterAnswers(config.value, value)))
      return true
    } catch {
      versionIssue.value = 'storage'
      return false
    }
  }

  // Internal function to retrieve data from localStorage
  const retrieveData = (defaultValue = {}) => {
    if (import.meta.server || !canUsePendingStorage.value || !storageKey()) return defaultValue
    try {
      const storageValue = window.localStorage.getItem(storageKey())
      if (storageValue === null) return defaultValue
      const value = JSON.parse(storageValue)
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError()
      return value
    } catch {
      versionIssue.value = 'unreadable'
      return defaultValue
    }
  }

  const mergeStoredMetadata = (value = {}) => {
    return {
      ...value,
      ...pickPendingSubmissionMetadata(retrieveData({}))
    }
  }

  // Watch formDataRef with throttling
  watchThrottled(
    formDataRef,
    (newData) => {
      // Only persist full draft when auto-save is on (not only partial-submission metadata)
      if (import.meta.client && enabled.value && !restoring && isCurrentContext()) {
        saveData(mergeStoredMetadata(newData))
      }
    },
    { deep: true, throttle: 1000 } // Throttle saving to once per second
  )

  // --- Exposed Methods ---

  const remove = () => {
    // Clear the data from storage
    saveData(null)
  }

  const get = (defaultValue = {}) => {
    // Retrieve the currently stored data
    return retrieveData(defaultValue)
  }

  const setSubmissionHash = (hash) => {
    if (!canUsePendingStorage.value) return
    const currentData = retrieveData()
    saveData({
      ...currentData,
      submission_hash: hash
    })
  }

  const getSubmissionHash = () => {
    return submissionVersion.value !== null ? submissionVersion.value.submissionHash : retrieveData()?.submission_hash ?? null
  }

  const persistVersionState = (state) => {
    return saveData({
      ...retrieveData({}),
      ...(submissionVersion.value ? {
        submission_hash: submissionVersion.value.submissionHash,
        submission_version: submissionVersion.value,
      } : {}),
      submission_sync_state: state,
    })
  }

  const isFreshInMemoryVersion = () => {
    const version = submissionVersion.value
    return !!version
      && version.formId === config.value?.id
      && version.formRevision === config.value?.definition_revision
      && version.submissionHash === null
      && version.revision === null
      && version.etag === null
  }

  const canUseFreshStorageFallback = (options = {}) => {
    return options.allowFreshStorageFallback === true
      && !sendMayHaveLanded.value
      && (versionIssue.value === 'storage'
        || (versionIssue.value === 'unreadable' && formResponsesAreAlwaysNew(config.value)))
      && isFreshInMemoryVersion()
  }

  const beginVersion = ({ skipPendingSubmission = false, submissionId = null } = {}) => {
    contextGeneration += 1
    restoring = true
    submissionVersion.value = null
    versionIssue.value = null
    sendMayHaveLanded.value = false
    carriedSendKey = null
    activeContext = context()
    const stored = skipPendingSubmission ? {} : retrieveData({})
    if (versionIssue.value) return
    const sendMayBeStored = ['pending', 'unconfirmed'].includes(stored.submission_sync_state)
    if (!submissionId && stored.submission_version) {
      try {
        publicSubmissionPayload(stored.submission_version)
        carriedSendKey = keyOfNewSend(stored.submission_version)
      } catch (error) {
        if (!(error instanceof SubmissionVersionError)) throw error
      }
    }
    if (Object.keys(stored).length === 0) {
      submissionVersion.value = newPublicSubmissionVersion(config.value)
      return
    }
    // Every draft this code writes carries its response version beside the
    // answers. Answers with none of that bookkeeping are either what a
    // scheduled autosave wrote back after a send had cleared the draft (see
    // clear()), or a draft from before response versions shipped on
    // 2026-09-21. Restored, the first offered the last respondent's answers on
    // this device, ready to send a second time, so the form starts empty. With
    // no submission hash or edit link, no stored response depends on them.
    if (!submissionId && (stored.submission_hash ?? null) === null
      && !('submission_version' in stored) && !('submission_sync_state' in stored)) {
      saveData(null)
      setTimer(null)
      submissionVersion.value = newPublicSubmissionVersion(config.value)
      return
    }
    // The same holds for any draft on a form whose responses are always new,
    // whatever its bookkeeping says, unless a send may already have landed.
    // A draft flagged by an earlier refusal used to stop every later visit on
    // the device, behind a warning at the top of the form.
    if (!submissionId && formResponsesAreAlwaysNew(config.value)
      && !sendMayBeStored) {
      submissionVersion.value = freshVersion()
      return
    }
    try {
      const version = stored.submission_version
      publicSubmissionPayload(version)
      if (version.formId !== config.value.id || version.formRevision !== config.value.definition_revision
        || (stored.submission_hash ?? null) !== version.submissionHash) {
        throw new SubmissionVersionError('submission_version_conflict')
      }
      submissionVersion.value = Object.freeze({ ...version })
      if (sendMayBeStored) versionIssue.value = 'unconfirmed'
      else if (stored.submission_sync_state === 'conflict') versionIssue.value = 'conflict'
    } catch (error) {
      if (!(error instanceof SubmissionVersionError)) throw error
      versionIssue.value = error.code === 'submission_version_conflict' ? 'conflict' : 'unreviewed'
    }
  }

  const finishRestore = () => {
    restoring = false
    if (submissionVersion.value && !versionIssue.value) persistVersionState('confirmed')
  }

  const setSubmissionVersion = (version) => {
    publicSubmissionPayload(version)
    if (!isCurrentContext() || version.formId !== config.value.id || version.formRevision !== config.value.definition_revision) {
      throw new SubmissionVersionError('submission_version_conflict')
    }
    submissionVersion.value = Object.freeze({ ...version })
    versionIssue.value = null
    carriedSendKey = null
    if (!persistVersionState('confirmed')) throw new SubmissionVersionError('submission_storage_unavailable')
  }

  // What state stopped a send, for telemetry. Never includes an answer.
  const describeRefusal = () => ({
    context: isCurrentContext() ? 'current' : 'moved',
    version: submissionVersion.value ? (submissionVersion.value.submissionHash ? 'saved' : 'new') : 'none',
    issue: responseIssue.value || 'none',
  })

  // The respondent pressed send on a form whose responses are always new: a
  // fresh version is always safe there, unless an earlier send may have landed.
  const canStartFreshOnSubmit = (options = {}) => options.allowFreshStorageFallback === true
    && formResponsesAreAlwaysNew(config.value)
    && versionIssue.value !== 'unconfirmed'
    && !sendMayHaveLanded.value
    && (submissionVersion.value?.submissionHash ?? null) === null

  const startFreshResponse = () => {
    contextGeneration += 1
    activeContext = context()
    // A draft the browser cannot keep or read stays untouched; the send goes
    // ahead from memory without it.
    if (!['storage', 'unreadable'].includes(versionIssue.value)) versionIssue.value = null
    submissionVersion.value = freshVersion()
  }

  const getSubmissionVersion = (options = {}) => {
    if (!isCurrentContext() || !submissionVersion.value
      || (versionIssue.value && !canUseFreshStorageFallback(options) && !canRetryBySendKey())) {
      if (!canStartFreshOnSubmit(options)) {
        throw Object.assign(new SubmissionVersionError(responseIssue.value === 'unconfirmed'
          ? 'submission_save_unconfirmed' : 'submission_version_missing'), { detail: describeRefusal() })
      }
      startFreshResponse()
    }
    publicSubmissionPayload(submissionVersion.value)
    return submissionVersion.value
  }

  const captureContext = () => {
    getSubmissionVersion()
    return Object.freeze({ ...activeContext })
  }

  // The version the send goes out under, written down before it leaves: a
  // page closed mid-send reopens knowing the send may have landed, and under
  // which key to repeat it.
  const markSubmissionAttempt = (options = {}) => {
    const retrying = canRetryBySendKey()
    const version = nextSendAttempt(getSubmissionVersion(options))
    submissionVersion.value = version
    if (!persistVersionState('pending')) {
      // A repeat goes out even where the draft can no longer be written: it
      // cannot store the response twice, and this page still knows the try
      // before it may have landed.
      if (retrying) sendMayHaveLanded.value = true
      else if (!canUseFreshStorageFallback(options)) throw new SubmissionVersionError('submission_storage_unavailable')
    }
    return version
  }

  const recordSubmissionFailure = (error, { attempted = true } = {}) => {
    if (!isCurrentContext()) return
    const kind = submissionFailureKind(error)
    if (['storage', 'unreadable'].includes(versionIssue.value)) {
      // Nothing can be written down on this device, but a send whose answer
      // was lost may still have landed. Without this the next tap sent a
      // second copy, where a device that can keep a draft asks first.
      if (attempted && kind === 'unconfirmed') sendMayHaveLanded.value = true
      return
    }
    if (kind !== 'rejected') versionIssue.value = kind
    // A refusal that never left the browser says nothing about any stored
    // response. Written down, it stopped every later visit on the device.
    // A refused repeat says nothing about the try before it either: that one
    // may still have landed, and the next send repeats it under its key.
    if (attempted) persistVersionState(kind !== 'rejected' ? kind : versionIssue.value === 'unconfirmed' ? 'unconfirmed' : 'confirmed')
  }

  const getAnswers = () => Object.fromEntries(
    Object.entries(retrieveData({})).filter(([key]) => !PENDING_SUBMISSION_METADATA_KEYS.includes(key)),
  )

  const reviewAsNewResponse = () => {
    if (!isCurrentContext()) {
      throw new SubmissionVersionError('submission_storage_unavailable')
    }
    contextGeneration += 1
    activeContext = context()
    if (['storage', 'unreadable'].includes(versionIssue.value)) {
      // The respondent confirmed sending again. This device cannot write a
      // draft down, so the new response lives in memory only.
      submissionVersion.value = freshVersion()
      sendMayHaveLanded.value = false
      return
    }
    setSubmissionVersion(freshVersion())
  }

  const acceptLoadedVersion = (version) => {
    if (!isCurrentContext()) throw new SubmissionVersionError('submission_version_conflict')
    const answers = enabled.value ? getAnswers() : {}
    const stored = retrieveData({})
    if (versionIssue.value) return { preserveDraft: true, answers }
    if (stored.submission_version && (Object.keys(answers).length > 0 || stored.submission_version.submissionHash)) {
      const previous = stored.submission_version
      if (previous.submissionHash !== version.submissionHash || previous.revision !== version.revision
        || previous.formRevision !== version.formRevision || previous.formId !== version.formId) {
        versionIssue.value = 'conflict'
        return { preserveDraft: true, answers }
      }
    }
    setSubmissionVersion(version)
    return { preserveDraft: Object.keys(answers).length > 0, answers }
  }

  const recordLoadFailure = () => {
    if (isCurrentContext() && !versionIssue.value) versionIssue.value = 'conflict'
  }

  watch(() => [config.value?.id, config.value?.definition_revision], () => {
    const version = submissionVersion.value
    if (version && (version.formId !== config.value?.id || version.formRevision !== config.value?.definition_revision)) {
      versionIssue.value = 'conflict'
    }
  })

  const setTimer = (value) => {
    if (!isCurrentContext()) return false
    if (import.meta.server || !formPendingSubmissionTimerKey.value) return true
    try {
      if (value === null) window.localStorage.removeItem(formPendingSubmissionTimerKey.value)
      else window.localStorage.setItem(formPendingSubmissionTimerKey.value, String(value))
      return true
    } catch {
      versionIssue.value = 'storage'
      return false
    }
  }

  const removeTimer = () => {
    return setTimer(null)
  }

  const getTimer = (defaultValue = null) => {
    if (import.meta.server || !formPendingSubmissionTimerKey.value) return defaultValue
    try {
      return window.localStorage.getItem(formPendingSubmissionTimerKey.value) ?? defaultValue
    } catch {
      versionIssue.value = 'storage'
      return defaultValue
    }
  }

  const clear = () => {
    carriedSendKey = null
    const cleared = saveData(null) && removeTimer()
    if (cleared) {
      submissionVersion.value = null
      versionIssue.value = null
    }
    sendMayHaveLanded.value = false
    // The context closes whatever storage did. After a send, the throttled
    // autosave may already hold the answers just sent; written back, they
    // opened on the next visit as a new draft, ready to send again. The next
    // beginVersion() opens a fresh context.
    contextGeneration += 1
    return cleared
  }

  return {
    formPendingSubmissionKey, // Keep for potential external use (e.g., partial submission hash map key)
    enabled,
    get,                  // Method to retrieve stored data
    remove,               // Method to clear stored data
    setSubmissionHash,    // Method to specifically set the submission hash
    getSubmissionHash,    // Method to specifically get the submission hash
    beginVersion,
    finishRestore,
    getSubmissionVersion,
    setSubmissionVersion,
    markSubmissionAttempt,
    recordSubmissionFailure,
    getAnswers,
    reviewAsNewResponse,
    acceptLoadedVersion,
    recordLoadFailure,
    isCurrentContext,
    captureContext,
    versionIssue,
    responseIssue,
    retriesBySendKey,
    setTimer,             // Method to set the timer value
    removeTimer,          // Method to clear the timer value
    getTimer,             // Method to get the timer value
    clear,                // Method to clear both data and timer
  }
}
