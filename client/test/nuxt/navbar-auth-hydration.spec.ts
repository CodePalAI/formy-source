import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, createSSRApp, defineComponent, h, nextTick, reactive, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter, RouterLink } from 'vue-router'
import { mockComponent, mockNuxtImport } from '@nuxt/test-utils/runtime'
import Navbar from '../../components/global/Navbar.vue'
import { SITE_NAV_LINKS } from '../../data/site-navigation.js'

type User = { id: number, name: string, email: string, photo_url: string }
type Workspace = { id: number, name: string, plan_tier: string, is_admin: boolean }

const actor = reactive({ authenticated: false, local: false })
const route = reactive({ name: 'features-approval-workflow', path: '/features/approval-workflow' })
const flags = reactive({ selfHosted: false, billing: true, ai: true })
const user = ref<User | null>()
const workspace = ref<Workspace | null>()
const workspaces = ref<Workspace[]>([])
const actions = vi.hoisted(() => ({
  logout: vi.fn().mockResolvedValue(undefined),
  localLogout: vi.fn().mockResolvedValue(undefined),
  setCurrentId: vi.fn(),
  invalidateForms: vi.fn(),
  invalidateWorkspaces: vi.fn(),
  push: vi.fn(),
  openSettings: vi.fn(),
}))

mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => actor.authenticated),
  isLocalActorMode: computed(() => actor.local),
  logout: actions.localLogout,
}))
mockNuxtImport('useAuth', () => () => ({
  user: () => ({ data: user }),
  logout: () => ({ mutateAsync: actions.logout }),
}))
mockNuxtImport('useCurrentWorkspace', () => () => ({ current: workspace }))
mockNuxtImport('useWorkspaces', () => () => ({
  list: () => ({ data: workspaces }),
  invalidateAll: actions.invalidateWorkspaces,
}))
mockNuxtImport('useForms', () => () => ({
  detail: () => ({ data: ref(undefined) }),
  invalidateAll: actions.invalidateForms,
}))
vi.mock('~/stores/app', () => ({
  useAppStore: () => ({ setCurrentId: actions.setCurrentId }),
}))
mockNuxtImport('usePlanMatrix', () => () => ({ canUpgrade: (tier: string) => tier !== 'enterprise' }))
mockNuxtImport('useDashboardFullMode', () => () => ({ enabled: computed(() => false) }))
mockNuxtImport('useDashboardTour', () => () => ({ startTour: vi.fn() }))
mockNuxtImport('useAppModals', () => () => ({
  openUserSettings: actions.openSettings,
  openWorkspaceSettings: actions.openSettings,
}))
mockNuxtImport('useIsIframe', () => () => computed(() => false))
mockNuxtImport('useRoute', () => () => route)
mockNuxtImport('useRouter', () => () => ({ push: actions.push }))
mockNuxtImport('useFeatureFlag', () => (key: string, fallback?: unknown) =>
  key === 'self_hosted' ? flags.selfHosted : key === 'billing.enabled' ? flags.billing
    : key === 'ai_features' ? flags.ai : fallback)
mockNuxtImport('useFeatureFlagRef', () => (key: string) => computed(() =>
  key === 'self_hosted' ? flags.selfHosted : false))

// Keep the real Navbar, WorkspaceDropdown, UserDropdown and readiness helper.
// Only primitive UI, closed modals and query/provider boundaries are doubled.
vi.mock('~/components/workspaces/WorkspaceIcon.vue', () => ({
  default: { template: '<span data-workspace-icon />' },
}))
vi.mock('~/components/workspaces/CreateWorkspaceModal.vue', () => ({
  default: { props: ['modelValue'], template: '<div v-if="modelValue" data-create-modal />' },
}))
vi.mock('~/components/workspaces/settings/InviteUser.vue', () => ({
  default: { props: ['modelValue'], template: '<div v-if="modelValue" data-invite-modal />' },
}))
vi.mock('~/components/dashboard/ScrollableContainer.vue', () => ({
  default: { template: '<div><slot /></div>' },
}))
vi.mock('~/components/global/TrackClick.vue', () => ({
  default: { template: '<div><slot /></div>' },
}))
mockComponent('NuxtLink', async () => {
  const { defineComponent, h } = await import('vue')
  const { RouterLink } = await import('vue-router')
  return defineComponent({
    inheritAttrs: false,
    props: ['to', 'href'],
    setup(props, { attrs, slots }) {
      return () => props.to
        ? h(RouterLink, { ...attrs, to: props.to }, slots)
        : h('a', { ...attrs, href: props.href }, slots.default?.())
    },
  })
})
const PopoverBoundary = defineComponent({
  props: ['modelValue', 'open', 'content', 'arrow'],
  template: '<div data-workspace-popover><slot /><slot name="content" /></div>',
})
const DropdownBoundary = defineComponent({
  props: ['items', 'ui', 'arrow'],
  template: `<div data-user-menu>
    <slot />
    <template v-for="(group, groupIndex) in items" :key="groupIndex">
      <button v-for="(item, index) in group.filter(item => item.onSelect)" :key="index"
        :data-menu-action="item.label" @click="item.onSelect">{{ item.label }}</button>
    </template>
  </div>`,
})
const ButtonBoundary = defineComponent({
  inheritAttrs: false,
  props: ['to', 'label'],
  setup(props, { attrs, slots }) {
    return () => props.to
      ? h(RouterLink, { ...attrs, to: props.to }, () => [props.label, slots.default?.()])
      : h('button', attrs, [props.label, slots.default?.()])
  },
})

const cleanups: Array<() => void> = []
const destinations = [
  ['index', '/'], ['home', '/home'], ['features', '/features'], ['templates', '/templates'],
  ['pricing', '/pricing'], ['login', '/login'], ['forms-create-guest', '/forms/create/guest'],
  ['features-approval-workflow', '/features/approval-workflow'],
  ['features-digital-signature', '/features/digital-signature'],
  ['features-ai-form-builder', '/features/ai-form-builder'],
  ['templates-government', '/templates/israeli-government-forms'], ['tools', '/tools'], ['blog', '/blog'],
  ['integrations', '/integrations'], ['changelog', '/changelog'], ['solutions', '/solutions'], ['compare', '/compare'],
  ['help', '/help'], ['guides', '/guides'], ['videos', '/videos'], ['developers', '/developers'], ['about', '/about'],
  ['verify', '/verify'],
]

async function application() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: destinations.map(([name, path]) => ({ name, path, component: { template: '<div />' } })),
  })
  await router.push(route.path)
  const app = createSSRApp(Navbar)
  app.use(router)
  app.component('UButton', ButtonBoundary)
  app.component('UPopover', PopoverBoundary)
  app.component('UDropdownMenu', DropdownBoundary)
  app.config.globalProperties.$t = (key: string) => key
  const warnings: string[] = []
  app.config.warnHandler = message => warnings.push(message)
  return { app, warnings }
}

async function serverHtml() {
  const { app, warnings } = await application()
  const html = await renderToString(app)
  expect(warnings).toEqual([])
  return html
}

async function hydrate(html: string, beforeFlush?: (host: HTMLDivElement) => void) {
  const { app, warnings } = await application()
  const host = document.createElement('div')
  host.innerHTML = html
  document.body.appendChild(host)
  app.mount(host)
  cleanups.push(() => { app.unmount(); host.remove() })
  beforeFlush?.(host)
  return { host, warnings }
}

function loadOwner(id = 1) {
  user.value = { id, name: `Owner ${id}`, email: `owner-${id}@example.test`, photo_url: '/avatar.svg' }
  workspace.value = { id, name: `Workspace ${id}`, plan_tier: 'free', is_admin: true }
  workspaces.value = [workspace.value]
}

function logo(host: ParentNode) {
  return host.querySelector('nav a')?.getAttribute('href')
}

function expectGuest(host: ParentNode) {
  expect(logo(host)).toBe('/')
  expect(host.querySelector('#dropdown-menu-button')).toBeNull()
  expect(host.querySelector('[data-workspace-popover]')).toBeNull()
}

function expectOwner(host: ParentNode, id = 1) {
  expect(logo(host)).toBe('/home')
  expect(host.querySelector('#dropdown-menu-button')?.getAttribute('aria-label')).toBe(`Owner ${id}`)
  expect(host.querySelector('[data-workspace-popover]')?.textContent).toContain(`Workspace ${id}`)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('useAppStore', () => ({ setCurrentId: actions.setCurrentId }))
  Object.assign(actor, { authenticated: false, local: false })
  Object.assign(route, { name: 'features-approval-workflow', path: '/features/approval-workflow' })
  Object.assign(flags, { selfHosted: false, billing: true, ai: true })
  user.value = undefined
  workspace.value = undefined
  workspaces.value = []
})
afterEach(() => {
  cleanups.splice(0).reverse().forEach(cleanup => cleanup())
  vi.unstubAllGlobals()
})

describe('actual Navbar cached anonymous SSR hydration', () => {
  it.each([
    { language: 'he', forward: 'left' },
    { language: 'en', forward: 'right' },
  ])('points the trailing create-form arrow outward in $language', async ({ language, forward }) => {
    vi.stubGlobal('useI18n', () => ({ locale: ref(language), t: (key: string) => key }))
    const host = document.createElement('div')
    host.innerHTML = await serverHtml()
    const button = host.querySelector('a[href="/forms/create/guest"]')

    expect(button).not.toBeNull()
    expect(button?.getAttribute('trailing-icon')).toBe(`i-heroicons-arrow-${forward}`)
    expect(button?.getAttribute('leading-icon')).toBeNull()
  })

  it.each([undefined, null])('keeps cached guest %s logo and workspace markup stable until mount', async (value) => {
    user.value = value
    const cached = await serverHtml()
    actor.authenticated = true
    loadOwner()
    const { host, warnings } = await hydrate(cached, expectGuest)
    await nextTick()
    expectOwner(host)
    expect(warnings).toEqual([])
  })

  it('renders the same public SSR with an authenticated user and workspace already cached', async () => {
    const anonymous = await serverHtml()
    actor.authenticated = true
    loadOwner()
    expect(await serverHtml()).toBe(anonymous)
  })

  it('waits for real query data after mount rather than inventing a user or workspace', async () => {
    const cached = await serverHtml()
    actor.authenticated = true
    const { host, warnings } = await hydrate(cached)
    await nextTick()
    expectGuest(host)
    loadOwner()
    await nextTick()
    expectOwner(host)
    expect(warnings).toEqual([])
  })

  it('keeps a failed or absent user load anonymous without modifying raw query state', async () => {
    actor.authenticated = true
    const { host, warnings } = await hydrate(await serverHtml())
    await nextTick()
    expectGuest(host)
    expect(user.value).toBeUndefined()
    expect(workspace.value).toBeUndefined()
    expect(warnings).toEqual([])
  })

  it('removes stale personal UI on logout and displays the replacement account without mutating queries', async () => {
    const cached = await serverHtml()
    actor.authenticated = true
    loadOwner()
    const { host, warnings } = await hydrate(cached)
    await nextTick()
    expectOwner(host)
    const previousUser = user.value
    const previousWorkspace = workspace.value
    actor.authenticated = false
    await nextTick()
    expectGuest(host)
    expect(user.value).toBe(previousUser)
    expect(workspace.value).toBe(previousWorkspace)
    loadOwner(2)
    actor.authenticated = true
    await nextTick()
    expectOwner(host, 2)
    expect(host.textContent).not.toContain('Owner 1')
    expect(warnings).toEqual([])
  })

  it('resets readiness for a fresh Navbar instance', async () => {
    const cached = await serverHtml()
    actor.authenticated = true
    loadOwner()
    const first = await hydrate(cached)
    await nextTick()
    expectOwner(first.host)
    const second = await hydrate(cached, expectGuest)
    await nextTick()
    expectOwner(second.host)
    expect([...first.warnings, ...second.warnings]).toEqual([])
  })

  it('preserves stable local-actor SSR and immediate first-render personalization', async () => {
    Object.assign(actor, { authenticated: true, local: true })
    loadOwner()
    const html = await serverHtml()
    expectOwner(new DOMParser().parseFromString(html, 'text/html'))
    const { host, warnings } = await hydrate(html)
    expectOwner(host)
    await nextTick()
    expect(warnings).toEqual([])
  })

  it.each([['home', '/home'], ['login', '/login']])('preserves nonmarketing %s SSR behavior', async (name, path) => {
    Object.assign(route, { name, path })
    actor.authenticated = true
    loadOwner()
    const html = await serverHtml()
    expectOwner(new DOMParser().parseFromString(html, 'text/html'))
    const { host, warnings } = await hydrate(html)
    expectOwner(host)
    await nextTick()
    expect(warnings).toEqual([])
  })

  it.each([undefined, null])('preserves the existing nullish guest presentation for %s', async (value) => {
    user.value = value
    const html = await serverHtml()
    const { host, warnings } = await hydrate(html)
    await nextTick()
    expectGuest(host)
    // The site menu does not depend on who is signed in, so the cached guest
    // HTML and every hydrated state carry the same links.
    expect(host.querySelector('#site-nav-product-panel a[href="/features/ai-form-builder"]')).not.toBeNull()
    expect(host.querySelector('nav > div > div:first-child a[href="/pricing"]') !== null).toBe(value === null)
    expect(user.value).toBe(value)
    expect(warnings).toEqual([])
  })

  const menuLinks = (root: ParentNode) => [...root.querySelectorAll('a')].map(anchor => anchor.getAttribute('href'))

  it('server-renders the grouped menu on a marketing page: groups from lg, one button from md, the row below', async () => {
    const ssr = new DOMParser().parseFromString(await serverHtml(), 'text/html')
    const groups = ssr.querySelector('#site-nav-product-button')!.closest('ul')!
    expect(groups.getAttribute('class')).toBe('hidden items-center gap-x-1 lg:flex')
    expect(menuLinks(groups)).toEqual(SITE_NAV_LINKS.map(link => link.to))
    const bar = groups.parentElement!
    expect(bar.getAttribute('class')).toContain('hidden md:flex')

    // md to lg: the bar keeps one row, and one button opens every group.
    const barToggle = bar.querySelector('[aria-controls="site-nav-bar-sheet-panel"]')!
    expect(barToggle.closest('.lg\\:hidden')).not.toBeNull()
    expect(barToggle.textContent).toContain('תפריט')
    expect(menuLinks(ssr.getElementById('site-nav-bar-sheet-panel')!)).toEqual(SITE_NAV_LINKS.map(link => link.to))

    // Below md: the row, led by the same menu.
    const row = ssr.querySelector('.navbar-mobile-links')!.closest('.md\\:hidden')!
    const toggle = row.querySelector('[data-site-nav-sheet-toggle]')!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.textContent).toContain('תפריט')
    const sheet = ssr.getElementById(toggle.getAttribute('aria-controls')!)!
    expect(sheet.id).toBe('site-nav-sheet-panel')
    expect(sheet.getAttribute('style')).toContain('display:none')
    expect(menuLinks(sheet)).toEqual(SITE_NAV_LINKS.map(link => link.to))
  })

  it('gives a page without the link row the same menu from md', async () => {
    Object.assign(route, { name: 'verify', path: '/verify' })
    const ssr = new DOMParser().parseFromString(await serverHtml(), 'text/html')
    expect(ssr.querySelector('.navbar-mobile-links')).toBeNull()
    expect(ssr.getElementById('site-nav-sheet-panel')).toBeNull()
    const toggle = ssr.querySelector('[aria-controls="site-nav-bar-sheet-panel"]')!
    expect(toggle.closest('.lg\\:hidden')).not.toBeNull()
    expect(toggle.closest('.md\\:flex')).not.toBeNull()
    expect(menuLinks(ssr.getElementById('site-nav-bar-sheet-panel')!)).toEqual(SITE_NAV_LINKS.map(link => link.to))
    expect(menuLinks(ssr.querySelector('#site-nav-product-button')!.closest('ul')!)).toEqual(SITE_NAV_LINKS.map(link => link.to))
  })

  it.each([false, true])('preserves self-host=%s guest entry and crawlable mobile hubs', async (selfHosted) => {
    flags.selfHosted = selfHosted
    const html = await serverHtml()
    const ssr = new DOMParser().parseFromString(html, 'text/html')
    expect(ssr.querySelector('a[href="/forms/create/guest"]') !== null).toBe(!selfHosted)
    const expectedHubs = ['/features', '/templates', '/features/digital-signature', '/templates/israeli-government-forms', '/tools', '/blog', '/pricing']
    const links = (host: ParentNode) => [...host.querySelectorAll('.navbar-mobile-links a')].map(anchor => anchor.getAttribute('href'))
    expect(links(ssr)).toEqual(expectedHubs)
    actor.authenticated = true
    loadOwner()
    const { host, warnings } = await hydrate(html)
    expect(links(host)).toEqual(expectedHubs)
    await nextTick()
    expectOwner(host)
    expect(links(host)).toEqual(expectedHubs)
    expect(warnings).toEqual([])
  })

  it('retains the real workspace switch and user-menu logout callbacks after readiness', async () => {
    const cached = await serverHtml()
    actor.authenticated = true
    loadOwner()
    workspaces.value.push({ id: 2, name: 'Second workspace', plan_tier: 'basic', is_admin: true })
    const { host, warnings } = await hydrate(cached)
    await nextTick()
    const switchButton = [...host.querySelectorAll<HTMLButtonElement>('[data-workspace-popover] button')]
      .find(button => button.textContent === 'Second workspace')
    expect(switchButton).toBeDefined()
    switchButton!.click()
    expect(actions.setCurrentId).toHaveBeenCalledWith(2)
    expect(actions.invalidateForms).toHaveBeenCalledOnce()
    expect(actions.push).toHaveBeenCalledWith({ name: 'home' })
    host.querySelector<HTMLButtonElement>('[data-menu-action="dashboard.user.logout"]')!.click()
    expect(actions.logout).toHaveBeenCalledOnce()
    expect(actions.localLogout).not.toHaveBeenCalled()
    expect(warnings).toEqual([])
  })

  it('preserves the local-provider logout action', async () => {
    Object.assign(actor, { authenticated: true, local: true })
    loadOwner()
    const { host, warnings } = await hydrate(await serverHtml())
    host.querySelector<HTMLButtonElement>('[data-menu-action="dashboard.user.logout"]')!.click()
    expect(actions.localLogout).toHaveBeenCalledOnce()
    expect(actions.logout).not.toHaveBeenCalled()
    expect(warnings).toEqual([])
  })
})
