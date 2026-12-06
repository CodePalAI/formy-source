import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { resolveTemplateDetail, templatePageTransform } from '../../lib/templates/template-detail.js'
import { applyTemplatePageOverride } from '../../lib/templates/template-page-override.js'
import { formyOwnedRecord, isFormyOwned } from '../../lib/templates/formy-owned.js'
import { unsafeHtmlProblems } from '../../lib/templates/template-page-validation.js'

// P08 (docs/seo/decision-log/2026-11-21-helpful-content-owned-templates-p08.md):
// four templates the helpful content audit asked to rewrite are owned files.
// Each page renders from its file whatever the API's old row says, so the
// claims the audit found wrong can't come back from the row.

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))

const PAGES = {
  'pest-control-log-form-template': {
    gone: ['להתראות או לאוטומציות שמזכירות', 'רישיון הדברה תקף מהמשרד להגנת הסביבה', 'מקצוע מוסדר'],
    kept: ['לא שולחת תזכורת', 'Webhook', 'בלייט 25, בבייסיק 150 ובפרו 500'],
  },
  'joint-account-opening-form-template': {
    gone: ['היסטוריית גרסאות', 'בעל/ת חשבון א'],
    kept: ['סעיף 16(ד)', 'Formy לא שומרת גרסאות של תגובה', 'גרסה 2962167'],
  },
  'job-application-form-template': {
    gone: ['פרופיל צבאי"', 'תעודת יושר'],
    kept: ['סעיף 2א', 'מחיקה אוטומטית', 'דורש מסלול לייט ומעלה'],
  },
  'hr-policy-acknowledgment-form-template': {
    gone: ['ליישר הכול', 'נקודת פתיחה חזקה'],
    kept: ['סעיף 7(ב)', 'כל 72 שעות, עד 3 תזכורות', 'גרסה 2901914'],
  },
} as const

// The row the API kept for each slug, with the copy the audit found wrong.
const OLD_ROW = (slug: string) => ({
  id: 1,
  slug,
  name: 'old row',
  description: '<p>ולחבר להתראות או לאוטומציות שמזכירות מתי הגיע מועד הביקור הבא. שמרו היסטוריית גרסאות.</p>',
  questions: [],
  structure: { properties: [] },
})

describe('the P08 owned templates', () => {
  for (const [slug, claims] of Object.entries(PAGES)) {
    const file = read(`../../data/templates/content/${slug}.json`)

    it(`renders ${slug} from its file, with or without the old row`, () => {
      expect(isFormyOwned(file)).toBe(true)
      expect(file.replaced).toBe('formy_db')
      expect(file.revamped_at).toBe('2026-11-21')
      for (const row of [null, OLD_ROW(slug)]) {
        // How template-content-registry.js hands an owned file to the page.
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
      expect(record.description).not.toMatch(/<h1[\s>]/)
      for (const { answer } of record.questions) expect(unsafeHtmlProblems(answer)).toEqual([])
      const ids = record.structure.properties.map((field: { id: string }) => field.id)
      expect(new Set(ids).size).toBe(ids.length)
    })
  }

  it('drops the hand-typed date from the policy acknowledgment and makes its signature optional', () => {
    const fields = read('../../data/templates/content/hr-policy-acknowledgment-form-template.json').template.structure.properties
    expect(fields.some((field: { type: string }) => field.type === 'date')).toBe(false)
    expect(fields.find((field: { type: string }) => field.type === 'signature')?.required).toBe(false)
  })

  it('lets a free-plan applicant send a CV link when the file field is removed', () => {
    const fields = read('../../data/templates/content/job-application-form-template.json').template.structure.properties
    expect(fields.find((field: { type: string }) => field.type === 'files')?.required).toBe(false)
    expect(fields.find((field: { type: string }) => field.type === 'url')?.required).toBe(false)
  })
})
