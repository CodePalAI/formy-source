/**
 * The changes the assistant requests besides a signing round: a connection
 * made from an address the owner pasted, and whether the form is published,
 * closed or protected by a password.
 *
 * Like the round, both are built by the server and only shown, asked about
 * and — on a yes — carried out here, through what the owner would otherwise
 * use: the integrations endpoint the card saves with, and the form the editor
 * holds, which its own save stores. Publishing a draft presses the editor's
 * own publish button.
 */

export const CONNECT_ACTION = 'connect_integration'
export const LIFECYCLE_ACTION = 'set_form_lifecycle'
export const NUMBERING_ACTION = 'set_numbering'

export const REQUEST_STATUSES = new Set(['pending', 'saving', 'applied', 'declined', 'expired', 'failed'])

const INTEGRATIONS = new Set(['make', 'webhook', 'slack', 'discord'])
const SERVICES = new Set(['make', 'webhook', 'zapier', 'n8n', 'activepieces', 'albato', 'pabbly', 'slack', 'discord'])
const URL_KEYS = { make: 'webhook_url', webhook: 'webhook_url', slack: 'slack_webhook_url', discord: 'discord_webhook_url' }
const VISIBILITIES = new Set(['public', 'draft', 'closed'])
const LIFECYCLE_KEYS = ['visibility', 'closes_at', 'closed_text', 'password']

/** The refusals the server can answer a connection or a lifecycle request with. */
export const REQUEST_REASONS = new Set([
  'integration_form_not_saved', 'integration_unvouched_url', 'integration_invalid_url',
  'integration_wrong_service', 'integration_exists',
  'lifecycle_unvouched_password', 'lifecycle_invalid_date', 'lifecycle_date_past', 'lifecycle_unchanged',
])

const PLAN_GATED_SERVICES = new Set(['slack', 'discord'])

// Brand names stay as their makers write them; only the generic webhook is
// worded, in the locale.
const SERVICE_NAMES = {
  make: 'Make', zapier: 'Zapier', n8n: 'n8n', activepieces: 'Activepieces',
  albato: 'Albato', pabbly: 'Pabbly', slack: 'Slack', discord: 'Discord',
}

/** What the owner calls the service a connection goes to. */
export function serviceName(service, t) {
  return SERVICE_NAMES[service] ?? t('editor.ai_chat.requests.services.webhook')
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function httpsUrl(value) {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? value : null
  } catch {
    return null
  }
}

/** A connection the turn prepared, or null when it is not one this client can show and save. */
export function normalizeChatConnection(proposal) {
  if (!isPlainObject(proposal) || proposal.action !== CONNECT_ACTION) return null
  if (!Number.isSafeInteger(proposal.form_id) || proposal.form_id < 1) return null
  if (!SERVICES.has(proposal.service) || !INTEGRATIONS.has(proposal.integration_id)) return null
  const url = httpsUrl(proposal.url)
  const payload = proposal.payload
  if (!url || !isPlainObject(payload) || payload.integration_id !== proposal.integration_id || !isPlainObject(payload.data)) return null
  // The address the card shows is the address that is saved.
  if (payload.data[URL_KEYS[proposal.integration_id]] !== url) return null

  return {
    action: CONNECT_ACTION,
    formId: proposal.form_id,
    service: proposal.service,
    integrationId: proposal.integration_id,
    url,
    host: typeof proposal.host === 'string' ? proposal.host.slice(0, 255) : new URL(url).host,
    payload: {
      integration_id: payload.integration_id,
      status: 'active',
      data: { ...payload.data },
      logic: null,
      oauth_id: null,
    },
  }
}

/** A change to whether the form is open, or null when it carries none this client knows. */
export function normalizeChatLifecycle(proposal) {
  if (!isPlainObject(proposal) || proposal.action !== LIFECYCLE_ACTION || !isPlainObject(proposal.changes)) return null
  const changes = {}
  const source = proposal.changes
  if (Object.hasOwn(source, 'visibility')) {
    if (!VISIBILITIES.has(source.visibility)) return null
    changes.visibility = source.visibility
  }

  if (Object.hasOwn(source, 'closes_at')) {
    if (source.closes_at !== null && (typeof source.closes_at !== 'string' || Number.isNaN(Date.parse(source.closes_at)))) return null
    changes.closes_at = source.closes_at
  }
  if (Object.hasOwn(source, 'closed_text')) {
    if (typeof source.closed_text !== 'string') return null
    changes.closed_text = source.closed_text.slice(0, 2000)
  }
  if (Object.hasOwn(source, 'password')) {
    if (source.password !== null && (typeof source.password !== 'string' || !source.password)) return null
    changes.password = source.password
  }
  if (!Object.keys(changes).length) return null

  return {
    action: LIFECYCLE_ACTION,
    changes,
    closesAtLocal: typeof proposal.closes_at_local === 'string' ? proposal.closes_at_local.slice(0, 20) : null,
    before: {
      visibility: VISIBILITIES.has(proposal.before?.visibility) ? proposal.before.visibility : null,
    },
  }
}

function normalizePreviewValues(values) {
  if (!Array.isArray(values)) return []
  return values
    .filter(value => typeof value?.id === 'string' && typeof value?.value === 'string')
    .map(value => ({ id: value.id, value: value.value }))
}

export function normalizeChatNumbering(proposal) {
  if (!isPlainObject(proposal) || proposal.action !== NUMBERING_ACTION) return null
  const fields = (Array.isArray(proposal.fields) ? proposal.fields : [])
    .filter(field => typeof field?.ref === 'string' && typeof field?.id === 'string')
    .map(field => ({
      ref: field.ref,
      id: field.id,
      name: typeof field.name === 'string' ? field.name : '',
      prefix: typeof field.prefix === 'string' ? field.prefix : null,
      min_digits: Number.isInteger(field.min_digits) ? field.min_digits : null,
      next_value: typeof field.next_value === 'string' ? field.next_value : '',
    }))
  const preview = isPlainObject(proposal.preview) ? proposal.preview : null
  // Null keeps the counter where it is when the owner confirms; the preview's
  // number is only what it was when the assistant answered.
  const next = Number.isInteger(proposal.next) ? proposal.next : null
  if (next === null && fields.length === 0) return null
  return {
    action: NUMBERING_ACTION,
    next,
    fields,
    saved: proposal.saved === true,
    preview: preview ? {
      next: Number.isInteger(preview.next) ? preview.next : next,
      fields: normalizePreviewValues(preview.fields),
      conflict: isPlainObject(preview.conflict) ? preview.conflict : null,
      next_free: Number.isInteger(preview.next_free) ? preview.next_free : null,
      next_free_values: normalizePreviewValues(preview.next_free_values),
      shared: preview.shared === true,
    } : null,
  }
}

/** Every request the turn carried that this client can show, each waiting for the owner. */
export function requestsFrom(proposals) {
  return (Array.isArray(proposals) ? proposals : [])
    .map(proposal => normalizeChatConnection(proposal) || normalizeChatLifecycle(proposal) || normalizeChatNumbering(proposal))
    .filter(Boolean)
    .slice(0, 4)
    .map(request => ({ ...request, status: 'pending', error: null }))
}

/** The address a saved integration delivers to, whichever card it is. */
export function integrationAddress(integration) {
  const key = URL_KEYS[integration?.integration_id]
  return key ? integration?.data?.[key] ?? null : null
}

function comparableUrl(value) {
  if (typeof value !== 'string') return ''
  try {
    const url = new URL(value.trim())
    return `${url.protocol}//${url.host.toLowerCase()}${url.pathname.replace(/\/+$/, '')}${url.search}`
  } catch {
    return value.trim().replace(/\/+$/, '')
  }
}

/** Whether a list of saved integrations already delivers to this address. */
export function alreadyConnected(integrations, url) {
  const wanted = comparableUrl(url)
  return (Array.isArray(integrations) ? integrations : []).some(integration => comparableUrl(integrationAddress(integration)) === wanted)
}

/** The lifecycle changes to set on the editor's form, with or without its visibility. */
export function lifecycleChanges(request, { withVisibility = true } = {}) {
  const changes = {}
  for (const key of LIFECYCLE_KEYS) {
    if (!Object.hasOwn(request.changes, key)) continue
    if (key === 'visibility' && !withVisibility) continue
    changes[key] = request.changes[key]
  }
  return changes
}

/**
 * The full sentence for a refused connection or lifecycle request, or null.
 *
 * @param {object} outcome a normalized outcome
 * @param {Function} t the i18n translator
 */
export function chatRequestProblem(outcome, t) {
  if (![CONNECT_ACTION, LIFECYCLE_ACTION].includes(outcome?.action) || outcome.status === 'applied') return null
  const service = outcome.field ? serviceName(outcome.field, t) : ''

  if (outcome.action === CONNECT_ACTION && outcome.reason === 'capability_unavailable' && PLAN_GATED_SERVICES.has(outcome.field)) {
    return t('editor.ai_chat.requests.reasons.integration_plan', { service })
  }
  if (!REQUEST_REASONS.has(outcome.reason)) return null

  return t(`editor.ai_chat.requests.reasons.${outcome.reason}`, { service, value: outcome.value || '' })
}

/** The line a later turn reads about this request: what was asked and what the owner did. */
export function requestHistory(request) {
  if (!request) return ''
  const status = request.status === 'saving' ? 'pending' : request.status
  const decided = {
    pending: 'waiting for the owner\'s confirmation; nothing changed yet',
    applied: request.action === CONNECT_ACTION
      ? 'the owner confirmed it and it is saved'
      : 'the owner confirmed it; it is set in the editor and saved with the form',
    declined: 'the owner declined it; nothing changed',
    expired: 'not confirmed and no longer current; nothing changed',
    failed: 'the owner confirmed it but it failed; nothing changed',
  }[status] || 'unknown'

  if (request.action === CONNECT_ACTION) {
    return `Connection requested (${request.service} to ${request.host}): ${decided}.`
  }
  if (request.action === NUMBERING_ACTION) {
    const fields = (request.fields || []).map(field => `${field.name || field.ref} next ${field.next_value || ''}`).join(', ')
    return `Running numbers requested (next ${request.next || request.preview?.next || 'current'}${fields ? `; ${fields}` : ''}): ${decided}.`
  }
  // Never the password itself: only that one was set.
  const parts = Object.keys(request.changes || {}).map(key => (key === 'password'
    ? (request.changes.password === null ? 'remove the password' : 'set a password')
    : key === 'closes_at'
      ? (request.changes.closes_at === null ? 'remove the closing date' : `close at ${request.closesAtLocal || request.changes.closes_at}`)
      : key === 'visibility' ? `visibility ${request.changes.visibility}` : 'closed message'))

  return `Form state change requested (${parts.join(', ')}): ${decided}.`
}

/**
 * Every secret the conversation's requests carried, with what stands in for
 * it when the conversation is kept: an address by its host, a password by
 * dots. Longest first, so an address is masked before a shorter one inside it.
 *
 * @returns {Array<[string, string, boolean?]>} secret, mask, and whether it is masked only as a whole word
 */
export function requestSecrets(messages) {
  const secrets = []
  for (const message of Array.isArray(messages) ? messages : []) {
    for (const request of message?.requests || []) {
      if (request?.action === CONNECT_ACTION && typeof request.url === 'string' && request.url) {
        secrets.push([request.url, `${request.host || 'https'}/…`])
      }
      if (request?.action === LIFECYCLE_ACTION && typeof request.changes?.password === 'string' && request.changes.password) {
        secrets.push([request.changes.password, '••••', true])
      }
    }
  }
  return secrets.sort((a, b) => b[0].length - a[0].length)
}

/** What a transcript keeps of a request: the decision, and nothing that would carry it out. */
export function serializeRequest(request) {
  if (!request || !REQUEST_STATUSES.has(request.status)) return null
  const status = request.status === 'saving' ? 'pending' : request.status

  if (request.action === CONNECT_ACTION) {
    return { action: CONNECT_ACTION, status, service: request.service, host: request.host }
  }
  if (request.action === NUMBERING_ACTION) {
    return {
      action: NUMBERING_ACTION,
      status,
      next: request.next,
      fields: (request.fields || []).map(field => ({
        ref: field.ref,
        id: field.id,
        name: field.name,
        prefix: field.prefix,
        min_digits: field.min_digits,
        next_value: field.next_value,
      })),
      saved: request.saved,
      preview: request.preview ? {
        next: request.preview.next,
        fields: request.preview.fields,
        conflict: request.preview.conflict,
        next_free: request.preview.next_free,
        next_free_values: request.preview.next_free_values,
        shared: request.preview.shared,
      } : null,
    }
  }
  return {
    action: LIFECYCLE_ACTION,
    status,
    changes: Object.fromEntries(Object.entries(request.changes).map(([key, value]) => [
      key, key === 'password' ? (value === null ? null : true) : key === 'closed_text' ? true : value,
    ])),
    closesAtLocal: request.closesAtLocal,
  }
}

export function restoreRequest(entry) {
  if (!isPlainObject(entry) || !REQUEST_STATUSES.has(entry.status)) return null
  const status = ['pending', 'saving'].includes(entry.status) ? 'expired' : entry.status

  if (entry.action === CONNECT_ACTION && SERVICES.has(entry.service)) {
    return { action: CONNECT_ACTION, service: entry.service, host: typeof entry.host === 'string' ? entry.host : '', status, restored: true, error: null }
  }
  if (entry.action === LIFECYCLE_ACTION && isPlainObject(entry.changes)) {
    return { action: LIFECYCLE_ACTION, changes: entry.changes, closesAtLocal: entry.closesAtLocal ?? null, status, restored: true, error: null, before: {} }
  }
  if (entry.action === NUMBERING_ACTION) {
    return {
      action: NUMBERING_ACTION,
      next: Number.isInteger(entry.next) ? entry.next : null,
      fields: Array.isArray(entry.fields) ? entry.fields : [],
      saved: entry.saved === true,
      preview: isPlainObject(entry.preview) ? entry.preview : null,
      status,
      restored: true,
      error: null,
    }
  }
  return null
}
