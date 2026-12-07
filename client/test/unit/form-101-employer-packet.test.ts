import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import he from '../../i18n/lang/he.json'
import { capabilities } from '../../data/capabilities.js'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { CAPABILITY_ROWS } from '../../data/seo/capability-directory.js'
import { CODE_CAPABILITIES } from '../../data/seo/page-provenance.js'
import {
  FORM_101_BULK_SEND_TIER,
  FORM_101_OFFICIAL_SOURCES,
  FORM_101_PACKET_ANCHOR,
  FORM_101_PACKET_CAPABILITIES,
  FORM_101_PACKET_REF,
  FORM_101_PACKET_VERIFIED_AT,
  FORM_101_ROUTES_ANCHOR,
  FORM_101_SEND_ALL_ANCHOR,
  FORM_101_SEND_LIMITS,
  FORM_101_SUBMISSION_COPY_TIER,
  FORM_101_UI_LABELS,
  form101EmployerPacket,
} from '../../data/seo/form-101-employer-packet.js'
import { getGovFormSource } from '../../data/seo/gov-form-sources.js'
import { TEMPLATE_PAGE_PROVENANCE } from '../../data/seo/template-page-provenance.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { prefillableFields } from '../../lib/bulk-send/recipients.js'
import { normalizeSignupRef } from '../../lib/auth/signup-ref.js'
import { normalizeTemplateRef } from '../../lib/auth/template-intent.js'
import { NOINDEXED_TEMPLATE_PATHS, pathIsIndexableMarketingRoute } from '../../lib/seo/indexability-contract.js'
import { linkResolves } from '../../scripts/seo/internal-link-audit.mjs'
import { localCatalogRecords } from '../support/template-content.js'

const clientRoot = fileURLToPath(new URL('../../', import.meta.url))
const read = (path: string) => readFileSync(join(clientRoot, path), 'utf8')
const readApi = (path: string) => readFileSync(join(clientRoot, '../api', path), 'utf8')
const lookup = (key: string) => key.split('.').reduce<any>((node, part) => node?.[part], he)

/** Every string the packet exports, however deep. */
const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}
const packetText = strings(form101EmployerPacket).join('\n')

describe('Form 101 employer packet', () => {
  it('lists only existing public templates and never Form 101 itself', () => {
    expect(form101EmployerPacket.items.length).toBeGreaterThanOrEqual(4)
    for (const item of form101EmployerPacket.items) {
      const path = `/templates/${item.slug}`
      expect(item.slug).not.toBe('form-101')
      // A template noindexed on 2026-11-26 (NOINDEXED_TEMPLATES) still renders and
      // still belongs in the packet: the noindex is about search, not readers.
      const noindexedTemplate = (NOINDEXED_TEMPLATE_PATHS as readonly string[]).includes(path)
      expect(pathIsIndexableMarketingRoute(path) || noindexedTemplate, path).toBe(true)
      expect(linkResolves(path), path).toBe(true)
    }
    expect(linkResolves(form101EmployerPacket.allTemplates.path)).toBe(true)
    expect(form101EmployerPacket.sendAll.links.map(link => link.path)).toEqual([
      '/guides/employee-onboarding',
      '/features/prefilled-links',
      '/features/send-for-signature',
    ])
    for (const link of form101EmployerPacket.sendAll.links) {
      expect(linkResolves(link.path), link.path).toBe(true)
      expect(pathIsIndexableMarketingRoute(link.path), link.path).toBe(true)
    }
    // The fragments are the sections that answer the question, on the live pages.
    expect(read('pages/features/prefilled-links.vue')).toContain('<h3 id="bulk-send"')
    expect(read('pages/features/send-for-signature.vue')).toContain('<section id="bulk"')
    expect(new Set(form101EmployerPacket.items.map(item => item.slug)).size).toBe(form101EmployerPacket.items.length)
  })

  it('uses a ref that survives signup-ref capture and template-intent auth on both sides', () => {
    expect(normalizeSignupRef(FORM_101_PACKET_REF)).toBe(FORM_101_PACKET_REF)
    expect(normalizeTemplateRef(FORM_101_PACKET_REF)).toBe(FORM_101_PACKET_REF)
    const api = readFileSync(join(clientRoot, '../api/app/Service/Forms/TemplateSourceAttribution.php'), 'utf8')
    expect(api).toContain(`'${FORM_101_PACKET_REF}'`)
  })

  it('states the boundary and describes signatures as the templates actually carry them', () => {
    expect(form101EmployerPacket.intro).toContain('Formy אינה ברשימת המערכות שאושרו לשנת 2026')
    expect(form101EmployerPacket.boundary).toContain('אין כאן קישור אחד לכל המסמכים')
    const bySlug = Object.fromEntries(form101EmployerPacket.items.map(item => [item.slug, item]))
    expect(bySlug['employee-onboarding-form-template']).toMatchObject({ signed: false, signature: 'ללא חתימה' })
    // The checkbox acknowledges; the signature beside it is optional (P08).
    expect(bySlug['hr-policy-acknowledgment-form-template']).toMatchObject({ signed: true, signature: 'תיבת אישור, וחתימה לבחירה' })
    // The NDA template collects the details for an agreement; its form (API
    // only) has no wording and no signature block.
    expect(bySlug['non-disclosure-agreement-nda-request-template']).toMatchObject({ signed: false, signature: 'ללא חתימה' })
    expect(bySlug['non-disclosure-agreement-nda-request-template'].description).toContain('שדה חתימה לא כלולים')

    // Checked against the catalog structure where the catalog carries one.
    const catalog = localCatalogRecords()
    const hasSignature = (slug: string) => catalog.find((entry: { slug: string }) => entry.slug === slug)
      ?.structure?.properties?.some((field: { type: string }) => field.type === 'signature')
    expect(hasSignature('employment-agreement-form-template')).toBe(true)
    expect(hasSignature('employee-equipment-handover-form-template')).toBe(true)
    expect(hasSignature('hr-policy-acknowledgment-form-template')).toBe(true)
    for (const item of form101EmployerPacket.items) {
      expect(`${item.title} ${item.description}`).not.toMatch(/101/)
    }
  })

  it('mounts on the Form 101 route only, outside the template description', () => {
    const route = read('pages/templates/[slug].vue')
    expect(route).toContain('<Form101EmployerPacket v-if="isForm101Template" />')
    const component = read('components/pages/templates/Form101EmployerPacket.vue')
    expect(component).toContain('state: { ref: FORM_101_PACKET_REF }')
    expect(component).not.toMatch(/[?&]ref=/)
    expect(FORM_101_PACKET_ANCHOR).toBe('form-101-employer-packet')
    expect(FORM_101_ROUTES_ANCHOR).toBe('form-101-employer-routes')
    expect(FORM_101_SEND_ALL_ANCHOR).toBe('form-101-send-all')
    // The template description owns its own anchors; the packet's must not collide with them.
    const description = JSON.parse(read('data/templates/content/form-101.json')).he.description
    for (const anchor of [FORM_101_PACKET_ANCHOR, FORM_101_ROUTES_ANCHOR, FORM_101_SEND_ALL_ANCHOR]) {
      expect(description).not.toContain(`id="${anchor}"`)
    }
  })
})

describe('Form 101 itself: the official routes, from the Tax Authority\'s 2026 rules', () => {
  const routes = form101EmployerPacket.routes
  const rules = FORM_101_OFFICIAL_SOURCES.electronicRules

  it('cites the circular, the printable form and the 2026 booklet by their exact files', () => {
    for (const source of Object.values(FORM_101_OFFICIAL_SOURCES)) {
      expect(new URL(source.url).hostname, source.label).toBe('www.gov.il')
    }
    expect(rules).toMatchObject({ reference: '2026-000058', date: '2026-01-12', pages: 23, approvedSoftwareHouses: 30, readOn: FORM_101_PACKET_VERIFIED_AT })
    expect(rules.sha256).toMatch(/^[0-9a-f]{64}$/)
    // The same circular the boundary doc and the onboarding guide cite.
    expect(read('../docs/seo/form-101-employer-boundaries.mdx')).toContain(rules.sha256)
    expect(read('data/guides/bodies/employee-onboarding.js')).toContain(rules.url)
    // The printable file is the page's own official download, at the edition gov-form-sources records.
    const form101 = getGovFormSource('form-101')!
    expect(FORM_101_OFFICIAL_SOURCES.printableForm.url).toBe(form101.pdfUrl)
    expect(FORM_101_OFFICIAL_SOURCES.printableForm.edition).toBe(form101.pdfEdition.revision)
    expect(FORM_101_OFFICIAL_SOURCES.printableForm.sha256).toBe('a5bfa867340f6569fb4e7d98e83a421e362f5c4b5ecf32037d6b51869913f8ad')
    expect(routes.sources).toEqual(Object.values(FORM_101_OFFICIAL_SOURCES))
  })

  it('names both routes, the employer\'s signature and the consequence of an incomplete form', () => {
    expect(routes.headers).toEqual(['הדרך', 'העובד', 'המעסיק'])
    expect(routes.rows.map(row => row[0])).toEqual(['הטופס הרשמי להדפסה', 'מערכת 101 אלקטרונית שרשות המסים אישרה'])
    for (const row of routes.rows) expect(row).toHaveLength(routes.headers.length)
    expect(routes.rows[1][2]).toContain('חותם עליו בחתימה אלקטרונית מאושרת')
    expect(routes.consequence).toContain('"טופס לקוי"')
    expect(routes.consequence).toContain('ניכוי מס מרבי לעובד')
    expect(routes.consequence).toContain('ב.3.א')
    expect(routes.checks.join(' ')).toContain(`רשומים ${rules.approvedSoftwareHouses} בתי תוכנה`)
    expect(routes.checks.join(' ')).toContain('ב.3.ד')
    expect(routes.freshness).toContain('בדקו בדף השירות')
    expect(routes.freshness).toContain(FORM_101_OFFICIAL_SOURCES.printableForm.edition)
  })

  it('states Formy\'s status exactly, and never as approved', () => {
    expect(routes.formyStatus).toContain('Formy אינה ברשימת המערכות שאושרו לשנת 2026')
    expect(routes.formyStatus).toContain('חתימה אלקטרונית רגילה, לא חתימה אלקטרונית מאושרת')
    expect(routes.formyStatus).toContain('לא כטופס, לא כקובץ PDF לחתימה ולא בשליחה מרוכזת')
    expect(packetText).not.toMatch(/Formy\s+(?:היא|הינה)\s+מערכת\s+מאושרת|Formy\s+מאושרת|מאושרת\s+על\s+ידי\s+רשות\s+המסים\s+ל-?Formy/)
    expect(packetText).not.toContain('חתימה אלקטרונית מאושרת ב-Formy')
  })
})

describe('sending the other documents to every employee at once', () => {
  const sendAll = form101EmployerPacket.sendAll
  const text = strings(sendAll).join('\n')

  it('keeps Form 101 out of bulk send', () => {
    expect(sendAll.heading).toContain('לא טופס 101')
    expect(sendAll.lead).toMatch(/^את טופס 101 לא שולחים ב/)
  })

  it('states the limits the code enforces', () => {
    const limits = FORM_101_SEND_LIMITS
    expect(readApi('app/Http/Controllers/BulkSendController.php')).toContain(`'recipients' => ['nullable', 'array', 'max:${limits.bulkRecipients}']`)
    const signing = readApi('config/signing.php')
    expect(signing).toContain(`env('FORMY_SIGNING_MAX_INVITES_PER_HOUR', ${limits.invitationsPerHour})`)
    expect(signing).toContain(`env('FORMY_SIGNING_REMINDER_AFTER_HOURS', ${limits.signingReminderHours})`)
    expect(signing).toContain(`env('FORMY_SIGNING_REMINDER_MAX', ${limits.signingReminderMax})`)
    const bulk = readApi('config/bulk_send.php')
    expect(bulk).toContain(`env('FORMY_BULK_SEND_INVITE_TTL_SECONDS', ${limits.fillInviteDays * 24 * 60 * 60})`)
    expect(bulk).toContain(`env('FORMY_BULK_SEND_REMINDER_MIN_INTERVAL_HOURS', ${limits.fillReminderHours})`)
    // The numbers the reader sees are these numbers.
    expect(text).toContain(`תקף ${limits.fillInviteDays} ימים`)
    expect(text).toContain(`לכל היותר פעם ב-${limits.fillReminderHours} שעות`)
    expect(text).toContain(`כל ${limits.signingReminderHours} שעות, עד שלוש פעמים`)
    expect(limits.signingReminderMax).toBe(3)
    expect(text).toContain(`עד ${new Intl.NumberFormat('he-IL').format(limits.bulkRecipients)} עובדים`)
    expect(text).toContain(`עד ${limits.invitationsPerHour} הזמנות בשעה`)
  })

  it('reminds a fill batch by hand only, and re-mints the link it reminds with', () => {
    const service = readApi('app/Services/BulkSend/BulkSendService.php')
    expect(service).toContain('Fill batches only')
    expect(service).toContain('$this->deliverInvite($bulk, $form, $recipient, isReminder: true);')
    expect(service).toContain('Re-minting also revokes the old one')
    // The only scheduled reminders are the signing rounds'.
    const kernel = readApi('app/Console/Kernel.php')
    expect(kernel).toContain("formy:process-signing-reminders")
    expect(kernel).not.toMatch(/bulk[-_]?send[^\n]*remind|remind[^\n]*bulk[-_]?send/i)
    expect(sendAll.facts.find(fact => fact.term === 'תזכורות')!.detail).toMatch(/^אין תזכורות אוטומטיות על משלוח למילוי\./)
  })

  it('carries a fill batch\'s values in each employee\'s link, and fills no signature or file from a column', () => {
    const service = readApi('app/Services/BulkSend/BulkSendService.php')
    expect(service).toContain("return front_url('/forms/' . $form->slug . '?' . implode('&', $pairs));")
    // A column maps to any answerable field; a signature answer that is not a
    // drawn image is checked as an uploaded file, so a typed value never passes for one.
    expect(prefillableFields([{ id: 'a', type: 'nf-text' }, { id: 'b', type: 'text' }]).map(field => field.id)).toEqual(['b'])
    const validator = readApi('app/Service/Forms/Submissions/SubmissionAnswerValidator.php')
    expect(validator).toContain("str_starts_with($value, 'data:')")
    expect(validator).toContain('StorageFile::forField($this->form, $property)')
    expect(text).toContain('חתימה וקבצים: כל עובד חותם ומעלה בעצמו')
    expect(text).toContain('לא שמים בעמודה מספר זהות או שכר')
  })

  it('sends no PDF to Google Drive and attaches the completion certificate by default', () => {
    const drive = readApi('app/Integrations/Handlers/GoogleDriveIntegration.php')
    expect(drive).toContain('SubmissionFilePathService::carriesUploads($property)')
    expect(drive).not.toMatch(/pdf/i)
    expect(readApi('app/Models/Forms/Form.php')).toContain(`'pdf_settings' => '{"include_signature_certificate":true}'`)
    expect(text).toContain('ל-Google Drive עוברים רק קבצים שהועלו ותמונות של חתימות שצוירו, לא קובצי ה-PDF')
  })

  it('gates bulk send and the copy to the employee from Lite, and keeps bulk send out of the trial', () => {
    const tiers = FALLBACK_PLAN_MATRIX.tier_order
    const plans = readApi('config/plans.php')
    for (const feature of ['bulk_send', 'email_advanced_recipients']) {
      expect([...plans.matchAll(new RegExp(`'${feature}' => (true|false)`, 'g'))].map(match => match[1]), feature)
        .toEqual(tiers.map((tier: string) => String(tier !== 'free')))
    }
    expect(FORM_101_BULK_SEND_TIER).toBe('lite')
    expect(FORM_101_SUBMISSION_COPY_TIER).toBe('lite')
    expect(readApi('app/Service/Plans/PlanPolicy.php')).toMatch(/TRIAL_WITHHELD_FEATURES = \[[^\]]*'bulk_send'/)
    expect(sendAll.lead).toContain('זמין ממסלול Lite, לא בתקופת הניסיון')
    // The copy to the employee is gated on the same plan feature in the editor.
    expect(read('components/open/forms/fields/components/EmailFieldSubmissionCopySettings.vue')).toContain('feature="email_advanced_recipients"')
  })

  it('quotes every interface label exactly as he.json renders it', () => {
    for (const [key, label] of Object.entries(FORM_101_UI_LABELS)) {
      expect(lookup(key), key).toBe(label)
      expect(packetText, key).toContain(`״${label}״`)
    }
  })
})

describe('Form 101 packet provenance', () => {
  it('names capabilities the manifest, the /features directory or the code records', () => {
    const known = new Set([
      ...capabilities.map((entry: { id: string }) => entry.id),
      ...CAPABILITY_ROWS.map((row: { id: string }) => row.id),
      ...CODE_CAPABILITIES.map((entry: { id: string }) => entry.id),
    ])
    for (const id of FORM_101_PACKET_CAPABILITIES) expect(known.has(id), id).toBe(true)
    expect(FORM_101_PACKET_VERIFIED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('gives /templates/form-101 a checked record instead of the template family rule', async () => {
    const { STANDING_APPROVAL } = await import('../../data/editorial/standing-approval.js')
    const record = TEMPLATE_PAGE_PROVENANCE['/templates/form-101']
    expect(record).toEqual({
      capabilities: [...FORM_101_PACKET_CAPABILITIES],
      lastVerified: FORM_101_PACKET_VERIFIED_AT,
      author: 'tomer-gal',
      approvedBy: STANDING_APPROVAL.approval,
    })
    const inventory = read('scripts/seo/page-provenance-inventory.mjs')
    expect(inventory).toContain("import { TEMPLATE_PAGE_PROVENANCE } from '../../data/seo/template-page-provenance.js'")
    expect(inventory).toContain('TEMPLATE_PAGE_PROVENANCE[url]')
  })

  it('dates /templates/form-101 by the packet module as well as its own files', () => {
    const generator = read('scripts/generate-sitemap-lastmod.mjs')
    expect(generator).toContain("'form-101': ['client/data/seo/form-101-employer-packet.js']")
  })
})

describe('Form 101 is never offered as a Formy template or digital system', () => {
  const BANNED = [
    'תבנית טופס 101 דיגיטלי',
    'תבנית טופס 101 הדיגיטלית',
    'טופס 101 דיגיטלי — כרטיס העובד',
    'תבנית דיגיטלית מלאה של טופס 101',
    'יצירת טופס 101 דיגיטלי',
    'לאסוף טופסי 101',
    'למילוי טופס 101 אונליין',
    'טופס 101 להורדה ולמילוי מקוון',
    'איסוף טופס 101',
    'אספו טופס 101',
    'התחילו מתבנית טופס 101',
    "label: 'טופס 101 דיגיטלי'",
    "title: 'טופס 101 דיגיטלי'",
    'For a Form 101',
    'טופס 101 הדיגיטלי',
    'טופס 101 עם הסתעפות',
    'מתאים לטופס 101',
    'ומילוי דיגיטלי בעברית עם חתימה',
  ]
  const roots = ['pages', 'components', 'data/seo', 'i18n/lang']
  const files: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(join(clientRoot, dir))) {
      const rel = join(dir, name)
      if (statSync(join(clientRoot, rel)).isDirectory()) walk(rel)
      else if (/\.(vue|js|json)$/.test(name) && !name.includes('generated')) files.push(rel)
    }
  }
  roots.forEach(walk)
  const contents = new Map(files.map(file => [file, read(file)]))

  it.each(BANNED)('no marketing or product copy says "%s"', (phrase) => {
    const hits = files.filter(file => contents.get(file)!.includes(phrase))
    expect(hits).toEqual([])
  })

  it('keeps the explainer honest and routes its employer CTA to the packet', () => {
    const post = blogPosts.find(entry => entry.slug === 'form-101-explained')!
    const text = JSON.stringify(post)
    expect(text).toContain('Formy אינה מערכת מאושרת')
    expect(text).not.toContain('הטופס נשמר כ-PDF חתום')
    expect(text).not.toContain('בכל מקרה מגישים את הטופס המעודכן תוך 7 ימים')
    expect(post.commercialCallout.to).toBe(`/templates/form-101#${FORM_101_PACKET_ANCHOR}`)
    expect(post.cta).toMatchObject({ ref: 'blog_form_101_explained', to: `/templates/form-101#${FORM_101_PACKET_ANCHOR}` })
    expect(post.commercialCallout.text).not.toMatch(/בנק|בריאות/)
  })

  it('labels the government-forms hub card for Form 101 as the official PDF, not a digital version', () => {
    const hub = read('pages/templates/israeli-government-forms.vue')
    expect(hub).toMatch(/formyTo: '\/templates\/form-101',\n\s+formyLabel: 'PDF רשמי וערכת קליטה',/)
    expect(hub).not.toContain('ואופציה להתחיל גרסה דיגיטלית של Formy')
  })
})
