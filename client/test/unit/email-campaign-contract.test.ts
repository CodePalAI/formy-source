import { describe, expect, it } from 'vitest'
import {
  emailLocalDateTime, emailRecipientExportPage, emailScheduleInstant, emailTestFailureOutcome,
  readEmailAudience, readEmailBroadcast, readEmailBroadcastReview, readEmailRecipientPage, readEmailTestResult,
} from '../../lib/backoffice/email-campaign.js'

const audience = () => ({
  count: 4, sample: [],
  matched_count: 6, eligible_count: 3, excluded_count: 3, category: 'marketing',
  excluded_by_reason: { blocked: 1, preference: 1, duplicate_address: 1 },
  recipients: { data: [], current_page: 1, last_page: 2, per_page: 3, total: 6 },
})
const review = () => ({
  fingerprint: 'a'.repeat(64), can_proceed: true, blockers: [],
  broadcast: { uuid: 'campaign-1', name: 'First form', throttle_per_minute: 60, effective_audience_filter: { all: [{ key: 'forms_count', value: { max: 0 } }] } },
  sender: { from: { address: 'local@example.test' }, reply_to: [] },
  audience: audience(),
  preview: { subject: 'Hello', html: '<p>Hello Dana</p>', recipient: { id: 1, name: 'Dana', email: 'dana@example.test' } },
})

describe('campaign audience and approval contracts', () => {
  it('distinguishes unknown eligibility from a verified zero', () => {
    const unknown = { ...audience(), category: null, eligible_count: null, excluded_count: null }
    expect(readEmailAudience(unknown).eligible_count).toBeNull()
    expect(() => readEmailAudience(unknown, true)).toThrow()
    const zero = { ...audience(), eligible_count: 0, excluded_count: 6 }
    expect(readEmailAudience(zero, true).eligible_count).toBe(0)
  })

  it('rejects partial or irreconcilable eligibility counts', () => {
    expect(() => readEmailAudience({ ...audience(), eligible_count: undefined })).toThrow()
    expect(() => readEmailAudience({ ...audience(), eligible_count: 4 })).toThrow()
    expect(() => readEmailAudience({ ...audience(), matched_count: -1 })).toThrow()
    expect(() => readEmailAudience({ ...audience(), recipients: { data: [] } })).toThrow()
  })

  it('preserves legacy count/sample clients without inventing eligibility', () => {
    const legacy = { count: 0, sample: [] }
    expect(readEmailAudience(legacy)).toBe(legacy)
    expect(() => readEmailAudience(legacy, true)).toThrow()
  })

  it('adapts the raw recipient paginator without truncating exports to page one', () => {
    const page = { data: [{ id: 1 }], current_page: 1, last_page: 4, per_page: 100, total: 301 }
    expect(emailRecipientExportPage(page)).toEqual({ data: [{ id: 1 }], meta: { total: 301, last_page: 4 } })
    expect(() => readEmailRecipientPage({ data: [{ id: 1 }] })).toThrow()
    expect(() => readEmailRecipientPage({ ...page, last_page: 0 })).toThrow()
  })

  it('binds both bare and wrapped campaign reads to the requested record', () => {
    expect(readEmailBroadcast({ uuid: 'one' }, 'one')).toEqual({ uuid: 'one' })
    expect(readEmailBroadcast({ data: { uuid: 'one' }, engagement: {} }, 'one')).toHaveProperty('engagement')
    expect(() => readEmailBroadcast({ data: { uuid: 'one' } }, 'two')).toThrow()
  })

  it('requires a fingerprint, positive known audience and actual named message before approval', () => {
    expect(readEmailBroadcastReview(review(), 'campaign-1').can_proceed).toBe(true)
    for (const change of [
      { fingerprint: null },
      { fingerprint: 'unknown' },
      { audience: { ...audience(), eligible_count: 0, excluded_count: 6 } },
      { preview: null },
      { preview: { subject: '', html: '<p>Hello</p>', recipient: { email: 'person@example.test' } } },
      { blockers: ['template_unavailable'] },
    ]) {
      expect(() => readEmailBroadcastReview({ ...review(), ...change }, 'campaign-1')).toThrow()
    }
    expect(() => readEmailBroadcastReview(review(), 'another-campaign')).toThrow()
  })

  it('allows a blocked review to explain unknown eligibility without enabling send', () => {
    const blocked = {
      ...review(), can_proceed: false, fingerprint: null, blockers: ['template_unavailable'], preview: null,
      audience: { ...audience(), category: null, eligible_count: null, excluded_count: null },
    }
    expect(readEmailBroadcastReview(blocked, 'campaign-1').can_proceed).toBe(false)
  })

  it('refuses approval when the effective sender, criteria or batch size cannot be inspected', () => {
    const original = review()
    for (const change of [
      { sender: null },
      { sender: { from: { address: '' }, reply_to: [] } },
      { sender: { from: { address: 'local@example.test' }, reply_to: [{}] } },
      { broadcast: { ...original.broadcast, name: '' } },
      { broadcast: { ...original.broadcast, effective_audience_filter: null } },
      { broadcast: { ...original.broadcast, effective_audience_filter: { all: [{}] } } },
      { broadcast: { ...original.broadcast, throttle_per_minute: 0 } },
      { broadcast: { ...original.broadcast, throttle_per_minute: 10001 } },
    ]) {
      expect(() => readEmailBroadcastReview({ ...original, ...change }, 'campaign-1')).toThrow()
    }
    expect(readEmailBroadcastReview({ ...original, broadcast: { ...original.broadcast, effective_audience_filter: { all: [] } } }, 'campaign-1').can_proceed).toBe(true)
  })
})

describe('inspectable campaign test results', () => {
  it('preserves the actual message identity and distinguishes acceptance from refusal or uncertainty', () => {
    for (const outcome of ['accepted', 'refused', 'uncertain']) {
      expect(readEmailTestResult({ sent: outcome === 'accepted', outcome, reason: null, message_uuid: 'test-message' }))
        .toEqual({ outcome, reason: null, message_uuid: 'test-message' })
    }
    expect(readEmailTestResult({ sent: false, outcome: 'refused', reason: 'preference', message_uuid: null }))
      .toEqual({ outcome: 'refused', reason: 'preference', message_uuid: null })
  })

  it('does not infer a successful send from incomplete or inconsistent responses', () => {
    const accepted = { sent: true, outcome: 'accepted', reason: null, message_uuid: 'test-message' }
    for (const value of [
      null, {}, { sent: true }, { ...accepted, sent: false }, { ...accepted, outcome: 'uncertain' },
      { ...accepted, message_uuid: null }, { ...accepted, message_uuid: ' ' },
      { ...accepted, reason: {} }, { ...accepted, message_uuid: 42 },
    ]) {
      expect(() => readEmailTestResult(value)).toThrow('Invalid email test result')
    }
  })

  it.each([400, 401, 403, 404, 405, 413, 415, 419, 422, 429])('identifies an explicit pre-dispatch HTTP %s rejection', status => {
    expect(emailTestFailureOutcome({ statusCode: status })).toBe('refused')
    expect(emailTestFailureOutcome({ response: { status } })).toBe('refused')
  })

  it.each([undefined, 0, 200, 408, 409, 499, 500, 502, 503, 504])('does not mistake an ambiguous %s response for proof of non-delivery', status => {
    expect(emailTestFailureOutcome({ status })).toBe('unknown')
  })

  it('keeps a dropped request or an unreadable success result unknown', () => {
    expect(emailTestFailureOutcome(new Error('Failed to fetch'))).toBe('unknown')
    expect(emailTestFailureOutcome(new Error('Invalid email test result'))).toBe('unknown')
    expect(emailTestFailureOutcome({ name: 'AbortError' })).toBe('unknown')
  })
})

describe('campaign browser-local scheduling', () => {
  it('preserves the selected local instant in the UTC transport payload', () => {
    const input = '2099-05-10T12:30'
    const instant = emailScheduleInstant(input, Date.parse('2026-01-01T00:00:00Z'))
    expect(instant).toBe(new Date(input).toISOString())
    expect(emailLocalDateTime(instant)).toBe(input)
  })

  it('does not normalize an impossible date or silently schedule an empty or past input', () => {
    const now = Date.parse('2026-07-01T00:00:00Z')
    for (const value of ['', 'not-a-date', '2027-02-30T12:00', '2026-01-01T12:00', '2027-01-01']) {
      expect(emailScheduleInstant(value, now)).toBeNull()
    }
    expect(emailScheduleInstant(emailLocalDateTime(now), now)).toBeNull()
  })
})
