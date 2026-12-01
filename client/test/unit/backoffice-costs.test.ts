import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'
import {
  ATTENTION_STATUSES,
  COST_STATUSES,
  LINK_KINDS,
  badge,
  billingKey,
  errorKey,
  formatAmount,
  formatRunway,
  kpis,
  needsAttention,
  periodKey,
  purposeKey,
  quotaBar,
  reasonKey,
  retryAfterSeconds,
  safeLink,
  setupKey,
  sortForAttention,
  splitProviders,
  statusKey,
  statusStyle,
  thresholdKey,
  thresholdPayload,
  topUpKey,
  unitKey,
} from '../../lib/backoffice/costs.js'

const { costs, costsSummary, refreshCosts, updateCostThresholds, recordCostBalance } = vi.hoisted(() => ({
  costs: vi.fn(),
  costsSummary: vi.fn(),
  refreshCosts: vi.fn(),
  updateCostThresholds: vi.fn(),
  recordCostBalance: vi.fn(),
}))

vi.mock('~/composables/query/forms/useFormsList', () => ({ useFormsListCache: vi.fn() }))
vi.mock('~/api/backoffice', () => ({ backofficeApi: { costs, costsSummary, refreshCosts, updateCostThresholds, recordCostBalance } }))

const { COSTS_POLL_INTERVAL } = await import('../../composables/query/useBackoffice.js')

/**
 * /admin/costs, read for its page: statuses look and read the same
 * everywhere, amounts carry their units, only https links leave the console,
 * and every key the page can produce exists in both languages.
 */

function lookup(messages: unknown, key: string) {
  return key.split('.').reduce<unknown>((node, part) => (
    node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined
  ), messages)
}

describe('costs status mapping', () => {
  it('gives every status a colour, an icon and words, and treats an unknown one as unknown', () => {
    for (const status of COST_STATUSES) {
      expect(statusStyle(status).color).toBeTruthy()
      expect(statusKey(status)).toBe(`admin.backoffice.costs.status.${status}`)
    }
    expect(statusKey('exploded')).toBe('admin.backoffice.costs.status.unknown')
    expect(statusStyle('exploded')).toEqual(statusStyle('unknown'))
    expect(statusStyle('critical').color).toBe('error')
    expect(statusStyle('low').color).toBe('warning')
  })

  it('needs attention only when low, critical or failing', () => {
    expect(ATTENTION_STATUSES.every(needsAttention)).toBe(true)
    expect(needsAttention('setup')).toBe(false)
    expect(needsAttention('ok')).toBe(false)
  })

  it('sorts critical first, then low, then failing checks, then by name, and keeps unused vendors apart', () => {
    const rows = [
      { id: 'a', name: 'Zed', status: 'ok', in_use: true },
      { id: 'b', name: 'Beta', status: 'low', in_use: true },
      { id: 'c', name: 'Alpha', status: 'critical', in_use: true },
      { id: 'd', name: 'Gamma', status: 'error', in_use: true },
      { id: 'e', name: 'Aardvark', status: 'ok', in_use: true },
      { id: 'f', name: 'Twilio', status: 'inactive', in_use: false },
    ]
    expect(sortForAttention(rows).map(row => row.id)).toEqual(['c', 'b', 'd', 'e', 'a', 'f'])
    const { active, inactive } = splitProviders(rows)
    expect(active.map(row => row.id)).toEqual(['c', 'b', 'd', 'e', 'a'])
    expect(inactive.map(row => row.id)).toEqual(['f'])
    expect(splitProviders(null)).toEqual({ active: [], inactive: [] })
  })

  it('maps reasons, errors and setup steps to known keys only', () => {
    expect(reasonKey('runway_low')).toBe('admin.backoffice.costs.reasons.runway_low')
    expect(reasonKey('made_up')).toBeNull()
    expect(errorKey('unauthorized')).toBe('admin.backoffice.costs.errors.unauthorized')
    expect(errorKey('http_418')).toBe('admin.backoffice.costs.errors.http')
    expect(errorKey('something else')).toBe('admin.backoffice.costs.errors.check_failed')
    expect(errorKey(null)).toBeNull()
    expect(setupKey({ status: 'setup', error_code: 'missing_token' })).toBe('admin.backoffice.costs.setup.missing_token')
    expect(setupKey({ status: 'setup', reasons: ['balance_unknown'] })).toBe('admin.backoffice.costs.setup.balance_unknown')
    expect(setupKey({ status: 'setup', error_code: 'unauthorized' })).toBeNull()
    expect(setupKey({ status: 'ok', error_code: 'missing_token' })).toBeNull()
    expect(billingKey('prepaid')).toBe('admin.backoffice.costs.billing.prepaid')
    expect(billingKey('barter')).toBeNull()
    expect(purposeKey('openai')).toBe('admin.backoffice.costs.providers.openai')
    expect(purposeKey('acme')).toBeNull()
    expect(thresholdKey('monthly_budget')).toBe('admin.backoffice.costs.thresholds.monthly_budget')
    expect(thresholdKey('__proto__')).toBeNull()
    expect(unitKey('USD')).toBeNull()
    expect(unitKey('sms')).toBe('admin.backoffice.costs.units.sms')
    expect(periodKey('24h')).toBe('admin.backoffice.costs.periods.24h')
    expect(topUpKey('prepaid')).toBe('admin.backoffice.costs.links.top_up')
    expect(topUpKey('postpaid')).toBe('admin.backoffice.costs.links.payment')
    expect(topUpKey('free_quota')).toBe('admin.backoffice.costs.links.upgrade')
  })
})

describe('costs numbers', () => {
  it('writes dollars as currency and counts as numbers', () => {
    expect(formatAmount(12.5, 'USD', 'en')).toBe('$12.50')
    expect(formatAmount(1234.5, 'USD', 'en')).toBe('$1,235')
    expect(formatAmount(15000, 'sms', 'en')).toBe('15,000')
    expect(formatAmount(null, 'USD', 'en')).toBeNull()
    expect(formatAmount('abc', 'USD', 'en')).toBeNull()
    expect(formatRunway(3.46)).toBe('3.5')
    expect(formatRunway(28.7)).toBe('29')
    expect(formatRunway(null)).toBeNull()
  })

  it('colours the quota bar by the vendor\'s own thresholds and clamps it', () => {
    expect(quotaBar({ percent: 50 })).toEqual({ percent: 50, raw: 50, color: 'success' })
    expect(quotaBar({ percent: 85 }).color).toBe('warning')
    expect(quotaBar({ percent: 96 }).color).toBe('error')
    expect(quotaBar({ percent: 85 }, { quota_low_percent: 90, quota_critical_percent: 99 }).color).toBe('success')
    expect(quotaBar({ percent: 130 })).toEqual({ percent: 100, raw: 130, color: 'error' })
    expect(quotaBar({ percent: null })).toBeNull()
  })

  it('totals dollars and lists other currencies beside them', () => {
    const headline = kpis({ kpis: { spend_mtd_usd: 126.4, spend_forecast_usd: 310, spend_other_currencies: { ILS: 40 }, attention: 2, critical: 1, monitored: 7, checked_at: '2026-11-01T10:00:00Z' } }, 'en')
    expect(headline.spend).toBe('$126')
    expect(headline.forecast).toBe('$310')
    expect(headline.other).toEqual(['₪40.00'])
    expect(headline.attention).toBe(2)
    expect(headline.checkedAt).toBe('2026-11-01T10:00:00Z')
    expect(kpis(null, 'en').attention).toBe(0)
  })

  it('badges the tab with the count, red when anything is critical, capped', () => {
    expect(badge({ attention: 0 })).toEqual({ value: null, color: 'warning' })
    expect(badge({ attention: 2, critical: 0 })).toEqual({ value: 2, color: 'warning' })
    expect(badge({ attention: 2, critical: 1 })).toEqual({ value: 2, color: 'error' })
    expect(badge({ attention: 150, critical: 1 }).value).toBe('99+')
    expect(badge(undefined).value).toBeNull()
  })

  it('lets only https links out of the console', () => {
    expect(safeLink('https://platform.openai.com/usage')).toBe('https://platform.openai.com/usage')
    expect(safeLink('javascript:alert(1)')).toBeNull()
    expect(safeLink('http://example.test')).toBeNull()
    expect(safeLink(null)).toBeNull()
  })

  it('sends thresholds as numbers, an empty field as a reset, and nothing it does not know', () => {
    expect(thresholdPayload(['low_balance', 'critical_balance', 'monthly_budget', 'evil'], {
      low_balance: '25',
      critical_balance: '',
      monthly_budget: 'abc',
      evil: '1',
    })).toEqual({ low_balance: 25, critical_balance: null })
  })

  it('reads the wait out of a refresh the server turned away', () => {
    expect(retryAfterSeconds({ data: { retry_after: 42 } })).toBe(42)
    expect(retryAfterSeconds({ response: { headers: { get: () => '30' } } })).toBe(30)
    expect(retryAfterSeconds({}, 60)).toBe(60)
  })
})

describe('costs page wiring', () => {
  it('polls the page and the badge every five minutes', () => {
    expect(COSTS_POLL_INTERVAL).toBe(5 * 60 * 1000)
  })

  it('has a Costs tab for admins with a badge, and a critical banner on the overview', () => {
    const wrapper = readFileSync(resolve(__dirname, '../../pages/admin.vue'), 'utf8')
    expect(wrapper).toMatch(/to: '\/admin\/costs',[\s\S]*?requires: 'admin',[\s\S]*?badge: costs\.value\.value/)
    expect(wrapper).toMatch(/useBackofficeCostsSummary\(\{\s*enabled: isAdmin,/)

    const overview = readFileSync(resolve(__dirname, '../../pages/admin/index.vue'), 'utf8')
    expect(overview).toContain('data-testid="overview-costs-critical"')

    const page = readFileSync(resolve(__dirname, '../../pages/admin/costs.vue'), 'utf8')
    expect(page).toMatch(/definePageMeta\(\{\s*middleware: 'admin',/)
  })

  it('has words for every status, billing model, reason, error, setup step, provider, link and threshold in both languages', () => {
    const keys = [
      ...COST_STATUSES.map(statusKey),
      ...['prepaid', 'postpaid', 'quota', 'free_quota', 'subscription'].map(billingKey),
      ...['exhausted', 'balance_below_critical', 'balance_below_low', 'runway_critical', 'runway_low', 'quota_critical', 'quota_low',
        'budget_exceeded', 'forecast_over_budget', 'balance_unknown', 'sending_disabled', 'account_shutdown', 'account_probation', 'sandbox',
        'quality_red', 'sending_blocked', 'sending_limited', 'payment_issue', 'quota_exceeded', 'events_dropped'].map(reasonKey),
      ...['unauthorized', 'forbidden', 'not_found', 'rate_limited', 'provider_unavailable', 'connection_failed', 'no_response',
        'invalid_response', 'check_failed', 'http_500'].map(errorKey),
      ...['missing_token', 'missing_waba_id', 'missing_permission', 'iam_permission_missing', 'cost_explorer_not_enabled',
        'aws_credentials_missing', 'invalid_account_sid'].map(code => setupKey({ status: 'setup', error_code: code })),
      setupKey({ status: 'setup', reasons: ['balance_unknown'] }),
      ...['openai', 'aws', 'aws_ses', 'micropay', 'meta_whatsapp', 'ipinfo', 'unsplash', 'sentry', 'google_cloud', 'twilio', 'green_api', 'postmark', 'mailgun'].map(purposeKey),
      ...LINK_KINDS.map(kind => `admin.backoffice.costs.links.${kind}`),
      ...['prepaid', 'postpaid', 'quota', 'free_quota', 'subscription'].map(topUpKey),
      ...['low_balance', 'critical_balance', 'runway_low_days', 'runway_critical_days', 'quota_low_percent', 'quota_critical_percent', 'monthly_budget'].map(thresholdKey),
      ...['sms', 'requests', 'emails', 'recipients', 'errors', 'events'].map(unitKey),
      ...['24h', 'hour', 'month'].map(periodKey),
      'admin.backoffice.nav.costs',
      'admin.backoffice.abuse_alerts.type_costs_provider',
    ]

    for (const key of keys) {
      expect(key, 'a key the page can produce').toBeTruthy()
      expect(typeof lookup(he, key as string), `he: ${key}`).toBe('string')
      expect(typeof lookup(en, key as string), `en: ${key}`).toBe('string')
    }
  })
})
