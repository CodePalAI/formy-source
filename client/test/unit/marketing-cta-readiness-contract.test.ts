import { readFileSync, readdirSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
// document-studio.vue has no account CTA: the pilot opens by arrangement, so its
// only action is the contact form, which does not depend on who is signed in.
const featurePages = readdirSync(new URL('../../pages/features/', import.meta.url))
  .filter(path => path.endsWith('.vue') && !['send-for-signature.vue', 'document-studio.vue'].includes(path))
  .map(path => `pages/features/${path}`)
const pages = [
  ...featurePages,
  'pages/compare/index.vue',
  'pages/solutions/index.vue',
  'pages/blog/index.vue',
  'pages/pricing.vue',
  'pages/templates/israeli-government-forms.vue',
  'pages/templates/survey-templates.vue',
  ...[
    'index', 'price-quote-generator', 'signature-maker', 'signature-verification',
    'tax-credit-points-calculator', 'work-hours-calculator',
  ].map(slug => `pages/tools/${slug}.vue`),
]
const shared = ['components/landing/LandingHero.vue', 'components/tools/BusinessNextStep.vue']

describe('public marketing CTA readiness contract', () => {
  it.each(pages)('%s uses the shared presentation gate with its existing actor refs', (path) => {
    const script = parse(read(path)).descriptor.scriptSetup?.content
    expect(script).toBeDefined()
    expect(script).toContain('const { isAuthenticated, isLocalActorMode } = useCurrentActor()')
    expect(script).toContain('const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })')
    expect(script).toContain('if (shouldGoDashboard.value)')
    expect(script).not.toMatch(/is(?:LocalActorMode|Authenticated)\.value\s*\|\|\s*is(?:LocalActorMode|Authenticated)\.value/)
  })

  it.each(shared)('%s gates only presentation with the existing actor refs', (path) => {
    const script = parse(read(path)).descriptor.scriptSetup?.content
    expect(script).toContain('useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })')
    expect(script).not.toMatch(/is(?:LocalActorMode|Authenticated)\.value\s*\|\|\s*is(?:LocalActorMode|Authenticated)\.value/)
  })

  it('does not turn action-time billing authentication into presentation readiness', () => {
    // The cards and the comparison table share one CTA composable; it reads
    // authentication when the button is pressed.
    const cta = read('composables/usePlanCta.js')
    expect(cta).not.toContain('useMarketingCtaAuth')
    expect(cta).toContain('const isSignedIn = computed(() => isLocalActorMode.value || isAuthenticated.value)')
    expect(cta.slice(cta.indexOf('const onCtaClick'))).toContain('isSignedIn.value')

    for (const path of ['components/pricing/Tiers.vue', 'components/pricing/PricingCompare.vue']) {
      const script = parse(read(path)).descriptor.scriptSetup!.content
      expect(script, path).not.toContain('useMarketingCtaAuth')
      expect(script, path).toContain('usePlanCta({')
    }
  })

  it('keeps the helper independent of providers, shared state, routing, storage and telemetry', () => {
    const helper = read('composables/useMarketingCtaAuth.js')
    expect(helper).toContain("import { computed, onMounted, ref } from 'vue'")
    expect(helper).not.toMatch(/useCurrentActor|useAuth|useState|useRouter|navigateTo|fetch|localStorage|sessionStorage|track|capture/)
  })
})
