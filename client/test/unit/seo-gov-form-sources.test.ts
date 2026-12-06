import { readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, ownTemplateContentHe } from '../support/template-content.js'
import { isOwnedTemplateSlug } from '../support/template-ownership.js'
import {
  GOV_FORM_HUB_CHECKS,
  GOV_FORM_SOURCES,
  GOV_FORM_SOURCES_VERIFIED_ON,
  getGovFormSource,
} from '../../data/seo/gov-form-sources.js'

// Guards the gov-form official-source registry used for source attribution on
// /templates/form-XXX pages. These are structural checks, not manual factchecking
// or proof that an official source approved Formy's current content. Prevents the
// classic freshness-sweep regressions: a slug added to the page's
// `isGovernmentFormTemplate` set but missing from the registry, a malformed /
// non-official source URL, or a verified-on date that is malformed or set in
// the future (which would fabricate freshness — the thing Google's lastmod
// guidance explicitly warns against).

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (relativePath: string) => readFileSync(resolve(clientRoot, relativePath), 'utf8')

const isValidIso = (value: unknown) =>
  typeof value === 'string' && value.length > 0 && !Number.isNaN(new Date(value).getTime())

const isOfficialGovUrl = (value: unknown) => {
  if (typeof value !== 'string' || !value) return false
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:') return false
  // gov.il (incl. www.gov.il) and btl.gov.il (National Insurance) only.
  return parsed.hostname === 'gov.il' || parsed.hostname.endsWith('.gov.il')
}

// The exact set of gov-form template slugs the page treats as government forms,
// derived from `isGovernmentFormTemplate` + each `isFormXXXTemplate` definition,
// so the registry can never silently drift out of sync with the component.
const componentGovFormSlugs = (() => {
  const src = read('pages/templates/[slug].vue')
  const govLine = src.split('\n').find((line) => line.includes('const isGovernmentFormTemplate = computed')) || ''
  const boolNames = [...govLine.matchAll(/is(?:Form\w+)Template(?=\.value)/g)].map((match) => match[0])
  const slugs = new Set<string>()
  for (const boolName of boolNames) {
    const re = new RegExp(`const ${boolName}\\s*=\\s*computed\\(\\(\\)\\s*=>\\s*legacySlug\\.value\\s*===\\s*'([^']+)'`)
    const match = src.match(re)
    if (match) slugs.add(match[1])
  }
  return slugs
})()

describe('gov-form official-source registry', () => {
  it('sanity-checks the slug extraction from the template page', () => {
    // If this fails the regex above drifted; the coverage test below would be meaningless.
    expect(componentGovFormSlugs.size).toBeGreaterThanOrEqual(8)
    expect(componentGovFormSlugs.has('form-101')).toBe(true)
    expect(componentGovFormSlugs.has('form-135')).toBe(true)
  })

  it('covers exactly the gov-form template slugs the page treats as government forms', () => {
    const registrySlugs = Object.keys(GOV_FORM_SOURCES).sort()
    expect(registrySlugs).toEqual([...componentGovFormSlugs].sort())
  })

  it('gives every entry a real authority, boolean tax-year flag and official gov.il source URLs', () => {
    for (const [slug, entry] of Object.entries(GOV_FORM_SOURCES)) {
      expect(typeof entry.authority, slug).toBe('string')
      expect(entry.authority.trim().length, slug).toBeGreaterThan(0)
      expect(typeof entry.taxYearForm, slug).toBe('boolean')
      expect(isOfficialGovUrl(entry.officialUrl), `${slug} officialUrl: ${entry.officialUrl}`).toBe(true)
      // pdfUrl is optional, but when present must also be an official gov.il URL.
      if (entry.pdfUrl !== null) {
        expect(isOfficialGovUrl(entry.pdfUrl), `${slug} pdfUrl: ${entry.pdfUrl}`).toBe(true)
      }
    }
  })

  it('uses רשות המסים / הביטוח הלאומי authorities consistent with the form', () => {
    // form-250 is the only National-Insurance form in the cluster; the rest are Tax Authority.
    // National Insurance publishes as "הביטוח הלאומי"; the statutory name stays in JSON-LD alternateName.
    expect(GOV_FORM_SOURCES['form-250'].authority).toBe('הביטוח הלאומי')
    expect(GOV_FORM_SOURCES['form-101'].authority).toContain('רשות המסים')
  })

  it('exposes a verified-on date that is a real ISO date and never set in the future', () => {
    expect(GOV_FORM_SOURCES_VERIFIED_ON).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(isValidIso(GOV_FORM_SOURCES_VERIFIED_ON)).toBe(true)
    const verified = new Date(`${GOV_FORM_SOURCES_VERIFIED_ON}T00:00:00Z`).getTime()
    // Allow a 1-day skew for timezones; anything further ahead is a fabricated date.
    expect(verified).toBeLessThanOrEqual(Date.now() + 24 * 60 * 60 * 1000)
  })

  it('resolves known slugs and returns null for anything else', () => {
    expect(getGovFormSource('form-1346')?.authority).toBe('רשות המסים')
    expect(getGovFormSource('not-a-gov-form')).toBeNull()
    expect(getGovFormSource('')).toBeNull()
    expect(getGovFormSource(undefined as unknown as string)).toBeNull()
  })

  describe('form-135 service-only handoff', () => {
    it('records the verified service without claiming an inspected PDF edition', () => {
      const source = getGovFormSource('form-135')
      expect(source).toEqual({
        authority: 'רשות המסים',
        taxYearForm: true,
        officialUrl: 'https://www.gov.il/he/service/itc135',
        pdfUrl: null,
      })
      expect(source.pdfEdition).toBeUndefined()
      expect(componentGovFormSlugs.has('form-135')).toBe(true)
    })

    // Pins the legacy Form 135 page's copy. An owned Form 135 is its own file,
    // which must make the same honest claims in its own words.
    it.runIf(!isOwnedTemplateSlug('form-135'))('labels the service/year selection honestly and keeps Formy preparation separate', () => {
      const template = getTemplatePageFallback('form-135')
      expect(template.download_url).toBe(getGovFormSource('form-135').officialUrl)
      expect(template.download_label).toContain('בחירת שנת מס')
      expect(template.download_label).toContain('רשות המסים')
      expect(template.download_label).not.toMatch(/PDF|להורדה|הורדת/)
      expect(template.fill_cta_label).toContain('שאלון הכנה פרטי ב-Formy')
      expect(template.fill_cta_url).toBeNull()
      // The official routes first: online filing from tax year 2019, and the
      // Tax Authority's own simulator for "how much", never an estimate here.
      expect(template.description).toContain('https://secapp.taxes.gov.il/srbksOpentik/#/mainPage')
      expect(template.description).toContain('משנת המס 2019')
      expect(template.description).toContain('https://secapp.taxes.gov.il/shSimulatorMas/main.aspx')
      expect(template.description).toContain('Formy לא מחשבת החזרים ולא מגישה דבר לרשות המסים')
      // The one edition the body names is the one it was read from.
      expect(template.description).toContain('Service_Pages_Income_tax_annual-report-2026_itc135-2025.pdf')
      expect(template.description).toContain('"מעודכן ל-1.2026"')
    })
  })

  // The forms are State-copyright works: חוק זכות יוצרים, התשס"ח-2007 s.6 exempts only
  // laws, regulations, Knesset proceedings and judicial decisions, s.36 makes the State
  // first owner, s.42 runs 50 years. gov.il's terms of use are unreadable to automation
  // (403), so no reuse licence can be established. These two tests make "link, never
  // mirror" mechanical instead of a comment someone will helpfully undo.
  it('never self-hosts an official form: every source URL stays on a gov.il origin', () => {
    for (const [slug, entry] of Object.entries(GOV_FORM_SOURCES)) {
      for (const url of [entry.officialUrl, entry.pdfUrl]) {
        if (!url) continue
        const { hostname } = new URL(url)
        expect(hostname === 'gov.il' || hostname.endsWith('.gov.il'), `${slug}: ${url}`).toBe(true)
        expect(url, `${slug}: ${url}`).not.toMatch(/formy\.co\.il/i)
      }
    }
  })

  it('ships no mirrored government form file in the public asset tree', () => {
    // Deliberately catches every PDF/DOC under public/, not just gov-form-looking
    // names, because a mirror is easiest to smuggle in under an innocuous filename.
    // A genuinely Formy-authored downloadable is fine — it just has to be added here
    // on purpose, with a reviewer seeing this comment, instead of appearing silently.
    const ALLOWED_PUBLIC_DOCUMENTS: string[] = [
      // Formy-authored, not a mirror: the blank נספח הארכת חוזה שכירות rendered by
      // `npm run seo:rental:pdf` from data/seo/rental-extension-appendix.js. It is our
      // own drafting of a private contract appendix — no State-copyright form is
      // reproduced — so "link, never mirror" is not engaged. Guarded separately by
      // test/unit/rental-extension-pdf-contract.test.ts.
      'files/rental-extension-appendix.pdf',
      // The same Formy-authored appendix as a blank Word file, written from the same module
      // and guarded byte-for-byte by test/unit/rental-guide-sign-bridge.test.ts.
      'files/rental-extension-appendix.doc',
      // Formy-authored, not a mirror: the blank כתב ערבות לחוזה שכירות rendered by
      // `npm run seo:rental:guarantee:pdf` from data/seo/rental-guarantee-letter.js. A
      // personal guarantee between private people is not a State form, so this is our own
      // drafting. The PDF and the Word file are guarded by
      // test/unit/rental-guarantee-letter-contract.test.ts.
      'files/rental-guarantee-letter.pdf',
      'files/rental-guarantee-letter.doc',
      // Formy-authored, not a mirror: a blank A4 יומן עבודה rendered from
      // data/seo/work-log-blank.html. A daily work log is not a State form —
      // there is no official יומן עבודה to reproduce — so this is our own
      // drafting and "link, never mirror" is not engaged. Its page count, A4
      // geometry and locally-embedded Hebrew font are guarded separately by
      // test/unit/work-log-template.test.ts.
      'files/work-log-blank.pdf',
      // Formy-authored, not a mirror: the blank זיכרון דברים למכירת רכב rendered from
      // data/seo/car-sale-agreement-blank.html. A memorandum between two private people
      // is not a State form, and its labels are the car-sale template's own fields. Its
      // page count, A4 geometry, tagging and drift from the template are guarded
      // separately by test/unit/car-sale-agreement-blank-pdf.test.ts.
      'files/car-sale-agreement-blank.pdf',
    ]
    const publicDir = resolve(clientRoot, 'public')
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = resolve(dir, entry.name)
        if (entry.isDirectory()) walk(full)
        else if (/\.(pdf|docx?)$/i.test(entry.name)) offenders.push(full.slice(publicDir.length + 1))
      }
    }
    walk(publicDir)
    expect(offenders.filter(file => !ALLOWED_PUBLIC_DOCUMENTS.includes(file))).toEqual([])
  })

  describe('form-101 pdfEdition (what the visitor actually downloads)', () => {
    const edition = GOV_FORM_SOURCES['form-101'].pdfEdition

    it('records the edition read out of the official file, not an assumption', () => {
      expect(edition).toBeTruthy()
      expect(edition.catalogueNumber).toBe('0101/130')
      expect(edition.revision).toBe('11.2025')
      expect(edition.pages).toBe(2)
      expect(edition.fillable).toBe(false)
      expect(isValidIso(edition.verifiedOn)).toBe(true)
    })

    it('keeps the form year-neutral, which is the fact the page copy depends on', () => {
      // The official PDF's "שנת המס" box is blank — there is no separate "2026 file".
      // If a future edition ever prints a year, this must be updated together with the
      // page copy that tells the reader to write the year in by hand.
      expect(edition.printedTaxYear).toBeNull()
    })

    it('keeps the print stamp as source evidence, not an inferred tax year', () => {
      expect(edition.revision).toMatch(/^\d{2}\.\d{4}$/)
      expect(edition.revision).toBe('11.2025')
    })

    it('never tells the reader the downloadable PDF is a specific tax year', () => {
      // Because printedTaxYear is null there is no "2026 file" to download, so copy
      // like "טופס 101 PDF לשנת המס 2026" is a promise the file cannot keep — it
      // survived the row-4 sweep inside a HowTo schema step.
      if (edition.printedTaxYear !== null) return
      const claims = read('pages/templates/[slug].vue').match(/PDF\s+לשנת(?:\s+המס)?\s+20\d{2}/g) || []
      expect(claims, `copy claims a dated PDF edition that does not exist: ${claims.join(' | ')}`).toEqual([])
    })
  })

  describe('form-116 pdfEdition (the file the coordination service page attaches)', () => {
    const source = GOV_FORM_SOURCES['form-116']

    it('hands over the PDF itself, from the coordination service page rather than itc116', () => {
      expect(source.officialUrl).toBe('https://www.gov.il/he/service/tax-coordination-online')
      expect(source.pdfUrl).toBe('https://www.gov.il/BlobFolder/service/tax-coordination-online/he/Service_Pages_Income_tax_annual-report-2024_itc116-2024.pdf')
      expect(getTemplatePageFallback('form-116').download_url).toBe(source.pdfUrl)
    })

    it('records only what was read out of the file', () => {
      expect(source.pdfEdition).toEqual({
        revision: '12.2024',
        pages: 2,
        fillable: false,
        printedTaxYear: null,
        verifiedOn: '2026-10-13',
      })
      // The header also prints "116/117", but what that number means is unverified.
      expect(source.pdfEdition.catalogueNumber).toBeUndefined()
    })
  })

  // Same falsehood, checked across every form whose PDF we have actually opened.
  // Scoped to forms carrying a pdfEdition so the premise is measured per form rather
  // than borrowed from form-101 — form-119 is stamped 11.2024 and equally year-neutral,
  // and its "לשנת המס 2026" copy directly contradicted the paragraph that explains
  // there is no dated edition.
  it('lets no gov-form page copy promise a dated PDF edition that does not exist', () => {
    const yearNeutral = Object.entries(GOV_FORM_SOURCES).filter(
      ([, entry]) => entry.pdfEdition && entry.pdfEdition.printedTaxYear === null,
    )
    expect(yearNeutral.length, 'no pdfEdition recorded — this guard would be vacuous').toBeGreaterThanOrEqual(2)

    const sources = [
      ['pages/templates/[slug].vue', read('pages/templates/[slug].vue')],
      ...Object.entries(ownTemplateContentHe).map(([slug, entry]) => [
        `data/templates/content/${slug}.json`,
        JSON.stringify(entry),
      ]),
    ] as Array<[string, string]>
    const offenders: string[] = []
    for (const [file, source] of sources) {
      for (const hit of source.match(/PDF\s+לשנת(?:\s+המס)?\s+20\d{2}/g) || []) {
        offenders.push(`${file}: ${hit}`)
      }
    }
    expect(offenders, `dated-PDF claims found:\n${offenders.join('\n')}`).toEqual([])
  })

  // Regression guard. The page also hardcodes gov.il PDF links inside its JSON-LD
  // `citation` blocks, which created a second source of truth: the visible download
  // button rendered the registry's live itc119 PDF while the citation still pointed
  // at Service_Pages_Income_tax_itc119.pdf, which gov.il had retired and now answers
  // with a 404 HTML page. Handing Google a dead citation URL is a quality signal we
  // control, so every gov.il PDF the page names must be one the registry vouches for.
  it('never hardcodes a gov.il PDF the registry does not vouch for', () => {
    const registryPdfs = new Set(
      Object.values(GOV_FORM_SOURCES)
        .map((entry) => entry.pdfUrl)
        .filter((url): url is string => typeof url === 'string' && url.endsWith('.pdf')),
    )
    const pagePdfs = new Set(
      read('pages/templates/[slug].vue').match(/https:\/\/[\w.-]*gov\.il\/[^'"\s]+\.pdf/g) || [],
    )
    const orphans = [...pagePdfs].filter((url) => !registryPdfs.has(url))
    expect(orphans, `gov.il PDFs in [slug].vue missing from GOV_FORM_SOURCES: ${orphans.join(', ')}`).toEqual([])
  })
})

// The government forms hub prints, under every card, the edition it read and the
// day it compared the card with the official source. These checks keep that line
// honest: an official URL, a real edition stamp, and no check date in the future.
// template-route-seo.test.ts checks that the page renders each record.
describe('GOV_FORM_HUB_CHECKS (the government forms hub cards)', () => {
  const checks = Object.entries(GOV_FORM_HUB_CHECKS as Record<string, { officialUrl: string, edition: string | null, editionYear: string | null, checkedOn: string }>)

  it('records a card for each form the hub lists', () => {
    expect(checks.length).toBeGreaterThanOrEqual(15)
  })

  it.each(checks)('%s: links an official gov.il source', (_anchor, check) => {
    expect(isOfficialGovUrl(check.officialUrl)).toBe(true)
  })

  it.each(checks)('%s: is keyed by the card anchor and dated by a real check', (anchor, check) => {
    expect(anchor).toMatch(/^form-[0-9a-zא-ת-]+$/)
    expect(check.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(isValidIso(check.checkedOn)).toBe(true)
    expect(new Date(`${check.checkedOn}T00:00:00Z`).getTime()).toBeLessThanOrEqual(Date.now() + 24 * 60 * 60 * 1000)
  })

  it.each(checks)('%s: names an edition only as the file prints it', (_anchor, check) => {
    if (check.edition !== null) expect(check.edition).toMatch(/^\d{1,2}\.20\d{2}$/)
    if (check.editionYear !== null) {
      expect(check.editionYear).toMatch(/^20\d{2}$/)
      expect(check.edition).not.toBeNull()
    }
  })

  it('agrees with the template pages on the editions both read', () => {
    for (const slug of ['form-101', 'form-116', 'form-119'] as const) {
      const hub = (GOV_FORM_HUB_CHECKS as Record<string, { edition: string | null }>)[slug]
      const page = (GOV_FORM_SOURCES as Record<string, { pdfEdition?: { revision?: string } }>)[slug]
      expect(hub.edition, slug).toBe(page.pdfEdition?.revision)
    }
  })

  it('gives form 1345\'s thresholds as section 131ד(ז) and the form\'s notes do', () => {
    // The service page says "תמורה". The law's "income within the meaning of
    // section 89" is a capital gain in the form's own notes (10.2021), and
    // /templates/form-1345 says the same.
    const hub = read('pages/templates/israeli-government-forms.vue')
    const card = hub.slice(hub.indexOf("code: 'טופס 1345'"), hub.indexOf("code: 'טופס 1346'"))
    expect(card).toContain('הכנסה של יותר מ-3 מיליון ₪ בשנת המס, בלי רווח הון')
    expect(card).toContain('רווח הון של יותר מ-1.5 מיליון ₪ כשחוות הדעת ניתנה בקשר אליו')
    expect(card).not.toContain('תמורה')
  })
})

// Formy issues no trusted timestamp. A signed submission keeps the server's
// time (signed_at in StoreFormSubmissionJob; the PDF's header prints the
// submission's created_at), the IP address and the browser.
describe('the government forms hub on what a signature keeps', () => {
  const hub = read('pages/templates/israeli-government-forms.vue')
  const entry = (marker: string) => {
    const start = hub.indexOf(marker)
    expect(start, marker).toBeGreaterThan(-1)
    return hub.slice(start, hub.indexOf('}', start))
  }

  it.each([
    "title: 'חתימה על המסך כחלק מהטופס'",
    "feature: 'חתימה',",
    "to: '/features/digital-signature'",
    "question: 'האם החתימה בטופס של Formy נחשבת חתימה קבילה?'",
  ])('gives the server\'s time at %s', (marker) => {
    expect(entry(marker)).toContain('לפי שעון השרת')
  })

  it('promises no timestamp', () => {
    expect([...hub.matchAll(/(\S+) חותמת זמן/g)].map(match => match[1])).toEqual(['שאינו'])
  })
})
