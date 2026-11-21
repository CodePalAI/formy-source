import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { describe, expect, it } from 'vitest'

import integrationMetaHe from '../../data/integrations/meta.he.js'
import { getIntegrationFaqs } from '../../data/seo/integration-faqs.js'
import { stripBidiMarks } from '../../lib/bidi.js'

// The coordinator's rulings of 20 Nov 2026 (12:11, 12:25 and 18:04): the bidi marks that keep Latin runs in order on
// screen never reach text a machine reads. These pages build their FAQPage from answers that carry such marks, so
// each one strips them on the way into the JSON-LD. The page's own setup runs here with its composables stubbed, and
// every ld+json block it hands to useHead is checked (the pattern of form-analytics-jsonld.test.ts).
const clientRoot = resolve(__dirname, '../..')
const MARKS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/

type Dependencies = Record<string, unknown>

// The page's own imports, loaded for real; a component only renders in the template, so it is stubbed.
async function importsOf(content: string): Promise<Dependencies> {
  const dependencies: Dependencies = {}
  for (const [, spec, from] of content.matchAll(/^import\s+([\s\S]*?)\s+from\s+'([^']+)'\s*$/gm)) {
    const named = /\{([\s\S]*?)\}/.exec(spec)
    const fallback = spec.replace(/\{[\s\S]*?\}/, '').replace(/,/g, '').trim()
    if (from.endsWith('.vue')) {
      if (fallback) dependencies[fallback] = {}
      continue
    }
    const module = await import(/* @vite-ignore */ from.replace(/^~\//, `${clientRoot}/`))
    if (fallback) dependencies[fallback] = module.default
    for (const part of (named?.[1] ?? '').split(',').map(item => item.trim()).filter(Boolean)) {
      const [original, alias] = part.split(/\s+as\s+/)
      dependencies[(alias ?? original).trim()] = module[original.trim()]
    }
  }
  return dependencies
}

async function ldJsonBlocks(file: string, composables: Dependencies) {
  const { descriptor } = parse(readFileSync(resolve(clientRoot, file), 'utf8'))
  const content = descriptor.scriptSetup!.content
  const head: Array<Record<string, any>> = []
  const dependencies: Dependencies = {
    ...(await importsOf(content)),
    computed: Vue.computed,
    ref: Vue.ref,
    definePageMeta: () => {},
    defineRouteRules: () => {},
    useRuntimeConfig: () => ({ public: { appName: 'Formy', appUrl: 'https://formy.co.il' } }),
    usePublicAssetUrl: () => (path: string) => path,
    useOpnSeoMeta: () => {},
    useHead: (value: Record<string, any>) => { head.push(value) },
    ...composables,
  }
  const body = content
    .replace(/^import\s[\s\S]*?\sfrom\s+'[^']+'\s*$/gm, '')
    .replace(/import\.meta\.(?:server|client)/g, 'false')
  expect(body).not.toMatch(/^import\s/m)
  new Function('dependencies', `
    const { ${Object.keys(dependencies).join(', ')} } = dependencies
    ${body}
  `)(dependencies)
  return head
    .flatMap(input => Vue.unref(input.script) ?? [])
    .filter((script: Record<string, any>) => script.type === 'application/ld+json')
    .map((script: Record<string, any>) => ({ key: String(script.key), json: String(Vue.unref(script.innerHTML)) }))
}

const featurePage = {
  useCurrentActor: () => ({ isAuthenticated: Vue.ref(false), isLocalActorMode: Vue.ref(false) }),
  useFeatureFlag: () => false,
  useMarketingCtaAuth: () => Vue.computed(() => false),
}

function expectNoMarks(blocks: Array<{ key: string, json: string }>, faqKey: string) {
  expect(blocks.map(block => block.key)).toContain(faqKey)
  for (const block of blocks) {
    expect(() => JSON.parse(block.json), block.key).not.toThrow()
    expect(block.json, block.key).not.toMatch(MARKS)
  }
}

describe('stripBidiMarks', () => {
  it('removes every bidi mark and control, and nothing else', () => {
    expect(stripBidiMarks('Zapier,\u200F Make,\u200F n8n')).toBe('Zapier, Make, n8n')
    expect(stripBidiMarks('https://hooks.slack.com/\u200E')).toBe('https://hooks.slack.com/')
    expect(stripBidiMarks('\u2068x\u2069 \u202Ay\u202C')).toBe('x y')
    expect(stripBidiMarks('בלי Make.\u200F מה')).toBe('בלי Make. מה')
    expect(stripBidiMarks(null)).toBe('')
  })
})

describe('FAQPage structured data carries no bidi marks', () => {
  it('/features/slack-integration', async () => {
    expectNoMarks(await ldJsonBlocks('pages/features/slack-integration.vue', featurePage), 'sl-faq-jsonld')
  })

  it('/features/zapier-make-integration', async () => {
    const blocks = await ldJsonBlocks('pages/features/zapier-make-integration.vue', featurePage)
    expectNoMarks(blocks, blocks.find(block => block.json.includes('"FAQPage"'))?.key ?? 'faq')
  })

  // Every guide that has an FAQPage, the Make guide among them.
  const guides = Object.keys(integrationMetaHe).filter(slug => getIntegrationFaqs(slug).length)
  it.each(guides)('/integrations/%s', async (slug) => {
    const blocks = await ldJsonBlocks('pages/integrations/[slug].vue', {
      useRoute: () => ({ params: { slug }, path: `/integrations/${slug}` }),
      useAppDirection: () => ({ direction: Vue.ref('rtl'), isRtl: Vue.ref(true) }),
      useRequestEvent: () => undefined,
      setResponseStatus: () => {},
    })
    expectNoMarks(blocks, 'integration-faq-jsonld')
  })

  it('includes the Make guide, whose answers carry a mark', () => {
    expect(guides).toContain('how-to-connect-your-form-with-make')
    expect(getIntegrationFaqs('how-to-connect-your-form-with-make').some(faq => MARKS.test(faq.answer))).toBe(true)
  })
})
