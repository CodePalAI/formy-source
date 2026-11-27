import { describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { integrationEventMessage, integrationEventStatus, integrationEventTimestamp } from '../../lib/integrations/event-presentation.js'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

function translator(messages: typeof en | typeof he) {
  return (key: string, params: Record<string, string> = {}) => {
    const value = key.split('.').reduce<unknown>((node, part) => (
      node && typeof node === 'object' ? Reflect.get(node, part) : undefined
    ), messages)
    return typeof value === 'string'
      ? value.replace(/\{(\w+)\}/g, (_, name) => params[name] ?? `{${name}}`)
      : key
  }
}

describe('integration event timestamps', () => {
  it('prefers the precise zoned timestamp and understands older UTC wall-clock responses', () => {
    expect(integrationEventTimestamp({ created_at: '2026-09-17T07:35:17.000000Z', date: '2026-09-17 07:35' }))
      .toBe('2026-09-17T07:35:17.000Z')
    expect(integrationEventTimestamp({ created_at: '2026-09-17T10:35:17+03:00' }))
      .toBe('2026-09-17T07:35:17.000Z')
    expect(integrationEventTimestamp({ date: '2026-09-17 07:35' })).toBe('2026-09-17T07:35:00.000Z')
  })

  it.each([null, {}, { date: 'not a date' }, { date: '2026-02-30 10:00' }, { created_at: '2026-09-17T10:00:00' }, { created_at: '2026-02-30T10:00:00Z' }])('marks invalid or ambiguous time %j unavailable', event => {
    expect(integrationEventTimestamp(event)).toBeNull()
  })

  it.each([
    ['Asia/Jerusalem', ['17/09/2026 10:35', '16/01/2026 00:30', '17/09/2026 10:35']],
    ['America/New_York', ['17/09/2026 03:35', '15/01/2026 17:30', '17/09/2026 03:35']],
    ['UTC', ['17/09/2026 07:35', '15/01/2026 22:30', '17/09/2026 07:35']],
  ])('renders the exact local time and day in %s, including winter offsets', (zone, expected) => {
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import { integrationEventTimestamp } from './lib/integrations/event-presentation.js';
      import { formatHeDateTimeSlash } from './lib/formatDate.js';
      console.log(JSON.stringify([
        { created_at: '2026-09-17T07:35:17Z' },
        { created_at: '2026-01-15T22:30:00Z' },
        { date: '2026-09-17 07:35' }
      ].map(event => formatHeDateTimeSlash(integrationEventTimestamp(event)))));
    `], { cwd: resolve(__dirname, '../..'), env: { ...process.env, TZ: String(zone) }, encoding: 'utf8' })
    expect(JSON.parse(output)).toEqual(expected)
  })
})

describe.each([en, he])('integration history presentation', (messages) => {
  const t = translator(messages)

  it('explains an inaccessible setup file without claiming Google proves it was deleted', () => {
    expect(integrationEventMessage({
      status: 'error', data: { stage: 'sheets_setup', reason: '{"error":{"code":404,"status":"NOT_FOUND"}}' },
    }, t).summary).toBe(messages.integrations.google_sheets.setup_file_unavailable)
    expect(integrationEventMessage({
      status: 'error', data: { stage: 'sheets_setup', reason: '<script>unexpected setup failure</script>' },
    }, t).summary).toBe(messages.integrations.google_sheets.setup_failed_help)
  })

  it('explains historical Google grid errors without translating raw JSON as a key', () => {
    const translate = vi.fn(t)
    const reason = '{"error":{"code":400,"message":"Invalid data[1]: Range (\'גיליון1\'!V1) exceeds grid limits. Max rows: 1012, max columns: 21"}}'
    const result = integrationEventMessage({ status: 'error', data: { reason } }, translate)
    expect(result.summary).toBe(messages.integrations.events.messages.sheets_grid)
    expect(result.action).toBe(messages.integrations.events.messages.sheets_grid_action)
    expect(translate.mock.calls.every(([key]) => !key.includes(reason))).toBe(true)
  })

  it.each(['{"error": "unfamiliar"}', 'future_provider_error', '<script>alert(1)</script>'])('hides unknown reason %s behind a generic explanation', reason => {
    const result = integrationEventMessage({ status: 'error', data: { reason } }, t)
    expect(result.summary).toBe(messages.integrations.events.messages.error)
    expect(result.action).toBe(messages.integrations.events.messages.error_action)
    expect(result.summary).not.toContain(reason)
  })

  it('preserves known reasons and their interpolation', () => {
    const result = integrationEventMessage({
      status: 'success', data: { reason: 'sheets_columns_released', columns: 'Name, Email' },
    }, t)
    expect(result.summary).toBe(messages.integrations.events.reasons.sheets_columns_released.replace('{columns}', 'Name, Email'))
  })

  it.each(['success', 'error', 'accepted', 'unknown', 'skipped'])('explains %s without diagnostics', status => {
    expect(integrationEventMessage({ status, data: null }, t).summary)
      .toBe(Reflect.get(messages.integrations.events.messages, status))
  })

  it('preserves SMS outcomes instead of describing acceptance as delivery', () => {
    expect(integrationEventMessage({ status: 'accepted', data: { reason: 'sms_accepted' } }, t).summary)
      .toBe(messages.integrations.events.reasons.sms_accepted)
  })

  it('says a webhook arrived only after automatic retries', () => {
    const result = integrationEventMessage({
      status: 'success', data: { reason: 'delivered_after_retry', attempts: 3, delivery_id: 'f3a1' },
    }, t)
    expect(result.summary).toBe(messages.integrations.events.reasons.delivered_after_retry.replace('{attempts}', '3'))
    expect(result.summary).toContain('3')
  })

  it('says how many attempts a webhook made before it gave up', () => {
    const result = integrationEventMessage({
      status: 'error', data: { reason: 'HTTP request returned status code 503', attempts: 8 },
    }, t)
    expect(result.summary).toBe(messages.integrations.events.messages.error_after_retries.replace('{attempts}', '8'))
    expect(result.action).toBe(messages.integrations.events.messages.error_action)
  })

  it.each([1, '8', null])('keeps the plain failure when attempts is %j', attempts => {
    expect(integrationEventMessage({ status: 'error', data: { reason: 'HTTP 404', attempts } }, t).summary)
      .toBe(messages.integrations.events.messages.error)
  })

  it('does not invent a failure for an unrecognized status', () => {
    expect(integrationEventStatus('pending')).toBe('unknown')
    expect(integrationEventMessage({ status: 'pending', data: { reason: 'future_reason' } }, t).summary)
      .toBe(messages.integrations.events.messages.unknown)
  })
})
