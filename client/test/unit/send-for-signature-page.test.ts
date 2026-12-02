import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'
import { OG_CARDS, ogCardPath } from '../../data/seo/og-cards.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { resolvePostAuthDestination } from '../../lib/auth/post-auth-destination'
import { buildAuthIntention, parseAuthIntention } from '../../lib/auth/template-intent'
import { buildCreateFormData } from '../../lib/forms/createFlow'
import { localCatalogRecords, templateContentHe } from '../support/template-content.js'
import { SIGNATURE_SCREENSHOTS } from '../../data/seo/signature-screenshots.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'
import { CaptureSources, captureSourcesHtml } from '../support/capture-sources'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const source = read('../../pages/features/send-for-signature.vue')
const descriptor = parse(source).descriptor
const templateSlug = 'work-completion-confirmation-form-template'
const template = localCatalogRecords().find((entry: { slug: string }) => entry.slug === templateSlug)

function pageSetup({ authenticated = false, localActor = false, selfHosted = false, publicRegistration = false } = {}) {
  const head: { script: { key: string, innerHTML: Vue.ComputedRef<string> }[] }[] = []
  const mounted: (() => void)[] = []
  const actor = { isAuthenticated: Vue.ref(authenticated), isLocalActorMode: Vue.ref(localActor) }
  let metadata: Record<string, unknown> = {}
  const dependencies = {
    computed: Vue.computed,
    ref: Vue.ref,
    onMounted: (callback: () => void) => { mounted.push(callback) },
    ogCardPath,
    SIGNATURE_SCREENSHOTS,
    TOMER_GAL,
    authorPersonJsonLd,
    definePageMeta: () => {},
    defineRouteRules: () => {},
    useRuntimeConfig: () => ({ public: { appName: 'Formy', appUrl: 'https://formy.test' } }),
    usePublicAssetUrl: () => (path: string) => path,
    useCurrentActor: () => actor,
    useFeatureFlag: (key: string) => key === 'self_hosted' ? selfHosted : publicRegistration,
    useOpnSeoMeta: (value: Record<string, unknown>) => { metadata = value },
    useHead: (value: typeof head[number]) => { head.push(value) },
  }
  const script = descriptor.scriptSetup!.content
    .replace(/^[\t ]*import\s[\s\S]*?\sfrom\s+['"][^'"]+['"];?\s*$/gm, '')
  const page = new Function('dependencies', `
    const { ${Object.keys(dependencies).join(', ')} } = dependencies
    ${script}
    return {
      publicAssetUrl, primaryCta, primaryCtaFinal, templatePreview, pageHeading, heroImage, heroShot,
      timelineShot, signerShot, pdfShot, bulkShot, heroProof, sectionNav, valueProps, workflowSteps, roundsBlocks,
      roundSetupSteps, roundControls, reminderFacts, roundStatuses, bulkSteps, signerAssurance,
      deliveryChannels, legalPoints, useCases, comparisonRows,
      scopeNotes, relatedLinks, faqItems, canonicalUrl, seoDescription, seoTitle,
      author, lastUpdatedIso, contentUpdatedLabel
    }
  `)(dependencies)
  const schema = (key: string) => JSON.parse(head[0].script.find(item => item.key === key)!.innerHTML.value)
  return { page, head, metadata, schema, actor, mount: () => mounted.forEach(callback => callback()) }
}

async function renderPage(options = {}) {
  const result = pageSetup(options)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/features', name: 'features', component: {} },
      { path: '/pricing', name: 'pricing', component: {} },
      { path: '/register', name: 'register', component: {} },
      { path: '/login', name: 'login', component: {} },
      { path: '/forms/create', name: 'forms-create', component: {} },
      { path: '/:pathMatch(.*)*', component: {} },
    ],
  })
  const render = new Function('Vue', compile(descriptor.template!.content, { mode: 'function', prefixIdentifiers: true }).code)(Vue)
  const app = Vue.createSSRApp({ setup: () => result.page, render })
  const warnings: string[] = []
  app.config.warnHandler = message => warnings.push(message)
  app.component('NuxtLink', Vue.defineComponent({
    props: ['to'],
    setup: (props, { slots }) => () => Vue.h('a', { href: router.resolve(props.to).href }, slots.default?.()),
  }))
  // The help-center callout (HelpArticleCallout.vue) is checked by help-center.test.ts.
  app.component('HelpArticleCallout', { render: () => null })
  // The owner-review line (OwnerReviewNote.vue) is checked by owner-reviews.test.ts;
  // it shows nothing until data/seo/owner-reviews.js lists the page.
  app.component('OwnerReviewNote', { render: () => null })
  // The signing report link (SigningReportMention.vue) renders nothing until a
  // report is published; data-reports.test.ts and data-report-mention.spec.ts check it.
  app.component('SigningReportMention', { render: () => null })
  app.component('UIcon', { render: () => Vue.h('span') })
  app.component('CaptureSources', CaptureSources)
  // The embedded how-to clip has its own tests (how-to-videos.test.ts); here it
  // only has to hold its place and its section-nav anchor.
  app.component('HowToVideoEmbed', Vue.defineComponent({
    props: ['slug', 'heading'],
    setup: (props) => () => Vue.h('section', { id: `video-${props.slug}` }, props.heading),
  }))
  const html = await renderToString(app)
  expect(warnings).toEqual([])
  return { ...result, html }
}

describe('send-for-signature: a real repeat-customer starting point', () => {
  it('uses a matching social card without implied automatic delivery or cryptographic PDF signing', () => {
    const card = OG_CARDS.find(card => card.id === 'send-for-signature')
    expect(card?.sub).toBe('טופס ללקוח · חתימה מהנייד · הפקת PDF מההגשה')
    expect(card?.sub).not.toMatch(/מייל|וואטסאפ|SMS|PDF חתום/)
    const { metadata } = pageSetup()
    const image = readFileSync(new URL('../../public/img/og/send-for-signature.jpg', import.meta.url))
    const hash = createHash('sha256').update(image).digest('hex')
    expect(Vue.unref(metadata.ogImage)).toBe(`https://formy.test/img/og/send-for-signature.${hash}.jpg`)
    expect(image.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]))
  })

  it('opens a Free-fitting customer-signature template, not a supplier-signature document', () => {
    expect(template).toBeDefined()
    const fields = template.structure.properties
    expect(fields.length).toBeLessThanOrEqual(FALLBACK_PLAN_MATRIX.tiers.free.limits.fields_per_form)
    expect(fields.filter((field: { type: string }) => field.type === 'signature')).toEqual([
      expect.objectContaining({ name: 'חתימת הלקוח לאישור ביצוע העבודה', required: true }),
    ])
    expect(fields.some((field: { type: string }) => field.type === 'files')).toBe(false)
    const initialized = buildCreateFormData({ structure: template.structure, sourceTemplate: templateSlug })
    expect(initialized.properties).toEqual(fields)
    expect(initialized.layout_rtl).toBe(true)
    expect(initialized.template_source.slug).toBe(templateSlug)
    expect(initialized).not.toHaveProperty('pdf_settings.include_signature_certificate', true)
  })

  it.each([
    [{}, 'register'],
    [{ authenticated: true }, 'forms-create'],
    [{ localActor: true }, 'forms-create'],
    [{ selfHosted: true }, 'login'],
    [{ selfHosted: true, publicRegistration: true }, 'register'],
  ])('preserves explicit template selection for %j', (options, routeName) => {
    const { page, mount } = pageSetup(options)
    mount()
    for (const [cta, ref] of [
      [page.primaryCta.value, 'features_send_for_signature'],
      [page.primaryCtaFinal.value, 'features_send_for_signature_final'],
    ]) {
      expect(cta.to).toEqual({ name: routeName, query: { template: templateSlug, ref } })
      expect(cta.to.query).not.toHaveProperty('plan')
      expect(cta.label).toContain('תבנית')
    }
    expect(page.templatePreview).toBe(`/templates/${templateSlug}`)
  })

  it.each([
    [{ authenticated: true }, 'register'],
    [{ authenticated: true, selfHosted: true }, 'login'],
  ])('keeps cached SSR deterministic and updates the owner CTA after mount for %j', async (options, fallback) => {
    const { html, page, actor, mount } = await renderPage(options)
    expect(html).toContain(`/${fallback}?template=${templateSlug}&amp;ref=features_send_for_signature`)
    expect(page.primaryCta.value.to.name).toBe(fallback)
    expect(page.primaryCtaFinal.value.to.name).toBe(fallback)
    mount()
    for (const cta of [page.primaryCta.value, page.primaryCtaFinal.value]) {
      expect(cta.to.name).toBe('forms-create')
      expect(cta.to.query.template).toBe(templateSlug)
    }
    expect(page.primaryCta.value.to.query.ref).toBe('features_send_for_signature')
    expect(page.primaryCtaFinal.value.to.query.ref).toBe('features_send_for_signature_final')
    actor.isAuthenticated.value = false
    expect(page.primaryCta.value.to.name).toBe(fallback)
  })

  it('uses the existing bounded auth handoff without inventing feature-ref attribution', () => {
    const intention = buildAuthIntention(`/register?template=${templateSlug}&ref=features_send_for_signature`)
    const context = parseAuthIntention(intention)
    expect(context.template).toBe(templateSlug)
    expect(resolvePostAuthDestination({ isNewUser: true, ...context })).toMatchObject({
      name: 'forms-create', query: { template: templateSlug },
    })
    expect(resolvePostAuthDestination({ ...context })).toMatchObject({
      name: 'forms-create', query: { template: templateSlug },
    })
    expect(resolvePostAuthDestination({ isInvited: true, isNewUser: true, ...context })).toEqual({ name: 'home' })
    expect(resolvePostAuthDestination({ intendedUrl: '/forms/existing/edit', ...context })).toBe('/forms/existing/edit')
    expect(resolvePostAuthDestination({ isNewUser: true, checkoutPlan: 'lite', checkoutYearly: true, ...context }))
      .toMatchObject({ name: 'redirect-checkout', query: { plan: 'lite', yearly: 'true' } })
  })

  it('renders actual usable links, required setup and two independent customer completions', async () => {
    const { html, page } = await renderPage()
    expect(html).toContain('dir="rtl"')
    expect(html).toContain(`/register?template=${templateSlug}&amp;ref=features_send_for_signature`)
    expect(html).toContain(`/templates/${templateSlug}`)
    expect(html).toContain('/tools/signature-maker')
    expect(html).toContain('/features/digital-signature')
    expect(html).toContain('/pricing')
    expect(html).toContain('הלקוח ממלא את פרטי העבודה בטופס')
    expect(html).toContain('חתימה של בעל העסק על מסמך אינה מחליפה אותו')
    expect(html).toContain('חלון פרטי חדש')
    expect(html).toContain('ללא פרטים או חתימה קודמים')
    expect(html).toContain('שני אישורים חתומים הם שתי יחידות')
    expect(html).toContain('אישור ההשלמה, עם התיעוד הטכני, נכלל ב-PDF כברירת מחדל')
    expect(html).toContain('ואפשר לכבות אותה בהגדרות ה-PDF')
    expect(html).toContain('בתבנית הצעת המחיר העסק ממלא את ההצעה, והלקוח חותם או מאשר רק בשלב לקוח שמוסיפים לסבב החתימות')
    expect(page.workflowSteps).toHaveLength(4)
    for (const step of page.workflowSteps) {
      expect(html).toContain(step.title)
      expect(html).toContain(step.description)
    }
    for (const item of page.sectionNav) expect(html).toContain(`id="${item.id}"`)
  })

  it('preserves plan qualifiers, pending reservations and free unsigned utility', async () => {
    const { html } = await renderPage()
    const free = FALLBACK_PLAN_MATRIX.tiers.free
    expect(html).toContain(`${free.limits.signed_submissions_limit} מסמכים חתומים בחודש קלנדרי`)
    expect(html).toContain(`עד ${free.limits.max_signing_steps} שלבים נוספים ב-Free`)
    expect(html).toContain('תגובות רגילות ללא חתימה')
    expect(html).toContain('מסמך שממתין לחתימה בסבב יכול לשריין יחידה')
    expect(html).toContain('חתימה שכבר ניתנה אינה נמחקת מהספירה')
    expect(html).toContain('מ-Lite אפשר להוסיף גם שדה להעלאת קבצים')
    expect(html).toContain('זמין מ-Lite')
    expect(html).toContain('Basic מוסיף שיתוף צוות')
    expect(html).toContain('חיבור Slack זמין מ-Basic')
    expect(free.features.signing_flows).toBe(true)
    expect(free.features.file_upload).toBe(false)
    expect(free.features.bulk_send).toBe(false)
  })

  it('keeps visible content and structured metadata aligned without unmeasured guarantees', async () => {
    const { html, page, metadata, schema } = await renderPage()
    const canonical = 'https://formy.test/features/send-for-signature'
    expect(page.canonicalUrl.value).toBe(canonical)
    expect(Vue.unref(metadata.ogUrl)).toBe(canonical)
    expect(metadata.description).toBe(page.seoDescription)
    expect(page.seoDescription.length).toBeLessThanOrEqual(160)
    const webpage = schema('sfs-webpage-jsonld')
    expect(webpage).toMatchObject({
      url: canonical, headline: page.pageHeading, description: page.seoDescription,
      datePublished: '2026-06-28',
    })
    expect(html).toContain(page.pageHeading)
    const howTo = schema('sfs-howto-jsonld')
    expect(howTo).not.toHaveProperty('totalTime')
    expect(howTo.step.map((step: { text: string }) => step.text)).toEqual(page.workflowSteps.map((step: { description: string }) => step.description))
    expect(schema('sfs-faq-jsonld').mainEntity).toEqual(page.faqItems.map((faq: { question: string, answer: string }) => ({
      '@type': 'Question', name: faq.question,
      acceptedAnswer: { '@type': 'Answer', text: faq.answer },
    })))
    expect(source).not.toMatch(/מעלים מסמך או בונים טופס|תוך דקות|קביל לפי חוק|תיעוד שמחזיק|כך שברור מי חתם/)
    expect(html).toContain('היא אינה הוכחה לשמירת העיצוב המקורי')
    expect(html).toContain('לא את הזהות האזרחית')
    expect(html).toContain('אינה מבטיחה קבילות')
    expect(html).toContain('SMS מתוך סבב חתימות זמין מ-Lite ומעלה')
    expect(html).toContain('Formy אינה מחליפה נוטריון')
  })

  it('answers the legal question from the law and Amendment 3, with the dates they were read', async () => {
    const { html, page, schema } = await renderPage()
    const legal = page.faqItems.find((item: { question: string }) => item.question === 'האם חתימה מרחוק קבילה מבחינה משפטית?')
    expect(legal.answer).toContain('"לא תישלל קבילותה של חתימה רק בשל היותה חתימה אלקטרונית"')
    expect(legal.answer).toContain('"ובלבד שמתקיימות, ברמת ודאות מספקת בנסיבות העניין, התכליות לדרישת החתימה"')
    expect(legal.answer).toContain('אינה גורם מאשר')
    expect(legal.answer).not.toMatch(/התוקף תלוי במסמך/)
    expect(legal.links.map((link: { href?: string, to?: string }) => link.href || link.to)).toEqual([
      'https://www.nevo.co.il/law_html/law00/72042.htm',
      'https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf',
      '/features/digital-signature#legal',
    ])
    for (const link of legal.links) expect(html).toContain(`href="${link.href || link.to}"`)
    expect(html).toContain('בנוסח המעודכן ליום 30.09.2026; נקרא ב-5 בנובמבר 2026')
    // The links are for readers; the FAQ JSON-LD keeps the plain answer.
    expect(JSON.stringify(schema('sfs-faq-jsonld'))).not.toContain('nevo.co.il')
  })

  it('shows the original-PDF path with its real limits and capture, and says what the quota counts', async () => {
    const { html, page } = await renderPage()
    expect(page.pdfShot).toBe(SIGNATURE_SCREENSHOTS.pdfEditor)
    const block = html.slice(html.indexOf('data-testid="sfs-original-pdf"'))
    expect(block).toContain('&quot;טופס על גבי PDF מקורי&quot;')
    expect(block).toContain('בלשונית &quot;שליחה ותגובות&quot;')
    expect(block).toContain('עד 10 MiB ועד 30 עמודים')
    expect(block).toContain('קובץ שכבר נחתם דיגיטלית')
    expect(block).toContain(`src="${SIGNATURE_SCREENSHOTS.pdfEditor.jpg}"`)
    expect(block).toContain('href="/blog/how-to-sign-a-pdf"')
    expect(html).toContain('מה נספר במכסה')
    expect(source).not.toContain('מה מזה נגרע')
    // /solutions/digital-signature is merged into /features/digital-signature.
    expect(source).not.toContain('/solutions/digital-signature')
    expect(page.relatedLinks.find((link: { to: string }) => link.to === '/tools/signature-maker').label).toBe('מחולל חתימה גרפית חינם')
  })

  it('discloses the actual participant save cap in the capability list and visible/schema FAQ', async () => {
    const rule = read('../../../api/app/Http/Requests/Forms/UpdateSigningStepsRequest.php')
      .match(/'steps'\s*=>\s*\[[^\]]*'max:(\d+)'/)
    expect(rule).not.toBeNull()
    const serverCap = Number(rule![1])
    const { page, html, schema } = await renderPage()
    const capability = page.roundsBlocks[0].points[0]
    const faq = page.faqItems.find((item: { question: string }) => item.question === 'אפשר להחתים כמה אנשים על אותו מסמך?')
    for (const copy of [capability, faq.answer]) {
      expect(copy).toContain(`עד ${serverCap} ב-Pro וב-Unlimited`)
      expect(copy).toContain('תקרת השמירה הנוכחית')
      expect(copy).toContain('אין תקרת משתתפים נוספת מצד המסלול')
      expect(copy).not.toContain('ללא תקרה ב-Pro')
      expect(html).toContain(copy)
    }
    for (const role of ['חותם', 'מאשר', 'מאשר קבלה', 'נמען עותק']) {
      expect(faq.answer).toContain(role)
    }
    expect(faq.answer).toContain('נספר כשלב נפרד')
    expect(faq.answer).toContain('לפי הסדר שקבעתם')
    expect(faq.answer).toContain('משיב הטופס המקורי אינו נספר בין המשתתפים הנוספים')
    expect(faq.answer).toContain('מסמך אחד נספר פעם אחת בלבד')
    expect(schema('sfs-faq-jsonld').mainEntity).toContainEqual({
      '@type': 'Question', name: faq.question,
      acceptedAnswer: { '@type': 'Answer', text: faq.answer },
    })
  })

  // The NDA card links the NDA request form, which collects the details for an
  // agreement and has no agreement wording and no signature field. No NDA
  // template to sign exists, so the card says what to add, as the price-quote
  // card does.
  it('starts the NDA card from the request form, and says signing needs wording and a signature field added', async () => {
    const { page, html } = await renderPage()
    const ndaSlug = 'non-disclosure-agreement-nda-request-template'
    const nda = page.useCases.find((useCase: { to: string }) => useCase.to === `/templates/${ndaSlug}`)
    expect(nda).toEqual({
      label: 'הסכמי סודיות (NDA)',
      description: 'מתחילים מטופס לבקשת הסכם סודיות, שאוסף את פרטי המבקש, את מטרת ההסכם ואת התקופה המבוקשת. כדי לקבל חתימה על ההסכם מוסיפים לטופס את הנוסח שלכם ושדה חתימה; מילוי הבקשה אינו חתימה.',
      to: `/templates/${ndaSlug}`,
    })
    expect(html).toContain(nda!.description)
    expect(html).toContain(`href="/templates/${ndaSlug}"`)
    expect(source).not.toContain('ומגדירים את החתימה הנדרשת')
    // What the card says the form collects: the requester, the purpose and the
    // requested dates; no field in it is a signature.
    const fields = templateContentHe[ndaSlug].structure.properties.map((field: { name: string }) => field.name)
    expect(fields).toEqual(expect.arrayContaining([
      'שם מלא', 'שם החברה / הארגון', 'תפקיד', 'מטרת ההסכם', 'תאריך תחילה מבוקש', 'תאריך סיום / תוקף מבוקש',
    ]))
    expect(fields.join(' ')).not.toContain('חתימה')
  })
})

describe('send-for-signature: the signing-round controls as production runs them (#25, checked 2026-10-16)', () => {
  const signing = read('../../../api/config/signing.php')
  const signature = read('../../../api/config/signature.php')
  const configNumber = (text: string, key: string) => Number(text.match(new RegExp(`'${key}'\\s*=>\\s*\\(int\\) env\\('[A-Z_]+',\\s*(\\d+)\\)`))?.[1])

  it('states the reminder cadence the reminder job uses, and no per-step reminder time', async () => {
    expect(configNumber(signing, 'after_hours')).toBe(72)
    expect(configNumber(signing, 'max_per_participant')).toBe(3)
    expect(configNumber(signing, 'remind_cooldown_minutes')).toBe(15)
    expect(configNumber(signing, 'participant_token_ttl_seconds')).toBe(14 * 24 * 3600)
    // The job reads the global schedule only; the step field is saved but ignored.
    expect(read('../../../api/app/Console/Commands/ProcessSigningReminders.php')).not.toContain('reminder_after_hours')
    const { html, page } = await renderPage()
    const reminders = page.reminderFacts.join(' ')
    expect(reminders).toContain('72 שעות אחרי ההזמנה, ושוב כל 72 שעות, עד 3 תזכורות')
    expect(reminders).toContain('לוח הזמנים הזה קבוע לכל השלבים')
    expect(reminders).toContain('לכל היותר פעם ב-15 דקות')
    expect(page.roundControls.find((c: { label: string }) => c.label === 'פקיעת תוקף אחרי (שעות)').description)
      .toContain('מ-1 עד 8,760 שעות. בלי ערך, הקישור תקף 14 יום')
    const faq = page.faqItems.find((item: { question: string }) => item.question === 'אפשר לקבוע מתי תצא תזכורת לחותם?')
    expect(faq.answer).toMatch(/^לא\./)
    for (const copy of [reminders, faq.answer]) expect(html).toContain(copy.split('.')[0])
    expect(source).not.toMatch(/תזכורת אחרי \d+ שעות שתקבעו|לקבוע מתי תצא תזכורת לכל שלב/)
  })

  it('names the order, decline and send-back controls by their UI labels and never offers parallel steps', async () => {
    const { html, page } = await renderPage()
    for (const label of ['מה נדרש מהם', 'מי הנמען', 'ערוץ שליחה', 'דרישת אימות בקוד חד־פעמי', 'פקיעת תוקף אחרי (שעות)', 'מותר להחזיר לתיקון']) {
      expect(page.roundControls.map((c: { label: string }) => c.label)).toContain(label)
    }
    const setup = page.roundSetupSteps.join(' ')
    for (const label of ['"שליחה ותגובות"', '"סבב חתימות"', '"הפעלת סבב חתימות"', '"הוספת שלב"', '"סדר הסבב"', '"שמירת הסבב"']) {
      expect(setup).toContain(label)
    }
    expect(html).toContain('דחייה&quot; עוצרת את הסבב לכולם')
    expect(page.roundStatuses).toEqual(['ממתין לחתימה', 'הושלם', 'נדחה', 'הוחזר לתיקון', 'בוטל', 'פג תוקף'])
    // The editor renumbers steps one after another; equal routing orders exist only in the API.
    expect(source).not.toMatch(/במקביל|מקבילי/)
  })

  it('keeps the one-time code optional, off by default, and never identity verification', async () => {
    expect(configNumber(signature, 'length')).toBe(6)
    expect(configNumber(signature, 'ttl_seconds')).toBe(600)
    expect(configNumber(signature, 'max_attempts')).toBe(5)
    expect(read('../../lib/forms/signingDefaults.js')).toContain('require_identity_verification: false')
    const { page } = await renderPage()
    const code = page.signerAssurance[0].description
    expect(code).toContain('כבוי כברירת מחדל')
    expect(code).toContain('בן 6 ספרות שתקף 10 דקות')
    expect(code).toContain('ב-SMS כשהשלב משתמש ב-SMS ולמספר יש הרשאה רשומה, ואחרת במייל')
    expect(code).toContain('ולא מהווה בדיקת זהות אזרחית')
    expect(source).not.toMatch(/אימות זהות ב-SMS|מאמת את זהות החותם/)
  })

  it('describes bulk send with its gate, sources, per-recipient values and all-or-nothing quota', async () => {
    const lite = FALLBACK_PLAN_MATRIX.tiers.lite
    expect(lite.features.bulk_send).toBe(true)
    expect(read('../../../api/app/Http/Controllers/BulkSendController.php')).toContain("'recipients' => ['nullable', 'array', 'max:5000']")
    const { page } = await renderPage()
    const bulk = page.bulkSteps.map((step: { description: string }) => step.description).join(' ')
    expect(bulk).toContain('"שליחה לחתימה"')
    expect(bulk).toContain('"שליחה למילוי"')
    expect(bulk).toContain('עד 5,000 נמענים ברשימה אחת')
    expect(bulk).toContain('עמודה בקובץ בשם של שדה בטופס')
    expect(bulk).toContain('אם היתרה לא מספיקה לא נשלח דבר')
    expect(bulk).toContain('"המשך שליחה"')
    expect(source).toContain('זמין במסלולים בתשלום מ-Lite, לא בתקופת הניסיון')
  })

  it('shows the recipients step of a bulk send, as captured', async () => {
    const { html, page } = await renderPage()
    expect(page.bulkShot).toBe(SIGNATURE_SCREENSHOTS.bulkRecipients)
    const block = html.slice(html.indexOf('id="bulk"'), html.indexOf('id="delivery"'))
    expect(block).toContain(`src="${SIGNATURE_SCREENSHOTS.bulkRecipients.jpg}"`)
    expect(block).toContain('הצילום נלקח בשליחה למילוי')
  })

  it('says Formy signs an uploaded original PDF, within its limits', async () => {
    const { page } = await renderPage()
    const faq = page.faqItems.find((item: { question: string }) => item.question === 'אפשר להעלות PDF קיים ולשלוח אותו כפי שהוא לחתימה?')
    expect(faq.answer).toMatch(/^כן\./)
    expect(faq.answer).toContain('"טופס על גבי PDF מקורי"')
    expect(faq.answer).toContain('עד 10 MiB ו-30 עמודים')
    expect(faq.answer).toContain('קובץ שכבר נחתם דיגיטלית')
  })

  it('shows real screenshots with their alt text and caption, the round settings as the hero', async () => {
    const { html, page, schema } = await renderPage()
    expect(page.heroShot).toBe(SIGNATURE_SCREENSHOTS.roundSettings)
    // Each capture's <source> elements, at the width the layout shows it.
    for (const [shot, sizes] of [
      [page.heroShot, '(min-width: 1360px) 501px, (min-width: 1024px) calc(41.67vw - 66px), calc(100vw - 2.5rem)'],
      [page.timelineShot, '(min-width: 1360px) 620px, (min-width: 1024px) calc(50vw - 60px), calc(100vw - 2.5rem)'],
      [page.signerShot, '(min-width: 424px) 384px, calc(100vw - 2.5rem)'],
    ] as const) {
      expect(html).toContain(captureSourcesHtml(shot, sizes))
      expect(html).toContain(`src="${shot.jpg}"`)
      expect(html).toContain(shot.caption.replaceAll('"', '&quot;'))
    }
    expect(html.match(/fetchpriority="high"/g)).toHaveLength(1)
    expect(schema('sfs-webpage-jsonld').primaryImageOfPage).toEqual({
      '@type': 'ImageObject',
      url: `https://formy.test${SIGNATURE_SCREENSHOTS.roundSettings.jpg}`,
      width: SIGNATURE_SCREENSHOTS.roundSettings.width,
      height: SIGNATURE_SCREENSHOTS.roundSettings.height,
      caption: SIGNATURE_SCREENSHOTS.roundSettings.caption,
    })
    expect(JSON.stringify(schema('sfs-webpage-jsonld'))).not.toMatch(/speakable/)
  })

  it('bylines Tomer Gal with the visible update date, and says so in the WebPage node', async () => {
    const { html, schema } = await renderPage()
    expect(html).toContain('data-testid="sfs-byline"')
    expect(html).toContain(`href="${TOMER_GAL.path}"`)
    expect(html).toContain('<time datetime="2026-12-02">2 בדצמבר 2026</time>')
    const webpage = schema('sfs-webpage-jsonld')
    expect(webpage.dateModified).toBe('2026-12-02')
    expect(webpage.author).toEqual(authorPersonJsonLd(TOMER_GAL, 'https://formy.test', { image: 'avatar' }))
  })
})
