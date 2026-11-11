// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  blankRule,
  describeProducts,
  describeStatuses,
  formatMoney,
  ruleBody,
  ruleDraftFrom,
  suggestFieldMap,
} from '~/composables/cashcow/useCashCowAutomations'
import { activityBadge } from '~/composables/cashcow/useCashCowActivity'
import { agoOrWhen, shortWhen } from '~/lib/cashcow/when.js'

const STATUSES = [
  { code: 4, label: 'שולם' },
  { code: 6, label: 'נשלח' },
  { code: 1, label: 'הזמנה חדשה (טלפונית או העברה בנקאית)' },
]

describe('guessing which order detail fills which field', () => {
  const field = (id: string, name: string, type = 'text', prefillable = true) => ({ id, name, type, prefillable, hidden: false })

  it('reads Hebrew and English names and the field type', () => {
    const map = suggestFieldMap([
      field('f1', 'שם מלא'),
      field('f2', 'כתובת מייל', 'email'),
      field('f3', 'טלפון נייד', 'phone_number'),
      field('f4', 'מספר הזמנה'),
      field('f5', 'כתובת למשלוח'),
      field('f6', 'Products you bought'),
      field('f7', 'חתימה', 'signature', false),
    ])

    expect(map).toEqual({
      customer_full_name: 'f1',
      customer_email: 'f2',
      customer_phone: 'f3',
      order_id: 'f4',
      address_full: 'f5',
      products: 'f6',
    })
  })

  it('gives each field one detail at most, and leaves what it cannot place', () => {
    const map = suggestFieldMap([
      field('a', 'אימייל', 'email'),
      field('b', 'אימייל לגיבוי', 'email'),
      field('c', 'מה תרצו לספר לנו?', 'text'),
    ])

    expect(map).toEqual({ customer_email: 'a' })
  })

  it('tells first and last names apart from a full name', () => {
    const map = suggestFieldMap([field('first', 'שם פרטי'), field('last', 'שם משפחה'), field('full', 'שם')])

    expect(map).toMatchObject({ customer_first_name: 'first', customer_last_name: 'last', customer_full_name: 'full' })
  })
})

describe('a rule, between the screen and the API', () => {
  it('starts on paid orders, filled in by email, right away', () => {
    expect(blankRule()).toMatchObject({ mode: 'fill', statuses: [4], send_sms: false, delay_minutes: 0, products: { scope: 'all' } })
  })

  it('sends product ids and names both, so an order matches on either', () => {
    const draft = { ...blankRule(), form_id: 3, products: { scope: 'some', selection: ['5101', 'ערכת זיגוג'] } }
    const body = ruleBody(draft, [{ id: '5101', name: 'סדנת קרמיקה' }, { id: 'ערכת זיגוג', name: 'ערכת זיגוג' }])

    expect(body.product_filter).toEqual({ ids: ['5101'], names: ['סדנת קרמיקה', 'ערכת זיגוג'] })
  })

  it('never asks for SMS on a document sent for signature', () => {
    const body = ruleBody({ ...blankRule(), mode: 'sign', send_sms: true }, [], { add_recipient_step: true })

    expect(body).toMatchObject({ mode: 'sign', send_sms: false, product_filter: null, add_recipient_step: true })
  })

  it('reopens a saved rule as it was', () => {
    const draft = ruleDraftFrom({
      id: 9,
      form: { id: 3 },
      mode: 'sign',
      statuses: [4, 6],
      product_filter: { ids: [5101], names: ['סדנת קרמיקה'] },
      field_map: { customer_email: 'f2' },
      send_sms: false,
      delay_minutes: 60,
    })

    expect(draft).toMatchObject({ id: 9, form_id: 3, mode: 'sign', statuses: [4, 6], delay_minutes: 60, field_map: { customer_email: 'f2' } })
    expect(draft.products).toEqual({ scope: 'some', selection: ['5101'] })
  })
})

describe('describing a rule in the store\'s own words', () => {
  it('joins statuses with "או" and drops the parenthetical', () => {
    expect(describeStatuses([4], STATUSES)).toBe('שולם')
    expect(describeStatuses([4, 6, 1], STATUSES)).toBe('שולם, נשלח או הזמנה חדשה')
  })

  it('counts chosen products', () => {
    expect(describeProducts(null)).toBe('כל הזמנה')
    expect(describeProducts({ ids: ['1'], names: ['x'] })).toBe('הזמנה עם המוצר שבחרתם')
    expect(describeProducts({ ids: ['1', '2', '3'], names: [] })).toBe('הזמנה עם אחד מ-3 המוצרים שבחרתם')
  })

  it('shows shekels the Israeli way', () => {
    expect(formatMoney(189)).toMatch(/189/)
    expect(formatMoney(189)).toMatch(/₪/)
    expect(formatMoney(null)).toBe('')
  })
})

describe('where an order stands', () => {
  const item = (status: string, steps: Record<string, unknown> = {}, mode = 'fill') => ({ status, steps, mode })

  it('names each stage in one word', () => {
    expect(activityBadge(item('failed'))).toEqual({ label: 'דורש טיפול', tone: 'warning' })
    expect(activityBadge(item('skipped'))).toEqual({ label: 'לא נשלח', tone: 'neutral' })
    expect(activityBadge(item('queued'))).toEqual({ label: 'ממתין לשליחה', tone: 'info' })
    expect(activityBadge(item('sent', { sent_at: 'x' }))).toEqual({ label: 'נשלח', tone: 'info' })
    expect(activityBadge(item('sent', { opened_at: 'x' }))).toEqual({ label: 'נפתח', tone: 'info' })
    expect(activityBadge(item('sent', { completed_at: 'x' }, 'sign'))).toEqual({ label: 'נחתם', tone: 'success' })
    expect(activityBadge(item('completed_on_store'))).toEqual({ label: 'מולא בעמוד התודה', tone: 'success' })
  })
})

describe('short times for the trail', () => {
  const now = new Date(2026, 2, 3, 18, 0)

  it('says today, yesterday, or the date', () => {
    expect(shortWhen(new Date(2026, 2, 3, 14, 5), now)).toBe('היום, 14:05')
    expect(shortWhen(new Date(2026, 2, 2, 9, 12), now)).toBe('אתמול, 09:12')
    expect(shortWhen(new Date(2026, 2, 4, 10, 0), now)).toBe('מחר, 10:00')
    expect(shortWhen(new Date(2026, 0, 20, 8, 30), now)).toMatch(/^20 בינו׳?, 08:30$/)
    expect(shortWhen(new Date(2025, 11, 31, 8, 30), now)).toMatch(/2025/)
    expect(shortWhen(null, now)).toBe('')
    expect(shortWhen('not a date', now)).toBe('')
  })

  it('counts minutes and hours for the last few hours', () => {
    expect(agoOrWhen(new Date(2026, 2, 3, 17, 59, 40), now)).toBe('עכשיו')
    expect(agoOrWhen(new Date(2026, 2, 3, 17, 59), now)).toBe('לפני דקה')
    expect(agoOrWhen(new Date(2026, 2, 3, 17, 25), now)).toBe('לפני 35 דקות')
    expect(agoOrWhen(new Date(2026, 2, 3, 17, 0), now)).toBe('לפני שעה')
    expect(agoOrWhen(new Date(2026, 2, 3, 16, 0), now)).toBe('לפני שעתיים')
    expect(agoOrWhen(new Date(2026, 2, 3, 14, 0), now)).toBe('לפני 4 שעות')
    expect(agoOrWhen(new Date(2026, 2, 3, 8, 0), now)).toBe('היום, 08:00')
  })
})
