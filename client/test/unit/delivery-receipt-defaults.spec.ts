import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'delivery-receipt-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => byId[id].select.options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`

describe('delivery receipt template defaults', () => {
  it('keeps the ordered quantity and the received quantity as two separate answers', () => {
    // The whole point of the template: a shortage is only visible when both
    // numbers survive in the record.
    expect(byId['del-expected-quantity']).toMatchObject({ type: 'number', required: true })
    expect(byId['del-received-quantity']).toMatchObject({ type: 'number', required: true })
    expect(byId['del-expected-quantity'].id).not.toBe(byId['del-received-quantity'].id)
    // Both are read in one declared unit, so a bare number is never ambiguous.
    expect(byId['del-unit']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('del-unit')).toContain('משטחים')
    expect(byId['del-unit'].help).toMatch(/מספר בלי יחידה אינו ניתן לפירוש/)
  })

  it('states delivery completeness explicitly instead of inferring it', () => {
    expect(byId['del-completeness']).toMatchObject({ type: 'select', required: true })
    const names = optionNames('del-completeness')
    expect(names).toHaveLength(5)
    // Partial, damaged, both, and outright refusal each have their own value:
    // none of them can be reached by leaving a field blank.
    expect(names).toEqual([
      'התקבל במלואו וללא פגמים',
      'התקבל חלקית, חסרים פריטים',
      'התקבל במלואו אך יש פריטים פגומים',
      'התקבל חלקית וגם יש פריטים פגומים',
      'המשלוח לא התקבל או הוחזר לשליח',
    ])
    expect(byId['del-completeness'].help).toMatch(/נשארת כזו/)
  })

  it('separates the recipient acknowledgment from the courier record', () => {
    // The exit criterion: sender-side ink must never be presentable as the
    // recipient accepting everything that was ordered.
    expect(byId['del-acknowledgment']).toMatchObject({ type: 'select', required: true })
    const names = optionNames('del-acknowledgment')
    expect(names).toContain('המקבל/ת לא נכח/ה, המסירה תועדה בידי השליח בלבד')
    expect(names).toContain('המקבל/ת סירב/ה לאשר את המסירה')
    expect(byId['del-acknowledgment'].help).toMatch(/כולל החוסרים, ולא לכל מה שהוזמן/)
    // The courier's own note is optional, is a different field, and says so.
    expect(byId['del-courier-notes']).toMatchObject({ type: 'text', required: false })
    expect(byId['del-courier-notes'].help).toMatch(/אינה אישור קבלה/)
    const acknowledgmentIndex = properties.findIndex(field => field.id === 'del-acknowledgment')
    const courierIndex = properties.findIndex(field => field.id === 'del-courier-name')
    expect(acknowledgmentIndex).toBeLessThan(courierIndex)
  })

  it('identifies who actually received the goods without claiming to verify them', () => {
    expect(byId['del-recipient-name']).toMatchObject({ type: 'text', required: true })
    expect(byId['del-recipient-name'].help).toMatch(/לא שם מזמין ההזמנה/)
    expect(byId['del-recipient-role']).toMatchObject({ type: 'select', required: true, without_dropdown: true })
    expect(optionNames('del-recipient-role')).toEqual([
      'הלקוח או בעל העסק עצמו',
      'עובד או נציג מטעם הלקוח',
      'אדם אחר שנכח במקום',
    ])
    expect(byId['del-recipient-role'].help).toMatch(/אינו מאמת שלאדם הזה יש הרשאה/)
  })

  it('records the delivery moment as a stated time, not a verified timestamp', () => {
    expect(byId['del-delivered-at']).toMatchObject({ type: 'date', required: true, with_time: true, prefill_today: false })
    expect(byId['del-delivered-at'].help).toMatch(/אינו חותמת זמן מאומתת/)
    expect(byId['del-destination'].help).toMatch(/אינו מאמת מיקום/)
  })

  it('keeps the shortage detail and the outstanding quantity available but optional', () => {
    // Requiring them would block the complete-delivery case, which is the
    // common one; the completeness value already carries the statement.
    expect(byId['del-exception-notes']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['del-outstanding-quantity']).toMatchObject({ type: 'number', required: false })
    expect(byId['del-outstanding-quantity'].help).toMatch(/אינו מחשב את ההפרש/)
  })

  it('leaves a complete unsigned and upload-free path', () => {
    expect(byId['del-recipient-signature']).toMatchObject({ type: 'signature', required: false })
    expect(byId['del-recipient-signature'].help).toMatch(/נספרת במכסת ההגשות החתומות של המסלול/)
    expect(byId['del-recipient-signature'].help).toMatch(/אינה מאמתת זהות/)
    expect(byId['del-evidence']).toMatchObject({ type: 'files', required: false })
    expect(byId['del-evidence'].help).toMatch(/דורשת מסלול לייט ומעלה/)
    const required = properties.filter(field => field.required).map(field => field.id)
    expect(required).not.toContain('del-recipient-signature')
    expect(required).not.toContain('del-evidence')
    expect(required).toHaveLength(14)
  })

  it('treats optional recipient contact details as optional', () => {
    expect(byId['del-recipient-contact']).toMatchObject({ type: 'text', required: false })
    expect(byId['del-recipient-contact'].help).toMatch(/רק כשיש בהם צורך אמיתי/)
    // No sample value anywhere in the template looks like a real phone or email.
    const serialized = JSON.stringify(fallback)
    expect(serialized).not.toMatch(/0[2-9]\d?-?\d{7}/)
    expect(serialized).not.toMatch(/@(gmail|walla|hotmail|outlook)\./i)
  })

  it('records a follow-up decision without performing it', () => {
    expect(byId['del-followup']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('del-followup')).toEqual([
      'אין צורך בפעולה',
      'תואמה השלמה של החוסר',
      'נפתח בירור מול העסק השולח',
      'הוחלט על החזרה או זיכוי, בטיפול',
    ])
    expect(byId['del-followup'].help).toMatch(/ואינה פותחת קריאה, זיכוי או משלוח חדש/)
  })

  it('uses one record per item because no repeating section exists', () => {
    expect(byId['del-item'].help).toMatch(/פריט אחד לכל רשומה/)
    expect(body).toMatch(/אין בטופס טבלת שורות מתרחבת/)
    expect(byId['del-reference']).toMatchObject({ type: 'text', required: true })
    expect(byId['del-reference'].help).toMatch(/נרשמים עם אותה אסמכתה/)
  })

  it('states the legal, stock and payment boundaries in the copy and on the success screen', () => {
    for (const claim of [
      /אין בו תעודת משלוח לצורכי מס/,
      /אין חשבונית ואין אישור תשלום/,
      /אינה מעדכנת מלאי/,
      /אין בו אימות אוטומטי של מיקום, שעה או זהות/,
    ]) {
      expect(body).toMatch(claim)
    }
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/אין בה תעודת משלוח לצורכי מס/)
    expect(submitted).toMatch(/אין עדכון מלאי/)
    expect(submitted).toMatch(/ואין אימות זהות, מיקום או שעה/)
    // The success screen describes the record, not an approval or automation.
    expect(submitted).not.toMatch(/אושר|נשלח לספק|עודכן המלאי/)
  })

  it('never promises a computed shortage, a status change or a document', () => {
    const numeric = properties.filter(field => field.type === 'number').map(field => field.id)
    expect(numeric).toEqual(['del-expected-quantity', 'del-received-quantity', 'del-outstanding-quantity'])
    for (const field of properties) {
      expect(field.name).not.toMatch(/תעודת משלוח|חשבונית|קבלה על תשלום/)
    }
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['text', 'select', 'date', 'number', 'files', 'signature'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('del-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      if (field.type === 'select') {
        expect(field.select.options.length).toBeGreaterThanOrEqual(3)
        for (const option of field.select.options) {
          expect(option.id).toMatch(/^del-/)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(24)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
    expect(fallback.structure.submit_button_text).toBe('שמירת אישור המסירה')
  })

  it('sits in the existing taxonomy and links the neighbours it does not replace', () => {
    expect(fallback.types).toEqual(['report_forms', 'authorization_forms'])
    expect(fallback.industries).toEqual(['retail_forms', 'services_forms'])
    expect(fallback.related_templates).toEqual([
      'warehouse-inventory-check-in-form-template',
      'vehicle-handover-form-template',
      'work-completion-confirmation-form-template',
    ])
    // Each neighbour is named with the intent that keeps it distinct.
    expect(body).toMatch(/קליטה פנימית של סחורה אצלכם/)
    expect(body).toMatch(/העברת רכב מסוים/)
    expect(body).toMatch(/מאשר שירות שבוצע/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(24)
    expect(localized.structure.properties.map(field => field.id)).toContain('del-acknowledgment')
  })

  it('keeps the public page copy usable and honest', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_description.length).toBeLessThanOrEqual(320)
    expect(fallback.h1).toBe('טופס אישור מסירה ותיעוד חוסרים ונזקים')
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    expect(fallback.image_url).toMatch(/^\/img\/templates\//)
  })
})
