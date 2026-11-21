/**
 * The send dialog's decisions, kept out of the component so they can be read
 * and tested on their own.
 *
 * All three answer the same question from different angles: what is this admin
 * allowed to send to this person, and what should already be chosen when the
 * dialog opens. Getting any of them wrong means either a disabled button
 * nobody can explain or an email that reaches a real customer by accident.
 */

/**
 * Why the selected template cannot be sent right now.
 *
 * The server's list, plus the one condition only the dialog knows: a
 * form-shaped message with no form picked yet. Adding it here rather than
 * waiting for a round trip is what keeps the send button honest while the
 * operator is still choosing.
 *
 * @returns {string[]}
 */
export function sendBlockers(template, selectedFormId) {
  if (!template) return []

  const blockers = [...(template.blockers || [])]

  if (template.requires_form && !selectedFormId && !blockers.includes('form_unavailable')) {
    blockers.push('form_unavailable')
  }

  return blockers
}

/**
 * What should be selected when the dialog opens.
 *
 * The stage's own next message, because that is the answer the product already
 * computed and it is right nearly every time. Falling back to the first
 * sendable template rather than the first template keeps the dialog from
 * opening on something it will immediately refuse to send.
 */
export function defaultSelection(options) {
  if (!options) return { templateKey: null, formId: null }

  const templates = options.templates || []
  const recommended = templates.find((item) => item.key === options.recommended_template_key)
  const firstSendable = templates.find((item) => !(item.blockers || []).length)

  return {
    templateKey: recommended?.key || firstSendable?.key || null,
    // The stage already identified the form worth talking about — the oldest
    // one waiting for an answer, or the draft they touched last.
    formId: options.state?.form_id ?? options.forms?.[0]?.id ?? null,
  }
}

/**
 * The picker's items: recovery's own messages first, recommended at the top.
 *
 * Blocked templates stay listed and unselectable. Hiding them would turn "this
 * cannot be sent, and here is why" into "this does not exist", which is the
 * difference between an operator who understands the tool and one who files a
 * bug about a missing template.
 */
export function templateItems(templates, { t, reasonText }) {
  const recovery = []
  const other = []

  for (const template of templates || []) {
    const blocked = (template.blockers || []).length > 0
    const item = {
      label: template.recommended
        ? t('admin.backoffice.user_email.template_recommended', { name: template.name })
        : template.name,
      value: template.key,
      disabled: blocked,
      ...(blocked ? { suffix: reasonText(template.blockers[0]) } : {}),
    }

    ;(template.group === 'recovery' ? recovery : other).push(item)
  }

  const items = []

  if (recovery.length) {
    items.push({ type: 'label', label: t('admin.backoffice.user_email.group_recovery') })
    items.push(...recovery)
  }

  if (other.length) {
    items.push({ type: 'label', label: t('admin.backoffice.user_email.group_other') })
    items.push(...other)
  }

  return items
}

/**
 * Reasons that are simply the system working and waiting.
 *
 * The journey view folds these away by default and never drops them. The
 * difference matters: an operator chasing "we sent nothing for three days"
 * needs exactly these rows, and everybody else needs them out of the way of
 * the one send that actually happened.
 */
export const QUIET_REASONS = new Set([
  'not_due',
  'user_active',
  'presence_unknown',
  'send_window',
])

/**
 * Is this timeline entry an ordinary wait?
 *
 * Only deferrals qualify. A skip or an exit for the same reason is a decision
 * that ended something, and ending something is never routine.
 */
export function isQuietEntry(entry) {
  return entry?.kind === 'decision'
    && entry.decision === 'defer'
    && QUIET_REASONS.has(entry.reason)
}
