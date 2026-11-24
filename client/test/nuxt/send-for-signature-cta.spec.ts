import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mockComponent, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { renderToString } from '@vue/test-utils'
import { computed, createSSRApp, defineComponent, h, nextTick, reactive, type App, type PropType } from 'vue'
import SenderPage from '../../pages/features/send-for-signature.vue'

const actor = reactive({ authenticated: false, local: false })
const flags = reactive({ selfHosted: false, registration: false })
mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => actor.authenticated),
  isLocalActorMode: computed(() => actor.local),
}))
mockNuxtImport('useFeatureFlag', () => (key: string) => key === 'self_hosted' ? flags.selfHosted : flags.registration)
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appName: 'Formy', appUrl: 'https://formy.test' },
}))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useHead', () => () => {})

type LinkTarget = string | { name?: string, path?: string, query?: Record<string, string> }
mockComponent('NuxtLink', async () => {
  const { defineComponent, h } = await import('vue')
  return defineComponent({
    props: { to: { type: [String, Object] as PropType<LinkTarget>, required: true } },
    setup: (props, { slots }) => () => {
      const target = props.to
      const path = typeof target === 'string' ? target
        : target.path || (target.name === 'forms-create' ? '/forms/create' : `/${target.name}`)
      const query = typeof target === 'object' && target.query ? `?${new URLSearchParams(target.query)}` : ''
      return h('a', { href: path + query }, slots.default?.())
    },
  })
})

const template = 'work-completion-confirmation-form-template'
const Icon = defineComponent({ render: () => h('span', { 'aria-hidden': 'true' }) })
const ssr = () => renderToString(SenderPage, { global: { components: { UIcon: Icon } } })
const mounts: { app: App, host: HTMLElement }[] = []
const destinations = (host: ParentNode) => [...host.querySelectorAll<HTMLAnchorElement>(
  'a[data-testid="send-signature-start"], a[data-testid="send-signature-start-final"]',
)].map(link => link.getAttribute('href'))
const expected = (path: string) => [
  `${path}?template=${template}&ref=features_send_for_signature`,
  `${path}?template=${template}&ref=features_send_for_signature_final`,
]

beforeEach(() => {
  Object.assign(actor, { authenticated: false, local: false })
  Object.assign(flags, { selfHosted: false, registration: false })
})

afterEach(() => {
  mounts.splice(0).forEach(({ app, host }) => { app.unmount(); host.remove() })
})

function hydrate(html: string) {
  const host = document.createElement('div')
  host.innerHTML = html
  const beforeMount = destinations(host)
  document.body.appendChild(host)
  const app = createSSRApp(SenderPage)
  app.component('UIcon', Icon)
  const warnings: string[] = []
  app.config.warnHandler = message => warnings.push(message)
  mounts.push({ app, host })
  app.mount(host)
  return { host, warnings, beforeMount }
}

describe('sender CTA actual SSR and mount readiness', () => {
  it.each([false, true])('hydrates cached anonymous HTML for an owner without a stale href (self-hosted=%s)', async (selfHosted) => {
    flags.selfHosted = selfHosted
    const fallback = selfHosted ? '/login' : '/register'
    const cachedHtml = await ssr()
    actor.authenticated = true
    const ownerHtml = await ssr()
    const document = new DOMParser().parseFromString(ownerHtml, 'text/html')
    expect(destinations(document)).toEqual(expected(fallback))
    const { host, warnings, beforeMount } = hydrate(cachedHtml)
    expect(beforeMount).toEqual(expected(fallback))
    await nextTick()
    expect(destinations(host)).toEqual(expected('/forms/create'))
    expect(warnings).toEqual([])
  })

  it('keeps a usable template link while auth is pending and follows auth changes after mount', async () => {
    const { host, warnings } = hydrate(await ssr())
    await nextTick()
    expect(destinations(host)).toEqual(expected('/register'))
    actor.authenticated = true
    await nextTick()
    expect(destinations(host)).toEqual(expected('/forms/create'))
    actor.authenticated = false
    await nextTick()
    expect(destinations(host)).toEqual(expected('/register'))
    expect(warnings).toEqual([])
  })

  it('preserves local-actor and open-registration routing', async () => {
    actor.local = true
    flags.selfHosted = true
    const { host, warnings, beforeMount } = hydrate(await ssr())
    expect(beforeMount).toEqual(expected('/forms/create'))
    await nextTick()
    actor.local = false
    flags.registration = true
    await nextTick()
    expect(destinations(host)).toEqual(expected('/register'))
    expect(warnings).toEqual([])
  })
})
