import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'
import { isFormyOwned } from '../../lib/templates/formy-owned.js'
import { extractFormulaReferences, resolveLiveComputedValues } from '../../lib/forms/computed/timeDifference.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { PLAN_TIER_LABELS } from '../../lib/billing/plan-presentation.js'
import { extractAnchorIds, resolveJumpLinks } from '../../lib/seo/jump-links.js'
import { demoteHeadings } from '../../lib/seo/demote-headings.js'

// The price quote is a Formy-owned template: its file is the whole definition,
// and the page, the editor and the API all read it. These are the promises its
// page makes about the form, checked against the form itself.
const slug = 'price-quote-form-template'
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const readApi = (path: string) => readFileSync(new URL(`../../../api/${path}`, import.meta.url), 'utf8')
const file = JSON.parse(read(`data/templates/content/${slug}.json`))
// The records come from plain JS and JSON, so tsc knows them only as `{}`.
const record = (ownTemplateContentHe as Record<string, any>)[slug]
const fields: any[] = record.structure.properties
const field = (id: string) => fields.find(property => property.id === id)
const answer = (question: string) => record.questions.find((item: any) => item.question === question)?.answer ?? ''
const { free, lite, basic, pro, enterprise: unlimited } = FALLBACK_PLAN_MATRIX.tiers

// [id, type, name, required], in the order the business fills them in.
const FIELDS = [
  ['pq-intro', 'nf-text', 'הצעת מחיר חדשה', false],
  ['pq-supplier', 'text', 'פרטי העסק', false],
  ['pq-number', 'text', 'מספר הצעה', false],
  ['pq-date', 'date', 'תאריך ההצעה', true],
  ['pq-section-client', 'nf-text', 'הלקוח', false],
  ['pq-client-type', 'select', 'סוג הלקוח', true],
  ['pq-client-name', 'text', 'שם הלקוח או החברה', true],
  ['pq-client-email', 'email', 'מייל', true],
  ['pq-client-phone', 'phone_number', 'טלפון', false],
  ['pq-site', 'text', 'כתובת לביצוע', false],
  ['pq-section-quote', 'nf-text', 'ההצעה', false],
  ['pq-subject', 'text', 'נושא ההצעה', true],
  ['pq-scope', 'text', 'מה כלול בהצעה', true],
  ['pq-excluded', 'text', 'לא כלול בהצעה', false],
  ['pq-schedule', 'text', 'מועד ואופן הביצוע', false],
  ['pq-warranty', 'text', 'אחריות', false],
  ['pq-section-price', 'nf-text', 'מחיר ותשלום', false],
  ['pq-amount', 'number', 'המחיר (₪)', true],
  ['pq-vat-rate', 'select', 'שיעור המע״מ', true],
  ['pq-vat', 'computed', 'סכום המע״מ (₪)', false],
  ['pq-total', 'computed', 'סה״כ לתשלום (₪)', false],
  ['pq-payment', 'select', 'תנאי תשלום', false],
  ['pq-valid-until', 'date', 'ההצעה בתוקף עד', true],
  ['pq-section-terms', 'nf-text', 'תנאים', false],
  ['pq-terms', 'text', 'תנאים נוספים', false],
  ['pq-privacy', 'text', 'הפרטים שלכם', false],
]

const fieldTable = (template: any) => template.structure.properties
  .map(({ id, type, name, required }: any) => [id, type, name, required ?? false])

const options = (id: string) => field(id).select.options.map(({ id: optionId, name, score }: any) => [optionId, name, score])
const optionName = (id: string, optionId: string) => field(id).select.options.find((option: any) => option.id === optionId).name

describe('price quote form template', () => {
  it('is a Formy-owned template, so no API row or legacy fallback defines it', () => {
    expect(isFormyOwned(file)).toBe(true)
    expect(file).toMatchObject({ origin: 'formy', replaced: 'formy_db' })
    expect(isFormyOwned(record)).toBe(true)
  })

  it('lays out the quote the business fills in, in Hebrew and right to left', () => {
    expect(record.structure).toMatchObject({ language: 'he', layout_rtl: true })
    expect(fieldTable(record)).toEqual(FIELDS)
    expect(new Set(fields.map(property => property.id)).size).toBe(FIELDS.length)
    expect(field('pq-supplier')).toMatchObject({ disabled: true })
    expect(field('pq-supplier').prefill).toContain('[שם העסק]')
    expect(field('pq-privacy')).toMatchObject({ disabled: true })
  })

  it.each(['absent', 'legacy', 'reordered'])('renders the same fields whatever the %s base holds', (source) => {
    const legacy = {
      slug,
      structure: {
        properties: [
          { id: 'd1f2a3b4-0018-4c10-9d31-310000000018', type: 'signature', name: 'Signature and Stamp of the Service Provider', required: false },
          { id: 'price-quote-customer-email', type: 'email', name: 'Customer Email', required: false },
        ],
      },
    }
    const base = source === 'absent'
      ? { slug }
      : source === 'legacy' ? legacy : { slug, structure: { properties: [...structuredClone(fields)].reverse() } }
    const before = JSON.stringify(base)
    const once = localizeTemplateForLocale(base)
    expect(fieldTable(once)).toEqual(FIELDS)
    expect(localizeTemplateForLocale(once)).toEqual(once)
    expect(JSON.stringify(base)).toBe(before)
  })

  it('offers short single choices as buttons, with scores only where a formula reads them', () => {
    for (const id of ['pq-client-type', 'pq-vat-rate', 'pq-payment']) {
      expect(field(id)).toMatchObject({ type: 'select', without_dropdown: true })
    }
    expect(options('pq-client-type')).toEqual([
      ['pq-client-type-private', 'לקוח פרטי (המחיר כולל מע״מ)', 0],
      ['pq-client-type-business', 'עסק (המחיר לפני מע״מ)', 1],
    ])
    expect(options('pq-vat-rate')).toEqual([
      ['pq-vat-rate-standard', '18%', 18],
      ['pq-vat-rate-exempt', 'ללא מע״מ (עוסק פטור)', 0],
    ])
    expect(field('pq-vat-rate').prefill).toBe('18%')
    expect(options('pq-payment')).toEqual([
      ['pq-payment-advance', 'תשלום מלא מראש', undefined],
      ['pq-payment-deposit', 'מקדמה, והיתרה בסיום העבודה', undefined],
      ['pq-payment-on-completion', 'תשלום מלא בסיום העבודה', undefined],
      ['pq-payment-net-30', 'שוטף + 30', undefined],
      ['pq-payment-net-60', 'שוטף + 60', undefined],
      ['pq-payment-milestones', 'לפי שלבי העבודה', undefined],
    ])
  })

  it('computes VAT and the total only from fields the quote has', () => {
    const inputIds = new Set(fields.filter(property => property.type !== 'computed').map(property => property.id))
    for (const id of ['pq-vat', 'pq-total']) {
      expect(extractFormulaReferences(field(id).formula).sort()).toEqual(['pq-amount', 'pq-client-type', 'pq-vat-rate'])
      for (const reference of extractFormulaReferences(field(id).formula)) expect(inputIds.has(reference)).toBe(true)
    }
  })

  it.each([
    ['a business, price before VAT', 'pq-client-type-business', 'pq-vat-rate-standard', 10000, 1800, 11800],
    ['a private customer, price including VAT', 'pq-client-type-private', 'pq-vat-rate-standard', 11800, 1800, 11800],
    ['a private customer, a smaller price', 'pq-client-type-private', 'pq-vat-rate-standard', 2360, 360, 2360],
    ['an exempt dealer quoting a business', 'pq-client-type-business', 'pq-vat-rate-exempt', 5000, 0, 5000],
    ['an exempt dealer quoting a private customer', 'pq-client-type-private', 'pq-vat-rate-exempt', 5000, 0, 5000],
    ['VAT inside a price, rounded to the agora', 'pq-client-type-private', 'pq-vat-rate-standard', 100, 15.25, 100],
    ['VAT on top of a price, rounded to the agora', 'pq-client-type-business', 'pq-vat-rate-standard', 99.99, 18, 117.99],
  ])('shows the VAT and total while typing for %s', (_label, clientType, vatRate, amount, vat, total) => {
    const values = resolveLiveComputedValues(record.structure, {
      'pq-client-type': optionName('pq-client-type', clientType),
      'pq-vat-rate': optionName('pq-vat-rate', vatRate),
      'pq-amount': amount,
    })
    expect(values).toEqual({ 'pq-vat': vat, 'pq-total': total })
  })

  it('leaves the VAT and total empty until there is a price', () => {
    expect(resolveLiveComputedValues(record.structure, {
      'pq-client-type': optionName('pq-client-type', 'pq-client-type-business'),
      'pq-vat-rate': field('pq-vat-rate').prefill,
    })).toEqual({})
  })

  it('ships no signature and no signing round, and has one customer email a round can use', () => {
    expect(fields.filter(property => property.type === 'signature')).toEqual([])
    expect(Object.keys(record.structure).filter(key => key.startsWith('signing'))).toEqual([])
    expect(fields.filter(property => property.type === 'email')).toEqual([
      expect.objectContaining({ id: 'pq-client-email', required: true }),
    ])
    expect(field('pq-client-email').hidden).not.toBe(true)
    expect(record.structure.pdf_settings).toEqual({
      enabled: true, show_on_thank_you: true, include_signature_certificate: true,
    })
  })

  it('fits the Free plan, and the page states the plans as they are', () => {
    expect(fields.length).toBeLessThanOrEqual(free.limits.fields_per_form)
    for (const tier of Object.values(FALLBACK_PLAN_MATRIX.tiers)) {
      expect(tier.features.signing_flows).toBe(true)
      expect(tier.limits.max_signing_steps ?? Infinity).toBeGreaterThanOrEqual(1)
    }
    expect(record.description).toContain('הסבב זמין בכל המסלולים, גם במסלול החינמי')

    expect([free, lite, basic, pro, unlimited].map(tier => tier.name)).toEqual(['Free', 'Lite', 'Basic', 'Pro', 'Unlimited'])
    // The page names the plans as the billing screen does.
    expect(PLAN_TIER_LABELS).toMatchObject({ free: 'חינמי', lite: 'לייט', basic: 'בייסיק', pro: 'פרו', enterprise: 'ללא הגבלה' })
    expect(JSON.stringify(record)).not.toMatch(/במסלול (?:Free|Lite|Basic|Pro|Unlimited)|ממסלול (?:Lite|Basic|Pro)/)
    expect(free.limits).toMatchObject({ signed_submissions_limit: 5, signed_submissions_window: 'month' })
    expect(lite.limits.signed_submissions_limit).toBe(25)
    expect(basic.limits.signed_submissions_limit).toBe(150)
    expect(pro.limits.signed_submissions_limit).toBe(500)
    expect(unlimited.limits.signed_submissions_limit).toBeNull()
    expect(answer('מה ההבדל בין אישור של הלקוח לחתימה שלו?')).toContain(
      'עד 5 מסמכים חתומים בחודש במסלול החינמי, 25 במסלול לייט, 150 במסלול בייסיק ו-500 במסלול פרו, ובמסלול ללא הגבלה אין מכסה',
    )
    expect(record.description).toContain(
      '5 בחודש במסלול החינמי, 25 במסלול לייט, 150 במסלול בייסיק ו-500 במסלול פרו, ובמסלול ללא הגבלה אין מכסה',
    )
    // A paid tier counts per billing period, and an annual period pools twelve months.
    expect([lite, basic, pro].map(tier => tier.limits.signed_submissions_window)).toEqual(['period', 'period', 'period'])
    const planPolicy = readApi('app/Service/Plans/PlanPolicy.php')
    expect(planPolicy).toContain("=== 'yearly' ? 12 : 1;")
    expect(planPolicy).toContain('return (int) $limit * max(1, $months);')
    expect(answer('מה ההבדל בין אישור של הלקוח לחתימה שלו?'))
      .toContain('בחיוב שנתי המכסה נספרת לשנה כולה: פי 12 מהמכסה החודשית')

    expect(free.features).toMatchObject({ generated_ids: false, email_advanced_recipients: false, repeatable_groups: false })
    expect(lite.features).toMatchObject({ generated_ids: true, email_advanced_recipients: true, repeatable_groups: false })
    expect(basic.features.repeatable_groups).toBe(true)
    expect(JSON.parse(read('data/blocks_types.json')).repeater)
      .toMatchObject({ title: 'רשימת פריטים', required_feature: 'repeatable_groups' })
    expect(record.description).toContain('השדה "רשימת פריטים", שחוזר לכל פריט, זמין ממסלול בייסיק')
    expect(answer('אפשר להשתמש בתבנית במסלול החינמי?'))
      .toContain('מספור אוטומטי של הצעות ושליחה אוטומטית של עותק למייל של הלקוח כבר בשמירת ההצעה זמינים ממסלול לייט')
  })

  it('tells a quote from an invoice, names the documents Morning can issue from a quote, and denies only receipts', () => {
    expect(JSON.parse(read('data/forms/integrations.json')).morning).toMatchObject({
      name: 'מורנינג (חשבונית ירוקה)', required_tier: 'basic', required_feature: 'morning_integration',
    })
    expect([free, lite, basic, pro, unlimited].map(tier => tier.features.morning_integration))
      .toEqual([false, false, true, true, true])
    expect(readApi('config/morning.php')).toContain("'allowed_document_types' => [10, 300, 305],")
    const panel = read('components/open/integrations/MorningIntegration.vue')
    for (const label of ['הצעת מחיר (10)', 'חשבון עסקה / פרופורמה (300)', 'חשבונית מס (305)']) {
      expect(panel).toContain(label)
    }
    expect(panel).toContain('מסמך שהופק אי אפשר לערוך או למחוק — אפשר רק להוציא מסמך מבטל')
    // Issued when the quote is saved: the listener answers FormSubmitted, and neither it nor the job it
    // dispatches waits for the round.
    const listener = readApi('app/Listeners/Forms/IssueMorningDocuments.php')
    expect(listener).toContain('public function handle(FormSubmitted $event): void')
    expect(listener).toContain('IssueMorningDocumentJob::dispatch(')
    expect(listener).not.toMatch(/signing|participant/i)
    const job = readApi('app/Jobs/Morning/IssueMorningDocumentJob.php')
    expect(job).toContain('class IssueMorningDocumentJob implements ShouldQueue')
    expect(job).not.toMatch(/signing|participant/i)

    expect(record.description).toContain(
      'הצעת המחיר אינה חשבונית, ואת החשבונית מפיקים בנפרד. Formy לא מפיקה קבלות.',
    )
    expect(record.description).toContain('Formy לא מפיקה קבלות. ממסלול בייסיק יש ב-Formy חיבור למורנינג (חשבונית ירוקה)')
    expect(record.description).toContain('הצעת מחיר, חשבון עסקה או חשבונית מס')
    expect(record.description).toContain('המסמך מופק כבר בשמירה, לפני שהלקוח מחליט')
    // What Morning does with an issued document, as its help center says
    // (change-invoice, tax-invoice-cancel, proforma-invoice-cancel), listed in
    // the page's sources.
    expect(record.description).toContain('Formy לא עורכת או מוחקת אותו, וגם במורנינג מסמך שהופק לא משתנה: חשבונית מס מבטלים בחשבונית זיכוי, והצעת מחיר או חשבון עסקה סוגרים.')
    // Formy's own Morning guide: start with a quote (type 10), which is not a tax invoice.
    expect(readFileSync(new URL('../../../docs/morning-integration-admin-guide-he.md', import.meta.url), 'utf8'))
      .toContain('התחילו בטופס שמפיק **הצעת מחיר (סוג 10)**: מסמך שאינו חשבונית מס.')
    expect(panel).toContain('label="סוג מסמך"')
    expect(record.description).toContain('לכן בשדה "סוג מסמך" בוחרים בהתחלה "הצעת מחיר (10)", שאינה חשבונית מס.')
    expect(JSON.stringify(record)).not.toMatch(/לא מפיקה חשבוניות|מפיקים בתוכנה אחרת/)
  })

  it('says what the decision certificate prints: the step name, never the customer-name answer', () => {
    expect(JSON.parse(read('i18n/lang/he.json')).editor.signing.step_label).toBe('שם השלב')
    expect(readApi('app/Services/Pdf/SubmissionPdfRenderer.php'))
      .toContain("'name' => $participant->name ?: $participant->label,")
    // The step name, or a name a bulk send's signer list supplies for that
    // signer; never an answer from the submitted form.
    const flow = readApi('app/Services/Signing/SigningFlowService.php')
    expect(flow).toContain("'name' => self::overrideName($override) ?? $step->assigned_name,")
    expect(flow).toContain("'name' => array_key_exists('name', $plan) ? $plan['name'] : $step->assigned_name,")

    expect(record.description).toContain('בשדה "שם השלב" כותבים "הלקוח"')
    expect(record.description).toContain('תעודה עם המייל של הלקוח, ההחלטה, מועד ההחלטה וההערה שכתב')
    expect(record.description).toContain('השם שבשדה "שם הלקוח או החברה" לא נכנס לתעודה, ובמקומו מופיע שם השלב, "הלקוח"')
    expect(record.description).not.toContain('תעודה עם שם הלקוח')
  })

  it('answers the format and validity questions within the FAQ cap', () => {
    expect(record.questions).toHaveLength(10)
    expect(answer('הצעת מחיר בוורד, באקסל או בטופס אונליין: מה ההבדל?')).toContain('מחולל הצעת המחיר של Formy')
    expect(answer('האם הצעת מחיר מחייבת את העסק, ולכמה זמן?'))
      .toContain('ואם לא נקבעה תקופה, תוך זמן סביר (סעיף 8(א) לחוק החוזים)')
  })

  it('cites the laws from Wikisource\'s consolidated texts, which agents may read, and states them as they read', () => {
    const page = JSON.parse(read(`data/templates/pages/${slug}.json`))
    // Nevo's robots.txt disallows every path and the Knesset's site is behind a
    // bot challenge (docs/seo/official-forms/hosts.md), so no agent reads them.
    expect(JSON.stringify(record) + JSON.stringify(page)).not.toMatch(/nevo\.co\.il|knesset\.gov\.il/)
    expect(page.sources.map((source: any) => source.url)).toEqual([
      'https://he.wikisource.org/wiki/חוק_החוזים_(חלק_כללי)#סעיף_2',
      'https://he.wikisource.org/wiki/חוק_הגנת_הצרכן#סעיף_14ג',
      'https://www.gov.il/he/pages/vat-history',
      'https://www.gov.il/BlobFolder/dynamiccollectorresultitem/represent-info-051224-2/he/vat_represent-info-051224-2.pdf',
      'https://he.wikisource.org/wiki/חוק_מס_ערך_מוסף#סעיף_31',
      'https://he.wikisource.org/wiki/חוק_חתימה_אלקטרונית#סעיף_3א',
      'https://he.wikisource.org/wiki/חוק_הגנת_הפרטיות#סעיף_11',
      'https://www.greeninvoice.co.il/help-center/change-invoice/',
      'https://www.greeninvoice.co.il/help-center/tax-invoice-cancel/',
      'https://www.greeninvoice.co.il/help-center/proforma-invoice-cancel/',
    ])
    for (const source of page.sources.filter((source: any) => source.url.startsWith('https://he.wikisource.org/wiki/'))) {
      expect(source.title).toMatch(/\(נוסח לא רשמי, גרסה \d+\)$/)
    }
    // VAT Law s.31(3): an exempt dealer's transactions are exempt from tax.
    expect(record.description).toContain('<a href="https://he.wikisource.org/wiki/חוק_מס_ערך_מוסף#סעיף_31">סעיף 31(3) לחוק מס ערך מוסף</a> מונה בין העסקאות הפטורות ממס "עסקאות של עוסק פטור,')
    expect(record.description).toContain('<a href="https://www.gov.il/he/pages/vat-history">')
    // Consumer Protection Law s.14C(a)(1): the dealer's name, identity number and address.
    expect(record.description).toContain('שם העוסק, מספר הזהות שלו והכתובת')
    expect(record.description).not.toContain('מספר הזהות או העוסק')
    // Privacy Protection Law s.11(2a): who holds the data and how to reach them, and the notice names both.
    expect(record.description).toContain('מי שומר אותם ואיך פונים אליו')
    expect(field('pq-privacy').prefill).toMatch(/^\[שם העסק\] שומר .*\[מייל או טלפון\]\.$/)
  })

  it('starts the next quote from the prefills, as the page says', () => {
    expect(record.structure).toMatchObject({ re_fillable: true, re_fill_button_text: 'הכנת הצעה נוספת' })
    expect(field('pq-date')).toMatchObject({ prefill_today: true })
    expect(record.description).toContain(
      'הטופס נפתח מחדש בלי הפרטים של ההצעה הקודמת, ועם מה שממולא מראש, כמו פרטי העסק ותאריך היום',
    )
    expect(record.description).not.toContain('נפתח ריק')
  })

  it('links its own sections, and none of the old page’s chips resolve into it', () => {
    const body = demoteHeadings(record.description, 1)
    expect([...extractAnchorIds(body)]).toEqual([
      'quote-who', 'quote-how', 'quote-fields', 'quote-vat', 'quote-approval',
      'quote-pdf', 'quote-law', 'quote-setup', 'quote-limits', 'quote-related',
    ])
    const pageSource = read('pages/templates/[slug].vue')
    const start = pageSource.indexOf('const priceQuoteJumpLinks = [')
    const legacyHrefs = start === -1
      ? []
      : [...pageSource.slice(start, pageSource.indexOf('\n]', start)).matchAll(/href:\s*'([^']+)'/g)].map(match => match[1])
    const legacyLinks = legacyHrefs.map(href => ({ label: href, href }))
    expect(resolveJumpLinks(legacyLinks, body)).toEqual([])
    expect(record.description).toContain('/tools/price-quote-generator')
  })
})
