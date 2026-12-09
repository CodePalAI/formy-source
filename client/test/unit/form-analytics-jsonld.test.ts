import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { describe, expect, it } from 'vitest'

import { FEATURE_HERO_SCREENSHOTS } from '../../data/seo/feature-hero-screenshots.js'

// The coordinator's rulings of 20 Nov 2026 (12:11, 12:25 and 13:51): the bidi marks that keep Latin runs in order in
// right-to-left text never reach text a machine reads. /features/form-analytics builds its FAQPage straight from
// faqItems, so a mark in an answer would leak into the JSON-LD. The page's own setup runs here with its composables
// stubbed, and every ld+json block it hands to useHead is checked.
const clientRoot = resolve(__dirname, '../..')
const { descriptor } = parse(readFileSync(resolve(clientRoot, 'pages/features/form-analytics.vue'), 'utf8'))
const marks = /[\u200E\u200F]/

function pageSetup() {
  const head: Array<Record<string, any>> = []
  const seo: Array<Record<string, any>> = []
  const dependencies = {
    FEATURE_HERO_SCREENSHOTS,
    computed: Vue.computed,
    definePageMeta: () => {},
    defineRouteRules: () => {},
    useRuntimeConfig: () => ({ public: { appName: 'Formy', appUrl: 'https://formy.co.il' } }),
    useCurrentActor: () => ({ isAuthenticated: Vue.ref(false), isLocalActorMode: Vue.ref(false) }),
    useFeatureFlag: () => false,
    useMarketingCtaAuth: () => Vue.computed(() => false),
    usePublicAssetUrl: () => (path: string) => path,
    useOpnSeoMeta: (value: Record<string, any>) => { seo.push(value) },
    useHead: (value: Record<string, any>) => { head.push(value) },
  }
  const body = descriptor.scriptSetup!.content.replace(/^import\s[\s\S]*?\sfrom\s+'[^']+'\s*$/gm, '')
  expect(body).not.toMatch(/^import\s/m)
  new Function('dependencies', `
    const { ${Object.keys(dependencies).join(', ')} } = dependencies
    ${body}
  `)(dependencies)
  return { head, seo }
}

describe('form analytics page: no bidi marks in machine-read text', () => {
  it('keeps them out of every JSON-LD block', () => {
    const { head } = pageSetup()
    const blocks = head
      .flatMap((input) => input.script || [])
      .filter((script: Record<string, any>) => script.type === 'application/ld+json')
    expect(blocks.map((block: Record<string, any>) => block.key)).toContain('fa-faq-jsonld')
    for (const block of blocks) {
      const json = String(Vue.unref(block.innerHTML))
      expect(() => JSON.parse(json), block.key).not.toThrow()
      expect(json, block.key).not.toMatch(marks)
    }
    const faq = JSON.parse(String(Vue.unref(blocks.find((block: Record<string, any>) => block.key === 'fa-faq-jsonld')!.innerHTML)))
    expect(faq.mainEntity.length).toBeGreaterThan(0)
  })

  it('keeps them out of the title, the description and the breadcrumbs', () => {
    const { seo } = pageSetup()
    expect(seo).toHaveLength(1)
    for (const field of ['title', 'description', 'ogTitle', 'ogDescription', 'twitterTitle', 'twitterDescription']) {
      expect(String(Vue.unref(seo[0][field])), field).not.toMatch(marks)
    }
    expect(JSON.stringify(seo[0].breadcrumbs)).not.toMatch(marks)
  })
})
