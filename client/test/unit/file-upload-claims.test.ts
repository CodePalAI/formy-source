import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'

const source = readFileSync(new URL('../../pages/features/file-upload.vue', import.meta.url), 'utf8')
const faqSource = source.split('const faqItems = computed(() => [')[1].split('\n])\n')[0]

describe('file-upload marketing claims match the external-document workflow', () => {
  it('qualifies hero, metadata, workflow, FAQ and final CTA with paid upload eligibility', () => {
    expect(FALLBACK_PLAN_MATRIX.tiers.free.features.file_upload).toBe(false)
    expect(source).toContain('העלאת קבצים זמינה מ-Lite ומעלה, לא ב-Free')
    expect(source).toContain('העלאת קבצים בטפסים בעברית מ-Lite')
    expect(source).toContain('ודאו זכאות מ-Lite לפני איסוף קבצים')
    expect(source).toContain('Free אינו כולל שדה העלאת קבצים')
    expect(faqSource).toContain('לא. העלאת קבצים זמינה מ-Lite, לא ב-Free')
    expect(source).not.toMatch(/price: '0'|שדה קבצים זמין במסלול החינמי|במסלול החינמי המגבלה היא עד 5MB|30MB אחסון/)
    expect(source).not.toContain("label: 'התחלה בחינם'")
  })

  it('uses real paid-tier byte limits rather than treating a numeric Free limit as entitlement', () => {
    for (const key of ['lite', 'basic', 'pro', 'enterprise'] as const) {
      const { limits } = FALLBACK_PLAN_MATRIX.tiers[key]
      expect(source).toContain(`${limits.file_size_bytes / 1_000_000} MB`)
      if (limits.workspace_storage_bytes !== null) {
        const bytes = limits.workspace_storage_bytes
        expect(source).toContain(bytes < 1_000_000_000
          ? `${bytes / 1_000_000} MB`
          : `${bytes / 1_000_000_000} GB`)
      }
    }
    expect(faqSource).toContain('ערך 5 MB אינו מפעיל')
    expect(faqSource).toContain('מגבלת ההעלאה בפועל עשויה להיות נמוכה')
    expect(faqSource).toContain('ללא חתימה וללא המשך לתהליך חתימה ללא הגבלה')
    expect(faqSource).toContain(`${FALLBACK_PLAN_MATRIX.tiers.free.limits.signed_submissions_limit} מסמכים חתומים בחודש קלנדרי`)
    expect(faqSource).toContain('Basic מוסיף שיתוף צוות')
  })

  it('explains protected minting versus bearer downloads without unsupported assurance claims', () => {
    expect(source).toContain('הפקת קישור הורדה בהטפסים שלי דורשת התחברות והרשאה')
    expect(source).toContain('למי שמחזיק בו גם ללא התחברות')
    expect(source).toContain('ללא חלון שמירה מוגדר אין מחיקה אוטומטית לפי גיל')
    expect(source).toContain('להגשות מוגנות')
    expect(source).toContain('עותקים חיצוניים')
    expect(source).not.toMatch(/הצפייה דורשת התחברות|AES-256|TLS 1\.2|כל הורדה או צפייה מתועדת|תאימות לחוק הישראלי|חשבונית מס/)
  })

  it('does not promise count enforcement, upload cancellation, universal preview or ingestion', () => {
    expect(faqSource).toContain('אין כאן הבטחה למינימום או למקסימום כמות')
    expect(source).toContain('אין הבטחה לתצוגה מקדימה לכל פורמט')
    expect(source).toContain('לא פענוח תוכן, OCR או קליטה אוטומטית')
    expect(source).toContain('העלאה ל-Formy אינה סנכרון אוטומטי')
    expect(source).not.toMatch(/יותר מ-70%|אפשר גם להגדיר מינימום וכמות מקסימלית|פס התקדמות לכל קובץ, עם אפשרות לביטול/)
    expect(source).not.toContain('החוויה זהה ב-iOS ובאנדרואיד')
    expect(source).not.toContain('חסימה אוטומטית של סיומות מסוכנות')
  })

  // 2026-11-20 (lane H, H1c): Microsoft is verdict 1 (docs/competitive/hosts.md), and the page's Microsoft and
  // Google Forms facts were read on 5 September, so the comparison section left with them.
  it('states no Microsoft or Google Forms product fact', () => {
    expect(source).not.toMatch(/microsoft: '|Request files|משיבים בתוך הארגון בלבד|OneDrive for Business|support\.microsoft\.com/)
    expect(source).not.toContain('5 בספטמבר')
    // /compare/microsoft-forms is a switching page out of the index since 2026-11-18.
    expect(source).not.toContain("to: '/compare/microsoft-forms'")
    expect(source).not.toContain('מה שמפיל הגשות')
  })

  it('keeps the shared visible/schema FAQ, route, canonical and auth reference contracts', () => {
    expect(source).toContain('v-for="(item, index) in faqItems"')
    expect(source).toContain('mainEntity: faqItems.value.map(')
    expect(source).toContain("middleware: ['root-redirect', 'self-hosted']")
    expect(source).toContain('`${seoOrigin.value}/features/file-upload`')
    expect(source).toContain("ref: 'features_file_upload'")
    expect(source).toContain("ref: 'features_file_upload_final'")
    expect(source).toContain("const lastUpdatedIso = '2026-11-20'")
  })
})
