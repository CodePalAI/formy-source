import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, type PropType } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import { useState } from '#app'
import FeaturesIndex from '../../pages/features/index.vue'
import { CAPABILITY_ROWS } from '../../data/seo/capability-directory.js'

// /features is the capability directory. Render it the way the server does and
// hold the page to its own structured data: every ListItem is a visible row,
// every FAQ answer is on the page, and every in-page anchor lands somewhere.
const route = vi.hoisted(() => ({ path: '/features' }))
mockNuxtImport('useRoute', () => () => route)
mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => false),
  isLocalActorMode: computed(() => false),
}))
mockNuxtImport('useFeatureFlag', () => () => false)
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect: () => false }),
}))

type LinkTarget = string | { name?: string; path?: string }
const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<LinkTarget>, default: '' } },
  setup: (props, { slots }) => () => {
    const target = props.to
    const path = typeof target === 'string' ? target : target.path || `/${target.name || ''}`
    return h('a', { href: path }, slots.default?.())
  },
})

const squash = (value: string | null | undefined) => (value || '').replace(/\s+/g, ' ').trim()

// The production switches as read from formy.co.il on 2026-10-16.
const productionFlags = {
  custom_domains: false,
  computed_fields: true,
  repeatable_groups: true,
  payments: { enabled: false },
  messaging: { sms: true, whatsapp: false },
  integrations: { zapier: false, google_drive: true, morning: true },
  integrations_configured: { google_sheets: true, google_drive: true, telegram: true },
  upstream_v2: { input_masks: true },
  ai_features: true,
}

async function renderDirectory(flags: Record<string, unknown>) {
  useState<Record<string, unknown>>('featureFlags', () => ({})).value = flags
  const head = createHead()
  const html = await renderToString(FeaturesIndex, { global: { stubs: { NuxtLink: LinkStub, UIcon: true }, plugins: [head] } })
  const body = new DOMParser().parseFromString(html, 'text/html')
  const { headTags } = await renderSSRHead(head)
  const metadata = new DOMParser().parseFromString(`<html><head>${headTags}</head><body></body></html>`, 'text/html')
  const schemas: Record<string, any>[] = [...metadata.querySelectorAll('script[type="application/ld+json"]')]
    .map(script => JSON.parse(script.textContent || '{}'))
  return { body, schemas, bodyText: squash(body.body.textContent) }
}

beforeEach(() => { route.path = '/features' })
afterEach(() => {
  useState<Record<string, unknown>>('featureFlags', () => ({})).value = {}
})

describe('the /features capability directory, rendered', () => {
  it('shows one row per capability, and the ItemList is exactly those rows', async () => {
    const { body, schemas } = await renderDirectory(productionFlags)
    expect(body.querySelectorAll('h1')).toHaveLength(1)

    const rows = [...body.querySelectorAll('li[id^="cap-"]')]
    expect(rows).toHaveLength(CAPABILITY_ROWS.length)

    const list = schemas.find(schema => schema['@type'] === 'ItemList')!
    expect(list.numberOfItems).toBe(rows.length)
    expect(list.itemListElement.map((item: any) => item.name))
      .toEqual(rows.map(row => squash(row.querySelector('h3')?.textContent)))

    for (const [index, item] of list.itemListElement.entries()) {
      const row = rows[index]
      const link = row.querySelector('a[href^="/"]')
      expect(item.url ?? null, item.name).toBe(link ? `https://formy.co.il${link.getAttribute('href')}` : null)
      expect(squash(row.textContent)).toContain(squash(item.description.split(' זמינות: ')[0]))
    }
  })

  it('puts every FAQ answer on the page and keeps the markup to what is shown', async () => {
    const { bodyText, schemas } = await renderDirectory(productionFlags)
    const faq = schemas.find(schema => schema['@type'] === 'FAQPage')!
    expect(faq.mainEntity.length).toBeGreaterThan(4)
    for (const item of faq.mainEntity) {
      expect(bodyText).toContain(squash(item.name))
      expect(bodyText).toContain(squash(item.acceptedAnswer.text))
    }

    const types = schemas.map(schema => schema['@type'])
    expect(types).not.toContain('HowTo')
    expect(types).not.toContain('Service')
    const page = schemas.find(schema => schema['@type'] === 'WebPage')!
    expect(page.speakable).toBeUndefined()
    // The directory shows no capture, so it claims no picture: the social card is og:image only.
    expect(page.primaryImageOfPage).toBeUndefined()
    expect(page.author).toMatchObject({ '@type': 'Person', name: 'תומר גל', jobTitle: 'Co-founder and CTO' })
    // While /authors/tomer-gal is live, the byline links it and the node is the
    // shared Person every guide emits (client/data/authors.js).
    if (page.author.url) {
      expect(page.author).toMatchObject({ '@id': 'https://formy.co.il/authors/tomer-gal#person', url: 'https://formy.co.il/authors/tomer-gal' })
    }
    expect(page.mainEntity['@id']).toBe(schemas.find(schema => schema['@type'] === 'ItemList')!['@id'])
  })

  it('lands every in-page anchor on an element', async () => {
    const { body } = await renderDirectory(productionFlags)
    const anchors = [...body.querySelectorAll('a[href^="#"]')]
    expect(anchors.length).toBeGreaterThan(7)
    for (const anchor of anchors) {
      expect(body.getElementById(anchor.getAttribute('href')!.slice(1)), anchor.getAttribute('href')!).not.toBeNull()
    }
  })

  it('says what is off in production, and stops saying it once it is on', async () => {
    const off = await renderDirectory(productionFlags)
    expect(off.body.getElementById('limit-no-payments')).not.toBeNull()
    expect(off.body.getElementById('cap-custom-domain')?.textContent).toContain('לא זמין כרגע')

    const on = await renderDirectory({ ...productionFlags, payments: { enabled: true }, custom_domains: true })
    expect(on.body.getElementById('limit-no-payments')).toBeNull()
    expect(on.body.getElementById('cap-custom-domain')?.textContent).not.toContain('לא זמין כרגע')
  })
})
