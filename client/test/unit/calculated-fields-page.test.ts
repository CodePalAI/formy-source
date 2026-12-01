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
import * as pageData from '../../data/seo/calculated-fields.js'
import { comparisonPages } from '../../data/seo/comparison-pages.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { evaluateArithmeticExpression, FORMULA_FUNCTIONS as ENGINE_FUNCTIONS } from '../../lib/forms/computed/evaluateExpression.js'
import { datePart } from '../../lib/forms/computed/dateParts.js'
import { MAX_COMPUTED_FIELDS, MAX_FORMULA_LENGTH } from '../../lib/forms/computed/timeDifference.js'
import { INDEXABLE_STATIC_MARKETING_PATHS, PUBLISHED_INTEGRATION_SLUGS } from '../../lib/seo/indexability-contract.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'
import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'
import { CaptureSources, captureSourcesHtml } from '../support/capture-sources'

/*
 * /features/calculated-fields is the page assistants are meant to cite when
 * asked whether Formy can calculate inside a form. Before it existed, one
 * answered that Formy has no calculated field and another invented a variables
 * screen and an IF function. So every fact it states is pinned here to the
 * code that makes it true: the caps to ComputedFieldResolver, the function
 * list to both evaluators, every example result to Formy's own evaluator, the
 * template formulas to the template files, every quoted label to the Hebrew
 * the interface renders. Its structured data must also mirror what it shows.
 */

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')
const lookup = (key: string) => key.split('.').reduce<any>((node, part) => node?.[part], he)

const {
  ADD_SCORED_LABEL,
  BLOCK_TITLE,
  CALCULATED_FIELD_LIMITS,
  CALCULATED_FIELDS_CAPABILITIES,
  CALCULATED_FIELDS_PATH,
  CALCULATED_FIELDS_MODIFIED_AT,
  CALCULATED_FIELDS_PUBLISHED_AT,
  CALCULATED_FIELDS_SWITCH,
  CALCULATED_FIELDS_VERIFIED_AT,
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  DEMO_FORM,
  FAQ_ITEMS,
  FORMULA_FUNCTIONS,
  FORMULA_OPERATORS,
  FREE_FIELDS_PER_FORM,
  ORDER_EXAMPLE,
  PAGE,
  PLAN_ROWS,
  RELATED_LINKS,
  SCREENSHOTS,
  SCREENSHOTS_CAPTURED_AT,
  SECTION_NAV,
  SETUP_STEPS,
  TEMPLATE_EXAMPLES,
  UI_LABELS,
  VALUE_TOKEN,
  VAT_RATE_PERCENT,
  VAT_RECIPES,
  VAT_SOURCES,
  VAT_SOURCES_READ_AT,
  EXEMPT_DEALER_SOURCE,
} = pageData

const pageSource = readFileSync(resolve(clientRoot, 'pages/features/calculated-fields.vue'), 'utf8')
const descriptor = parse(pageSource).descriptor
const resolver = read('api/app/Service/Forms/Computed/ComputedFieldResolver.php')
const evaluator = read('api/app/Service/Forms/Computed/ArithmeticExpressionEvaluator.php')
const phpConstant = (source: string, name: string) => Number(source.match(new RegExp(`const ${name} = (\\d+);`))![1])

/** Every string the data module exports, however deep. */
const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}
const pageStrings = strings(Object.values(pageData))

/** A formula the page writes with field names, with each name given a number. */
const evaluateNamed = (formula: string, inputs: Record<string, number>) => evaluateArithmeticExpression(
  formula.replace(/\{([^{}]+)\}/g, (_match, name: string) => {
    if (!(name in inputs)) throw new Error(`No input for ${name} in ${formula}`)
    return `(${inputs[name]})`
  }),
)

/** The template's fields as the page reads them, whatever kind of content file it is. */
const templateFields = (slug: string) => {
  const content = JSON.parse(read(`client/data/templates/content/${slug}.json`))
  const structures = [content.template, content.he, content.fallback].filter(Boolean).map((record) => record.structure).filter(Boolean)
  expect(structures.length, slug).toBeGreaterThan(0)
  return structures.map((structure) => structure.properties as Array<Record<string, any>>)
}

describe('calculated fields page: facts pinned to the product', () => {
  it('states the caps the resolver and the evaluator enforce, on both sides', () => {
    expect(CALCULATED_FIELD_LIMITS).toEqual({
      fieldsPerForm: phpConstant(resolver, 'MAX_COMPUTED_FIELDS'),
      formulaLength: phpConstant(resolver, 'MAX_FORMULA_LENGTH'),
      dependencyDepth: phpConstant(resolver, 'MAX_DEPENDENCY_DEPTH'),
      roundDecimals: phpConstant(evaluator, 'MAX_ROUND_PRECISION'),
    })
    expect(MAX_COMPUTED_FIELDS).toBe(CALCULATED_FIELD_LIMITS.fieldsPerForm)
    expect(MAX_FORMULA_LENGTH).toBe(CALCULATED_FIELD_LIMITS.formulaLength)
  })

  it('lists exactly the nine functions both evaluators accept', () => {
    const php = [...evaluator.match(/public const FUNCTIONS = \[([\s\S]*?)\];/)![1].matchAll(/'([A-Z]+)' =>/g)].map((match) => match[1])
    const listed = FORMULA_FUNCTIONS.map((fn: { name: string }) => fn.name)

    expect([...listed].sort()).toEqual([...php].sort())
    expect([...listed].sort()).toEqual(Object.keys(ENGINE_FUNCTIONS).sort())
    expect(listed).toHaveLength(9)
    expect(PAGE.statement).toContain('תשע פונקציות')
    // The UI's own help names the same arithmetic set.
    for (const name of ['ABS', 'CEIL', 'FLOOR', 'ROUND', 'MIN', 'MAX']) {
      expect(lookup('editor.field_options.computed.formula_help'), name).toContain(name)
    }
  })

  it('gets every operator and function example from Formy\'s own evaluator', () => {
    for (const operator of FORMULA_OPERATORS) {
      expect(evaluateArithmeticExpression(operator.example), operator.example).toBe(operator.result)
    }
    for (const fn of FORMULA_FUNCTIONS) {
      const result = fn.date ? datePart(fn.date, fn.part) : evaluateArithmeticExpression(fn.example)
      expect(result, fn.name).toBe(fn.result)
      if (!fn.date) expect(fn.example.startsWith(`${fn.name}(`), fn.name).toBe(true)
    }
    // The FAQ's rounding recipe, to the nearest half, and the VAT note's
    // unrounded example, whose tail is the reason to ROUND.
    expect(evaluateArithmeticExpression('ROUND(3.3 * 2) / 2')).toBe(3.5)
    expect(FAQ_ITEMS.some((item: { answer: string }) => item.answer.includes('\u2066ROUND({שעות} * 2) / 2\u2069 הופך 3.3 ל-3.5'))).toBe(true)
    expect(evaluateArithmeticExpression('1844.44 * 0.18')).toBe(331.9992)
    // Division by zero and an IF are rejected rather than guessed at.
    expect(evaluateArithmeticExpression('100 / 0')).toBeNull()
    expect(evaluateArithmeticExpression('IF(1, 2, 3)')).toBeNull()
    expect(evaluateArithmeticExpression('100 * 18%')).toBeNull()
  })

  it('seals every formula an FAQ answer writes inside Hebrew prose in an LTR isolate', () => {
    // An answer renders as plain RTL text (and as the FAQPage answer), so a
    // formula there, with its Hebrew field names, is reordered by the bidi
    // algorithm unless an LRI…PDI pair holds it together, the way the
    // editor's own formula help does. Tables render formulas in <code dir="ltr">.
    for (const { question, answer } of FAQ_ITEMS as Array<{ question: string, answer: string }>) {
      const outsideIsolates = answer.replace(/\u2066[^\u2066-\u2069]*\u2069/g, '')
      expect(outsideIsolates, question).not.toMatch(/[A-Z]{2,}\(|\{[^{}]+\}/)
    }
  })

  it('works the order example out with the evaluator, row by row', () => {
    const values: Record<string, number> = {}
    for (const row of ORDER_EXAMPLE.rows) {
      if (row.formula) expect(evaluateNamed(row.formula, values), row.field).toBe(row.value)
      values[row.field] = row.value
    }
    const total = ORDER_EXAMPLE.rows[ORDER_EXAMPLE.rows.length - 1]
    expect(total.shown).toBe(`סה״כ לתשלום: ${total.value} ₪`)
    expect(lookup('editor.field_options.computed.template_placeholder_number')).toContain('{\'{\'}value{\'}\'}')
    expect(VALUE_TOKEN).toBe('{value}')
  })

  it('works every VAT recipe out with the evaluator, at the official rate', () => {
    for (const recipe of VAT_RECIPES) {
      expect(evaluateNamed(recipe.formula, recipe.inputs), recipe.goal).toBe(recipe.result)
    }
    expect(VAT_RATE_PERCENT).toBe(18)
    // The rate comes from the Israel Tax Authority's own pages, never a third party.
    for (const source of [...VAT_SOURCES, EXEMPT_DEALER_SOURCE]) {
      expect(new URL(source.url).host, source.title).toBe('www.gov.il')
      expect(source.publisher).toBe('רשות המסים בישראל')
      expect(source.updated).toMatch(/^\d{2}\.\d{2}\.\d{4}$/)
    }
    expect(VAT_SOURCES_READ_AT).toBe(CALCULATED_FIELDS_VERIFIED_AT)
    // The quote template offers the same rate as a scored option.
    const [quote] = templateFields('price-quote-form-template')
    const rate = quote.find((field) => field.id === 'pq-vat-rate')!
    expect(rate.select.options.map((option: { name: string, score: number }) => [option.name, option.score]))
      .toContainEqual([`${VAT_RATE_PERCENT}%`, VAT_RATE_PERCENT])
  })

  it('quotes the template formulas exactly as the templates store them', () => {
    for (const example of TEMPLATE_EXAMPLES) {
      for (const properties of templateFields(example.slug)) {
        const idByName = Object.fromEntries(properties.map((field) => [field.name, field.id]))
        for (const { field, formula } of example.formulas) {
          const stored = properties.find((property) => property.name === field)
          expect(stored, `${example.slug}: ${field}`).toBeDefined()
          expect(stored!.type).toBe('computed')
          const withIds = formula.replace(/\{([^{}]+)\}/g, (_match, name: string) => {
            expect(idByName[name], `${example.slug}: ${name}`).toBeDefined()
            return `{${idByName[name]}}`
          })
          expect(stored!.formula, `${example.slug}: ${field}`).toBe(withIds)
        }
      }
      for (const item of example.cases) {
        example.formulas.forEach(({ formula }, index) => {
          expect(evaluateNamed(formula, item.inputs), `${example.slug}: ${item.label}`).toBe(item.results[index])
        })
      }
    }
  })

  it('has no plan gate, follows the computed_fields switch, and is on in production', () => {
    expect(read('api/config/plans.php')).not.toMatch(/comput/i)
    expect(read('api/config/formy.php')).toContain("'computed_fields' => (bool) env('FORMY_COMPUTED_FIELDS', false)")
    expect(read('infra/terraform/service_common.tf')).toContain('{ name = "FORMY_COMPUTED_FIELDS", value = "true" }')
    expect(CALCULATED_FIELDS_SWITCH).toBe('computed_fields')
    expect(FREE_FIELDS_PER_FORM).toBe(FALLBACK_PLAN_MATRIX.tiers.free.limits.fields_per_form)
    expect(PLAN_ROWS.map((row: { tier: string }) => row.tier)).toEqual(FALLBACK_PLAN_MATRIX.tier_order)
    // A calculated field is a question like any other for the Free cap.
    expect(read('api/app/Service/Plans/PlanPolicy.php')).toContain("Str::startsWith($type, 'nf-')")
  })

  it('is the capability manifest entry the assistant answers from, and the directory row', () => {
    const entry = capabilities.find((capability: { id: string }) => capability.id === 'calculated-fields')

    expect(CALCULATED_FIELDS_CAPABILITIES).toEqual(['calculated-fields'])
    expect(entry.gates.map((gate: { deployment?: string }) => gate.deployment)).toEqual([CALCULATED_FIELDS_SWITCH])
    expect(entry.docs).toBe('features/computed-variables')
    expect(CAPABILITY_ROWS.find((row: { id: string }) => row.id === 'calculated-fields')).toMatchObject({
      manifest: 'calculated-fields',
      owners: expect.arrayContaining([CALCULATED_FIELDS_PATH]),
    })
  })
})

describe('calculated fields page: the interface it quotes', () => {
  it('quotes every interface label exactly as he.json renders it', () => {
    for (const [key, label] of Object.entries(UI_LABELS)) {
      expect(label, key).toBe(lookup(key))
    }
    expect(lookup('editor.field_options.computed.builder_add_scored')).toBe(`${ADD_SCORED_LABEL} ({count})`)
    expect((blocksTypes as Record<string, any>).computed.title).toBe(BLOCK_TITLE)
  })

  it('quotes nothing in ״…״ that is neither an interface label nor a marked example', () => {
    const known = new Set<string>([
      ...Object.values(UI_LABELS) as string[],
      BLOCK_TITLE,
      ADD_SCORED_LABEL,
      // Text an owner types: a wrapper sentence and the options of a VAT question.
      'סה״כ לתשלום: {value} ₪', 'סה״כ לתשלום: 424.8 ₪', `${VAT_RATE_PERCENT}%`, 'ללא מע״מ (עוסק פטור)',
      // The purchase-order template's own field, quoted from its file.
      'סכום לפי כמות ומחיר',
      // The screenshots' demo form, named in their alt text.
      DEMO_FORM.title, DEMO_FORM.quantity, DEMO_FORM.price, DEMO_FORM.subtotal, DEMO_FORM.submit,
    ])
    // Hebrew abbreviations are written with the same gershayim the page quotes with.
    const unquote = (value: string) => value.replaceAll('סה״כ', 'סה"כ').replaceAll('מע״מ', 'מע"מ')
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
    'page', 'blockLabel', 'primaryCta', 'finalCta', 'author', 'authorPath', 'publicAssetUrl', 'verifiedAt', 'verifiedLabel',
    'comparisonReadAt', 'quickFacts', 'sectionNav', 'whatParagraphs', 'orderExample', 'setupSteps', 'setupNotes',
    'formulaOperators', 'formulaFunctions', 'notInFormulas', 'vatIntro', 'vatSources', 'vatSourcesReadAt',
    'exemptDealerSource', 'vatRecipes', 'vatNotes',
    'templatesIntro', 'templateExamples', 'timeRecipe', 'scoreNote', 'planRows', 'aiNote', 'limitRows',
    'notSupported', 'comparisonRows', 'comparisonNote', 'faqItems', 'relatedLinks', 'recipeExample', 'caseText',
    'screenshots', 'canonicalUrl',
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

describe('calculated fields page: what it renders', () => {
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
    expect(PAGE.statement).toContain(`עד ${CALCULATED_FIELD_LIMITS.fieldsPerForm} שדות מחושבים`)
    expect(PAGE.statement).toContain('אין בה תנאי IF')
    expect(html).toContain(`datetime="${CALCULATED_FIELDS_VERIFIED_AT}"`)
    for (const item of SECTION_NAV) expect(html, item.id).toContain(`id="${item.id}"`)
  })

  it('keeps the title, description and canonical within budget and on one URL', async () => {
    const { page, metadata } = await renderPage()

    expect(Vue.unref(metadata.title)).toBe(`${PAGE.title} | Formy`)
    expect(Vue.unref(metadata.title).length).toBeLessThanOrEqual(65)
    expect(PAGE.description.length).toBeLessThanOrEqual(160)
    expect(PAGE.description).toContain('בכל המסלולים')
    expect(page.canonicalUrl.value).toBe(`https://formy.test${CALCULATED_FIELDS_PATH}`)
    expect(metadata.canonical.value).toBe(page.canonicalUrl.value)
    expect(INDEXABLE_STATIC_MARKETING_PATHS).toContain(CALCULATED_FIELDS_PATH)
  })

  it('renders the setup steps as an ordered list that the HowTo mirrors', async () => {
    const { html, schema } = await renderPage()
    const visible = text(html)
    const howTo = schema('HowTo')

    expect(markup(html)).toMatch(/<ol[^>]*>\s*<li[^>]+id="howto-step-1"/)
    expect(howTo['@id']).toBe(`https://formy.test${CALCULATED_FIELDS_PATH}#howto`)
    expect(howTo.step.map((step: { name: string, text: string }) => [step.name, step.text]))
      .toEqual(SETUP_STEPS.map((step: { name: string, text: string }) => [step.name, step.text]))
    for (const [index, step] of SETUP_STEPS.entries()) {
      expect(html).toContain(`id="howto-step-${index + 1}"`)
      expect(visible).toContain(step.text)
    }
    expect(howTo).not.toHaveProperty('totalTime')
  })

  it('shows every formula, function and VAT recipe in tables', async () => {
    const { html } = await renderPage()
    const visible = text(html)

    for (const fn of FORMULA_FUNCTIONS) expect(visible, fn.name).toContain(fn.signature)
    for (const recipe of VAT_RECIPES) expect(visible, recipe.goal).toContain(recipe.formula)
    for (const example of TEMPLATE_EXAMPLES) {
      for (const formula of example.formulas) expect(visible, example.slug).toContain(formula.formula)
    }
    for (const source of [...VAT_SOURCES, EXEMPT_DEALER_SOURCE]) {
      expect(html).toContain(`href="${source.url.replace('&', '&amp;')}"`)
    }
    expect((markup(html).match(/<table\b/g) || []).length).toBeGreaterThanOrEqual(7)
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

    expect(webPage.dateModified).toBe(CALCULATED_FIELDS_MODIFIED_AT)
    expect(webPage.datePublished).toBe(CALCULATED_FIELDS_PUBLISHED_AT)
    expect(webPage.dateModified >= webPage.datePublished).toBe(true)
    expect(webPage.dateModified >= CALCULATED_FIELDS_VERIFIED_AT).toBe(true)
    expect(webPage.inLanguage).toBe('he-IL')
    expect(webPage.author).toMatchObject({ '@type': 'Person', name: 'תומר גל', alternateName: 'Tomer Gal', jobTitle: 'Co-founder and CTO' })
    expect(webPage.publisher).toEqual({ '@id': 'https://formy.test/#organization' })
    // The author page is linked, in the byline and the Person, only while it is
    // live; then the Person is the site's shared node for him (data/authors.js).
    expect(Boolean(webPage.author.url)).toBe(authorLive)
    expect(html.includes(`href="${TOMER_GAL.path}"`)).toBe(authorLive)
    if (authorLive) expect(webPage.author).toEqual(authorPersonJsonLd(TOMER_GAL, 'https://formy.test', { image: 'avatar' }))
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

    expect(page.primaryCta.value.to).toEqual({ name: routeName, query: { ref: 'features_calculated_fields' } })
    expect(page.finalCta.value.to).toEqual({ name: routeName, query: { ref: 'features_calculated_fields_final' } })
  })

  it('links only to pages that exist', async () => {
    const { html } = await renderPage()
    const internal = [...html.matchAll(/href="(\/[^"#?]*)/g)].map((match) => match[1])
    const resolves = (path: string) => {
      if (['/', '/editorial-policy', '/register', '/login', '/forms/create'].includes(path)) return true
      if (INDEXABLE_STATIC_MARKETING_PATHS.includes(path)) return true
      const integration = path.match(/^\/integrations\/([a-z0-9-]+)$/)
      if (integration) return PUBLISHED_INTEGRATION_SLUGS.includes(integration[1])
      const template = path.match(/^\/templates\/([a-z0-9-]+)$/)
      if (template) return Boolean(read(`client/data/templates/content/${template[1]}.json`))
      const comparison = path.match(/^\/compare\/([a-z0-9-]+)$/)
      if (comparison) return comparisonPages.some((entry: { slug: string }) => entry.slug === comparison[1])
      return false
    }

    expect(internal.length).toBeGreaterThan(15)
    expect(internal.filter((path) => !resolves(path))).toEqual([])
    expect(internal.some((path) => path.includes('ref='))).toBe(false)
    for (const link of [...RELATED_LINKS, ...TEMPLATE_EXAMPLES]) expect(html).toContain(`href="${link.to}"`)
  })

  it('cites every competitor fact to the vendor\'s own page, with the date it was read', async () => {
    const { html } = await renderPage()

    expect(COMPARISON_READ_AT).toBe(CALCULATED_FIELDS_VERIFIED_AT)
    // The other tools' pages were read on 2026-10-16 (H1c decision log, section 4); a later Formy check must not move it.
    expect(COMPARISON_READ_AT).toBe('2026-10-16')
    expect(COMPARISON_ROWS.length).toBeGreaterThanOrEqual(4)
    for (const row of COMPARISON_ROWS) {
      if (row.tool === 'Formy') {
        expect(row.sources).toEqual([])
        expect(row.conditions).toContain('אין IF')
        continue
      }
      expect(row.sources.length, row.tool).toBeGreaterThan(0)
      expect(text(html)).toContain(row.calculation)
      expect(text(html)).toContain(row.plan)
      for (const source of row.sources) {
        expect(new URL(source.url).protocol).toBe('https:')
        expect(new URL(source.url).host.endsWith(row.host), row.tool).toBe(true)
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

describe('calculated fields page: real screenshots', () => {
  const shots = Object.entries(SCREENSHOTS) as Array<[string, Record<string, any>]>
  // How wide the page shows each capture: the editor across the hero's
  // max-w-7xl, the phone view at most 320 CSS pixels.
  const sizes: Record<string, string> = {
    editor: '(min-width: 1360px) 1280px, (min-width: 640px) calc(100vw - 3rem), calc(100vw - 2.5rem)',
    respondent: '(min-width: 360px) 320px, calc(100vw - 2.5rem)',
  }

  it('ships each screenshot as WebP and JPEG, at the size it declares, without metadata', () => {
    expect(shots.map(([key]) => key)).toEqual(['editor', 'respondent'])
    expect(SCREENSHOTS_CAPTURED_AT).toBe(CALCULATED_FIELDS_VERIFIED_AT)
    for (const [key, shot] of shots) {
      expect(shot.webp, key).toMatch(/^\/img\/product\/calculated-fields-[a-z-]+-he\.webp$/)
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
    // The demo the alt text describes is the page's own worked example.
    const total = ORDER_EXAMPLE.rows[ORDER_EXAMPLE.rows.length - 1]
    for (const [key, shot] of shots) expect(shot.alt, key).toContain(total.shown)
  })

  it('renders each one as a sized <picture> with its alt text and caption, the editor as the visible hero', async () => {
    const { html, schema } = await renderPage()
    const decoded = decode(markup(html))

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
    // loaded eagerly; the phone shot waits until it is scrolled to.
    const hero = decoded.indexOf(`src="${SCREENSHOTS.editor.jpg}"`)
    expect(hero).toBeGreaterThan(decoded.indexOf('<h1'))
    expect(hero).toBeLessThan(decoded.indexOf('aria-label="ניווט פנים-עמוד"'))
    expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS.editor.jpg}"[^>]*>`))![0]).toContain('loading="eager"')
    expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS.editor.jpg}"[^>]*>`))![0]).toContain('fetchpriority="high"')
    expect(decoded.match(/fetchpriority="high"/g)).toHaveLength(1)
    expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS.respondent.jpg}"[^>]*>`))![0]).toContain('loading="lazy"')

    expect(schema('WebPage').primaryImageOfPage).toEqual({
      '@type': 'ImageObject',
      url: `https://formy.test${SCREENSHOTS.editor.jpg}`,
      width: SCREENSHOTS.editor.width,
      height: SCREENSHOTS.editor.height,
      caption: SCREENSHOTS.editor.caption,
    })
  })
})

describe('calculated fields page: registered and linked from the site', () => {
  it('has an HTML sitemap label and an llms.txt line', () => {
    expect(read('client/pages/sitemap.vue')).toContain(`'${CALCULATED_FIELDS_PATH}':`)
    expect(read('client/public/llms.txt')).toContain(`https://formy.co.il${CALCULATED_FIELDS_PATH}`)
  })

  it('is linked in context from the quiz, logic and item-list pages, the price quote generator and the purchase order', () => {
    const link = `to="${CALCULATED_FIELDS_PATH}"`

    expect(read('client/pages/features/quiz-builder.vue')).toContain(link)
    expect(read('client/pages/features/conditional-logic.vue')).toContain(link)
    expect(read('client/data/seo/repeatable-items.js')).toContain(CALCULATED_FIELDS_PATH)
    expect(read('client/pages/features/repeatable-items.vue')).toContain(link)
    expect(read('client/pages/tools/price-quote-generator.vue')).toContain(`to: '${CALCULATED_FIELDS_PATH}'`)
    const purchaseOrder = JSON.parse(read('client/data/templates/content/purchase-order-form-template.json'))
    expect(purchaseOrder.he.description).toContain(`<a href="${CALCULATED_FIELDS_PATH}">`)
    const quote = JSON.parse(read('client/data/templates/content/price-quote-form-template.json'))
    expect(quote.template.description).toContain(`<a href="${CALCULATED_FIELDS_PATH}">שדות מחושבים</a>`)
  })

  it('no longer lets a template say its total is only typed by hand', () => {
    const purchaseOrder = JSON.parse(read('client/data/templates/content/purchase-order-form-template.json'))
    const everything = JSON.stringify(purchaseOrder)

    expect(everything).not.toContain('הסכום הכולל מוזן ידנית')
    expect(everything).not.toContain('אין בתבנית חישוב אוטומטי')
    expect(purchaseOrder.he.structure.properties.some((field: { type: string }) => field.type === 'computed')).toBe(true)
  })
})
