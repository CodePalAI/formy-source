import { beforeAll, describe, expect, it } from 'vitest'
import { lowerModulePreloadPriority } from '../../server/utils/modulePreloadPriority.js'

type Hook = (...args: any[]) => any

const hooks: Record<string, Hook[]> = {}

const ENTRY = 'https://assets.formy.co.il/br/_nuxt/DvRNe-yX.js'
const HEAD = [
  '<link rel="stylesheet" href="https://assets.formy.co.il/br/_nuxt/entry.BdSVDhEZ.css" crossorigin>',
  '<link rel="preload" as="font" href="/fonts/rubik-hebrew-subset.woff2" type="font/woff2" crossorigin>',
  '<link rel="preload" as="image" href="https://assets.formy.co.il/img/templates/form-116.webp" fetchpriority="high">',
  `<link rel="modulepreload" crossorigin href="${ENTRY}">`,
  '<link rel="modulepreload" crossorigin href="https://assets.formy.co.il/br/_nuxt/BzK1rWq3.js">',
  '<link rel="preload" as="fetch" fetchpriority="low" crossorigin="anonymous" href="/_nuxt/builds/meta/0b7c.json">',
  '<link rel="prefetch" as="script" crossorigin href="https://assets.formy.co.il/br/_nuxt/Cq9xLm2A.js">',
  `<script type="module" src="${ENTRY}" crossorigin></script>`,
].join('')

const modulePreloads = (head: string) => head.match(/<link\b[^>]*rel="modulepreload"[^>]*>/g) || []

async function renderHead(path: string) {
  const html = { head: [HEAD], body: ['<div id="__nuxt"></div>'], bodyAppend: [] }
  for (const hook of hooks['render:html'] || []) await hook(html, { event: { path } })
  return html.head.join('')
}

describe('lowerModulePreloadPriority', () => {
  it('lowers every modulepreload link and leaves every other tag as it was', () => {
    const lowered = lowerModulePreloadPriority(HEAD)

    expect(modulePreloads(lowered)).toEqual([
      `<link rel="modulepreload" fetchpriority="low" crossorigin href="${ENTRY}">`,
      '<link rel="modulepreload" fetchpriority="low" crossorigin href="https://assets.formy.co.il/br/_nuxt/BzK1rWq3.js">',
    ])
    expect(lowered.replace(/ fetchpriority="low"(?= crossorigin href="[^"]+\.js">)/g, '')).toBe(HEAD)
  })

  it('is idempotent and keeps a priority a link already declares', () => {
    const once = lowerModulePreloadPriority(HEAD)
    expect(lowerModulePreloadPriority(once)).toBe(once)

    const explicit = '<link rel="modulepreload" fetchpriority="high" crossorigin href="/_nuxt/a.js">'
    expect(lowerModulePreloadPriority(explicit)).toBe(explicit)
  })

  it('passes anything that is not a string through', () => {
    expect(lowerModulePreloadPriority(undefined)).toBeUndefined()
  })
})

describe('module-preload-priority nitro plugin', () => {
  beforeAll(async () => {
    // `defineNitroPlugin` is a Nitro auto-import that does not exist under
    // vitest, so provide it and capture the hooks.
    ;(globalThis as any).defineNitroPlugin = (fn: (app: any) => void) => {
      fn({
        hooks: {
          hook: (name: string, cb: Hook) => {
            hooks[name] = hooks[name] || []
            hooks[name].push(cb)
          },
        },
      })
      return fn
    }
    await import('../../server/plugins/module-preload-priority.js')
  })

  it.each([
    '/',
    '/pricing',
    '/templates',
    '/templates/form-116',
    '/templates/car-sale-agreement-form-template?utm_source=newsletter',
    '/templates/business-event-registration-form-template/',
    '/templates/survey-templates',
    '/features/pdf-export',
    '/tools/price-quote-generator',
    '/blog/digital-signature-guide',
    '/videos/form-116',
  ])('lowers the module preloads of the marketing page %s', async (path) => {
    const preloads = modulePreloads(await renderHead(path))

    expect(preloads).toHaveLength(2)
    expect(preloads.every(link => link.includes('fetchpriority="low"'))).toBe(true)
  })

  it.each([
    '/forms/abc123',
    '/forms/abc123/show/submissions',
    '/forms/create',
    '/login',
    '/register',
    '/home',
    '/templates/my-templates',
    '/signing/9f2c',
    '/settings/notifications',
    '/admin',
  ])('keeps the default priority on the app, auth or respondent page %s', async (path) => {
    expect(await renderHead(path)).toBe(HEAD)
  })
})
