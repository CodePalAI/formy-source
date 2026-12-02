import { existsSync, readFileSync } from 'node:fs'
import * as Vue from 'vue'
import { computed, createSSRApp, isRef, ref, watch } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { compileScript, compileTemplate, parse } from '@vue/compiler-sfc'
import { localizeTemplateForLocale, getLocalTemplates, getTemplatePageFallback, localCatalogRecords, ownTemplateContentHe } from '../support/template-content.js'
import { GOV_FORM_HUB_CHECKS, getGovFormSource } from '../../data/seo/gov-form-sources.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { signedAllowance } from '../../lib/billing/plan-presentation.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'
import { buildFormySoftwareApplicationCore, formyOrganizationRef } from '../../lib/seo/global-jsonld.js'
import { OWNED_OFFICIAL_FORM_GUIDES, TEMPLATE_GUIDE_BYLINES, isBylinedTemplateGuide, isOwnedOfficialFormGuide } from '../../data/seo/template-guide-bylines.js'
import { ogCardForTemplateSlug, ogCardPath } from '../../data/seo/og-cards.js'
import { pageFigureImageObject, pageFigurePicture, pageFigurePreload, pageHeroFigure } from '../../lib/seo/page-images.js'
import { PAGE_HEROES } from '../../data/seo/page-heroes.generated.js'
import { TEMPLATE_CREATED_EDITOR_SCREENSHOT } from '../../data/seo/feature-hero-screenshots.js'
import { TEMPLATE_BUILT_WITH_SCREENSHOTS } from '../../data/seo/template-built-with-screenshots.js'
import { TEMPLATE_DETAIL_REF, normalizeTemplateRef } from '../../lib/auth/template-intent.js'
import { templatePreviewSummary } from '../../lib/templates/preview-summary.js'
import { legacyPackageSlug } from '../../lib/templates/legacy-template-package.js'
import { isFormyOwned } from '../../lib/templates/formy-owned.js'
import { templatePageTransform } from '../../lib/templates/template-detail.js'
import { indexableTemplatesFirst } from '../../lib/templates/template-thumbs.js'
import { resolvePostAuthDestination } from '../../lib/auth/post-auth-destination.js'
import { nestHeadingsUnder } from '../../lib/seo/demote-headings.js'
import { descriptionWithFigures } from '../../lib/templates/template-description-sections.js'
import { deriveTemplateTitle, deriveTemplateDescription, stripBrandSuffix } from '../../lib/seo/serp-appearance.js'
import { extractAnchorIds, resolveJumpLinks } from '../../lib/seo/jump-links.js'
import { getPublicFormNotPublished, getPublicFormResponseStatus, isPublicFormNotFoundError, publicFormRetryDelay, shouldRetryPublicFormRequest, validatePublicFormResponse, PUBLIC_FORM_RETRY_AFTER_SECONDS } from '../../lib/forms/public-form-loading.js'
import { createMaintenanceRetry, plannedMaintenance } from '../../lib/api-maintenance.js'
import { resolveFormLanguage, resolveDocumentDirection, resolveDocumentLanguage } from '../../lib/forms/form-language.js'
import { resolveFormSeo, resolveFormSeoLocale } from '../../lib/seo/form-seo.js'
import { AWAITING_COLOR_SCHEME_CLASS, publicFormCanvasScript } from '../../lib/forms/public-page.js'
import { formCustomFavicon, formHomeScreenHead, parseManifestIconSize } from '../../lib/forms/form-manifest.js'
import { formFontStylesheetUrl } from '../../lib/forms/form-typography.js'
import { isFormPathSegment } from '../../lib/forms/form-path-segment.js'
import { paymentReturnFromQuery } from '../../lib/forms/payments/respondent-payment.js'
import { useTemplateMeta } from '../../composables/data/useTemplateMeta.js'
import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'
import templateTypes from '../../data/forms/templates/types.json'
import templateIndustries from '../../data/forms/templates/industries.json'
import templateMetaHe from '../../data/forms/templates/meta.he.js'
import { isNoindexedTemplateSlug, isPrunedTemplateIndustrySlug, isPrunedTemplateTypeSlug } from '../../lib/seo/indexability-contract.js'
import { canonicalTemplateSlug, withoutConsolidatedTemplates } from '../../lib/seo/internal-ref.js'
import { resolveTemplateSectionSchema } from '../../lib/seo/template-schema.js'
import { prepareTemplateCatalog } from '../../composables/query/useTemplates.js'
import { createTemplateCardCatalog, parseTemplateCardSlugs } from '../../lib/templates/template-card-catalog.js'
import { loadTemplateCardIndex, localizeTemplateCards } from '../../lib/templates/template-card-index.js'
import { loadRelatedTemplateCards } from '../../lib/templates/template-related-cards.js'
import { loadTemplatePageExtras } from '../../lib/templates/template-page-registry.js'
import { settledTemplatePageRobots, templatePageRobots } from '../../lib/templates/template-page-robots.js'
import { INDUSTRY_HUB_GUIDE_SLUGS, hasIndustryHubGuide, industryHubPageFaqs, loadIndustryHubGuide } from '../../lib/templates/industry-hub-guide.js'
import * as templatePageRuntime from '../../lib/templates/template-page-runtime.js'
import { isOwnedTemplateSlug, legacyExample, legacyTemplateSlugs } from '../support/template-ownership.js'

const root = new URL('../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')

// Execute the real route's server setup with deterministic API responses. This
// catches metadata/HTTP-state errors across the entire catalog, rather than
// merely asserting that a string appears somewhere in the very large SFC.
function serverSource(source: string) {
  return source
    .replace(/^[\t ]*import\s[\s\S]*?\sfrom\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/import\.meta\.server/g, 'true')
    .replace(/import\.meta\.client/g, 'false')
    .replace(/import\.meta\.glob/g, 'globImport')
}

const serverSetupSources = new Map<string, string>()

// Static input, re-read on every render otherwise. The uniqueness sweep renders
// every indexed hub inside a single test, so a 44KB parse per call was most of
// that test's 5s budget and made it fail by load rather than by contract.
let lastmodManifest: any
const readLastmodManifest = () => (lastmodManifest ??= JSON.parse(read('data/seo/lastmod.generated.json')))

function readServerSetup(file: string) {
  const cached = serverSetupSources.get(file)
  if (cached !== undefined) return cached

  const script = parse(read(file), { filename: file }).descriptor.scriptSetup
  if (!script) throw new Error(`Missing script setup in ${file}`)
  const { descriptor } = parse(`<script setup>\n${serverSource(script.content)}\n</script>`, { filename: file })
  const source = compileScript(descriptor, { id: file, genDefaultAs: 'routeComponent' }).content
    .replace(/^import\s+\{([^}]+)\}\s+from\s+['"]vue['"];?\s*$/gm, (_match, imports: string) =>
      `const { ${imports.replace(/\s+as\s+/g, ': ')} } = Vue`)
  serverSetupSources.set(file, source)
  return source
}

function resolveValue(value: any): any {
  if (isRef(value)) return resolveValue(value.value)
  if (typeof value === 'function') return resolveValue(value())
  if (Array.isArray(value)) return value.map(resolveValue)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, resolveValue(child)]))
  }
  return value
}

// The card index the lists localize with (lib/templates/template-card-index.js).
let cardIndex: Awaited<ReturnType<typeof loadTemplateCardIndex>>

beforeAll(() => {
  vi.stubGlobal('useI18n', () => ({ locale: ref('he') }))
  // template-related-cards.js requests the API cards through Nuxt's global.
  vi.stubGlobal('$fetch', fetchTemplateCards)
  return loadTemplateCardIndex().then((index) => { cardIndex = index })
})
afterAll(() => vi.unstubAllGlobals())

const stateSource = serverSource(read('composables/data/useTemplateRequestState.js'))
  .replace('export function', 'function')
const stateFactory = new Function('dependencies', `
  const { computed, watch, useState, setResponseStatus, useRequestEvent, useResponseHeader,
    getPublicFormResponseStatus, PUBLIC_FORM_RETRY_AFTER_SECONDS } = dependencies
  ${stateSource}
  return useTemplateRequestState
`)

const apiCatalog = localCatalogRecords()
const catalog = new Map<string, any>(getLocalTemplates().map((template: any) => [template.slug, template]))
for (const template of apiCatalog) {
  catalog.set(template.slug, { ...getTemplatePageFallback(template.slug), ...template, publicly_listed: true })
}
const localizedSlugs = Object.keys(ownTemplateContentHe)
for (const slug of localizedSlugs) {
  if (!catalog.has(slug)) catalog.set(slug, { slug, publicly_listed: true, structure: { properties: [] } })
}

// A government form whose page still runs its legacy package, which badges
// the registry's authority. An owned form's page is its own file, sourced by
// its page override if at all.
const GOV_SOURCE = legacyTemplateSlugs(['form-116', 'form-119', 'form-1345', 'form-1346', 'form-250', 'form-5329'])[0]
const FORM_135 = 'form-135'
const pageReviewed = (slug: string) => {
  try {
    return JSON.parse(read(`data/templates/pages/${slug}.json`)).last_reviewed
  } catch {
    return undefined
  }
}
// A template's Formy-made cover (data/templates/covers/<slug>.json), by its alt.
const coverAlt = (slug: string): string | undefined => {
  try {
    return JSON.parse(read(`data/templates/covers/${slug}.json`)).alt
  } catch {
    return undefined
  }
}
const COVERED_SLUGS = [...catalog.keys()].filter(slug => coverAlt(slug))

// A local template whose page dates itself from the API's updated_at alone:
// an owned page is dated by its file, and a page override's review date wins.
const API_DATED = legacyExample('form-101', (file, slug) => file.fallback && !pageReviewed(slug))

// The related-template cards, as server/routes/_templates/cards.get.js serves
// them: the route's own projection of the public API catalog.
const templateCards = createTemplateCardCatalog({ fetchCatalog: () => Promise.resolve(apiCatalog) })
const fetchTemplateCards = (url: string, options: { query?: { slugs?: string } } = {}) => {
  if (url !== '/_templates/cards') return Promise.reject(new Error(`Unexpected $fetch in the template route: ${url}`))
  return templateCards.cards(parseTemplateCardSlugs(options.query?.slugs))
}

// What useTemplatePageExtras resolves on the server: the slug's own data files
// under data/templates/ (its video and page override), through the page's real
// loader, with the runtime helpers only when there is a file. Off by default:
// most tests here pin a slug's catalog copy, which that template's page
// override may legitimately replace. The catalog-wide sweeps turn them on, so
// every override file is rendered through the real route.
const templatePageExtras = (slug: string, pageFiles: boolean) => (pageFiles ? loadTemplatePageExtras(slug) : Promise.resolve(null))
  .then(extras => ({
    extras: computed(() => extras || { video: null, override: null }),
    runtime: extras ? templatePageRuntime : null,
  }))

async function renderTemplateSetup(slug: string, template: any, error: any = null, options: {
  file?: string
  result?: string
  query?: Record<string, unknown>
  navigationRef?: string | null
  actor?: { authenticated?: boolean, local?: boolean }
  lastmodManifest?: Record<string, unknown>
  pageFiles?: boolean
  templateFigure?: Record<string, any> | null
  // Replaces some of the route's imports, to render a page as it would be without them.
  overrides?: Record<string, unknown>
} = {}) {
  const file = options.file || 'pages/templates/[slug].vue'
  const source = readServerSetup(file)
  const states = new Map<string, any>()
  const headers = new Map<string, any>()
  const cleanups: Array<() => void> = []
  const head: any[] = []
  const journeyContext = vi.fn()
  let status = 200
  let suspenseCalls = 0
  let seo: any
  const manifest = options.lastmodManifest ?? readLastmodManifest()
  const query = {
    data: ref(template ?? undefined),
    error: ref(error),
    isSuccess: ref(!error),
    isPending: ref(false),
    isLoading: ref(false),
    refetch: () => Promise.resolve(),
    suspense: () => { suspenseCalls += 1; return Promise.resolve() },
  }
  // The public form page's detail query (composables/query/forms/useFormDetail.js).
  const formDetail = (_slug: string, queryOptions: any) => {
    if (!query.error.value) {
      try {
        query.data.value = queryOptions.select(query.data.value)
      } catch (error) {
        query.data.value = undefined
        query.error.value = error
        query.isSuccess.value = false
      }
    }
    return query
  }
  const locale = ref('he')
  const stateDependencies = {
    computed,
    watch: (...args: any[]) => {
      const stop = watch(...args as [any, any, any])
      cleanups.push(stop)
      return stop
    },
    useState: (key: string, initialize?: () => any) => {
      if (!states.has(key)) states.set(key, ref(initialize?.()))
      return states.get(key)
    },
    setResponseStatus: (_event: any, value: number) => { status = value },
    useRequestEvent: () => ({}),
    useResponseHeader: (name: string) => {
      name = name.toLowerCase()
      if (!headers.has(name)) headers.set(name, ref())
      return headers.get(name)
    },
    getPublicFormResponseStatus,
    PUBLIC_FORM_RETRY_AFTER_SECONDS,
  }
  const dependencies = {
    ...stateDependencies,
    ref,
    defineAsyncComponent: Vue.defineAsyncComponent,
    useNuxtApp: () => ({ isHydrating: false }),
    prepareTemplateCatalog,
    loadRelatedTemplateCards,
    indexableTemplatesFirst,
    loadTemplateCardIndex,
    localizeTemplateCards,
    useAsyncData: (_key: unknown, handler: () => Promise<unknown>, asyncOptions: { default?: () => unknown } = {}) =>
      handler().then(value => ({ data: ref(value ?? asyncOptions.default?.()) })),
    useTemplatePageExtras: (pageSlug: string) => templatePageExtras(pageSlug, options.pageFiles === true),
    // A rendered figure is shown only while it pictures this form (composables/useTemplatePageImages.js).
    useTemplatePageImages: () => Promise.resolve({
      figure: ref(options.templateFigure ?? null),
      showCard: ref(Boolean(options.templateFigure)),
      bodyFigures: ref([]),
    }),
    descriptionWithFigures,
    pageFigureImageObject,
    pageFigurePicture,
    pageFigurePreload,
    pageHeroFigure,
    PAGE_HEROES,
    TEMPLATE_CREATED_EDITOR_SCREENSHOT,
    TEMPLATE_BUILT_WITH_SCREENSHOTS,
    onMounted: () => {},
    onBeforeMount: () => {},
    onBeforeUnmount: () => {},
    provide: () => {},
    useRoute: () => ({ params: { slug }, path: `/templates/${slug}`, fullPath: `/templates/${slug}`, query: options.query || {} }),
    useInternalNavigationRef: () => ref(options.navigationRef ?? null),
    useTemplates: () => ({
      // As useTemplates() resolves them: the detail transform gets a
      // `localize` bound to the template's Hebrew content, and a
      // `localize: 'card'` list resolves to the localized cards.
      detail: (_slug: unknown, options: { transform?: (entry: any, helpers: { localize: (entry: any) => any }) => any } = {}) => {
        if (query.data.value && options.transform) {
          query.data.value = options.transform(query.data.value, { localize: (entry: any) => localizeTemplateForLocale(entry, 'he') })
        }
        return query
      },
      list: (listOptions: { localize?: string } = {}) => {
        if (!options.file) return { data: ref(undefined) }
        if (listOptions.localize !== 'card') return query
        return {
          ...query,
          data: computed(() => (Array.isArray(query.data.value) ? localizeTemplateCards(query.data.value, cardIndex) : query.data.value)),
        }
      },
    }),
    useForms: () => ({ detail: formDetail }),
    useFormDetail: formDetail,
    useTemplateRequestState: stateFactory(stateDependencies),
    useJourneyPageContext: journeyContext,
    useAppDirection: () => ({ direction: ref('rtl'), isRtl: ref(true), language: ref('he') }),
    useI18n: () => ({
      t: (key: string) => key,
      locale,
      setLocale: (value: string) => { locale.value = value; return Promise.resolve() },
    }),
    usePlanMatrix: () => ({ free: ref({ signedLimit: 15 }), lite: ref({ signedLimit: 40, signedWindow: 'period' }) }),
    useDarkMode: () => ref(false),
    useCrisp: () => ({}),
    useAppStore: () => ({}),
    useIsIframe: () => false,
    useSubdomainRedirect: () => ({ performRedirect: options.performRedirect ?? (() => Promise.resolve()) }),
    onBeforeRouteLeave: () => {},
    nextTick: () => {},
    handleDarkMode: () => {},
    handleTransparentMode: () => {},
    console: { ...console, error: vi.fn() },
    useAuth: () => ({ user: () => ({ data: ref(null) }) }),
    useCurrentActor: () => ({
      isAuthenticated: ref(options.actor?.authenticated ?? false),
      isLocalActorMode: ref(options.actor?.local ?? false),
    }),
    useMarketingCtaAuth,
    useFeatureFlag: () => false,
    definePageMeta: () => {},
    defineRouteRules: () => {},
    defineProps: () => ({ templateSlug: slug, templateName: 'תבנית' }),
    usePublicAssetUrl: () => (path: string) => path,
    useTemplateThumbs: () => Promise.resolve({ thumbFor: () => null }),
    useRuntimeConfig: () => ({ public: {
      appUrl: 'https://formy.co.il',
      appName: 'Formy',
      seo: { templateContentLastmod: manifest.templateContent },
    } }),
    useOpnSeoMeta: (options: any) => { seo = resolveValue(options) },
    useHead: (options: any) => head.push(resolveValue(options)),
    globImport: () => ({ manifest }),
    templatePageTransform,
    getLocalTemplates,
    templatePageRobots,
    settledTemplatePageRobots,
    hasIndustryHubGuide,
    industryHubPageFaqs,
    loadIndustryHubGuide,
    useTemplateMeta,
    isPrunedTemplateTypeSlug,
    isPrunedTemplateIndustrySlug,
    canonicalTemplateSlug,
    withoutConsolidatedTemplates,
    getGovFormSource,
    GOV_FORM_HUB_CHECKS,
    FALLBACK_PLAN_MATRIX,
    signedAllowance,
    TOMER_GAL,
    authorPersonJsonLd,
    formyOrganizationRef,
    buildFormySoftwareApplicationCore,
    isBylinedTemplateGuide,
    isOwnedOfficialFormGuide,
    OWNED_OFFICIAL_FORM_GUIDES,
    ogCardForTemplateSlug,
    ogCardPath,
    normalizeTemplateRef,
    TEMPLATE_DETAIL_REF,
    templatePreviewSummary,
    legacyPackageSlug,
    isFormyOwned,
    nestHeadingsUnder,
    deriveTemplateTitle,
    deriveTemplateDescription,
    stripBrandSuffix,
    resolveJumpLinks,
    extractAnchorIds,
    resolveTemplateSectionSchema,
    resolveFormLanguage,
    resolveDocumentDirection,
    resolveDocumentLanguage,
    resolveFormSeo,
    resolveFormSeoLocale,
    AWAITING_COLOR_SCHEME_CLASS,
    publicFormCanvasScript,
    formCustomFavicon,
    isFormPathSegment,
    formHomeScreenHead,
    parseManifestIconSize,
    formFontStylesheetUrl,
    isPublicFormNotFoundError,
    getPublicFormNotPublished,
    publicFormRetryDelay,
    shouldRetryPublicFormRequest,
    validatePublicFormResponse,
    plannedMaintenance,
    createMaintenanceRetry,
    paymentReturnFromQuery,
    ...options.overrides,
  }
  const resultExpression = options.result || `{
    heading: templateHeading.value,
    description: safeTemplateDescription.value,
    questions: localizedTemplate.value?.questions || [],
    howTo: activeHowTo.value,
    related: relatedTemplates.value,
    showRelated: shouldShowRelatedTemplates.value,
    modified: templateContentDateModified.value,
    heroCover: Boolean(templateHeroCover.value),
  }`
  if ((source.match(/return __returned__/g) || []).length !== 1) {
    throw new Error(`Unexpected compiled setup return in ${file}`)
  }
  const run = new Function('dependencies', 'Vue', `
    const { ${Object.keys(dependencies).join(', ')} } = dependencies
    ${source.replace('return __returned__', `return ${resultExpression}`)}
    return routeComponent
  `)
  // Keep Vue's compiled async-context restoration across top-level awaits.
  let result: Record<string, any> | undefined
  const component = run(dependencies, Vue)
  const app = createSSRApp({
    ...component,
    setup(props, context) {
      return Promise.resolve(component.setup(props, context)).then((value: Record<string, any>) => {
        result = value
        return () => null
      })
    },
  }, component.props ? dependencies.defineProps() : undefined)
  const warnings: string[] = []
  let setupError: unknown
  app.config.warnHandler = message => warnings.push(message)
  // The server renderer swallows a rejected async setup and only warns that the
  // component has no render function. Rethrow the error itself, so a setup that
  // calls an import missing from `dependencies` fails with its name.
  app.config.errorHandler = (error) => { setupError ??= error; throw error }
  await renderToString(app).finally(() => cleanups.forEach(stop => stop()))
  if (setupError) throw setupError
  expect(warnings).toEqual([])
  expect(journeyContext).not.toHaveBeenCalled()
  if (!result) throw new Error(`Route setup did not return a result: ${file}`)
  const schemas = head.flatMap(entry => entry.script || []).filter(entry => entry.type === 'application/ld+json').map(entry => JSON.parse(entry.innerHTML))
  return { ...result, seo, schemas, status, headers, manifest, head, suspenseCalls }
}

describe('public template SSR metadata', () => {
  it('preserves lifecycle context after asynchronous template loading', async () => {
    const warnings = vi.spyOn(console, 'warn')
    try {
      await renderTemplateSetup('form-501', catalog.get('form-501'))
      expect(warnings).not.toHaveBeenCalled()
    } finally {
      warnings.mockRestore()
    }
  })

  it('keeps structured-data section links attached to visible content, and emits no speakable', async () => {
    const broken: string[] = []
    for (const [slug, template] of catalog) {
      const page = await renderTemplateSetup(slug, template, null, { pageFiles: true })
      const anchors = extractAnchorIds(page.description)
      const anchorList = [...page.description.matchAll(/\sid=(["'])(.*?)\1/g)].map(match => match[2])
      for (const [index, id] of anchorList.entries()) {
        if (anchorList.indexOf(id) !== index) broken.push(`${slug}: duplicate #${id}`)
      }
      page.howTo?.step?.forEach((_step: any, index: number) => anchors.add(`howto-step-${index + 1}`))
      const canonical = `https://formy.co.il/templates/${slug}`
      for (const node of page.schemas) {
        const elements = node['@type'] === 'WebPage' ? node.hasPart : node['@type'] === 'ItemList' ? node.itemListElement : node['@type'] === 'HowTo' ? node.step : []
        if (node['@type'] === 'ItemList') {
          expect(node.numberOfItems).toBe(node.itemListElement.length)
          expect(node.itemListElement.map((item: any) => item.position)).toEqual(node.itemListElement.map((_item: any, index: number) => index + 1))
        }
        if (node['@type'] === 'WebPage') expect(node.mainEntity['@id']).toBe(`${canonical}#template`)
        for (const element of elements || []) {
          if (element.url?.startsWith(`${canonical}#`) && !anchors.has(element.url.split('#')[1])) {
            broken.push(`${slug}: ${element.url.split('#')[1]}`)
          }
        }
        // DoD E4: no `speakable`, a US-English news beta, on Hebrew pages.
        if (/speakable/i.test(JSON.stringify(node))) broken.push(`${slug}: speakable in ${node['@type']}`)
      }
    }
    expect(broken.slice(0, 12), `${broken.length} broken structured-data references`).toEqual([])
  })

  it.each([...catalog])('%s renders localized metadata and valid JSON-LD', async (slug, template) => {
    const page = await renderTemplateSetup(slug, template, null, { pageFiles: true })
    expect(page.status).toBe(200)
    expect(page.heading).toMatch(/[\u0590-\u05FF]/)
    expect(page.seo.title).toMatch(/[\u0590-\u05FF]/)
    expect(page.seo.description, `${slug}: empty SEO description`).toBeTruthy()
    expect(page.seo.canonical).toBe(`/templates/${slug}`)
    // A template the audit took out of the index stays live, links followed.
    expect(page.seo.robots).toBe(isNoindexedTemplateSlug(slug) ? 'noindex, follow' : null)
    expect(page.schemas.find((node: any) => node['@type'] === 'WebPage')?.url).toBe(`https://formy.co.il/templates/${slug}`)
    const faq = page.schemas.find((node: any) => node['@type'] === 'FAQPage')
    expect(faq?.mainEntity.length || 0).toBe(page.questions.length)
    const howTos = page.schemas.filter((node: any) => node['@type'] === 'HowTo')
    expect(howTos).toHaveLength(page.howTo ? 1 : 0)
    if (page.howTo) expect(howTos[0].step).toEqual(page.howTo.step)
    // A Formy-made cover is a generated still, and the page's markup says so
    // (SEO + GEO plan item #6), through the runtime that loads with it. No
    // form preview is passed here, so a cover the hero shows is the page's
    // primary image; a stock or catalog hero is never named.
    const alt = coverAlt(slug)
    const webPage = page.schemas.find((node: any) => node['@type'] === 'WebPage')
    if (alt && page.heroCover) {
      expect(webPage?.primaryImageOfPage, `${slug}: cover`).toEqual({ '@id': `https://formy.co.il/templates/${slug}#cover` })
      expect(webPage?.image, `${slug}: cover`).toMatchObject({
        '@id': `https://formy.co.il/templates/${slug}#cover`,
        caption: alt,
        digitalSourceType: 'https://schema.org/TrainedAlgorithmicMediaDigitalSource',
      })
    } else {
      expect(webPage, `${slug}: no image shown to name`).not.toHaveProperty('primaryImageOfPage')
      expect(webPage, `${slug}: no image shown to name`).not.toHaveProperty('image')
    }
  })

  it('renders the Formy-made covers through the real route', () => {
    expect(COVERED_SLUGS.length).toBeGreaterThan(0)
  })

  it('marks up the phone figure it shows, by the file the figure loads, and shares its card', async () => {
    const slug = 'vehicle-service-booking-form-template'
    const data = JSON.parse(readFileSync(new URL(`../../data/seo/page-images/templates/${slug}/record.json`, import.meta.url), 'utf8'))
    const figure = data.figures.find((entry: any) => entry.id === 'phone')
    const largest = figure.files.filter((file: any) => file.type === 'image/webp' && file.width === figure.width)[0]

    const shown = await renderTemplateSetup(slug, catalog.get(slug), null, { templateFigure: figure })
    const image = shown.schemas.find((node: any) => node['@type'] === 'WebPage')?.image
    expect(image).toMatchObject({
      '@type': 'ImageObject',
      '@id': `https://formy.co.il/templates/${slug}#form-preview`,
      contentUrl: `https://formy.co.il${largest.src}`,
      width: largest.width,
      height: largest.height,
      caption: figure.caption,
      digitalSourceType: 'https://schema.org/ScreenCaptureDigitalSource',
    })
    expect(image.url).toBe(image.contentUrl)
    expect(shown.schemas.find((node: any) => node['@type'] === 'WebPage')?.primaryImageOfPage)
      .toEqual({ '@id': `https://formy.co.il/templates/${slug}#form-preview` })
    expect(shown.seo.pageCard).toBe(true)
    // With no cover, a phone's first picture is that figure, in the preview's
    // server box (B5, "The template header"), and the page preloads the very
    // file the box picks: its AVIF set at the screen's width, on a phone only.
    const imagePreloads = (page: any) => page.head.flatMap((entry: any) => entry.link || [])
      .filter((link: any) => link.rel === 'preload' && link.as === 'image')
    const avif = figure.files.filter((file: any) => file.type === 'image/avif').sort((a: any, b: any) => a.width - b.width)
    expect(imagePreloads(shown)).toEqual([{
      key: 'template-preview-stand-in',
      rel: 'preload',
      as: 'image',
      href: avif[avif.length - 1].src,
      imagesrcset: avif.map((file: any) => `${file.src} ${file.width}w`).join(', '),
      imagesizes: '100vw',
      type: 'image/avif',
      media: 'not all and (min-width: 40rem)',
      fetchpriority: 'high',
    }])

    // A figure that no longer pictures the form is hidden, and so is its
    // markup. Nothing takes its place: no catalog photo is shown or preloaded.
    const hidden = await renderTemplateSetup(slug, catalog.get(slug), null, { templateFigure: null })
    expect(hidden.schemas.find((node: any) => node['@type'] === 'WebPage')).not.toHaveProperty('image')
    expect(hidden.schemas.find((node: any) => node['@type'] === 'WebPage')).not.toHaveProperty('primaryImageOfPage')
    expect(hidden.seo.pageCard).toBe(false)
    expect(imagePreloads(hidden)).toEqual([])
  })

  // SEO + GEO plan item #6 beside the form preview: the preview is the page's
  // primary image and comes first wherever the markup names images; a cover
  // the hero shows follows it, still marked as generated, and is never primary.
  it('never makes a cover the primary image while the form preview shows', async () => {
    const checked: string[] = []
    let withCover = 0
    let articles = 0
    for (const slug of COVERED_SLUGS) {
      const recordUrl = new URL(`../../data/seo/page-images/templates/${slug}/record.json`, import.meta.url)
      const figure = existsSync(recordUrl)
        ? JSON.parse(readFileSync(recordUrl, 'utf8')).figures?.find((entry: any) => entry.id === 'phone')
        : null
      if (!figure) continue
      const page = await renderTemplateSetup(slug, catalog.get(slug), null, { pageFiles: true, templateFigure: figure })
      const canonical = `https://formy.co.il/templates/${slug}`
      const webPage = page.schemas.find((node: any) => node['@type'] === 'WebPage')
      expect(webPage?.primaryImageOfPage, slug).toEqual({ '@id': `${canonical}#form-preview` })
      const images = [webPage?.image].flat()
      expect(images[0]?.['@id'], slug).toBe(`${canonical}#form-preview`)
      if (page.heroCover) {
        withCover++
        expect(images[1], slug).toMatchObject({
          '@id': `${canonical}#cover`,
          caption: coverAlt(slug),
          digitalSourceType: 'https://schema.org/TrainedAlgorithmicMediaDigitalSource',
        })
        // The cover is the header's picture on every screen, so it alone is
        // preloaded; the preview's stand-in is for a page with no header image.
        const preloads = page.head.flatMap((entry: any) => entry.link || [])
          .filter((link: any) => link.rel === 'preload' && link.as === 'image')
        expect(preloads.map((link: any) => link.key), slug).toEqual(['template-hero-image'])
      }
      expect(images, slug).toHaveLength(page.heroCover ? 2 : 1)
      const creativeWork = page.schemas.find((node: any) => node['@id'] === `${canonical}#template`)
      expect([creativeWork?.image].flat(), slug).toEqual(images.map((entry: any) => ({ '@id': entry['@id'] })))
      for (const node of page.schemas.filter((entry: any) => entry['@type'] === 'Article' && entry.image)) {
        articles++
        expect([node.image].flat(), `${slug}: Article`).toEqual(images.map((entry: any) => entry.contentUrl))
      }
      expect(JSON.stringify(page.schemas), slug).not.toContain('#primaryimage')
      checked.push(slug)
    }
    expect(checked.length).toBeGreaterThan(0)
    expect(withCover).toBeGreaterThan(0)
    expect(articles).toBeGreaterThan(0)
  })

  it.runIf(GOV_SOURCE)('attributes the official source without implying review and preserves the content update date', async () => {
    const page = await renderTemplateSetup(GOV_SOURCE, catalog.get(GOV_SOURCE), null, {
      result: '{ attribution: templateSourceReview.value, contentDate: templateContentDateModified.value }',
    })
    expect(page.attribution.sourceText).toBe(`מקור רשמי: ${getGovFormSource(GOV_SOURCE)?.authority}`)
    expect(page.attribution).not.toHaveProperty('verifiedText')
    const expectedDate = page.contentDate
      ? new Intl.DateTimeFormat('he-IL', {
        day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Jerusalem',
      }).format(new Date(page.contentDate))
      : null
    expect(page.attribution.updatedText).toBe(expectedDate)
  })

  it('words the official source attribution without implying review', () => {
    const source = read('pages/templates/[slug].vue')
    expect(source).toContain('קישור למקור הרשמי אינו מעיד על בדיקה או אישור של התבנית בידי הרשות')
    expect(source).not.toContain('Formy בודקת את המקור הרשמי')
    expect(source).not.toContain('נבדק מול ${authority}')
    expect(source).toContain('עודכן {{ templateSourceReview.updatedText }}')
  })

  it.each(TEMPLATE_GUIDE_BYLINES.map(guide => guide.slug))('%s names Tomer Gal in its byline and as its JSON-LD author', async (slug) => {
    const page = await renderTemplateSetup(slug, catalog.get(slug), null, { result: '{ byline: templateGuideAuthor.value }' })
    expect(page.byline).toBe(TOMER_GAL)
    const nodes = page.schemas.flatMap((node: any) => node['@graph'] || [node])
    const authored = nodes.filter((node: any) => node.author)
    expect(authored.length).toBeGreaterThan(0)
    for (const node of authored) expect(node.author).toEqual(authorPersonJsonLd(TOMER_GAL, 'https://formy.co.il', { image: 'avatar' }))
  })

  it('leaves a template without a guide unbylined', async () => {
    const [slug, template] = [...catalog].find(([candidate]) => !isBylinedTemplateGuide(candidate) && !isOwnedOfficialFormGuide(candidate))!
    const page = await renderTemplateSetup(slug, template, null, { result: '{ byline: templateGuideAuthor.value }' })
    expect(page.byline).toBeNull()
    expect(page.schemas.flatMap((node: any) => node['@graph'] || [node]).some((node: any) => node.author)).toBe(false)
  })

  // A Formy-owned page that guides an official form gets the government form
  // pages' treatment from its list (data/seo/template-guide-bylines.js), since
  // no per-slug package applies to it; every other owned page renders as it
  // did before the list existed.
  describe('owned guides to an official form', () => {
    const result = `{
      byline: templateGuideAuthor.value,
      government: isGovernmentFormTemplate.value,
      downloadFirst: isDownloadPrimaryTemplate.value,
      download: templateDownloadUrl.value,
      online: templateOnlineService.value,
      sticky: showStickyCta.value,
      crumbs: breadcrumbs.value.map(crumb => crumb.name),
      review: templateSourceReview.value,
      facts: enhancedTemplateConfig.value?.title,
      jump: enhancedTemplateConfig.value?.jumpLabel,
    }`
    const withoutList = { overrides: { isOwnedOfficialFormGuide: () => false } }
    const person = authorPersonJsonLd(TOMER_GAL, 'https://formy.co.il', { image: 'avatar' })
    const authored = (page: any) => page.schemas.flatMap((node: any) => node['@graph'] || [node]).filter((node: any) => node.author)
    const HUB = { name: 'מאגר טפסים ממשלתיים', url: '/templates/israeli-government-forms' }

    it.each(OWNED_OFFICIAL_FORM_GUIDES.map(guide => guide.slug))('%s puts the official file first, under the hub, with the byline and its author', async (slug) => {
      expect(isOwnedTemplateSlug(slug)).toBe(true)
      const page = await renderTemplateSetup(slug, catalog.get(slug), null, { pageFiles: true, result })
      expect(page.byline).toBe(TOMER_GAL)
      expect(page.government).toBe(true)
      // The hero, the top bar and the end of the preview: the file, then Formy's questionnaire.
      expect(page.downloadFirst).toBe(true)
      expect(page.download).toMatch(/^https:\/\//)
      // An online service would go before the file; the page links its online form in the text.
      expect(page.online).toBeNull()
      expect(page.sticky).toBe(false)
      expect(page.crumbs).toContain(HUB.name)
      expect(page.seo.breadcrumbs).toContainEqual(HUB)
      expect(page.review.sourceText).toMatch(/^מקור רשמי: /)
      // The facts box and the section navigation are named by the form, not the questionnaire.
      const { label } = OWNED_OFFICIAL_FORM_GUIDES.find(guide => guide.slug === slug)!
      expect(page.facts).toBe(`${label} בקצרה`)
      expect(page.jump).toBe(`${label} - ניווט מהיר`)
      const work = page.schemas.find((node: any) => node['@id'] === `https://formy.co.il/templates/${slug}#template`)
      expect(work.author).toEqual(person)
      expect(authored(page).length).toBeGreaterThan(0)
      for (const node of authored(page)) expect(node.author).toEqual(person)

      // Without its list the page would have none of it.
      const without = await renderTemplateSetup(slug, catalog.get(slug), null, { pageFiles: true, result, ...withoutList })
      expect(without.byline).toBeNull()
      expect(without.downloadFirst).toBe(false)
      expect(without.seo.breadcrumbs).not.toContainEqual(HUB)
      expect(authored(without)).toEqual([])
    })

    it('leaves every other owned page as it was', async () => {
      const owned = [...catalog.keys()].filter(slug => isOwnedTemplateSlug(slug) && !isOwnedOfficialFormGuide(slug))
      expect(owned).toContain('firearms-health-declaration-form-template')
      for (const slug of owned) {
        const page = await renderTemplateSetup(slug, catalog.get(slug), null, { pageFiles: true, result })
        const before = await renderTemplateSetup(slug, catalog.get(slug), null, { pageFiles: true, result, ...withoutList })
        expect(page.byline, slug).toBeNull()
        expect(page.government, slug).toBe(false)
        expect(page.downloadFirst, slug).toBe(false)
        expect(page.seo.breadcrumbs, slug).not.toContainEqual(HUB)
        expect(authored(page), slug).toEqual([])
        for (const key of ['byline', 'government', 'downloadFirst', 'download', 'online', 'sticky', 'crumbs', 'review', 'seo', 'schemas', 'head']) {
          expect(page[key], `${slug}: ${key}`).toEqual(before[key])
        }
      }
    })
  })

  it.each(['form-101', 'form-116', 'form-119', 'form-135', 'form-1345', 'form-1346', 'form-250', 'form-5329'])(
    '%s does not invent a new tax year, edition or review when the calendar advances',
    async (slug) => {
      const result = '{ heading: templateHeading.value, review: templateSourceReview.value, edition: templatePdfEditionNote.value }'
      const baseline = await renderTemplateSetup(slug, catalog.get(slug), null, { result })
      const calendarYear = vi.spyOn(Date.prototype, 'getFullYear').mockReturnValue(2031)
      try {
        const future = await renderTemplateSetup(slug, catalog.get(slug), null, { result })
        expect(future.heading).toBe(baseline.heading)
        expect(future.seo).toEqual(baseline.seo)
        expect(future.schemas).toEqual(baseline.schemas)
        expect(future.edition).toEqual(baseline.edition)
        expect(future.review).toEqual(baseline.review)
        if (future.review) {
          expect(future.review).not.toHaveProperty('year')
          expect(future.review).not.toHaveProperty('taxYearForm')
          // An owned form's badge names the source its page override gives.
          if (!isOwnedTemplateSlug(slug)) expect(future.review.sourceText).toBe(`מקור רשמי: ${getGovFormSource(slug)?.authority}`)
          expect(future.review).not.toHaveProperty('verifiedText')
        }
        // The legacy Form 1346 package's DigitalDocument.
        if (slug === 'form-1346' && !isOwnedTemplateSlug(slug)) {
          const document = future.schemas.find((node: any) => Array.isArray(node['@type']) && node['@type'].includes('DigitalDocument'))
          expect(document.name).toBe(future.heading)
          expect(document.temporalCoverage).toBe('2025')
          expect(document.alternateName).not.toContain('טופס 1346 2026')
        }
        // The legacy Form 1345 package's DigitalDocument. The form has one
        // edition (10.2021) for every tax year, so it names no year.
        if (slug === 'form-1345' && !isOwnedTemplateSlug(slug)) {
          const document = future.schemas.find((node: any) => Array.isArray(node['@type']) && node['@type'].includes('DigitalDocument'))
          expect(document.name).toBe(future.heading)
          expect(document).not.toHaveProperty('temporalCoverage')
          expect(JSON.stringify(document)).not.toMatch(/טופס 1345 (?:לשנת )?20\d\d/)
        }
      } finally {
        calendarYear.mockRestore()
      }
    },
  )

  describe('GSC recovery template routes', () => {
    const slugs = ['health-declaration-form-template', 'form-135']
    const result = `{
      heading: templateHeading.value,
      description: safeTemplateDescription.value,
      questions: localizedTemplate.value.questions,
      structure: form.value,
      government: isGovernmentFormTemplate.value,
      badge: templateSourceReview.value,
      editionNote: templatePdfEditionNote.value,
      primaryOfficial: isDownloadPrimaryTemplate.value,
      download: templateDownloadUrl.value,
      downloadLabel: templateDownloadLabel.value,
      create: templateFillCtaTo.value,
      createLabel: templateFillCtaLabel.value,
      externalCreate: isExternalTemplateFillCta.value,
      related: relatedTemplates.value,
    }`

    for (const slug of slugs) {
      it.each(['api', 'fallback'])(`serves substantive indexable ${slug} content from %s data`, async (source) => {
        const fallback = getTemplatePageFallback(slug)
        const template = source === 'api' ? catalog.get(slug) : fallback
        const page = await renderTemplateSetup(slug, template, null, { result })
        expect(page.status).toBe(200)
        expect(page.seo.robots).toBeNull()
        expect(page.seo.canonical).toBe(`/templates/${slug}`)
        expect(page.heading).toBe(fallback.h1)
        expect(page.description).toBe(fallback.description)
        expect(page.description).not.toMatch(/<h1\b/i)
        // The Hebrew layer's FAQ, which a render without the page file shows. A
        // fallback carries the FAQ its page shows, which the page file can set
        // apart from the Hebrew layer (health-declaration's).
        const questions = ownTemplateContentHe[slug].questions
        expect(page.questions).toEqual(questions)
        expect(page.structure).toMatchObject({
          language: 'he', layout_rtl: true, auto_save: false, enable_partial_submissions: false,
          properties: fallback.structure.properties,
        })
        const faq = page.schemas.find((node: any) => node['@type'] === 'FAQPage')
        expect(faq.mainEntity.map((question: any) => [question.name, question.acceptedAnswer.text]))
          .toEqual(questions.map((question: any) => [question.question, question.answer]))
        const withPage = await renderTemplateSetup(slug, template, null, { result, pageFiles: true })
        expect(withPage.questions).toEqual(fallback.questions)
        const creativeWork = page.schemas.find((node: any) => node['@type'] === 'CreativeWork')
        expect(creativeWork.name).toBe(fallback.name)
        expect(creativeWork.encoding).toBeUndefined()
        expect(creativeWork.temporalCoverage).toBeUndefined()
        expect(page.badge).toBeNull()
        expect(page.editionNote).toBeNull()
        expect(page.related.map((entry: any) => entry.slug)).toEqual(expect.arrayContaining(fallback.related_templates))
      })

      // Signed out, the template opens in the guest editor; the account comes
      // at publish (onboarding overhaul, 2026-11-27).
      it(`preserves the selected ${slug} in the guest editor and post-auth creation`, async () => {
        const page = await renderTemplateSetup(slug, catalog.get(slug), null, { result })
        expect(page.externalCreate).toBe(false)
        expect(page.createLabel).toBe(getTemplatePageFallback(slug).fill_cta_label)
        expect(page.create).toEqual({
          name: 'forms-create-guest',
          query: { template: slug, ref: 'templates_detail' },
        })
        expect(resolvePostAuthDestination({
          isNewUser: true,
          template: page.create.query.template,
        })).toEqual({ name: 'forms-create', query: { template: slug } })
      })
    }

    // The government handoff is the legacy Form 135 package's.
    it.runIf(!isOwnedTemplateSlug(FORM_135))('classifies the Form 135 tax guide as a government handoff', async () => {
      const tax = await renderTemplateSetup(FORM_135, catalog.get(FORM_135), null, { result })
      expect(tax.government).toBe(true)
      expect(tax.primaryOfficial).toBe(true)
      expect(tax.download).toBe(getGovFormSource(FORM_135).officialUrl)
      expect(tax.downloadLabel).toContain('בחירת שנת מס')
      expect(tax.downloadLabel).not.toContain('PDF')
      expect(tax.seo.breadcrumbs).toContainEqual({
        name: 'מאגר טפסים ממשלתיים', url: '/templates/israeli-government-forms',
      })
      const work = tax.schemas.find((node: any) => node['@type'] === 'CreativeWork')
      expect(work.subjectOf).toEqual({
        '@type': 'WebPage', name: tax.downloadLabel, url: tax.download,
      })
      expect(work.potentialAction.map((action: any) => action['@type'])).toEqual(['ViewAction', 'CreateAction'])
      expect(work.potentialAction[0].target.urlTemplate).toBe(tax.download)
      expect(work.potentialAction[1].name).toBe(tax.createLabel)
      expect(JSON.stringify(tax.schemas)).not.toMatch(/GovernmentService|DownloadAction|application\/pdf/)
    })

    it('does not classify the activity declaration as a government handoff', async () => {
      const health = await renderTemplateSetup('health-declaration-form-template', catalog.get('health-declaration-form-template'), null, { result })
      expect(health.government).toBe(false)
      expect(health.primaryOfficial).toBe(false)
      expect(health.download).toBeNull()
      expect(health.seo.breadcrumbs.some((crumb: any) => crumb.url === '/templates/israeli-government-forms')).toBe(false)
    })

    // Pins the legacy Form 135 page; an owned one is held by the content rules.
    it.runIf(!isOwnedTemplateSlug(FORM_135)).each(['api', 'fallback'])('never rolls Form 135 from %s data into a current-year edition or badge', async (source) => {
      const calendarYear = vi.spyOn(Date.prototype, 'getFullYear').mockReturnValue(2031)
      try {
        const template = source === 'api' ? catalog.get(FORM_135) : getTemplatePageFallback(FORM_135)
        const page = await renderTemplateSetup(FORM_135, template, null, { result })
        expect(page.heading).toBe(getTemplatePageFallback(FORM_135).h1)
        expect(page.seo.title).toBe(getTemplatePageFallback(FORM_135).seo_title)
        expect(`${page.heading} ${page.seo.title} ${page.seo.description}`).not.toMatch(/20\d{2}/)
        expect(page.description).toContain('2020-2025')
        expect(page.description).toContain('2025')
        expect(page.description).not.toContain('2031')
        expect(page.badge).toBeNull()
        expect(page.editionNote).toBeNull()
        if (GOV_SOURCE) {
          const control = await renderTemplateSetup(GOV_SOURCE, catalog.get(GOV_SOURCE), null, { result })
          expect(control.badge).not.toHaveProperty('year')
          expect(control.badge.sourceText).toBe(`מקור רשמי: ${getGovFormSource(GOV_SOURCE)?.authority}`)
          expect(control.badge).not.toHaveProperty('verifiedText')
        }
        if (!isOwnedTemplateSlug('form-101')) {
          const form101 = await renderTemplateSetup('form-101', catalog.get('form-101'), null, { result })
          expect(form101.badge).toBeNull()
        }
      } finally {
        calendarYear.mockRestore()
      }
    })

    it.each([
      ['vehicle-service-booking-form-template', '/features/appointment-booking'],
      ['test-drive-booking-form-template', '/features/appointment-booking'],
      ['test-drive-booking-form-template', '/solutions/lead-generation-forms'],
      ['trade-in-valuation-request-form-template', '/solutions/lead-generation-forms'],
    ])('keeps the authored %s link directly on %s', (slug, destination) => {
      const description = getTemplatePageFallback(slug).description
      const links = [...description.matchAll(/<a\b[^>]*\bhref=(["'])(.*?)\1/g)].map(match => match[2])
      // An owned page's links are its own, but none may go through a redirect.
      if (!isOwnedTemplateSlug(slug)) expect(links).toContain(destination)
      expect(links).not.toContain('/solutions/appointment-scheduling')
      expect(links).not.toContain('/solutions/lead-generation')
      expect(links).not.toContain('/solutions/lead-generation-forms-forms')
    })
  })

  describe('template catalog and category SSR metadata', () => {
    const catalogEntries = [...catalog.values()]
    const categoryCases = [
      ...Object.keys(templateTypes).map(slug => ['types', slug]),
      ...Object.keys(templateIndustries).map(slug => ['industries', slug]),
    ]
    const isPrunedCategory = (kind: string, slug: string) => (kind === 'types' ? isPrunedTemplateTypeSlug(slug) : isPrunedTemplateIndustrySlug(slug))
    function renderCategory(kind: string, slug: string, data: any = catalogEntries, error: any = null) {
      return renderTemplateSetup(slug, data, error, {
        file: `pages/templates/${kind}/[slug].vue`,
        // An industry hub with a use-case guide shows the guide's FAQ (SEO + GEO plan item #27).
        // One without shows the category's FAQ, then its seo_content section's.
        result: `{ entries: ${kind === 'types' ? 'templates' : 'displayTemplates'}.value, empty: hubIsEmpty.value, faqs: ${kind === 'types' ? 'currentType.value?.faqs' : '(hubGuide.value ? hubGuide.value.faqs : [...(industry.value?.faqs || []), ...(seoContent.value?.faqs || [])])'} || [] }`,
      })
    }

    it.each(categoryCases)('/templates/%s/%s matches its visible list and FAQ', async (kind, slug) => {
      const page = await renderCategory(kind, slug)
      expect(page.status).toBe(200)
      expect(page.seo.title).toMatch(/[\u0590-\u05FF]/)
      expect(page.seo.description).toBeTruthy()
      expect(page.seo.description).toMatch(/[\u0590-\u05FF]/)
      expect(page.seo.robots).toBe(isPrunedCategory(kind, slug) ? 'noindex, follow' : null)
      const collection = page.schemas.find((node: any) => node['@type'] === 'CollectionPage')
      // A hub that lists nothing shows TemplateHubEmptyState and has no
      // collection to describe.
      expect(page.empty).toBe(page.entries.length === 0)
      if (page.entries.length) {
        expect(collection.url).toBe(`https://formy.co.il/templates/${kind}/${slug}`)
        expect(collection.mainEntity.numberOfItems).toBe(page.entries.length)
      } else {
        expect(collection).toBeUndefined()
      }
      const faqs = page.schemas.filter((node: any) => node['@type'] === 'FAQPage')
      expect(faqs).toHaveLength(page.faqs.length ? 1 : 0)
      if (page.faqs.length) {
        expect(faqs[0].mainEntity.map((faq: any) => [faq.name, faq.acceptedAnswer.text]))
          .toEqual(page.faqs.map((faq: any) => [faq.question, faq.answer]))
      }
    })

    it('describes the human resources hub FAQ, which lives in seo_content', async () => {
      // The one indexable industry hub with a FAQ and no guide. Its JSON-LD
      // read only industry.faqs, so its six questions shipped without FAQPage.
      const shown = templateMetaHe.industries.human_resources_forms.seo_content.faqs
      const page = await renderCategory('industries', 'human_resources_forms')
      expect(isPrunedTemplateIndustrySlug('human_resources_forms')).toBe(false)
      expect(hasIndustryHubGuide('human_resources_forms')).toBe(false)
      expect(shown.length).toBeGreaterThan(0)
      expect(page.faqs).toEqual(shown)
      const faq = page.schemas.find((node: any) => node['@type'] === 'FAQPage')
      expect(faq.mainEntity.map((entry: any) => [entry.name, entry.acceptedAnswer.text]))
        .toEqual(shown.map((entry: any) => [entry.question, entry.answer]))
    })

    // The upgraded hubs (SEO + GEO plan item #27) show a byline, an updated
    // date and their own FAQ; the CollectionPage and the FAQPage say the same.
    it.each(INDUSTRY_HUB_GUIDE_SLUGS)('/templates/industries/%s mirrors its use-case guide in JSON-LD', async (slug) => {
      const page = await renderTemplateSetup(slug, catalogEntries, null, {
        file: 'pages/templates/industries/[slug].vue',
        result: '{ guide: hubGuide.value }',
      })
      expect(page.guide?.faqs.length).toBeGreaterThan(0)
      const collection = page.schemas.find((node: any) => node['@type'] === 'CollectionPage')
      expect(collection.author.name).toBe(TOMER_GAL.name)
      expect(collection.author.url).toBe(`https://formy.co.il${TOMER_GAL.path}`)
      expect(collection.dateModified).toBe(page.guide.updatedAt)
      const faq = page.schemas.find((node: any) => node['@type'] === 'FAQPage')
      expect(faq.mainEntity.map((entry: any) => entry.name)).toEqual(page.guide.faqs.map((entry: any) => entry.question))
      expect(faq.mainEntity.map((entry: any) => entry.acceptedAnswer.text)).toEqual(page.guide.faqs.map((entry: any) => entry.answer))
    })

    it('keeps titles and descriptions unique across indexed template hubs', async () => {
      const seen = { title: new Map<string, string>(), description: new Map<string, string>() }
      const duplicates: Array<{ field: string, paths: string[] }> = []
      const indexedCases = categoryCases.filter(([kind, slug]) => !isPrunedCategory(kind, slug))

      for (const [kind, slug] of indexedCases) {
        const page = await renderCategory(kind, slug)
        const path = `/templates/${kind}/${slug}`
        expect(page.seo.robots).toBeNull()
        for (const field of ['title', 'description'] as const) {
          const text = (field === 'title' ? stripBrandSuffix(page.seo[field]) : page.seo[field])
            .normalize('NFKC').replace(/\s+/g, ' ').trim()
          expect(text).not.toBe('')
          const previousPath = seen[field].get(text)
          if (previousPath) duplicates.push({ field, paths: [previousPath, path] })
          else seen[field].set(text, path)
        }
      }

      expect(duplicates).toEqual([])
      expect(seen.title.size).toBe(indexedCases.length)
      expect(seen.description.size).toBe(indexedCases.length)
    // Renders every indexed hub in one test, so it costs roughly as much as the
    // whole it.each sweep above costs across its individual 5s budgets. Given an
    // explicit budget so it reports duplicate metadata, never machine load.
    }, 30_000)

    it('distinguishes application and request taxonomy labels', () => {
      const { types } = useTemplateMeta()
      const applications = types.get('application_forms')
      const requests = types.get('request_forms')
      expect(applications.name).toMatch(/מועמדות|הצטרפות/)
      expect(requests.name).toMatch(/בקשה|בקשות/)
      expect(applications.name).not.toBe(requests.name)
    })

    it.each(['types', 'industries'])('preserves real unknown %s category 404s', async (kind) => {
      const page = await renderCategory(kind, 'does-not-exist')
      expect(page.status).toBe(404)
      expect(page.suspenseCalls).toBe(0)
      expect(page.seo.robots).toBe('noindex, nofollow')
      expect(page.schemas).toEqual([])
    })

    it.each(['types', 'industries'])('does not turn a %s catalog outage into an empty CollectionPage', async (kind) => {
      const slug = Object.keys(kind === 'types' ? templateTypes : templateIndustries)[0]
      const page = await renderCategory(kind, slug, null, { statusCode: 503 })
      expect(page.status).toBe(503)
      expect(page.headers.get('retry-after').value).toBe('30')
      expect(page.schemas).toEqual([])
      expect(page.seo.title).toBe('התבניות לא נטענו')
    })

    it.each([null, { statusCode: 503 }])('keeps the gallery response honest on success or failure: %j', async (error) => {
      const page = await renderTemplateSetup('', error ? null : catalogEntries, error, {
        file: 'pages/templates/index.vue',
        result: '{ entries: localizedTemplates.value }',
      })
      expect(page.status).toBe(error ? 503 : 200)
      if (error) expect(page.schemas).toEqual([])
      else expect(page.schemas.find((node: any) => node['@type'] === 'CollectionPage').mainEntity.numberOfItems).toBe(page.entries.length)
    })

    it.each([
      ['pages/templates/index.vue', '', '101'],
      ['pages/templates/index.vue', '', 'zzzzqqqqxxxx'],
      ['pages/templates/types/[slug].vue', 'application_forms', '101'],
      ['pages/templates/types/[slug].vue', 'application_forms', 'zzzzqqqqxxxx'],
      ['pages/templates/industries/[slug].vue', 'manufacturing_forms', '101'],
      ['pages/templates/industries/[slug].vue', 'manufacturing_forms', 'zzzzqqqqxxxx'],
    ])('does not index search variants or advertise hidden collection entries in %s/%s for %s', async (file, slug, search) => {
      const page = await renderTemplateSetup(slug, catalogEntries, null, {
        file,
        query: { search },
        result: '{}',
      })
      expect(page.status).toBe(200)
      expect(page.seo.robots).toBe('noindex, follow')
      expect(page.schemas.some((node: any) => node['@type'] === 'CollectionPage')).toBe(false)
      const unfiltered = await renderTemplateSetup(slug, catalogEntries, null, { file, result: '{}' })
      expect(page.schemas.filter((node: any) => node['@type'] === 'FAQPage'))
        .toEqual(unfiltered.schemas.filter((node: any) => node['@type'] === 'FAQPage'))
    })

    it('answers the gallery FAQ with what the product does, in the JSON-LD too', async () => {
      const page = await renderTemplateSetup('', catalogEntries, null, {
        file: 'pages/templates/index.vue',
        result: '{ faq, accessRows: templateAccessRows }',
      })
      const faq = page.schemas.find((node: any) => node['@type'] === 'FAQPage')
      expect(faq.mainEntity.map((entry: any) => [entry.name, entry.acceptedAnswer.text]))
        .toEqual(page.faq.map((item: any) => [item.question, item.answer]))
      expect(new Set(page.faq.map((item: any) => item.key)).size).toBe(page.faq.length)
      // Formy records when a form was sent and keeps the IP address and the
      // browser: no trusted timestamp, no device fingerprint, no compliance
      // claim. Removing the credit is not full branding, and a quota is never
      // typed (docs/seo/entity-facts.md).
      const answers = page.faq.map((item: any) => item.answer).join('\n')
      expect(answers).not.toMatch(/חותמת זמן|טביעת מכשיר|עומדת בדרישות|מיתוג מלא|עשרות תבניות|\d+ בחודש/)
      expect(page.faq.find((item: any) => item.key === 'signing').answer).toContain('Formy אינה גורם מאשר')
      for (const item of page.faq.filter((entry: any) => entry.link)) expect(item.link.to).toMatch(/^\/(pricing|features\/[a-z-]+)$/)
      const free = FALLBACK_PLAN_MATRIX.tiers.free.limits.signed_submissions_limit
      expect(page.accessRows.find((row: any) => row.isUs).capped).toContain(`(${free} בחודש ב-Free)`)
    })

    it('keeps government form cards distinct from the spotlight and navigation sections', async () => {
      const file = 'pages/templates/israeli-government-forms.vue'
      const page = await renderTemplateSetup('', null, null, {
        file,
        result: '{ cards: governmentForms.map(form => form.anchorId), navigation: sectionNav.map(section => section.id) }',
      })
      const staticIds = [...read(file).matchAll(/\sid=(["'])(.*?)\1/g)].map(match => match[2])
      const ids = [...staticIds, ...page.cards]
      expect(new Set(ids).size).toBe(ids.length)
      for (const target of page.navigation) expect(ids).toContain(target)
    })

    it('links every government form card to the official source it was checked against, with the date and edition', async () => {
      const page = await renderTemplateSetup('', null, null, {
        file: 'pages/templates/israeli-government-forms.vue',
        result: '{ cards: governmentForms.map(form => ({ anchorId: form.anchorId, officialUrl: form.officialUrl, checkLine: form.checkLine })) }',
      })
      const checks = GOV_FORM_HUB_CHECKS as Record<string, { officialUrl: string, edition: string | null, editionYear: string | null, checkedOn: string }>
      expect(page.cards.map((card: any) => card.anchorId).sort()).toEqual(Object.keys(checks).sort())
      for (const card of page.cards) {
        const check = checks[card.anchorId]
        const [year, month, day] = check.checkedOn.split('-').map(Number)
        expect(card.officialUrl, card.anchorId).toBe(check.officialUrl)
        expect(card.checkLine, card.anchorId).toContain(`נבדק מול המקור הרשמי ב-${day}.${month}.${year}`)
        if (check.edition) expect(card.checkLine, card.anchorId).toContain(`גרסת הטופס: ${check.edition}`)
      }
    })

    it.each(['survey-templates', 'israeli-government-forms'])('keeps the %s curated landing page’s schema aligned with its content', async (slug) => {
      const page = await renderTemplateSetup(slug, null, null, {
        file: `pages/templates/${slug}.vue`,
        result: `{ faqs: ${slug === 'survey-templates' ? 'faqItems' : '[...faqItems, ...peopleAlsoAsk]'} }`,
      })
      expect(page.status).toBe(200)
      expect(page.seo.title).toMatch(/[\u0590-\u05FF]/)
      expect(page.seo.description).toBeTruthy()
      const faqs = page.schemas.filter((node: any) => node['@type'] === 'FAQPage')
      expect(faqs).toHaveLength(1)
      expect(faqs[0].mainEntity.map((faq: any) => faq.name)).toEqual(page.faqs.map((faq: any) => faq.question))
      const collection = page.schemas.find((node: any) => node['@type'] === 'CollectionPage')
      expect(collection.dateModified).toBe(page.manifest.pages[`/templates/${slug}`])
    })

    // A response keeps the time it was sent (its created_at). Formy issues no
    // trusted timestamp, so the survey page names the time, not a timestamp.
    it('says a survey response keeps the time it was sent, not a timestamp', () => {
      const page = read('pages/templates/survey-templates.vue')
      expect(page).not.toContain('חותמת זמן')
      expect(page.match(/כל תגובה נשמרת בטבלה עם מועד השליחה/g)).toHaveLength(2)
    })

    it.each(['survey-templates', 'israeli-government-forms'].flatMap(slug => [
      { slug, actor: { authenticated: false, local: false }, destination: 'register' },
      { slug, actor: { authenticated: true, local: false }, destination: 'register' },
      { slug, actor: { authenticated: false, local: true }, destination: 'forms-create' },
    ]))('uses real SSR readiness for $slug with actor $actor', async ({ slug, actor, destination }) => {
      const page = await renderTemplateSetup(slug, null, null, {
        file: `pages/templates/${slug}.vue`,
        result: '{ cta: primaryCta.value.to, personalized: shouldGoDashboard.value }',
        actor,
      })
      expect(page.personalized).toBe(actor.local)
      expect(page.cta).toEqual({
        name: destination,
        query: { ref: slug.replaceAll('-', '_') },
      })
    })

    it.each([
      { label: 'no navigation ref', navigationRef: null, expectedRef: 'footer_lead' },
      { label: 'allowlisted navigation ref', navigationRef: 'compare_google_forms', expectedRef: 'compare_google_forms' },
      { label: 'unknown navigation ref', navigationRef: 'unrecognized_ref', expectedRef: 'footer_lead' },
    ])('preserves the selected template and footer attribution with $label', async ({ navigationRef, expectedRef }) => {
      const page = await renderTemplateSetup('price-quote-form-template', null, null, {
        file: 'components/pages/templates/TemplatePageFooter.vue',
        result: '{ cta: ctaWithRef("footer_lead") }',
        navigationRef,
      })
      expect(page.cta).toEqual({
        name: 'forms-create-guest',
        query: { template: 'price-quote-form-template', ref: expectedRef },
      })
    })

    it.each([
      { label: 'no navigation ref', navigationRef: null, expectedRef: 'templates_detail' },
      { label: 'allowlisted navigation ref', navigationRef: 'compare_google_forms', expectedRef: 'compare_google_forms' },
    ])('names the template page on the footer primary CTA with $label', async ({ navigationRef, expectedRef }) => {
      const page = await renderTemplateSetup('price-quote-form-template', null, null, {
        file: 'components/pages/templates/TemplatePageFooter.vue',
        result: '{ primary: primaryCta.value.to }',
        navigationRef,
      })
      expect(page.primary).toEqual({
        name: 'forms-create-guest',
        query: { template: 'price-quote-form-template', ref: expectedRef },
      })
    })

    it('routes the Form 101 footer to separate HR intake without a tax-template signup', async () => {
      const page = await renderTemplateSetup('form-101', null, null, {
        file: 'components/pages/templates/TemplatePageFooter.vue',
        result: '{ primary: primaryCta.value, contact: ctaWithRef("footer_lead") }',
        navigationRef: 'compare_google_forms',
      })
      expect(page.primary.to).toBe('/templates/industries/human_resources_forms')
      expect(page.contact).toEqual({
        path: '/templates/industries/human_resources_forms',
        query: {},
        state: { ref: 'footer_lead' },
      })
    })
  })

  describe('public page Vue SSR compilation', () => {
    it.each([
      'pages/templates/[slug].vue',
      'pages/templates/index.vue',
      'pages/templates/types/[slug].vue',
      'pages/templates/industries/[slug].vue',
      'pages/templates/survey-templates.vue',
      'pages/templates/israeli-government-forms.vue',
      'pages/forms/[slug]/index.vue',
    ])('%s compiles for server rendering', (file) => {
      const { descriptor, errors } = parse(read(file), { filename: file })
      expect(errors).toEqual([])
      const script = compileScript(descriptor, { id: file })
      const template = compileTemplate({
        source: descriptor.template!.content,
        filename: file,
        id: file,
        ssr: true,
        ssrCssVars: [],
        compilerOptions: { bindingMetadata: script.bindings },
      })
      expect(template.errors).toEqual([])
    })
  })

  it.each([503, 429])('keeps a transient %s failure distinct from a missing template', async (statusCode) => {
    const page = await renderTemplateSetup('remote-template', null, { statusCode })
    expect(page.status).toBe(503)
    expect(page.headers.get('retry-after').value).toBe('30')
    expect(page.headers.get('cache-control').value).toBe('private, no-store')
    expect(page.seo.title).toBe('התבנית לא נטענה')
    expect(page.schemas).toEqual([])
    // A crawler that comes during an outage must come back, not drop the page.
    expect(page.seo.robots).toBeNull()
    expect(page.headers.has('x-robots-tag')).toBe(false)
  })

  it('answers a missing template with 404 and no template or breadcrumb schema', async () => {
    const page = await renderTemplateSetup('missing-template', null, { statusCode: 404 })
    expect(page.status).toBe(404)
    expect(page.seo.robots).toBe('noindex, nofollow')
    expect(page.seo.breadcrumbs).toEqual([])
    expect(page.schemas).toEqual([])
  })

  it('never indexes an owner-visible unlisted template', async () => {
    const page = await renderTemplateSetup('form-501', { ...catalog.get('form-501'), publicly_listed: false })
    expect(page.status).toBe(200)
    expect(page.headers.get('cache-control').value).toBe('private, no-store')
    expect(page.seo.robots).toBe('noindex, nofollow')
    expect(page.headers.get('x-robots-tag').value).toBe('noindex, nofollow')
  })

  it('serves a new authorized draft for review without permitting indexing', async () => {
    const page = await renderTemplateSetup('new-generated-review-draft', {
      id: 501,
      slug: 'new-generated-review-draft',
      name: 'Draft for review',
      description: '<p>Unpublished draft content.</p>',
      publicly_listed: false,
      structure: { properties: [] },
    }, null, { actor: { authenticated: true } })
    expect(page.status).toBe(200)
    expect(page.headers.get('cache-control').value).toBe('private, no-store')
    expect(page.headers.get('x-robots-tag').value).toBe('noindex, nofollow')
    expect(page.seo.robots).toBe('noindex, nofollow')
    expect(page.heading).toBe('Draft for review')
    expect(page.description).toBe('<p>Unpublished draft content.</p>')
  })

  it('does not replace an authorized draft revision with curated public catalog copy', async () => {
    const page = await renderTemplateSetup('form-501', {
      ...catalog.get('form-501'),
      publicly_listed: false,
      name: 'Draft revision pending review',
      h1: 'Draft revision pending review',
      description: '<p>Changed content pending review.</p>',
    }, null, { actor: { authenticated: true } })
    expect(page.status).toBe(200)
    expect(page.heading).toBe('Draft revision pending review')
    expect(page.description).toBe('<p>Changed content pending review.</p>')
    expect(page.seo.robots).toBe('noindex, nofollow')
  })

  it('renders local related-template links without waiting for JavaScript', async () => {
    const page = await renderTemplateSetup('form-101', catalog.get('form-101'))
    expect(page.showRelated).toBe(true)
    expect(page.related.length).toBeGreaterThan(0)
  })

  it('lists the related templates whose page left the index after the others, which keep their order', async () => {
    // A template the API serves, so its page lists the related templates of the API's record.
    const slug = 'account-statement-request-form-template'
    const left = 'telehealth-consultation-request-form-template'
    const listed = ['catering-order-request-form-template', left, 'conference-abstract-submission-form-template', 'event-exhibitor-application-form-template']
    expect(isFormyOwned(getTemplatePageFallback(slug))).toBe(false)
    expect(isNoindexedTemplateSlug(left)).toBe(true)
    const page = await renderTemplateSetup(slug, { ...catalog.get(slug), related_templates: listed })
    expect(page.related.map((entry: any) => entry.slug)).toEqual([...listed.filter(entry => entry !== left), left])
  })

  it('dates a government template from its own entry, not another template’s update', async () => {
    const template = { ...catalog.get('form-101'), updated_at: null }
    // A fixed manifest rather than the generated one: when form 101 is the most
    // recently edited template (as in a squashed integration commit), its own
    // entry and the family-wide date coincide and the generated manifest cannot
    // tell the two apart.
    const lastmod = {
      ...readLastmodManifest(),
      templateContent: '2026-10-12T00:00:00Z',
      entries: { ...readLastmodManifest().entries, '/templates/form-101': '2026-09-05T09:00:00+03:00' },
    }
    const page = await renderTemplateSetup('form-101', template, null, { lastmodManifest: lastmod })
    expect(page.modified).toBe(page.manifest.entries['/templates/form-101'])
    expect(page.modified).toBe('2026-09-05T09:00:00+03:00')
    expect(page.modified).not.toBe(page.manifest.templateContent)
  })

  it.runIf(API_DATED).each([null, '2026-08-01T09:30:00.000Z'])(
    'does not substitute a catalog-wide schema date when this template has updated_at=%s',
    async (updatedAt) => {
      const template = { ...catalog.get(API_DATED), updated_at: updatedAt }
      const page = await renderTemplateSetup(API_DATED, template, null, {
        lastmodManifest: { templateContent: '2026-10-12T00:00:00Z', entries: {} },
      })
      expect(page.modified).toBe(updatedAt)
      const creativeWork = page.schemas.find((node: any) => node['@id'] === `https://formy.co.il/templates/${API_DATED}#template`)
      expect(creativeWork).toBeDefined()
      expect(creativeWork.dateModified ?? null).toBe(updatedAt)
    },
  )
})

describe('public respondent form SSR metadata', () => {
  const form = {
    id: 11,
    slug: 'seo-example',
    title: 'טופס בדיקה',
    properties: [],
    visibility: 'public',
    language: 'he',
    can_be_indexed: true,
  }
  const renderForm = (data: any, error: any = null, extra: Record<string, any> = {}) => renderTemplateSetup('seo-example', data, error, {
    file: 'pages/forms/[slug]/index.vue',
    result: '{ documentLanguage: documentLanguage.value, documentDirection: documentDirection.value, unavailable: formUnavailable.value, notFound: formNotFound.value, notPublished: formNotPublished.value }',
    ...extra,
  })

  it.each([
    ['public opt-in', {}, null],
    ['without consent', { can_be_indexed: false }, 'noindex, nofollow'],
    ['draft', { visibility: 'draft' }, 'noindex, nofollow'],
    ['closed', { is_closed: true }, 'noindex, nofollow'],
    ['full', { max_number_of_submissions_reached: true }, 'noindex, nofollow'],
    ['locked', { is_password_protected: true }, 'noindex, nofollow'],
    ['unlocked password form', { has_password: true }, 'noindex, nofollow'],
  ])('only indexes an available public form with consent: %s', async (_name, changes, robots) => {
    const page = await renderForm({ ...form, ...changes })
    expect(page.status).toBe(200)
    expect(page.seo.robots).toBe(robots)
    expect(page.seo.canonical).toBe('https://formy.co.il/forms/seo-example')
    expect(page.seo.title).toBe('טופס בדיקה - Formy')
  })

  it.each([['en', 'en_US'], ['en-GB', 'en_GB']])('uses the custom-domain canonical and respondent locale %s while protected', async (language, expectedLocale) => {
    const page = await renderForm({
      ...form,
      title: 'An English public form',
      custom_domain: 'forms.example.test',
      language,
      is_password_protected: true,
    })
    expect(page.seo.canonical).toBe('https://forms.example.test/forms/seo-example')
    expect(page.seo.ogLocale).toBe(expectedLocale)
    expect(page.documentLanguage).toBe('en')
    expect(page.documentDirection).toBe('ltr')
    expect(page.seo.robots).toBe('noindex, nofollow')
  })

  it.each([
    ['follows the device', { dark_mode: 'auto' }, true],
    ['is transparent', { dark_mode: 'light', transparent_background: true }, true],
    ['is light', { dark_mode: 'light' }, false],
    ['is dark', { dark_mode: 'dark' }, false],
  ])('never conceals a form that %s, and settles its first paint inline only when the server cannot', async (_name, changes, inline) => {
    const page = await renderForm({ ...form, ...changes })
    const scripts = page.head.flatMap((entry: any) => entry.script || [])
    const htmlAttrs = page.head.find((entry: any) => entry.htmlAttrs)?.htmlAttrs

    expect(htmlAttrs?.class).toBeUndefined()
    expect(scripts.filter((script: any) => script.key === 'formy-public-canvas')).toEqual(inline
      ? [{ key: 'formy-public-canvas', tagPosition: 'bodyOpen', innerHTML: expect.stringContaining('document.body') }]
      : [])
    expect(scripts).toContainEqual({ src: '/widgets/iframeResizer.contentWindow.min.js', defer: true })
  })

  it('uses enabled custom SEO metadata without branding it twice', async () => {
    const page = await renderForm({
      ...form,
      features: { seo_meta: true },
      seo_meta: {
        page_title: 'כותרת מותאמת',
        page_description: 'תיאור מותאם',
        page_thumbnail: 'https://forms.example.test/preview.png',
      },
    })
    expect(page.seo.title).toBe('כותרת מותאמת')
    expect(page.seo.description).toBe('תיאור מותאם')
    expect(page.seo.ogImage).toBe('https://forms.example.test/preview.png')
  })

  it.each([404, 403, 503, 429])('preserves permanent vs transient API status %i', async (statusCode) => {
    const page = await renderForm(null, { statusCode })
    const transient = statusCode === 503 || statusCode === 429
    expect(page.status).toBe(transient ? 503 : 404)
    expect(page.unavailable).toBe(transient)
    expect(page.notFound).toBe(!transient)
    expect(page.seo.canonical).toBe(false)
    expect(page.seo.robots).toBe('noindex, nofollow')
    expect(page.documentLanguage).toBe('he')
    expect(page.documentDirection).toBe('rtl')
    if (transient) expect(page.headers.get('retry-after').value).toBe('30')
  })

  it.each([
    ['a respondent', { code: 'form_not_published', can_edit: false }, { canEdit: false, slug: null }, 'הטופס עוד לא פתוח למילוי'],
    ['its editor', { code: 'form_not_published', can_edit: true, slug: 'seo-example' }, { canEdit: true, slug: 'seo-example' }, 'הטופס עדיין בטיוטה'],
  ])('answers a draft link for %s with a non-indexable 404 and no subdomain redirect', async (_who, data, notPublished, title) => {
    const performRedirect = vi.fn(() => Promise.resolve())
    const page = await renderForm(null, { statusCode: 404, data }, { performRedirect })
    expect(page.status).toBe(404)
    expect(page.notFound).toBe(true)
    expect(page.unavailable).toBe(false)
    expect(page.notPublished).toEqual(notPublished)
    expect(page.seo.title).toBe(title)
    expect(page.seo.canonical).toBe(false)
    expect(page.seo.robots).toBe('noindex, nofollow')
    expect(performRedirect).not.toHaveBeenCalled()
  })

  it('still offers a genuinely missing form to the subdomain redirect', async () => {
    const performRedirect = vi.fn(() => Promise.resolve())
    const page = await renderForm(null, { statusCode: 404, data: { message: 'Form not found.' } }, { performRedirect })
    expect(page.status).toBe(404)
    expect(page.notPublished).toBeNull()
    expect(performRedirect).toHaveBeenCalledOnce()
  })

  it.each([null, undefined, {}])('does not convert malformed success data into an indexable soft 404: %j', async (data) => {
    const page = await renderForm(data)
    expect(page.status).toBe(503)
    expect(page.unavailable).toBe(true)
    expect(page.seo.canonical).toBe(false)
  })
})
