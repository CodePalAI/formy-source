import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { buildComparisonTable, seatCapacity } from '../../lib/billing/plan-comparison'
import { SIGNING_PARTICIPANT_SAVE_LIMIT } from '../../lib/billing/plan-marketing'
import { FALLBACK_PLAN_MATRIX, normalizeMatrix } from '../../lib/billing/plan-matrix'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const bundles = {
  he: JSON.parse(readFileSync(resolve(clientRoot, 'i18n/lang/he.json'), 'utf8')),
  en: JSON.parse(readFileSync(resolve(clientRoot, 'i18n/lang/en.json'), 'utf8')),
}

/** Resolves a key the way vue-i18n would, and fails on a missing one. */
const translator = (bundle: any) => (key: string, params: Record<string, unknown> = {}) => {
  const value = key.split('.').reduce<any>((node, part) => node?.[part], bundle)
  if (typeof value !== 'string') throw new Error(`missing key: ${key}`)
  return value.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`))
}
const t = translator(bundles.he)

const tiers = normalizeMatrix()
const byKey = Object.fromEntries(tiers.map(tier => [tier.key, tier])) as Record<string, any>
const seat = (FALLBACK_PLAN_MATRIX as any).extra_seat_price
const formatCount = (value: number) => Number(value).toLocaleString('en-US')
const formatPrice = (value: number) => `₪${formatCount(value)}`

const build = (yearly = true, customDomainsAvailable: boolean | null = true, locale: 'he' | 'en' = 'he', mcpAvailable = false) => buildComparisonTable({
  tiers,
  t: translator(bundles[locale]),
  formatCount,
  formatPrice,
  extraSeatPrice: seat,
  yearly,
  customDomainsAvailable,
  mcpAvailable,
})

const rowOf = (table: ReturnType<typeof build>, key: string) => table.groups.flatMap(group => group.rows).find(row => row.key === key)!
const cellOf = (table: ReturnType<typeof build>, row: string, tier: string) => rowOf(table, row).cells.find(cell => cell.tier === tier)!

describe('the comparison table is derived from the plan matrix', () => {
  const table = build()

  it('gives every row one cell per plan, in ladder order', () => {
    for (const group of table.groups) {
      expect(group.rows.length).toBeGreaterThan(0)
      for (const row of group.rows) {
        expect(row.cells.map(cell => cell.tier)).toEqual(tiers.map(tier => tier.key))
      }
    }
  })

  it('groups the table the way the product is used', () => {
    expect(table.groups.map(group => group.key)).toEqual(['quotas', 'team', 'signing', 'forms', 'branding', 'connect', 'support'])
  })

  it('pools the signed-document allowance on annual billing, except on Free', () => {
    const lite = byKey.lite.signedLimit
    expect(cellOf(build(true), 'signed', 'lite').text).toBe(t('pricing.compare.values.per_year', { count: formatCount(lite * 12) }))
    expect(cellOf(build(false), 'signed', 'lite').text).toBe(t('pricing.compare.values.per_month', { count: formatCount(lite) }))
    expect(cellOf(build(true), 'signed', 'free').text).toBe(t('pricing.compare.values.per_month', { count: formatCount(byKey.free.signedLimit) }))
    expect(cellOf(build(true), 'signed', 'enterprise').text).toBe(t('pricing.compare.values.no_quota'))
  })

  it('states unlimited forms, responses and contacts only where the matrix leaves them unmetered', () => {
    for (const key of ['forms', 'responses', 'contacts']) {
      for (const tier of tiers) {
        expect(cellOf(table, key, tier.key).text, `${key} on ${tier.key}`).toBe(t('pricing.compare.values.unlimited'))
      }
    }
  })

  it('quotes the participant save cap where the plan sets no ceiling, and the plan ceiling elsewhere', () => {
    expect(cellOf(table, 'participants', 'basic').text).toBe(formatCount(byKey.basic.maxSigningSteps))
    expect(cellOf(table, 'participants', 'pro').text).toBe(t('pricing.compare.values.up_to', { count: formatCount(SIGNING_PARTICIPANT_SAVE_LIMIT) }))
  })

  it('prices an extra member per cycle, and only where a plan can add one', () => {
    expect(cellOf(build(true), 'extra_seat', 'basic').text).toBe(t('pricing.compare.values.per_member', { price: formatPrice(seat.yearly) }))
    expect(cellOf(build(false), 'extra_seat', 'pro').text).toBe(t('pricing.compare.values.per_member', { price: formatPrice(seat.monthly) }))
    expect(cellOf(table, 'extra_seat', 'free')).toMatchObject({ kind: 'no', sr: t('pricing.compare.values.no_extra_members') })
    expect(cellOf(table, 'extra_seat', 'lite').kind).toBe('no')
    expect(cellOf(table, 'extra_seat', 'enterprise').kind).toBe('na')
  })

  it('marks a capability on the plan that unlocks it and every plan above', () => {
    const removeBranding = rowOf(table, 'remove_branding').cells.map(cell => cell.kind)
    expect(removeBranding).toEqual(tiers.map(tier => (tier.features.remove_branding ? 'yes' : 'no')))
    expect(rowOf(table, 'digital_signature').cells.every(cell => cell.kind === 'yes')).toBe(true)
  })

  it('marks the rows that read the same on every plan, and only those', () => {
    for (const key of ['forms', 'responses', 'contacts', 'digital_signature', 'share_embed_qr']) {
      expect(rowOf(table, key).same, key).toBe(true)
    }
    for (const key of ['signed', 'seats', 'extra_seat', 'participants', 'remove_branding', 'priority_support']) {
      expect(rowOf(table, key).same, key).toBe(false)
    }
  })

  it('sells batch fill on the plans that have bulk send, as a forms row', () => {
    expect(rowOf(table, 'batch_fill').cells.map(cell => cell.kind)).toEqual(tiers.map(tier => (tier.features.bulk_send ? 'yes' : 'no')))
    expect(table.groups.find(group => group.key === 'forms')!.rows.map(row => row.key)).toContain('batch_fill')
    expect(rowOf(table, 'batch_fill').label).toBe(t('pricing.plans.features.batch_fill'))
  })

  it('drops a capability no plan has instead of printing a column of dashes', () => {
    expect(tiers.some(tier => tier.features.sso)).toBe(false)
    expect(table.groups.flatMap(group => group.rows).some(row => row.key === 'sso')).toBe(false)
  })

  it('lists the Claude and ChatGPT connection on every plan, only where the installation serves it', () => {
    // No plan gates MCP (api/config/plans.php has no key for it); the
    // installation's switch is the only gate, so without it there is no row.
    expect(build().groups.flatMap(group => group.rows).some(row => row.key === 'ai_assistants')).toBe(false)
    const served = build(true, true, 'he', true)
    const row = rowOf(served, 'ai_assistants')
    expect(served.groups.find(group => group.key === 'connect')!.rows.map(entry => entry.key)).toContain('ai_assistants')
    expect(row.label).toBe('חיבור ל-Claude ול-ChatGPT')
    expect(row.cells.map(cell => cell.kind)).toEqual(tiers.map(() => 'yes'))
    expect(row.same).toBe(true)
    expect(rowOf(build(true, true, 'en', true), 'ai_assistants').label).toBe('Connection to Claude and ChatGPT')
  })

  it('reads file uploads and storage from the limits', () => {
    expect(cellOf(table, 'uploads', 'free').kind).toBe('no')
    expect(cellOf(table, 'uploads', 'lite').text).toBe(t('pricing.compare.values.up_to_mb', { count: formatCount(byKey.lite.uploadMb) }))
    expect(cellOf(table, 'storage', 'basic').text).toBe(`${formatCount(byKey.basic.storageMb / 1000)}GB`)
    expect(cellOf(table, 'storage', 'free').text).toBe(`${formatCount(byKey.free.storageMb)}MB`)
    expect(cellOf(table, 'storage', 'enterprise').text).toBe(t('pricing.compare.values.unlimited'))
  })
})

describe('the comparison footnotes keep every qualifier visible', () => {
  it('numbers the notes in reading order and points each row at one that exists', () => {
    const table = build()
    expect(table.notes.map(note => note.number)).toEqual(table.notes.map((_, index) => index + 1))
    const referenced = table.groups.flatMap(group => group.rows).map(row => row.note).filter(Boolean)
    expect(new Set(referenced)).toEqual(new Set(table.notes.map(note => note.number)))
  })

  it.each(['he', 'en'] as const)('%s states every participant qualifier in the participant note', (locale) => {
    // The FAQ answers that used to carry these left the page; the note is now
    // where a buyer reads how a signing round is counted.
    const note = build(true, true, locale).notes.find(entry => entry.key === 'participants')!
    expect(note.text).toContain(formatCount(SIGNING_PARTICIPANT_SAVE_LIMIT))
    expect(note.text).toMatch(/תקרת השמירה הנוכחית|current save limit/)
    expect(note.text).toMatch(/אין תקרת משתתפים נוספת מצד המסלול|no additional participant cap/)
    expect(note.text).toMatch(/מאשר קבלה|acknowledgement recipient/)
    expect(note.text).toMatch(/נמען עותק|CC recipient/)
    expect(note.text).toMatch(/שלב אחרי שלב|one step after another/)
    expect(note.text).toMatch(/משיב הטופס עצמו אינו נספר|original respondent does not count/)
    expect(note.text).toMatch(/מסמך אחד נשאר יחידה אחת|one document remains one unit/)
    expect(note.text).not.toMatch(/במקביל|parallel|ללא הגבלת שלבים|no step limit/)
  })

  it('caps members at one where a plan cannot invite a team', () => {
    expect(seatCapacity(byKey.free)).toBe(1)
    expect(seatCapacity(byKey.lite)).toBe(1)
    expect(seatCapacity(byKey.basic)).toBeNull()
  })

  it('qualifies the custom domain until the service confirms it', () => {
    const noteKeys = (available: boolean | null) => build(true, available).notes.map(note => note.key)
    expect(noteKeys(true)).not.toContain('custom_domain_unavailable')
    expect(noteKeys(true)).not.toContain('custom_domain_unconfirmed')
    expect(noteKeys(false)).toContain('custom_domain_unavailable')
    expect(noteKeys(null)).toContain('custom_domain_unconfirmed')
  })

  it('never shows a domain count while the service cannot connect one', () => {
    const cells = (available: boolean | null) => rowOf(build(true, available), 'custom_domain').cells
    const entitled = (tier: string) => byKey[tier].customDomains === null || byKey[tier].customDomains === undefined || byKey[tier].customDomains > 0
    expect(tiers.some(tier => entitled(tier.key))).toBe(true)
    for (const cell of cells(false)) {
      if (entitled(cell.tier)) expect(cell, cell.tier).toEqual({ tier: cell.tier, kind: 'text', text: 'לא זמין כעת' })
      else expect(cell.kind, cell.tier).toBe('no')
    }
    // Production's switch is off: the row keeps its note and says so in every
    // cell of a plan that has the entitlement (custom-domain-flag-copy.spec.ts).
    expect(rowOf(build(true, false), 'custom_domain').note).not.toBeNull()
    for (const available of [true, null] as const) {
      for (const cell of cells(available)) {
        if (entitled(cell.tier)) expect(cell.text, `${cell.tier} ${available}`).not.toBe('לא זמין כעת')
      }
    }
  })

  it('carries the evidence and one-time-code boundaries word for word', () => {
    const notes = build(true, null).notes.map(note => note.text).join(' | ')
    expect(notes).toContain('גישה לתיבת האימייל')
    expect(notes).toContain('לא זהות אזרחית')
    expect(notes).toContain('מופעלת כברירת מחדל בטפסים חדשים')
    expect(notes).toContain('עקביות הרשומה השמורה')
    expect(notes).toContain('השוואה של קובץ PDF לעותק השמור')
    expect(notes).toContain('לא אימות של תעודה קריפטוגרפית')
    expect(notes).toContain('מסמך אחד = יחידה אחת במכסה')
    expect(notes).not.toMatch(/במקביל|מקבילי|חסינת שינוי|לא אימות קובץ PDF/)
  })

  it('renders in both locales from the same structure', () => {
    const he = build(true, null, 'he')
    const en = build(true, null, 'en')
    expect(en.groups.map(group => group.rows.map(row => row.key))).toEqual(he.groups.map(group => group.rows.map(row => row.key)))
    expect(en.notes.map(note => note.key)).toEqual(he.notes.map(note => note.key))
    expect(JSON.stringify(en)).not.toMatch(/[\u05D0-\u05EA]/)
  })
})
