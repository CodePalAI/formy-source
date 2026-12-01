import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { resolveTemplateDetail, templatePageTransform } from '../../lib/templates/template-detail.js'
import { applyTemplatePageOverride } from '../../lib/templates/template-page-override.js'
import { formyOwnedRecord, isFormyOwned } from '../../lib/templates/formy-owned.js'
import { unsafeHtmlProblems } from '../../lib/templates/template-page-validation.js'

// P11 (docs/seo/decision-log/2026-11-21-helpful-content-owned-templates-p11.md):
// six templates are owned files, so the API's old rows can't bring back what
// the helpful content audit fixed.

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))

const PAGES = {
  'vehicle-handover-form-template': {
    gone: ['ממסלול Lite'],
    kept: ['מסירת רכב צמוד לעובד', 'תעודת הביטוח'],
  },
  'vehicle-service-booking-form-template': {
    gone: ['לייצא את הפרטים ליומן העבודה', 'ולשמור היסטוריית שירות לכל רכב'],
    kept: ['הטופס לא קובע תור', 'Webhook'],
  },
  'test-drive-booking-form-template': {
    gone: ['אישור לתנאי השימוש לפני המסירה'],
    kept: ['מה הטופס לא עושה', 'הביטוח של רכבי הדגמה', 'מעל תיבת האישור יש מקום לתנאים של הסוכנות'],
  },
  'customer-onboarding-form-template': {
    gone: ['אפשר לחבר אותו ל'],
    kept: ['איש קשר לתשלומים', 'שוטף+30', 'לא פותחת את הלקוח'],
  },
  'creative-project-brief-form-template': {
    gone: ['במסלול Free', 'ב-Lite'],
    kept: ['/solutions/agency-forms', 'במסלול החינמי'],
  },
  'employee-equipment-handover-form-template': {
    gone: ['דורשת Lite ומעלה', 'ומצב ההחזרה הוא טרם הוחזר'],
    kept: ['טרם הוחזר, זו רשומת מסירה', 'הוחזר, אך חסר אביזר או חלק'],
  },
} as const

const OLD_ROW = (slug: string) => ({
  id: 1,
  slug,
  name: 'old row',
  description: '<p>לייצא את הפרטים ליומן העבודה ולשמור היסטוריית שירות לכל רכב. ממסלול Lite.</p>',
  questions: [],
  structure: { properties: [] },
})

describe('the P11 owned templates', () => {
  for (const [slug, claims] of Object.entries(PAGES)) {
    const file = read(`../../data/templates/content/${slug}.json`)

    it(`renders ${slug} from its file, with or without the old row`, () => {
      expect(isFormyOwned(file)).toBe(true)
      expect(file.replaced).toBe('formy_db')
      expect(file.revamped_at).toBe('2026-11-21')
      for (const row of [null, OLD_ROW(slug)]) {
        const content = { he: null, fallback: formyOwnedRecord(file) }
        const detail = resolveTemplateDetail(slug, row, content, { transform: templatePageTransform })
        const rendered = applyTemplatePageOverride(detail, null)
        const prose = JSON.stringify({ description: rendered.description, questions: rendered.questions })
        for (const text of claims.gone) expect(prose, `${slug}: ${text}`).not.toContain(text)
        for (const text of claims.kept) expect(prose, `${slug}: ${text}`).toContain(text)
      }
    })

    it(`keeps ${slug}'s markup to what the page allows`, () => {
      const record = formyOwnedRecord(file)
      expect(unsafeHtmlProblems(record.description)).toEqual([])
      for (const { answer } of record.questions) expect(unsafeHtmlProblems(answer)).toEqual([])
      const ids = record.structure.properties.map((field: { id: string }) => field.id)
      expect(new Set(ids).size).toBe(ids.length)
    })
  }

  it('shows the dealer\'s terms above the test drive\'s checkbox, and says a licence is required', () => {
    const fields = read('../../data/templates/content/test-drive-booking-form-template.json').template.structure.properties
    const ids = fields.map((field: { id: string }) => field.id)
    expect(ids.indexOf('test-drive-booking-form-template-terms-text')).toBe(ids.indexOf('test-drive-booking-form-template-terms') - 1)
    const licence = fields.find((field: { id: string }) => field.id === 'test-drive-booking-form-template-license')
    expect(licence).toMatchObject({ type: 'select', required: true })
    expect(licence.help).toContain('נסיעת מבחן מחייבת רישיון נהיגה בתוקף')
  })
})
