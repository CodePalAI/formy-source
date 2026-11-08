import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'employee-offboarding-checklist-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => byId[id].select.options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`
const statusFields = [
  'off-handover-status', 'off-equipment-status',
  'off-access-status', 'off-documents-status', 'off-review-status',
]

describe('employee offboarding checklist template defaults', () => {
  it('names an accountable owner for every task', () => {
    expect(byId['off-record-owner']).toMatchObject({ type: 'text', required: true })
    expect(byId['off-manager']).toMatchObject({ type: 'text', required: true })
    // The task-level owners stay optional, so an undecided owner is recorded
    // as undecided rather than invented to get past validation.
    expect(byId['off-handover-owner']).toMatchObject({ type: 'text', required: false })
    expect(byId['off-handover-owner'].help).toMatch(/אם עדיין לא הוחלט, השאירו ריק/)
    expect(byId['off-access-owner']).toMatchObject({ type: 'text', required: false })
    expect(byId['off-open-items']).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(byId['off-open-items'].help).toMatch(/כתבו משימה ואחראי בשורה/)
    expect(body).toMatch(/רואה מיד מה נשאר פתוח ואת מי לשאול/)
  })

  it('starts every task state in its unresolved option', () => {
    for (const id of statusFields) {
      expect(byId[id]).toMatchObject({ type: 'select', required: true })
      expect(optionNames(id)[0]).toMatch(/^טרם/)
    }
    expect(optionNames('off-handover-status')[0]).toBe('טרם החלה')
    expect(optionNames('off-equipment-status')[0]).toBe('טרם הוחזר')
    expect(optionNames('off-access-status')[0]).toBe('טרם נבדק')
    expect(optionNames('off-documents-status')[0]).toBe('טרם נמסרו')
    expect(optionNames('off-review-status')[0]).toBe('טרם נסקר')
    expect(body).toMatch(/משימה שאיש לא אימת נשארת גלויה ולא נסגרת מעצמה/)
  })

  it('treats a surviving shared account as its own access state', () => {
    expect(optionNames('off-access-status')).toEqual([
      'טרם נבדק',
      'בבדיקה',
      'נבדק, נותרו הרשאות פתוחות',
      'נבדק, נותר חשבון משותף שלא הוסדר',
      'נבדק והוסרו כל ההרשאות הידועות',
    ])
    expect(byId['off-access-status'].help).toMatch(/חשבונות משותפים הם המקום שבו הרשאות שורדות עזיבות/)
    expect(byId['off-review-status'].help).toMatch(/שמירה אינה סקירה/)
    expect(optionNames('off-review-status')).toContain('נסקר, נותרו פריטים פתוחים')
  })

  it('separates an evidenced equipment return from an unevidenced one', () => {
    expect(optionNames('off-equipment-status')).toEqual([
      'טרם הוחזר',
      'הוחזר חלקית, נותרו פריטים',
      'הוחזר, אך אין עדיין אסמכתה מתועדת',
      'הוחזר ויש אסמכתת מסירה',
      'לא הוחזק ציוד של הארגון',
    ])
    expect(byId['off-equipment-reference']).toMatchObject({ type: 'text', required: false })
    expect(byId['off-equipment-reference'].help).toMatch(/שומר מזהה בלבד ואינו מאמת שהציוד חזר/)
    // The equipment handover template is a supporting record, not a duplicate
    // and not a prerequisite.
    expect(body).toMatch(/הוא תומך בצ׳קליסט ואינו תנאי מוקדם לו ואינו כפילות שלו/)
  })

  it('keeps a target date apart from documented completion', () => {
    expect(byId['off-target-date']).toMatchObject({ type: 'date', required: false, prefill_today: false })
    expect(byId['off-target-date'].help).toMatch(/תכנון בלבד ואינו תזכורת, התראה או סגירה אוטומטית/)
    expect(byId['off-completion-date']).toMatchObject({ type: 'date', required: false, prefill_today: false })
    expect(byId['off-completion-date'].help).toMatch(/תאריך ריק פירושו שהעזיבה עדיין פתוחה/)
    expect(byId['off-evidence-reference']).toMatchObject({ type: 'text', required: false })
    expect(byId['off-last-working-date']).toMatchObject({ type: 'date', required: true })
    expect(byId['off-last-working-date'].help).toMatch(/אינו מועד סיום העסקה משפטי/)
  })

  it('claims no revocation, payroll settlement, statutory process or clearance', () => {
    const submitted = fallback.structure.submitted_text
    expect(submitted).toMatch(/אינה מבטלת חשבונות ואינה מסירה הרשאות/)
    expect(submitted).toMatch(/אינה מונעת כניסה למערכות או לבניין/)
    expect(submitted).toMatch(/אינה מבצעת גמר חשבון או תשלום/)
    expect(submitted).toMatch(/אינה מנהלת הליך סיום העסקה לפי הדין ואינה מנפיקה אישור סגירה/)
    expect(submitted).toMatch(/משימה שנשארה פתוחה נשמרה כפתוחה/)
    expect(submitted).not.toMatch(/הגישה הוסרה|העזיבה הושלמה|החשבונות נסגרו/)
    expect(body).toMatch(/אינו מנפיק אישור סגירה או טופס טיולים/)
    expect(body).toMatch(/צ׳קליסט מלא הוא תיעוד של מה שנבדק, ולא ראיה שהמערכות נסגרו/)
  })

  it('keeps passwords and sensitive exit reasons out of the record', () => {
    const forbidden = /סיסמ|קוד גישה|סיבת עזיבה|מידע רפואי/
    for (const field of properties) {
      expect(field.name).not.toMatch(forbidden)
      if (field.placeholder) expect(field.placeholder).not.toMatch(forbidden)
    }
    expect(byId['off-employee'].help).toMatch(/אל תרשמו כאן מספר תעודת זהות, כתובת מגורים או סיבת עזיבה/)
    expect(byId['off-access-owner'].help).toMatch(/אל תרשמו כאן שמות משתמש, סיסמאות או פרטי חשבון/)
    expect(byId['off-notes'].help).toMatch(/אל תרשמו כאן סיבות עזיבה, נסיבות אישיות, מידע רפואי או סיסמאות/)
    expect(byId['off-attachments'].help).toMatch(/אל תעלו מסמכים אישיים רגישים/)
    // The exit interview keeps the opinions, and it is named as the place for
    // them rather than merely excluded here.
    expect(body).toMatch(/ראיון העזיבה, שאוסף חוויה וסיבת עזיבה, הוא טופס נפרד/)
  })

  it('promises no per-employee response permissions or routing', () => {
    expect(body).toMatch(/אינו מספק הרשאות תשובה ברמת עובד בתוך רשומה אחת ואין בו ניתוב אוטומטי/)
    expect(body).toMatch(/כל בעל משימה שולח אישור נפרד ומתוארך עם אותה אסמכתת עזיבה/)
    expect(byId['off-reference'].help).toMatch(/השתמשו באותה אסמכתה בכל אישור משימה נפרד/)
  })

  it('leaves a complete unsigned, attachment-free path on the free plan', () => {
    expect(byId['off-signature']).toMatchObject({ type: 'signature', required: false })
    expect(byId['off-signature'].help).toMatch(/נספרת במכסת ההגשות החתומות של המסלול/)
    expect(byId['off-signature'].help).toMatch(/ואינה אישור סגירה ואינה סיום העסקה/)
    expect(byId['off-attachments']).toMatchObject({ type: 'files', required: false })
    expect(byId['off-attachments'].help).toMatch(/דורשת Lite ומעלה/)
    const required = properties.filter(field => field.required).map(field => field.id)
    expect(required).not.toContain('off-signature')
    expect(required).not.toContain('off-attachments')
    expect(required).not.toContain('off-completion-date')
    expect(required).toEqual([
      'off-reference', 'off-employee', 'off-record-owner', 'off-manager',
      'off-last-working-date', 'off-handover-status', 'off-equipment-status',
      'off-access-status', 'off-documents-status', 'off-review-status',
    ])
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['text', 'select', 'date', 'files', 'signature'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('off-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      if (field.type === 'select') {
        expect(field.select.options.length).toBeGreaterThanOrEqual(3)
        for (const option of field.select.options) {
          expect(option.id).toMatch(/^off-/)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(21)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
    expect(fallback.structure.submit_button_text).toBe('שמירת מצב העזיבה')
    // Every sample that names a person, a reference or an account is visibly
    // fictional, so no published example reads as a real departing employee.
    for (const id of ['off-reference', 'off-employee', 'off-equipment-reference', 'off-open-items']) {
      expect(byId[id].placeholder).toMatch(/דוגמה|DEMO/)
    }
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['checklist_forms', 'employment_forms'])
    expect(fallback.industries).toEqual(['human_resources_forms'])
    expect(fallback.related_templates).toEqual([
      'employee-exit-interview-form-template',
      'employee-onboarding-form-template',
      'employee-equipment-handover-form-template',
    ])
    expect(body).toMatch(/אוסף חוויה, סיבת עזיבה והמלצות לשיפור/)
    expect(body).toMatch(/אוסף את פרטי העובד\/ת החדש\/ה בתחילת הדרך/)
    expect(body).toMatch(/הרשומה שמתעדת את המסירה עצמה/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(21)
    expect(localized.structure.properties.map(field => field.id)).toContain('off-access-status')
  })

  it('keeps the public page copy usable and honest', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_description.length).toBeLessThanOrEqual(320)
    expect(fallback.h1).toBe('צ׳קליסט עזיבת עובד/ת: משימות, אחראים ומצב בפועל')
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    expect(fallback.image_url).toMatch(/^\/img\/templates\//)
  })
})
