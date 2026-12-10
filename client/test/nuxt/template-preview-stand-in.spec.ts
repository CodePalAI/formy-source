// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, createSSRApp, defineComponent, h, nextTick, ref, Suspense } from 'vue'
import { flushPromises, renderToString } from '@vue/test-utils'
import { createMemoryHistory, createRouter, RouterLink } from 'vue-router'
import { mockComponent, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useNuxtApp } from '#imports'
import TemplatePage from '../../pages/templates/[slug].vue'

/**
 * A template page with no picture in its header shows a phone, in the
 * preview's server box, the form's own picture: the phone figure further down
 * (docs/seo/images/README.md, "The template header"). The server HTML has it
 * in the box's place; after hydration it lies over the live form until that
 * form has painted, then fades out and leaves the DOM. The preview is busy
 * until then, and a cue says the form is loading should that take a while.
 * A visit from another page of the site renders the live form at once, with no
 * stand-in. These tests render in the browser's build, so they flag the server
 * render and the hydration as hydrating, as Nuxt does until the app resolves.
 */

const slug = 'synthetic-stand-in-template'
const template = ref(makeTemplate())
const figure = ref<Record<string, unknown> | null>(null)
const phoneFigure = {
  id: 'phone',
  alt: 'טופס סינתטי, עם השדות שם מלא וטלפון',
  caption: 'כך נראה הטופס בטלפון.',
  width: 780,
  height: 1688,
  sourceType: 'screenCapture',
  files: [
    { src: '/img/figures/templates/synthetic-phone-390.aaaaaaaaaaaa.avif', type: 'image/avif', width: 390, height: 844 },
    { src: '/img/figures/templates/synthetic-phone-390.bbbbbbbbbbbb.webp', type: 'image/webp', width: 390, height: 844 },
    { src: '/img/figures/templates/synthetic-phone-780.cccccccccccc.avif', type: 'image/avif', width: 780, height: 1688 },
    { src: '/img/figures/templates/synthetic-phone-780.dddddddddddd.webp', type: 'image/webp', width: 780, height: 1688 },
  ],
}

function makeTemplate(fields = 3) {
  return {
    slug, name: 'Synthetic stand-in', short_description: 'Synthetic', description: '<p>Synthetic.</p>',
    creator_id: 99, questions: [], related_templates: [], industries: [], types: [], fill_cta_url: null,
    structure: {
      title: 'Synthetic', language: 'he', layout_rtl: true,
      properties: Array.from({ length: fields }, (_, index) => ({ id: `f${index}`, name: `Field ${index}`, type: 'text' })),
    },
  }
}

mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref(null) }) }))
mockNuxtImport('useCurrentActor', () => () => ({ isLocalActorMode: ref(false) }))
mockNuxtImport('useInternalNavigationRef', () => () => ref(null))
mockNuxtImport('useTemplates', () => () => ({
  detail: () => ({
    data: template, isPending: ref(false), isFetching: ref(false), refetch: vi.fn(), suspense: () => Promise.resolve(),
  }),
  list: () => ({ data: ref([]) }),
}))
mockNuxtImport('useAppDirection', () => () => ({ direction: ref('rtl'), isRtl: ref(true) }))
mockNuxtImport('useRuntimeConfig', () => () => ({
  app: { cdnURL: '' },
  public: { appName: 'Formy', appUrl: 'http://localhost' },
}))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useHead', () => () => {})

vi.mock('~/composables/useTemplatePageImages', () => ({
  useTemplatePageImages: () => Promise.resolve({ figure, showCard: ref(false), bodyFigures: ref([]) }),
}))
vi.mock('~/composables/usePlanMatrix', () => ({
  usePlanMatrix: () => ({ free: ref({ signedLimit: 8 }) }),
}))
vi.mock('~/composables/data/useTemplateRequestState', () => ({
  useTemplateRequestState: () => ({ unavailable: ref(false) }),
}))
vi.mock('~/lib/forms/public-page.js', () => ({
  useDarkMode: () => ref(false), handleDarkMode: vi.fn(),
}))
vi.mock('~/components/app/Breadcrumb.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/global/TrackClick.vue', () => ({ default: { template: '<div><slot /></div>' } }))
// The live form: a <form>, as OpenCompleteForm renders once it has its fields,
// or, with `live.form` off, a form that never renders.
const live = vi.hoisted(() => ({ form: true }))
vi.mock('~/components/open/forms/OpenCompleteForm.vue', async () => {
  const { h } = await import('vue')
  return { default: { setup: () => () => h('div', live.form ? [h('form', { 'data-form-preview': '' })] : []) } }
})
vi.mock('~/components/open/forms/components/templates/FormTemplateModal.vue', () => ({
  default: { template: '<div />' },
}))
vi.mock('~/components/pages/templates/TemplateTags.vue', () => ({ default: { template: '<span />' } }))
vi.mock('~/components/landing/LandingContact.vue', () => ({ default: { template: '<div />' } }))
mockComponent('NuxtLink', async () => (await import('vue-router')).RouterLink)
mockComponent('SiteFooter', { template: '<div />' })
mockComponent('LandingIcon', { template: '<span />' })

const components = {
  UButton: defineComponent({
    props: ['to', 'href', 'label'],
    setup: (props, { slots }) => () => props.to
      ? h(RouterLink, { to: props.to }, () => [props.label, slots.default?.()])
      : h(props.href ? 'a' : 'button', { href: props.href }, [props.label, slots.default?.()]),
  }),
  UIcon: defineComponent({ render: () => h('span') }),
}

async function router() {
  const instance = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/templates/:slug', name: 'template', component: { render: () => null } },
      { path: '/forms/create', name: 'forms-create', component: { render: () => null } },
      { path: '/forms/create/guest', name: 'forms-create-guest', component: { render: () => null } },
      { path: '/register', name: 'register', component: { render: () => null } },
      { path: '/:pathMatch(.*)*', component: { render: () => null } },
    ],
  })
  await instance.push(`/templates/${slug}`)
  return instance
}

const root = defineComponent({ render: () => h(Suspense, null, { default: () => h(TemplatePage) }) })

async function ssr() {
  const plugins = [await router()]
  useNuxtApp().isHydrating = true
  return renderToString(root, {
    global: { plugins, mocks: { $t: (key: string) => key }, components },
  }).finally(() => { useNuxtApp().isHydrating = false })
}

const cleanups: Array<() => void> = []
async function mount(html?: string) {
  const host = document.createElement('div')
  if (html) host.innerHTML = html
  document.body.appendChild(host)
  const app = html ? createSSRApp(root) : createApp(root)
  app.use(await router())
  Object.entries(components).forEach(([name, component]) => app.component(name, component))
  app.config.globalProperties.$t = (key: string) => key
  const warnings: string[] = []
  app.config.warnHandler = message => warnings.push(message)
  useNuxtApp().isHydrating = Boolean(html)
  app.mount(host)
  cleanups.push(() => { app.unmount(); host.remove() })
  await flushPromises()
  useNuxtApp().isHydrating = false
  await nextTick()
  return { host, warnings }
}
const hydrate = (html: string) => mount(html)

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
async function until(found: () => unknown, ms = 2000) {
  const end = Date.now() + ms
  while (!found() && Date.now() < end) await wait(5)
  return found()
}
const standIn = (node: ParentNode) => node.querySelector<HTMLElement>('[data-testid="template-preview-stand-in"]')
const cue = (node: ParentNode) => node.querySelector('.template-preview-loading')
const preview = (node: ParentNode) => node.querySelector<HTMLElement>('#template-preview-form')!

beforeEach(() => {
  template.value = makeTemplate()
  figure.value = phoneFigure
  live.form = true
})
afterEach(() => cleanups.splice(0).reverse().forEach(cleanup => cleanup()))

describe('the preview stand-in on a phone', () => {
  it('holds the box\'s place in the server HTML, on a phone only', async () => {
    const page = new DOMParser().parseFromString(await ssr(), 'text/html')
    const box = standIn(page)!

    expect(box.className).not.toContain('absolute')
    expect(box.className).toContain('sm:hidden')
    expect(box.querySelector('img')!.getAttribute('alt')).toBe('')
    expect(preview(page).querySelector('.bg-white.hidden.sm\\:block')).not.toBeNull()
    expect(preview(page).getAttribute('aria-busy')).toBe('true')
    expect(cue(page)!.getAttribute('aria-hidden')).toBe('true')
    expect(cue(page)!.textContent!.trim()).toBe('templates_page.preview_loading')
  })

  it('lies over the live form once hydrated, then fades out and leaves once the form has painted', async () => {
    const { host, warnings } = await hydrate(await ssr())

    expect(warnings).toEqual([])
    expect(preview(host).querySelector('form[data-form-preview]')).not.toBeNull()
    // Hydrated and laid over the form, until the form's frames are on screen.
    expect(standIn(host)?.className).toContain('absolute inset-0 overflow-hidden')

    await wait(120)
    expect(standIn(host)?.className).toContain('opacity-0')
    expect(preview(host).hasAttribute('aria-busy')).toBe(false)
    expect(cue(host)).toBeNull()

    await wait(250)
    expect(standIn(host)).toBeNull()
  })

  it('ends the wait after 3 s when the live form never renders', async () => {
    live.form = false
    const { host, warnings } = await hydrate(await ssr())

    expect(warnings).toEqual([])
    await wait(60)
    // Still waiting for a form: the picture stays, and the preview stays busy.
    expect(standIn(host)?.className).not.toContain('opacity-0')
    expect(preview(host).getAttribute('aria-busy')).toBe('true')

    const later = performance.now() + 3100
    const now = vi.spyOn(performance, 'now').mockReturnValue(later)
    try {
      await wait(100)
      expect(standIn(host)?.className).toContain('opacity-0')
      expect(preview(host).hasAttribute('aria-busy')).toBe(false)
      expect(cue(host)).toBeNull()

      await wait(250)
      expect(standIn(host)).toBeNull()
    }
    finally {
      now.mockRestore()
    }
  })

  it('shows none on a visit from another page, which renders the live form at once', async () => {
    const { host, warnings } = await mount()
    // A plain render resolves the page's async setup after mounting.
    expect(await until(() => host.querySelector('#template-preview-form form'))).toBeTruthy()

    expect(warnings).toEqual([])
    expect(standIn(host)).toBeNull()
    expect(cue(host)).toBeNull()
    expect(document.querySelector('img[fetchpriority="high"]')).toBeNull()
    expect(preview(host).querySelector('form[data-form-preview]')).not.toBeNull()
    await wait(120)
    expect(preview(host).hasAttribute('aria-busy')).toBe(false)
  })

  it('leaves a page with no picture of its form as it was, busy only until the form paints', async () => {
    figure.value = null
    const html = await ssr()
    expect(standIn(new DOMParser().parseFromString(html, 'text/html'))).toBeNull()
    expect(cue(new DOMParser().parseFromString(html, 'text/html'))).toBeNull()

    const { host, warnings } = await hydrate(html)
    expect(warnings).toEqual([])
    await wait(120)
    expect(preview(host).hasAttribute('aria-busy')).toBe(false)
  })
})
