<template>
  <!--
    LandingTopicHubs — the "focal point for forms" backbone on the homepage.
    Three authority hubs (digital signature · Israeli government forms · free
    tools) each link UP from the homepage and DOWN to their key spokes. Pure
    server-rendered links (hydrate-never on the page) so the internal-link
    equity is always in the initial HTML for crawlers. RTL-native, reduced-
    motion safe (entrance handled by the page-level data-reveal observer).
  -->
  <section
    id="hubs"
    class="lth scroll-mt-24 px-5 py-20 sm:px-6 sm:py-24 lg:px-10 lg:py-28"
    aria-labelledby="lth-heading"
  >
    <div class="mx-auto max-w-7xl">
      <div class="max-w-2xl">
        <h2 id="lth-heading" class="text-balance text-2xl md:text-4xl font-bold text-ink-900">
          כל מה שקשור לטפסים בישראל — מרוכז במקום אחד.
        </h2>
        <p class="mt-4 text-pretty text-base md:text-lg text-ink-600 leading-relaxed">
          שלושה מרכזי ידע שמובילים לכל מדריך, תבנית וכלי שיש לנו: חתימה דיגיטלית,
          הטפסים הממשלתיים הנפוצים וכלים חינמיים — בעברית, מסודר ומעודכן.
        </p>
      </div>

      <div class="lth-grid mt-10 grid grid-cols-1 gap-5 sm:mt-12 lg:grid-cols-3">
        <article
          v-for="hub in hubs"
          :key="hub.to"
          class="lth-card group relative flex flex-col overflow-hidden rounded-2xl border border-ink-100 bg-white p-6 t-default hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lg sm:p-7"
        >
          <div class="flex items-start gap-3.5">
            <span
              class="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ring-1"
              :class="hub.accentClass"
            >
              <UIcon :name="hub.icon" class="h-6 w-6" aria-hidden="true" />
            </span>
            <div class="min-w-0">
              <h3 class="text-lg font-bold text-ink-900">
                <NuxtLink
                  :to="hub.to"
                  class="rounded-sm t-fast hover:text-brand-700 hover:no-underline"
                >
                  {{ hub.title }}
                </NuxtLink>
              </h3>
              <p class="mt-1.5 text-sm text-ink-600 leading-relaxed">{{ hub.desc }}</p>
            </div>
          </div>

          <ul class="mt-5 space-y-0.5 border-t border-ink-100 pt-4">
            <li v-for="spoke in hub.spokes" :key="spoke.to">
              <NuxtLink
                :to="spoke.to"
                class="group/spoke -mx-2 flex min-h-11 items-center gap-2 rounded-lg px-2 py-2 text-sm text-ink-600 t-fast hover:bg-brand-50/60 hover:text-brand-700 hover:no-underline"
              >
                <span class="truncate">{{ spoke.label }}</span>
                <UIcon
                  name="i-lucide:chevron-left"
                  class="h-4 w-4 shrink-0 text-ink-300 t-fast ltr-only:rotate-180 motion-safe:ltr-only:group-hover/spoke:translate-x-0.5 motion-safe:rtl-only:group-hover/spoke:-translate-x-0.5 group-hover/spoke:text-brand-500"
                  aria-hidden="true"
                />
              </NuxtLink>
            </li>
          </ul>

          <NuxtLink
            :to="hub.to"
            class="mt-auto inline-flex min-h-11 items-center gap-1.5 self-start pt-3 text-sm font-semibold text-brand-600 t-fast hover:text-brand-700 hover:no-underline"
          >
            {{ hub.cta }}
            <UIcon
              name="i-lucide:arrow-left"
              class="h-4 w-4 t-fast group-hover:-translate-x-0.5"
              aria-hidden="true"
            />
          </NuxtLink>
        </article>
      </div>

      <!--
        Business-document money cluster — direct deep links from the homepage
        (the site's highest-authority page) straight to the buried commercial
        template detail pages (contracts, agreements, work logs, quotes). They
        complement the three hubs above (signature · gov-forms · tools) with the
        business-documents money cluster, none of which had a homepage inbound
        link before. Anchor text uses each page's primary transactional Hebrew
        keyword (per data/seo/keyword-map.json). Pure SSR <a> links so the
        equity is always present in the initial HTML for crawlers.
      -->
      <div class="lth-templates mt-6 rounded-2xl border border-ink-100 bg-ink-50/40 p-6 sm:mt-8 sm:p-7">
        <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex items-start gap-3">
            <span class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-brand-600 ring-1 ring-ink-100">
              <UIcon name="i-lucide:file-text" class="h-5 w-5" aria-hidden="true" />
            </span>
            <div class="min-w-0">
              <h3 class="text-base font-bold text-ink-900">תבניות עסקיות מבוקשות</h3>
              <p class="mt-0.5 text-sm text-ink-600 leading-relaxed">
                חוזים, הסכמים והצעות מחיר מוכנים למילוי ולחתימה דיגיטלית — בעברית.
              </p>
            </div>
          </div>
          <NuxtLink
            :to="{ name: 'templates' }"
            class="inline-flex min-h-11 shrink-0 items-center gap-1.5 self-start text-sm font-semibold text-brand-600 t-fast sm:self-auto hover:text-brand-700 hover:no-underline"
          >
            לכל התבניות
            <UIcon name="i-lucide:arrow-left" class="h-4 w-4" aria-hidden="true" />
          </NuxtLink>
        </div>

        <ul class="mt-5 flex flex-wrap gap-2.5">
          <li v-for="tmpl in templates" :key="tmpl.to">
            <NuxtLink
              :to="tmpl.to"
              class="group/tmpl inline-flex min-h-11 items-center gap-2 rounded-xl border border-ink-100 bg-white px-3.5 py-2 text-sm font-medium text-ink-700 t-fast hover:-translate-y-0.5 hover:border-brand-200 hover:text-brand-700 hover:no-underline hover:shadow-sm"
            >
              <UIcon
                :name="tmpl.icon"
                class="h-4 w-4 text-ink-400 t-fast group-hover/tmpl:text-brand-500"
                aria-hidden="true"
              />
              {{ tmpl.label }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>

<script setup>
// Static, server-rendered hub map. Each hub points to its pillar page and a
// short, curated set of high-value spokes. All targets are real, indexable
// routes (verified against the catalog / blog-posts.js).
const hubs = [
  {
    title: 'חתימה דיגיטלית',
    to: '/features/digital-signature',
    desc: 'חתימה דיגיטלית בישראל: איך חותמים, מה נשמר ומה התוקף, ואיך אוספים חתימות בתוך הטופס.',
    icon: 'i-lucide:signature',
    accentClass: 'bg-brand-50 text-brand-600 ring-brand-100',
    spokes: [
      { label: 'מדריך לחתימה דיגיטלית', to: '/blog/digital-signature-complete-guide' },
      { label: 'איך לחתום על PDF בחינם', to: '/blog/how-to-sign-a-pdf' },
      { label: 'חתימה דיגיטלית מהנייד', to: '/blog/mobile-digital-signature' },
      { label: 'שליחת מסמך לחתימה מרחוק', to: '/features/send-for-signature' },
    ],
    cta: 'למרכז החתימה הדיגיטלית',
  },
  {
    title: 'טפסים ממשלתיים',
    to: '/templates/israeli-government-forms',
    desc: 'טופס 101, 116, 119, מילואים ואבטלה — מאגר הטפסים הממשלתיים הנפוצים, עם הסבר וקישור למקור הרשמי.',
    icon: 'i-lucide:landmark',
    accentClass: 'bg-brand-50 text-brand-600 ring-brand-100',
    spokes: [
      { label: 'טופס 101 להדפסה: PDF רשמי', to: '/templates/form-101' },
      { label: 'טופס 116 — תיאום מס', to: '/templates/form-116' },
      { label: 'טופס 119 — נקודות זיכוי', to: '/templates/form-119' },
      { label: 'מה זה טופס 101', to: '/blog/form-101-explained' },
    ],
    cta: 'לכל הטפסים הממשלתיים',
  },
  {
    title: 'כלים ומחשבונים',
    to: '/tools',
    desc: 'מחוללי חתימה וחותמת, זיהוי סימני חתימה בקובץ, מחשבון נקודות זיכוי ומחשבון שעות עבודה — כלים חינמיים בעברית שרצים בדפדפן, בלי הרשמה.',
    icon: 'i-lucide:wrench',
    accentClass: 'bg-brand-50 text-brand-600 ring-brand-100',
    spokes: [
      { label: 'מחולל חתימה גרפית', to: '/tools/signature-maker' },
      { label: 'מחולל חותמת דיגיטלית', to: '/blog/digital-stamp-guide' },
      { label: 'זיהוי סימני חתימה בקובץ', to: '/tools/signature-verification' },
      { label: 'מחשבון נקודות זיכוי', to: '/tools/tax-credit-points-calculator' },
    ],
    cta: 'לכל הכלים והמחשבונים',
  },
]

// Business-document money templates surfaced as a deep-link band beneath the
// three hubs. Each `to` is a real, indexable template detail page (verified
// against the catalog: employment / rental / work-log / price-quote each have
// a data/templates/content/<slug>.json) and every label is that page's
// primary transactional Hebrew keyword, per data/seo/keyword-map.json.
const templates = [
  { label: 'חוזה עבודה', to: '/templates/employment-agreement-form-template', icon: 'i-lucide:briefcase' },
  { label: 'חוזה שכירות', to: '/templates/rental-agreement-form-template', icon: 'i-lucide:home' },
  { label: 'יומן עבודה', to: '/templates/work-log-form-template', icon: 'i-lucide:notebook-pen' },
  { label: 'הצעת מחיר', to: '/templates/price-quote-form-template', icon: 'i-lucide:receipt' },
]
</script>
