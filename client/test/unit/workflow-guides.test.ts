import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import blockTypes from '../../data/blocks_types.json'
import keywordMap from '../../data/seo/keyword-map.json'
import {
  GUIDES_HUB_NAME,
  GUIDES_PATH,
  GUIDES_PUBLISHED_AT,
  GUIDES_VERIFIED_AT,
  getGuide,
  guidePath,
  guideRef,
  guides,
  guidesCapabilities,
} from '../../data/guides/catalog.js'
import { GUIDE_FIGURES, guideFigure } from '../../data/guides/figures.js'
import { GUIDE_BLOCK_LABELS, GUIDE_COMPONENT_LABELS, GUIDE_UI_LABELS, guideLabel } from '../../data/guides/ui-labels.js'
import { capabilities as CAPABILITIES } from '../../data/capabilities.js'
import { CAPABILITY_LIMITS, CAPABILITY_ROWS } from '../../data/seo/capability-directory.js'
import { CODE_CAPABILITIES, STATIC_PAGE_PROVENANCE } from '../../data/seo/page-provenance.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'
import { SIGNATURE_SCREENSHOTS } from '../../data/seo/signature-screenshots.js'
import { SCREENSHOTS as QUOTE_SCREENSHOTS } from '../../data/seo/quote-acceptance.js'
import { SCREENSHOTS as BARCODE_SCREENSHOTS } from '../../data/seo/barcode-scanner-field.js'
import { SCREENSHOTS as DRIVE_SCREENSHOTS } from '../../data/seo/google-drive-integration.js'
import { SCREENSHOTS as PREFILL_SCREENSHOTS } from '../../data/seo/prefilled-links.js'
import { SCREENSHOTS as EXPORT_SCREENSHOTS } from '../../data/seo/responses-and-exports.js'
import { HELP_SCREENSHOTS } from '../../data/help/screenshots.js'
import { INTEGRATION_SCREENSHOTS } from '../../data/integrations/directory.js'
import { getHelpArticle } from '../../data/help/catalog.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { collectHelpStrings, helpRichTextLabelKeys, helpRichTextLinks, parseHelpRichText } from '../../lib/help/rich-text.js'
import { normalizeSignupRef } from '../../lib/auth/signup-ref.js'
import {
  INDEXABLE_DYNAMIC_ROUTE_FAMILIES,
  INDEXABLE_STATIC_MARKETING_PATHS,
  STATIC_MARKETING_SITEMAP_ENTRIES,
  staticMarketingPageSources,
} from '../../lib/seo/indexability-contract.js'
import { linkResolves } from '../../scripts/seo/internal-link-audit.mjs'
import { collectMarketingPages } from '../../scripts/seo/page-provenance-inventory.mjs'
import { parseFrontMatter, readBriefRegistry } from '../../scripts/seo/launch-scorecard.mjs'
import {
  DESKTOP_TITLE_BUDGET,
  auditDescription,
  auditMobileDescription,
  auditTitle,
  renderTitleWithBrand,
} from '../../lib/seo/serp-appearance.js'

// The workflow guides at /guides (SEO + GEO plan item #29). These checks keep
// every guide true to the product it describes: the interface labels it quotes
// against he.json, the screenshots against the modules that captured them, the
// plan facts against the plan matrix, the limits against the API's own config,
// and the links against the routes that serve them. The guides' prose is the
// fact-check record in docs/seo/briefs/guides/_batch-2026-10-17.md.

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')
const he = JSON.parse(read('client/i18n/lang/he.json'))
const heValue = (key: string) => key.split('.').reduce((node: any, part) => node?.[part], he)

type Body = Record<string, any>
const bodies = new Map<string, Body>()
for (const guide of guides) {
  bodies.set(guide.slug, (await import(`../../data/guides/bodies/${guide.slug}.js`)).default)
}
const body = (slug: string) => bodies.get(slug)!
const allStrings = (slug: string) => collectHelpStrings(body(slug))
const plainText = (slug: string) => allStrings(slug)
  .flatMap((text) => parseHelpRichText(text).map((part: { type: string, text?: string, key?: string }) => (part.type === 'label' ? guideLabel(part.key!) : part.text)))
  .join(' ')

const tiers = FALLBACK_PLAN_MATRIX.tiers
const knownCapabilityIds = new Set([
  ...CAPABILITIES.map((capability: { id: string }) => capability.id),
  ...CAPABILITY_ROWS.map((row: { id: string }) => row.id),
  ...CAPABILITY_LIMITS.map((row: { id: string }) => row.id),
  ...CODE_CAPABILITIES.map((capability: { id: string }) => capability.id),
])

describe('the workflow guides catalog', () => {
  it('lists unique guides, each with a complete page head and a provenance record', () => {
    expect(guides.length).toBeGreaterThanOrEqual(3)
    expect(guides.length).toBeLessThanOrEqual(5)
    expect(new Set(guides.map((guide) => guide.slug)).size).toBe(guides.length)
    for (const guide of guides) {
      expect(guide.slug, guide.slug).toMatch(/^[a-z0-9-]+$/)
      expect(getGuide(guide.slug)).toBe(guide)
      expect(guide.metaTitle, guide.slug).toMatch(/ \| Formy$/)
      expect(guide.metaTitle, guide.slug).toMatch(/^[\u0590-\u05FF]/)
      expect(auditTitle(guide.metaTitle), guide.slug).toEqual([])
      expect(renderTitleWithBrand(guide.metaTitle).length, guide.slug).toBeLessThanOrEqual(DESKTOP_TITLE_BUDGET)
      expect(guide.metaDescription.length, guide.slug).toBeGreaterThan(110)
      expect(auditDescription(guide.metaDescription), guide.slug).toEqual([])
      // The process query leads both the title and the description, so a
      // truncated mobile snippet still matches it.
      const lead = guide.metaTitle.split(':')[0]
      expect(auditMobileDescription(guide.metaDescription, lead), guide.slug).toEqual([])
      expect(guide.metaDescription.startsWith(lead), guide.slug).toBe(true)
      expect(guide.title.length, guide.slug).toBeGreaterThan(20)
      expect(guide.publishedAt).toBe(GUIDES_PUBLISHED_AT)
      expect(guide.updatedAt >= guide.publishedAt, guide.slug).toBe(true)
      expect(guide.provenance).toEqual({
        capabilities: expect.any(Array),
        lastVerified: GUIDES_VERIFIED_AT,
        author: 'tomer-gal',
        approvedBy: STANDING_APPROVAL.approval,
      })
      for (const id of guide.provenance.capabilities) expect(knownCapabilityIds.has(id), `${guide.slug}: ${id}`).toBe(true)
      expect(guideFigure(guide.primaryFigure), guide.slug).not.toBeNull()
      expect(existsSync(resolve(clientRoot, `data/templates/content/${guide.cta.template}.json`)), guide.slug).toBe(true)
    }
    expect(guidesCapabilities()).toEqual([...new Set(guides.flatMap((guide) => guide.provenance.capabilities))])
    expect(GUIDES_HUB_NAME).toBe('מדריכי תהליך')
  })

  it('names each guide in its signup ref, inside an allowlisted family', () => {
    expect(normalizeSignupRef('guides')).toBe('guides')
    for (const guide of guides) {
      const ref = guideRef(guide.slug)
      expect(ref).toBe(`guides_${guide.slug.replaceAll('-', '_')}`)
      expect(normalizeSignupRef(ref)).toBe(ref)
    }
    expect(read('api/app/Service/Acquisition/SignupRefAttribution.php')).toContain("'guide', 'guides', 'help'")
  })
})

describe('each workflow guide', () => {
  it.each(guides.map((guide) => [guide.slug]))('%s has every section the page renders', (slug) => {
    const guide = body(slug)
    expect(guide.answer.length).toBeGreaterThanOrEqual(1)
    expect(guide.answer[0].length).toBeGreaterThanOrEqual(120)
    expect(guide.answer.join(' ').length).toBeLessThanOrEqual(700)
    expect(guide.facts.length).toBeGreaterThanOrEqual(4)
    expect(guide.chain.table.rows.length).toBeGreaterThanOrEqual(4)
    expect(guide.stages.length).toBeGreaterThanOrEqual(4)
    expect(new Set(guide.stages.map((stage: { id: string }) => stage.id)).size).toBe(guide.stages.length)
    for (const stage of guide.stages) {
      expect(stage.title, `${slug}: ${stage.id}`).toBeTruthy()
      expect(stage.summary, `${slug}: ${stage.id}`).toBeTruthy()
      expect((stage.steps?.length ?? 0) + (stage.table ? 1 : 0), `${slug}: ${stage.id}`).toBeGreaterThan(0)
    }
    expect(guide.where.table.rows.length).toBeGreaterThanOrEqual(4)
    expect(guide.plans.table.rows.length).toBe(FALLBACK_PLAN_MATRIX.tier_order.length)
    expect(guide.cannot.length).toBeGreaterThanOrEqual(5)
    expect(guide.templates.length).toBeGreaterThanOrEqual(3)
    expect(guide.faq.length).toBeGreaterThanOrEqual(8)
    expect(guide.related.length).toBeGreaterThanOrEqual(4)
    for (const table of [guide.chain.table, guide.where.table, guide.plans.table, guide.before.table, ...guide.stages.map((stage: { table?: unknown }) => stage.table)].filter(Boolean)) {
      for (const row of table.rows) expect(row.length, `${slug}: ${table.caption}`).toBe(table.headers.length)
    }
  })

  it('quotes only interface labels that exist, spelled as the product spells them', () => {
    const used = new Set<string>()
    for (const guide of guides) {
      for (const text of allStrings(guide.slug)) {
        for (const key of helpRichTextLabelKeys(text)) {
          used.add(key)
          expect(guideLabel(key), `${guide.slug}: [[${key}]]`).not.toBeNull()
        }
      }
    }
    for (const [key, value] of Object.entries(GUIDE_UI_LABELS)) {
      expect(heValue(key), `he.json ${key}`).toBe(value)
      expect(used.has(key), `${key} is listed but no guide quotes it`).toBe(true)
    }
    for (const [type, title] of Object.entries(GUIDE_BLOCK_LABELS)) {
      expect((blockTypes as Record<string, { title: string }>)[type]?.title, `blocks_types.json ${type}`).toBe(title)
      expect(used.has(`block.${type}`), `block.${type} is listed but no guide quotes it`).toBe(true)
    }
    for (const [key, { text, file }] of Object.entries(GUIDE_COMPONENT_LABELS)) {
      expect(read(file), `${file} still renders ${key}`).toContain(text)
      expect(used.has(key), `${key} is listed but no guide quotes it`).toBe(true)
    }
  })

  it('links only to pages that resolve, never through a redirect or with a ref', () => {
    for (const guide of guides) {
      const links = [
        ...allStrings(guide.slug).flatMap((text) => helpRichTextLinks(text)),
        ...body(guide.slug).related.map((link: { to: string }) => link.to),
        ...body(guide.slug).templates.map((template: { slug: string }) => `/templates/${template.slug}`),
        ...body(guide.slug).stages.map((stage: { help?: string }) => stage.help).filter(Boolean),
      ]
      for (const to of links) {
        expect(to, guide.slug).not.toMatch(/[?&]ref=/)
        if (to.startsWith('https://')) continue
        expect(linkResolves(to), `${guide.slug} -> ${to}`).toBe(true)
      }
      for (const stage of body(guide.slug).stages) {
        if (stage.help) expect(getHelpArticle(stage.help.replace(/^\/help\//, '')), `${guide.slug}: ${stage.help}`).not.toBeNull()
      }
      for (const template of body(guide.slug).templates) {
        expect(existsSync(resolve(clientRoot, `data/templates/content/${template.slug}.json`)), `${guide.slug}: ${template.slug}`).toBe(true)
      }
      const { productSources } = body(guide.slug)
      for (const source of [...(body(guide.slug).sources || []), ...(productSources?.items || [])]) {
        expect(source.url, guide.slug).toMatch(/^https:\/\//)
        expect(source.note, guide.slug).toMatch(/נקרא ב-\d{1,2} ב(?:ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר) 20\d\d/)
      }
      // "מקורות רשמיים" lists official sources only: a product's own pages,
      // like Morning's help center and price list, go under productSources.
      for (const source of body(guide.slug).sources || []) {
        expect(new URL(source.url).hostname, `${guide.slug}: ${source.url}`).not.toMatch(/(^|\.)(greeninvoice\.co\.il|morning\.co)$/)
      }
      if (productSources) {
        expect(productSources.title, guide.slug).toEqual(expect.any(String))
        expect(productSources.items.length, guide.slug).toBeGreaterThan(0)
      }
    }
  })

  it('leaves no stray markup and no character outside the subset font', () => {
    for (const guide of guides) {
      for (const text of allStrings(guide.slug)) {
        const plain = parseHelpRichText(text).filter((part: { type: string }) => part.type === 'text').map((part: { text: string }) => part.text).join('')
        expect(plain, `${guide.slug}: ${text}`).not.toMatch(/\[\[|\]\]|\]\(|<\/?[a-z]/i)
        expect(text, `${guide.slug}: arrows are outside the subset font`).not.toMatch(/[\u2190-\u21FF]/)
      }
    }
  })
})

describe('the screenshots the guides show', () => {
  const sources: Record<string, Record<string, { webp: string, jpg: string, width: number, height: number, alt: string }>> = {
    'data/seo/signature-screenshots.js SIGNATURE_SCREENSHOTS': SIGNATURE_SCREENSHOTS,
    'data/seo/quote-acceptance.js SCREENSHOTS': QUOTE_SCREENSHOTS,
    'data/seo/barcode-scanner-field.js SCREENSHOTS': BARCODE_SCREENSHOTS,
    'data/seo/google-drive-integration.js SCREENSHOTS': DRIVE_SCREENSHOTS,
    'data/seo/prefilled-links.js SCREENSHOTS': PREFILL_SCREENSHOTS,
    'data/seo/responses-and-exports.js SCREENSHOTS': EXPORT_SCREENSHOTS,
    'data/help/screenshots.js HELP_SCREENSHOTS': HELP_SCREENSHOTS,
    'data/integrations/directory.js INTEGRATION_SCREENSHOTS': INTEGRATION_SCREENSHOTS,
  }

  it('are the files, sizes and alt texts of the module that captured them', () => {
    for (const [key, figure] of Object.entries(GUIDE_FIGURES)) {
      const [module, ref] = figure.source.split(' ')
      const exported = ref.split('.')[0]
      const shot = sources[`${module} ${exported}`]?.[ref.split('.')[1]]
      expect(shot, `${key}: ${figure.source}`).toBeDefined()
      expect({ webp: figure.webp, jpg: figure.jpg, width: figure.width, height: figure.height, alt: figure.alt }, key)
        .toEqual({ webp: shot!.webp, jpg: shot!.jpg, width: shot!.width, height: shot!.height, alt: shot!.alt })
      for (const file of [figure.webp, figure.jpg]) expect(existsSync(resolve(clientRoot, `public${file}`)), file).toBe(true)
      expect(figure.caption, key).toMatch(/נתונים בדויים|מצלמה מדומה/)
    }
  })

  it('are each shown by at least one guide, and every guide shows only known figures', () => {
    const shown = new Set<string>()
    for (const guide of guides) {
      const keys = [body(guide.slug).chain.figure, ...body(guide.slug).stages.flatMap((stage: { figures?: string[] }) => stage.figures || [])].filter(Boolean)
      expect(keys[0], `${guide.slug}: the first figure is the page's primary image`).toBe(guide.primaryFigure)
      for (const key of keys) {
        expect(guideFigure(key), `${guide.slug}: ${key}`).not.toBeNull()
        shown.add(key)
      }
    }
    expect([...shown].sort()).toEqual(Object.keys(GUIDE_FIGURES).sort())
  })
})

describe('the facts the guides state', () => {
  const onboarding = () => plainText('employee-onboarding')
  const rental = () => plainText('apartment-rental')
  const quote = () => plainText('quote-to-invoice')
  const inspection = () => plainText('field-inspection')

  it('match the plan matrix', () => {
    expect(tiers.free.limits.signed_submissions_limit).toBe(5)
    expect(tiers.free.limits.signed_submissions_window).toBe('month')
    expect(tiers.free.limits.max_signing_steps).toBe(3)
    expect(tiers.free.limits.fields_per_form).toBe(30)
    expect([tiers.free.features.bulk_send, tiers.lite.features.bulk_send]).toEqual([false, true])
    expect([tiers.free.features.file_upload, tiers.lite.features.file_upload]).toEqual([false, true])
    expect([tiers.lite.features.drive_folder_routing, tiers.basic.features.drive_folder_routing]).toEqual([false, true])
    expect([tiers.lite.features.morning_integration, tiers.basic.features.morning_integration]).toEqual([false, true])
    expect([tiers.free.features.email_advanced_recipients, tiers.lite.features.email_advanced_recipients]).toEqual([false, true])
    expect([tiers.free.features.phone_delivery, tiers.lite.features.phone_delivery]).toEqual([false, true])
    expect([tiers.free.features.redirect_url, tiers.lite.features.redirect_url]).toEqual([false, true])
    expect([tiers.free.features.generated_ids, tiers.lite.features.generated_ids]).toEqual([false, true])
    expect([tiers.lite.features.repeatable_groups, tiers.basic.features.repeatable_groups]).toEqual([false, true])
    expect([tiers.basic.limits.included_seats, tiers.pro.limits.included_seats]).toEqual([3, 10])
    expect([tiers.lite.limits.workspace_storage_bytes, tiers.basic.limits.workspace_storage_bytes, tiers.pro.limits.workspace_storage_bytes])
      .toEqual([500000000, 5000000000, 20000000000])
    expect(FALLBACK_PLAN_MATRIX.tiers.basic.name).toBe('Basic')
    for (const text of [onboarding(), rental(), quote(), inspection()]) {
      expect(text).toMatch(/5 (מסמכים חתומים|בחודש)/)
    }
    expect(onboarding()).toContain('עד 5,000 נמענים במשלוח')
    expect(rental()).toContain('עד 3 שלבים בכל סבב חתימות')
    expect(inspection()).toContain('500MB ב-Lite, ‏5GB ב-Basic ו-20GB ב-Pro')
    expect(inspection()).toContain('עד 30 שדות')
    expect(onboarding()).toContain('במסלול Basic יש 3 חברי צוות ובמסלול Pro יש 10')
  })

  it('match the limits the API enforces', () => {
    const signing = read('api/config/signing.php')
    expect(signing).toContain("'participant_token_ttl_seconds' => (int) env('FORMY_SIGNING_PARTICIPANT_TOKEN_TTL_SECONDS', 1209600)")
    expect(signing).toContain("'after_hours' => (int) env('FORMY_SIGNING_REMINDER_AFTER_HOURS', 72)")
    expect(signing).toContain("'max_per_participant' => (int) env('FORMY_SIGNING_REMINDER_MAX', 3)")
    expect(signing).toContain("'max_invitations_per_workspace_per_hour' => (int) env('FORMY_SIGNING_MAX_INVITES_PER_HOUR', 200)")
    const bulk = read('api/config/bulk_send.php')
    expect(bulk).toContain("'invite_token_ttl_seconds' => (int) env('FORMY_BULK_SEND_INVITE_TTL_SECONDS', 2592000)")
    expect(bulk).toContain("'reminder_min_interval_hours' => (int) env('FORMY_BULK_SEND_REMINDER_MIN_INTERVAL_HOURS', 24)")
    expect(read('api/app/Http/Controllers/BulkSendController.php')).toContain("'recipients' => ['nullable', 'array', 'max:5000']")
    const gateway = read('api/app/Services/Pdf/DocumentPdfGateway.php')
    expect(gateway).toContain('MAX_SOURCE_BYTES = 10 * 1024 * 1024')
    expect(gateway).toContain('MAX_PAGES = 30')
    expect(read('api/app/Services/Pdf/FormDocumentTemplate.php')).toContain("'zones' => ['array', 'max:200']")
    expect(read('api/config/morning.php')).toContain("'allowed_document_types' => [10, 300, 305]")

    for (const text of [onboarding(), rental()]) {
      expect(text).toContain('72 שעות')
      expect(text).toContain('עד שלוש')
      expect(text).toContain('14 ימים')
    }
    expect(onboarding()).toContain('תקף 30 ימים')
    expect(onboarding()).toContain('פעם ב-24 שעות')
    expect(onboarding()).toContain('200 הזמנות בשעה')
    expect(rental()).toContain('עד 10 MiB ועד 30 עמודים, עם עד 200 מיקומים')
  })

  it('say what each process does not do, as production runs it', () => {
    // Payments are switched off on formy.co.il; Morning customer connections
    // opened on 2026-10-19 by approval email from Morning.
    expect(quote()).toContain('רכיב התשלום בטופס כבוי ב-formy.co.il')
    expect(rental()).toContain('רכיב התשלום בטופס כבוי ב-formy.co.il')
    expect(quote()).toContain('באישור מייל מ-Morning')
    expect(quote()).not.toContain('בתיאום עם צוות Formy')
    expect(quote()).toContain('לא מחכה לחתימה בסבב חתימות')
    expect(read('api/app/Listeners/Forms/IssueMorningDocuments.php')).toContain('public function handle(FormSubmitted $event)')
    // Google Drive receives uploads and drawn signatures, never the PDF.
    expect(onboarding()).toContain('ה-PDF של התגובה וההסכם החתום לא עוברים')
    expect(inspection()).toContain('ל-Drive עוברים התמונות ותמונת החתימה בלבד')
    // Form 101 stays outside Formy.
    expect(onboarding()).toContain('Formy אינה ברשימת המערכות שאישרה רשות המסים')
    // A later signer sees answered fields, not text blocks.
    expect(read('api/app/Services/Signing/SigningFlowService.php')).toContain('public static function snapshotFieldLabels(Form $form, array $snapshot, array $includeFieldIds = []): array')
    expect(onboarding()).toContain('לא את בלוקי הטקסט של הטופס')
    expect(rental()).toContain('לא מוצג להם שם')
    // The completion email carries the signed PDF and reaches the respondent at the chosen email answer.
    expect(read('api/resources/lang/he/messages.php')).toContain("'copy_attach' => 'מצורף למייל הזה ה-PDF החתום: הטופס המלא, כל החתימות ודף רישום החתימות. כדאי לשמור אותו אצלכם.'")
    expect(read('api/app/Services/Signing/OutcomeRecipients.php')).toContain('public static function respondentEmail(FormSubmission $submission, Form $form): ?string')
    expect(onboarding()).toContain('מקבלים מייל עם ההסכם החתום הסופי ב-PDF מצורף')
    expect(rental()).toContain('מי שמילא את הטופס, למשל השוכר בחוזה, מקבל את המייל')
    // No identity claim for the one-time code, no WhatsApp sending, no certified signature.
    for (const text of [onboarding(), rental(), quote(), inspection()]) {
      expect(text).not.toMatch(/(?<!לא )מאמת(ת)? זהות|אימות זהות/)
      expect(text).not.toMatch(/Formy שולחת (הודעות )?(ב)?וואטסאפ/)
      // The certified tier appears only as something Formy does not provide,
      // or as the Tax Authority's own requirement for an electronic Form 101.
      for (const match of text.matchAll(/חתימה אלקטרונית מאושרת/g)) {
        const before = text.slice(Math.max(0, match.index! - 120), match.index)
        const negated = /לא|אינה|אינו/.test(text.slice(Math.max(0, match.index! - 14), match.index))
        expect(negated || /רשות המסים/.test(before), text.slice(match.index! - 60, match.index! + 30)).toBe(true)
      }
    }
    expect(inspection()).toContain('דוח ב-Formy לא מחליף תסקיר כזה')
  })
})

describe('registration', () => {
  it('puts the hub and every guide in the sitemap contract', () => {
    expect(INDEXABLE_STATIC_MARKETING_PATHS).toContain(GUIDES_PATH)
    expect(STATIC_MARKETING_SITEMAP_ENTRIES.find((entry: { url: string }) => entry.url === GUIDES_PATH)).toBeDefined()
    expect(INDEXABLE_DYNAMIC_ROUTE_FAMILIES).toContain('/guides/*')
    expect(staticMarketingPageSources(GUIDES_PATH)).toContain('client/data/guides/catalog.js')
    const generator = read('client/scripts/generate-sitemap-lastmod.mjs')
    expect(generator).toContain("{ prefix: '/guides/', sources: [['client/data/guides/catalog.js', 'slugArray']] }")
    expect(generator).toContain("{ prefix: '/guides/', dirs: ['client/data/guides/bodies'], ext: '.js' }")
    expect(read('client/sitemap.js')).toContain('...getGuideUrls()')
    expect(read('client/nuxt.config.ts')).toContain("'/guides/**': {swr: 3600}")
  })

  it('lists the hub and every guide in the HTML sitemap, llms.txt and the footer', () => {
    expect(read('client/pages/sitemap.vue')).toContain("'/guides': 'מדריכי תהליך: עבודה מקצה לקצה'")
    expect(read('client/pages/sitemap.vue')).toContain("{ id: 'guides', title: 'מדריכי תהליך', entries: makeGuideEntries() }")
    const llms = read('client/public/llms.txt')
    expect(llms).toContain(`https://formy.co.il${GUIDES_PATH}`)
    for (const guide of guides) expect(llms).toContain(`https://formy.co.il${guidePath(guide.slug)}`)
    expect(read('client/components/global/SiteFooter.vue')).toContain("{ to: '/guides', label: 'מדריכי תהליך מקצה לקצה' }")
  })

  it('gives the hub and every guide a live keyword-map owner', () => {
    const clusters = keywordMap.clusters as Array<{ id: string, primaryTarget: string, status?: string, keywords: Array<{ target: string, status: string }> }>
    const hub = clusters.find((cluster) => cluster.primaryTarget === GUIDES_PATH)
    expect(hub?.id).toBe('workflow-guides')
    for (const guide of guides) {
      const cluster = clusters.find((entry) => entry.primaryTarget === guidePath(guide.slug))
      expect(cluster, guide.slug).toBeDefined()
      expect(cluster!.status, guide.slug).toBeUndefined()
      expect(cluster!.keywords.length, guide.slug).toBeGreaterThanOrEqual(4)
      for (const keyword of cluster!.keywords) expect(keyword, guide.slug).toMatchObject({ target: guidePath(guide.slug), status: 'live' })
    }
  })

  it('records provenance for the hub and every guide', () => {
    expect(STATIC_PAGE_PROVENANCE[GUIDES_PATH]).toEqual({
      capabilities: guidesCapabilities(),
      lastVerified: GUIDES_VERIFIED_AT,
      author: 'tomer-gal',
      approvedBy: STANDING_APPROVAL.approval,
    })
    const pages = collectMarketingPages()
    for (const guide of guides) {
      const page = pages.find((entry: { url: string }) => entry.url === guidePath(guide.slug))
      expect(page, guide.slug).toMatchObject({ family: 'guides', origin: 'catalog', record: guide.provenance })
    }
  })

  it('registers the hub and every guide in a brief, for the launch scorecard', () => {
    const { entries, problems } = readBriefRegistry()
    expect(problems.filter((problem: string) => problem.includes('briefs/guides/'))).toEqual([])
    for (const url of [GUIDES_PATH, ...guides.map((guide) => guidePath(guide.slug))]) {
      expect(entries.find((entry: { url: string }) => entry.url === url), url).toMatchObject({ planItem: expect.any(String) })
    }
    const brief = parseFrontMatter(read('docs/seo/briefs/guides/_batch-2026-10-17.md'))
    expect(brief).toMatchObject({ plan_item: '#29', page_type: 'guide', lastVerified: GUIDES_VERIFIED_AT })
    expect(new Set(brief!.capabilities)).toEqual(new Set(guidesCapabilities()))
  })
})
