import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { addressName, aheadCardLine, cardPayload, cleanName, displayValue, fieldsToRead, knownValues, missingFields, missingSentence, toSnapshot } from '../../src/core/card'
import { decide } from '../../src/core/diff'
import { parseRecordPath } from '../../src/core/objects'
import { displayPhone, isIsraeliMobile, phoneProblem, toE164 } from '../../src/core/phone'
import { recommend } from '../../src/core/recommend'
import { escapeLike, toNavigation } from '../../src/core/sdk'
import { fireberryDate, relativeTime } from '../../src/core/time'
import type { RequestItem, Template } from '../../src/core/types'
import { planLine, price } from '../../src/features/Plan'
import { toName } from '../../src/features/SendDock'

const vectors = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../test-vectors/diff.json'), 'utf8')) as {
  cases: { name: string; type: string; old: unknown; new: unknown; expect: string }[]
}

describe('the return, field by field (shared with DiffEngine.php)', () => {
  it.each(vectors.cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    expect(decide(c.type, c.old, c.new)).toBe(c.expect)
  })
})

describe('Fireberry plumbing', () => {
  it('reads the record from a navigation path', () => {
    expect(parseRecordPath('/app/record/1/9B48A43F-1597-430E-A61D-F5A5921B376E')).toEqual({ type: 1, id: '9b48a43f-1597-430e-a61d-f5a5921b376e' })
    expect(parseRecordPath('/app/views/1')).toBeNull()
    expect(toNavigation({ type: 'RECORD', path: '/app/record/4/217f13f8-fc64-4a5f-b0c9-9847a7c0d371', objectType: 4 }))
      .toEqual({ kind: 'record', objectType: 4, recordId: '217f13f8-fc64-4a5f-b0c9-9847a7c0d371' })
    expect(toNavigation({ type: 'SETTINGS', path: '/app/settings/users/users' }).kind).toBe('other')
  })

  it('escapes LIKE wildcards in what a person types', () => {
    expect(escapeLike('50% [VIP]_a')).toBe('50[%] [[]VIP][_]a')
  })

  it('takes a picklist label from the name without "code", and a lookup label from "<field>name"', () => {
    const row = { statuscode: 6, status: 'חדש', isvalidforemailcode: 1, isvalidforemail: 'כן', contacttid: 'x', contacttidname: 'דנה' }
    expect(displayValue(row, 'statuscode')).toBe('חדש')
    expect(displayValue(row, 'isvalidforemailcode')).toBe('כן')
    expect(displayValue(row, 'contacttid')).toBe('דנה')
  })

  it('reads dates as Israel local days', () => {
    expect(fireberryDate('1990-05-04T00:00:00')).toBe('4.5.1990')
    const now = new Date('2026-10-18T12:00:00Z')
    expect(relativeTime('2026-10-18T11:59:30Z', now)).toBe('עכשיו')
    expect(relativeTime('2026-10-18T10:00:00Z', now)).toBe('לפני שעתיים')
    expect(relativeTime('2026-10-17T10:00:00Z', now)).toBe('אתמול')
  })
})

describe('phones as a CRM holds them', () => {
  it('recognises Israeli mobiles in every common shape', () => {
    expect(isIsraeliMobile('054-6518740')).toBe(true)
    expect(isIsraeliMobile('+972 54 651 8740')).toBe(true)
    expect(toE164('0546518740')).toBe('+972546518740')
    expect(displayPhone('+972546518740')).toBe('054-651-8740')
    expect(isIsraeliMobile('03-6123456')).toBe(false)
    expect(phoneProblem('054651874')).toBe('נראה שחסרה ספרה במספר שבכרטיס')
    expect(phoneProblem('03-6123456')).toBe('זה לא נראה כמו מספר נייד')
  })
})

const details: Template = {
  id: 7,
  object_type: 1,
  starter_key: 'details_consent',
  enabled: true,
  position: 0,
  title: 'השלמת פרטים והסכמה',
  form: {
    id: 1, slug: 'x', visibility: 'public', submit_button_text: 'שליחה וחתימה', color: '#3B82F6',
    fields: [
      { id: 'fb-full-name', type: 'text', name: 'שם מלא', required: true, hidden: false, placeholder: null, width: 'full', multi_lines: false },
      { id: 'fb-mobile', type: 'phone_number', name: 'טלפון נייד', required: false, hidden: false, placeholder: null, width: '1/2', multi_lines: false },
      { id: 'fb-email', type: 'email', name: 'אימייל', required: false, hidden: false, placeholder: null, width: 'full', multi_lines: false },
      { id: 'fb-street', type: 'text', name: 'רחוב ומספר', required: false, hidden: false, placeholder: null, width: 'full', multi_lines: false },
      { id: 'fb-email-updates', type: 'checkbox', name: 'עדכונים', required: false, hidden: false, placeholder: null, width: 'full', multi_lines: false },
    ],
  },
  mapping: {
    version: 1,
    entries: [
      { field: 'fb-full-name', target: 'self', fb_field: 'accountname', fb_type: 'text', fb_label: 'שם לקוח', when_known: 'confirm', write_back: 'fill_empty', role: 'full_name' },
      { field: 'fb-mobile', target: 'self', fb_field: 'telephone1', fb_type: 'telephone', fb_label: 'טלפון ראשי', when_known: 'hide', write_back: 'fill_empty', role: 'phone' },
      { field: 'fb-email', target: 'self', fb_field: 'emailaddress1', fb_type: 'emailAddress', fb_label: 'דואר אלקטרוני', when_known: 'hide', write_back: 'fill_empty', role: 'email' },
      { field: 'fb-street', target: 'self', fb_field: 'billingstreet', fb_type: 'text', fb_label: 'רחוב', when_known: 'hide', write_back: 'fill_empty', role: 'street' },
      { field: 'fb-email-updates', target: 'self', fb_field: 'isvalidforemailcode', fb_type: 'picklist', when_known: 'hide', write_back: 'fill_empty', transform: { kind: 'checkbox_to_option', when_true: 'כן' } },
      { field: 'fb-gone', target: 'self', fb_field: 'pcfgone', when_known: 'hide', write_back: 'fill_empty', status: 'fireberry_field_missing' },
    ],
  },
  mapping_health: 'ok',
  mapping_issues: [],
  recommend: { rule: 'missing_any', priority: 10 },
  checked_at: null,
  last_used_at: null,
}

const shimrit = { accountname: 'שמרית נרקיס (דוגמה)', telephone1: '0546518740', emailaddress1: null, billingstreet: null, isvalidforemailcode: 1, isvalidforemail: 'כן', statuscode: 6, status: 'חדש' }

describe('the card, for one template', () => {
  const fields = fieldsToRead(1, [details])
  const snapshot = toSnapshot(1, '9b48a43f-1597-430e-a61d-f5a5921b376e', 'accountname', fields, shimrit)

  it('asks Fireberry only for mapped fields (never a missing one) and the status', () => {
    expect(fields).toEqual(['statuscode', 'accountname', 'telephone1', 'emailaddress1', 'billingstreet', 'isvalidforemailcode'])
  })

  it('knows what is missing, by the words a person says, in one sentence', () => {
    expect(missingFields(details, snapshot).map((f) => f.label)).toEqual(['אימייל', 'כתובת'])
    expect(missingSentence(missingFields(details, snapshot))).toBe('חסרים בכרטיס: אימייל וכתובת')
    expect(aheadCardLine(details, snapshot)).toBe('דואר אלקטרוני ורחוב ייכנסו לכרטיס, עם PDF חתום והערה')
    expect(snapshot.status).toBe('חדש')
  })

  it('names a missing question by the card field it fills', () => {
    expect(missingSentence([{ field: 'fb-needs', label: 'מה חשוב לך שנדע?', cardLabel: 'צרכים', target: 'self' }])).toBe('חסר בכרטיס: צרכים')
  })

  it('knows the card word for a question before Formy has read the organization (a signed-out first open)', () => {
    // Seen in the real Fireberry: the starter has no fb_label yet, and the line ended "ומה חשוב לך שנדע?".
    const starter: Template = {
      ...details,
      form: { ...details.form!, fields: [...details.form!.fields, { id: 'fb-needs', type: 'text', name: 'מה חשוב לך שנדע?', required: false, hidden: false, placeholder: null, width: 'full', multi_lines: true }] },
      mapping: { version: 1, entries: [...details.mapping.entries.map(({ fb_label: _label, ...entry }) => entry), { field: 'fb-needs', target: 'self', fb_field: 'needs', fb_type: 'textArea', when_known: 'confirm', write_back: 'fill_empty', role: 'notes' }] },
    }
    const card = toSnapshot(1, '9b48a43f-1597-430e-a61d-f5a5921b376e', 'accountname', fieldsToRead(1, [starter]), { ...shimrit, needs: null })
    expect(missingSentence(missingFields(starter, card))).toBe('חסרים בכרטיס: אימייל, כתובת וצרכים')
    expect(aheadCardLine(starter, card)).not.toContain('?')
  })

  it('prefills what is known, with the field mode, and a "yes" picklist as a ticked box', () => {
    expect(knownValues(details, snapshot)).toEqual({
      'fb-full-name': { value: 'שמרית נרקיס (דוגמה)', mode: 'confirm' },
      'fb-mobile': { value: '0546518740', mode: 'hide' },
      'fb-email-updates': { value: 'true', mode: 'hide' },
    })
  })

  it('sends only mapped card values', () => {
    expect(cardPayload(details, snapshot)).toEqual({
      self: { accountname: 'שמרית נרקיס (דוגמה)', telephone1: '0546518740', isvalidforemailcode: 'כן' },
      account: {},
      account_id: null,
    })
  })

  it('recommends the details form while something is missing, and says why', () => {
    expect(recommend([details], snapshot, [])).toMatchObject({ template: { id: 7 }, reason: 'חסרים 2 פרטים בכרטיס' })
  })

  it('addresses people by first name and keeps a business name whole', () => {
    expect(cleanName('שמרית נרקיס (דוגמה)')).toBe('שמרית נרקיס')
    expect(addressName('שמרית נרקיס (דוגמה)')).toBe('שמרית')
    expect(addressName('חברת השקעות ונכסים בע״מ')).toBe('חברת השקעות ונכסים בע״מ')
    expect(toName('שמרית')).toBe('לשמרית')
    expect(toName('John')).toBe('ל-John')
  })
})

describe('the plan line', () => {
  const base = {
    reason: null, trial: null, sms_available: true, tests: { used: 1, cap: 5 },
    plan: { tier: 'basic', name: 'Basic', signed_used: 0, signed_limit: 150 },
    price: { plan: 'Basic', currency: 'ILS', monthly: 89, yearly_monthly: 74 },
  }

  it('discloses the trial and the price before the first send', () => {
    expect(planLine({ ...base, state: 'pre_trial' }, null)?.text).toContain('14 ימי ניסיון של Basic מתחילים בשליחה הראשונה ללקוח')
    expect(planLine({ ...base, state: 'pre_trial' }, null)?.text).toContain(price(89) ?? '')
  })

  it('counts down the trial and the SMS', () => {
    const line = planLine({ ...base, state: 'trial', trial: { started_at: null, ends_at: null, days_left: 2, day: 13, sms_allowance: 20, sms_used: 3 } }, null)
    expect(line).toEqual({ text: 'ניסיון Basic: עוד 2 ימים · SMS: 3 מתוך 20', tone: 'warn' })
  })

  it('never mentions SMS where Formy cannot deliver one', () => {
    const line = planLine({ ...base, sms_available: false, state: 'trial', trial: { started_at: null, ends_at: null, days_left: 2, day: 13, sms_allowance: 20, sms_used: 3 } }, null)
    expect(line).toEqual({ text: 'ניסיון Basic: עוד 2 ימים', tone: 'warn' })
  })

  it('never breaks after the trial: sending pauses, what was sent keeps coming back', () => {
    expect(planLine({ ...base, state: 'locked', reason: 'trial_ended' }, null)?.text).toBe('שליחת טפסים חדשים מחכה לשדרוג. כל מה שכבר נשלח ממשיך לחזור לכרטיס.')
  })
})

describe('which request a card shows', () => {
  it('prefers the one still on its way back', async () => {
    const { isInFlight } = await import('../../src/app/card')
    const sent = { status: 'sent', return: null } as unknown as RequestItem
    const done = { status: 'completed', return: { status: 'applied' } } as unknown as RequestItem
    const waiting = { status: 'completed', return: { status: 'pending' } } as unknown as RequestItem
    expect([sent, done, waiting].map(isInFlight)).toEqual([true, false, true])
  })
})
