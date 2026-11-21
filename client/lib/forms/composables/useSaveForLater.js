import { getCurrentScope, onScopeDispose, ref, shallowRef, toValue, watch } from 'vue'
import { formsApi } from '~/api/forms'
import cloneDeep from '~/lib/cloneDeep.js'
import { pruneInactiveRepeaterAnswers } from '../repeater-submission.js'
import {
  confirmPublicSubmission, publicSubmissionPayload, publicSubmissionVersion, SubmissionVersionError,
} from '../submission-revision.js'
import { draftAnswers, reconcileResumedDraft } from '../save-for-later.js'

/**
 * "שמירה והמשך אחר כך" for one form manager: saving the draft on the server
 * with an emailed link to it, and continuing a draft its link reopened.
 * docs/features/save-and-continue.mdx describes what the respondent sees.
 *
 * The draft is the response's partial row, the same one partial responses
 * sync to, so a save moves the response version on exactly as a background
 * sync does, and the final send completes that row.
 *
 * Once a link is out, it keeps up with the respondent: a new step, a page
 * left in the background and a pause in typing save again, quietly, to the
 * same link. A quiet save never sends mail.
 */
const KEEP_CURRENT_DELAY = 5000

export function useSaveForLater({
  config, form, state, structure, pending, partial, partialSyncEnabled, attribution, initialization,
  clampCurrentPage, generation, isCurrentGeneration,
}) {
  const saving = ref(false)
  // What the last save said about its link, kept here rather than in the
  // panel so a re-rendered step still knows where the link went.
  const lastSaved = shallowRef(null)
  // The last refusal, for the page to react to: a form edited since it
  // loaded is reloaded the way a refused send reloads it.
  const lastError = shallowRef(null)
  // The link opens an older draft than the page shows: keeping it current
  // failed, and the next save that goes through catches it up.
  const behind = ref(false)
  // The respondent's save panel is open, and speaks for saving; the page's
  // own notice about saving waits until it closes.
  const panelOpen = ref(false)
  let inFlight = null
  let quietInFlight = false
  let revoking = false
  // The response the link belongs to, and what its last save carried.
  let savedHash = null
  let savedState = null
  let keepTimer = null

  const draftNow = () => {
    const formConfig = toValue(config)
    return draftAnswers(formConfig, pruneInactiveRepeaterAnswers(formConfig, cloneDeep(form.data())))
  }
  const stateOf = answers => JSON.stringify([answers, state.currentPage])

  const pauseSync = async () => {
    if (!import.meta.client || !partialSyncEnabled()) return false
    await partial.stopSync().catch(() => {})
    return true
  }

  /**
   * Save the answers as they are and email the link to `email`.
   * Resolves with the server's word on the link: `{ email, mailed, sent_at,
   * expires_at }`. `mailed` is false when the same address was sent a link a
   * moment ago; that link keeps working, now with these answers.
   *
   * `quiet`: keep the link already out current. The server sends no mail
   * for it, and refuses (`save_for_later_link_gone`) when that link is no
   * longer the live one.
   */
  const save = (options = {}) => {
    const { email, resend = false, locale = null, quiet = false } = options
    // The respondent's own save waits for a quiet one on its way.
    if (inFlight && quietInFlight && !quiet) return settled().then(() => save(options))
    if (inFlight || state.isProcessing) {
      return Promise.reject(Object.assign(new Error('busy'), { code: 'save_for_later_busy' }))
    }
    if (state.isUploading) {
      return Promise.reject(Object.assign(new Error('uploading'), { code: 'uploads_in_progress' }))
    }
    if (!quiet) saving.value = true
    quietInFlight = quiet
    lastError.value = null
    const current = generation()
    let attempted = false
    let resumeSync = false
    inFlight = (async () => {
      try {
        resumeSync = await pauseSync()
        if (!isCurrentGeneration(current)) throw new SubmissionVersionError('submission_version_conflict')
        const formConfig = toValue(config)
        const answers = draftNow()
        const sent = stateOf(answers)
        const base = pending.markSubmissionAttempt({ allowFreshStorageFallback: true })
        attempted = true
        const tracking = toValue(attribution) || {}
        const payload = publicSubmissionPayload(base, {
          ...answers,
          is_partial: true,
          save_for_later: {
            email,
            page: state.currentPage,
            history: [...state.pageHistory],
            ...(locale ? { locale } : {}),
            ...(quiet ? { quiet: true } : { resend: resend === true }),
          },
          ...(Object.keys(tracking).length > 0 ? { tracking_parameters: cloneDeep(tracking) } : {}),
        })
        const response = await formsApi.submissions.answer(formConfig.slug, payload, {
          retry: 0, ...(base.etag ? { headers: { 'If-Match': base.etag } } : {}),
        })
        if (!isCurrentGeneration(current)) throw new SubmissionVersionError('submission_version_conflict')
        pending.acceptSavedDraft(confirmPublicSubmission(response, base, { partial: true }))
        const previous = lastSaved.value
        lastSaved.value = response.save_for_later
          ? Object.freeze({
            ...response.save_for_later,
            // Keeping the link current says nothing new about the mail.
            ...(quiet && previous ? { mailed: previous.mailed } : {}),
            saved_at: new Date().toISOString(),
          })
          : null
        savedHash = pending.getSubmissionHash()
        savedState = sent
        behind.value = false
        // Answers typed while this save was on its way follow after a pause.
        if (quiet && !keepTimer && !partialSyncEnabled()) keepTimer = setTimeout(keepCurrent, KEEP_CURRENT_DELAY)
        return response.save_for_later
      } catch (error) {
        if (isCurrentGeneration(current)) {
          lastError.value = error
          if (quiet) behind.value = true
          // The link is no longer the live one (cancelled, replaced or past
          // its date); there is nothing left here to keep current.
          if (quiet && (error?.data?.code ?? error?.code) === 'save_for_later_link_gone') forget()
        }
        // A refusal that never stored anything (a bad address, a limit, a
        // form that no longer offers it) is recorded as nothing landed;
        // a lost reply as a save that may have, repeated under its key.
        if (isCurrentGeneration(current) && (attempted || error instanceof SubmissionVersionError)) {
          pending.recordSubmissionFailure(error, { attempted })
        }
        throw error
      } finally {
        saving.value = false
        inFlight = null
        quietInFlight = false
        if (resumeSync && isCurrentGeneration(current)) partial.startSync()
      }
    })()
    return inFlight
  }

  /** Waits for a save on its way, whatever comes of it. */
  const settled = () => (inFlight ? inFlight.then(() => {}, () => {}) : Promise.resolve())
  const isSaving = () => inFlight !== null

  const clearKeepTimer = () => {
    clearTimeout(keepTimer)
    keepTimer = null
  }

  /** The link belongs to another response now (a restart), or is gone. */
  const forget = () => {
    clearKeepTimer()
    lastSaved.value = null
    behind.value = false
    savedHash = null
    savedState = null
  }

  /**
   * Bring the link up to the answers and the step on the page, when they
   * moved on since the last save. Never mails; a failure is shown as a link
   * that is behind, and the next save catches it up.
   */
  const keepCurrent = () => {
    clearKeepTimer()
    const saved = lastSaved.value
    if (!import.meta.client || !saved?.email || revoking || inFlight || state.isProcessing
      || state.isSubmitted || state.isUploading) return
    if (savedHash && pending.getSubmissionHash() !== savedHash) {
      forget()
      return
    }
    if (stateOf(draftNow()) === savedState) return
    // A send whose answer was lost waits for the respondent's own retry.
    if (pending.versionIssue?.value) {
      behind.value = true
      return
    }
    save({ email: saved.email, quiet: true }).catch(() => {})
  }

  if (import.meta.client) {
    const stops = [
      watch(() => state.currentPage, () => {
        if (lastSaved.value) keepCurrent()
      }),
      // Forms that sync partial responses keep the draft current already;
      // the link follows them on the next step or when the page is left.
      watch(() => form.data(), () => {
        if (!lastSaved.value || partialSyncEnabled()) return
        clearKeepTimer()
        keepTimer = setTimeout(keepCurrent, KEEP_CURRENT_DELAY)
      }, { deep: true }),
    ]
    const onHidden = () => {
      if (document.visibilityState === 'hidden' && lastSaved.value) keepCurrent()
    }
    document.addEventListener('visibilitychange', onHidden)
    if (getCurrentScope()) {
      onScopeDispose(() => {
        stops.forEach(stop => stop())
        clearKeepTimer()
        document.removeEventListener('visibilitychange', onHidden)
      })
    }
  }

  /**
   * "שינוי כתובת": cancel the link the last save sent, from the device that
   * saved it. The draft stays, for a save to the right address.
   */
  const revoke = async () => {
    revoking = true
    clearKeepTimer()
    try {
      await settled()
      const hash = pending.getSubmissionHash()
      if (!hash) throw Object.assign(new Error('no draft'), { code: 'save_for_later_no_draft' })
      await formsApi.resume.revoke(toValue(config).slug, { submission_hash: hash })
      forget()
      return true
    } finally {
      revoking = false
    }
  }

  const restorePosition = (position) => {
    const pages = structure.value?.pageCount?.value ?? 1
    const page = Number.isInteger(position?.page) ? position.page : 0
    if (page <= 0 || page >= pages) return
    state.pageHistory = (Array.isArray(position.history) ? position.history : [])
      .filter(visited => Number.isInteger(visited) && visited >= 0 && visited < page)
    state.currentPage = page
    // An answer that now hides that step leaves the respondent on the
    // nearest step before it that still shows.
    if (structure.value?.isPageRendered && !structure.value.isPageRendered(page)) {
      state.currentPage = structure.value.previousRenderedPage?.(page - 1) ?? 0
    }
    clampCurrentPage()
  }

  const fill = (answers, savedAt = null) => {
    initialization.resetAndFill(answers || {})
    initialization.requireFreshSmsConsent()
    pending.rememberDraftTime(savedAt)
  }

  /**
   * Continue the draft an emailed link opened (the open endpoint's reply).
   * The answers start from whichever of this device's own draft and the
   * link's draft was saved last; the other comes back as `other`, for the
   * respondent to switch to, and is never dropped in silence.
   *
   * `typed`: answers the respondent typed while the draft was on its way;
   * they stand for this device, as its newest answers.
   *
   * @returns {Promise<{use: 'link'|'device', same: boolean, other: Object|null}>}
   */
  const resume = async (opened, { typed = null } = {}) => {
    const current = generation()
    const resumeSync = await pauseSync()
    try {
      if (!isCurrentGeneration(current)) throw new SubmissionVersionError('submission_version_conflict')
      const formConfig = toValue(config)
      const version = publicSubmissionVersion(formConfig, opened, opened?.submission_id)
      const link = { answers: opened.data || {}, savedAt: opened.saved_at ?? null }
      const local = typed ? { answers: typed, savedAt: Date.now() } : pending.getOpeningDraft()
      const choice = reconcileResumedDraft(formConfig, { local, link })
      pending.adoptResumedVersion(version)
      if (choice.use === 'link' && !choice.same) fill(link.answers, Date.parse(link.savedAt ?? ''))
      if (opened.position) restorePosition(opened.position)
      // The link that opened the page is the one to keep current from here.
      if (opened.email && opened.expires_at) {
        lastSaved.value = Object.freeze({
          email: opened.email,
          mailed: false,
          sent_at: null,
          expires_at: opened.expires_at,
          saved_at: opened.saved_at ?? null,
          resumed: true,
        })
        savedHash = pending.getSubmissionHash()
        // What the page shows now is where keeping the link current starts:
        // the next step or answer brings the link along. When this device's
        // newer answers won, the link still holds its older draft until then.
        savedState = stateOf(draftNow())
        behind.value = choice.use === 'device' && !choice.same
      }
      return choice
    } finally {
      if (resumeSync && isCurrentGeneration(current)) partial.startSync()
    }
  }

  /** The respondent picked the other draft over the one the page opened with. */
  const switchDraft = (other) => {
    if (!other?.answers || state.isProcessing || inFlight) return false
    fill(other.answers, other.source === 'link' ? Date.parse(other.savedAt ?? '') : null)
    return true
  }

  return {
    saving, lastSaved, lastError, behind, panelOpen,
    save, settled, isSaving, revoke, resume, switchDraft, keepCurrent, forget,
  }
}
