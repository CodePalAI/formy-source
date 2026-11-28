import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createI18n } from 'vue-i18n'

import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'
import {
  CONTRACT_FEATURES,
  CONTRACT_MONEY_FIELDS,
  CUSTOMER_STATUSES,
  DOCUMENT_KINDS,
  ENTERPRISE_SECTIONS,
  HOURS_CATEGORIES,
  HOURS_DEDUCT,
  HOURS_FREE_CATEGORIES,
  HOURS_STATUSES,
  HOURS_TRANSITIONS,
  PERSON_ROLES,
  QUOTA_KEYS,
  activityKey,
  alertMessage,
  billingChanges,
  billingDraft,
  changedFields,
  contractDay,
  contractLastDay,
  contractStanding,
  contractState,
  contractTotal,
  csvText,
  date,
  defaultDeductFor,
  documentFilename,
  entitlementsChanges,
  entitlementsDraft,
  isContractSection,
  isHalfHourStep,
  isStepUpRefusal,
  lastMoment,
  meterWidth,
  needsMoneyStepUp,
  nextHoursStatuses,
  phaseColor,
  poolNoteKey,
  reportFilename,
  reportState,
  reportStateColor,
  reportYears,
  sectionFromParam,
  sectionLink,
  sectionPath,
  seriesDays,
  seriesSummary,
  shareOf,
  shekelsToAgorot,
  showsDaysLeft,
  withContractQuery,
} from '../../lib/backoffice/enterprise.js'

/**
 * The enterprise console and the customer meters lean on these helpers for
 * every number a customer is billed on and every move the API allows. The
 * PHP constants are read directly so that the client mirrors cannot drift
 * from the server they claim to mirror.
 */
const api = (path: string) => readFileSync(resolve(__dirname, '../../../api', path), 'utf-8')

const LIFECYCLE = api('app/Service/Enterprise/EnterpriseContractLifecycle.php')
const HOURS_BANK = api('app/Service/Enterprise/EnterpriseHoursBank.php')
const CONTRACT_MODEL = api('app/Models/Enterprise/EnterpriseContract.php')
const HOURS_MODEL = api('app/Models/Enterprise/EnterpriseHoursEntry.php')
const DOCUMENT_MODEL = api('app/Models/Enterprise/EnterpriseContractDocument.php')
const CONFIG = api('config/enterprise.php')
// Every controller in the folder, so a new one cannot ship unlabelled actions.
const CONTROLLER_DIR = 'app/Http/Controllers/Admin/Backoffice/Enterprise'
const CONTROLLERS = readdirSync(resolve(__dirname, '../../../api', CONTROLLER_DIR))
  .filter((file) => file.endsWith('.php'))
  .map((file) => api(`${CONTROLLER_DIR}/${file}`))

function phpList(source: string, constant: string): string[] {
  const block = source.split(`const ${constant} = [`)[1]?.split('];')[0] ?? ''
  return [...block.matchAll(/'([a-z_]+)'/g)].map((match) => match[1])
}

function hasKey(messages: Record<string, unknown>, key: string): boolean {
  let node: unknown = messages
  for (const part of key.split('.')) {
    if (!node || typeof node !== 'object' || !(part in (node as Record<string, unknown>))) return false
    node = (node as Record<string, unknown>)[part]
  }
  return typeof node === 'string' && node.length > 0
}

function expectKeys(keys: string[]) {
  for (const key of keys) {
    expect(hasKey(he, key), `he: ${key}`).toBe(true)
    expect(hasKey(en, key), `en: ${key}`).toBe(true)
  }
}

function translator(locale: 'en' | 'he') {
  const i18n = createI18n({ legacy: false, locale, messages: { en, he } })
  return (key: string, params: Record<string, unknown> = {}, plural?: number) => (
    plural === undefined ? i18n.global.t(key, params) : i18n.global.t(key, params, plural)
  )
}

describe('enterprise sections', () => {
  it('round-trips every section through its URL segment', () => {
    for (const section of ENTERPRISE_SECTIONS) {
      const path = sectionPath('btl', section.key)
      const segment = path.split('/admin/enterprise/btl')[1].replace(/^\//, '')
      expect(sectionFromParam(segment || undefined)).toBe(section.key)
    }
  })

  it('falls back to the overview for unknown or missing segments', () => {
    expect(sectionFromParam(undefined)).toBe('overview')
    expect(sectionFromParam('nope')).toBe('overview')
    expect(sectionFromParam(['ai', 'extra'])).toBe('ai')
    expect(sectionPath('btl', 'overview')).toBe('/admin/enterprise/btl')
  })

  it('labels every section in both locales', () => {
    expectKeys(ENTERPRISE_SECTIONS.map((section) => `admin.backoffice.enterprise.sections.${section.key}`))
  })
})

describe('contract history', () => {
  it('keeps another contract open only in the sections that show one contract', () => {
    expect(ENTERPRISE_SECTIONS.filter((section) => isContractSection(section.key)).map((section) => section.key))
      .toEqual(['contract', 'entitlements', 'ai', 'messaging', 'hours', 'alerts', 'reports', 'profit'])
    expect(sectionLink('btl', 'ai', 7)).toBe('/admin/enterprise/btl/ai?contract=7')
    expect(sectionLink('btl', 'reports', 7)).toBe('/admin/enterprise/btl/reports?contract=7')
    // The customer as it is now: workspaces, Studio, responses, notes and the overview.
    expect(sectionLink('btl', 'workspaces', 7)).toBe('/admin/enterprise/btl/workspaces')
    expect(sectionLink('btl', 'overview', 7)).toBe('/admin/enterprise/btl')
    expect(sectionLink('btl', 'ai', null)).toBe('/admin/enterprise/btl/ai')
    expect(isContractSection('nope')).toBe(false)
  })

  it('opens a contract by query, and the current one with none', () => {
    expect(withContractQuery({ contract: '3', tab: 'x' }, 7, 9)).toEqual({ contract: '7', tab: 'x' })
    expect(withContractQuery({ contract: '3', tab: 'x' }, 9, 9)).toEqual({ tab: 'x' })
    expect(withContractQuery({ contract: '3' }, null, 9)).toEqual({})
    expect(withContractQuery(undefined, 7, 9)).toEqual({ contract: '7' })
  })

  it('tells a past contract from the next one', () => {
    expect(contractStanding({ id: 9, phase: 'active' }, 9)).toBe('current')
    // A term with no successor stays the current one, whatever its phase.
    expect(contractStanding({ id: 9, phase: 'export_only' }, 9)).toBe('current')
    expect(contractStanding({ id: 9, phase: 'closed' }, null)).toBe('current')
    expect(contractStanding({ id: 10, phase: 'draft' }, 9)).toBe('upcoming')
    expect(contractStanding({ id: 10, phase: 'scheduled' }, 9)).toBe('upcoming')
    for (const phase of ['grace', 'export_only', 'closed']) {
      expect(contractStanding({ id: 8, phase }, 9)).toBe('past')
    }
    expect(contractStanding(null, 9)).toBeNull()
  })

  it('reads a cancelled contract as cancelled, where the API reports it closed', () => {
    expect(contractState({ status: 'cancelled', phase: 'closed' })).toBe('cancelled')
    // A term that ran out is still just closed.
    expect(contractState({ status: 'active', phase: 'closed' })).toBe('closed')
    expect(contractState({ status: 'active', phase: 'grace' })).toBe('grace')
    expect(contractState({ status: 'draft', phase: 'draft' })).toBe('draft')
    expect(contractState(null)).toBeNull()
    expect(phaseColor('cancelled')).toBe('neutral')
  })

  it('counts the days to the end only while the term is still ahead', () => {
    expect(showsDaysLeft({ status: 'active', phase: 'active', days_left: 120 })).toBe(true)
    expect(showsDaysLeft({ status: 'active', phase: 'active', days_left: 0 })).toBe(true)
    expect(showsDaysLeft({ status: 'active', phase: 'scheduled', days_left: 400 })).toBe(true)
    // The API keeps counting to the original end after a cancel, and past the end it goes negative.
    expect(showsDaysLeft({ status: 'cancelled', phase: 'closed', days_left: 300 })).toBe(false)
    expect(showsDaysLeft({ status: 'active', phase: 'grace', days_left: -3 })).toBe(false)
    expect(showsDaysLeft({ status: 'active', phase: 'export_only', days_left: -20 })).toBe(false)
    expect(showsDaysLeft({ status: 'draft', phase: 'draft', days_left: null })).toBe(false)
    expect(showsDaysLeft(null)).toBe(false)
    // Whatever the phase says, a missing or negative count never shows as days left.
    expect(showsDaysLeft({ status: 'active', phase: 'active', days_left: -1 })).toBe(false)
    expect(showsDaysLeft({ status: 'active', phase: 'active', days_left: null })).toBe(false)
  })

  it('says why a closed pool takes no pack, adjustment or pause', () => {
    expect(poolNoteKey({ id: 9, phase: 'active', pool_open: true }, 9)).toBeNull()
    expect(poolNoteKey({ id: 9, phase: 'active' }, 9)).toBeNull()
    expect(poolNoteKey({ id: 10, phase: 'draft', pool_open: false }, 9))
      .toBe('admin.backoffice.enterprise.history.pool_not_started')
    expect(poolNoteKey({ id: 8, phase: 'closed', pool_open: false }, 9))
      .toBe('admin.backoffice.enterprise.history.pool_closed')
    // The current contract has nothing newer to send staff to.
    expect(poolNoteKey({ id: 9, status: 'cancelled', phase: 'closed', pool_open: false }, 9))
      .toBe('admin.backoffice.enterprise.history.pool_closed_current')
    expect(poolNoteKey(null, 9)).toBeNull()
  })

  it('words a cancelled contract in both locales', () => {
    expectKeys([
      'admin.backoffice.enterprise.phase.cancelled',
      'admin.backoffice.enterprise.header.cancelled_on',
      'admin.backoffice.enterprise.header.customer_badge',
      'admin.backoffice.enterprise.header.contract_badge',
      'admin.backoffice.enterprise.overview.state_cancelled',
      'admin.backoffice.enterprise.overview.state_grace',
      'admin.backoffice.enterprise.overview.state_export',
      'admin.backoffice.enterprise.overview.state_closed',
      'admin.backoffice.enterprise.contract.create_after_cancel',
      'admin.backoffice.enterprise.contract.cancelled_line',
      'admin.backoffice.enterprise.contract.term_locked',
      'admin.backoffice.enterprise.contract.cancel_description',
      'admin.backoffice.enterprise.history.pool_closed_current',
      'admin.backoffice.enterprise.history.pool_not_started',
    ])
    const he = translator('he')
    expect(he('admin.backoffice.enterprise.header.contract_badge', { state: he('admin.backoffice.enterprise.phase.cancelled') }))
      .toBe('חוזה: בוטל')
    expect(translator('en')('admin.backoffice.enterprise.header.customer_badge', { status: 'Active' }))
      .toBe('Customer: Active')
  })

  it('words the switcher and the banners in both locales', () => {
    expectKeys([
      'admin.backoffice.enterprise.history.switcher',
      'admin.backoffice.enterprise.history.option',
      'admin.backoffice.enterprise.history.option_undated',
      'admin.backoffice.enterprise.history.viewing_past',
      'admin.backoffice.enterprise.history.viewing_past_help',
      'admin.backoffice.enterprise.history.viewing_upcoming',
      'admin.backoffice.enterprise.history.viewing_upcoming_help',
      'admin.backoffice.enterprise.history.pool_closed',
      'admin.backoffice.enterprise.contract.back_to_current',
      'admin.backoffice.enterprise.forecast.year_total',
    ])
    const he = translator('he')
    expect(he('admin.backoffice.enterprise.history.option', { quote: '2026-001', phase: 'הסתיים', range: 'א עד ב' }))
      .toBe('2026-001 · הסתיים · א עד ב')
    expect(translator('en')('admin.backoffice.enterprise.history.viewing_past', { quote: '2026-001' }))
      .toBe('Showing a past contract: 2026-001')
  })
})

describe('server contracts', () => {
  it('asks for a money step-up on exactly the fields the API guards', () => {
    expect([...CONTRACT_MONEY_FIELDS].sort()).toEqual(phpList(LIFECYCLE, 'MONEY_FIELDS').sort())
  })

  it('locks on a cancelled contract exactly the term fields the API refuses', () => {
    // EnterpriseContractPanel disables these six inputs; a new term field on the server needs a lock there too.
    expect(phpList(LIFECYCLE, 'TERM_FIELDS').sort())
      .toEqual(['auto_renew', 'ends_at', 'export_days', 'grace_days', 'renewal_notice_days', 'starts_at'])
  })

  it('offers only the hours moves the API accepts', () => {
    const server = HOURS_BANK.split('const TRANSITIONS = [')[1].split('];')[0]
    for (const status of HOURS_STATUSES) {
      const line = server.split('\n').find((row) => row.includes(`STATUS_${status.toUpperCase()} =>`)) ?? ''
      const allowed = [...line.split('=>')[1].matchAll(/STATUS_([A-Z_]+)/g)].map((match) => match[1].toLowerCase())
      // A done entry may be saved again to correct its hours; that is an edit, not a move.
      expect(nextHoursStatuses(status), status).toEqual(allowed.filter((next) => next !== status))
    }
    expect(nextHoursStatuses('unknown')).toEqual([])
    expect(nextHoursStatuses('in_progress', 0.5)).toEqual(['done'])
    expect(Object.keys(HOURS_TRANSITIONS).sort()).toEqual([...HOURS_STATUSES].sort())
  })

  it('mirrors the model constants', () => {
    expect([...CONTRACT_FEATURES]).toEqual(phpList(CONTRACT_MODEL, 'FEATURES'))
    expect([...HOURS_CATEGORIES]).toEqual(phpList(HOURS_MODEL, 'CATEGORIES'))
    expect([...HOURS_FREE_CATEGORIES].sort()).toEqual(phpList(HOURS_MODEL, 'FREE_CATEGORIES').sort())
    expect([...DOCUMENT_KINDS]).toEqual(phpList(DOCUMENT_MODEL, 'KINDS'))
    expect([...HOURS_DEDUCT]).toEqual(['bank', 'overage', 'none', 'support'])
    expect(HOURS_MODEL).toContain("DEDUCT_FROM = [self::DEDUCT_BANK, self::DEDUCT_OVERAGE, self::DEDUCT_NONE, self::DEDUCT_SUPPORT]")
  })

  it('labels every audited admin action', () => {
    const statics = CONTROLLERS.flatMap((source) => [...source.matchAll(/audit\(\s*'(enterprise\.[a-z_]+\.[a-z_]+)'/g)].map((match) => match[1]))
    const dynamic = [
      ...['pack', 'adjustment'].map((kind) => `enterprise.grant.${kind}`),
      ...HOURS_STATUSES.map((status) => `enterprise.hours.${status}`),
    ]
    expect(statics.length).toBeGreaterThan(20)
    expectKeys([...new Set([...statics, ...dynamic])].map((action) => `admin.backoffice.enterprise.activity.${activityKey(action)}`))
  })

  it('labels every AI weight the config defines', () => {
    const block = CONFIG.split("'ai_weights' => [")[1].split('],')[0]
    const weights = [...block.matchAll(/'([a-z_]+)' =>/g)].map((match) => match[1])
    expect(weights).toContain('studio_generate_first')
    expectKeys(weights.map((key) => `admin.backoffice.enterprise.weights.${key}`))
  })

  it('labels every constant the console renders', () => {
    expectKeys([
      ...CONTRACT_FEATURES.flatMap((key) => [`admin.backoffice.enterprise.features.${key}`, `admin.backoffice.enterprise.features.${key}_help`]),
      ...QUOTA_KEYS.map((key) => `admin.backoffice.enterprise.quotas.${key}`),
      ...HOURS_CATEGORIES.map((key) => `admin.backoffice.enterprise.hours.category.${key}`),
      ...HOURS_STATUSES.map((key) => `admin.backoffice.enterprise.hours.status.${key}`),
      ...HOURS_DEDUCT.map((key) => `admin.backoffice.enterprise.hours.deduct.${key}`),
      ...DOCUMENT_KINDS.map((key) => `admin.backoffice.enterprise.documents.kind.${key}`),
      ...PERSON_ROLES.map((key) => `admin.backoffice.enterprise.people.role.${key}`),
      ...CUSTOMER_STATUSES.map((key) => `admin.backoffice.enterprise.customer_status.${key}`),
      ...['draft', 'scheduled', 'active', 'grace', 'export_only', 'closed', 'cancelled'].map((key) => `admin.backoffice.enterprise.phase.${key}`),
    ])
  })
})

describe('hours bank rules', () => {
  it('separates support allowance from free initial work and explicitly scoped additional work', () => {
    for (const category of HOURS_CATEGORIES) {
      expect(defaultDeductFor(category)).toBe(HOURS_FREE_CATEGORIES.includes(category) || category === 'support' ? 'none' : 'bank')
    }
    expect(defaultDeductFor('support', 12)).toBe('support')
    expect(defaultDeductFor('support', 0)).toBe('support')
    expect(defaultDeductFor('additional_training', 12)).toBe('bank')
    expect(defaultDeductFor('additional_onboarding', 12)).toBe('bank')
  })

  it('accepts only half-hour steps', () => {
    expect(isHalfHourStep('1.5')).toBe(true)
    expect(isHalfHourStep(2)).toBe(true)
    expect(isHalfHourStep('')).toBe(true)
    expect(isHalfHourStep('0.25')).toBe(false)
    expect(isHalfHourStep('-1')).toBe(false)
    expect(isHalfHourStep('abc')).toBe(false)
  })
})

describe('money', () => {
  it('prices the BTL quote: ₪8,400 plus 18% VAT is ₪9,912', () => {
    const price = shekelsToAgorot('8,400')
    expect(price).toBe(840_000)
    expect(contractTotal(price, 1800)).toBe(991_200)
  })

  it('reads typed shekels and rejects text', () => {
    expect(shekelsToAgorot('₪ 1,000.50')).toBe(100_050)
    expect(shekelsToAgorot('')).toBeNull()
    expect(shekelsToAgorot('many')).toBeNull()
  })

  it('needs a step-up for money changes on a live contract only', () => {
    expect(needsMoneyStepUp({ status: 'draft' }, { price_agorot: 1 })).toBe(false)
    expect(needsMoneyStepUp({ status: 'active' }, { price_agorot: 1 })).toBe(true)
    expect(needsMoneyStepUp({ status: 'active' }, { po_number: 'PO-1' })).toBe(false)
    expect(needsMoneyStepUp(null, { price_agorot: 1 })).toBe(false)
  })

  it('spots a step-up refusal from either error shape', () => {
    expect(isStepUpRefusal({ response: { _data: { code: 'step_up_required' } } })).toBe(true)
    expect(isStepUpRefusal({ data: { code: 'step_up_required' } })).toBe(true)
    expect(isStepUpRefusal({ data: { code: 'other' } })).toBe(false)
    expect(isStepUpRefusal(undefined)).toBe(false)
  })
})

const btl = {
  status: 'active',
  quote_number: '2026-001',
  po_number: null,
  invoice_number: null,
  payment_terms: 'net_30',
  invoiced_at: null,
  paid_at: null,
  price_agorot: 1_000_000,
  vat_bp: 1800,
  starts_at: '2026-10-21T00:00:00+03:00',
  ends_at: '2027-10-21T00:00:00+03:00',
  renewal_notice_days: 60,
  grace_days: 14,
  export_days: 30,
  auto_renew: false,
  notes: null,
  tier: 'enterprise',
  features: { document_studio: true, sms: true, whatsapp: true, activity_log: true },
  quotas: { ai_units: 5000, messages: 6000, responses_per_month: 10000, hours: 20 },
  ai_weights: { studio_chat: 1, studio_generate_first: 3 },
  ai_overage_policy: 'pause',
  ai_pack_units: 1000,
  ai_pack_price_agorot: 100_000,
  hour_rate_agorot: 35_000,
  auto_link_new_workspaces: true,
}

describe('contract forms', () => {
  it('sends nothing for an untouched billing form', () => {
    expect(billingChanges(btl, billingDraft(btl))).toEqual({})
  })

  it('sends only what changed, with money as agorot', () => {
    const draft = { ...billingDraft(btl), po_number: 'PO-77', price: '12000' }
    expect(billingChanges(btl, draft)).toEqual({ po_number: 'PO-77', price_agorot: 1_200_000 })
  })

  it('keeps fields the API cannot blank when they are emptied', () => {
    const draft = { ...billingDraft(btl), price: '', grace_days: '' }
    expect(billingChanges(btl, draft)).toEqual({})
  })

  it('sends nothing for untouched entitlements', () => {
    expect(entitlementsChanges(btl, entitlementsDraft(btl))).toEqual({})
  })

  it('sends a blank quota as unlimited and a changed weight whole', () => {
    const draft = entitlementsDraft(btl)
    draft.quotas.messages = ''
    draft.ai_weights.studio_chat = '2'
    const changes = entitlementsChanges(btl, draft)
    expect(changes.quotas).toEqual({ ai_units: 5000, messages: null, responses_per_month: 10000, hours: 20 })
    expect(changes.ai_weights).toEqual({ studio_chat: 2, studio_generate_first: 3 })
    expect(Object.keys(changes).sort()).toEqual(['ai_weights', 'quotas'])
  })

  it('compares nested values regardless of key order', () => {
    expect(changedFields({ a: { x: 1, y: 2 } }, { a: { y: 2, x: 1 } })).toEqual({})
    expect(changedFields({ a: null }, { a: '' })).toEqual({})
  })
})

describe('display helpers', () => {
  it('shows the last day of a period whose end is exclusive', () => {
    expect(date(lastMoment('2027-10-21T00:00:00+03:00'), 'en', { dateStyle: 'short' })).toBe('20/10/2027')
    expect(lastMoment(null)).toBeNull()
    expect(lastMoment('not a date')).toBeNull()
  })

  it('clamps the meter fill to the bar', () => {
    expect(meterWidth(130)).toBe('100%')
    expect(meterWidth(-4)).toBe('0%')
    expect(meterWidth(null)).toBe('0%')
    expect(meterWidth(42.5)).toBe('42.5%')
  })

  it('shares rows of a breakdown out of their total', () => {
    const rows = [{ units: 3 }, { units: 1 }, { units: -2 }]
    expect(shareOf(3, rows)).toBe(75)
    expect(shareOf(0, [])).toBe(0)
  })

  it('strips the BOM from a fetched CSV', () => {
    expect(csvText('\uFEFFa,b')).toBe('a,b')
    expect(csvText(null)).toBe('')
  })

  it('reads contract days in UTC, where the term and its periods are cut', () => {
    // Read in Israel, the exclusive end of February shows 1 March.
    expect(date(lastMoment('2027-03-01T00:00:00+00:00'), 'en', { dateStyle: 'short' })).toBe('01/03/2027')
    expect(contractLastDay('2027-03-01T00:00:00+00:00', 'en', { dateStyle: 'short' })).toBe('28/02/2027')
    expect(contractDay('2026-11-01T00:00:00+00:00', 'en', { dateStyle: 'short' })).toBe('01/11/2026')
    expect(contractDay(null)).toBe('—')
    expect(contractLastDay(null)).toBe('—')
  })

  it('names a downloaded document with its extension once', () => {
    expect(documentFilename({ title: 'PO 2026', mime: 'application/pdf' })).toBe('PO 2026.pdf')
    expect(documentFilename({ title: 'quote.pdf', mime: 'application/pdf' })).toBe('quote.pdf')
    expect(documentFilename({ title: 'a/b', mime: 'text/csv' })).toBe('a b')
  })
})

describe('quarterly reports', () => {
  const row = (overrides: Record<string, unknown> = {}) => ({
    year: 1,
    quarter: 1,
    period_start: '2026-11-01T00:00:00+00:00',
    period_end: '2027-02-01T00:00:00+00:00',
    closed: true,
    report: null,
    ...overrides,
  })

  it('says where each quarter stands', () => {
    expect(reportState(row({ closed: false }))).toBe('open')
    expect(reportState(row())).toBe('missing')
    expect(reportState(row({ report: { status: 'pending' } }))).toBe('pending')
    expect(reportState(row({ report: { status: 'ready' } }))).toBe('ready')
    expect(reportState(row({ report: { status: 'failed' } }))).toBe('failed')
    expect(['open', 'missing', 'pending', 'ready', 'failed'].map(reportStateColor))
      .toEqual(['neutral', 'warning', 'neutral', 'success', 'error'])
  })

  it('groups the quarters by contract year, each year with its span', () => {
    const years = reportYears([
      row(),
      row({ quarter: 2, period_start: '2027-02-01T00:00:00+00:00', period_end: '2027-05-01T00:00:00+00:00' }),
      row({ year: 2, quarter: 1, period_start: '2027-11-01T00:00:00+00:00', period_end: '2028-02-01T00:00:00+00:00' }),
    ])

    expect(years.map((year) => [year.year, year.start, year.end, year.quarters.length])).toEqual([
      [1, '2026-11-01T00:00:00+00:00', '2027-05-01T00:00:00+00:00', 2],
      [2, '2027-11-01T00:00:00+00:00', '2028-02-01T00:00:00+00:00', 1],
    ])
    expect(reportYears(undefined)).toEqual([])
  })

  it('names a download as the API does, by the quarter\'s first day in UTC', () => {
    const service = api('app/Service/Enterprise/EnterpriseQuarterlyReports.php')
    expect(service).toContain("'formy-usage-report-%s-y%d-q%d.%s'")

    const report = { contract_year: 1, quarter: 2, period_start: '2027-02-01T00:00:00+00:00' }
    expect(reportFilename(report, 'pdf')).toBe('formy-usage-report-2027-02-01-y1-q2.pdf')
    expect(reportFilename(report, 'xlsx')).toBe('formy-usage-report-2027-02-01-y1-q2.xlsx')
  })

  it('labels every state and format in both locales', () => {
    expectKeys([
      ...['open', 'missing', 'pending', 'ready', 'failed'].map((state) => `admin.backoffice.enterprise.reports.state.${state}`),
      ...['pdf', 'xlsx'].map((format) => `admin.backoffice.enterprise.reports.format.${format}`),
      ...['pdf', 'xlsx'].map((format) => `enterprise.usage.report_format.${format}`),
    ])
  })

  it('counts the recipients a report went to', () => {
    expect(translator('he')('admin.backoffice.enterprise.reports.sent_ok', { count: 3 }, 3)).toBe('נשלח ל־3 נמענים')
    expect(translator('en')('admin.backoffice.enterprise.reports.sent_ok', { count: 1 }, 1)).toBe('Sent to 1 recipient')
    expect(translator('en')('admin.backoffice.enterprise.reports.sent_ok', { count: 0 }, 0)).toBe('Sent to nobody')
  })
})

describe('alert messages', () => {
  const tHe = translator('he')
  const tEn = translator('en')
  const render = (t: ReturnType<typeof translator>, alert: Record<string, unknown>, locale: string) => {
    const message = alertMessage(alert, locale)
    return message.plural === undefined ? t(message.key, message.params) : t(message.key, message.params, message.plural)
  }

  it('describes usage, responses and renewal alerts in both locales', () => {
    expect(render(tHe, { metric: 'ai_units', threshold: 80, payload: { percent: 80 } }, 'he')).toContain('80%')
    expect(render(tEn, { metric: 'messages', threshold: 100, payload: { percent: 100 } }, 'en')).toBe('100% of the messages used')
    expect(render(tEn, { metric: 'responses', threshold: 10000, payload: { count: 10450, threshold: 10000 } }, 'en'))
      .toBe('10,450 responses this month; the threshold is 10,000')
    expect(render(tEn, { metric: 'renewal', threshold: 60, payload: { days: 60 } }, 'en')).toBe('The contract ends in 60 days')
    expect(render(tEn, { metric: 'renewal', threshold: 1, payload: { days: 1 } }, 'en')).toBe('The contract ends in 1 day')
    expect(render(tHe, { metric: 'renewal', threshold: 0, payload: { days: 0 } }, 'he')).toBe('החוזה הסתיים')
  })

  it('reads the activity key off an audit action', () => {
    expect(activityKey('enterprise.hours.in_progress')).toBe('hours_in_progress')
    expect(activityKey('enterprise.grant.pack')).toBe('grant_pack')
  })
})

describe('usage series', () => {
  const running = {
    first_day: '2026-11-01',
    today: 2,
    used: [3, 3, 8, null, null],
    limit: [5000, 5000, 6000, 6000, 6000],
    projected: [null, null, 8, 12, 17],
  }

  it('dates each point from the first contract day, across a month end and a leap day', () => {
    expect(seriesDays(running)).toEqual(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05'])
    expect(seriesDays({ first_day: '2028-02-28', used: [0, 0, 0] })).toEqual(['2028-02-28', '2028-02-29', '2028-03-01'])
    expect(seriesDays(null)).toEqual([])
    expect(seriesDays({ first_day: 'soon', used: [0] })).toEqual([])
    expect(seriesDays({ first_day: '2026-11-01', used: [] })).toEqual([])
  })

  it('reads a running year as used by today and where the rate takes it', () => {
    expect(seriesSummary(running)).toEqual({
      state: 'running', day: '2026-11-03', lastDay: '2026-11-05', used: 8, limit: 6000, projected: 17,
    })
  })

  it('reads a closed year by its last day, with nothing projected', () => {
    expect(seriesSummary({ ...running, today: null, used: [3, 3, 8, 8, 9], projected: [null, null, null, null, null] })).toEqual({
      state: 'closed', day: '2026-11-05', lastDay: '2026-11-05', used: 9, limit: 6000, projected: null,
    })
  })

  it('reads a year that has not started by its first day', () => {
    expect(seriesSummary({ ...running, today: null, used: [null, null, null, null, null] })).toEqual({ state: 'upcoming', firstDay: '2026-11-01' })
    expect(seriesSummary(null)).toBeNull()
  })

  it('has the chart texts in both locales', () => {
    expectKeys(['title', 'description', 'used_ai_units', 'used_messages', 'limit', 'projected', 'aria', 'aria_closed', 'aria_upcoming', 'empty']
      .map((key) => `admin.backoffice.enterprise.chart.${key}`))
  })
})
