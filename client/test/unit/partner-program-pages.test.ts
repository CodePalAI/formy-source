import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  PARTNER_COMMISSION_MONTHS,
  PARTNER_COMMISSION_PERCENT,
  PARTNER_NOTICE_DAYS,
  PARTNER_PAYOUT_THRESHOLD_ILS,
  PARTNER_TERMS,
  PARTNER_TERMS_EFFECTIVE_DATE,
} from '../../data/partners/terms.js'
import { PROVENANCE_EXEMPT_PATHS, STATIC_PAGE_PROVENANCE } from '../../data/seo/page-provenance.js'
import {
  INDEXABLE_STATIC_MARKETING_PATHS,
  NOINDEX_ROUTE_RULE_PATTERNS,
  pathIsInSitemapExclude,
} from '../../lib/seo/indexability-contract.js'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')

const partners = read('pages/partners/index.vue')
const terms = read('pages/partners/terms.vue')
const statement = read('../api/app/Service/Partners/PartnerStatement.php')
const constant = (name: string) => Number(statement.match(new RegExp(`const ${name} = (\\d+);`))?.[1])

describe('the published partner terms', () => {
  it('pays what the monthly statement computes', () => {
    expect(PARTNER_COMMISSION_PERCENT).toBe(constant('COMMISSION_BASIS_POINTS') / 100)
    expect(PARTNER_COMMISSION_MONTHS).toBe(constant('COMMISSION_MONTHS'))
    expect(PARTNER_PAYOUT_THRESHOLD_ILS).toBe(constant('PAYOUT_THRESHOLD_MINOR') / 100)
    expect([PARTNER_COMMISSION_PERCENT, PARTNER_COMMISSION_MONTHS, PARTNER_PAYOUT_THRESHOLD_ILS, PARTNER_NOTICE_DAYS])
      .toEqual([20, 24, 200, 30])
    expect(PARTNER_TERMS_EFFECTIVE_DATE).toBe('2026-10-18')
  })

  it('states every term the owner published, in the summary both pages share', () => {
    const summary = PARTNER_TERMS.map((term) => term.body).join('\n')
    for (const phrase of [
      '20% מכל תשלום', 'בלי מע״מ ובניכוי החזרים', '24 חודשים מיום ההרשמה',
      'ההרשמה הראשונה', 'באותה לשונית', 'Google', 'חשבון שכבר קיים לא משויך מחדש',
      'ב-1 בכל חודש', 'העברה בנקאית כנגד חשבונית מס', '200 ₪', 'עובר לחודש הבא',
      'גילוי נאות', 'rel="sponsored"', '"Formy"', '"פורמי"', 'הפניה עצמית', 'formy.co.il',
      '30 יום', 'העמלה שנצברה עד מועד הסיום משולמת',
    ]) {
      expect(summary, phrase).toContain(phrase)
    }
  })
})

describe('/partners', () => {
  it('replaces the "being set up" wording with the published terms', () => {
    for (const retired of ['התוכנית בהקמה', 'התנאים נקבעים יחד עם השותפים הראשונים', 'התנאים עדיין לא נקבעו', 'noindex']) {
      expect(partners, retired).not.toContain(retired)
    }
    expect(partners).toContain('data-testid="partners-terms-summary"')
    expect(partners).toContain("'20% מהתשלומים של לקוחות שהפניתם, במשך 24 חודשים'")
    expect(partners).toContain("q: 'מה מקבלים כשותפים?'")
    expect(partners).toContain("a: '20% מכל תשלום שלקוח שהפניתם משלם ל-Formy, בלי מע״מ ובניכוי החזרים")
    expect(partners.match(/path: '\/partners\/terms'/g)?.length).toBeGreaterThanOrEqual(3)
  })

  it('keeps the application band and the personal link explanation', () => {
    expect(partners).toContain('source="partners_apply"')
    expect(partners).toContain('anchor-id="partner-apply"')
    expect(partners).toContain('formy.co.il/?ref=<span class="font-semibold text-brand-700">partner_example</span>')
    expect(partners).toContain('כדי שההרשמה תירשם על שמכם, היא צריכה לקרות באותה לשונית בדפדפן שבה נפתח הקישור.')
    expect(partners).toContain('הקישור נוגע רק להרשמות חדשות. חשבון קיים לא משויך מחדש.')
  })
})

describe('/partners/terms', () => {
  it('is a full Hebrew terms page with one h1, its dates and every section', () => {
    expect(terms.match(/<h1\b/g)).toHaveLength(1)
    expect(terms).toContain('dir="rtl"')
    expect(terms).toContain('useOpnSeoMeta({')
    expect(terms).toContain("const pageHeading = 'תנאי תוכנית השותפים של Formy'")
    for (const id of ['summary', 'parties', 'attribution', 'commission', 'statement', 'rules', 'ending', 'contact']) {
      expect(terms, id).toContain(`id="${id}"`)
    }
    for (const phrase of [
      'מופעלת על ידי {{ FORMY_OPERATOR_NAME }}, עוסק מורשה בישראל',
      'ההרשמה משויכת לקישור האחרון שנפתח',
      'העמלה עליו מקוזזת',
      'בדוח של החודש שבו ההחזר אושר',
      'rel="sponsored"',
      'בהודעה של {{ PARTNER_NOTICE_DAYS }} יום מראש',
      'sales@formy.co.il',
    ]) {
      expect(terms, phrase).toContain(phrase)
    }
    expect(terms).toContain(':datetime="PARTNER_TERMS_EFFECTIVE_DATE"')
  })

  it('is a legal page: no AI provenance note, and exempt from page provenance', () => {
    expect(terms).not.toContain('<ContentProvenanceNote')
    expect(PROVENANCE_EXEMPT_PATHS).toHaveProperty('/partners/terms')
    expect(STATIC_PAGE_PROVENANCE['/partners']?.lastVerified).toBe('2026-10-18')
  })

  it('is indexed and in the sitemap with /partners', () => {
    for (const path of ['/partners', '/partners/terms']) {
      expect(INDEXABLE_STATIC_MARKETING_PATHS, path).toContain(path)
      expect(pathIsInSitemapExclude(path), path).toBe(false)
      expect(NOINDEX_ROUTE_RULE_PATTERNS, path).not.toContain(path)
    }
  })
})
