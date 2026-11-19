// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'
import { FALLBACK_PLAN_MATRIX, normalizeTier } from '../../lib/billing/plan-matrix'
import { buildAuthIntention, parseAuthIntention } from '../../lib/auth/template-intent'
import { resolvePostAuthDestination } from '../../lib/auth/post-auth-destination'
import { buildCreateFormData } from '../../lib/forms/createFlow'
import { HOME_FORM_STARTERS, HOME_STARTER_SLUGS } from '../../lib/landing/home-starters.js'
import { templateStartTarget } from '../../lib/landing/template-start.js'
import { localCatalogRecords } from '../support/template-content.js'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const source = read('../../components/landing/LandingFormStarter.vue')
const descriptor = parse(source).descriptor
const homepage = parse(read('../../pages/index.vue')).descriptor
const hero = parse(read('../../components/landing/LandingHero.vue')).descriptor
const signaturePage = parse(read('../../pages/features/send-for-signature.vue')).descriptor
const catalog: Array<{ slug: string, structure: { properties: Array<{ type: string, name: string, required?: boolean }> } }> = localCatalogRecords()

const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/register', name: 'register', component: {} },
    { path: '/login', name: 'login', component: {} },
    { path: '/forms/create', name: 'forms-create', component: {} },
    { path: '/:pathMatch(.*)*', component: {} },
  ],
})

// Runs the component's real <script setup> and template with its imports
// replaced by the same modules, so the SSR markup is what a visitor gets.
function component({ free, signedIn }: { free: Vue.Ref<ReturnType<typeof normalizeTier>>, signedIn: Vue.Ref<boolean> }) {
  const script = descriptor.scriptSetup!.content
    .replace(/^[\t ]*import\s[\s\S]*?\sfrom\s+['"][^'"]+['"];?\s*$/gm, '')
  const render = new Function('Vue', compile(descriptor.template!.content, {
    mode: 'function', prefixIdentifiers: true,
  }).code)(Vue)
  return {
    props: { selfHosted: { type: Boolean, default: false } },
    setup: (props: Record<string, unknown>) => new Function(
      'computed', 'usePlanMatrix', 'defineProps', 'useCurrentActor', 'useMarketingCtaAuth',
      'HOME_FORM_STARTERS', 'templateStartTarget',
      `${script}\nreturn { free, clusters }`,
    )(
      Vue.computed,
      () => ({ free }),
      () => props,
      () => ({ isAuthenticated: Vue.ref(false), isLocalActorMode: Vue.ref(false) }),
      () => signedIn,
      HOME_FORM_STARTERS,
      templateStartTarget,
    ),
    render,
  }
}

async function renderStarter({
  selfHosted = false,
  signedIn = false,
  free = Vue.ref(normalizeTier('free')),
} = {}) {
  const app = Vue.createSSRApp(component({ free, signedIn: Vue.ref(signedIn) }), { selfHosted })
  const warnings: string[] = []
  app.config.warnHandler = message => warnings.push(message)
  app.component('NuxtLink', Vue.defineComponent({
    props: ['to'],
    setup: (props, { slots, attrs }) => () => Vue.h('a', { ...attrs, href: router.resolve(props.to).href }, slots.default?.()),
  }))
  app.component('LandingIcon', Vue.defineComponent({ setup: () => () => null }))
  const html = await renderToString(app)
  expect(warnings).toEqual([])
  return new DOMParser().parseFromString(html, 'text/html').body
}

const tiles = (body: HTMLElement) => [...body.querySelectorAll<HTMLAnchorElement>('a[data-testid^="home-start-"]')]

describe('homepage "which form do you need" grid', () => {
  it('sits right after the hero and capability strip, before the template shelf and builder', () => {
    const markup = homepage.template!.content
    expect(markup).toMatch(/<LandingHero[\s\S]*?\/>\s*<LazyLandingCapabilityChips[\s\S]*?\/>\s*<LazyLandingFormStarter[\s\S]*?\/>\s*<LazyLandingTemplateShelf[\s\S]*?\/>\s*<div id="build"/)
    expect(markup.match(/<LazyLandingFormStarter[\s\S]*?\/>/)![0]).toContain(':self-hosted="isSelfHosted"')
    expect(markup).toContain('<LazyLandingTopicHubs')
    expect(markup).toContain('<LazyLandingProofPricing')
    expect(markup).not.toMatch(/LandingBuyerJobs|LandingFlowScene|LazyLandingTemplates\b|#flow/)
    expect(source).not.toMatch(/<h1\b|<main\b|useHead|useOpnSeoMeta|useLandingMotion|useAmplitude|useCookie/)
  })

  it('server-renders twelve real forms in three clusters, each with its own sign-up ref and template', async () => {
    const body = await renderStarter()
    expect(body.querySelector('#start')?.getAttribute('aria-labelledby')).toBe('home-start-heading')
    expect([...body.querySelectorAll('#start h3')].map(h => h.textContent?.trim())).toEqual(HOME_FORM_STARTERS.map(c => c.title))
    for (const cluster of HOME_FORM_STARTERS) expect(body.querySelector(`#${cluster.anchor}`)).not.toBeNull()

    const links = tiles(body)
    expect(links).toHaveLength(12)
    expect(new Set(links.map(link => link.dataset.ref)).size).toBe(12)
    for (const [index, slug] of HOME_STARTER_SLUGS.entries()) {
      const ref = `home_start_${slug.replace(/-/g, '_')}`
      expect(links[index].getAttribute('href')).toBe(`/register?ref=${ref}&template=${slug}`)
      expect(links[index].dataset.ref).toBe(ref)
      // The ref and template survive auth exactly as the existing template intent carries them.
      expect(resolvePostAuthDestination({
        isNewUser: true, ...parseAuthIntention(buildAuthIntention(links[index].getAttribute('href')!)),
      })).toEqual({ name: 'forms-create', query: { template: slug, ref } })
    }
  })

  it('sends a signed-in visitor straight to the editor and a closed self-hosted guest to login', async () => {
    const slug = HOME_STARTER_SLUGS[0]
    const ref = `home_start_${slug.replace(/-/g, '_')}`
    expect(tiles(await renderStarter({ signedIn: true }))[0].getAttribute('href'))
      .toBe(`/forms/create?template=${slug}&ref=${ref}`)
    const selfHosted = tiles(await renderStarter({ selfHosted: true }))
    expect(selfHosted[0].getAttribute('href')).toBe(`/login?ref=${ref}&template=${slug}`)
    expect(selfHosted.map(link => link.getAttribute('href')).join(' ')).not.toContain('/register')
  })

  it('only badges a form "with signature" where its template really has a signature field', async () => {
    const body = await renderStarter()
    for (const [index, form] of HOME_FORM_STARTERS.flatMap(c => c.forms).entries()) {
      const template = catalog.find(entry => entry.slug === form.slug)!
      const badged = tiles(body)[index].textContent!.includes('עם חתימה')
      expect(badged, form.slug).toBe(Boolean(form.signature))
      if (badged) expect(template.structure.properties.some(field => field.type === 'signature'), form.slug).toBe(true)
    }
    const confirmation = catalog.find(entry => entry.slug === 'work-completion-confirmation-form-template')!
    const initialized = buildCreateFormData({ structure: confirmation.structure, sourceTemplate: confirmation.slug })
    expect(initialized.template_source.slug).toBe(confirmation.slug)
    expect(initialized.layout_rtl).toBe(true)
  })

  it('keeps the Free note on the live plan matrix, not a typed quota', async () => {
    const free = FALLBACK_PLAN_MATRIX.tiers.free
    const text = (await renderStarter()).textContent!
    expect(text).toContain('טפסים ותגובות רגילות ללא חתימה, ללא הגבלה במסלול החינמי')
    expect(text).toContain(`מכסת המסמכים החתומים במסלול החינמי היא ${free.limits.signed_submissions_limit} בחודש קלנדרי`)
    expect(source).toContain('{{ free.signedLimit }}')
    expect(source).not.toMatch(/(?:5|15) בחודש|₪|Paddle|מוסמכת|מובטח/)

    const changed = Vue.ref(normalizeTier('free', { limits: { signed_submissions_limit: 12, signed_submissions_window: 'period' } }))
    const periodText = (await renderStarter({ free: changed })).textContent!
    expect(periodText).toContain('מכסת החתימות נקבעת לפי המסלול')
    expect(periodText).not.toContain('בחודש קלנדרי')
  })

  it('has keyboard-reachable targets with visible focus and jump links to pricing and the shelf', async () => {
    const body = await renderStarter()
    expect(body.querySelector('a[href="#pricing"]')).not.toBeNull()
    expect(body.querySelector('a[href="#templates"]')).not.toBeNull()
    expect(source).toMatch(/\.lfs-tile:focus-visible\s*\{\s*outline: 2px solid/)
    expect(source).toMatch(/min-height: 4\.5rem/)
    expect(source).toContain('prefers-reduced-motion: reduce')
    expect(source).not.toMatch(/tabindex="-1"|onMounted/)
  })

  it('lets the hero clusters jump into the grid columns they name', () => {
    expect(homepage.scriptSetup!.content).toContain('const heroClusters = HOME_FORM_STARTERS.map(')
    expect(hero.template!.content).toContain(':href="`#${cluster.anchor}`"')
  })

  it('leaves the existing feature-page template start and the auth rules around it unchanged', () => {
    const slug = 'work-completion-confirmation-form-template'
    expect(signaturePage.scriptSetup!.content).toContain(`const signingTemplate = '${slug}'`)
    const context = parseAuthIntention(buildAuthIntention(`/register?template=${slug}&ref=features_send_for_signature`))
    expect(resolvePostAuthDestination(context)).toEqual({
      name: 'forms-create', query: { template: slug, ref: 'features_send_for_signature' },
    })
    expect(resolvePostAuthDestination({ ...context, isInvited: true, isNewUser: true })).toEqual({ name: 'home' })
    expect(resolvePostAuthDestination({ ...context, intendedUrl: '/forms/existing/edit' })).toBe('/forms/existing/edit')
    expect(resolvePostAuthDestination({ ...context, isNewUser: true, checkoutPlan: 'lite', checkoutYearly: true }))
      .toMatchObject({ name: 'redirect-checkout', query: { plan: 'lite', yearly: 'true' } })
  })
})
