/**
 * "Where does this one send?" — the single line under an integration's name.
 *
 * Each integration used to answer that in its own little actions component,
 * which is why one row could show a subject badge, a truncated recipient and a
 * "+2" chip while the row above it showed a raw webhook URL. Destination is a
 * property of the row, not of a per-type widget, so it lives here.
 */

import { getEmailRecipientSummary } from './email-recipients.js'

/**
 * @returns {{parts: string[], countKey: string|null, count: number}}
 *   `parts` are ready to render; `countKey` is a pluralised i18n key the caller
 *   resolves for anonymous extras (fields whose name we could not read).
 */
export function getIntegrationDestination(integration) {
  const data = integration?.data ?? {}

  switch (integration?.integration_id) {
    case 'email':
      return emailDestination(data)
    case 'sms':
      return {
        parts: [],
        countKey: data.recipient_mode === 'respondent'
          ? 'integrations.sms.destination_respondent' : 'integrations.sms.destination_fixed',
        count: data.recipient_mode === 'respondent' ? 1
          : (Array.isArray(data.recipients) ? data.recipients.length : 0),
      }
    case 'slack':
      return fromUrl(data.slack_webhook_url)
    case 'discord':
      return fromUrl(data.discord_webhook_url)
    case 'webhook':
      return fromUrl(data.webhook_url)
    // The automation platforms all deliver to an intake URL the user pasted in
    // (or that the platform's own app attached), and all store it under the
    // same key.
    case 'make':
    case 'n8n':
    case 'pabbly':
    case 'albato':
    case 'activepieces':
      return fromUrl(data.webhook_url)
    case 'zapier':
      return fromUrl(data.hook_url)
    case 'telegram':
      return plain(integration?.provider?.name)
    case 'google_sheets':
      return googleSheetsDestination(integration, data)
    case 'google_drive':
      // Which account, and which folder — the two things an owner with more
      // than one Google account cannot otherwise tell from the list.
      return plain([integration?.provider?.email, data?.root_folder_name].filter(Boolean).join(' · '))
    default:
      return empty()
  }
}

function emailDestination(data) {
  const { addresses, fieldNames, namelessCount } = getEmailRecipientSummary(data.send_to)
  const parts = [...addresses, ...fieldNames]
  // Mentions whose field name did not survive: count them rather than
  // pretending there is no recipient at all. Counted directly instead of
  // derived from `fieldCount - fieldNames.length`, which mistook two mentions
  // sharing one label for a nameless recipient.
  const anonymous = namelessCount

  return {
    parts,
    countKey: anonymous ? 'integrations.card.recipients_fields' : null,
    count: anonymous,
  }
}

/**
 * File and tab names come from Google. "New" describes the original setup
 * choice, not whether the file still has one tab or its original name.
 */
function googleSheetsDestination(integration, data) {
  const parts = [integration?.provider?.email, data?.spreadsheet_name, data?.sheet_name]
    .filter(value => typeof value === 'string' && value.trim())
    .map(value => value.trim())

  return parts.length ? { parts, countKey: null, count: 0 } : empty()
}

/**
 * A webhook URL in full is unreadable and often carries a secret path. The host
 * is what tells two of them apart.
 */
function fromUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return empty()

  try {
    const { hostname, pathname } = new URL(value.trim())
    const tail = pathname.replace(/\/+$/, '').split('/').filter(Boolean).pop()
    return plain(tail && tail.length <= 24 ? `${hostname}/…/${tail}` : hostname)
  } catch {
    return plain(value.trim())
  }
}

function plain(value) {
  return typeof value === 'string' && value.trim()
    ? { parts: [value.trim()], countKey: null, count: 0 }
    : empty()
}

function empty() {
  return { parts: [], countKey: null, count: 0 }
}
