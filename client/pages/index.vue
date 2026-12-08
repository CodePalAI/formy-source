<template>
  <div
    ref="landingRootRef"
    dir="rtl"
    class="lp-root relative isolate min-h-dvh overflow-x-clip bg-surface text-ink-800"
  >
    <!-- Atmosphere — soft brand-blue and cyan glows -->
    <div
      aria-hidden="true"
      class="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
    >
      <div class="lp-glow lp-glow-brand" />
      <div class="lp-glow lp-glow-accent" />
    </div>

    <!--
      Sticky header — single, quiet line.
      Stays transparent above the fold; on scroll fades in a frosted white
      surface with a hairline rule. No progress bar, no double-stacked
      logo, no gradient pills. Confidence through restraint.
    -->
    <header
      :class="[
        'lp-header sticky top-0 z-40 t-default',
        headerScrolled
          ? 'border-b border-ink-100 bg-white/80 backdrop-blur-xl'
          : 'border-b border-transparent bg-transparent',
      ]"
      role="banner"
    >
      <div
        class="mx-auto flex h-14 w-full max-w-7xl items-center justify-between gap-3 px-4 sm:gap-4 sm:px-6 lg:px-10"
      >
        <NuxtLink
          :to="{ name: 'index' }"
          class="group flex shrink-0 items-center gap-2 hover:no-underline"
          :aria-label="appName"
        >
          <span
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white ring-1 ring-ink-100 shadow-sm"
          >
            <img
              src="/img/logo-96.png"
              alt=""
              aria-hidden="true"
              class="h-4 w-4 object-contain"
              width="16"
              height="16"
              decoding="async"
              loading="eager"
            >
          </span>
          <span class="hidden whitespace-nowrap text-[15px] font-semibold tracking-tight text-ink-900 lg:inline">
            {{ appName }}
          </span>
        </NuxtLink>

        <!--
          The site menu (data/site-navigation.js). From `lg` its groups open
          from buttons in this bar; below it, where the bar has room for the
          logo and the call to action only, one "תפריט" button at the start
          opens every group at once. Both halves are in the server-rendered
          HTML.
        -->
        <nav
          id="primary-navigation"
          tabindex="-1"
          aria-label="ניווט ראשי"
          class="lp-nav order-first flex items-center text-[13.5px] font-medium text-ink-600 lg:order-none"
        >
          <SiteNavMenu
            class="lp-nav-menu"
            list-class="hidden items-center gap-6 lg:flex"
            trigger-class="lp-nav-link inline-flex cursor-pointer items-center gap-1"
            id-prefix="lp-nav"
          >
            <li><a href="#pricing" class="lp-nav-link text-ink-600">מחירים</a></li>
            <li><a href="#contact" class="lp-nav-link text-ink-600">צרו קשר</a></li>
          </SiteNavMenu>
          <SiteNavSheet
            class="lg:hidden"
            id-prefix="lp-nav-sheet"
            :extra-links="navSheetExtraLinks"
          />
        </nav>

        <div class="ms-auto flex min-w-0 items-center gap-2 lg:ms-0">
          <NuxtLink
            v-if="secondaryCta"
            :to="secondaryCta.to"
            class="hidden h-10 items-center justify-center rounded-full border border-brand-200/80 bg-white px-4 text-[13.5px] font-medium text-brand-700 t-fast hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-brand-500 sm:inline-flex"
          >
            {{ secondaryCta.label }}
          </NuxtLink>
          <NuxtLink
            :to="primaryCta.to"
            class="inline-flex h-10 max-w-[11rem] min-w-0 items-center justify-center gap-1.5 rounded-full bg-brand-600 px-3.5 text-[13.5px] font-semibold text-white shadow-[0_6px_18px_-6px_rgba(37,99,235,0.55)] t-fast hover:bg-brand-700 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-brand-500 sm:max-w-none sm:px-4"
          >
            <svg
              viewBox="0 0 24 24"
              class="h-4 w-4"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="7" height="9" rx="1.5" />
              <rect x="14" y="3" width="7" height="5" rx="1.5" />
              <rect x="14" y="12" width="7" height="9" rx="1.5" />
              <rect x="3" y="16" width="7" height="5" rx="1.5" />
            </svg>
            <span class="truncate">{{ primaryCta.label }}</span>
          </NuxtLink>
        </div>
      </div>
    </header>

    <main id="main" tabindex="-1" class="relative">
      <LandingHero
        :primary-cta="primaryCta"
        :cta-with-ref="ctaWithRef"
        :channels="content.heroChannels"
        :clusters="heroClusters"
        :template-count="templateShelf?.total ?? null"
        :show-free-note="!isSelfHosted"
        :hero-cta-label="isSelfHosted ? null : 'בונים טופס עם AI, בחינם'"
        :show-guest-try="!isSelfHosted"
      />

      <LazyLandingCapabilityChips
        hydrate-never
        :chips="content.capabilityChips"
        :self-hosted="isSelfHosted"
      />

      <LazyLandingFormStarter
        :hydrate-on-visible="belowFoldHydration"
        :self-hosted="isSelfHosted"
      />

      <LazyLandingTemplateShelf
        :hydrate-on-visible="belowFoldHydration"
        :shelf="templateShelf"
        :status="templateShelfStatus"
        :self-hosted="isSelfHosted"
        @load="loadTemplateShelf"
      />

      <div id="build" class="scroll-mt-24" data-reveal data-reveal-delay="50">
        <LazyLandingBuildScene
          :hydrate-on-visible="belowFoldHydration"
          :phases="content.buildPhases"
          :primary-cta="buildSceneCta"
          :cta-with-ref="buildSceneCtaWithRef"
        />
      </div>

      <div data-reveal data-reveal-delay="200">
        <LazyLandingTopicHubs hydrate-never />
      </div>

      <div data-reveal data-reveal-delay="220">
        <LazyLandingProofPricing
          :hydrate-on-visible="belowFoldHydration"
          :capabilities="content.capabilities"
          :primary-cta="primaryCta"
          :cta-with-ref="ctaWithRef"
          :self-hosted="isSelfHosted"
        />
      </div>

      <div data-reveal data-reveal-delay="230">
        <LazyLandingFaq
          hydrate-never
          :items="content.faq"
        />
      </div>

      <div data-reveal data-reveal-delay="240">
        <LazyLandingContact
          :hydrate-on-visible="belowFoldHydration"
          :app-name="appName"
          :primary-cta="primaryCta"
          :cta-with-ref="ctaWithRef"
        />
      </div>

      <ContentProvenanceNote class="mx-auto max-w-7xl px-5 pb-12 text-sm leading-6 text-ink-600 sm:px-6 lg:px-10" :last-verified="null" />
    </main>

    <div data-reveal data-reveal-delay="260">
      <LazySiteFooter :hydrate-on-visible="belowFoldHydration" />
    </div>
  </div>
</template>

<script setup>
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import LandingHero from '~/components/landing/LandingHero.vue'
import SiteNavMenu from '~/components/global/SiteNavMenu.vue'
import SiteNavSheet from '~/components/global/SiteNavSheet.vue'
import { useLandingContent } from '~/composables/useLandingContent'
import { useReveal } from '~/composables/useReveal'
import { useRenderDiagnostics } from '~/composables/useRenderDiagnostics'
import { useHomePerfDiagnostics } from '~/composables/useHomePerfDiagnostics'
import { useHomePerfDebugFlag } from '~/composables/useHomePerfDebugFlag'
import { HOME_FORM_STARTERS } from '~/lib/landing/home-starters.js'
import { buildFormySoftwareApplicationCore } from '~/lib/seo/global-jsonld.js'

definePageMeta({
  layout: 'landing',
  middleware: ['root-redirect'],
  pageTransition: false,
  layoutTransition: false,
})

const runtimeConfig = useRuntimeConfig()
const landingRootRef = ref(null)
const belowFoldHydration = { rootMargin: '640px 0px', threshold: 0.01 }

const homePerfDebug = useHomePerfDebugFlag()
const perfDiagnostics = useHomePerfDiagnostics({
  enabled: () => homePerfDebug.value,
  scope: 'home',
})
useRenderDiagnostics('HomePage', {
  enabled: () => homePerfDebug.value,
  maxLogs: 120,
})
useReveal({ root: () => landingRootRef.value })

onMounted(() => {
  perfDiagnostics.logMark('mounted', {
    path: import.meta.client ? window.location.pathname : '/',
    debug: homePerfDebug.value,
  })
})

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
// In self-hosted mode public registration is blocked by the `self-hosted`
// route middleware, so a CTA that points to /register would silently redirect
// home. Detect it once here and adapt the hero CTAs accordingly. The
// Formy-specific `allow_public_registration` override re-opens /register on
// self-hosted instances that explicitly opt in, so treat that as "not gated".
const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)

// Sticky-header scroll state (SSR-safe).
//
// A single rAF-throttled scroll listener flips `headerScrolled` once the
// user passes an 8px threshold, which fades in the frosted backdrop +
// hairline rule. Cheap and reactive — at most a handful of patches per
// scroll session.
const headerScrolled = ref(false)

watch(headerScrolled, (next, prev) => {
  if (!import.meta.client) return
  if (next === prev) return
  perfDiagnostics.logMark('header-scroll-threshold', {
    active: next,
    scrollY: Math.round(window.scrollY || 0),
  })
})

if (import.meta.client) {
  let rafId = 0

  const flush = () => {
    rafId = 0
    const next = (window.scrollY || 0) > 8
    if (next !== headerScrolled.value) headerScrolled.value = next
  }

  const schedule = () => {
    if (rafId) return
    rafId = window.requestAnimationFrame(flush)
  }

  onMounted(() => {
    flush()
    window.addEventListener('scroll', schedule, { passive: true })
  })

  onBeforeUnmount(() => {
    if (rafId) window.cancelAnimationFrame(rafId)
    window.removeEventListener('scroll', schedule)
  })
}

const primaryCta = computed(() => {
  if (isSelfHosted.value) {
    // No public sign-up on self-hosted instances — send guests to login,
    // which is the only path that can actually reach the form builder.
    return {
      to: { name: 'login', query: { ref: 'home_hero' } },
      label: 'כניסה ליצירת טופס'
    }
  }

  return {
    to: { name: 'register', query: { ref: 'home_hero' } },
    label: 'התחילו עכשיו בחינם'
  }
})

const secondaryCta = computed(() => {
  // On self-hosted the primary CTA already points to login; avoid duplicating
  // the same destination as a secondary action.
  if (isSelfHosted.value) return null

  return {
    to: { name: 'login' },
    label: 'התחברות'
  }
})

// The narrow-screen menu ends with this page's own sections, and with sign-in,
// which the bar hides below `sm` to keep room for the call to action.
const navSheetExtraLinks = computed(() => [
  { href: '#pricing', label: 'מחירים' },
  { href: '#contact', label: 'צרו קשר' },
  ...(secondaryCta.value ? [{ to: secondaryCta.value.to, label: secondaryCta.value.label }] : []),
])

// "Try our editor" opens the editor itself: the guest builder needs no
// account until the visitor publishes. Self-hosted instances have no guest
// builder, so that section keeps the main call to action there.
const buildSceneCta = computed(() => (isSelfHosted.value
  ? primaryCta.value
  : { to: { name: 'forms-create-guest' }, label: 'פותחים את העורך, בלי הרשמה' }))

const buildSceneCtaWithRef = refName => (isSelfHosted.value
  ? ctaWithRef(refName)
  : { name: 'forms-create-guest', query: { ref: refName } })

const ctaWithRef = (refName) => {
  const base = primaryCta.value.to
  if (typeof base === 'string') {
    return { path: base, query: { ref: refName } }
  }
  return { ...base, query: { ...(base.query || {}), ref: refName } }
}

// SEO: Hebrew-first landing page meta (OpenGraph + Twitter + canonical + JSON-LD)
// Brand-defense: the home-page <title> bridges BOTH writing systems of the brand
// — Latin "Formy" AND Hebrew "פורמי" — so Google ties one entity to both brand
// queries ('formy' and 'פורמי') and reinforces the site name (Google's site-name
// system reads the home-page <title> alongside og:site_name + the WebSite schema).
const seoTitle = computed(() => `${appName.value} (פורמי) | טופס דיגיטלי עם חתימה דיגיטלית בעברית`)
const seoDescription = 'טופס דיגיטלי עם חתימה דיגיטלית בעברית: בונים בדקות, שולחים קישור, הלקוח ממלא וחותם מהנייד ואתם מקבלים PDF מההגשה ואוטומציות. בחינם, בלי כרטיס אשראי.'
const seoKeywords = 'טופס דיגיטלי עם חתימה דיגיטלית, טפסים דיגיטליים עם חתימה, טופס עם חתימה דיגיטלית, חתימה דיגיטלית, חתימה אלקטרונית, איסוף חתימות אונליין, החתמה מרחוק, טפסים דיגיטליים, מערכת ליצירת טפסים, בניית טפסים, טופס מקוון, טפסים בעברית, מילוי טפסים מהנייד, טופס PDF, טופס 101 דיגיטלי, חוזה דיגיטלי, הסכם דיגיטלי, אוטומציות טפסים, Formy'
const seoOrigin = computed(() => (runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const seoCanonical = computed(() => (seoOrigin.value ? `${seoOrigin.value}/` : '/'))
const seoImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  keywords: seoKeywords,
  ogTitle: seoTitle,
  ogDescription: seoDescription,
  ogType: 'website',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: seoCanonical,
  ogImage: seoImage,
  ogImageAlt: () => `${appName.value} — טופס דיגיטלי עם חתימה דיגיטלית בעברית`,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  twitterImage: seoImage,
})

useHead({
  meta: [
    // Tint mobile browser chrome to match the page surface so iOS / Android
    // don't draw a white seam above the hero.
    { name: 'theme-color', content: '#ffffff' },
  ],
  link: [
    { rel: 'canonical', href: seoCanonical, key: 'canonical' },
    // Rubik woff2 preload lives in app.vue (keyed `preload-rubik`) so every
    // route benefits, not just the home page. Don’t emit a duplicate here.
  ],
  script: [
    {
      type: 'application/ld+json',
      key: 'home-software-app-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        // Organization + WebSite are defined once globally in app.vue
        // (#organization / #website). We don't redefine them here to avoid a
        // thinner duplicate node being merged over the richer global one;
        // the SoftwareApplication below links up via provider @id reference.
        // Its name, Hebrew alternateName, one-line description and category
        // are the shared core /about uses too (one `@id` for the product).
        '@graph': [
          {
            ...buildFormySoftwareApplicationCore({ origin: seoOrigin.value, appName: appName.value }),
            featureList: [
              'חתימה דיגיטלית וחתימה אלקטרונית בתוך הטופס',
              'יצירת טפסים דיגיטליים בעברית',
              'מילוי וחתימה מהנייד והפקת PDF מההגשה',
              'אוטומציות, Webhooks ואינטגרציות עסקיות',
              'תבניות לחוזים, הצהרות, טופסי הרשמה וסקרים',
            ],
            offers: {
              '@type': 'Offer',
              price: '0',
              priceCurrency: 'ILS',
            },
          },
        ],
      })),
    },
  ],
})

const content = useLandingContent()

// The hero's three clusters jump into the starter grid's columns.
const heroClusters = HOME_FORM_STARTERS.map(({ key, anchor, title, examples, icon }) => ({
  key, anchor, title, examples, icon,
}))

// The live template shelf. The server renders it into the page (crawlable
// cards, the real count in the hero, no layout shift); a client-side visit
// fetches it only when the shelf nears the viewport, because the catalog
// brings the large Hebrew template content with it. A failed request leaves
// null, and every consumer then falls back to a plain link to /templates.
//
// Awaited so the page is an async boundary on both sides. Unawaited, the
// server-only prefetch makes it one on the server alone, and every `useId()`
// below it (the footer, the org band) hydrates with a different id. The
// client never fetches here, so the await resolves at once.
const {
  data: templateShelf,
  status: templateShelfStatus,
  execute: loadTemplateShelf,
} = await useAsyncData(
  'home-template-shelf',
  nuxtApp => import('~/lib/templates/home-shelf-loader.js')
    .then(module => nuxtApp.runWithContext(() => module.loadHomeTemplateShelf()))
    .catch(() => null),
  { lazy: true, default: () => null, immediate: import.meta.server },
)

// ItemList JSON-LD for the template shelf: exactly the cards its default
// chip renders, each pointing at its own `/templates/<slug>` page. Absent
// when the shelf is, so the structured data never describes cards the page
// does not show.
const templateShelfItems = computed(() => {
  const shelf = templateShelf.value
  const all = shelf?.shelves?.find(group => group.key === 'all')
  return (all?.slugs || []).map(slug => shelf.items?.[slug]).filter(Boolean)
})

useHead({
  script: computed(() => (templateShelfItems.value.length
    ? [{
        type: 'application/ld+json',
        key: 'home-templates-itemlist-jsonld',
        innerHTML: JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          '@id': `${seoCanonical.value}#form-templates`,
          name: 'תבניות טפסים דיגיטליים בעברית',
          inLanguage: 'he-IL',
          numberOfItems: templateShelfItems.value.length,
          itemListOrder: 'https://schema.org/ItemListOrderAscending',
          ...(seoOrigin.value ? { isPartOf: { '@id': `${seoOrigin.value}/#website` } } : {}),
          itemListElement: templateShelfItems.value.map((item, idx) => ({
            '@type': 'ListItem',
            position: idx + 1,
            name: item.name,
            ...(item.short_description ? { description: item.short_description } : {}),
            ...(seoOrigin.value ? { url: `${seoOrigin.value}/templates/${item.slug}` } : {}),
          })),
        }),
      }]
    : [])),
})

// FAQPage JSON-LD — sourced from the same `content.faq` array that
// LandingFaq.vue renders visibly on the page, so the structured data
// stays in lockstep with the on-screen copy (a hard requirement of
// Google's FAQPage Rich Results policy). Emitted as a separate useHead
// block so `content` is in scope; the @graph above runs at module
// init before content is assigned.
useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'home-faq-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        '@id': `${seoCanonical.value}#faq`,
        inLanguage: 'he-IL',
        ...(seoOrigin.value ? { isPartOf: { '@id': `${seoOrigin.value}/#website` } } : {}),
        mainEntity: content.faq.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.answer,
          },
        })),
      })),
    },
  ],
})
</script>

<style scoped>
/* Atmosphere — soft brand glows + 1px hairline grid on white */
.lp-glow {
  position: absolute;
  border-radius: 9999px;
  filter: blur(110px);
  opacity: 0.45;
  pointer-events: none;
  will-change: transform;
}
.lp-glow-brand {
  top: -8rem;
  inset-inline-end: -10rem;
  width: 36rem;
  height: 36rem;
  background: radial-gradient(circle at center, color-mix(in srgb, var(--color-brand-500) 18%, transparent), transparent 70%);
}
.lp-glow-accent {
  top: 28%;
  inset-inline-start: -8rem;
  width: 32rem;
  height: 32rem;
  background: radial-gradient(circle at center, color-mix(in srgb, var(--color-accent-500) 12%, transparent), transparent 70%);
}

@media (max-width: 639px) {
  .lp-glow {
    filter: blur(76px);
    opacity: 0.28;
  }
}

@media (min-width: 1024px) and (max-height: 860px) {
  .lp-header > div {
    height: 3rem;
  }

  .lp-nav {
    font-size: 0.8125rem;
  }

  .lp-nav-menu {
    column-gap: 1.25rem;
  }

  .lp-glow {
    filter: blur(88px);
    opacity: 0.36;
  }
}
</style>

<style>
/* Header nav link: an animated underline that grows from the start edge.
   Global rather than scoped because the group buttons are rendered by
   SiteNavMenu, a child component; the pricing and contact anchors are slotted
   from this file and take the same look. */
.lp-nav-link {
  position: relative;
  padding-block: 0.25rem;
  transition: color var(--dur-fast) var(--ease-out);
}
.lp-nav-link:hover {
  color: var(--color-ink-900);
}
.lp-nav-link::after {
  content: '';
  position: absolute;
  inset-inline: 0;
  bottom: -2px;
  height: 1.5px;
  background: linear-gradient(to left, var(--color-brand-500), var(--color-accent-500));
  transform: scaleX(0);
  transform-origin: var(--lp-underline-origin, right);
  transition: transform var(--dur) var(--ease-out);
}
[dir='ltr'] .lp-nav-link::after { transform-origin: left; }
.lp-nav-link:hover::after { transform: scaleX(1); }

/* Global utilities used across the landing sections.
   - Landing cards get their own compositor layer via `transform: translateZ(0)`
     so heavy gradients/glows don't repaint the rest of the page on hover. That
     layer is the actual anti-repaint mechanism.
   - Containment MUST be `layout`, never `paint`: `contain: paint` clips
     descendants to the card box exactly like `overflow: hidden`, which cuts off
     the highlighted pricing tier's "המומלץ" ribbon — it intentionally protrudes
     above the card via `-top-3`. `contain: layout` keeps the layout isolation
     without clipping protruding children. (See pricing.vue for the same fix.) */
.lp-card,
.lp-tier,
.lpp-tier,
.lpp-cap {
  contain: layout;
  transform: translateZ(0);
}
</style>
