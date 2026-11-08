import { parseTimestamp } from '../timestamps.js'

const statuses = ['success', 'error', 'skipped', 'accepted', 'unknown']

export function integrationEventTimestamp(event) {
  const value = event?.created_at ?? event?.date
  if (typeof value !== 'string') return null

  // Older API responses expose a UTC wall-clock string without its zone.
  const legacy = !event?.created_at && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value)
  const candidate = legacy ? `${value.replace(' ', 'T')}:00Z` : value
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(candidate)) return null
  const date = parseTimestamp(candidate, { allowLegacy: false })
  if (!date) return null
  if (legacy && date.toISOString().slice(0, 16) !== value.replace(' ', 'T')) return null
  return date.toISOString()
}

export function integrationEventStatus(status) {
  return statuses.includes(status) ? status : 'unknown'
}

export function integrationEventMessage(event, t) {
  const reason = event?.data?.reason
  // Historical events also use `reason` for raw provider errors, not just codes.
  if (typeof reason === 'string' && /^[a-z][a-z0-9_]*$/.test(reason)) {
    const key = `integrations.events.reasons.${reason}`
    const translated = t(key, event.data)
    if (translated !== key) return { summary: translated }
  }

  const status = integrationEventStatus(event?.status)
  if (status === 'error') {
    const diagnostic = [reason, event?.data?.message, event?.data?.error]
      .filter(value => typeof value === 'string')
      .join('\n')
    if (/exceeds grid limits/i.test(diagnostic)) {
      return {
        summary: t('integrations.events.messages.sheets_grid'),
        action: t('integrations.events.messages.sheets_grid_action'),
      }
    }
    if (event?.data?.stage === 'sheets_setup') {
      return {
        summary: t(/"status"\s*:\s*"NOT_FOUND"|"code"\s*:\s*404\b/.test(diagnostic)
          ? 'integrations.google_sheets.setup_file_unavailable'
          : 'integrations.google_sheets.setup_failed_help'),
      }
    }
    const attempts = event?.data?.attempts
    return {
      summary: Number.isInteger(attempts) && attempts > 1
        ? t('integrations.events.messages.error_after_retries', { attempts })
        : t('integrations.events.messages.error'),
      action: t('integrations.events.messages.error_action'),
    }
  }

  return { summary: t(`integrations.events.messages.${status}`) }
}
