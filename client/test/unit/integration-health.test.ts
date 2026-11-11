import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  INTEGRATION_HEALTH,
  integrationListRefreshInterval,
  integrationRelativeTime,
  resolveIntegrationHealth,
  summarizeIntegrations,
} from '../../lib/integrations/health.js'
import { getIntegrationDestination } from '../../lib/integrations/destination.js'

/**
 * The integrations list used to answer "is it switched on", which is not the
 * question an owner asks. These are the rules behind the new one-line health
 * sentence on each card and the counts in the page header.
 */
describe('integration health', () => {
  const row = (extra: Record<string, unknown> = {}) => ({
    id: 1,
    integration_id: 'email',
    status: 'active',
    ...extra,
  })

  it('refreshes only active asynchronous Sheets work, never an idle, paused, failed, or uncertain destination', () => {
    const sheet = {
      integration_id: 'google_sheets', status: 'active',
      data: { spreadsheet_id: 'file', columns: [], setup_status: 'ready' },
    }
    const interval = (data: unknown, status = 'success') => integrationListRefreshInterval({ state: { data, status } })
    for (const key of ['drive_waiting', 'pending', 'processing']) {
      const waiting = { ...sheet, sheets_delivery_summary: { [key]: 1 } }
      expect(interval([waiting])).toBe(15000)
      expect(interval([{ ...waiting, status: 'inactive' }])).toBe(false)
      expect(interval([waiting], 'error')).toBe(false)
    }
    expect(interval([{ ...sheet, data: { setup_status: 'pending' } }])).toBe(15000)
    for (const key of ['uncertain', 'blocked', 'drive_disabled', 'failed_safe']) {
      expect(interval([{ ...sheet, sheets_delivery_summary: { [key]: 1 } }])).toBe(false)
    }
    expect(interval([sheet])).toBe(false)
    expect(interval([{ ...sheet, data: { setup_status: 'failed' } }])).toBe(false)
    expect(interval([{ ...sheet, integration_id: 'email' }])).toBe(false)
    expect(interval(undefined)).toBe(false)
    expect(resolveIntegrationHealth({ ...sheet, sheets_delivery_summary: { processing: 1 }, last_event: { status: 'success' } }).state)
      .toBe(INTEGRATION_HEALTH.WAITING)
  })

  it('reports a paused integration as paused regardless of its last run', () => {
    const health = resolveIntegrationHealth(
      row({ status: 'inactive', last_event: { status: 'error', created_at: '2026-01-01T00:00:00Z' } })
    )

    expect(health.state).toBe(INTEGRATION_HEALTH.PAUSED)
    expect(health.needsAttention).toBe(false)
  })

  it('reports a type the registry no longer knows as unavailable', () => {
    expect(resolveIntegrationHealth(row(), false).state).toBe(INTEGRATION_HEALTH.UNAVAILABLE)
  })

  it('distinguishes Sheets setup from a delivered response', () => {
    const sheets = row({
      integration_id: 'google_sheets',
      data: { spreadsheet_id: 'file', columns: [], setup_status: 'ready' },
      last_event: { status: 'success', reason: 'sheets_setup_ready' },
    })
    expect(resolveIntegrationHealth(sheets).state).toBe(INTEGRATION_HEALTH.WAITING)
    expect(resolveIntegrationHealth(sheets).needsAttention).toBe(false)
  })

  it('shows pending or failed setup instead of a stale delivery success', () => {
    const sheets = row({
      integration_id: 'google_sheets',
      data: { spreadsheet_id: 'file', columns: [], setup_status: 'pending' },
      last_event: { status: 'success' },
    })
    expect(resolveIntegrationHealth(sheets).state).toBe(INTEGRATION_HEALTH.PREPARING)
    expect(resolveIntegrationHealth({
      ...sheets,
      data: { spreadsheet_id: 'file', columns: [], setup_status: 'failed' },
    }).needsAttention).toBe(true)
  })

  it('keeps unverified removal and delivery visible as unknown instead of using a stale success', () => {
    const sheets = row({
      integration_id: 'google_sheets',
      data: { spreadsheet_id: 'file', columns: [], setup_status: 'ready' },
      last_event: { status: 'success' },
    })
    for (const data of [
      { ...sheets, data: { ...sheets.data as object, column_migration_state: 'uncertain' } },
      { ...sheets, sheets_delivery_summary: { uncertain: '1' } },
    ]) {
      expect(resolveIntegrationHealth(data).state).toBe(INTEGRATION_HEALTH.UNKNOWN)
      expect(resolveIntegrationHealth(data).needsAttention).toBe(true)
    }
  })

  it('keeps initial provisioning visible even if a delivery is already waiting for setup', () => {
    const sheets = row({
      integration_id: 'google_sheets',
      data: { spreadsheet_id: 'file', setup_status: 'pending' },
      sheets_delivery_summary: { blocked: 1 },
    })
    expect(resolveIntegrationHealth(sheets).state).toBe(INTEGRATION_HEALTH.PREPARING)
    expect(resolveIntegrationHealth({
      ...sheets, data: { spreadsheet_id: 'file', columns: [], setup_status: 'ready' },
    }).state).toBe(INTEGRATION_HEALTH.FAILING)
  })

  it('does not report a stale success while Drive dependencies are waiting or held', () => {
    const sheets = row({
      integration_id: 'google_sheets',
      data: { spreadsheet_id: 'file', columns: [], setup_status: 'ready' },
      last_event: { status: 'success' },
    })
    for (const [summary, state, attention] of [
      [{ drive_waiting: 2 }, INTEGRATION_HEALTH.WAITING, false],
      [{ drive_disabled: 1 }, INTEGRATION_HEALTH.UNAVAILABLE, true],
      [{ blocked: 1, drive_unavailable: 1 }, INTEGRATION_HEALTH.FAILING, true],
      [{ blocked: 1, drive_waiting: 2 }, INTEGRATION_HEALTH.FAILING, true],
      [{ uncertain: 1, drive_waiting: 2 }, INTEGRATION_HEALTH.UNKNOWN, true],
    ] as const) {
      const health = resolveIntegrationHealth({ ...sheets, sheets_delivery_summary: summary })
      expect(health.state).toBe(state)
      expect(health.needsAttention).toBe(attention)
    }
  })

  it('distinguishes "never ran" from "the payload did not include the run"', () => {
    // `last_event` is null when the integration has never run and absent when
    // the relation was not loaded — an older cached list must not be reported
    // as "never ran", which would look like a broken integration.
    expect(resolveIntegrationHealth(row({ last_event: null })).state)
      .toBe(INTEGRATION_HEALTH.WAITING)
    expect(resolveIntegrationHealth(row()).state)
      .toBe(INTEGRATION_HEALTH.DELIVERING)
  })

  it('uses the Morning issuance summary when an active Morning integration has no events', () => {
    const morning = (summary: Record<string, unknown> | undefined) => row({
      integration_id: 'morning',
      last_event: null,
      ...(summary === undefined ? {} : { morning_issuance_summary: summary }),
    })

    expect(resolveIntegrationHealth(morning({ attention: 1, in_progress: 1, succeeded: 1 })).state)
      .toBe(INTEGRATION_HEALTH.FAILING)
    expect(resolveIntegrationHealth(morning({ in_progress: 2, succeeded: 1 })).state)
      .toBe(INTEGRATION_HEALTH.WAITING)
    expect(resolveIntegrationHealth(morning({ succeeded: 3 })).state)
      .toBe(INTEGRATION_HEALTH.DELIVERING)
    expect(resolveIntegrationHealth(morning({ succeeded: 0, in_progress: 0, attention: 0 })).state)
      .toBe(INTEGRATION_HEALTH.WAITING)

    // Older payloads keep the pre-summary behavior.
    expect(resolveIntegrationHealth(morning(undefined)).state)
      .toBe(INTEGRATION_HEALTH.WAITING)
  })

  it.each([
    ['error', INTEGRATION_HEALTH.FAILING],
    ['skipped', INTEGRATION_HEALTH.SKIPPING],
    ['success', INTEGRATION_HEALTH.DELIVERING],
  ])('maps a %s run to %s', (status, expected) => {
    expect(resolveIntegrationHealth(row({ last_event: { status } })).state).toBe(expected)
  })

  it('flags failing, skipping and unavailable rows as needing attention', () => {
    expect(resolveIntegrationHealth(row({ last_event: { status: 'error' } })).needsAttention).toBe(true)
    expect(resolveIntegrationHealth(row({ last_event: { status: 'skipped' } })).needsAttention).toBe(true)
    expect(resolveIntegrationHealth(row(), false).needsAttention).toBe(true)
    expect(resolveIntegrationHealth(row({ last_event: { status: 'success' } })).needsAttention).toBe(false)
  })

  it('treats an event with no status as no event at all', () => {
    expect(resolveIntegrationHealth(row({ last_event: {} })).state)
      .toBe(INTEGRATION_HEALTH.WAITING)
  })

  it('counts running, paused and attention rows for the header', () => {
    const summary = summarizeIntegrations([
      row({ id: 1, last_event: { status: 'success' } }),
      row({ id: 2, last_event: { status: 'error' } }),
      row({ id: 3, status: 'inactive' }),
      row({ id: 4, integration_id: 'gone' }),
    ], integration => integration.integration_id !== 'gone')

    // An unavailable row is still switched on, so it counts as running *and*
    // as needing attention — the two answer different questions.
    expect(summary).toEqual({ total: 4, running: 3, paused: 1, attention: 2 })
  })
})

describe('integrationRelativeTime', () => {
  const now = Date.parse('2026-02-01T12:00:00Z')

  it('does not turn a missing timestamp into the epoch', () => {
    // `new Date(null)` is 1970, so an unguarded call renders "56 years ago".
    for (const value of [null, undefined, '', 'not-a-date']) {
      expect(integrationRelativeTime(value as never, { locale: 'en', now, justNow: 'just now' }))
        .toBe('just now')
    }
  })

  it('collapses the last minute into "just now"', () => {
    expect(integrationRelativeTime('2026-02-01T11:59:40Z', { locale: 'en', now, justNow: 'just now' }))
      .toBe('just now')
  })

  it('picks the largest unit that fits', () => {
    expect(integrationRelativeTime('2026-02-01T09:00:00Z', { locale: 'en', now }))
      .toBe('3 hours ago')
    expect(integrationRelativeTime('2026-01-25T12:00:00Z', { locale: 'en', now }))
      .toBe('last week')
  })

  it('keeps a strong-direction word in Hebrew so it orders itself under RTL', () => {
    const value = integrationRelativeTime('2026-02-01T09:00:00Z', { locale: 'he', now })

    expect(value).toMatch(/[\u0590-\u05FF]/)
  })
})

describe('integration destination', () => {
  const mention = (name: string, id: string) =>
    `<span mention="true" mention-field-id="${id}" mention-field-name="${name}">${name}</span>`

  it('lists email addresses and linked field names', () => {
    const { parts, count } = getIntegrationDestination({
      integration_id: 'email',
      data: { send_to: `office@x.example<br>${mention('Customer email', 'c1')}` },
    })

    expect(parts).toEqual(['office@x.example', 'Customer email'])
    expect(count).toBe(0)
  })

  it('counts mentions whose field name did not survive rather than dropping them', () => {
    const { parts, countKey, count } = getIntegrationDestination({
      integration_id: 'email',
      data: { send_to: '<span mention="true" mention-field-id="c1"></span>' },
    })

    expect(parts).toEqual([])
    expect(countKey).toBe('integrations.card.recipients_fields')
    expect(count).toBe(1)
  })

  it('does not invent a nameless recipient when two mentions share one label', () => {
    const { parts, countKey, count } = getIntegrationDestination({
      integration_id: 'email',
      data: { send_to: `${mention('Email', 'c1')}${mention('Email', 'c2')}` },
    })

    expect(parts).toEqual(['Email'])
    expect(countKey).toBe(null)
    expect(count).toBe(0)
  })

  it('shortens a webhook URL to the part that tells two of them apart', () => {
    expect(getIntegrationDestination({
      integration_id: 'webhook',
      data: { webhook_url: 'https://api.crm.example/hooks/inbound/' },
    }).parts).toEqual(['api.crm.example/…/inbound'])

    expect(getIntegrationDestination({
      integration_id: 'slack',
      data: { slack_webhook_url: 'https://hooks.slack.com/services/T000/B000/averylongopaquesecrettoken' },
    }).parts).toEqual(['hooks.slack.com'])
  })

  it('falls back to the raw value when the URL cannot be parsed', () => {
    expect(getIntegrationDestination({
      integration_id: 'discord',
      data: { discord_webhook_url: ' not a url ' },
    }).parts).toEqual(['not a url'])
  })

  it('uses the connected account for provider-backed integrations', () => {
    expect(getIntegrationDestination({
      integration_id: 'google_sheets',
      provider: { email: 'ops@x.example' },
    }).parts).toEqual(['ops@x.example'])
    expect(getIntegrationDestination({
      integration_id: 'telegram',
      provider: { name: 'Ops channel' },
    }).parts).toEqual(['Ops channel'])
  })

  it('names the actual spreadsheet and tab for a shared destination', () => {
    // The account email alone stopped identifying a destination the moment a
    // second form could write into the same file.
    expect(getIntegrationDestination({
      integration_id: 'google_sheets',
      provider: { email: 'ops@x.example' },
      data: { mode: 'existing', spreadsheet_name: 'תגובות החברה', sheet_name: 'הרשמה לסדנה' },
    }).parts).toEqual(['ops@x.example', 'תגובות החברה', 'הרשמה לסדנה'])
  })

  it('names the tab even when the integration originally created a new spreadsheet', () => {
    expect(getIntegrationDestination({
      integration_id: 'google_sheets',
      provider: { email: 'ops@x.example' },
      data: { mode: 'new', spreadsheet_name: 'Renamed responses', sheet_name: 'Selected tab' },
    }).parts).toEqual(['ops@x.example', 'Renamed responses', 'Selected tab'])
  })

  it('keeps known legacy tab labels without inventing a spreadsheet name from the form title', () => {
    expect(getIntegrationDestination({
      integration_id: 'google_sheets',
      provider: { email: 'ops@x.example' },
      form: { title: 'A different form name' },
      data: { mode: 'new', sheet_name: 'Sheet1' },
    }).parts).toEqual(['ops@x.example', 'Sheet1'])
  })

  it('shows the file and tab even when account metadata is unavailable', () => {
    expect(getIntegrationDestination({
      integration_id: 'google_sheets',
      provider: null,
      data: { spreadsheet_name: ' Responses ', sheet_name: ' Allocations ' },
    }).parts).toEqual(['Responses', 'Allocations'])
  })

  it('says nothing for a type with no destination of its own', () => {
    expect(getIntegrationDestination({ integration_id: 'zapier', data: {} }).parts).toEqual([])
    expect(getIntegrationDestination(null).parts).toEqual([])
  })
})

/**
 * The card renders a skip reason inline now, not only inside the events modal,
 * so an untranslated one is visible on the main list.
 */
describe('skip reasons', () => {
  const handlersDir = resolve(__dirname, '../../../api/app/Integrations/Handlers')

  it('has a translation for every reason any handler can record', () => {
    const reasons = readdirSync(handlersDir)
      .filter(name => name.endsWith('.php'))
      .flatMap(name => [
        ...readFileSync(resolve(handlersDir, name), 'utf8')
          .matchAll(/(?:\$this->skip\(|skipReason = )\s*\n?\s*'([a-z_]+)'|\?\s*'([a-z_]+)'\s*\n?\s*:\s*'([a-z_]+)'/g),
      ])
      .flatMap(match => match.slice(1))
      .filter(Boolean) as string[]

    expect(new Set(reasons).size).toBeGreaterThan(3)

    for (const lang of ['en', 'he']) {
      const messages = JSON.parse(
        readFileSync(resolve(__dirname, `../../i18n/lang/${lang}.json`), 'utf8')
      )
      for (const reason of new Set(reasons)) {
        expect(typeof messages.integrations.events.reasons[reason], `${lang}.${reason}`).toBe('string')
      }
    }
  })
})
