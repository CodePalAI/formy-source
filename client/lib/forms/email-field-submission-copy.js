import { getEmailRecipientSummary } from '../integrations/email-recipients.js'

/**
 * Everything the field panel needs to describe *one* email notification.
 *
 * The panel used to conflate "paused" with "PDF attachment not configured",
 * which produced a dead end: a paused notification was described as needing a
 * PDF, with no button to do anything about it.
 */
export function resolveEmailFieldSubmissionCopyUi(status = {}) {
  const state = status.state ?? 'off'
  const enabled = status.enabled === true
  const paused = status.paused === true
  const linked = state === 'managed' || state === 'custom'
  const managed = state === 'managed'
  // Older payloads did not report this; treat them as ready so an existing
  // notification is never described as unfinished by mistake.
  const pdfReady = status.pdf_ready !== false
  const locked = status.can_enable === false
  // Delivering, but without the PDF attachment the owner was promised. Mail is
  // going out, so this must not be dressed up as "not set up yet".
  const sending = status.sending ?? (enabled && !paused)
  // Delivery has already stopped: a managed copy addresses a field mention,
  // which cannot be resolved without the plan feature. "Upgrade to unlock"
  // would be a lie — it is not off, it is broken.
  const pausedByPlan = status.paused_by_plan === true
  const recipients = getEmailRecipientSummary(status.send_to ?? '')
  const otherIntegrations = Array.isArray(status.other_integrations)
    ? status.other_integrations
    : []

  let panel
  if (pausedByPlan) panel = 'paused_by_plan'
  else if (locked) panel = 'locked'
  else if (!linked) panel = 'off'
  else if (paused) panel = managed ? 'paused' : 'custom_paused'
  else if (!pdfReady) panel = managed ? 'needs_pdf' : 'custom_needs_pdf'
  else panel = managed ? 'active' : 'custom_active'

  return {
    panel,
    managed,
    linked,
    paused,
    locked,
    pausedByPlan,
    managedDegraded: managed && sending && !pdfReady,
    recipients,
    otherIntegrations,
    // Attaching to a notification the owner already built beats forking a
    // second, nearly identical one.
    canAttachToExisting: !locked && !linked && otherIntegrations.length > 0,
    showEnableAction: !locked && !linked,
    showCompleteAction: !locked && linked && !paused && !pdfReady,
    // Stopping delivery is never gated on the plan or on the PDF settings: if
    // a notification exists, the owner must be able to switch it off.
    showPauseAction: linked && !paused,
    showResumeAction: !locked && linked && paused,
    showUnlinkAction: linked,
    // Resuming a notification the owner built by hand also resumes delivery to
    // every other recipient on it, so say so before doing it.
    resumeAffectsOthers: !managed && paused
      && recipients.addresses.length + recipients.fieldNames.length > 1,
    // Kept for compatibility with the previous shape.
    managedActive: managed && enabled,
    managedPaused: managed && paused,
    customConfigured: state === 'custom',
  }
}

export async function saveThenConfigureSubmissionCopy({
  save,
  configure,
  enabled,
  integrationId = null,
}) {
  const savedForm = await save()
  if (!savedForm) return null

  return configure(
    integrationId === null ? { enabled } : { enabled, integration_id: integrationId },
  )
}
