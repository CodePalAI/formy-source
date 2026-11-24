import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'asset-disposal-record-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => byId[id].select.options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`

describe('asset disposal record template defaults', () => {
  it('keeps proposal, authorisation and completion as three separate answers', () => {
    // The exit criterion lives here: a pending request can never read as a
    // completed disposal, because the three states are three required fields.
    expect(byId['disp-stage']).toMatchObject({ type: 'select', required: true, without_dropdown: true })
    expect(optionNames('disp-stage')).toEqual(['בקשת גריעה', 'רישום ביצוע בפועל'])
    expect(byId['disp-approval']).toMatchObject({ type: 'select', required: true })
    expect(byId['disp-completion-status']).toMatchObject({ type: 'select', required: true })
    expect(byId['disp-stage'].help).toMatch(/רשומת ביצוע נפתחת רק אחרי שהפעולה קרתה בפועל/)
    expect(body).toMatch(/רשומה שנשמרה אינה אישור, ואישור אינו ביצוע/)
  })

  it('starts authorisation and completion in an explicitly pending state', () => {
    expect(optionNames('disp-approval')[0]).toBe('טרם נבדק, הבקשה ממתינה לאישור')
    expect(optionNames('disp-approval')).toEqual([
      'טרם נבדק, הבקשה ממתינה לאישור',
      'אושר בידי מורשה',
      'אושר בתנאי שנרשם',
      'נדחה, הנכס נשאר בשימוש',
    ])
    expect(optionNames('disp-completion-status')[0]).toBe('טרם בוצע, זו בקשה בלבד')
    expect(optionNames('disp-completion-status')).toEqual([
      'טרם בוצע, זו בקשה בלבד',
      'נקבע מועד, טרם בוצע',
      'בוצע במלואו',
      'בוצע חלקית, נותרו פריטים',
      'בוטל, הנכס נשאר בשימוש',
    ])
    expect(byId['disp-completion-status'].help).toMatch(/בקשה שממתינה נשארת טרם בוצעה/)
    expect(byId['disp-approval'].help).toMatch(/רשומה שנשמרה אינה אישור/)
  })

  it('states the data sanitization state separately from the disposal itself', () => {
    expect(byId['disp-data-bearing']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('disp-data-bearing')).toEqual([
      'לא, הנכס אינו נושא מידע',
      'כן, הנכס נושא מידע',
      'לא ידוע, נדרשת בדיקה',
    ])
    expect(byId['disp-sanitization-state']).toMatchObject({ type: 'select', required: true })
    // "Done but unevidenced" is a distinct answer from "done with evidence":
    // missing evidence can therefore never be read as secure disposal.
    expect(optionNames('disp-sanitization-state')).toEqual([
      'לא רלוונטי, הנכס אינו נושא מידע',
      'טרם בוצעה מחיקה או השמדה',
      'בוצעה, אך אין עדיין ראיה מתועדת',
      'בוצעה ויש אסמכתה חיצונית מתועדת',
    ])
    expect(byId['disp-sanitization-state'].help).toMatch(/אינו מוחק ואינו משמיד דבר/)
    expect(byId['disp-sanitization-evidence']).toMatchObject({ type: 'text', required: false })
    expect(byId['disp-sanitization-evidence'].help).toMatch(/שומר מזהה בלבד ואינו בודק את תוכנו/)
    expect(body).toMatch(/סימון בטופס או קובץ שהועלה אינם כשלעצמם מחיקה מאומתת/)
  })

  it('never asks for passwords or device contents', () => {
    const forbidden = /סיסמ|קוד גישה|קודי גישה|מפתח הצפנה|תוכן המכשיר/
    for (const field of properties) {
      expect(field.name).not.toMatch(forbidden)
      if (field.placeholder) expect(field.placeholder).not.toMatch(forbidden)
    }
    // The prohibition is stated where someone would be tempted to type it.
    expect(byId['disp-asset-tag'].help).toMatch(/אל תרשמו כאן סיסמאות, קודי גישה או תוכן מהמכשיר/)
    expect(byId['disp-notes'].help).toMatch(/אל תרשמו כאן סיסמאות או תוכן מהמכשיר/)
    expect(body).toMatch(/אין לרשום סיסמאות, קודי גישה, מפתחות הצפנה או תוכן מהמכשיר/)
  })

  it('claims no inventory write-off, accounting entry or environmental certificate', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/אינה מוחקת או משמידה מידע/)
    expect(submitted).toMatch(/אינה מעדכנת מלאי/)
    expect(submitted).toMatch(/אינה רושמת גריעה חשבונאית/)
    expect(submitted).toMatch(/אינה מנפיקה תעודת פינוי או היתר להשמדה/)
    expect(submitted).not.toMatch(/הנכס נגרע מהמלאי|המידע נמחק|הושמד בהצלחה/)
    expect(body).toMatch(/אינו מעדכן מלאי ואינו גורע נכס ממערכת הנכסים שלכם/)
    expect(body).toMatch(/אינו רושם רווח או הפסד חשבונאי/)
    expect(body).toMatch(/אינו מהווה היתר סטטוטורי להשמדה/)
    expect(byId['disp-estimated-value']).toMatchObject({ type: 'number', required: false })
    expect(byId['disp-estimated-value'].help).toMatch(/אין כאן שווי בספרים, הערכת שמאי או רישום רווח והפסד/)
  })

  it('links a request and its completion through one shared reference', () => {
    expect(properties[0].id).toBe('disp-stage')
    expect(byId['disp-reference']).toMatchObject({ type: 'text', required: true })
    expect(byId['disp-reference'].help).toMatch(/השתמשו באותה אסמכתה בשתיהן/)
    expect(byId['disp-asset-tag']).toMatchObject({ type: 'text', required: true })
    expect(byId['disp-asset-description'].help).toMatch(/נכס אחד לכל רשומה/)
    expect(byId['disp-actual-date']).toMatchObject({ type: 'date', required: false, prefill_today: false })
    expect(byId['disp-actual-date'].help).toMatch(/תאריך ריק אינו אומר שהפעולה בוצעה/)
  })

  it('leaves a complete unsigned, attachment-free path on the free plan', () => {
    expect(byId['disp-signature']).toMatchObject({ type: 'signature', required: false })
    expect(byId['disp-signature'].help).toMatch(/נספרת במכסת ההגשות החתומות של המסלול/)
    expect(byId['disp-signature'].help).toMatch(/ואינה היתר להשמדה ואינה גריעה חשבונאית/)
    expect(byId['disp-documents']).toMatchObject({ type: 'files', required: false })
    expect(byId['disp-documents'].help).toMatch(/דורשת Lite ומעלה/)
    const required = properties.filter(field => field.required).map(field => field.id)
    expect(required).not.toContain('disp-signature')
    expect(required).not.toContain('disp-documents')
    expect(required).toEqual([
      'disp-stage', 'disp-reference', 'disp-asset-tag', 'disp-asset-description',
      'disp-custodian', 'disp-request-date', 'disp-reason', 'disp-proposed-disposition',
      'disp-data-bearing', 'disp-sanitization-state', 'disp-approval', 'disp-completion-status',
    ])
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['text', 'select', 'date', 'number', 'files', 'signature'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('disp-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      if (field.type === 'select') {
        expect(field.select.options.length).toBeGreaterThanOrEqual(2)
        for (const option of field.select.options) {
          expect(option.id).toMatch(/^disp-/)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(22)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
    expect(fallback.structure.submit_button_text).toBe('שמירת רשומת הגריעה')
    // Identifier samples are visibly fictional, so no published example reads
    // as a real asset tag or a real destruction certificate.
    for (const id of ['disp-reference', 'disp-asset-tag', 'disp-sanitization-evidence']) {
      expect(byId[id].placeholder).toMatch(/דוגמה|DEMO/)
    }
    expect(byId['disp-custodian'].placeholder).toBeUndefined()
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['request_forms', 'tracking_forms'])
    expect(fallback.industries).toEqual(['it_forms'])
    expect(fallback.related_templates).toEqual([
      'warehouse-inventory-check-in-form-template',
      'employee-equipment-handover-form-template',
    ])
    expect(body).toMatch(/מתעד פריטים שנכנסים/)
    expect(body).toMatch(/מבקש ציוד לתקופה ומחזיר אותו בסוף/)
    expect(body).toMatch(/מזמין שירות פינוי לפי סוג פסולת/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(22)
    expect(localized.structure.properties.map(field => field.id)).toContain('disp-sanitization-state')
  })

  it('keeps the public page copy usable and honest', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_description.length).toBeLessThanOrEqual(320)
    expect(fallback.h1).toBe('טופס גריעת נכס ורישום הוצאה משימוש')
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    expect(fallback.image_url).toMatch(/^\/img\/templates\//)
  })
})
