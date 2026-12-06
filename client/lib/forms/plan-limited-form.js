/**
 * A form the plan would not let us save, kept for the trip to checkout.
 *
 * Copying a long document whole can take a form past the Free plan's field cap.
 * The server then refuses to save it - rightly, the cap is the plan - and the
 * editor offers the upgrade. But the upgrade is a checkout, and a checkout is
 * somewhere else: the form in memory does not outlive a reload, and the create
 * page starts over when it is opened again. Without this, the customer who
 * pays to keep the form they just copied comes back to find it gone.
 *
 * So the refused form is written to this tab's sessionStorage, and read back
 * only when asked for: by the link on the checkout success page, which opens
 * the editor with `?resume=`. This is not a draft store. It holds one form, in
 * one tab, for a few hours, and it never overwrites anything: a stored copy of
 * a saved form is used only while the server still has the revision that copy
 * was built on, and the save that follows is checked against it again.
 */
import { readStorageItem, writeStorageItem, removeStorageItem } from '~/lib/browser/safe-storage'

export const PLAN_LIMITED_FORM_KEY = 'formy:plan-limited-form'

/** Long enough for a checkout, short enough that nobody meets a copy they forgot. */
export const PLAN_LIMITED_FORM_TTL_MS = 6 * 60 * 60 * 1000

/** The create-page query that asks for the stored form rather than a new one. */
export const PLAN_LIMITED_RESUME = 'plan-limit'

const RECORD_VERSION = 1

const positiveId = value => {
  const id = Number(value)
  return Number.isInteger(id) && id > 0 ? id : null
}

/**
 * Keep the refused form.
 *
 * @returns {boolean} whether it was actually stored. Storage can be blocked or
 *   full; the in-memory form still survives in-app navigation, so a false here
 *   narrows the recovery rather than ending it.
 */
export function rememberPlanLimitedForm({
  form,
  code = null,
  aiCompletionIds = [],
  aiNotifications = null,
  importReport = null,
  now = Date.now(),
} = {}) {
  if (!form || typeof form.data !== 'function') return false

  let data
  try {
    data = JSON.parse(JSON.stringify(form.data()))
  } catch {
    return false
  }
  if (!data || !Array.isArray(data.properties)) return false

  const formId = positiveId(form.id)
  const record = {
    version: RECORD_VERSION,
    code,
    saved_at: now,
    form_id: formId,
    slug: formId ? (form.slug || null) : null,
    definition_revision: formId ? (form.definition_revision ?? null) : null,
    workspace_id: positiveId(form.workspace_id),
    ai_completion_ids: (Array.isArray(aiCompletionIds) ? aiCompletionIds : []).map(positiveId).filter(Boolean),
    // The notification emails "Build with AI" wrote, which can only be created
    // once the form has an id - so for a form that never saved, still owed.
    ai_notifications: aiNotifications && typeof aiNotifications === 'object' ? aiNotifications : null,
    import_report: importReport && typeof importReport === 'object' ? importReport : null,
    data,
  }

  return writeStorageItem('session', PLAN_LIMITED_FORM_KEY, JSON.stringify(record))
}

export function forgetPlanLimitedForm() {
  return removeStorageItem('session', PLAN_LIMITED_FORM_KEY)
}

/** The stored form, or null when there is none worth offering. */
export function readPlanLimitedForm({ now = Date.now() } = {}) {
  const raw = readStorageItem('session', PLAN_LIMITED_FORM_KEY)
  if (!raw) return null

  let record = null
  try {
    record = JSON.parse(raw)
  } catch {
    record = null
  }

  const usable = record
    && record.version === RECORD_VERSION
    && Number.isFinite(record.saved_at)
    && now - record.saved_at <= PLAN_LIMITED_FORM_TTL_MS
    // A clock that moved backwards makes the age meaningless.
    && record.saved_at <= now + 60_000
    && record.data
    && Array.isArray(record.data.properties)
    // A saved form is only ever restored against its revision.
    && (record.form_id === null || (positiveId(record.form_id) && record.slug && record.definition_revision != null))

  if (!usable) {
    forgetPlanLimitedForm()
    return null
  }

  return record
}

/** Whether the stored copy of a saved form may stand in for the one the server has now. */
export function canRestorePlanLimitedForm(record, serverForm) {
  const recordId = positiveId(record?.form_id)

  return Boolean(recordId
    && recordId === positiveId(serverForm?.id)
    && record.definition_revision != null
    && record.definition_revision === serverForm.definition_revision
    && (record.workspace_id === null || record.workspace_id === positiveId(serverForm.workspace_id)))
}

/**
 * Where the refused form is edited again: its own editor if it was saved
 * before, the create page if it never was - both asking for it by `?resume=`.
 *
 * @param {object|null} target a stored record, or the form itself
 */
export function planLimitedFormRoute(target) {
  if (!target) return null

  const query = { resume: PLAN_LIMITED_RESUME }
  const formId = positiveId(target.form_id ?? target.id)
  if (formId) {
    return target.slug ? { name: 'forms-slug-edit', params: { slug: target.slug }, query } : null
  }

  return { name: 'forms-create', query }
}
