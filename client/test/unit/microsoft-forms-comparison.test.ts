import { describe, expect, it } from 'vitest'
import { getComparisonPage } from '../../data/seo/comparison-pages.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { resolvePostAuthDestination } from '../../lib/auth/post-auth-destination'

const page = getComparisonPage('microsoft-forms')!
const copy = JSON.stringify(page)
const row = (feature: string) => page.matrixRows.find(item => item.feature === feature)!

describe('Microsoft Forms external-document buyer fit', () => {
  it('keeps the existing owner and leads with the external upload job and paid prerequisite', () => {
    expect(page.title).toContain('מחוץ לארגון')
    expect(page.metaTitle).toContain('העלאת קבצים מחוץ לארגון')
    expect(page.metaDescription).toContain('מ-Lite')
    expect(page.subtitle).toContain('לא ב-Free')
    expect(page.primaryCta).not.toContain('בחינם')
    expect(page.verifiedOn).toBe('17 באוקטובר 2026')
    expect(copy).not.toMatch(/מוגבל ותלוי ב-365|יכולות עסקיות אמיתיות|מה שמפיל הגשות/)
  })

  it('separates public responses, personal creator accounts and internal-only upload questions', () => {
    expect(row('טופס ציבורי ללא קבצים').competitor).toContain('Anyone can respond')
    expect(row('טופס ציבורי ללא קבצים').competitor).toContain('ללא התחברות')
    expect(row('קבצים ממשיבים מחוץ לארגון').competitor).toContain('Specific people in my organization')
    expect(row('קבצים ממשיבים מחוץ לארגון').competitor).toContain('חיצוני לבדו אינו מספיק')
    expect(page.intro).toContain('חשבון Microsoft אישי')
    expect(copy).not.toContain('דורש חשבון Microsoft\'')
  })

  it('credits documented Microsoft sizes, categories, automation and a files-only alternative', () => {
    expect(row('סוגי קבצים וכמות').competitor).toContain('10 קבצים')
    for (const type of ['Word', 'Excel', 'PPT', 'PDF', 'Image', 'Video', 'Audio']) {
      expect(row('סוגי קבצים וכמות').competitor).toContain(type)
    }
    expect(row('גודל קובץ ואחסון ב-Formy').competitor).toMatch(/10 MB.*100 MB.*1 GB/)
    expect(row('אוטומציות ותהליכי אישור').competitor).toContain('Get response details')
    const wins = JSON.stringify(page.whenCompetitorWins)
    expect(wins).toContain('Power Automate')
    expect(wins).toContain('Request files')
    expect(wins).toContain('Anyone')
    expect(wins).toContain('בלי חשבון')
    expect(wins).toContain('מדיניות ארגונית')
  })

  it('ties the paid file and workspace limits to the existing plan matrix', () => {
    expect(FALLBACK_PLAN_MATRIX.tiers.free.features.file_upload).toBe(false)
    const limits = row('גודל קובץ ואחסון ב-Formy').formy
    expect(limits).toContain('מכסה מוגדרת אינה הוכחת קבלה מקצה לקצה')
    for (const key of ['lite', 'basic', 'pro'] as const) {
      const tier = FALLBACK_PLAN_MATRIX.tiers[key]
      expect(tier.features.file_upload).toBe(true)
      expect(limits).toContain(`${tier.limits.file_size_bytes / 1_000_000} MB`)
      const storage = tier.limits.workspace_storage_bytes
      expect(limits).toContain(storage < 1_000_000_000
        ? `${storage / 1_000_000} MB`
        : `${storage / 1_000_000_000} GB`)
    }
    const free = page.faqs.find(item => item.question.includes('ב-Free'))!.answer
    expect(free).toMatch(/^לא\./)
    expect(free).toContain('5 MB בהגדרות אינו זכאות')
    expect(free).toContain('ללא המשך לתהליך חתימה ללא הגבלה')
    expect(free).toContain(`${FALLBACK_PLAN_MATRIX.tiers.free.limits.signed_submissions_limit} מסמכים חתומים`)
    expect(copy).not.toMatch(/חשבונית מס|זול יותר|תשלום שנגבה|הכנסה מובטחת/)
  })

  it('reuses an exact template handoff for new and returning accounts without a new collector', () => {
    const slug = 'customer-onboarding-form-template'
    expect(page.templateLinks.some(link => link.to === `/templates/${slug}`)).toBe(true)
    const entry = page.templateLinks.find(link => link.to.startsWith('/register?'))!
    const url = new URL(entry.to, 'https://formy.co.il')
    expect(url.searchParams.get('template')).toBe(slug)
    expect(url.searchParams.get('ref')).toBe('compare_microsoft-forms')
    for (const isNewUser of [true, false]) {
      expect(resolvePostAuthDestination({
        isNewUser,
        template: url.searchParams.get('template'),
        templateRef: url.searchParams.get('ref'),
      })).toEqual({
        name: 'forms-create',
        query: { template: slug, ref: 'compare_microsoft-forms' },
      })
    }
  })

  it('requires real recipient completion, rejection checks and a clean second instance', () => {
    const steps = page.migrationSteps.map(step => step.body).join('\n')
    for (const requirement of [
      'Lite ומעלה', 'שאינו מחובר', 'בנייד', 'נמען בדיקה שני',
      'קובץ גדול מדי', 'סוג לא מורשה', 'ללא הקבצים', 'הורידו את הקובץ הנכון',
    ]) {
      expect(steps).toContain(requirement)
    }
  })

  it('keeps access, retention, file-count and downstream-processing limitations explicit', () => {
    expect(copy).toContain('קישור חתום תקף יכול להוריד')
    expect(copy).toContain('ללא חלון שמירה מוגדר אין מחיקה אוטומטית')
    expect(copy).toContain('להגשות מוגנות')
    expect(copy).toContain('אין כאן הבטחה לתקרת כמות ניתנת להגדרה')
    expect(copy).toContain('אינו פענוח OCR')
    expect(copy).toContain('אין ייבוא אוטומטי')
    expect(copy).not.toMatch(/הצפייה דורשת התחברות|חסכון מובטח|70%|AES-256/)
  })

  it('links current primary evidence and avoids an uncorrected upload marketing handoff', () => {
    for (const path of [
      '/forms/add-questions-that-allow-for-file-uploads-in-microsoft-forms',
      '/forms/send-a-form-and-collect-responses',
      '/onedrive/create-a-file-request',
      '/sharepoint/enable-file-requests',
      '/power-automate/forms/popular-scenarios',
    ]) {
      expect(page.guideLinks.some(link => link.to.includes(path))).toBe(true)
    }
    expect(page.guideLinks.some(link => link.to === '/pricing')).toBe(true)
  })
})
