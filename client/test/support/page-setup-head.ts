import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { expect } from 'vitest'

// Runs a page's own <script setup> outside Nuxt: its imports are loaded for real (a component only renders in the
// template, so it's stubbed), the Nuxt composables are stubbed, and import.meta.server/client read false. Returns
// every input the page handed to useHead, so a test can read its ld+json blocks or push them into a real head.
const clientRoot = resolve(__dirname, '../..')

type Dependencies = Record<string, unknown>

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

export async function pageHeadInputs(file: string, composables: Dependencies = {}) {
  const { descriptor } = parse(readFileSync(resolve(clientRoot, file), 'utf8'))
  const content = descriptor.scriptSetup!.content
  const head: Array<Record<string, any>> = []
  const dependencies: Dependencies = {
    ...(await importsOf(content)),
    computed: Vue.computed,
    ref: Vue.ref,
    defineAsyncComponent: Vue.defineAsyncComponent,
    // Outside a component the lifecycle never runs.
    onMounted: () => {},
    onBeforeUnmount: () => {},
    onUnmounted: () => {},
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
}

export function ldJsonBlocksOf(head: Array<Record<string, any>>) {
  return head
    .flatMap(input => Vue.unref(input.script) ?? [])
    .filter((script: Record<string, any>) => script.type === 'application/ld+json')
    .map((script: Record<string, any>) => ({ key: String(script.key), json: String(Vue.unref(script.innerHTML)) }))
}

// The composables a marketing feature page reads, for a signed-out visitor.
export const featurePageComposables = {
  useCurrentActor: () => ({ isAuthenticated: Vue.ref(false), isLocalActorMode: Vue.ref(false) }),
  useFeatureFlag: () => false,
  useMarketingCtaAuth: () => Vue.computed(() => false),
}
