import { describe, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'

import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'
import { enterpriseNotices, noticeStorageKey } from '../../lib/enterprise/notices.js'

/**
 * What a covered workspace's members are told about their organisation's
 * contract, decided from the usage payload alone, and the words for it.
 */

function usage(overrides: Record<string, unknown> = {}) {
  return {
    contract: { id: 4, phase: 'active', period_start: '2026-11-01T00:00:00+02:00', period_end: '2027-11-01T00:00:00+02:00' },
    ai: { used: 10, limit: 5000, remaining: 4990, percent: 0.2, paused: false, paused_manually: false, level: 'ok' },
    messages: { used: 0, limit: 6000, remaining: 6000, percent: 0, paused: false, paused_manually: false, level: 'ok' },
    ...overrides,
  }
}

const keys = (value: unknown, options?: { subjects?: string[] }) => enterpriseNotices(value, options).map(notice => notice.key)

describe('enterpriseNotices', () => {
  it('says nothing without a contract, or while every meter is fine', () => {
    expect(enterpriseNotices(null)).toEqual([])
    expect(enterpriseNotices({})).toEqual([])
    expect(enterpriseNotices(usage())).toEqual([])
  })

  it('warns at 80% and at 100% for AI and messages, one notice each', () => {
    const notices = enterpriseNotices(usage({
      ai: { ...usage().ai, level: 'warn' },
      messages: { ...usage().messages, level: 'full' },
    }))

    expect(notices).toEqual([
      { key: 'ai_warn', subject: 'ai', tone: 'warning', dismissible: true },
      { key: 'messages_full', subject: 'messages', tone: 'warning', dismissible: true },
    ])
    expect(keys(usage({ ai: { ...usage().ai, level: 'full' } }))).toEqual(['ai_full'])
    expect(keys(usage({ messages: { ...usage().messages, level: 'warn' } }))).toEqual(['messages_warn'])
    // Staff can pause messaging too; for a member it reads as the cap.
    expect(keys(usage({ messages: { ...usage().messages, level: 'paused' } }))).toEqual(['messages_full'])
  })

  it('puts a pause Formy made before a pool that ran out', () => {
    const paused = enterpriseNotices(usage({ ai: { ...usage().ai, paused: true, paused_manually: true, level: 'paused' } }))
    expect(paused).toEqual([{ key: 'ai_paused_manually', subject: 'ai', tone: 'error', dismissible: true }])

    expect(keys(usage({ ai: { ...usage().ai, paused: true, level: 'paused' } }))).toEqual(['ai_paused'])
  })

  it('speaks only about the subjects a surface asks for', () => {
    const value = usage({
      ai: { ...usage().ai, level: 'warn' },
      messages: { ...usage().messages, level: 'warn' },
    })

    expect(keys(value, { subjects: ['contract', 'ai'] })).toEqual(['ai_warn'])
    expect(keys(value, { subjects: ['messages'] })).toEqual(['messages_warn'])
  })

  it('names the grace period beside the meters, which still count in it', () => {
    const value = usage({
      contract: { ...usage().contract, phase: 'grace' },
      ai: { ...usage().ai, level: 'warn' },
    })

    expect(enterpriseNotices(value)[0]).toEqual({ key: 'grace', subject: 'contract', tone: 'warning', dismissible: true })
    expect(keys(value)).toEqual(['grace', 'ai_warn'])
  })

  it('keeps the export window in sight and drops the meters once only export is left', () => {
    const value = usage({
      contract: { ...usage().contract, phase: 'export_only' },
      ai: { ...usage().ai, paused: true, level: 'paused' },
    })

    expect(enterpriseNotices(value)).toEqual([{ key: 'export_only', subject: 'contract', tone: 'error', dismissible: false }])
  })

  it('has nothing to say before the term or after the export window', () => {
    for (const phase of ['draft', 'scheduled', 'closed']) {
      expect(keys(usage({ contract: { ...usage().contract, phase }, ai: { ...usage().ai, level: 'full' } }))).toEqual([])
    }
  })
})

describe('noticeStorageKey', () => {
  const warn = { key: 'ai_warn', subject: 'ai' }

  it('remembers a dismissal for this contract year and this limit only', () => {
    const base = usage()
    const key = noticeStorageKey(base, warn)

    expect(key).toBe('formy:enterprise-notice:4:2026-11-01T00:00:00+02:00:ai_warn:5000')
    // A pack raises the limit, so the warning can come back.
    expect(noticeStorageKey(usage({ ai: { ...base.ai, limit: 6000 } }), warn)).not.toBe(key)
    // So does a new contract year.
    expect(noticeStorageKey(usage({ contract: { ...base.contract, period_start: '2027-11-01T00:00:00+02:00' } }), warn)).not.toBe(key)
  })

  it('ties a contract notice to the contract alone', () => {
    expect(noticeStorageKey(usage(), { key: 'grace', subject: 'contract' })).toBe('formy:enterprise-notice:4:2026-11-01T00:00:00+02:00:grace:')
  })
})

describe('customer enterprise copy', () => {
  const i18n = (locale: 'he' | 'en') => createI18n({
    legacy: false,
    locale,
    messages: { he, en } as never,
    missingWarn: false,
    fallbackWarn: false,
  }).global

  const NOTICE_KEYS = [
    'ended_title', 'grace_body', 'export_body',
    'ai_paused_manually_title', 'ai_paused_manually_body',
    'ai_paused_title', 'ai_paused_body',
    'ai_full_title', 'ai_full_body',
    'ai_warn_title', 'ai_warn_body', 'ai_warn_body_allow',
    'messages_full_title', 'messages_full_body',
    'messages_warn_title', 'messages_warn_body',
    'details', 'dismiss',
  ]

  it.each(['he', 'en'] as const)('has every notice in %s', (locale) => {
    const { te } = i18n(locale)
    for (const key of NOTICE_KEYS) expect(te(`enterprise.notice.${key}`), key).toBe(true)
  })

  it('counts one weighted AI unit and many in Hebrew', () => {
    const { t } = i18n('he')

    expect(t('ai_quota.contract.remaining', { remaining: '1', limit: '5,000' }, 1))
      .toBe('נותרה לארגון יחידת AI אחת מתוך 5,000 בשנת החוזה')
    expect(t('ai_quota.contract.remaining', { remaining: '3,766', limit: '5,000' }, 3766))
      .toBe('נותרו לארגון 3,766 יחידות AI מתוך 5,000 בשנת החוזה')
    expect(t('enterprise.breakdown.units', { units: '1' }, 1)).toBe('יחידה אחת')
    expect(t('enterprise.breakdown.units', { units: '40' }, 40)).toBe('40 יחידות')
    expect(t('enterprise.breakdown.requests', { count: '22' }, 22)).toBe('22 בקשות')
    expect(t('enterprise.usage.weights_units', { units: '3' }, 3)).toBe('3 יחידות AI')
    expect(t('enterprise.usage.weights_document', { units: '5', extra: '1', pages: '5' }))
      .toBe('5 יחידות AI, ועוד 1 לכל יחידת קריאה מתוכננת מעבר ל־5')
  })

  it('says the rest keeps working wherever AI stops', () => {
    const { t } = i18n('he')

    expect(t('enterprise.notice.ai_paused_body', { limit: '5,000' })).toContain('כל השאר ממשיך לעבוד')
    expect(t('enterprise.notice.ai_paused_manually_body')).toContain('כל השאר ממשיך לעבוד')
    expect(t('ai_quota.contract.exhausted_body', { limit: '5,000' })).toContain('כל השאר ממשיך לעבוד')
    expect(t('plan_limits.scenarios.enterprise_ai_quota.description')).toContain('כל השאר ממשיך לעבוד')
  })
})
