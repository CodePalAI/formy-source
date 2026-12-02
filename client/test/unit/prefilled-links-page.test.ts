import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'

import he from '../../i18n/lang/he.json'
import blocksTypes from '../../data/blocks_types.json'
import { capabilities } from '../../data/capabilities.js'
import { CAPABILITY_ROWS } from '../../data/seo/capability-directory.js'
import { CODE_CAPABILITIES, STATIC_PAGE_PROVENANCE } from '../../data/seo/page-provenance.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'
import * as pageData from '../../data/seo/prefilled-links.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { ATTRIBUTION_PARAMETERS } from '../../lib/forms/submissionAttribution.js'
import { REMEMBERED_FIELD_DAYS, REMEMBERED_FIELD_MAX_LENGTH } from '../../lib/forms/remembered-fields.js'
import { mapHeadings, recipientCsvTemplate } from '../../lib/bulk-send/recipients.js'
import { contentProvenanceNote } from '../../lib/seo/content-provenance-note.js'
import { INDEXABLE_STATIC_MARKETING_PATHS, PUBLISHED_INTEGRATION_SLUGS, staticMarketingPageSources } from '../../lib/seo/indexability-contract.js'
import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'
import { guides } from '../../data/guides/catalog.js'
import { developerDocs } from '../../data/developers/catalog.js'
import { CaptureSources, captureSourcesHtml } from '../support/capture-sources'

/*
 * /features/prefilled-links is the page assistants are meant to cite when
 * asked whether Formy can send a client a form with their details already in
 * it, locked. In the 2026-10-16 answer panel, ChatGPT could not confirm either
 * the prefill or the lock, and one answer described a hidden field as
 * something the respondent cannot reach. So every fact the page states is
 * pinned here to the code that makes it true: the link's format to the
 * serialiser the share tab uses, the limits to the code that enforces them,
 * the plans to the plan matrix, every quoted label to the Hebrew the interface
 * renders. The page's structured data must mirror what it shows.
 */

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')
const lookup = (key: string) => key.split('.').reduce<any>((node, part) => node?.[part], he)

const {
  AI_LINK_PROMPT,
  BULK_SEND_TIER,
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  COMPONENT_LABELS,
  EXAMPLE_LINK,
  FAQ_ITEMS,
  FORMAT_ROWS,
  GENERATED_IDS_TIER,
  LIMITS,
  NOT_FROM_LINK,
  PAGE,
  PLAN_FEATURES,
  PLAN_ROWS,
  PREFILLED_LINKS_CAPABILITIES,
  PREFILLED_LINKS_PATH,
  PREFILLED_LINKS_MODIFIED_AT,
  PREFILLED_LINKS_PUBLISHED_AT,
  PREFILLED_LINKS_VERIFIED_AT,
  PRIVACY_SOURCES,
  RELATED_LINKS,
  SCREENSHOTS,
  SCREENSHOTS_CAPTURED_AT,
  DEMO_FORM,
  SECTION_NAV,
  SETUP_STEPS,
  TEMPLATE_LEAD_ITEMS,
  UI_LABELS,
} = pageData

const pageSource = readFileSync(resolve(clientRoot, 'pages/features/prefilled-links.vue'), 'utf8')
const descriptor = parse(pageSource).descriptor
const prefillLinkValue = read('api/app/Service/Forms/PrefillLinkValue.php')
const supportedTypes = [...prefillLinkValue.match(/SUPPORTED_TYPES = \[([\s\S]*?)\];/)![1].matchAll(/'([a-z_]+)'/g)].map((match) => match[1])

/** Every string the data module exports, however deep. */
const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}
const pageStrings = strings(Object.values(pageData))

describe('prefilled links page: facts pinned to the product', () => {
  it('states the limits the code enforces', () => {
    expect(read('api/app/Service/AI/Prompts/Form/FormChatOperationSchemas.php'))
      .toContain(`public const MAX_PREFILL_LINKS = ${LIMITS.aiLinksPerMessage};`)
    expect(read('api/app/Service/AI/FormChat/FormChatPrefillLinks.php'))
      .toContain(`public const MAX_URL_LENGTH = ${String(LIMITS.aiLinkMaxLength).replace(/(\d)(\d{3})$/, '$1_$2')};`)
    const bulk = read('api/app/Http/Controllers/BulkSendController.php')
    expect(bulk).toContain(`'recipients' => ['nullable', 'array', 'max:${LIMITS.bulkRecipients}']`)
    expect(bulk).toContain(`'recipients.*.prefill' => ['nullable', 'array', 'max:${LIMITS.bulkPrefillFields}']`)
    expect(read('api/config/signing.php')).toContain(`env('FORMY_SIGNING_MAX_INVITES_PER_HOUR', ${LIMITS.invitationsPerHour})`)
    expect(LIMITS.rememberDays).toBe(REMEMBERED_FIELD_DAYS)
    expect(LIMITS.rememberChars).toBe(REMEMBERED_FIELD_MAX_LENGTH)
    expect(LIMITS.attributionParameters).toBe(ATTRIBUTION_PARAMETERS.length)
    const phpParameters = read('api/app/Service/Forms/SubmissionAttribution.php').match(/PARAMETERS = \[([\s\S]*?)\];/)![1]
    expect([...phpParameters.matchAll(/'([a-z_]+)'/g)]).toHaveLength(LIMITS.attributionParameters)
    expect(read('api/config/formy.php')).toContain(`env('FORMY_PLAN_TRIAL_DAYS', ${LIMITS.trialDays})`)
  })

  it('gates bulk send and generated ids from Lite, and keeps bulk send out of the trial', () => {
    const tiers = FALLBACK_PLAN_MATRIX.tier_order
    const lowest = (feature: string) => tiers.find((tier: string) => FALLBACK_PLAN_MATRIX.tiers[tier].features[feature])
    const plans = read('api/config/plans.php')
    for (const feature of [PLAN_FEATURES.bulkSend, PLAN_FEATURES.generatedIds, PLAN_FEATURES.emailRecipients]) {
      expect(lowest(feature), feature).toBe('lite')
      expect([...plans.matchAll(new RegExp(`'${feature}' => (true|false)`, 'g'))].map((match) => match[1]), feature)
        .toEqual(tiers.map((tier: string) => String(tier !== 'free')))
    }
    expect(BULK_SEND_TIER).toBe('lite')
    expect(GENERATED_IDS_TIER).toBe('lite')
    expect(read('api/app/Service/Plans/PlanPolicy.php')).toMatch(/TRIAL_WITHHELD_FEATURES = \[[^\]]*'bulk_send'/)
    for (const row of PLAN_ROWS) {
      const plan = FALLBACK_PLAN_MATRIX.tiers[row.tier]
      expect(row.prefill, row.tier).toBe('כלול')
      expect(row.bulkSend, row.tier).toBe(plan.features.bulk_send ? 'כלול' : 'לא כלול')
      expect(row.generatedIds, row.tier).toBe(plan.features.generated_ids ? 'כלול' : 'לא כלול')
      const quota = plan.limits.ai_generations_per_month
      expect(row.ai, row.tier).toBe(quota === null ? 'ללא מכסה חודשית' : new Intl.NumberFormat('he-IL').format(quota))
    }
  })

  it('names capabilities the manifest, the /features directory or the code records, and gives no prefill a plan gate', () => {
    const known = new Set([
      ...capabilities.map((entry: { id: string }) => entry.id),
      ...CAPABILITY_ROWS.map((row: { id: string }) => row.id),
      ...CODE_CAPABILITIES.map((entry: { id: string }) => entry.id),
    ])
    for (const id of PREFILLED_LINKS_CAPABILITIES) expect(known.has(id), id).toBe(true)
    for (const id of ['url-prefill', 'read-only-prefill', 'field-id', 'ai-prefill-link']) {
      const entry = capabilities.find((candidate: { id: string }) => candidate.id === id)
      expect(entry?.gates ?? [], id).toEqual([])
    }
    for (const id of ['url-prefill', 'read-only-prefill', 'hidden-fields-and-ids', 'remember-on-device']) {
      expect(CAPABILITY_ROWS.find((row: { id: string }) => row.id === id)?.owners, id).toContain(PREFILLED_LINKS_PATH)
    }
  })

  it('writes the example link exactly as the share tab and the assistant write one', () => {
    const params = new URLSearchParams()
    for (const field of EXAMPLE_LINK.fields) params.append(field.id, field.value)
    expect(`${EXAMPLE_LINK.base}?${params}`).toBe(EXAMPLE_LINK.url)
    // The share tab builds the query with URLSearchParams; PrefillUrl.php writes
    // the same bytes on the server.
    expect(read('client/lib/forms/prefill-link.js')).toContain('new URLSearchParams()')
    expect(read('client/components/open/forms/components/FormUrlPrefill.vue')).toContain('buildPrefillUrl(')
    expect(read('api/app/Service/Forms/PrefillUrl.php')).toContain("str_replace('%2A', '*', urlencode($value))")
    const back = new URL(EXAMPLE_LINK.url).searchParams
    for (const field of EXAMPLE_LINK.fields) expect(back.get(field.id), field.name).toBe(field.value)
  })

  it('shows each kind of field in the shape the form reads it', () => {
    const titles = new Set(Object.values(blocksTypes as Record<string, { title: string }>).map((block) => block.title))
    for (const row of FORMAT_ROWS) {
      for (const type of row.types) expect(supportedTypes, `${row.kinds}: ${type}`).toContain(type)
      if (!row.types.includes('date')) {
        for (const kind of row.kinds.split(', ')) expect(titles.has(kind), kind).toBe(true)
      }
      expect(row.example.startsWith('?'), row.example).toBe(true)
    }
    const decoded = (example: string) => new URLSearchParams(example.slice(1))
    const example = (kinds: string) => FORMAT_ROWS.find((row: { kinds: string }) => row.kinds === kinds)!.example
    // The phone input stores the country and the international number, and a
    // bare + in a query string is read as a space.
    expect(decoded(example('טלפון')).get('ID')).toBe('IL+972501234567')
    expect(prefillLinkValue).toContain('`IL+972501234567`')
    expect(decoded(example('בחירה, כפתור בחירה')).get('ID')).toBe('חבילה 2')
    expect(decoded(example('בחירה מרובה')).getAll('ID[]')).toEqual(['SEO', 'PPC'])
    expect(decoded(example('תאריך עם שעה')).get('ID')).toBe('2026-09-01T09:30:00+03:00')
    expect(decoded(example('טווח תאריכים')).getAll('ID[]')).toHaveLength(2)
    expect(read('client/lib/forms/composables/useFormInitialization.js')).toContain("if (key.endsWith('[]'))")
    for (const field of NOT_FROM_LINK) {
      expect(supportedTypes, field.type).not.toContain(field.type)
      expect((blocksTypes as Record<string, { title: string }>)[field.type].title).toBe(field.label)
    }
  })

  it('describes the lock and the hidden state as the editor and the server behave', () => {
    const state = read('client/components/open/forms/fields/components/HiddenRequiredDisabled.vue')
    // Choosing ״מושבת״ clears ״חובה״: the setter resets every state first.
    expect(state).toMatch(/set\(optionName\) \{[\s\S]*?props\.field\.required = false[\s\S]*?optionName === 'disabled'/)
    // The server keeps a hidden field's value unless its own rule hides it.
    expect(read('api/app/Service/Forms/LogicHiddenAnswers.php')).toContain('A question hidden with no rule (a UTM parameter)')
    // A key that names no field is not stored.
    expect(read('api/app/Jobs/Form/StoreFormSubmissionJob.php')).toMatch(/\$field = \$properties->where\('id', \$answerKey\)->first\(\);\s+if \(!\$field\) \{\s+continue;/)
    // Hidden fields stay out of the email and the PDF unless the owner adds them.
    expect(read('api/app/Notifications/Forms/FormEmailNotification.php')).toContain('include_hidden_fields_submission_data')
    expect(lookup('editor.form_settings.pdf.include_hidden_fields_help')).toContain('כברירת מחדל הם לא מופיעים ב-PDF')
    // The share tab's prefill tool fills hidden and disabled fields.
    expect(read('client/lib/forms/FormModeStrategy.js')).toMatch(/case FormMode\.PREFILL:[\s\S]*?showHiddenFields = true[\s\S]*?enableDisabledFields = true/)
    // A protected questionnaire stores no campaign parameters.
    expect(read('api/app/Jobs/Form/StoreFormSubmissionJob.php')).toMatch(/FormPrivacyPolicy::isProtected\(\$this->form\)\s+\? \[\]\s+: SubmissionAttribution::sanitize/)
  })

  it('describes the assistant\'s links as the code builds them', () => {
    const links = read('api/app/Service/AI/FormChat/FormChatPrefillLinks.php')
    expect(links).toContain('Nothing is sent.')
    expect(lookup('editor.ai_chat.prefill_links.reasons.link_too_many_recipients')).toContain(`עד ${LIMITS.aiLinksPerMessage} קישורים`)
    expect(lookup('editor.ai_chat.prefill_links.reasons.link_card_number')).toContain('כרטיס אשראי')
    // Identity numbers are flagged by field name or by the check digit.
    const sensitive = prefillLinkValue.split('\n').find((line) => line.includes('SENSITIVE_NAME ='))!
    for (const name of ['תעודת\\s*זהות', 'דרכון', 'סיסמ', 'חשבון\\s*בנק']) expect(sensitive, name).toContain(name)
    expect(prefillLinkValue).toContain('private static function looksLikeIsraeliId')
    expect(read('api/app/Jobs/Form/GenerateAiFormChat.php')).toContain('refundIfNothingHappened')
    expect(AI_LINK_PROMPT).toBe('תכין לי קישור לדנה כהן עם חבילה 2 ומחיר 13,000')
  })

  it('describes per-recipient values in bulk send and the API as the code carries them', () => {
    const service = read('api/app/Services/BulkSend/BulkSendService.php')
    // A fill batch's values ride on the recipient's link; a sign batch's are
    // stored with the document, whose link is a signing token.
    expect(service).toContain('so their values ride on the URL')
    expect(service).toMatch(/'data' => \$this->prefillFor\(\$form, \$recipient\)/)
    expect(read('api/app/Services/Signing/SigningNotifier.php')).toContain("front_url('/signing/'.$token)")
    expect(read('api/app/Http/Controllers/Integrations/External/CreateSigningRequestController.php')).toContain('FormPrefillSanitizer::clean($form, (array) $request->validated(\'data\', []))')
    expect(read('api/routes/api-external.php')).toMatch(/signing-requests', CreateSigningRequestController::class\)\s+->middleware\('ability:forms-write'\)/)
    // The address columns are claimed before any field, once each.
    const fields = [{ id: 'f1', name: 'שם', type: 'text' }, { id: 'f2', name: 'מחיר', type: 'number' }]
    expect(mapHeadings(['email', 'שם', 'phone', 'שם', 'מחיר', 'הערה'], fields))
      .toEqual([{ column: 'email' }, { column: 'name' }, { column: 'phone' }, { field: fields[0] }, { field: fields[1] }, { ignored: 'הערה' }])
    expect(recipientCsvTemplate(['email', 'name', 'phone'], fields)).toBe('email,name,phone,שם,מחיר\n')
  })

  it('states what Formy does with the link itself, as the code does it', () => {
    const form = read('client/components/open/forms/OpenCompleteForm.vue')
    expect(form).not.toContain('replaceState')
    expect(form).toContain('A new response starts from the link as it was opened')
    expect(form).toContain("window.location.href.includes('auto_submit=true')")
    // The owner's own tools get the page address, as any page view does.
    const analytics = read('client/components/open/forms/FormAnalyticsScript.vue')
    expect(analytics).toContain("gtag('config', '${id}');")
    expect(analytics).toContain("fbq('track', 'PageView');")
    expect(analytics).toContain('shouldRunOwnerTracking')
    // Formy's own view counter keeps the source, device and browser only.
    expect(read('api/app/Service/Forms/Analytics/UserAgentHelper.php').match(/\$metadata = \[([\s\S]*?)\];/)![1].match(/'([a-z]+)' =>/g))
      .toEqual(["'source' =>", "'device' =>", "'browser' =>", "'os' =>"])
    // An SMS consent box is cleared on every load, and a prefill cannot tick it.
    expect(read('client/lib/forms/composables/useFormInitialization.js')).toContain('requireFreshSmsConsent()')
    expect(read('api/app/Service/Forms/FormPrefillSanitizer.php')).toMatch(/isConsentField\(\$property\)\) \{\s+return in_array\(\$value, \[null, false, 0, '0', '', 'false'\], true\);/)
    // The share tab hides its tools until the form is published.
    expect(read('client/pages/forms/[slug]/show/share.vue')).toMatch(/v-if="!isDraft"\s+class="[^"]*"\s+>\s+<div class="flex flex-wrap items-center gap-2">\s+<h2 class="grow text-lg font-semibold text-ink-900">שיתוף הטופס<\/h2>/)
  })
})

describe('prefilled links page: the interface it quotes', () => {
  it('quotes every interface label exactly as he.json renders it', () => {
    for (const [key, label] of Object.entries(UI_LABELS)) {
      expect(label, key).toBe(lookup(key))
    }
  })

  it('quotes labels written into components exactly as those components render them', () => {
    for (const [label, file] of Object.entries(COMPONENT_LABELS)) {
      expect(read(file as string), label).toContain(label)
    }
  })

  it('quotes nothing in ״…״ that is neither an interface label nor a marked example', () => {
    const known = new Set<string>([
      ...Object.values(UI_LABELS) as string[],
      ...Object.keys(COMPONENT_LABELS),
      // Examples: an owner's words to the assistant, how a value reads, and the
      // fields of the worked example and the templates the page names.
      'שהיא לא תוכל לשנות את החבילה והמחיר', '2', 'חבילה 2', '13,000 ₪', 'דנה כהן', 'דוכן', 'סניף', 'שם', 'התקבל על ידי',
      'מגיע', 'לא מגיע',
      // The screenshots' demo form, named in their alt text and captions.
      DEMO_FORM.title, ...DEMO_FORM.locked, DEMO_FORM.hidden, 'מספר לקוח (שדה מוסתר)', 'תאריך התחלה מבוקש', 'טלפון', 'שליחה',
      // The comparison's own wording for a fact the cited page does not state.
      'לא מתואר',
    ])
    const templateText = descriptor.template!.content
    const quoted = [...pageStrings, templateText]
      .flatMap((text) => [...text.matchAll(/״([^״]+)״/g)].map((match) => match[1]))

    expect(quoted.length).toBeGreaterThan(40)
    expect(quoted.filter((label) => !known.has(label))).toEqual([])
  })

  it('prints plain text, never escaped entities', () => {
    expect(pageStrings.filter((text) => /&(?:[a-z]+|#\d+);/i.test(text))).toEqual([])
  })
})

/** CapabilityTemplates is a Nuxt component; the unit render records its props instead. */
const capabilityTemplatesCalls: Array<Record<string, any>> = []
const CapabilityTemplatesStub = Vue.defineComponent({
  props: ['capability', 'sectionId', 'headingId', 'leadItems'],
  setup(props) {
    capabilityTemplatesCalls.push({ ...props })
    return () => Vue.h('section', { id: props.sectionId, 'data-capability': props.capability })
  },
})

/** The note's own wording (lib/seo/content-provenance-note.js), as the component renders it. */
const ContentProvenanceNoteStub = Vue.defineComponent({
  props: ['lastVerified'],
  setup: (props) => () => Vue.h('p', { 'data-testid': 'content-provenance-note' }, contentProvenanceNote({ lastVerified: props.lastVerified })!.text),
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
    'quickFacts', 'sectionNav', 'whatParagraphs', 'exampleLink', 'setupSteps', 'setupNotes', 'fieldIdPlaces', 'fieldIdNote',
    'formatRows', 'formatNotes', 'lockIntro', 'lockSteps', 'lockAiNote', 'lockCaveats', 'hiddenParagraphs', 'hiddenFacts',
    'attributionNote', 'perClientIntro', 'routeRows', 'aiLinkPrompt', 'aiLinkPoints', 'bulkPoints', 'apiPoints', 'teamParagraphs',
    'useCases', 'templateLeadItems', 'privacyIntro', 'privacyFacts', 'privacySafeguards', 'privacyAdvice', 'privacySources',
    'planRows', 'trialNote', 'limitRows', 'notSupported', 'comparisonRows', 'comparisonNote', 'faqItems',
    'relatedLinks', 'screenshots', 'canonicalUrl',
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
  return { page, metadata, schema, jsonLd }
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
  // The help-center callout (HelpArticleCallout.vue) is checked by help-center.test.ts.
  app.component('HelpArticleCallout', { render: () => null })
  app.component('CapabilityTemplates', CapabilityTemplatesStub)
  app.component('ContentProvenanceNote', ContentProvenanceNoteStub)
  app.component('CaptureSources', CaptureSources)
  const html = await renderToString(app)
  expect(warnings).toEqual([])
  return { ...result, html }
}

const decode = (value: string) => value
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const markup = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '')
const text = (html: string) => decode(markup(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '))

describe('prefilled links page: what it renders', () => {
  it('opens with one h1 and the answer, and says what it is, on which plan, as of when', async () => {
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
    expect(PAGE.statement).toContain('Lite')
    expect(PAGE.statement).toContain('5,000')
    expect(html).toContain(`datetime="${PREFILLED_LINKS_VERIFIED_AT}"`)
    for (const item of SECTION_NAV) expect(html, item.id).toContain(`id="${item.id}"`)
  })

  it('keeps the title, description and canonical within budget and on one URL', async () => {
    const { page, metadata } = await renderPage()

    expect(Vue.unref(metadata.title)).toBe(`${PAGE.title} | Formy`)
    expect(Vue.unref(metadata.title).length).toBeLessThanOrEqual(65)
    expect(Vue.unref(metadata.title)).not.toMatch(/^[A-Za-z]/)
    expect(PAGE.description.length).toBeLessThanOrEqual(160)
    expect(PAGE.description).toContain('בכל המסלולים')
    expect(page.canonicalUrl.value).toBe(`https://formy.test${PREFILLED_LINKS_PATH}`)
    expect(metadata.canonical.value).toBe(page.canonicalUrl.value)
    expect(INDEXABLE_STATIC_MARKETING_PATHS).toContain(PREFILLED_LINKS_PATH)
    // The sitemap dates the page by its data module as well as its SFC.
    expect(staticMarketingPageSources(PREFILLED_LINKS_PATH)).toContain('client/data/seo/prefilled-links.js')
  })

  it('renders the setup steps as an ordered list that the HowTo mirrors', async () => {
    const { html, schema } = await renderPage()
    const visible = text(html)
    const howTo = schema('HowTo')

    expect(markup(html)).toMatch(/<ol[^>]*>\s*<li[^>]+id="howto-step-1"/)
    expect(howTo['@id']).toBe(`https://formy.test${PREFILLED_LINKS_PATH}#howto`)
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

  it('dates the WebPage as the page dates itself, names its author, and says how it was made', async () => {
    const { html, schema, jsonLd } = await renderPage()
    const webPage = schema('WebPage')
    const authorLive = INDEXABLE_STATIC_MARKETING_PATHS.includes(TOMER_GAL.path)

    expect(webPage.dateModified).toBe(PREFILLED_LINKS_MODIFIED_AT)
    expect(webPage.datePublished).toBe(PREFILLED_LINKS_PUBLISHED_AT)
    expect(webPage.dateModified >= webPage.datePublished).toBe(true)
    expect(webPage.dateModified >= PREFILLED_LINKS_VERIFIED_AT).toBe(true)
    expect(webPage.inLanguage).toBe('he-IL')
    expect(webPage.author).toMatchObject({ '@type': 'Person', name: 'תומר גל', alternateName: 'Tomer Gal', jobTitle: 'Co-founder and CTO' })
    expect(webPage.publisher).toEqual({ '@id': 'https://formy.test/#organization' })
    expect(Boolean(webPage.author.url)).toBe(authorLive)
    if (authorLive) expect(webPage.author).toEqual(authorPersonJsonLd(TOMER_GAL, 'https://formy.test', { image: 'avatar' }))
    expect(text(html)).toMatch(new RegExp(`מאת ${TOMER_GAL.name}\\s*,\\s*${TOMER_GAL.role}`))
    expect(text(html)).toContain(contentProvenanceNote({ lastVerified: PREFILLED_LINKS_VERIFIED_AT })!.text)
    expect(JSON.stringify(jsonLd)).not.toMatch(/speakable|aggregateRating|"review"/)
  })

  it('lists the templates whose form already locks a prefilled value, after its own receipt template', async () => {
    capabilityTemplatesCalls.length = 0
    await renderPage()

    expect(capabilityTemplatesCalls).toHaveLength(1)
    expect(capabilityTemplatesCalls[0]).toMatchObject({ capability: 'read-only-prefill', sectionId: 'templates', leadItems: TEMPLATE_LEAD_ITEMS })
    for (const item of TEMPLATE_LEAD_ITEMS) {
      const slug = item.to.replace('/templates/', '')
      const file = JSON.parse(read(`client/data/templates/content/${slug}.json`))
      const remembered = file.template.structure.properties.find((field: { remember_on_device?: boolean }) => field.remember_on_device === true)
      expect(remembered?.name, slug).toBe('התקבל על ידי')
    }
  })

  it.each([
    [{}, 'register'],
    [{ localActor: true }, 'forms-create'],
    [{ selfHosted: true }, 'login'],
    [{ selfHosted: true, publicRegistration: true }, 'register'],
  ])('sends the CTA into the real flow with an allowlisted ref for %j', async (options, routeName) => {
    const { page } = await pageSetup(options)

    expect(page.primaryCta.value.to).toEqual({ name: routeName, query: { ref: 'features_prefilled_links' } })
    expect(page.finalCta.value.to).toEqual({ name: routeName, query: { ref: 'features_prefilled_links_final' } })
  })

  it('links only to pages that exist', async () => {
    const { html } = await renderPage()
    const internal = [...html.matchAll(/href="(\/[^"#?]*)/g)].map((match) => match[1])
    const resolves = (path: string) => {
      if (['/', '/editorial-policy', '/register', '/login', '/forms/create'].includes(path)) return true
      if (INDEXABLE_STATIC_MARKETING_PATHS.includes(path)) return true
      const guide = path.match(/^\/guides\/([a-z0-9-]+)$/)
      if (guide) return guides.some((entry: { slug: string }) => entry.slug === guide[1])
      const developerDoc = path.match(/^\/developers\/([a-z0-9-]+)$/)
      if (developerDoc) return developerDocs.some((entry: { slug: string }) => entry.slug === developerDoc[1])
      const integration = path.match(/^\/integrations\/([a-z0-9-]+)$/)
      if (integration) return PUBLISHED_INTEGRATION_SLUGS.includes(integration[1])
      const template = path.match(/^\/templates\/([a-z0-9-]+)$/)
      if (template) return Boolean(read(`client/data/templates/content/${template[1]}.json`))
      return false
    }

    expect(internal.length).toBeGreaterThan(15)
    expect(internal.filter((path) => !resolves(path))).toEqual([])
    expect(internal.some((path) => path.includes('ref='))).toBe(false)
    for (const link of RELATED_LINKS) expect(html).toContain(`href="${link.to}"`)
  })

  it('cites every competitor fact and privacy source to its owner\'s own page, with the date it was read', async () => {
    const { html } = await renderPage()
    const hosts: Record<string, string[]> = {
      'Google Forms': ['support.google.com'],
      'Jotform': ['www.jotform.com'],
      'Tally': ['tally.so'],
      'Cognito Forms': ['www.cognitoforms.com'],
    }

    expect(COMPARISON_READ_AT).toBe(PREFILLED_LINKS_VERIFIED_AT)
    // The other tools' pages were read on 2026-10-16 (H1c decision log, section 4); a later Formy check must not move it.
    expect(COMPARISON_READ_AT).toBe('2026-10-16')
    for (const row of COMPARISON_ROWS) {
      if (row.tool === 'Formy') {
        expect(row.sources).toEqual([])
        continue
      }
      expect(row.sources.length, row.tool).toBeGreaterThan(0)
      for (const source of row.sources) {
        expect(new URL(source.url).protocol).toBe('https:')
        expect(hosts[row.tool], row.tool).toContain(new URL(source.url).host)
        expect(html).toContain(`href="${source.url}"`)
      }
    }
    for (const source of PRIVACY_SOURCES) {
      expect(new URL(source.url).protocol).toBe('https:')
      expect(html).toContain(`href="${source.url}"`)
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

describe('prefilled links page: real screenshots', () => {
  const shots = Object.entries(SCREENSHOTS) as Array<[string, Record<string, any>]>

  it('ships each screenshot as WebP and JPEG, at the size it declares, without metadata', () => {
    expect(shots.map(([key]) => key)).toEqual(['share', 'phone', 'editor'])
    expect(SCREENSHOTS_CAPTURED_AT).toBe(PREFILLED_LINKS_VERIFIED_AT)
    for (const [key, shot] of shots) {
      expect(shot.webp, key).toMatch(/^\/img\/product\/prefilled-links-[a-z-]+-he\.webp$/)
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

  it('renders each one as a sized <picture> with its alt text and caption, the share window as the visible hero', async () => {
    const { html, schema } = await renderPage()
    const decoded = decode(markup(html))
    // How wide the page shows each capture: the share window in the hero's
    // max-w-xl figure, the phone view at most 320 CSS pixels, the editor
    // across the max-w-5xl section.
    const sizes: Record<string, string> = {
      share: '(min-width: 616px) 576px, calc(100vw - 2.5rem)',
      phone: '(min-width: 360px) 320px, calc(100vw - 2.5rem)',
      editor: '(min-width: 1104px) 1024px, (min-width: 640px) calc(100vw - 3rem), calc(100vw - 2.5rem)',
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

    const hero = decoded.indexOf(`src="${SCREENSHOTS.share.jpg}"`)
    expect(hero).toBeGreaterThan(decoded.indexOf('<h1'))
    expect(hero).toBeLessThan(decoded.indexOf('aria-label="ניווט פנים-עמוד"'))
    expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS.share.jpg}"[^>]*>`))![0]).toContain('loading="eager"')
    expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS.share.jpg}"[^>]*>`))![0]).toContain('fetchpriority="high"')
    expect(decoded.match(/fetchpriority="high"/g)).toHaveLength(1)
    for (const key of ['phone', 'editor']) {
      expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS[key].jpg}"[^>]*>`))![0], key).toContain('loading="lazy"')
    }

    expect(schema('WebPage').primaryImageOfPage).toEqual({
      '@type': 'ImageObject',
      url: `https://formy.test${SCREENSHOTS.share.jpg}`,
      width: SCREENSHOTS.share.width,
      height: SCREENSHOTS.share.height,
      caption: SCREENSHOTS.share.caption,
    })
  })
})

describe('prefilled links page: registered and linked from the site', () => {
  it('has an HTML sitemap label, an llms.txt line and a keyword-map owner', () => {
    expect(read('client/pages/sitemap.vue')).toContain(`'${PREFILLED_LINKS_PATH}':`)
    expect(read('client/public/llms.txt')).toContain(`https://formy.co.il${PREFILLED_LINKS_PATH}`)
    const cluster = JSON.parse(read('client/data/seo/keyword-map.json')).clusters.find((entry: { id: string }) => entry.id === 'prefilled-links')
    expect(cluster.primaryTarget).toBe(PREFILLED_LINKS_PATH)
    expect(cluster).not.toHaveProperty('status')
    expect(cluster.keywords.every((keyword: { status: string }) => keyword.status === 'live')).toBe(true)
  })

  it('is linked in the body of five related pages', () => {
    for (const page of ['send-for-signature', 'ai-form-builder', 'qr-code-forms', 'embed-forms', 'zapier-make-integration']) {
      expect(read(`client/pages/features/${page}.vue`), page).toContain(`to="${PREFILLED_LINKS_PATH}"`)
    }
  })
})

describe('prefilled links page: provenance', () => {
  it('records its capabilities, check date, author and approval with the page\'s own data', () => {
    expect(STATIC_PAGE_PROVENANCE[PREFILLED_LINKS_PATH]).toEqual({
      capabilities: [...PREFILLED_LINKS_CAPABILITIES],
      lastVerified: PREFILLED_LINKS_VERIFIED_AT,
      author: 'tomer-gal',
      approvedBy: STANDING_APPROVAL.approval,
    })
  })
})
