import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, type PropType } from 'vue'
import { enableAutoUnmount, mount, renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import LandingHero from '../../components/landing/LandingHero.vue'
import LandingBuildScene from '../../components/landing/LandingBuildScene.vue'
import { useLandingContent } from '../../composables/useLandingContent.js'
import { HOME_FORM_STARTERS } from '../../lib/landing/home-starters.js'

const actor = vi.hoisted(() => ({ authenticated: false, local: false }))
enableAutoUnmount(afterEach)

mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => actor.authenticated),
  isLocalActorMode: computed(() => actor.local),
}))
vi.mock('~/composables/useLandingMotion', () => ({
  useLandingMotion: () => ({ register: vi.fn(), isEnabled: () => false }),
}))
vi.mock('~/composables/useRenderDiagnostics', () => ({
  useRenderDiagnostics: vi.fn(),
}))
vi.mock('~/composables/useHomePerfDebugFlag', () => ({
  useHomePerfDebugFlag: () => ({ value: false }),
}))

type LinkTarget = string | {
  name?: string
  path?: string
  query?: Record<string, string>
}

const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<LinkTarget>, required: true } },
  setup: (props, { slots }) => () => h('a', {
    'data-target': JSON.stringify(props.to),
  }, slots.default?.()),
})

const content = useLandingContent()
const primaryCta = { to: { name: 'register' }, label: 'יצירת טופס' }
const ctaWithRef = (ref: string) => ({ name: 'register', query: { ref } })
const global = { stubs: { NuxtLink: LinkStub, LandingIcon: true } }
const heroProps = { primaryCta, ctaWithRef, channels: content.heroChannels, clusters: HOME_FORM_STARTERS, templateCount: 223 }

function parseBody(html: string) {
  return new DOMParser().parseFromString(html, 'text/html').body
}

function expectVisibleDisclosure(body: HTMLElement, id: string, text: string) {
  const label = body.querySelector(`[data-testid="${id}"]`)
  expect(label).not.toBeNull()
  expect(label?.textContent).toContain(text)
  expect(label?.closest('[hidden], [aria-hidden="true"], .sr-only, .hidden')).toBeNull()
}

function linkTargets(body: HTMLElement) {
  return [...body.querySelectorAll('a[data-target]')]
    .map(link => JSON.parse(link.getAttribute('data-target') || 'null'))
}

beforeEach(() => {
  Object.assign(actor, { authenticated: false, local: false })
})

describe('homepage illustration boundaries', () => {
  it('server-renders the hero as fictional data, not a completed customer signature', async () => {
    const body = parseBody(await renderToString(LandingHero, {
      props: heroProps,
      global,
    }))

    expectVisibleDisclosure(body, 'landing-hero-illustration-label', 'הנתונים והחתימה בדויים')
    expect(body.textContent).toContain('לא מסמך של לקוח ולא חתימה שהושלמה')
    expect(body.textContent).toContain('roni@example.test')
    expect(body.textContent).toContain('מספר לדוגמה')
    expect(body.textContent).not.toMatch(/example\.co\.il|050-123-4567/)
    expect(body.querySelector('[data-testid="landing-hero-brandline"]')?.textContent).toContain('יותר מ-200 טפסים מוכנים')
    expect([...body.querySelectorAll('.lh-cluster')].map(link => link.getAttribute('href')))
      .toEqual(['#start-customers', '#start-field', '#start-team'])
    expect(body.querySelectorAll('.lh-channels-label')).toHaveLength(2)
    expect(body.querySelector('[data-lh-chip="signature"]')?.hasAttribute('disabled')).toBe(true)
    expect(body.querySelector('script[type="application/ld+json"]')).toBeNull()
  })

  it.each([
    { name: 'guest', authenticated: false, local: false, create: { name: 'forms-create-guest', query: { from: 'hero', ref: 'home_hero_demo_create' } }, blank: { name: 'forms-create-guest', query: { base: 'blank', ref: 'home_hero_demo_blank' } } },
    { name: 'authenticated', authenticated: true, local: false, create: { name: 'forms-create', query: { from: 'hero' } }, blank: { name: 'forms-create' } },
    { name: 'local', authenticated: false, local: true, create: { name: 'forms-create', query: { from: 'hero' } }, blank: { name: 'forms-create' } },
  ])('preserves the $name hero create and blank-form handoffs', async (mode) => {
    Object.assign(actor, mode)
    const body = parseBody(await renderToString(LandingHero, {
      props: heroProps,
      global,
    }))

    // Cached HTML is the signed-out page: the guest editor, which forwards a
    // signed-in visitor to the real builder with the query intact.
    const ssrCreate = mode.local ? mode.create : { name: 'forms-create-guest', query: { from: 'hero', ref: 'home_hero_demo_create' } }
    const ssrBlank = mode.local ? mode.blank : { name: 'forms-create-guest', query: { base: 'blank', ref: 'home_hero_demo_blank' } }
    expect(linkTargets(body)).toContainEqual(ssrCreate)
    expect(linkTargets(body)).toContainEqual(ssrBlank)
    expect(linkTargets(body)).toContainEqual(ctaWithRef('home_hero_primary'))
    const wrapper = mount(LandingHero, {
      props: heroProps,
      global,
    })
    await nextTick()
    const mountedBody = parseBody(wrapper.html())
    expect(linkTargets(mountedBody)).toContainEqual(mode.create)
    expect(linkTargets(mountedBody)).toContainEqual(mode.blank)
    expect(linkTargets(mountedBody)).toContainEqual(ctaWithRef('home_hero_primary'))
  })

  it('labels the sample editor without pretending its illustration sends a response', async () => {
    const body = parseBody(await renderToString(LandingBuildScene, {
      props: { primaryCta, ctaWithRef, phases: content.buildPhases },
      global,
    }))

    expectVisibleDisclosure(body, 'landing-build-illustration-label', 'המחשת העורך עם נתונים בדויים')
    expect(body.textContent).toContain('ההמחשה אינה שולחת תגובה')
    expect(body.textContent).toContain('roni@example.test')
    expect(body.textContent).not.toContain('roni@example.co.il')
    expect(linkTargets(body)).toContainEqual(ctaWithRef('home_build_cta'))
  })
})
