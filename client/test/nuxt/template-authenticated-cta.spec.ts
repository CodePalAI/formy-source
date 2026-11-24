// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSSRApp, defineComponent, h, nextTick, reactive, ref, Suspense, type Component } from 'vue'
import { flushPromises, renderToString } from '@vue/test-utils'
import { createMemoryHistory, createRouter, RouterLink, type Router } from 'vue-router'
import { mockComponent, mockNuxtImport } from '@nuxt/test-utils/runtime'
import TemplatePage from '../../pages/templates/[slug].vue'
import TemplatePageFooter from '../../components/pages/templates/TemplatePageFooter.vue'

type User = { id: number, admin?: boolean, template_editor?: boolean }
const user = ref<User | null>(null)
const actor = reactive({ local: false })
const navigationRef = ref<string | null>('compare_jotform')
const slug = 'hardware-or-software-purchase-request-form-template'
const template = ref(makeTemplate())

function makeTemplate() {
  return {
    slug, name: 'Synthetic procurement', short_description: 'Synthetic purchase request',
    description: '<p>Synthetic purchase request.</p>', creator_id: 99,
    questions: [], related_templates: [], industries: [], types: [],
    fill_cta_url: null as string | null,
    structure: {
      title: 'Synthetic request', language: 'he', layout_rtl: true,
      properties: [{ id: 'requester', name: 'Requester', type: 'text' }],
    } as object | null,
  }
}

mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: user }) }))
mockNuxtImport('useCurrentActor', () => () => ({
  isLocalActorMode: { get value() { return actor.local } },
}))
mockNuxtImport('useInternalNavigationRef', () => () => navigationRef)
mockNuxtImport('useTemplates', () => () => ({
  detail: () => ({
    data: template, isFetching: ref(false), refetch: vi.fn(), suspense: () => Promise.resolve(),
  }),
  list: () => ({ data: ref([]) }),
}))
mockNuxtImport('useAppDirection', () => () => ({ direction: ref('rtl'), isRtl: ref(true) }))
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appName: 'Formy', appUrl: 'http://localhost' },
}))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useHead', () => () => {})

vi.mock('~/composables/usePlanMatrix', () => ({
  usePlanMatrix: () => ({ free: ref({ signedLimit: 8 }) }),
}))
vi.mock('~/composables/data/useTemplateRequestState', () => ({
  useTemplateRequestState: () => ({ unavailable: ref(false) }),
}))
vi.mock('~/lib/forms/public-page.js', () => ({
  useDarkMode: () => ref(false), handleDarkMode: vi.fn(),
}))
vi.mock('~/components/app/Breadcrumb.vue', () => ({
  default: { template: '<div><slot name="left" /><slot name="right" /></div>' },
}))
vi.mock('~/components/global/TrackClick.vue', () => ({
  default: { template: '<div><slot /></div>' },
}))
vi.mock('~/components/open/forms/OpenCompleteForm.vue', () => ({
  default: { template: '<div data-form-preview />' },
}))
vi.mock('~/components/open/forms/components/templates/FormTemplateModal.vue', () => ({
  default: { template: '<div data-template-modal />' },
}))
vi.mock('~/components/pages/templates/TemplateTags.vue', () => ({
  default: { template: '<span />' },
}))
vi.mock('~/components/landing/LandingContact.vue', async () => {
  const { defineComponent, h } = await import('vue')
  const { RouterLink } = await import('vue-router')
  return {
    default: defineComponent({
      props: ['ctaWithRef'],
      setup: props => () => h(RouterLink, {
        to: props.ctaWithRef('home_contact_cta'), 'data-contact': '',
      }, () => 'Contact CTA'),
    }),
  }
})
mockComponent('NuxtLink', async () => (await import('vue-router')).RouterLink)
const components = {
  UButton: defineComponent({
    props: ['to', 'href', 'label'],
    setup: (props, { slots }) => () => props.to
      ? h(RouterLink, { to: props.to }, () => [props.label, slots.default?.()])
      : h(props.href ? 'a' : 'button', { href: props.href }, [props.label, slots.default?.()]),
  }),
  UIcon: defineComponent({ render: () => h('span') }),
}
mockComponent('SiteFooter', { template: '<div />' })
mockComponent('LandingIcon', { template: '<span />' })

const cleanups: Array<() => void> = []
const surfaces = [
  // Breadcrumb, hero, preview, how-it-works, phone sticky bar, footer and contact.
  { name: 'template page and nested footer', component: TemplatePage, props: {}, count: 7 },
  { name: 'standalone footer and contact', component: TemplatePageFooter, props: { templateSlug: slug }, count: 2 },
]

async function routerForTemplate() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/templates/:slug', name: 'template', component: { render: () => null } },
      { path: '/forms/create', name: 'forms-create', component: { render: () => null } },
      { path: '/forms/create/guest', name: 'forms-create-guest', component: { render: () => null } },
      { path: '/register', name: 'register', component: { render: () => null } },
      { path: '/:pathMatch(.*)*', component: { render: () => null } },
    ],
  })
  await router.push(`/templates/${slug}`)
  return router
}

function root(component: Component, props: object) {
  return defineComponent({
    render: () => h(Suspense, null, { default: () => h(component, props) }),
  })
}

async function ssr(component: Component, props: object = {}) {
  return renderToString(root(component, props), {
    global: {
      plugins: [await routerForTemplate()],
      mocks: { $t: (key: string) => key },
      components,
    },
  })
}

async function hydrate(component: Component, html: string, props: object = {}) {
  const host = document.createElement('div')
  host.innerHTML = html
  document.body.appendChild(host)
  const app = createSSRApp(root(component, props))
  const router = await routerForTemplate()
  app.use(router)
  Object.entries(components).forEach(([name, component]) => app.component(name, component))
  app.config.globalProperties.$t = (key: string) => key
  const warnings: string[] = []
  app.config.warnHandler = message => warnings.push(message)
  app.mount(host)
  cleanups.push(() => { app.unmount(); host.remove() })
  await flushPromises()
  await nextTick()
  return { host, warnings, router }
}

function intentLinks(host: ParentNode) {
  return [...host.querySelectorAll<HTMLAnchorElement>('a[href]')]
    .filter(link => new URL(link.getAttribute('href')!, 'http://localhost').searchParams.get('template') === slug)
}

function expectIntent(host: ParentNode, router: Router, destination: string, count: number) {
  const links = intentLinks(host)
  expect(links).toHaveLength(count)
  for (const link of links) {
    const url = new URL(link.getAttribute('href')!, 'http://localhost')
    const query: Record<string, string> = { template: slug }
    // Without an internal ref the page's own CTAs name the template page; the
    // contact CTA keeps naming itself.
    query.ref = navigationRef.value || (link.hasAttribute('data-contact') ? 'home_contact_cta' : 'templates_detail')
    if (destination === 'register' && !link.closest('.template-page-footer-wrapper')) {
      query.redirect = `/templates/${slug}`
    }
    expect(url.pathname).toBe(router.resolve({ name: destination }).path)
    expect(Object.fromEntries(url.searchParams)).toEqual(query)
  }
}

function editControls(host: ParentNode) {
  return [...host.querySelectorAll('button')].filter(button =>
    ['templates_page.edit_template', 'templates_page.copy_url'].includes(button.textContent || ''))
}

beforeEach(() => {
  user.value = null
  actor.local = false
  navigationRef.value = 'compare_jotform'
  template.value = makeTemplate()
})
afterEach(() => cleanups.splice(0).reverse().forEach(cleanup => cleanup()))

describe.each(surfaces)('$name native href hydration', ({ component, props, count }) => {
  it('replaces cached guest native hrefs when the query user is already known before hydration', async () => {
    const html = await ssr(component, props)
    user.value = { id: 13 }
    const { host, warnings, router } = await hydrate(component, html, props)
    expectIntent(host, router, 'forms-create', count)
    expect(warnings).toEqual([])
  })

  it('keeps authenticated server renders anonymous for cached HTML', async () => {
    const guest = await ssr(component, props)
    user.value = { id: 13 }
    expect(await ssr(component, props)).toBe(guest)
  })

  it('preserves guest intent, late query arrival and logout', async () => {
    const { host, warnings, router } = await hydrate(component, await ssr(component, props), props)
    expectIntent(host, router, 'register', count)
    user.value = { id: 13 }
    await nextTick()
    expectIntent(host, router, 'forms-create', count)
    user.value = null
    await nextTick()
    expectIntent(host, router, 'register', count)
    expect(warnings).toEqual([])
  })

  it('does not carry mounted readiness into a fresh hydrated instance', async () => {
    const guest = await ssr(component, props)
    user.value = { id: 13 }
    const first = await hydrate(component, guest, props)
    expectIntent(first.host, first.router, 'forms-create', count)
    expect(await ssr(component, props)).toBe(guest)
    const second = await hydrate(component, guest, props)
    expectIntent(second.host, second.router, 'forms-create', count)
    expect([...first.warnings, ...second.warnings]).toEqual([])
  })

  it.each([false, true])('preserves stable local-provider query-user presence=%s', async (known) => {
    actor.local = true
    user.value = known ? { id: 13 } : null
    const html = await ssr(component, props)
    const { host, warnings, router } = await hydrate(component, html, props)
    const destination = known ? 'forms-create' : 'register'
    expectIntent(new DOMParser().parseFromString(html, 'text/html'), router, destination, count)
    expectIntent(host, router, destination, count)
    expect(warnings).toEqual([])
  })

  it('preserves absent referral and contact-only fallback through early login', async () => {
    navigationRef.value = null
    const html = await ssr(component, props)
    user.value = { id: 13 }
    const { host, warnings, router } = await hydrate(component, html, props)
    expectIntent(host, router, 'forms-create', count)
    user.value = null
    await nextTick()
    expectIntent(host, router, 'register', count)
    expect(warnings).toEqual([])
  })
})

describe('template editor presentation retains raw authorization', () => {
  it.each([
    { label: 'admin', value: { id: 13, admin: true }, allowed: true },
    { label: 'template editor', value: { id: 13, template_editor: true }, allowed: true },
    { label: 'creator', value: { id: 99 }, allowed: true },
    { label: 'ordinary owner', value: { id: 13 }, allowed: false },
  ])('hydrates known $label without mismatched controls or broader permissions', async ({ value, allowed }) => {
    const html = await ssr(TemplatePage)
    expect(editControls(new DOMParser().parseFromString(html, 'text/html'))).toHaveLength(0)
    user.value = value
    expect(await ssr(TemplatePage)).toBe(html)
    const { host, warnings } = await hydrate(TemplatePage, html)
    expect(editControls(host)).toHaveLength(allowed ? 2 : 0)
    user.value = null
    await nextTick()
    expect(editControls(host)).toHaveLength(0)
    expect(warnings).toEqual([])
  })

  it('keeps authorized local-provider server controls and removes them on logout', async () => {
    actor.local = true
    user.value = { id: 99 }
    const html = await ssr(TemplatePage)
    expect(editControls(new DOMParser().parseFromString(html, 'text/html'))).toHaveLength(2)
    const { host, warnings } = await hydrate(TemplatePage, html)
    expect(editControls(host)).toHaveLength(2)
    user.value = null
    await nextTick()
    expect(editControls(host)).toHaveLength(0)
    expect(warnings).toEqual([])
  })

  it('preserves the guest blank-form route when the template has no structure', async () => {
    template.value.structure = null
    const html = await ssr(TemplatePage)
    const guestLinks = (host: ParentNode) => [...host.querySelectorAll<HTMLAnchorElement>('a[href]')]
      .filter(link => new URL(link.href, 'http://localhost').pathname.startsWith('/forms/create'))
    expect(guestLinks(new DOMParser().parseFromString(html, 'text/html'))).toHaveLength(5)
    user.value = { id: 13 }
    const { host, warnings } = await hydrate(TemplatePage, html)
    expect(guestLinks(host).map(link => link.getAttribute('href'))).toEqual(Array(7).fill(
      '/forms/create?ref=compare_jotform',
    ))
    user.value = null
    await nextTick()
    expect(guestLinks(host).map(link => link.getAttribute('href'))).toEqual(Array(5).fill(
      '/forms/create/guest?ref=compare_jotform',
    ))
    expect(warnings).toEqual([])
  })

  it('does not personalize an explicit editorial CTA override', async () => {
    template.value.fill_cta_url = '/solutions/hr-forms-and-recruitment'
    const html = await ssr(TemplatePage)
    user.value = { id: 13 }
    const { host, warnings } = await hydrate(TemplatePage, html)
    expect(host.querySelectorAll('a[href="/solutions/hr-forms-and-recruitment"]').length).toBeGreaterThanOrEqual(2)
    expect(warnings).toEqual([])
  })
})

describe('template hero action and compact demo preview', () => {
  const withFields = (count: number) => {
    template.value.structure = {
      title: 'Synthetic request', language: 'he', layout_rtl: true,
      properties: Array.from({ length: count }, (_, index) => ({ id: `f${index}`, name: `Field ${index}`, type: 'text' })),
    }
  }

  it('puts the use action right after the heading, before the cover and the preview', async () => {
    const html = await ssr(TemplatePage)
    const page = new DOMParser().parseFromString(html, 'text/html')
    const heading = page.querySelector('h1')!
    const heroCta = page.querySelector('[data-testid="template-hero-cta"]')!
    expect(heading.compareDocumentPosition(heroCta) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(heroCta.compareDocumentPosition(page.querySelector('#template-preview-form')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(heroCta.querySelector('a[href*="ref=compare_jotform"]')).not.toBeNull()
  })

  it('clips a long template to one screen with an inert peek and a named disclosure', async () => {
    withFields(12)
    const html = await ssr(TemplatePage)
    const server = new DOMParser().parseFromString(html, 'text/html')
    expect(server.querySelector('#template-preview-form')!.hasAttribute('inert')).toBe(true)
    const serverButton = server.querySelector('[data-testid="template-preview-expand"]')!
    expect(serverButton.getAttribute('aria-controls')).toBe('template-preview-form')
    expect(serverButton.getAttribute('aria-expanded')).toBe('false')

    const { host, warnings } = await hydrate(TemplatePage, html)
    host.querySelector<HTMLButtonElement>('[data-testid="template-preview-expand"]')!.click()
    await nextTick()
    await nextTick()
    const preview = host.querySelector<HTMLElement>('#template-preview-form')!
    expect(preview.hasAttribute('inert')).toBe(false)
    expect(host.querySelector('[data-testid="template-preview-expand"]')).toBeNull()
    expect(document.activeElement).toBe(preview)
    expect(warnings).toEqual([])
  })

  it('opens the clipped preview from a tap on the peek without moving focus', async () => {
    withFields(12)
    const { host } = await hydrate(TemplatePage, await ssr(TemplatePage))
    host.querySelector<HTMLElement>('[data-testid="template-preview-clip"]')!.click()
    await nextTick()
    expect(host.querySelector('#template-preview-form')!.hasAttribute('inert')).toBe(false)
    expect(document.activeElement).not.toBe(host.querySelector('#template-preview-form'))
  })

  it('shows a short template whole', async () => {
    withFields(3)
    const page = new DOMParser().parseFromString(await ssr(TemplatePage), 'text/html')
    expect(page.querySelector('#template-preview-form')!.hasAttribute('inert')).toBe(false)
    expect(page.querySelector('[data-testid="template-preview-expand"]')).toBeNull()
  })
})
