import { parseTimestamp } from '../timestamps.js'

const nonnegativeInteger = value => Number.isInteger(value) && value >= 0

export function readEmailAudience(value, requireEligibility = false) {
  if (!value || !nonnegativeInteger(value.count) || !Array.isArray(value.sample)) {
    throw new Error('Invalid email audience response')
  }
  if ('matched_count' in value || requireEligibility) {
    const known = nonnegativeInteger(value.eligible_count) && nonnegativeInteger(value.excluded_count)
    const unknown = value.eligible_count === null && value.excluded_count === null
    if (!nonnegativeInteger(value.matched_count) || (!known && !unknown)
      || (known && value.eligible_count + value.excluded_count !== value.matched_count)
      || (requireEligibility && (!known || typeof value.category !== 'string'))) {
      throw new Error('Invalid email eligibility response')
    }
    readEmailRecipientPage(value.recipients)
  }
  return value
}

export function readEmailRecipientPage(value) {
  if (!value || !Array.isArray(value.data) || !nonnegativeInteger(value.total)
    || !Number.isInteger(value.current_page) || value.current_page < 1
    || !Number.isInteger(value.last_page) || value.last_page < 1
    || !Number.isInteger(value.per_page) || value.per_page < 1) {
    throw new Error('Invalid email recipient page')
  }
  return value
}

export function emailRecipientExportPage(value) {
  const page = readEmailRecipientPage(value)
  return { data: page.data, meta: { total: page.total, last_page: page.last_page } }
}

export function readEmailBroadcast(value, uuid) {
  if ((value?.data ?? value)?.uuid !== uuid) throw new Error('Invalid campaign response')
  return value
}

export function readEmailBroadcastReview(value, uuid) {
  if (value?.broadcast?.uuid !== uuid || typeof value.can_proceed !== 'boolean'
    || !Array.isArray(value.blockers) || !value.blockers.every(code => typeof code === 'string')) {
    throw new Error('Invalid campaign review')
  }
  readEmailAudience(value.audience, value.can_proceed)
  const filter = value.broadcast.effective_audience_filter || value.broadcast.audience_filter
  const hasAddress = address => typeof address?.address === 'string' && Boolean(address.address.trim())
  if (value.can_proceed && (!/^[a-f0-9]{64}$/.test(value.fingerprint || '')
    || value.audience.eligible_count < 1 || value.blockers.length
    || typeof value.broadcast.name !== 'string' || !value.broadcast.name.trim()
    || !Array.isArray(filter?.all)
    || !filter.all.every(clause => clause && typeof clause.key === 'string' && clause.key.trim() && 'value' in clause)
    || !Number.isInteger(value.broadcast.throttle_per_minute)
    || value.broadcast.throttle_per_minute < 1 || value.broadcast.throttle_per_minute > 10000
    || !hasAddress(value.sender?.from) || !Array.isArray(value.sender?.reply_to) || !value.sender.reply_to.every(hasAddress)
    || typeof value.preview?.html !== 'string' || !value.preview.html.trim()
    || typeof value.preview?.subject !== 'string' || !value.preview.subject.trim()
    || typeof value.preview?.recipient?.email !== 'string' || !value.preview.recipient.email.trim())) {
    throw new Error('Incomplete campaign approval')
  }
  return value
}

export function emailLocalDateTime(value) {
  const date = parseTimestamp(value)
  if (!date) return ''
  const pad = part => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function readEmailTestResult(value) {
  if (!value || !['accepted', 'refused', 'uncertain'].includes(value.outcome)
    || value.sent !== (value.outcome === 'accepted')
    || (value.reason !== null && value.reason !== undefined && typeof value.reason !== 'string')
    || (value.message_uuid !== null && value.message_uuid !== undefined && (typeof value.message_uuid !== 'string' || !value.message_uuid.trim()))
    || (value.outcome === 'accepted' && !value.message_uuid)) {
    throw new Error('Invalid email test result')
  }
  return { outcome: value.outcome, reason: value.reason ?? null, message_uuid: value.message_uuid ?? null }
}

export function emailTestFailureOutcome(error) {
  const status = Number(error?.statusCode ?? error?.status ?? error?.response?.status)
  return [400, 401, 403, 404, 405, 413, 415, 419, 422, 429].includes(status) ? 'refused' : 'unknown'
}

export function emailScheduleInstant(value, now = Date.now()) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null
  const date = new Date(value)
  // Round-trip catches impossible dates and local times skipped by DST.
  if (!Number.isFinite(date.getTime()) || date.getTime() <= now || emailLocalDateTime(date) !== value) return null
  return date.toISOString()
}
