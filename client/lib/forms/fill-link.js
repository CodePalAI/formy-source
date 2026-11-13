/*
 * Pure helpers for the personal fill link page (pages/r/[token].vue), kept
 * here so they can be tested without mounting a form.
 */

/** Statuses that show a state screen instead of the form. */
const BLOCKING = new Set(['completed', 'expired', 'cancelled'])

export function fillLinkProblem(status) {
  if (!status || ['created', 'sent', 'opened'].includes(status)) return null
  return BLOCKING.has(status) ? status : 'not_found'
}

/**
 * The form as this one person sees it: fields already known are not asked,
 * and fields the sender locked are shown read-only. The server enforces both
 * on submit, whatever the browser sends.
 */
export function personalizeFillLinkForm(form, modes) {
  if (!form) return null
  const byId = modes && typeof modes === 'object' ? modes : {}

  return {
    ...form,
    properties: (form.properties || []).map((field) => {
      const mode = byId[field?.id]
      if (mode === 'hide') return { ...field, hidden: true }
      if (mode === 'lock') return { ...field, disabled: true }
      return field
    }),
  }
}

/** "שלום שמרית נרקיס" and who asked, in plain words. */
export function fillLinkGreeting(payload) {
  if (!payload) return null
  const name = String(payload.recipient_name || '').trim()
  const sender = String(payload.sender_name || '').trim()
  const known = Number(payload.known_count || 0)
  const title = name && name.length <= 40 ? `שלום ${name}` : 'שלום'
  const parts = []
  if (sender) parts.push(`הבקשה נשלחה על ידי ${sender}.`)
  if (known === 1) parts.push('פרט אחד כבר ידוע לנו, אז לא נשאל עליו שוב.')
  else if (known > 1) parts.push(`${known} פרטים כבר ידועים לנו, אז לא נשאל עליהם שוב.`)

  return { title, body: parts.join(' ') }
}
