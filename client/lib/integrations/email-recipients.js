import { expandRecipientChips } from '../forms/recipient-chips.js'
import { isolate } from '../bidi.js'

const MENTION_PATTERN = /<span\b[^>]*\bmention(?:=(?:"true"|'true'|true))?[^>]*>[\s\S]*?<\/span>/gi
const MENTION_NAME_PATTERN = /\bmention-field-name="([^"]*)"/i
const MENTION_ID_PATTERN = /\bmention-field-id="([^"]*)"/i
const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi

/**
 * A fixed address is stored twice in a chip — once in `recipient-address`, once
 * as the rendered text — so it has to be reduced to plain text before anything
 * counts the addresses in a value, or every chipped recipient counts double.
 */
function toPlainRecipientMarkup(value) {
  return expandRecipientChips(typeof value === 'string' ? value : '')
}

export function getEmailRecipientCounts(value) {
  const content = toPlainRecipientMarkup(value)
  const mentions = content.match(MENTION_PATTERN) || []
  const fixedRecipients = content
    .replace(MENTION_PATTERN, ' ')
    .match(EMAIL_PATTERN) || []

  return {
    fixed: fixedRecipients.length,
    fields: mentions.length,
    total: fixedRecipients.length + mentions.length,
  }
}

/**
 * Recipients as they should be listed on the integration card, so two email
 * notifications on the same form can be told apart at a glance.
 */
export function getEmailRecipientSummary(value) {
  const content = toPlainRecipientMarkup(value)
  const fieldNames = (content.match(MENTION_PATTERN) || []).map((mention) => {
    const name = mention.match(MENTION_NAME_PATTERN)?.[1]
    return name ? decodeHtmlEntities(name) : ''
  })
  const addresses = content
    .replace(MENTION_PATTERN, ' ')
    .match(EMAIL_PATTERN) || []

  const fieldIds = (content.match(MENTION_PATTERN) || [])
    .map(mention => mention.match(MENTION_ID_PATTERN)?.[1] || '')

  return {
    addresses: dedupe(addresses),
    fieldNames: dedupe(fieldNames.filter(Boolean)),
    fieldIds: dedupe(fieldIds.filter(Boolean)),
    fieldCount: fieldNames.length,
    namelessCount: fieldNames.filter(name => !name).length,
  }
}

/**
 * Recipients that more than one *running* email notification sends to. Nobody
 * is deduped automatically — two notifications with different subjects are a
 * legitimate setup — but landing twice in the same inbox is usually a mistake,
 * so say so instead of letting the respondent discover it.
 *
 * @returns {Map<number|string, string[]>} integration id -> shared recipient labels
 */
export function getSharedEmailRecipients(integrations = []) {
  const byRecipient = new Map()

  for (const integration of integrations) {
    if (integration?.integration_id !== 'email') continue
    if (integration?.status !== 'active') continue

    const { addresses, fieldNames, fieldIds } = getEmailRecipientSummary(
      integration?.data?.send_to ?? '',
    )
    const entries = [
      ...addresses.map(address => [`address:${address.toLowerCase()}`, address]),
      ...fieldIds.map((id, index) => [`field:${id}`, fieldNames[index] ?? id]),
    ]

    for (const [key, label] of entries) {
      if (!byRecipient.has(key)) byRecipient.set(key, { label, ids: [] })
      byRecipient.get(key).ids.push(integration.id)
    }
  }

  const shared = new Map()
  for (const { label, ids } of byRecipient.values()) {
    if (ids.length < 2) continue
    for (const id of ids) {
      if (!shared.has(id)) shared.set(id, [])
      if (!shared.get(id).includes(label)) shared.get(id).push(label)
    }
  }

  return shared
}

function dedupe(values) {
  return [...new Set(values)]
}

function decodeHtmlEntities(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

/**
 * The active email notifications on a form, in the shape the editor needs to
 * answer "if I attach the PDF, who actually gets it?".
 *
 * The PDF settings panel writes a form-wide flag, but delivery depends on
 * integrations configured on a different page. A form with none sends nothing,
 * so the panel has to be able to distinguish "goes to these people" from
 * "goes nowhere" rather than implying the former.
 */
export function getActiveEmailNotifications(integrations) {
  if (!Array.isArray(integrations)) return []

  return integrations.filter(
    row => row?.integration_id === 'email' && row?.status === 'active',
  )
}

/**
 * A display list of everyone the given email notifications send to.
 *
 * Latin addresses comma-joined inside a Hebrew sentence sit between
 * bidi-neutral separators, so each entry is isolated: without that the commas
 * resolve to the paragraph direction and the recipients render reversed.
 */
export function getEmailRecipientsLabel(integrations) {
  const parts = getActiveEmailNotifications(integrations).flatMap((row) => {
    const { addresses, fieldNames } = getEmailRecipientSummary(row?.data?.send_to)
    // A mention resolves to whatever the respondent typed into that field, so
    // the field's own name is the only thing we can honestly show up front.
    return [...addresses, ...fieldNames]
  })

  return [...new Set(parts.filter(Boolean))].map(isolate).join(', ')
}
