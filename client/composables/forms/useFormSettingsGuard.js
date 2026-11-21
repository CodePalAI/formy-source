/**
 * Leave-guard for the form-editor settings modal.
 *
 * Settings edits used to be fire-and-forget: a tab wrote into the store, the
 * 2s autosave debounce eventually noticed, and if the value was bad the user
 * found out from a 422 raised against a tab they had already left. Two things
 * follow from that, and this composable is responsible for both:
 *
 *   - **Leaving a tab commits it.** Switching tabs or closing the modal waits
 *     on a real save of what was changed, so "I set it and closed the dialog"
 *     never loses the last edit to a debounce that had not fired yet.
 *   - **A broken tab holds the user.** If the tab does not validate, navigation
 *     is blocked and the user is offered the only two resolutions that exist:
 *     fix it, or undo the edits back to how the tab looked on entry.
 *
 * The baseline for "undo" is captured when a tab is *entered*. Because leaving
 * always saves, that baseline is also the last persisted state, so discarding
 * returns the tab to exactly what is on the server rather than to some older
 * point in the undo history.
 */

import { computed, ref } from 'vue'
import {
  applyTabValues,
  isTabDirty,
  projectTabValues,
  readTabValues,
  validateSettingsTab,
} from '~/lib/forms/form-settings-tabs.js'

export function useFormSettingsGuard(options = {}) {
  const { getForm, save, onFocusIssue } = options
  // Passed to the tab validators, e.g. { selfHostedCustomCode } for analytics.
  const validationOptions = options.validationOptions || {}

  // Values of the current tab's fields as they were when it was entered.
  const baseline = ref(null)
  const baselineTabId = ref(null)

  const isSaving = ref(false)
  // Set while the blocking dialog is up; holds the resolver of the promise the
  // caller (tab click / close) is parked on.
  const blocked = ref(null)

  const isBlocking = computed(() => blocked.value !== null)
  const blockedIssues = computed(() => blocked.value?.issues || [])
  const blockedTabId = computed(() => blocked.value?.tabId || null)
  // Whether the blocked attempt was "close the modal" rather than "switch tab",
  // so the dialog can say which one it is refusing to do.
  const blockedByClose = computed(() => blocked.value?.closing === true)

  // Set when a leave actually persisted something, so the caller can confirm
  // it. Only true for a save that resolved -- a failed one must never be
  // reported back to the user as "saved".
  const savedOnLeave = ref(false)

  function currentForm() {
    return getForm?.() || null
  }

  function captureBaseline(tabId) {
    const form = currentForm()
    baselineTabId.value = tabId ?? null
    baseline.value = tabId && form ? readTabValues(tabId, form) : null
  }

  function isDirty(tabId) {
    const form = currentForm()
    if (!form || !tabId || tabId !== baselineTabId.value) return false
    return isTabDirty(tabId, baseline.value, form)
  }

  function validate(tabId) {
    return validateSettingsTab(tabId, currentForm(), validationOptions)
  }

  /**
   * The issues the user is actually answerable for.
   *
   * Validating the live form on its own blocks people over values they never
   * touched: a form can legitimately sit with a blank submit-button label,
   * because it falls back to a translated default, and being held hostage on
   * arrival by a field you did not type in is how a guard earns the reputation
   * of being broken. So an untouched tab is never blocked, and on a touched
   * one only *newly introduced* problems count -- the same tab validated as it
   * looked on entry gives the set to forgive.
   *
   * Issues are matched on key *and* message so that changing a field from one
   * kind of broken to another still blocks.
   */
  function blockingIssues(tabId) {
    const issues = validate(tabId)
    if (issues.length === 0 || !isDirty(tabId)) return []

    const preExisting = new Set(
      validateSettingsTab(tabId, projectTabValues(tabId, currentForm(), baseline.value), validationOptions)
        .map(item => `${item.key}::${item.messageKey}`),
    )

    return issues.filter(item => !preExisting.has(`${item.key}::${item.messageKey}`))
  }

  /**
   * Publish issues into the form's error bag so each offending input renders
   * its own message inline. `useFormInput` clears a field's error as soon as it
   * is edited, so the dialog's "fix" path gets live feedback for free.
   */
  function publishIssues(issues) {
    const form = currentForm()
    if (!form?.errors) return
    issues.forEach((item) => {
      if (item?.key) form.errors.set(item.key, item.message || ' ')
    })
  }

  /**
   * Roll the tab back to its entry state.
   *
   * Errors are cleared for exactly the keys touched, so a server-side error
   * sitting on an unrelated field survives the undo.
   */
  function discard(tabId) {
    const form = currentForm()
    if (!form || !tabId || !baseline.value || tabId !== baselineTabId.value) return

    const restored = applyTabValues(tabId, form, baseline.value)
    if (form.errors) {
      restored.forEach((field) => form.errors.clear(field))
      validate(tabId).forEach((item) => form.errors.clear(item.key))
    }
  }

  function resolveBlock(decision) {
    const pending = blocked.value
    if (!pending) return
    blocked.value = null

    if (decision === 'discard') {
      discard(pending.tabId)
      pending.resolve(true)
      return
    }

    if (decision === 'fix') {
      onFocusIssue?.(pending.issues[0] || null)
    }
    pending.resolve(false)
  }

  function commit(tabId) {
    if (!isDirty(tabId) || typeof save !== 'function') return Promise.resolve(true)

    isSaving.value = true
    return Promise.resolve()
      .then(() => save('settings'))
      .then(() => {
        savedOnLeave.value = true
        return true
      })
      // A failed save is already surfaced by the editor's own save-state pill
      // and error modal. Trapping the user inside the tab on top of that would
      // give them a second problem without a second way out, so navigation is
      // allowed to continue and the edit stays dirty for the next autosave.
      .catch(() => true)
      .finally(() => {
        isSaving.value = false
      })
  }

  /**
   * Gate for leaving `tabId`. Resolves true when navigation may proceed.
   *
   * Invalid tab -> parks on the blocking dialog until the user picks.
   * Valid + dirty tab -> waits for the save to settle first.
   */
  function requestLeave(tabId, { closing = false } = {}) {
    savedOnLeave.value = false
    if (!tabId) return Promise.resolve(true)
    if (blocked.value) return Promise.resolve(false)

    const issues = blockingIssues(tabId)
    if (issues.length > 0) {
      publishIssues(issues)
      return new Promise((resolve) => {
        blocked.value = { tabId, issues, resolve, closing }
      })
    }

    return commit(tabId)
  }

  return {
    baselineTabId,
    isSaving,
    isBlocking,
    blockedIssues,
    blockedTabId,
    blockedByClose,
    savedOnLeave,
    captureBaseline,
    isDirty,
    validate,
    blockingIssues,
    discard,
    requestLeave,
    resolveBlock,
  }
}
