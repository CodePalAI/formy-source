<template>
  <AppProvider>
    <div
      id="app"
      class="bg-white dark:bg-notion-dark"
    >
      <SkipLink />
      <NuxtLoadingIndicator color="#2563eb" />
      <NuxtLayout>
        <NuxtPage />
      </NuxtLayout>

      <!-- Third-party services and modals - only load when not on public form pages -->
      <ClientOnly v-if="!isPublicFormPage && !isCashCowDocument">
        <Teleport :to="adminTarget" :disabled="!utilitiesDocked" defer>
          <div
            id="admin-actions"
            :class="[
              utilitiesDocked
                ? 'flex items-center gap-1 [&_button]:min-h-11 [&_button]:min-w-11'
                : 'pointer-events-none fixed z-[9999] start-0 bottom-0 p-4 flex items-center gap-2 [&>*]:pointer-events-auto',
              { 'pointer-events-none': hasWorkbenchTools },
            ]"
          >
            <ToolsPlanTierSwitcher
              v-if="!hasWorkbenchTools"
              :compact="utilitiesDocked"
            />
            <!-- Rendered only with its button: the themed group draws a
                 bordered chip even when empty, a stray dot in the corner. -->
            <UButtonGroup v-if="isImpersonating" size="sm" class="pointer-events-auto">
              <ToolsStopImpersonation />
            </UButtonGroup>
          </div>
        </Teleport>

        <LazyVendorClarity v-if="!isMcpPrivateDocument" :hydrate-on-idle="3000" />
        <!--
          PostHog never captures without analytics consent, so a visitor who
          has not given it (every first visit) does not download the ~200KB
          SDK either. Granting consent mounts it on the spot.
        -->
        <LazyVendorPostHog v-if="!isMcpPrivateDocument && analyticsAllowed" :hydrate-on-idle="3000" />
        <LazyVendorFeatureBase v-if="!isMcpPrivateDocument" :hydrate-on-idle="4000" />
        <LazyQuickRegister :hydrate-when="shouldHydrateAuthModals" />
        <CookieConsentBanner v-if="!isMcpPrivateDocument" />
        <AiReferralConfirmation v-if="!isMcpPrivateDocument" />
      </ClientOnly>
      <ClientOnly v-if="!isMcpPrivateDocument && !isCashCowDocument">
        <LazySupportWidget :show-launcher="!hasWorkbenchTools" />
      </ClientOnly>
    </div>
  </AppProvider>
</template>

<script setup>
import SkipLink from '~/components/accessibility/SkipLink.vue'
import { shouldDeferToFormIndexing, shouldIndexDeployment } from "~/lib/seo/indexability-contract.js"
import { buildGlobalJsonLdGraph, parseOrganizationSameAs } from "~/lib/seo/global-jsonld.js"
import { normalizeBingSiteVerification } from "~/lib/seo/indexnow.js"
import { useTemplateWorkspaceDock } from "~/composables/components/useTemplateWorkspaceDock"
import { usesWorkbenchTools } from "~/lib/backoffice/workbench.js"
import { isMcpPage, mcpTelemetryBlocked } from '~/lib/mcp/privacy.js'
import { isCashCowPage } from '~/lib/cashcow/routes.js'
import { isPartnerPrivatePage } from '~/lib/fireberry/routes.js'
import { isEmployeePortalPage } from '~/lib/employees/routes.js'
import { HOME_SCREEN_HEAD_KEYS } from '~/lib/forms/form-manifest.js'

const config = useRuntimeConfig()
const route = useRoute()
const isMcpPrivateDocument = computed(() => isMcpPage(route) || mcpTelemetryBlocked())
// CashCow's settings page runs inside the merchant's store admin, and its
// connect popup carries a link credential: neither shares a document with
// analytics, chat widgets, consent prompts or account modals. The same holds
// for the Fireberry approval popup and a personal fill link, which carries a
// customer's own answers, and for a new hire's employee-onboarding link.
const isCashCowDocument = computed(() => isCashCowPage(route.path) || isPartnerPrivatePage(route.path) || isEmployeePortalPage(route.path))
const { analyticsAllowed } = useCookieConsent()
const hasWorkbenchTools = computed(() => usesWorkbenchTools(route))
const { docked: utilitiesDocked, adminTarget } = useTemplateWorkspaceDock(route)
const authStore = useAuthStore()
const isImpersonating = computed(() => authStore.isImpersonating)
const { t } = useI18n()
const { direction, language } = useAppDirection()

// Formy: Hebrew-only product mode. `useAppDirection` already locks RTL on, so
// the html `dir` and `lang` attributes are sourced from there to keep a single
// source of truth that public form pages can fall back to.
const appDir = direction
const appLang = language

// Check if current page is a public form page (for performance optimization)
const isPublicFormPage = computed(() => route.name === 'forms-slug')
// Formy: indexability is a *deploy-time* property of the build (driven by
// `NUXT_PUBLIC_APP_URL`), not a per-request property. We deliberately do NOT
// look at request headers here because SWR-cached pages would otherwise
// freeze whatever host the cache-fill request happened to carry — health
// probes and warmup hits arrive with `Host: localhost:3000`, which used to
// classify the deployment as non-production and bake a permanent
// `<meta name="robots" content="noindex, nofollow">` into the cached HTML
// served to every real visitor (this took /pricing, /templates, /privacy
// out of Google's index for a week). Trusting `appUrl` keeps the decision
// stable across cache fills and cache invalidations.
const isIndexableDeployment = computed(() => shouldIndexDeployment({
  env: config.public.env,
  host: '',
  appUrl: config.public.appUrl,
}))

// SEO and head configuration
useOpnSeoMeta({
  title: t('app.seo.title'),
  description: t('app.seo.description'),
  canonical: false,
  robots: () => {
    if (isPublicFormPage.value && shouldDeferToFormIndexing(config.public)) return null
    return isIndexableDeployment.value ? null : "noindex, nofollow"
  },
})

const appName = computed(() => config.public.appName || 'Formy')
const appStore = useAppStore()
const shouldHydrateAuthModals = computed(() => (
  appStore.quickLoginModal
  || appStore.quickRegisterModal
  || appStore.isUnauthorizedError
))
const seoOrigin = computed(() => String(config.public.appUrl || '').replace(/\/$/, ''))
const seoConfig = computed(() => config.public.seo || {})
const organizationSameAs = computed(() => parseOrganizationSameAs(seoConfig.value.organizationSameAs))

// Public assets follow `app.cdnURL` once the asset CDN is on (see
// infra/terraform/cdn_assets.tf), and the built stylesheet reaches the fonts
// by a relative path, so every @font-face URL moves with it. A <link rel=
// preload> href is a literal string that Nuxt does NOT rewrite, so it has to
// be derived from the same value — otherwise the preload points at the origin,
// misses the font the CSS actually requests, and costs a second fetch on the
// critical path instead of preventing the hero CLS it exists for.
const publicAssetBase = String(config.app.cdnURL || config.app.baseURL || '/').replace(/\/$/, '')
const rubikSubsetHref = `${publicAssetBase}/fonts/rubik/Rubik-Hebrew-Latin-subset.woff2`

const globalJsonLd = computed(() => {
  const graph = buildGlobalJsonLdGraph({
    origin: seoOrigin.value,
    appName: appName.value,
    organizationLogo: seoConfig.value.organizationLogo,
    organizationSameAs: organizationSameAs.value,
    // A public form is the customer's page: Formy's own staff and founders
    // stay off it.
    employees: isPublicFormPage.value ? [] : undefined,
    founders: isPublicFormPage.value ? [] : undefined,
    includeSoftwareApplication: !isPublicFormPage.value,
  })
  return graph ? JSON.stringify(graph) : null
})

useHead({
  titleTemplate: (titleChunk) => {
    const brand = appName.value
    if (!titleChunk) return brand
    // Avoid duplicating brand suffix when the page title already contains it.
    return titleChunk.includes(brand) ? titleChunk : `${titleChunk} - ${brand}`
  },
  meta: [
    {
      name: 'mobile-web-app-capable',
      content: 'yes'
    },
    // A public form page (pages/forms/[slug]/index.vue) replaces the status
    // bar, theme colour, app title and application name with its own, and the
    // keyed links below, so a form saved to the home screen is named after the
    // form and opens it. See lib/forms/form-manifest.js.
    {
      name: 'apple-mobile-web-app-status-bar-style',
      content: 'black-translucent'
    },
    { name: 'theme-color', content: '#2563eb', media: '(prefers-color-scheme: light)' },
    { name: 'theme-color', content: '#1e3a8a', media: '(prefers-color-scheme: dark)' },
    { name: 'apple-mobile-web-app-title', content: () => appName.value },
    { name: 'application-name', content: () => appName.value },
    { name: 'format-detection', content: 'telephone=no' },
  ],
  link: [
    {
      key: HOME_SCREEN_HEAD_KEYS.favicon,
      rel: 'icon',
      type: 'image/x-icon',
      href: '/favicon.ico'
    },
    {
      key: HOME_SCREEN_HEAD_KEYS.shortcutIcon,
      rel: 'shortcut icon',
      href: '/favicon.ico'
    },
    {
      key: HOME_SCREEN_HEAD_KEYS.appleTouchIcon,
      rel: 'apple-touch-icon',
      type: 'image/png',
      href: '/apple-touch-icon.png'
    },
    // Formy: PWA manifest. Brand-colored install banner on Android/iOS, RTL
    // start_url, Hebrew name/description. A public form page swaps in its own
    // under the same key, so its home-screen icon opens that form.
    { key: HOME_SCREEN_HEAD_KEYS.manifest, rel: 'manifest', href: '/site.webmanifest' },
    // Measurement origins are intentionally not preconnected here: even an
    // early DNS/TLS connection would disclose the visitor's IP before their
    // analytics or marketing choice. Vendors connect only after consent.
    // Primary Hebrew display font — preload the 44 KB Hebrew+Latin Rubik
    // SUBSET (not the 110 KB full variable font) so it is usually in cache
    // before first paint and the hero renders directly in Rubik. The face is
    // `font-display: swap` (css/fonts.css); when it lands late, the
    // width-matched "Rubik Fallback" face keeps the swap from re-wrapping text.
    // Carries a `key` so per-page preloads (e.g. pages/index.vue) deduplicate
    // against this one instead of emitting a second <link rel=preload>.
    {
      rel: 'preload',
      as: 'font',
      type: 'font/woff2',
      href: rubikSubsetHref,
      crossorigin: 'anonymous',
      key: 'preload-rubik',
    },
  ],
  script: [
    {
      type: 'application/ld+json',
      key: 'formy-org-jsonld',
      innerHTML: globalJsonLd,
    },
    // Speculation Rules — instruct supporting browsers (Chromium 121+,
    // currently ~70% of Israeli desktop and a growing share of Android)
    // to prerender the most likely next destinations from any page on
    // the site. With `eagerness: moderate` Chrome only triggers the
    // prerender on hover/focus or pointerdown, so we don't waste
    // bandwidth on bots or accidental hovers, but the moment the user
    // actually clicks the destination is already painted (often
    // sub-100 ms perceived navigation).
    //
    // Routes chosen are the highest-intent next steps from the home
    // page: /pricing (commercial), /templates (browse-and-explore),
    // /login (returning users). /register is intentionally omitted —
    // it auto-fires too many side effects (CSRF token, hCaptcha) on
    // load to be a safe prerender target.
    //
    // Browsers that don't understand the spec (Safari, Firefox today)
    // silently ignore the script tag, so this is purely additive.
    {
      type: 'speculationrules',
      key: 'formy-speculation-rules',
      innerHTML: JSON.stringify({
        prerender: [
          {
            source: 'list',
            urls: ['/pricing', '/templates', '/login'],
            eagerness: 'moderate',
          },
        ],
        prefetch: [
          {
            // Prefetch any same-origin link the user hovers over on
            // any page. Cheap (HTML only, no JS execution), unlike
            // prerender which fully boots the destination. Catches
            // long-tail links we didn't enumerate above.
            source: 'document',
            where: { href_matches: '/*' },
            eagerness: 'moderate',
          },
        ],
      }),
    },
  ],
  htmlAttrs: () => ({
    dir: appDir.value,
    lang: appLang.value
  }),
})

// Bing Webmaster Tools ownership. Bing reads the token from the homepage only,
// and a custom domain never renders `/` (middleware/custom-domain.global.js),
// so the tag cannot verify a customer's host. Unset: nothing is rendered.
const bingSiteVerification = computed(() => normalizeBingSiteVerification(seoConfig.value.bingSiteVerification))
useHead(() => ({
  meta: bingSiteVerification.value && route.path === '/'
    ? [{ name: 'msvalidate.01', content: bingSiteVerification.value }]
    : [],
}))
</script>
