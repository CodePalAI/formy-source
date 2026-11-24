// @vitest-environment nuxt
import { describe, expect, it } from 'vitest'
import { defineComponent, h, Suspense } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import CapabilityTemplates from '~/components/pages/templates/CapabilityTemplates.vue'
import { templateChipIds } from '~/lib/templates/template-capability-chips.js'
import { localTemplatePage } from '~/lib/templates/template-capability-index.js'
import { readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'

/*
 * The list of templates on a capability page (SEO + GEO plan item #10): real
 * templates whose own form uses the capability, rendered on the server, with
 * structured data that is exactly the visible list.
 */

const route = { path: '/features/digital-signature' }
mockNuxtImport('useRoute', () => () => route)
mockNuxtImport('useRuntimeConfig', () => () => ({ public: { appUrl: 'https://formy.co.il' } }))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)

const LinkStub = defineComponent({
  props: { to: { type: [String, Object], default: '' } },
  setup: (props, { slots }) => () => h('a', { href: String(props.to) }, slots.default?.()),
})

const files = readTemplateContentFiles()

async function render(props: Record<string, unknown>) {
  useState(`capability-templates:${route.path}:${props.capability}`).value = null
  const head = createHead()
  const root = defineComponent({ render: () => h(Suspense, null, { default: () => h(CapabilityTemplates, props) }) })
  const html = await renderToString(root, { global: { stubs: { NuxtLink: LinkStub }, plugins: [head] } })
  const { headTags } = await renderSSRHead(head)
  const body = new DOMParser().parseFromString(html, 'text/html')
  const metadata = new DOMParser().parseFromString(`<html><head>${headTags}</head></html>`, 'text/html')
  const itemLists = [...metadata.querySelectorAll('script[type="application/ld+json"]')]
    .map(script => JSON.parse(script.textContent || '{}'))
    .filter(schema => schema['@type'] === 'ItemList')
  return { body, itemLists }
}

describe('a capability page lists the templates that already use it', () => {
  it('lists real signature templates, each with the signature fields its form has', async () => {
    const { body, itemLists } = await render({ capability: 'signature-field' })
    const items = [...body.querySelectorAll('[data-testid="capability-template"]')]
    expect(items.length).toBeGreaterThanOrEqual(6)
    expect(items.length).toBeLessThanOrEqual(9)
    expect(body.querySelector('h2')?.textContent?.trim()).toBe('תבניות שהחתימה כבר בנויה בהן')
    for (const item of items) {
      const slug = item.querySelector('a')!.getAttribute('href')!.replace('/templates/', '')
      expect(templateChipIds(localTemplatePage(slug, files.get(slug))?.structure), slug).toContain('signature-field')
      expect(item.textContent, slug).toMatch(/(?:שדה|שדות) החתימה:/)
    }
    expect(itemLists).toHaveLength(1)
    expect(itemLists[0]['@id']).toBe('https://formy.co.il/features/digital-signature#built-templates')
    expect(itemLists[0].itemListElement.map((entry: { url: string }) => entry.url))
      .toEqual(items.map(item => `https://formy.co.il${item.querySelector('a')!.getAttribute('href')}`))
  })

  it('puts the page\'s own items first, leaves out the excluded templates, and names the plan', async () => {
    const { body, itemLists } = await render({
      capability: 'file-upload',
      sectionId: 'templates',
      itemListId: 'upload-templates',
      leadItems: [{ to: '/templates/form-101', label: 'טופס 101: PDF רשמי ומדריך', description: 'מדריך' }],
      exclude: ['form-116'],
    })
    const links = [...body.querySelectorAll('#templates li a')].map(link => link.getAttribute('href'))
    expect(links[0]).toBe('/templates/form-101')
    expect(links).not.toContain('/templates/form-116')
    expect(body.querySelector('#templates p')?.textContent).toBeTruthy()
    expect(body.body.textContent).toContain('העלאת קבצים זמינה במסלולי לייט ומעלה.')
    expect(itemLists[0]['@id']).toBe('https://formy.co.il/features/digital-signature#upload-templates')
    expect(itemLists[0].itemListElement[0]).toMatchObject({ position: 1, name: 'טופס 101: PDF רשמי ומדריך', url: 'https://formy.co.il/templates/form-101' })
    expect(itemLists[0].numberOfItems).toBe(links.length)
  })

  it('renders nothing, and no structured data, when no template uses the capability', async () => {
    const { body, itemLists } = await render({ capability: 'repeatable-group' })
    expect(body.querySelector('[data-testid="capability-templates"]')).toBeNull()
    expect(itemLists).toHaveLength(0)
  })
})
