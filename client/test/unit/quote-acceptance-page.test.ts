import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'

import he from '../../i18n/lang/he.json'
import keywordMap from '../../data/seo/keyword-map.json'
import { capabilities } from '../../data/capabilities.js'
import { solutionPages } from '../../data/seo/solution-pages.js'
import { comparisonPages } from '../../data/seo/comparison-pages.js'
import { getToolFunnelStep } from '../../data/seo/tool-funnel.js'
import { CODE_CAPABILITIES, STATIC_PAGE_PROVENANCE } from '../../data/seo/page-provenance.js'
import { CAPABILITY_ROWS, VERIFIED_DEPLOYMENT_STATE } from '../../data/seo/capability-directory.js'
import * as pageData from '../../data/seo/quote-acceptance.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { contentProvenanceNote } from '../../lib/seo/content-provenance-note.js'
import { parseAuthIntention } from '../../lib/auth/template-intent.js'
import { INDEXABLE_STATIC_MARKETING_PATHS, PUBLISHED_INTEGRATION_SLUGS, staticMarketingPageSources } from '../../lib/seo/indexability-contract.js'
import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'
import { buildTemplateCapabilityIndexModule } from '../../scripts/templates/template-catalog-vite-plugin.mjs'
import { readTemplateContentFiles, readTemplateCoverFiles } from '../../lib/templates/template-content-files.mjs'
import { resolveLiveComputedValues } from '../../lib/forms/computed/timeDifference.js'
import { guides } from '../../data/guides/catalog.js'
import { CaptureSources, captureSourcesHtml } from '../support/capture-sources'

/*
 * /features/quote-acceptance is the page assistants are meant to cite when a
 * business asks how a customer approves or signs a price quote online. In the
 * 2026-10-10 answer-share baseline no assistant named Formy for that question,
 * and the capability manifest still described a quote template that no longer
 * exists. So every fact the page states is pinned here to what makes it true:
 * the signing limits to api/config, the plans to the plan matrix, every quoted
 * label to the Hebrew the interface, the emails or the template render, and the
 * template's own form to its file. The structured data must mirror the page.
 */

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')
const lookup = (key: string) => key.split('.').reduce<any>((node, part) => node?.[part], he)

const {
  AFTER_ROWS,
  BASIC_TRIAL_DAYS,
  CALCULATED_TEMPLATES_EXCLUDED,
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  CUSTOMER_STEP_NAME,
  DEMO_QUOTE,
  EXAMPLES,
  FAQ_ITEMS,
  FREE_FIELDS_PER_FORM,
  FREE_SIGNED_PER_MONTH,
  LEGAL_SOURCE,
  MAIL_LABELS,
  MORNING_QUOTE_TYPE_LABEL,
  PAGE,
  PLAN_ROWS,
  PROVENANCE_EXTRA,
  QUOTE_ACCEPTANCE_CAPABILITIES,
  QUOTE_ACCEPTANCE_PATH,
  QUOTE_ACCEPTANCE_MODIFIED_AT,
  QUOTE_ACCEPTANCE_PUBLISHED_AT,
  QUOTE_ACCEPTANCE_VERIFIED_AT,
  QUOTE_GENERATOR_PATH,
  QUOTE_TEMPLATE_FIELD_COUNT,
  QUOTE_TEMPLATE_PATH,
  QUOTE_TEMPLATE_SLUG,
  RELATED_LINKS,
  SCREENSHOTS,
  SCREENSHOTS_CAPTURED_AT,
  SECTION_NAV,
  SETUP_STEPS,
  SIGNING_LIMITS,
  TEMPLATE_LABELS,
  TEMPLATE_LINKS,
  UI_LABELS,
} = pageData

const pageSource = readFileSync(resolve(clientRoot, 'pages/features/quote-acceptance.vue'), 'utf8')
const descriptor = parse(pageSource).descriptor
const quoteFile = JSON.parse(read(`client/data/templates/content/${QUOTE_TEMPLATE_SLUG}.json`))
const quote = quoteFile.template
const quoteFields: any[] = quote.structure.properties
const quoteField = (name: string) => quoteFields.find((field) => field.name === name)
const messages = read('api/resources/lang/he/messages.php')

/** Every string the data module exports, however deep. */
const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}
const pageStrings = strings(Object.values(pageData))

/** A config default, `(int) env('NAME', 123)`, as a number. */
const envDefault = (source: string, name: string) => Number(source.match(new RegExp(`env\\('${name}', (\\d+)\\)`))![1])

describe('quote acceptance page: facts pinned to the product', () => {
  it('states the signing limits api/config sets, and production overrides none of them', () => {
    const signing = read('api/config/signing.php')
    const signature = read('api/config/signature.php')
    const steps = read('api/app/Http/Requests/Forms/UpdateSigningStepsRequest.php')

    expect(SIGNING_LIMITS).toEqual({
      linkDays: envDefault(signing, 'FORMY_SIGNING_PARTICIPANT_TOKEN_TTL_SECONDS') / 86400,
      expiryHoursMin: Number(steps.match(/'steps\.\*\.expires_after_hours' => \['nullable', 'integer', 'min:(\d+)', 'max:(\d+)'\]/)![1]),
      expiryHoursMax: Number(steps.match(/'steps\.\*\.expires_after_hours' => \['nullable', 'integer', 'min:(\d+)', 'max:(\d+)'\]/)![2]),
      reminderAfterHours: envDefault(signing, 'FORMY_SIGNING_REMINDER_AFTER_HOURS'),
      remindersMax: envDefault(signing, 'FORMY_SIGNING_REMINDER_MAX'),
      manualReminderCooldownMinutes: envDefault(signing, 'FORMY_SIGNING_REMIND_COOLDOWN_MINUTES'),
      resendsMax: envDefault(signing, 'FORMY_SIGNING_MAX_REVISION_CYCLES'),
      participantsPerRound: Number(steps.match(/'steps' => \['present', 'array', 'max:(\d+)'\]/)![1]),
      invitationsPerHour: envDefault(signing, 'FORMY_SIGNING_MAX_INVITES_PER_HOUR'),
      otpDigits: envDefault(signature, 'FORMY_SIGNATURE_OTP_LENGTH'),
      otpMinutes: envDefault(signature, 'FORMY_SIGNATURE_OTP_TTL_SECONDS') / 60,
      otpAttempts: envDefault(signature, 'FORMY_SIGNATURE_OTP_MAX_ATTEMPTS'),
    })
    const deployed = [read('infra/terraform/service_common.tf'), read('.github/workflows/deploy-prod.yml')].join('\n')
    expect(deployed).not.toMatch(/FORMY_SIGNING_(PARTICIPANT_TOKEN_TTL|REMINDER|REMIND_COOLDOWN|MAX_REVISION|MAX_INVITES)|FORMY_SIGNATURE_OTP_/)
  })

  it('says every reminder sends a new link, which is why the written validity date does not close it', () => {
    const maintenance = read('api/app/Services/Signing/SigningMaintenance.php')
    const remind = maintenance.slice(maintenance.indexOf('public function remindParticipant'), maintenance.indexOf('private function withParticipant'))
    expect(remind).toContain("'access_token_hash' => null")
    expect(remind).toContain('SigningNotifier::make()->inviteGroup([$participant]')
    // A fresh token runs for the step's hours, or the 14-day default, from the moment it is minted.
    expect(read('api/app/Services/Signing/SigningFlowService.php')).toContain('ttlSeconds: $ttlHours ? $ttlHours * 3600 : null,')
    expect(JSON.stringify(pageData.VALIDITY_NOTE)).toContain('כל תזכורת שולחת קישור חדש')
  })

  it('counts only a signing step against the plan, once per quote', () => {
    expect(read('api/app/Models/Forms/FormSigningStep.php')).toMatch(/function isMetered\(\): bool\s*\{\s*return \$this->action === self::ACTION_SIGN;/)
    // One unit however many steps sign. An optional step the answers leave
    // blank asks nobody to sign, so it does not count either.
    expect(read('api/app/Services/Signing/SigningFlowService.php'))
      .toMatch(/->contains\(fn \(FormSigningStep \$step\) => \$step->isMetered\(\)\s*&& ! \(\$submissionData !== null && self::skipsFor\(\$step, \$submissionData\)\)\) \? 1 : 0;/)
    expect(lookup('editor.signing.cost_none')).toContain('אישור, אישור קריאה ושליחת עותק אינם נספרים')
  })

  it('states the plans as the plan matrix and plans.php hold them', () => {
    const { tiers, tier_order: order } = FALLBACK_PLAN_MATRIX
    expect(order.every((tier: string) => tiers[tier].features.signing_flows === true)).toBe(true)
    expect(PLAN_ROWS.map((row: { tier: string }) => row.tier)).toEqual(order)
    expect(FREE_SIGNED_PER_MONTH).toBe(5)
    expect(tiers.free.limits.signed_submissions_window).toBe('month')
    expect(FREE_FIELDS_PER_FORM).toBe(tiers.free.limits.fields_per_form)
    for (const row of PLAN_ROWS) {
      const { limits, features, price } = tiers[row.tier]
      expect(row.steps, row.tier).toBe(`עד ${limits.max_signing_steps ?? SIGNING_LIMITS.participantsPerRound}`)
      if (limits.signed_submissions_limit === null) expect(row.signed).toBe('ללא הגבלה')
      else expect(row.signed, row.tier).toContain(new Intl.NumberFormat('he-IL').format(limits.signed_submissions_limit))
      if (price.monthly) expect(row.price, row.tier).toBe(`₪${price.monthly} לחודש, או ₪${price.yearly} לחודש בחיוב שנתי`)
      expect(row.extras.includes('SMS'), row.tier).toBe(features.phone_delivery === true)
      expect(row.extras.includes('Morning'), row.tier).toBe(features.morning_integration === true)
      expect(row.extras.includes(UI_LABELS['editor.field_options.generates_auto_increment_id']), row.tier).toBe(features.generated_ids === true)
      expect(row.extras.includes('עותק אוטומטי'), row.tier).toBe(features.email_advanced_recipients === true)
    }
    expect(PLAN_ROWS.find((row: { tier: string }) => row.tier === 'enterprise').price).toBe('לפי הצעת מחיר')
    const plans = read('api/config/plans.php')
    expect([...plans.matchAll(/'signing_flows' => (true|false)/g)].map((match) => match[1])).toEqual(order.map(() => 'true'))
    expect(read('api/config/formy.php')).toContain(`'days' => (int) env('FORMY_PLAN_TRIAL_DAYS', ${BASIC_TRIAL_DAYS})`)
    expect(read('api/app/Service/Plans/PlanPolicy.php')).toContain("TRIAL_WITHHELD_FEATURES = ['bulk_send', 'phone_delivery', 'team_invites']")
  })

  it('describes the price-quote template as its own form defines it', () => {
    expect(quoteFields.filter((field) => !field.type.startsWith('nf-'))).toHaveLength(QUOTE_TEMPLATE_FIELD_COUNT)
    expect(QUOTE_TEMPLATE_FIELD_COUNT).toBeLessThanOrEqual(FREE_FIELDS_PER_FORM)
    expect(quote.structure.submit_button_text).toBe(TEMPLATE_LABELS.submit)
    expect(quote.structure.re_fill_button_text).toBe(TEMPLATE_LABELS.refill)
    for (const key of ['supplier', 'number', 'clientType', 'clientName', 'email', 'amount', 'vatRate', 'vat', 'total', 'validUntil', 'subject', 'scope', 'payment']) {
      expect(quoteField(TEMPLATE_LABELS[key]), key).toBeDefined()
    }
    expect(quoteField(TEMPLATE_LABELS.vat).type).toBe('computed')
    expect(quoteField(TEMPLATE_LABELS.total).type).toBe('computed')
    expect(quoteField(TEMPLATE_LABELS.email)).toMatchObject({ type: 'email', required: true })
    expect(quoteField(TEMPLATE_LABELS.supplier)).toMatchObject({ disabled: true })
    const options = (name: string) => quoteField(name).select.options.map((option: { name: string }) => option.name)
    expect(options(TEMPLATE_LABELS.clientType)).toEqual([TEMPLATE_LABELS.privateClient, TEMPLATE_LABELS.businessClient])
    expect(options(TEMPLATE_LABELS.vatRate)).toEqual(['18%', TEMPLATE_LABELS.exempt])
    expect(quoteFields.filter((field) => field.type === 'signature')).toEqual([])
    expect(Object.keys(quote.structure).filter((key) => key.startsWith('signing'))).toEqual([])
    expect(quote.structure.pdf_settings).toMatchObject({ include_signature_certificate: true })
  })

  it('quotes the emails in the words the API sends', () => {
    expect(messages).toContain(`'signing_invitation_sign' => '${MAIL_LABELS.subjectSign}: :form'`)
    expect(messages).toContain(`'signing_invitation_approve' => '${MAIL_LABELS.subjectApprove}: :form'`)
    expect(messages).toContain(`'signing_completed' => '${MAIL_LABELS.subjectCompleted}: :form'`)
    expect(messages).toContain(`'signing_declined' => '${MAIL_LABELS.subjectDeclined}: :form'`)
    expect(messages).toContain(`'cta_sign' => '${MAIL_LABELS.ctaSign}'`)
    expect(messages).toContain(`'cta_approve' => '${MAIL_LABELS.ctaApprove}'`)
    // The completion email carries the signed PDF, or a download link when it is too large to attach.
    expect(messages).toContain("'copy_attach' => 'מצורף למייל הזה ה-PDF החתום: הטופס המלא, כל החתימות ודף רישום החתימות. כדאי לשמור אותו אצלכם.'")
    expect(messages).toContain("'copy_link' => 'ה-PDF החתום גדול מדי לצירוף, אז אפשר להוריד אותו מכאן:'")
    expect(read('api/app/Mail/Forms/SigningOutcomeMail.php')).toContain('attachData(')
    expect(read('api/app/Services/Signing/SigningNotifier.php')).toContain('new DeliverSignedCopiesJob(')
    // The owner cannot edit a quote while it is out for a decision.
    expect(messages).toContain("'signing_flow_locked' => 'התגובה נמצאת בתהליך חתימה. יש לבטל את התהליך לפני עריכה.'")
  })

  it('names what the decision certificate prints: the step name, not the typed customer name', () => {
    const renderer = read('api/app/Services/Pdf/SubmissionPdfRenderer.php')
    expect(renderer).toContain("'name' => $participant->name ?: $participant->label,")
    expect(renderer).toContain("'ip_address' => $participant->meta['decided_ip'] ?? null,")
    expect(renderer).toContain("'comment' => $participant->decision_comment,")
    expect(JSON.stringify(AFTER_ROWS)).toContain(`״${CUSTOMER_STEP_NAME}״`)
  })

  it('says what the editor and the signing page really default to and offer', () => {
    const builder = read('client/components/signing/SigningFlowBuilder.vue')
    expect(builder).toContain('can_request_changes: true,')
    expect(builder).toContain('require_identity_verification: false,')
    // No way to copy a customer's personal link: the round has these actions only.
    expect(read('client/components/signing/SigningTimeline.vue')).not.toMatch(/clipboard|copy_link/i)
    // A form password has no plan gate (only the protected-questionnaire preset does).
    expect(read('client/components/open/forms/components/form-components/FormSecurityAccess.vue')).not.toMatch(/ProTag|usePlanFeatureGate/)
    expect(read('client/components/open/integrations/MorningIntegration.vue')).toContain(`label: '${MORNING_QUOTE_TYPE_LABEL}'`)
  })

  it('treats payments as unavailable, while Morning connects by approval email', () => {
    expect(VERIFIED_DEPLOYMENT_STATE.payments).toBe(false)
    expect(read('.github/workflows/deploy-prod.yml')).toContain("TF_VAR_morning_partner_customers_enabled: ${{ vars.MORNING_PARTNER_CUSTOMERS_ENABLED || 'false' }}")
    expect(pageStrings.join(' ')).toContain('אישור מייל מ-Morning')
    expect(pageStrings.join(' ')).not.toMatch(/גבייה (?:בעת|עם) האישור זמינה|תשלום בעת האישור/)
  })

  it('cites capabilities the manifest, the directory or the code records, and the manifest no longer describes the old template', () => {
    const known = new Set([
      ...capabilities.map((capability: { id: string }) => capability.id),
      ...CAPABILITY_ROWS.map((row: { id: string }) => row.id),
      ...CODE_CAPABILITIES.map((capability: { id: string }) => capability.id),
    ])
    for (const id of QUOTE_ACCEPTANCE_CAPABILITIES) expect(known.has(id), id).toBe(true)
    const entry = capabilities.find((capability: { id: string }) => capability.id === 'quote-acceptance')
    expect(entry.docs).toBe('features/quote-acceptance')
    expect(entry.knowledge).not.toMatch(/starts with a supplier signature|does not automatically calculate totals/)
    expect(entry.knowledge).toContain('never counts against the plan')
    expect(STATIC_PAGE_PROVENANCE[QUOTE_ACCEPTANCE_PATH]).toEqual({
      capabilities: [...QUOTE_ACCEPTANCE_CAPABILITIES],
      lastVerified: QUOTE_ACCEPTANCE_VERIFIED_AT,
      author: 'tomer-gal',
      approvedBy: STANDING_APPROVAL.approval,
    })
  })
})

describe('quote acceptance page: the words it quotes', () => {
  it('quotes every interface label exactly as he.json renders it', () => {
    for (const [key, label] of Object.entries(UI_LABELS)) {
      expect(label, key).toBe(lookup(key))
    }
  })

  it('quotes nothing in ״…״ that is neither a label, an email, the template\'s own words nor the suggested step name', () => {
    const known = new Set<string>([
      ...Object.values(UI_LABELS) as string[],
      ...Object.values(MAIL_LABELS) as string[],
      ...Object.values(TEMPLATE_LABELS) as string[],
      MORNING_QUOTE_TYPE_LABEL,
      CUSTOMER_STEP_NAME,
    ])
    // Abbreviations spell themselves with the same gershayim the page quotes with.
    const unquote = (value: string) => value.replaceAll('מע״מ', 'מע"מ').replaceAll('סה״כ', 'סה"כ').replaceAll('ש״ח', 'ש"ח')
    const templateText = descriptor.template!.content
    const quoted = [...pageStrings, templateText]
      .flatMap((text) => [...unquote(text).matchAll(/״([^״]+)״/g)].map((match) => match[1]))
    const knownUnquoted = new Set([...known].map(unquote))

    expect(quoted.length).toBeGreaterThan(40)
    expect(quoted.filter((label) => !knownUnquoted.has(label))).toEqual([])
  })

  it('prints plain text, never escaped entities', () => {
    expect(pageStrings.filter((text) => /&(?:[a-z]+|#\d+);/i.test(text))).toEqual([])
  })

  it('never claims a legal tier, identity verification or WhatsApp sending', () => {
    const text = [...pageStrings, descriptor.template!.content].join(' ')
    // Every mention of the certified tier says Formy's signature is not one.
    const certified = [...text.matchAll(/(\S+) חתימה אלקטרונית מאושרת/g)].map((match) => match[1])
    expect(certified.length).toBeGreaterThan(0)
    expect(certified.filter((word) => !['לא', 'ולא'].includes(word))).toEqual([])
    expect(text).not.toMatch(/מאמת(?:ת)? את זהות(?! הלקוח\?)/)
    expect(text).not.toMatch(/Formy שולחת? (?:את הבקשה )?בוואטסאפ/)
    expect(text).not.toMatch(/במקביל/)
  })
})

async function pageSetup({ localActor = false, selfHosted = false, publicRegistration = false } = {}) {
  let metadata: Record<string, any> = {}
  const imported = { ...pageData, INDEXABLE_STATIC_MARKETING_PATHS, TOMER_GAL, authorPersonJsonLd }
  const dependencies = {
    ...imported,
    computed: Vue.computed,
    useMarketingCtaAuth,
    definePageMeta: () => {},
    defineRouteRules: () => {},
    useRuntimeConfig: () => ({ public: { appName: 'Formy', appUrl: 'https://formy.test' } }),
    useCurrentActor: () => ({ isAuthenticated: Vue.ref(false), isLocalActorMode: Vue.ref(localActor) }),
    useFeatureFlag: (key: string) => (key === 'self_hosted' ? selfHosted : publicRegistration),
    useOpnSeoMeta: (value: Record<string, any>) => { metadata = value },
    usePublicAssetUrl: () => (path: string) => path,
  }
  const body = descriptor.scriptSetup!.content.replace(/^import\s[\s\S]*?\sfrom\s+'[^']+'\s*$/gm, '')
  expect(body).not.toMatch(/^import\s/m)
  const bindings = [
    'page', 'primaryCta', 'finalCta', 'author', 'authorPath', 'publicAssetUrl', 'verifiedAt', 'verifiedLabel', 'comparisonReadAt',
    'templatePath', 'generatorPath', 'quickFacts', 'sectionNav', 'whatParagraphs', 'journey', 'setupSteps', 'setupNotes',
    'customerView', 'afterRows', 'validityNote', 'legalParagraphs', 'legalSource', 'planRows', 'planNote', 'limitRows',
    'examples', 'templateLinks', 'calculatedTemplatesTitle', 'calculatedTemplatesIntro', 'calculatedTemplatesExcluded',
    'notSupported', 'comparisonRows', 'comparisonNote', 'faqItems', 'relatedLinks', 'provenanceExtra', 'screenshots', 'canonicalUrl',
  ]
  let page: Record<string, any> | undefined
  await renderToString(Vue.createSSRApp({
    setup() {
      page = new Function('dependencies', `
        const { ${Object.keys(dependencies).join(', ')} } = dependencies
        ${body}
        return { ${bindings.join(', ')} }
      `)(dependencies)
      return () => null
    },
  }))
  if (!page) throw new Error('The page setup did not run')
  const jsonLd = Vue.unref(metadata.extraJsonLd) as Array<Record<string, any>>
  const schema = (type: string) => jsonLd.find((node) => node['@type'] === type)!
  return { page, metadata, schema }
}

async function renderPage(options = {}) {
  const result = await pageSetup(options)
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
  app.config.warnHandler = (message) => warnings.push(message)
  app.component('NuxtLink', Vue.defineComponent({
    props: ['to'],
    setup: (props, { slots }) => () => Vue.h('a', { href: router.resolve(props.to).href }, slots.default?.()),
  }))
  // The shared note (components/global/ContentProvenanceNote.vue), rendered from
  // the module it reads, since this harness compiles templates only.
  app.component('ContentProvenanceNote', Vue.defineComponent({
    props: ['lastVerified', 'author', 'extra'],
    setup: (props) => () => Vue.h('p', { 'data-testid': 'content-provenance-note' }, contentProvenanceNote({
      lastVerified: props.lastVerified ?? null,
      extra: props.extra ?? '',
    })?.text),
  }))
  // The gallery list loads its index at render time; the harness records what the page asks of it.
  app.component('CapabilityTemplates', Vue.defineComponent({
    props: ['capability', 'sectionId', 'headingId', 'eyebrow', 'title', 'intro', 'exclude'],
    setup: (props) => () => Vue.h('section', {
      'data-testid': 'capability-templates',
      'data-capability': props.capability,
      'data-exclude': (props.exclude || []).join(','),
      'data-title': props.title,
    }),
  }))
  app.component('CaptureSources', CaptureSources)
  const html = await renderToString(app)
  expect(warnings).toEqual([])
  return { ...result, html }
}

const decode = (value: string) => value
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const markup = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '')
const text = (html: string) => decode(markup(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '))

describe('quote acceptance page: what it renders', () => {
  it('opens with one h1 and the answer, and says what it is, on which plans, as of when', async () => {
    const { html } = await renderPage()
    const visible = text(html)

    expect(html.match(/<h1\b/g)).toHaveLength(1)
    expect(visible).toContain(PAGE.heading)
    expect(visible).toContain(PAGE.answer)
    expect(PAGE.answer.length).toBeGreaterThanOrEqual(120)
    expect(PAGE.answer.length).toBeLessThanOrEqual(700)
    expect(PAGE.answer).not.toMatch(/^(כן|לא|אפשר)\b/)
    expect(PAGE.statement).toContain('Formy (פורמי)')
    expect(PAGE.statement).toContain('כולל Free')
    expect(PAGE.statement).toContain(`${FREE_SIGNED_PER_MONTH} בחודש ב-Free`)
    expect(PAGE.statement).toContain('לא גובה תשלום ולא מפיקה חשבונית')
    expect(html).toContain(`datetime="${QUOTE_ACCEPTANCE_VERIFIED_AT}"`)
    for (const item of SECTION_NAV) expect(html, item.id).toContain(`id="${item.id}"`)
  })

  it('keeps the title, description and canonical within budget and on one URL', async () => {
    const { page, metadata } = await renderPage()

    expect(Vue.unref(metadata.title)).toBe(`${PAGE.title} | Formy`)
    expect(Vue.unref(metadata.title).length).toBeLessThanOrEqual(65)
    expect(PAGE.title).not.toMatch(/^[A-Za-z]/)
    expect(PAGE.description.length).toBeLessThanOrEqual(160)
    expect(PAGE.description).toContain('Free')
    expect(page.canonicalUrl.value).toBe(`https://formy.test${QUOTE_ACCEPTANCE_PATH}`)
    expect(metadata.canonical.value).toBe(page.canonicalUrl.value)
    expect(INDEXABLE_STATIC_MARKETING_PATHS).toContain(QUOTE_ACCEPTANCE_PATH)
    // The sitemap dates the page by its data module too, where its words live.
    expect(staticMarketingPageSources(QUOTE_ACCEPTANCE_PATH)).toContain('client/data/seo/quote-acceptance.js')
  })

  it('renders the setup steps as an ordered list that the HowTo mirrors', async () => {
    const { html, schema } = await renderPage()
    const visible = text(html)
    const howTo = schema('HowTo')

    expect(markup(html)).toMatch(/<ol[^>]*>\s*<li[^>]+id="howto-step-1"/)
    expect(howTo['@id']).toBe(`https://formy.test${QUOTE_ACCEPTANCE_PATH}#howto`)
    expect(howTo.step.map((step: { name: string, text: string }) => [step.name, step.text]))
      .toEqual(SETUP_STEPS.map((step: { name: string, text: string }) => [step.name, step.text]))
    for (const [index, step] of SETUP_STEPS.entries()) {
      expect(html).toContain(`id="howto-step-${index + 1}"`)
      expect(visible).toContain(step.text)
    }
    expect(howTo).not.toHaveProperty('totalTime')
  })

  it('shows every FAQ answer on the page, and the FAQPage says exactly that', async () => {
    const { html, schema } = await renderPage()
    const visible = text(html)

    expect(schema('FAQPage').mainEntity).toEqual(FAQ_ITEMS.map((item: { question: string, answer: string }) => ({
      '@type': 'Question', name: item.question, acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })))
    for (const item of FAQ_ITEMS) {
      expect(visible).toContain(item.question)
      expect(visible).toContain(item.answer)
    }
    expect(html).not.toContain('<details')
  })

  it('dates the WebPage as the page dates itself, names its author and notes how it was made', async () => {
    const { html, schema } = await renderPage()
    const webPage = schema('WebPage')
    const authorLive = INDEXABLE_STATIC_MARKETING_PATHS.includes(TOMER_GAL.path)

    expect(webPage.dateModified).toBe(QUOTE_ACCEPTANCE_MODIFIED_AT)
    expect(webPage.datePublished).toBe(QUOTE_ACCEPTANCE_PUBLISHED_AT)
    expect(webPage.dateModified >= webPage.datePublished).toBe(true)
    expect(webPage.dateModified >= QUOTE_ACCEPTANCE_VERIFIED_AT).toBe(true)
    expect(webPage.inLanguage).toBe('he-IL')
    expect(webPage.author).toMatchObject({ '@type': 'Person', name: 'תומר גל', alternateName: 'Tomer Gal', jobTitle: 'Co-founder and CTO' })
    expect(webPage.publisher).toEqual({ '@id': 'https://formy.test/#organization' })
    expect(Boolean(webPage.author.url)).toBe(authorLive)
    if (authorLive) expect(webPage.author).toEqual(authorPersonJsonLd(TOMER_GAL, 'https://formy.test', { image: 'avatar' }))
    expect(text(html)).toMatch(new RegExp(`מאת ${TOMER_GAL.name}\\s*,\\s*${TOMER_GAL.role}`))
    expect(JSON.stringify([webPage, schema('HowTo'), schema('FAQPage')])).not.toMatch(/speakable|aggregateRating|"review"/)
    // The shared provenance note, with the page's own check date and its one extra sentence.
    const note = contentProvenanceNote({ lastVerified: QUOTE_ACCEPTANCE_VERIFIED_AT, extra: PROVENANCE_EXTRA })!
    expect(text(html)).toContain(note.text)
    expect(note.text).toContain('העובדות על Formy נבדקו מול המוצר ב-16 באוקטובר 2026')
  })

  it.each([
    [{}, 'register'],
    [{ localActor: true }, 'forms-create'],
    [{ selfHosted: true }, 'login'],
    [{ selfHosted: true, publicRegistration: true }, 'register'],
  ])('opens the quote template through the real flow with an allowlisted ref for %j', async (options, routeName) => {
    const { page } = await pageSetup(options)

    expect(page.primaryCta.value.to).toEqual({ name: routeName, query: { template: QUOTE_TEMPLATE_SLUG, ref: 'features_quote_acceptance' } })
    expect(page.finalCta.value.to).toEqual({ name: routeName, query: { template: QUOTE_TEMPLATE_SLUG, ref: 'features_quote_acceptance_final' } })
  })

  it('keeps the CTA ref through registration as the template\'s own source', () => {
    for (const ref of ['features_quote_acceptance', 'features_quote_acceptance_final']) {
      expect(parseAuthIntention(`/register?template=${QUOTE_TEMPLATE_SLUG}&ref=${ref}`)).toEqual({ template: QUOTE_TEMPLATE_SLUG, templateRef: ref })
      expect(read('api/app/Service/Forms/TemplateSourceAttribution.php')).toContain(`'${ref}'`)
    }
  })

  it('links only to pages that exist, never with a ref, and to the signature owners', async () => {
    const { html } = await renderPage()
    const solutions = new Set(solutionPages.map((page: { slug: string }) => `/solutions/${page.slug}`))
    const internal = [...html.matchAll(/href="(\/[^"#?]*)/g)].map((match) => match[1])
    const blogSlugs = new Set([...read('client/data/seo/blog-posts.js').matchAll(/^\s*slug: '([a-z0-9-]+)',$/gm)].map((match) => `/blog/${match[1]}`))
    const resolves = (path: string) => {
      if (['/', '/editorial-policy', '/register', '/login', '/forms/create'].includes(path)) return true
      if (INDEXABLE_STATIC_MARKETING_PATHS.includes(path) || solutions.has(path) || blogSlugs.has(path)) return true
      const guide = path.match(/^\/guides\/([a-z0-9-]+)$/)
      if (guide) return guides.some((entry: { slug: string }) => entry.slug === guide[1])
      const integration = path.match(/^\/integrations\/([a-z0-9-]+)$/)
      if (integration) return PUBLISHED_INTEGRATION_SLUGS.includes(integration[1])
      const template = path.match(/^\/templates\/([a-z0-9-]+)$/)
      if (template) return Boolean(readFileSync(resolve(clientRoot, `data/templates/content/${template[1]}.json`), 'utf8'))
      const comparison = path.match(/^\/compare\/([a-z0-9-]+)$/)
      if (comparison) return comparisonPages.some((entry: { slug: string }) => entry.slug === comparison[1])
      return false
    }

    expect(internal.length).toBeGreaterThan(20)
    expect(internal.filter((path) => !resolves(path))).toEqual([])
    expect(html.match(/href="\/[^"]*[?&]ref=/g)?.filter((href) => !/\/(register|login|forms\/create)\?/.test(href)) ?? []).toEqual([])
    for (const link of [...RELATED_LINKS, ...TEMPLATE_LINKS]) expect(html).toContain(`href="${link.to}"`)
    for (const owner of ['/features/digital-signature', '/features/send-for-signature', QUOTE_TEMPLATE_PATH, QUOTE_GENERATOR_PATH]) {
      expect(html, owner).toContain(`href="${owner}"`)
    }
    expect(html).toContain(`href="${QUOTE_TEMPLATE_PATH}#quote-law"`)
    expect(quote.description).toContain('<h2 id="quote-law">')
  })

  it('cites the law and every competitor fact to its source, with the date it was read', async () => {
    const { html } = await renderPage()
    const domains: Record<string, string> = {
      'Morning (חשבונית ירוקה), הצעת מחיר פלוס': 'www.greeninvoice.co.il',
      PandaDoc: 'support.pandadoc.com',
      Proposify: 'www.proposify.com',
      'Jotform Sign': 'www.jotform.com',
    }

    expect(new URL(LEGAL_SOURCE.url).host).toBe('www.nevo.co.il')
    expect(html).toContain(`href="${LEGAL_SOURCE.url}"`)
    expect(COMPARISON_READ_AT).toBe(QUOTE_ACCEPTANCE_VERIFIED_AT)
    expect(COMPARISON_ROWS.map((row: { tool: string }) => row.tool)).toEqual(['Formy', ...Object.keys(domains)])
    for (const row of COMPARISON_ROWS) {
      if (row.tool === 'Formy') {
        expect(row.sources).toEqual([])
        continue
      }
      expect(row.sources.length, row.tool).toBeGreaterThan(0)
      for (const source of row.sources) {
        expect(new URL(source.url).protocol).toBe('https:')
        expect(new URL(source.url).host, row.tool).toBe(domains[row.tool])
        expect(html).toContain(`href="${source.url}"`)
      }
    }
  })

  it('lists the calculated-fields templates that price something, and asks for a decision when a new one appears', async () => {
    const { html } = await renderPage()
    expect(html).toContain('data-capability="calculated-fields"')
    expect(html).toContain(`data-exclude="${CALCULATED_TEMPLATES_EXCLUDED.join(',')}"`)

    const index = buildTemplateCapabilityIndexModule(readTemplateContentFiles(), { covers: readTemplateCoverFiles() })
    const listed = (index['calculated-fields'] || [])
      .map((template: { slug: string }) => template.slug)
      .filter((slug: string) => !CALCULATED_TEMPLATES_EXCLUDED.includes(slug))
    // A new template with a calculated field joins this page's list. If this fails, decide
    // whether it prices something a customer approves; if not, add it to the exclusions.
    expect(listed.sort()).toEqual(['price-quote-form-template', 'purchase-order-form-template'])
  })

  it('works through every worked round within Free\'s step limit', () => {
    for (const example of EXAMPLES) {
      expect(example.steps.length, example.id).toBeLessThanOrEqual(FALLBACK_PLAN_MATRIX.tiers.free.limits.max_signing_steps)
    }
  })
})

/** Width and height of a baseline or progressive JPEG, and whether it carries APP1 (Exif or XMP). */
function jpegInfo(bytes: Buffer) {
  expect(bytes.readUInt16BE(0)).toBe(0xFFD8)
  let offset = 2
  let app1 = false
  while (offset < bytes.length) {
    const marker = bytes.readUInt16BE(offset)
    const length = bytes.readUInt16BE(offset + 2)
    if (marker === 0xFFE1) app1 = true
    if (marker === 0xFFC0 || marker === 0xFFC2) {
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7), app1 }
    }
    offset += 2 + length
  }
  throw new Error('No SOF marker')
}

/** Width and height of a WebP, and the names of its RIFF chunks. */
function webpInfo(bytes: Buffer) {
  expect(bytes.toString('ascii', 0, 4)).toBe('RIFF')
  expect(bytes.toString('ascii', 8, 12)).toBe('WEBP')
  const chunks: string[] = []
  let size: { width: number, height: number } | null = null
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const name = bytes.toString('ascii', offset, offset + 4)
    const length = bytes.readUInt32LE(offset + 4)
    const data = offset + 8
    chunks.push(name)
    if (name === 'VP8 ') {
      size = { width: bytes.readUInt16LE(data + 6) & 0x3FFF, height: bytes.readUInt16LE(data + 8) & 0x3FFF }
    } else if (name === 'VP8L') {
      const bits = bytes.readUInt32LE(data + 1)
      size = { width: (bits & 0x3FFF) + 1, height: ((bits >> 14) & 0x3FFF) + 1 }
    } else if (name === 'VP8X') {
      size = { width: bytes.readUIntLE(data + 4, 3) + 1, height: bytes.readUIntLE(data + 7, 3) + 1 }
    }
    offset = data + length + (length % 2)
  }
  return { ...size!, chunks }
}

describe('quote acceptance page: real screenshots', () => {
  const shots = Object.entries(SCREENSHOTS) as Array<[string, Record<string, any>]>

  it('ships each screenshot as WebP and JPEG, at the size it declares, without metadata', () => {
    expect(shots.map(([key]) => key)).toEqual(['round', 'customer', 'timeline'])
    expect(SCREENSHOTS_CAPTURED_AT).toBe(QUOTE_ACCEPTANCE_VERIFIED_AT)
    for (const [key, shot] of shots) {
      expect(shot.webp, key).toMatch(/^\/img\/product\/quote-acceptance-[a-z-]+-he\.webp$/)
      expect(shot.jpg, key).toBe(shot.webp.replace(/\.webp$/, '.jpg'))
      const jpeg = jpegInfo(readFileSync(resolve(clientRoot, `public${shot.jpg}`)))
      const webp = webpInfo(readFileSync(resolve(clientRoot, `public${shot.webp}`)))
      expect({ width: jpeg.width, height: jpeg.height }, key).toEqual({ width: shot.width, height: shot.height })
      expect({ width: webp.width, height: webp.height }, key).toEqual({ width: shot.width, height: shot.height })
      expect(jpeg.app1, `${key}: Exif or XMP left in the JPEG`).toBe(false)
      expect(webp.chunks.filter((chunk) => ['EXIF', 'XMP '].includes(chunk)), key).toEqual([])
      expect(shot.alt, key).toMatch(/[\u0590-\u05FF]/)
      expect(shot.alt.length, key).toBeGreaterThan(80)
      expect(shot.caption, key).toContain('נתונים בדויים')
    }
  })

  it('describes the amounts the template\'s own formula gives for the demo quote', () => {
    const optionName = (field: string, id: string) => quoteField(field).select.options.find((option: { id: string }) => option.id === id).name
    expect(resolveLiveComputedValues(quote.structure, {
      'pq-client-type': optionName(TEMPLATE_LABELS.clientType, 'pq-client-type-business'),
      'pq-vat-rate': optionName(TEMPLATE_LABELS.vatRate, 'pq-vat-rate-standard'),
      'pq-amount': DEMO_QUOTE.amount,
    })).toEqual({ 'pq-vat': DEMO_QUOTE.vat, 'pq-total': DEMO_QUOTE.total })
    for (const amount of [DEMO_QUOTE.amount, DEMO_QUOTE.vat, DEMO_QUOTE.total]) {
      expect(SCREENSHOTS.customer.alt).toContain(` ${amount}`)
    }
    expect(SCREENSHOTS.timeline.alt).toContain(DEMO_QUOTE.customerEmail)
  })

  it('renders each one as a sized <picture> with its alt text and caption, the editor as the visible hero', async () => {
    const { html, schema } = await renderPage()
    const decoded = decode(markup(html))
    // How wide the page shows each capture: the round in the hero's max-w-4xl
    // figure, the phone view at most 320 CSS pixels, the timeline in a
    // max-w-2xl figure.
    const sizes: Record<string, string> = {
      round: '(min-width: 944px) 896px, calc(100vw - 2.5rem)',
      customer: '(min-width: 360px) 320px, calc(100vw - 2.5rem)',
      timeline: '(min-width: 720px) 672px, calc(100vw - 2.5rem)',
    }

    for (const [key, shot] of shots) {
      expect(decoded, key).toContain(`${captureSourcesHtml(shot, sizes[key])}<img`)
      const img = decoded.match(new RegExp(`<img[^>]+src="${shot.jpg}"[^>]*>`))?.[0]
      expect(img, key).toBeDefined()
      expect(img, key).toContain(`width="${shot.width}"`)
      expect(img, key).toContain(`height="${shot.height}"`)
      expect(img, key).toContain(`alt="${shot.alt}"`)
      expect(text(html), key).toContain(shot.caption)
    }

    // The hero: inside the first section, before the in-page navigation, and
    // loaded eagerly; the others wait until they are scrolled to.
    const hero = decoded.indexOf(`src="${SCREENSHOTS.round.jpg}"`)
    expect(hero).toBeGreaterThan(decoded.indexOf('<h1'))
    expect(hero).toBeLessThan(decoded.indexOf('aria-label="ניווט פנים-עמוד"'))
    expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS.round.jpg}"[^>]*>`))![0]).toContain('loading="eager"')
    expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS.round.jpg}"[^>]*>`))![0]).toContain('fetchpriority="high"')
    expect(decoded.match(/fetchpriority="high"/g)).toHaveLength(1)
    for (const key of ['customer', 'timeline']) {
      expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS[key].jpg}"[^>]*>`))![0], key).toContain('loading="lazy"')
    }

    expect(schema('WebPage').primaryImageOfPage).toEqual({
      '@type': 'ImageObject',
      url: `https://formy.test${SCREENSHOTS.round.jpg}`,
      width: SCREENSHOTS.round.width,
      height: SCREENSHOTS.round.height,
      caption: SCREENSHOTS.round.caption,
    })
  })
})

describe('quote acceptance page: registered and linked from the site', () => {
  it('has an HTML sitemap label, an llms.txt line and a live keyword-map cluster', () => {
    expect(read('client/pages/sitemap.vue')).toContain(`'${QUOTE_ACCEPTANCE_PATH}':`)
    expect(read('client/public/llms.txt')).toContain(`https://formy.co.il${QUOTE_ACCEPTANCE_PATH}`)
    const cluster = (keywordMap as any).clusters.find((item: { id: string }) => item.id === 'quote-acceptance')
    expect(cluster.primaryTarget).toBe(QUOTE_ACCEPTANCE_PATH)
    expect(cluster).not.toHaveProperty('status')
    expect(cluster.keywords.length).toBeGreaterThanOrEqual(8)
    for (const keyword of cluster.keywords) {
      expect(keyword, keyword.keyword).toMatchObject({ target: QUOTE_ACCEPTANCE_PATH, status: 'live' })
    }
  })

  it('is linked in context from the generator, the template, the sending page and two solutions', () => {
    const link = `to="${QUOTE_ACCEPTANCE_PATH}"`
    const generator = read('client/pages/tools/price-quote-generator.vue')
    expect(generator).toContain(link)
    expect(generator).toContain(`:secondary="{ to: '${QUOTE_ACCEPTANCE_PATH}'`)
    expect(getToolFunnelStep('price-quote-generator').cta.to).toBe(QUOTE_ACCEPTANCE_PATH)
    expect(quote.description).toContain(`<a href="${QUOTE_ACCEPTANCE_PATH}">`)
    expect(read('client/pages/features/send-for-signature.vue')).toContain(link)
    for (const slug of ['agency-forms', 'field-service-forms']) {
      const solution = solutionPages.find((page: { slug: string }) => page.slug === slug)
      expect(solution.relatedFeatureLinks.map((item: { to: string }) => item.to), slug).toContain(QUOTE_ACCEPTANCE_PATH)
    }
  })

  it('tells the template\'s readers the same thing about reminders, links and Morning', () => {
    const silence = quote.questions.find((item: { question: string }) => item.question === 'מה קורה אם הלקוח לא עונה?').answer
    expect(silence).toContain('תזכורת אוטומטית כל 72 שעות, עד שלוש פעמים')
    expect(silence).toContain('כל תזכורת שולחת קישור חדש')
    expect(silence).not.toContain('בשלב אפשר לקבוע "תזכורת אחרי (שעות)"')
    expect(quote.description).toContain('חיבור חשבון Morning נעשה באישור מייל מ-Morning')
  })
})
