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
import { solutionPages } from '../../data/seo/solution-pages.js'
import * as pageData from '../../data/seo/repeatable-items.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { INDEXABLE_STATIC_MARKETING_PATHS, PUBLISHED_INTEGRATION_SLUGS } from '../../lib/seo/indexability-contract.js'
import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'
import { CaptureSources, captureSourcesHtml } from '../support/capture-sources'

/*
 * /features/repeatable-items is the page assistants are meant to cite when
 * asked whether Formy has item lists and one Google Sheets row per item. Every
 * answer they gave before it existed was wrong, so every fact it states is
 * pinned here to the code that makes it true: the limits to RepeaterSchema, the
 * plan to the plan matrix and plans.php, every quoted label to the Hebrew the
 * interface renders. The page's structured data must also mirror what it shows.
 */

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')
const lookup = (key: string) => key.split('.').reduce<any>((node, part) => node?.[part], he)

const {
  BLOCK_TITLE,
  DEMO_FORM,
  SCREENSHOTS,
  SCREENSHOTS_CAPTURED_AT,
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  EXAMPLE_RESPONSE,
  EXAMPLE_SHEET,
  FAQ_ITEMS,
  ITEM_FIELD_TYPES,
  ITEM_LIST_LIMITS,
  ITEM_LIST_PLAN_FEATURE,
  ITEM_LIST_TIERS,
  PAGE,
  PLAN_ROWS,
  RELATED_LINKS,
  REPEATABLE_ITEMS_CAPABILITIES,
  REPEATABLE_ITEMS_PATH,
  REPEATABLE_ITEMS_MODIFIED_AT,
  REPEATABLE_ITEMS_PUBLISHED_AT,
  REPEATABLE_ITEMS_VERIFIED_AT,
  SECTION_NAV,
  SETUP_STEPS,
  SHEETS_LEADING_HEADERS,
  TEMPLATE_CANDIDATES,
  UI_LABELS,
} = pageData

const pageSource = readFileSync(resolve(clientRoot, 'pages/features/repeatable-items.vue'), 'utf8')
const descriptor = parse(pageSource).descriptor
const repeaterSchema = read('api/app/Service/Forms/RepeaterSchema.php')
const schemaConstant = (name: string) => Number(repeaterSchema.match(new RegExp(`const ${name} = (\\d+);`))![1])

/** Every string the data module exports, however deep. */
const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}
const pageStrings = strings(Object.values(pageData))

describe('repeatable items page: facts pinned to the product', () => {
  it('states the limits RepeaterSchema enforces', () => {
    expect(ITEM_LIST_LIMITS).toEqual({
      fieldsPerItem: schemaConstant('MAX_CHILD_FIELDS'),
      itemsCeiling: schemaConstant('ENTRIES_CEILING'),
      defaultMaxItems: schemaConstant('DEFAULT_MAX_ENTRIES'),
      cellsPerResponse: schemaConstant('MAX_CELLS_PER_SUBMISSION'),
      bytesPerResponse: schemaConstant('MAX_BYTES_PER_SUBMISSION'),
    })
    // The page writes the byte budget as 1MB.
    expect(ITEM_LIST_LIMITS.bytesPerResponse).toBe(1024 * 1024)
  })

  it('lists exactly the item field types RepeaterSchema allows, with the editor labels', () => {
    const allowed = [...repeaterSchema.match(/ALLOWED_CHILD_TYPES = \[([\s\S]*?)\];/)![1].matchAll(/'([a-z_]+)'/g)].map((match) => match[1])

    expect(ITEM_FIELD_TYPES.map((field: { type: string }) => field.type)).toEqual(allowed)
    for (const field of ITEM_FIELD_TYPES) {
      expect(field.label, field.type).toBe(lookup(`editor.field_options.repeater.child_types.${field.type}`))
    }
  })

  it('gates the block on the plan feature, from Basic, as the plan matrix and plans.php do', () => {
    const tiers = FALLBACK_PLAN_MATRIX.tier_order
    const included = tiers.filter((tier: string) => FALLBACK_PLAN_MATRIX.tiers[tier].features[ITEM_LIST_PLAN_FEATURE])

    expect(ITEM_LIST_PLAN_FEATURE).toBe('repeatable_groups')
    expect(included).toEqual(['basic', 'pro', 'enterprise'])
    expect(ITEM_LIST_TIERS).toEqual(included)
    expect([...read('api/config/plans.php').matchAll(/'repeatable_groups' => (true|false)/g)].map((match) => match[1]))
      .toEqual(tiers.map((tier: string) => String(included.includes(tier))))
    expect(read('client/lib/plan/feature-gates.js')).toContain("repeatable_groups: 'basic'")
    expect(PLAN_ROWS.map((row: { tier: string, included: boolean }) => [row.tier, row.included]))
      .toEqual(tiers.map((tier: string) => [tier, included.includes(tier)]))
  })

  it('quotes the prices the plan matrix holds', () => {
    for (const row of PLAN_ROWS) {
      const { monthly, yearly } = FALLBACK_PLAN_MATRIX.tiers[row.tier].price
      if (monthly) expect(row.price, row.tier).toBe(`₪${monthly} לחודש, או ₪${yearly} לחודש בחיוב שנתי`)
    }
    expect(PLAN_ROWS.find((row: { tier: string }) => row.tier === 'enterprise').price).toBe('לפי הצעת מחיר')
  })

  it('describes the block the editor offers', () => {
    const block = (blocksTypes as Record<string, any>).repeater

    expect(block.title).toBe(BLOCK_TITLE)
    expect(block.required_feature).toBe(ITEM_LIST_PLAN_FEATURE)
    expect(block.default_values.add_label).toBe(UI_LABELS['forms.repeaterInput.add'])
    expect(block.default_values.entry_label).toBe(UI_LABELS['forms.repeaterInput.entry'])
    expect(block.default_values.max_entries).toBe(ITEM_LIST_LIMITS.defaultMaxItems)
    expect(block.available_in).toEqual(['classic', 'focused'])
  })

  it('carries the plan gate in the capability manifest the assistant answers from', () => {
    const entry = capabilities.find((capability: { id: string }) => capability.id === 'repeatable-group')

    expect(entry.gates.map((gate: { feature?: string }) => gate.feature)).toEqual([ITEM_LIST_PLAN_FEATURE])
    expect(entry.docs).toBe('features/repeatable-groups')
    for (const id of REPEATABLE_ITEMS_CAPABILITIES) {
      expect(capabilities.some((capability: { id: string }) => capability.id === id), id).toBe(true)
    }
  })

  it('names the Sheets columns and the response reference the connection writes', () => {
    const messages = read('api/resources/lang/he/messages.php')
    expect(messages).toContain(`'submitted_at_column' => '${SHEETS_LEADING_HEADERS[0]}'`)
    expect(messages).toContain(`'response_ref_column' => '${SHEETS_LEADING_HEADERS[1]}'`)
    expect(messages).toContain(`'item_number_column' => '${SHEETS_LEADING_HEADERS[2]}'`)
    expect(read('api/app/Models/Integration/SheetsSubmissionDelivery.php')).toContain("return 'R-' . $submissionId;")
    expect(EXAMPLE_RESPONSE.responseRef).toMatch(/^R-\d+$/)
    // The default list header is "<list>: <field>" (SpreadsheetManager::childColumns).
    expect(read('api/app/Integrations/Google/Sheets/SpreadsheetManager.php')).toContain("$groupName . ': ' . $childName")
    expect(EXAMPLE_SHEET.rows).toHaveLength(EXAMPLE_RESPONSE.items.length)
    for (const row of EXAMPLE_SHEET.rows) expect(row).toHaveLength(EXAMPLE_SHEET.headers.length)
  })
})

describe('repeatable items page: the interface it quotes', () => {
  it('quotes every interface label exactly as he.json renders it', () => {
    for (const [key, label] of Object.entries(UI_LABELS)) {
      expect(label, key).toBe(lookup(key))
    }
  })

  it('quotes nothing in ״…״ that is neither an interface label nor a marked example', () => {
    const known = new Set<string>([
      ...Object.values(UI_LABELS) as string[],
      BLOCK_TITLE,
      ...SHEETS_LEADING_HEADERS,
      // Examples of text an owner types, and of how a header or a line reads.
      'אורח 1', 'אורח 2', 'אורח 3', 'הוספת משתתף', 'משתתף', 'משתתפים: שם מלא', 'שם השדה: ערך',
      // The screenshots' demo form, named in their alt text.
      DEMO_FORM.title, DEMO_FORM.addLabel, DEMO_FORM.submit,
    ])
    // "סה״כ" spells its abbreviation with the same gershayim the page quotes with.
    const unquote = (value: string) => value.replaceAll('סה״כ', 'סה"כ')
    const templateText = descriptor.template!.content
    const quoted = [...pageStrings, templateText]
      .flatMap((text) => [...unquote(text).matchAll(/״([^״]+)״/g)].map((match) => match[1]))
    const knownUnquoted = new Set([...known].map(unquote))

    expect(quoted.length).toBeGreaterThan(30)
    expect(quoted.filter((label) => !knownUnquoted.has(label))).toEqual([])
  })

  it('prints plain text, never escaped entities', () => {
    expect(pageStrings.filter((text) => /&(?:[a-z]+|#\d+);/i.test(text))).toEqual([])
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
    'quickFacts', 'sectionNav', 'whatParagraphs', 'exampleResponse', 'exampleSheet', 'setupSteps', 'setupNotes',
    'sheetsIntro', 'sheetsPoints', 'outputRows', 'planRows', 'limitRows', 'downgradeNote', 'examples',
    'templatesIntro', 'templateCandidates', 'notSupported', 'comparisonRows', 'comparisonNote', 'faqItems',
    'relatedLinks', 'plansPhrase', 'screenshots', 'canonicalUrl',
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
  // The owner-review line (OwnerReviewNote.vue) is checked by owner-reviews.test.ts;
  // it shows nothing until data/seo/owner-reviews.js lists the page.
  app.component('OwnerReviewNote', { render: () => null })
  app.component('CaptureSources', CaptureSources)
  const html = await renderToString(app)
  expect(warnings).toEqual([])
  return { ...result, html }
}

const decode = (value: string) => value
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const markup = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '')
const text = (html: string) => decode(markup(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '))

describe('repeatable items page: what it renders', () => {
  it('opens with one h1 and the answer, and says what it is, from which plan, as of when', async () => {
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
    expect(PAGE.statement).toContain(`עד ${ITEM_LIST_LIMITS.fieldsPerItem} שדות`)
    expect(html).toContain(`datetime="${REPEATABLE_ITEMS_VERIFIED_AT}"`)
    for (const item of SECTION_NAV) expect(html, item.id).toContain(`id="${item.id}"`)
  })

  it('keeps the title, description and canonical within budget and on one URL', async () => {
    const { page, metadata } = await renderPage()

    expect(Vue.unref(metadata.title)).toBe(`${PAGE.title} | Formy`)
    expect(Vue.unref(metadata.title).length).toBeLessThanOrEqual(65)
    expect(PAGE.description.length).toBeLessThanOrEqual(160)
    expect(PAGE.description).toContain('Basic')
    expect(page.canonicalUrl.value).toBe(`https://formy.test${REPEATABLE_ITEMS_PATH}`)
    expect(metadata.canonical.value).toBe(page.canonicalUrl.value)
    expect(INDEXABLE_STATIC_MARKETING_PATHS).toContain(REPEATABLE_ITEMS_PATH)
  })

  it('renders the setup steps as an ordered list that the HowTo mirrors', async () => {
    const { html, schema } = await renderPage()
    const visible = text(html)
    const howTo = schema('HowTo')

    expect(markup(html)).toMatch(/<ol[^>]*>\s*<li[^>]+id="howto-step-1"/)
    expect(howTo['@id']).toBe(`https://formy.test${REPEATABLE_ITEMS_PATH}#howto`)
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

  it('dates the WebPage as the page dates itself, and names its author', async () => {
    const { html, schema } = await renderPage()
    const webPage = schema('WebPage')
    const authorLive = INDEXABLE_STATIC_MARKETING_PATHS.includes(TOMER_GAL.path)

    expect(webPage.dateModified).toBe(REPEATABLE_ITEMS_MODIFIED_AT)
    expect(webPage.datePublished).toBe(REPEATABLE_ITEMS_PUBLISHED_AT)
    expect(webPage.dateModified >= webPage.datePublished).toBe(true)
    expect(webPage.dateModified >= REPEATABLE_ITEMS_VERIFIED_AT).toBe(true)
    expect(webPage.inLanguage).toBe('he-IL')
    expect(webPage.author).toMatchObject({ '@type': 'Person', name: 'תומר גל', alternateName: 'Tomer Gal', jobTitle: 'Co-founder and CTO' })
    expect(webPage.publisher).toEqual({ '@id': 'https://formy.test/#organization' })
    // The author page is linked, in the byline and the Person, only while it is
    // live; then the Person is the site's shared node for him (data/authors.js).
    expect(Boolean(webPage.author.url)).toBe(authorLive)
    expect(html.includes(`href="${TOMER_GAL.path}"`)).toBe(authorLive)
    if (authorLive) expect(webPage.author).toEqual(authorPersonJsonLd(TOMER_GAL, 'https://formy.test', { image: 'avatar' }))
    // The name is a link, so the text reads "מאת <name> , <role>" once tags are stripped.
    expect(text(html)).toMatch(new RegExp(`מאת ${TOMER_GAL.name}\\s*,\\s*${TOMER_GAL.role}`))
    expect(JSON.stringify([webPage, schema('HowTo'), schema('FAQPage')])).not.toMatch(/speakable|aggregateRating|"review"/)
  })

  it.each([
    [{}, 'register'],
    [{ localActor: true }, 'forms-create'],
    [{ selfHosted: true }, 'login'],
    [{ selfHosted: true, publicRegistration: true }, 'register'],
  ])('sends the CTA into the real flow with an allowlisted ref for %j', async (options, routeName) => {
    const { page } = await pageSetup(options)

    expect(page.primaryCta.value.to).toEqual({ name: routeName, query: { ref: 'features_repeatable_items' } })
    expect(page.finalCta.value.to).toEqual({ name: routeName, query: { ref: 'features_repeatable_items_final' } })
  })

  it('links only to pages that exist', async () => {
    const { html } = await renderPage()
    const solutions = new Set(solutionPages.map((page: { slug: string }) => `/solutions/${page.slug}`))
    const internal = [...html.matchAll(/href="(\/[^"#?]*)/g)].map((match) => match[1])
    const resolves = (path: string) => {
      // The CTA enters the product: registration, login or a new form.
      if (['/', '/editorial-policy', '/register', '/login', '/forms/create'].includes(path)) return true
      if (INDEXABLE_STATIC_MARKETING_PATHS.includes(path) || solutions.has(path)) return true
      const integration = path.match(/^\/integrations\/([a-z0-9-]+)$/)
      if (integration) return PUBLISHED_INTEGRATION_SLUGS.includes(integration[1])
      const template = path.match(/^\/templates\/([a-z0-9-]+)$/)
      if (template) return Boolean(readFileSync(resolve(clientRoot, `data/templates/content/${template[1]}.json`), 'utf8'))
      return false
    }

    expect(internal.length).toBeGreaterThan(15)
    expect(internal.filter((path) => !resolves(path))).toEqual([])
    expect(internal.some((path) => path.includes('ref='))).toBe(false)
    for (const link of [...RELATED_LINKS, ...TEMPLATE_CANDIDATES]) expect(html).toContain(`href="${link.to}"`)
  })

  it('cites every competitor fact to the vendor\'s own page, with the date it was read', async () => {
    const { html } = await renderPage()
    const domains: Record<string, string> = {
      'Google Forms': 'support.google.com',
      'Jotform': 'www.jotform.com',
      'Cognito Forms': 'www.cognitoforms.com',
      // 2026-11-20 (lane H, H1c): the WPForms and WS Form rows left; their terms bar the use (docs/competitive/hosts.md).
    }

    expect(COMPARISON_READ_AT).toBe(REPEATABLE_ITEMS_VERIFIED_AT)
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
        expect(new URL(source.url).host, row.tool).toBe(domains[row.tool])
        expect(html).toContain(`href="${source.url}"`)
      }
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

describe('repeatable items page: real screenshots', () => {
  const shots = Object.entries(SCREENSHOTS) as Array<[string, Record<string, any>]>

  it('ships each screenshot as WebP and JPEG, at the size it declares, without metadata', () => {
    expect(shots.map(([key]) => key)).toEqual(['editor', 'respondent', 'exportRows'])
    expect(SCREENSHOTS_CAPTURED_AT).toBe(REPEATABLE_ITEMS_VERIFIED_AT)
    for (const [key, shot] of shots) {
      expect(shot.webp, key).toMatch(/^\/img\/product\/repeatable-items-[a-z-]+-he\.webp$/)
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

  it('renders each one as a sized <picture> with its alt text and caption, the editor as the visible hero', async () => {
    const { html, schema } = await renderPage()
    const decoded = decode(markup(html))
    // How wide the page shows each capture: the editor across the hero's
    // max-w-7xl, the phone view at most 320 CSS pixels, the export in a
    // max-w-md figure.
    const sizes: Record<string, string> = {
      editor: '(min-width: 1360px) 1280px, (min-width: 640px) calc(100vw - 3rem), calc(100vw - 2.5rem)',
      respondent: '(min-width: 360px) 320px, calc(100vw - 2.5rem)',
      exportRows: '(min-width: 488px) 448px, calc(100vw - 2.5rem)',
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
    const hero = decoded.indexOf(`src="${SCREENSHOTS.editor.jpg}"`)
    expect(hero).toBeGreaterThan(decoded.indexOf('<h1'))
    expect(hero).toBeLessThan(decoded.indexOf('aria-label="ניווט פנים-עמוד"'))
    expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS.editor.jpg}"[^>]*>`))![0]).toContain('loading="eager"')
    expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS.editor.jpg}"[^>]*>`))![0]).toContain('fetchpriority="high"')
    expect(decoded.match(/fetchpriority="high"/g)).toHaveLength(1)
    for (const key of ['respondent', 'exportRows']) {
      expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS[key].jpg}"[^>]*>`))![0], key).toContain('loading="lazy"')
    }

    expect(schema('WebPage').primaryImageOfPage).toEqual({
      '@type': 'ImageObject',
      url: `https://formy.test${SCREENSHOTS.editor.jpg}`,
      width: SCREENSHOTS.editor.width,
      height: SCREENSHOTS.editor.height,
      caption: SCREENSHOTS.editor.caption,
    })
  })
})

describe('repeatable items page: registered and linked from the site', () => {
  it('has an HTML sitemap label and an llms.txt line', () => {
    expect(read('client/pages/sitemap.vue')).toContain(`'${REPEATABLE_ITEMS_PATH}':`)
    expect(read('client/public/llms.txt')).toContain(`https://formy.co.il${REPEATABLE_ITEMS_PATH}`)
  })

  it('is linked in context from the Sheets page, the Sheets guide, a solution and three templates', () => {
    const link = `to="${REPEATABLE_ITEMS_PATH}"`
    const registration = solutionPages.find((page: { slug: string }) => page.slug === 'registration-form-builder')

    expect(read('client/pages/features/google-sheets-integration.vue')).toContain(link)
    expect(read('client/components/pages/integrations/GoogleSheetsIntegrationBody.vue')).toContain(link)
    expect(registration.relatedFeatureLinks.map((item: { to: string }) => item.to)).toContain(REPEATABLE_ITEMS_PATH)
    for (const slug of ['purchase-order-form-template', 'expense-reimbursement-form-template', 'graduation-rsvp-guest-registration-template']) {
      const content = JSON.parse(read(`client/data/templates/content/${slug}.json`))
      expect(content.he.description, slug).toContain(`<a href="${REPEATABLE_ITEMS_PATH}">`)
    }
  })

  it('no longer tells readers the purchase order is not a repeating-rows table', () => {
    const content = JSON.parse(read('client/data/templates/content/purchase-order-form-template.json'))
    expect(content.he.description).not.toContain('טבלת שורות חוזרות')
  })
})
