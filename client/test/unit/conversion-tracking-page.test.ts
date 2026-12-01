import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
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
import { CODE_CAPABILITIES, STATIC_PAGE_PROVENANCE } from '../../data/seo/page-provenance.js'
import { CAPABILITY_ROWS, VERIFIED_DEPLOYMENT_STATE } from '../../data/seo/capability-directory.js'
import { INTEGRATION_ENTRIES } from '../../data/integrations/directory.js'
import * as pageData from '../../data/seo/conversion-tracking.js'
import { HELP_SCREENSHOTS } from '../../data/help/screenshots.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { contentProvenanceNote } from '../../lib/seo/content-provenance-note.js'
import { TRACKING_PROVIDER_LABELS, shouldAskForTrackingConsent, shouldRunOwnerTracking } from '../../lib/privacy/form-tracking-consent.js'
import { INDEXABLE_STATIC_MARKETING_PATHS, PUBLISHED_INTEGRATION_SLUGS, staticMarketingPageSources } from '../../lib/seo/indexability-contract.js'
import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'
import { developerDocs } from '../../data/developers/catalog.js'
import { CaptureSources, captureSourcesHtml } from '../support/capture-sources'

/*
 * /features/conversion-tracking is the page assistants are meant to cite when
 * a business asks how to put its own Meta Pixel, Google Analytics or Tag
 * Manager on a form, what fires, and what the respondent agrees to. Every
 * fact it states is a fact about code, so each is pinned here to the code that
 * makes it true: the events to FormAnalyticsScript.vue, the consent to
 * form-tracking-consent.js, the embed and protected-preset exclusions to their
 * guards, the plan to plans.php, the campaign parameters to
 * SubmissionAttribution.php, and every quoted label to he.json. The structured
 * data must mirror the page.
 */

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')
const lookup = (key: string) => key.split('.').reduce<any>((node, part) => node?.[part], he)

const {
  ANALYTICS_LOWEST_PLAN,
  BASIC_TRIAL_DAYS,
  CAMPAIGN_PARAMETERS,
  CAMPAIGN_VALUE_MAX_LENGTH,
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  CONSENT_STORAGE_PREFIX,
  CONVERSION_TRACKING_CAPABILITIES,
  CONVERSION_TRACKING_PATH,
  CONVERSION_TRACKING_MODIFIED_AT,
  CONVERSION_TRACKING_PUBLISHED_AT,
  CONVERSION_TRACKING_VERIFIED_AT,
  EMBED_SNIPPET,
  EVENT_PARAMETERS,
  EVENT_ROWS,
  EVENTS,
  FAQ_ITEMS,
  FAQ_ITEMS_FOR_SCHEMA,
  LAW_SOURCES,
  PAGE,
  PLAN_ROWS,
  PLATFORM_SOURCES,
  PROMPT_DESCRIPTION_TEMPLATE,
  PROMPT_EXAMPLE,
  PROVENANCE_EXTRA,
  RELATED_LINKS,
  SCREENSHOTS,
  SECTION_NAV,
  SETUP_STEPS,
  SETUP_STEPS_FOR_SCHEMA,
  TEMPLATE_LINKS,
  TRACKING_ID_FORMATS,
  UI_LABELS,
} = pageData

const pageSource = readFileSync(resolve(clientRoot, 'pages/features/conversion-tracking.vue'), 'utf8')
const descriptor = parse(pageSource).descriptor
const analyticsScript = read('client/components/open/forms/FormAnalyticsScript.vue')
const consentModule = read('client/lib/privacy/form-tracking-consent.js')
const consentPrompt = read('client/components/open/forms/FormTrackingConsent.vue')
const publicFormPage = read('client/pages/forms/[slug]/index.vue')

/** Every string the data module exports, however deep. */
const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}
const pageStrings = strings(Object.values(pageData))
const allText = [...pageStrings, descriptor.template!.content].join(' ')

/** PHP files under a directory, recursively. */
const phpFiles = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name)
  if (statSync(path).isDirectory()) return phpFiles(path)
  return path.endsWith('.php') ? [path] : []
})

describe('conversion tracking page: facts pinned to the product', () => {
  it('names the events FormAnalyticsScript.vue sends, and the parameters it adds', () => {
    expect(analyticsScript).toContain(`fbq('track', '${EVENTS.metaLoad}');`)
    expect(analyticsScript).toContain(`trackSubmit: () => window.fbq?.('track', '${EVENTS.metaSubmit}')`)
    expect(analyticsScript).toContain("gtag('config', '${id}');")
    expect(analyticsScript).toContain(`window.gtag?.('event', '${EVENTS.gaSubmit}', {`)
    expect(analyticsScript).toContain(`window.dataLayer?.push({ event: '${EVENTS.gtmSubmit}', form_id: form?.id, form_slug: form?.slug })`)
    for (const parameter of EVENT_PARAMETERS) expect(analyticsScript).toContain(`${parameter}: form?.`)
    // The page says Formy changes neither Meta's automatic settings nor sends Consent Mode signals.
    expect(analyticsScript).not.toMatch(/autoConfig/)
    expect(analyticsScript).not.toMatch(/gtag\(\s*'consent'|'consent',/)
    // A submission is reported only once the tool loaded, which needs the respondent's yes.
    expect(analyticsScript).toContain('if (!shouldInjectScripts.value) return')
  })

  it('offers the three tools the editor and the API accept, one per form, with the id rule the page states', () => {
    expect(Object.keys(TRACKING_PROVIDER_LABELS)).toEqual(['google_analytics', 'meta_pixel', 'gtm'])
    const validator = read('api/app/Service/Forms/FormDefinitionValidator.php')
    expect(validator).toContain("'analytics.provider' => ['nullable', Rule::in(FormAnalyticsPolicy::PROVIDERS)],")
    expect(read('api/app/Service/Forms/FormAnalyticsPolicy.php')).toContain("public const PROVIDERS = ['meta_pixel', 'google_analytics', 'gtm'];")
    // Each tool's id format, as the page states it, is the one the server and the page check.
    const policy = read('api/app/Service/Forms/FormAnalyticsPolicy.php')
    const clientPolicy = read('client/lib/forms/form-analytics.js')
    for (const [provider, format] of Object.entries(TRACKING_ID_FORMATS as Record<string, { pattern: string }>)) {
      expect(policy).toContain(`'${provider}' => '${format.pattern}',`)
      expect(clientPolicy).toContain(`${provider}: ${format.pattern},`)
    }
    // One provider and one id: the form stores a single pair.
    expect(read('client/composables/forms/initForm.js')).toMatch(/analytics: \{\s*provider: null,\s*tracking_id: null,?\s*\}/)
  })

  it('reports a submission only after the server accepted it', () => {
    const complete = read('client/components/open/forms/OpenCompleteForm.vue')
    expect(complete).toMatch(/\}\)\.then\(result => \{\s*if \(result\) \{[\s\S]*?emit\('submitted', true\)/)
    expect(publicFormPage).toContain('@submitted="trackFormSubmit"')
  })

  it('asks before anything loads, never inside an embed, and keeps the answer per form with no expiry', () => {
    expect(shouldRunOwnerTracking({ provider: 'meta_pixel', consent: null })).toBe(false)
    expect(shouldRunOwnerTracking({ provider: 'meta_pixel', consent: { granted: true }, embedded: true })).toBe(false)
    expect(shouldAskForTrackingConsent({ provider: 'gtm', consent: null, embedded: true })).toBe(false)
    expect(shouldRunOwnerTracking({ provider: 'gtm', consent: { granted: true } })).toBe(true)
    // A recorded "no" is a decision: the prompt does not come back.
    expect(shouldAskForTrackingConsent({ provider: 'gtm', consent: { granted: false } })).toBe(false)
    expect(consentModule).toContain(`const STORAGE_PREFIX = '${CONSENT_STORAGE_PREFIX}'`)
    expect(consentModule).toContain('return `${STORAGE_PREFIX}:${formId}`')
    expect(consentModule).not.toMatch(/expires|max_?age|ttl/i)
    // The prompt offers the two answers and nothing to change one's mind later.
    expect(Object.keys(he.forms.tracking_consent).sort()).toEqual(['accept', 'decline', 'description', 'title'])
    expect(consentPrompt.indexOf('form-tracking-consent-decline')).toBeLessThan(consentPrompt.indexOf('form-tracking-consent-accept'))
  })

  it('loads the tool only on the public form page, never in signing links, and never under the protected preset', () => {
    expect(publicFormPage).toContain('<FormAnalyticsScript')
    expect(read('client/pages/signing/[token].vue')).not.toMatch(/FormAnalyticsScript|tracking_consent/)
    const policy = read('api/app/Service/Privacy/FormPrivacyPolicy.php')
    expect(policy).toMatch(/MASKED_FORM_ATTRIBUTES = \[[\s\S]*?'analytics' => null,/)
    expect(lookup('editor.form_settings.privacy.change_analytics')).toBe(UI_LABELS['editor.form_settings.privacy.change_analytics'])
    // The same preset drops the campaign parameters a response would otherwise keep.
    expect(read('api/app/Jobs/Form/StoreFormSubmissionJob.php')).toContain('$this->attribution = FormPrivacyPolicy::isProtected($this->form)')
  })

  it('states the plan gate as plans.php and the plan matrix hold it, and the downgrade the server applies', () => {
    const { tiers, tier_order: order } = FALLBACK_PLAN_MATRIX
    const plans = read('api/config/plans.php')
    expect([...plans.matchAll(/'analytics' => (true|false)/g)].map((match) => match[1])).toEqual(order.map((tier: string) => String(tiers[tier].features.analytics)))
    expect(order.filter((tier: string) => tiers[tier].features.analytics)).toEqual(['basic', 'pro', 'enterprise'])
    expect(ANALYTICS_LOWEST_PLAN).toBe('Basic')
    expect(read('client/lib/plan/feature-gates.js')).toContain("analytics: 'basic',")
    expect(PLAN_ROWS.map((row: { tier: string }) => row.tier)).toEqual(order)
    for (const row of PLAN_ROWS) {
      expect(row.tracking === 'כלי אחד לכל טופס', row.tier).toBe(tiers[row.tier].features.analytics === true)
      expect(row.preset === 'זמין', row.tier).toBe(tiers[row.tier].features.protected_questionnaire === true)
    }
    // The trial is Basic for 14 days, and it does not withhold measurement.
    expect(read('api/config/formy.php')).toContain(`'days' => (int) env('FORMY_PLAN_TRIAL_DAYS', ${BASIC_TRIAL_DAYS})`)
    expect(read('api/app/Service/Plans/PlanPolicy.php')).toContain("TRIAL_WITHHELD_FEATURES = ['bulk_send', 'phone_delivery', 'team_invites']")
    // A form whose workspace lost the feature is served without it.
    expect(read('api/app/Service/Forms/FormCleaner.php')).toContain("'analytics' => 'analytics',")
    expect(read('api/app/Http/Controllers/Forms/PublicFormController.php')).toMatch(/->processForm\(\$request, \$form\)\s*(?:->logPublicDrops\(\$form\)\s*)?->performCleaning\(\$form->workspace\)/)
  })

  it('lists the campaign parameters SubmissionAttribution.php keeps, and where they travel', () => {
    const attribution = read('api/app/Service/Forms/SubmissionAttribution.php')
    const serverList = [...attribution.slice(attribution.indexOf('PARAMETERS = ['), attribution.indexOf('];', attribution.indexOf('PARAMETERS = ['))).matchAll(/'([a-z_]+)'/g)].map((match) => match[1])
    expect(CAMPAIGN_PARAMETERS).toEqual(serverList)
    expect(CAMPAIGN_PARAMETERS).toHaveLength(16)
    expect(attribution).toContain(`MAX_VALUE_LENGTH = ${CAMPAIGN_VALUE_MAX_LENGTH};`)
    expect(read('api/app/Integrations/Handlers/AbstractIntegrationHandler.php')).toContain("$data['attribution'] = $attribution;")
    expect(read('client/composables/components/tables/useTableState.js')).toContain('hiddenByDefault: true,')
    // The embed SDK carries the host page's campaign into the form.
    expect(read('client/public/widgets/formy-sdk.js')).toContain('trackingParameters: getPageAttribution(),')
  })

  it('describes the embed path the SDK really offers, and the popup that has no SDK', () => {
    const sdk = read('client/public/widgets/formy-sdk.js')
    expect(sdk).toContain("SUBMIT: 'submit',")
    expect(sdk).toContain("PAGE_CHANGE: 'pageChange',")
    expect(EMBED_SNIPPET).toContain("formy.on('submit', function () {")
    expect(EMBED_SNIPPET).not.toMatch(/\bdata\b/)
    expect(read('client/components/pages/forms/show/EmbedCode.vue')).toContain("/widgets/formy-sdk.min.js")
    const popup = read('client/components/pages/forms/show/EmbedFormAsPopupModal.vue')
    expect(popup).toContain('/widgets/embed-min.js')
    expect(popup).not.toContain('formy-sdk')
    expect(read('client/public/widgets/embed.js')).toContain('document.createElement("iframe")')
  })

  it('warns about values in links because the bulk "fill" link and prefilled links carry them, and the redirect leaves early', () => {
    const bulk = read('api/app/Services/BulkSend/BulkSendService.php')
    expect(bulk).toMatch(/private function fillUrl[\s\S]*?\$pairs\[\] = rawurlencode\(\$key\) \. '=' \. rawurlencode\(\(string\) \$item\);/)
    expect(read('client/lib/forms/composables/useFormManager.js')).toContain('window.location.href = safeRedirectUrl')
    expect(FALLBACK_PLAN_MATRIX.tiers.lite.features.redirect_url).toBe(true)
  })

  it('says Google Tag Manager loads only where custom code runs, whichever field holds its id', () => {
    const script = read('client/components/open/forms/FormAnalyticsScript.vue')
    expect(script).toContain('ownerScriptsAllowed: canRunOwnerScripts')
    expect(read('client/lib/forms/form-analytics.js')).toContain("export const OWNER_SCRIPT_PROVIDERS = Object.freeze(['gtm'])")
    expect(read('client/lib/forms/form-analytics.js')).toContain("provider === 'google_analytics' && isValidTrackingId('gtm', trackingId) ? 'gtm' : provider")
    expect(VERIFIED_DEPLOYMENT_STATE.custom_domains).toBe(false)
    expect(PAGE.answer).toContain('Google Tag Manager נטען רק בטופס שמוצג בדומיין משלכם')
  })

  it('says custom code does not run on formy.co.il because custom domains are off', () => {
    expect(publicFormPage).toContain('const canExecuteCustomCode = ownerScriptsAllowed()')
    expect(read('client/lib/utils.js')).toContain('return customDomainUsed() || selfHostedCustomCodeAllowed()')
    expect(VERIFIED_DEPLOYMENT_STATE.custom_domains).toBe(false)
  })

  // Formy's own marketing events about the account owner (sign-up, first
  // form, purchase, sales contact), sent to Meta from the server. Never a
  // respondent's submission: the callers below are pinned, so a new one gets a
  // review of this page's claims.
  const OWN_MARKETING_SENDER = 'api/app/Jobs/Marketing/SendMetaConversion.php'
  const OWN_MARKETING_CALLERS = [
    'api/app/Http/Controllers/Auth/RegisterController.php',
    'api/app/Http/Controllers/Auth/Traits/ManagesJWT.php',
    'api/app/Http/Controllers/Forms/FormController.php',
    'api/app/Http/Controllers/SalesContactController.php',
    'api/app/Http/Controllers/SubscriptionController.php',
    'api/app/Jobs/Marketing/SendMetaConversion.php',
    'api/app/Listeners/Marketing/RecordFirstFormConversion.php',
    'api/app/Listeners/Marketing/RecordPurchaseConversion.php',
    'api/app/Listeners/Marketing/RecordRegistrationConversion.php',
    'api/app/Models/Forms/Form.php',
    'api/app/Service/Auth/ExternalUserFactory.php',
    'api/app/Service/Marketing/MetaConversions.php',
    'api/app/Service/Sales/SalesContactRetryGuard.php',
  ]

  /** A server-side conversion call, however its version or path is built. */
  const sendsConversionEvents = (source: string) => (
    (/graph\.facebook\.com/i.test(source) && source.includes('/events'))
    || /google-analytics\.com\/(?:mp\/)?collect|\/g\/collect|analytics\.google\.com/i.test(source)
    || /conversions[_-]?api/i.test(source)
  )

  const apiFiles = () => phpFiles(resolve(repoRoot, 'api/app'))
    .map((file) => ({ path: relative(repoRoot, file).split(sep).join('/'), source: readFileSync(file, 'utf8') }))

  it('sends no form event server-side: no Conversions API or Measurement Protocol call for a submission', () => {
    const offenders = apiFiles()
      .filter(({ path, source }) => path !== OWN_MARKETING_SENDER && sendsConversionEvents(source))
      .map(({ path }) => path)
    expect(offenders).toEqual([])
  })

  it('keeps Formy\'s own server-side marketing events away from respondents\' submissions', () => {
    const callers = apiFiles()
      .filter(({ source }) => /MetaConversions|SendMetaConversion/.test(source))
      .map(({ path }) => path)
      .sort()
    expect(callers).toEqual([...OWN_MARKETING_CALLERS].sort())
    for (const path of ['api/app/Jobs/Form/StoreFormSubmissionJob.php', 'api/app/Service/Payments/SubmissionCompletion.php']) {
      expect(read(path), path).not.toMatch(/MetaConversions|SendMetaConversion/)
    }
  })

  it('cites capabilities the manifest, the directory or the code records, and teaches the assistant the same events', () => {
    const known = new Set([
      ...capabilities.map((capability: { id: string }) => capability.id),
      ...CAPABILITY_ROWS.map((row: { id: string }) => row.id),
      ...CODE_CAPABILITIES.map((capability: { id: string }) => capability.id),
    ])
    for (const id of CONVERSION_TRACKING_CAPABILITIES) expect(known.has(id), id).toBe(true)
    const entry = capabilities.find((capability: { id: string }) => capability.id === 'tracking-consent')
    expect(entry.knowledge).toContain(`${EVENTS.metaSubmit} for Meta Pixel`)
    expect(entry.knowledge).toContain(`${EVENTS.gaSubmit} with form_id and form_slug`)
    expect(entry.knowledge).toContain('no Meta Conversions API')
    expect(entry.gates).toEqual([expect.objectContaining({ feature: 'analytics' })])
    expect(STATIC_PAGE_PROVENANCE[CONVERSION_TRACKING_PATH]).toEqual({
      capabilities: [...CONVERSION_TRACKING_CAPABILITIES],
      lastVerified: CONVERSION_TRACKING_VERIFIED_AT,
      author: 'tomer-gal',
      approvedBy: STANDING_APPROVAL.approval,
    })
  })
})

describe('conversion tracking page: the words it quotes', () => {
  it('quotes every interface label exactly as he.json renders it', () => {
    for (const [key, label] of Object.entries(UI_LABELS)) {
      expect(label, key).toBe(lookup(key))
    }
  })

  it('shows the prompt in the form\'s own words, with the tool name the form fills in', () => {
    expect(PROMPT_DESCRIPTION_TEMPLATE).toBe(lookup('forms.tracking_consent.description'))
    expect(PROMPT_EXAMPLE.title).toBe(lookup('forms.tracking_consent.title'))
    expect(PROMPT_EXAMPLE.description).toContain(TRACKING_PROVIDER_LABELS.meta_pixel)
    expect(PROMPT_EXAMPLE.buttons).toEqual([lookup('forms.tracking_consent.decline'), lookup('forms.tracking_consent.accept')])
  })

  it('quotes nothing in ״…״ that is not an interface label', () => {
    // Plus the comparison table's own legend, which the page defines where it quotes it.
    const known = new Set<string>([...Object.values(UI_LABELS) as string[], 'לא מתואר'])
    // The laws' Hebrew-year abbreviations spell themselves with the same
    // gershayim the page quotes with, so they are set aside first.
    const unquote = (value: string) => value.replaceAll('התשמ״א', 'התשמ"א').replaceAll('התשפ״ד', 'התשפ"ד')
    const quoted = [...unquote(allText).matchAll(/״([^״]+)״/g)].map((match) => match[1])
    expect(quoted.length).toBeGreaterThan(30)
    expect(quoted.filter((label) => !known.has(label))).toEqual([])
  })

  it('prints plain text, never escaped entities', () => {
    expect(pageStrings.filter((text) => /&(?:[a-z]+|#\d+);/i.test(text))).toEqual([])
  })

  it('never claims compliance, Consent Mode, server-side sending or WhatsApp', () => {
    // Every sentence that puts the law or compliance next to Formy says it does not decide it.
    for (const match of allText.matchAll(/[^.?!]*(?:עומד|עומדת|תעמוד|תואם|תואמת)[^.?!]*(?:בחוק|בדין|לחוק|לדין)[^.?!]*[.?!]/g)) {
      expect(match[0], match[0]).toMatch(/לא|\?$/)
    }
    expect(allText).not.toMatch(/basic consent mode|Consent Mode בסיסי|תואם GDPR|GDPR compliant/i)
    expect(allText).not.toMatch(/Formy שולחת? (?:אירועים )?(?:מהשרת|ל-Conversions API)/)
    expect(allText).not.toMatch(/Formy שולחת? (?:הודעות )?בוואטסאפ/)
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
    'page', 'primaryCta', 'finalCta', 'author', 'authorPath', 'publicAssetUrl', 'verifiedAt', 'verifiedLabel', 'comparisonReadAt', 'sourcesReadAt', 'sourcesReadLabel',
    'lowestPlan', 'trialDays', 'quickFacts', 'sectionNav', 'whatParagraphs', 'journey', 'setupSteps', 'setupNotes', 'eventRows',
    'eventNotes', 'consentFacts', 'promptExample', 'promptProviderNames', 'neverLoads', 'dataFacts', 'dataAdvice', 'attributionText',
    'attributionWhere', 'platformSources', 'checkRows', 'checkNotes', 'embedParagraphs', 'embedSnippet', 'embedNotes', 'googleAdsRows',
    'metaParagraphs', 'planRows', 'planNote', 'limitRows', 'examples', 'templateLinks', 'notSupported', 'lawParagraphs', 'lawSources',
    'comparisonRows', 'comparisonNote', 'comparisonSummary', 'faqItems', 'relatedLinks', 'provenanceExtra', 'screenshots', 'canonicalUrl',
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
  // The help-center callout (HelpArticleCallout.vue) is checked by help-center.test.ts.
  app.component('HelpArticleCallout', { render: () => null })
  // The shared note (components/global/ContentProvenanceNote.vue), rendered from
  // the module it reads, since this harness compiles templates only.
  app.component('ContentProvenanceNote', Vue.defineComponent({
    props: ['lastVerified', 'author', 'extra'],
    setup: (props) => () => Vue.h('p', { 'data-testid': 'content-provenance-note' }, contentProvenanceNote({
      lastVerified: props.lastVerified ?? null,
      extra: props.extra ?? '',
    })?.text),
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

describe('conversion tracking page: what it renders', () => {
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
    expect(PAGE.statement).toContain('Basic')
    expect(PAGE.statement).toContain(`${BASIC_TRIAL_DAYS} יום`)
    expect(PAGE.statement).toContain('Conversions API')
    expect(html).toContain(`datetime="${CONVERSION_TRACKING_VERIFIED_AT}"`)
    for (const item of SECTION_NAV) expect(html, item.id).toContain(`id="${item.id}"`)
  })

  it('keeps the title, description and canonical within budget and on one URL', async () => {
    const { page, metadata } = await renderPage()

    expect(Vue.unref(metadata.title)).toBe(`${PAGE.title} | Formy`)
    expect(Vue.unref(metadata.title).length).toBeLessThanOrEqual(65)
    expect(PAGE.title).not.toMatch(/^[A-Za-z]/)
    expect(PAGE.description.length).toBeLessThanOrEqual(160)
    expect(PAGE.description).toContain('Basic')
    expect(page.canonicalUrl.value).toBe(`https://formy.test${CONVERSION_TRACKING_PATH}`)
    expect(metadata.canonical.value).toBe(page.canonicalUrl.value)
    expect(INDEXABLE_STATIC_MARKETING_PATHS).toContain(CONVERSION_TRACKING_PATH)
    // The sitemap dates the page by its data module too, where its words live.
    expect(staticMarketingPageSources(CONVERSION_TRACKING_PATH)).toContain('client/data/seo/conversion-tracking.js')
  })

  it('renders the setup steps as an ordered list that the HowTo mirrors', async () => {
    const { html, schema } = await renderPage()
    const visible = text(html)
    const howTo = schema('HowTo')

    expect(markup(html)).toMatch(/<ol[^>]*>\s*<li[^>]+id="howto-step-1"/)
    expect(howTo['@id']).toBe(`https://formy.test${CONVERSION_TRACKING_PATH}#howto`)
    expect(howTo.name).toBe('איך מחברים Google Analytics או פיקסל של מטא לטופס ב-Formy')
    expect(howTo.name).not.toMatch(/Tag Manager|GTM/)
    expect(howTo.step.map((step: { name: string, text: string }) => [step.name, step.text]))
      .toEqual(SETUP_STEPS.map((step: { name: string, text: string }) => [step.name, step.text].map((value) => value.replace(/[\u200E\u200F]/g, ''))))
    for (const [index, step] of SETUP_STEPS.entries()) {
      expect(html).toContain(`id="howto-step-${index + 1}"`)
      expect(visible).toContain(step.text)
    }
    expect(howTo).not.toHaveProperty('totalTime')
  })

  it('shows the events table with every tool and event, and the embed snippet as code', async () => {
    const { html } = await renderPage()
    const visible = text(html)

    expect(EVENT_ROWS.map((row: { tool: string }) => row.tool)).toEqual(['Meta Pixel', 'Google Analytics 4', 'Google Tag Manager'])
    for (const name of Object.values(EVENTS)) expect(visible).toContain(name)
    expect(decode(markup(html))).toContain(EMBED_SNIPPET)
    expect(html).toContain('<pre dir="ltr"')
  })

  it('shows every FAQ answer on the page, and the FAQPage says exactly that', async () => {
    const { html, schema } = await renderPage()
    const visible = text(html)

    expect(schema('FAQPage').mainEntity).toEqual(FAQ_ITEMS.map((item: { question: string, answer: string }) => ({
      '@type': 'Question',
      name: item.question.replace(/[\u200E\u200F]/g, ''),
      acceptedAnswer: { '@type': 'Answer', text: item.answer.replace(/[\u200E\u200F]/g, '') },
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

    expect(webPage.dateModified).toBe(CONVERSION_TRACKING_MODIFIED_AT)
    expect(webPage.datePublished).toBe(CONVERSION_TRACKING_PUBLISHED_AT)
    expect(webPage.dateModified >= webPage.datePublished).toBe(true)
    expect(webPage.dateModified >= CONVERSION_TRACKING_VERIFIED_AT).toBe(true)
    expect(webPage.inLanguage).toBe('he-IL')
    expect(webPage.author).toMatchObject({ '@type': 'Person', name: 'תומר גל', alternateName: 'Tomer Gal', jobTitle: 'Co-founder and CTO' })
    expect(webPage.publisher).toEqual({ '@id': 'https://formy.test/#organization' })
    expect(Boolean(webPage.author.url)).toBe(authorLive)
    if (authorLive) expect(webPage.author).toEqual(authorPersonJsonLd(TOMER_GAL, 'https://formy.test', { image: 'avatar' }))
    expect(text(html)).toMatch(new RegExp(`מאת ${TOMER_GAL.name}\\s*,\\s*${TOMER_GAL.role}`))
    expect(JSON.stringify([webPage, schema('HowTo'), schema('FAQPage')])).not.toMatch(/speakable|aggregateRating|"review"/)
    const note = contentProvenanceNote({ lastVerified: CONVERSION_TRACKING_VERIFIED_AT, extra: PROVENANCE_EXTRA })!
    expect(text(html)).toContain(note.text)
    expect(note.text).toContain('העובדות על Formy נבדקו מול המוצר ב-27 בנובמבר 2026')
    expect(note.text).toContain('נקראו ב-16 באוקטובר 2026')
  })

  it.each([
    [{}, 'register'],
    [{ localActor: true }, 'forms-create'],
    [{ selfHosted: true }, 'login'],
    [{ selfHosted: true, publicRegistration: true }, 'register'],
  ])('enters the real flow with an allowlisted ref for %j', async (options, routeName) => {
    const { page } = await pageSetup(options)

    expect(page.primaryCta.value.to).toEqual({ name: routeName, query: { ref: 'features_conversion_tracking' } })
    expect(page.finalCta.value.to).toEqual({ name: routeName, query: { ref: 'features_conversion_tracking_final' } })
    expect(read('client/lib/auth/signup-ref.js')).toMatch(/'features'/)
  })

  it('links only to pages that exist, never with a ref, and to the owners of the neighbouring jobs', async () => {
    const { html } = await renderPage()
    const solutions = new Set(solutionPages.map((page: { slug: string }) => `/solutions/${page.slug}`))
    const internal = [...html.matchAll(/href="(\/[^"#?]*)/g)].map((match) => match[1])
    const resolves = (path: string) => {
      if (['/', '/editorial-policy', '/register', '/login', '/forms/create'].includes(path)) return true
      if (INDEXABLE_STATIC_MARKETING_PATHS.includes(path) || solutions.has(path)) return true
      const developerDoc = path.match(/^\/developers\/([a-z0-9-]+)$/)
      if (developerDoc) return developerDocs.some((entry: { slug: string }) => entry.slug === developerDoc[1])
      const integration = path.match(/^\/integrations\/([a-z0-9-]+)$/)
      if (integration) return PUBLISHED_INTEGRATION_SLUGS.includes(integration[1])
      const template = path.match(/^\/templates\/([a-z0-9-]+)$/)
      if (template) return Boolean(readFileSync(resolve(clientRoot, `data/templates/content/${template[1]}.json`), 'utf8'))
      return false
    }

    expect(internal.length).toBeGreaterThan(15)
    expect(internal.filter((path) => !resolves(path))).toEqual([])
    expect(html.match(/href="\/[^"]*[?&]ref=/g)?.filter((href) => !/\/(register|login|forms\/create)\?/.test(href)) ?? []).toEqual([])
    for (const link of [...RELATED_LINKS, ...TEMPLATE_LINKS]) expect(html).toContain(`href="${link.to}"`)
    for (const owner of ['/features/form-analytics', '/features/webhooks', '/features/embed-forms', '/features/prefilled-links', '/features/privacy-compliance']) {
      expect(html, owner).toContain(`href="${owner}"`)
    }
  })

  it('cites the law from the Knesset and the regulator, and every platform and competitor fact to its source', async () => {
    const { html } = await renderPage()
    const domains: Record<string, string[]> = {
      Jotform: ['www.jotform.com'],
      Tally: ['tally.so'],
      'Google Forms': ['support.google.com'],
    }

    for (const source of LAW_SOURCES) {
      expect(['main.knesset.gov.il', 'fs.knesset.gov.il', 'www.gov.il']).toContain(new URL(source.url).host)
      expect(html).toContain(`href="${source.url.replace(/&/g, '&amp;')}"`)
    }
    for (const source of PLATFORM_SOURCES) {
      // 2026-11-20 (lane H, H1c): Meta's terms were not read (provisional verdict 1 in docs/competitive/hosts.md), so the
      // page cites none of Meta's pages and states none of its facts.
      expect(['support.google.com']).toContain(new URL(source.url).host)
      expect(html).toContain(`href="${source.url}"`)
    }
    expect(COMPARISON_READ_AT).toBe('2026-10-16')
    expect(COMPARISON_ROWS.map((row: { tool: string }) => row.tool)).toEqual(['Formy', ...Object.keys(domains)])
    for (const row of COMPARISON_ROWS) {
      if (row.tool === 'Formy') {
        expect(row.sources).toEqual([])
        continue
      }
      expect(row.sources.length, row.tool).toBeGreaterThan(0)
      for (const source of row.sources) {
        expect(new URL(source.url).protocol).toBe('https:')
        expect(domains[row.tool], row.tool).toContain(new URL(source.url).host)
        expect(html).toContain(`href="${source.url}"`)
      }
    }
  })
})

describe('conversion tracking page: screenshots', () => {
  const shots = Object.entries(SCREENSHOTS) as Array<[string, Record<string, any>]>
  // How wide the page shows each capture: the settings tab across the hero's
  // max-w-7xl, the phone view at most max-w-72 (288 CSS pixels).
  const sizes: Record<string, string> = {
    settings: '(min-width: 1360px) 1280px, (min-width: 640px) calc(100vw - 3rem), calc(100vw - 2.5rem)',
    consentPhone: '(min-width: 328px) 288px, calc(100vw - 2.5rem)',
  }

  it('shows real captures, reused with their source alt text, and the settings tab as primaryImageOfPage', async () => {
    const { html, schema } = await renderPage()
    const decoded = decode(markup(html))
    expect(shots.map(([key]) => key)).toEqual(['settings', 'consentPhone'])
    for (const [key, shot] of shots) {
      expect(shot.webp, key).toMatch(/^\/img\/product\/(?:conversion-tracking|help)-[a-z-]+-he\.webp$/)
      expect(shot.jpg, key).toBe(shot.webp.replace(/\.webp$/, '.jpg'))
      expect(shot.caption, key).toContain('נתונים בדויים')
      // A capture made for another page keeps that page's description of it.
      const [file, sourceKey] = String(shot.source).split('#')
      expect(file, key).toBe('data/help/screenshots.js')
      const source = (HELP_SCREENSHOTS as Record<string, Record<string, any>>)[sourceKey]
      expect({ webp: shot.webp, jpg: shot.jpg, width: shot.width, height: shot.height, alt: shot.alt }, key)
        .toEqual({ webp: source.webp, jpg: source.jpg, width: source.width, height: source.height, alt: source.alt })
      expect(html, key).toContain(`alt="${shot.alt.replace(/"/g, '&quot;')}"`)
      expect(html, key).toContain(shot.caption.replace(/"/g, '&quot;'))
      expect(decoded, key).toContain(`${captureSourcesHtml(shot, sizes[key])}<img`)
    }
    // The settings tab is the hero: the one image the page asks for first.
    const hero = decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS.settings.jpg}"[^>]*>`))![0]
    expect(hero).toContain('loading="eager"')
    expect(hero).toContain('fetchpriority="high"')
    expect(decoded.match(/fetchpriority="high"/g)).toHaveLength(1)
    expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS.consentPhone.jpg}"[^>]*>`))![0]).toContain('loading="lazy"')
    expect(schema('WebPage').primaryImageOfPage).toMatchObject({
      url: `https://formy.test${SCREENSHOTS.settings.jpg}`,
      width: SCREENSHOTS.settings.width,
      height: SCREENSHOTS.settings.height,
      caption: SCREENSHOTS.settings.caption,
    })
  })
})

describe('conversion tracking page: registered and linked from the site', () => {
  it('has an HTML sitemap label, an llms.txt line and a live keyword-map cluster', () => {
    expect(read('client/pages/sitemap.vue')).toContain(`'${CONVERSION_TRACKING_PATH}':`)
    expect(read('client/public/llms.txt')).toContain(`https://formy.co.il${CONVERSION_TRACKING_PATH}`)
    const cluster = (keywordMap as any).clusters.find((item: { id: string }) => item.id === 'conversion-tracking')
    expect(cluster.primaryTarget).toBe(CONVERSION_TRACKING_PATH)
    expect(cluster).not.toHaveProperty('status')
    expect(cluster.keywords.length).toBeGreaterThanOrEqual(6)
    for (const keyword of cluster.keywords) {
      expect(keyword, keyword.keyword).toMatchObject({ target: CONVERSION_TRACKING_PATH, status: 'live' })
    }
  })

  it('is linked in context from the lead-form solution, form analytics, embedding and prefilled links', () => {
    const link = `to="${CONVERSION_TRACKING_PATH}"`
    for (const file of ['form-analytics', 'embed-forms', 'prefilled-links']) {
      expect(read(`client/pages/features/${file}.vue`), file).toContain(link)
    }
    const leads = solutionPages.find((page: { slug: string }) => page.slug === 'lead-generation-forms')
    expect(leads.relatedFeatureLinks.map((item: { to: string }) => item.to)).toContain(CONVERSION_TRACKING_PATH)
  })

  it('is the owner page the /features row and the /integrations measurement card point to', () => {
    const row = CAPABILITY_ROWS.find((item: { id: string }) => item.id === 'tracking-consent')
    expect(row.owners[0]).toBe(CONVERSION_TRACKING_PATH)
    const card = INTEGRATION_ENTRIES.find((entry: { id: string }) => entry.id === 'tracking')
    expect(card.buyer[0]).toBe(CONVERSION_TRACKING_PATH)
  })

  it('names the embed SDK events as they exist on the embedding page', () => {
    const embedPage = read('client/pages/features/embed-forms.vue')
    expect(embedPage).not.toMatch(/formy:(?:loaded|submit|error)/)
    expect(embedPage).toContain("formy.on(\\'submit\\')")
  })
})

// The coordinator's rulings of 20 Nov 2026, 12:11 and 12:25: the bidi marks that keep "G-" and "GTM-" in order in
// the page's right-to-left text never reach text a machine reads: the title, the meta description, and the HowTo and
// FAQ JSON-LD.
describe('conversion tracking page: no bidi marks in machine-read text', () => {
  const marks = /[\u200E\u200F]/

  it('keeps them out of the title, the description and the rendered JSON-LD', async () => {
    const { schema } = await renderPage()
    expect(PAGE.title).not.toMatch(marks)
    expect(PAGE.description).not.toMatch(marks)
    expect(JSON.stringify(schema('HowTo'))).not.toMatch(marks)
    expect(JSON.stringify(schema('FAQPage'))).not.toMatch(marks)
  })

  it('takes the JSON-LD text from the visible text, marks removed', () => {
    expect(SETUP_STEPS.some((step) => marks.test(step.text))).toBe(true)
    expect(SETUP_STEPS_FOR_SCHEMA.map((step) => step.text)).toEqual(SETUP_STEPS.map((step) => step.text.replace(/[\u200E\u200F]/g, '')))
    expect(FAQ_ITEMS_FOR_SCHEMA.map((item) => item.answer)).toEqual(FAQ_ITEMS.map((item) => item.answer.replace(/[\u200E\u200F]/g, '')))
    expect(pageSource).toContain('step: SETUP_STEPS_FOR_SCHEMA.map(')
    expect(pageSource).toContain('mainEntity: FAQ_ITEMS_FOR_SCHEMA.map(')
  })
})
