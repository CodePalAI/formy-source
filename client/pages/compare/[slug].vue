<template>
  <div class="min-h-full bg-surface">
    <CompareSwitchBody v-if="isSwitchPage" :page="page" :author="author" />
    <div v-else dir="rtl" class="min-h-full bg-surface text-ink-800">
      <!--
        DOM order is the phone order: heading, the competitor-specific reasons with
        their dated source line, then the CTA — so all three land in a 390×844
        first viewport. On desktop the reasons panel moves beside the copy; the
        trailing 1fr row absorbs its extra height so the left column stays packed.
      -->
      <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-10 pt-4 sm:px-6 sm:py-14 lg:px-10 lg:py-20">
        <div class="mx-auto grid max-w-7xl gap-y-4 lg:grid-cols-12 lg:grid-rows-[auto_auto_auto_auto_1fr] lg:gap-x-14 lg:gap-y-0">
          <div class="lg:col-span-7 lg:row-start-1">
            <NuxtLink to="/compare" class="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-brand-700 hover:text-brand-800">
              <UIcon name="i-lucide-arrow-right" class="h-4 w-4" aria-hidden="true" />
              כל ההשוואות
            </NuxtLink>
            <h1 class="max-w-3xl text-balance text-2xl font-bold leading-tight text-ink-950 sm:mt-4 sm:text-4xl lg:text-5xl">
              {{ page.title }}
            </h1>
          </div>

          <section
            aria-labelledby="compare-switch-heading"
            class="rounded-lg border border-ink-100 bg-white shadow-sm lg:col-span-5 lg:col-start-8 lg:row-span-5 lg:row-start-1 lg:self-start"
          >
            <h2 id="compare-switch-heading" class="px-4 pt-3.5 text-base font-bold text-ink-950 sm:px-6 sm:pt-5 sm:text-lg">
              {{ switchTitle }}
            </h2>
            <ul class="mt-1.5 divide-y divide-ink-100">
              <li v-for="reason in page.switchReasons" :key="reason.need" class="px-4 py-2.5 sm:px-6 sm:py-4">
                <p class="text-sm font-semibold leading-6 text-ink-950 sm:text-[0.9375rem]">
                  {{ reason.need }}
                </p>
                <dl class="mt-1 grid grid-cols-2 gap-x-4 text-[0.8125rem] leading-5">
                  <div>
                    <dt class="font-semibold text-brand-700">Formy</dt>
                    <dd class="mt-0.5 text-ink-800">{{ reason.formy }}</dd>
                  </div>
                  <div>
                    <dt class="font-semibold text-ink-600">{{ page.competitor }}</dt>
                    <dd class="mt-0.5 text-ink-600">{{ reason.competitor }}</dd>
                  </div>
                </dl>
              </li>
            </ul>
            <p class="flex items-start gap-2 rounded-b-lg border-t border-ink-100 bg-surface-muted px-4 py-2.5 text-xs leading-5 text-ink-600 sm:px-6">
              <UIcon name="i-lucide-calendar-check" class="mt-0.5 h-4 w-4 shrink-0 text-ink-500" aria-hidden="true" />
              <span>
                נתוני {{ page.competitor }} נבדקו מול האתר הרשמי ב-<time :datetime="page.verifiedOnIso">{{ page.verifiedOn }}</time><template v-if="page.rereadOnIso">, וחלקם נקראו שוב ב-<time :datetime="page.rereadOnIso">{{ page.rereadOn }}</time></template><template v-if="notReread">; מאז לא קראנו אותם שוב</template>.
                <a href="#compare-matrix" class="font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800">לטבלת ההשוואה</a>
              </span>
            </p>
          </section>

          <div class="flex flex-wrap items-center gap-3 lg:col-span-7 lg:row-start-3 lg:mt-8">
            <NuxtLink
              :to="{ name: 'register', query: { ref: `compare_${page.slug}` } }"
              class="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
            >
              {{ page.primaryCta }}
              <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
            </NuxtLink>
            <NuxtLink
              :to="{ name: 'templates', state: { ref: `compare_${page.slug}` } }"
              class="inline-flex min-h-11 items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-sm font-semibold text-ink-800 t-fast hover:border-brand-200 hover:bg-brand-50/70"
            >
              {{ page.secondaryCta }}
            </NuxtLink>
          </div>

          <p class="max-w-2xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8 lg:col-span-7 lg:row-start-2 lg:mt-5">
            {{ page.subtitle }}
          </p>

          <ul class="flex flex-wrap gap-2 lg:col-span-7 lg:row-start-4 lg:mt-8">
            <li
              v-for="item in page.proof"
              :key="item"
              class="rounded-full border border-ink-100 bg-white px-3 py-1.5 text-xs font-medium text-ink-600"
            >
              {{ item }}
            </li>
          </ul>
        </div>
      </section>

      <section class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
        <div class="mx-auto max-w-3xl">
          <p class="mb-2 text-sm leading-6 text-ink-500" data-testid="compare-byline">
            <picture class="me-2 inline-flex shrink-0 align-middle">
              <source :srcset="publicAssetUrl(author.photo.avatarWebp)" type="image/webp">
              <img
                :src="publicAssetUrl(author.photo.avatarJpg)"
                alt=""
                width="24"
                height="24"
                class="h-6 w-6 rounded-full object-cover"
                decoding="async"
                fetchpriority="low"
              >
            </picture>
            השוואה מאת
            <NuxtLink
              :to="author.path"
              rel="author"
              class="font-semibold text-ink-700 underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
            >{{ author.name }}</NuxtLink>, {{ author.role }}. Formy היא אחד הצדדים בהשוואה, ולכן הנתונים על {{ page.competitor }} נבדקו מול האתר הרשמי שלו, והתאריך מופיע בעמוד.
            <NuxtLink
              to="/compare#method"
              class="font-semibold text-ink-700 underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
              data-testid="compare-method-link"
            >איך אנחנו משווים</NuxtLink>
          </p>
          <ContentProvenanceNote
            :last-verified="page.provenance?.lastVerified ?? null"
            :author="author.id"
            class="mb-5 text-ink-500"
          />
          <p class="text-base leading-8 text-ink-600 sm:text-lg">{{ page.intro }}</p>
          <div v-if="page.answerFirst" class="mt-8" data-testid="compare-answer-first">
            <h2 class="text-xl font-bold text-ink-950 sm:text-2xl">{{ page.answerFirst.title }}</h2>
            <p
              v-for="paragraph in page.answerFirst.paragraphs"
              :key="paragraph"
              class="mt-3 text-base leading-8 text-ink-600"
            >{{ paragraph }}</p>
            <p v-if="page.answerFirst.sources?.items?.length" class="mt-3 text-sm leading-7 text-ink-600">
              המקורות שקראנו ב-<time :datetime="page.answerFirst.sources.readOnIso">{{ page.answerFirst.sources.readOn }}</time>:
              <template
                v-for="(source, index) in page.answerFirst.sources.items"
                :key="source.href"
              >
                <a
                  :href="source.href"
                  class="font-medium text-ink-700 underline decoration-ink-300 underline-offset-2 hover:text-brand-700 hover:decoration-brand-600 focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                  rel="noopener nofollow"
                  target="_blank"
                >{{ source.label }}<span class="sr-only"> (נפתח בכרטיסייה חדשה)</span></a><span v-if="index < page.answerFirst.sources.items.length - 1" aria-hidden="true"> · </span>
              </template>
            </p>
            <NuxtLink
              v-if="page.answerFirst.link"
              :to="page.answerFirst.link.to"
              class="mt-3 inline-block font-semibold text-brand-700 underline decoration-brand-300 underline-offset-4 hover:text-brand-800"
            >{{ page.answerFirst.link.label }}</NuxtLink>
          </div>
        </div>
      </section>

      <section id="compare-matrix" class="scroll-mt-20 border-y border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
        <div class="mx-auto max-w-7xl">
          <div class="max-w-2xl">
            <p class="text-sm font-semibold text-brand-600">{{ page.matrixCaption }}</p>
            <h2 class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
              Formy מול {{ page.competitor }}
            </h2>
          </div>
          <div class="mt-8 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm" tabindex="0">
            <table class="w-full min-w-[40rem] border-collapse text-start text-sm">
              <thead>
                <tr class="border-b border-ink-100 bg-surface-sunken/50">
                  <th scope="col" class="px-5 py-4 text-start font-semibold text-ink-700">יכולת</th>
                  <th scope="col" class="px-5 py-4 text-start font-semibold text-brand-700">Formy</th>
                  <th scope="col" class="px-5 py-4 text-start font-semibold text-ink-700">{{ page.competitor }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in page.matrixRows"
                  :key="row.feature"
                  class="border-b border-ink-50 last:border-b-0"
                >
                  <th scope="row" class="px-5 py-4 text-start font-medium text-ink-900">{{ row.feature }}</th>
                  <td class="px-5 py-4 text-ink-700">
                    {{ row.formy }}
                  </td>
                  <td class="px-5 py-4 text-ink-500">{{ row.competitor }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="page.verifiedOn" class="mt-4 text-xs leading-6 text-ink-600">
            נתוני {{ page.competitor }} בטבלה נבדקו מול המקורות הפומביים של החברה בתאריך <time :datetime="page.verifiedOnIso">{{ page.verifiedOn }}</time><template v-if="notReread && page.rereadOnIso">, וחלקם נקראו שוב ב-<time :datetime="page.rereadOnIso">{{ page.rereadOn }}</time>; מאז לא קראנו אותם שוב</template><template v-else-if="notReread">, ומאז לא קראנו אותם שוב</template>. מחירים ותנאים עשויים להשתנות — כדאי לאמת מול האתר הרשמי לפני החלטה.
            <template v-if="page.sources?.length">
              <span class="font-semibold text-ink-700">מקורות:</span>
              <template
                v-for="(source, index) in page.sources"
                :key="source.href"
              >
                <a
                  :href="source.href"
                  class="font-medium text-ink-700 underline decoration-ink-300 underline-offset-2 hover:text-brand-700 hover:decoration-brand-600 focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                  rel="noopener nofollow"
                  target="_blank"
                >{{ source.label }}<span class="sr-only"> (נפתח בכרטיסייה חדשה)</span></a><span v-if="index < page.sources.length - 1" aria-hidden="true"> · </span>
              </template>
            </template>
          </p>
        </div>
      </section>

      <section v-if="page.whenCompetitorWins" id="when-to-stay" class="scroll-mt-20 px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
        <div class="mx-auto max-w-4xl rounded-lg border border-ink-200 bg-white p-6 shadow-sm sm:p-8">
          <p class="text-sm font-semibold text-ink-500">בלי לייפות</p>
          <h2 class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
            {{ page.whenCompetitorWins.title }}
          </h2>
          <p class="mt-4 text-base leading-8 text-ink-600">{{ page.whenCompetitorWins.body }}</p>
          <ul v-if="page.whenCompetitorWins.points?.length" class="mt-5 space-y-3">
            <li
              v-for="point in page.whenCompetitorWins.points"
              :key="point"
              class="flex gap-3 text-sm leading-7 text-ink-700"
            >
              <UIcon name="i-lucide-corner-down-left" class="mt-1.5 h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
              <span>{{ point }}</span>
            </li>
          </ul>
        </div>
      </section>

      <section class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
        <div class="mx-auto max-w-7xl">
          <div class="max-w-2xl">
            <p class="text-sm font-semibold text-brand-600">למה לבחור ב-Formy</p>
            <h2 class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
              {{ page.sectionHeadings.reasons }}
            </h2>
          </div>
          <div class="mt-8 grid gap-6 lg:grid-cols-3 lg:gap-8">
            <article
              v-for="reason in page.reasons"
              :key="reason.title"
              class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm sm:p-8"
            >
              <h3 class="text-xl font-bold tracking-tight text-ink-950">{{ reason.title }}</h3>
              <p class="mt-3 text-sm leading-7 text-ink-600">{{ reason.body }}</p>
            </article>
          </div>
        </div>
      </section>

      <section class="border-y border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
        <div class="mx-auto max-w-4xl">
          <div class="max-w-2xl">
            <p class="text-sm font-semibold text-brand-600">מעבר חלק</p>
            <h2 class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
              {{ page.migrationTitle }}
            </h2>
          </div>
          <ol class="mt-8 space-y-4">
            <li
              v-for="(step, index) in page.migrationSteps"
              :key="step.title"
              class="flex gap-4 rounded-lg border border-ink-100 bg-white p-5"
            >
              <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-bold text-brand-700">
                {{ index + 1 }}
              </span>
              <div>
                <h3 class="text-base font-semibold text-ink-950">{{ step.title }}</h3>
                <p class="mt-1 text-sm leading-7 text-ink-600">{{ step.body }}</p>
              </div>
            </li>
          </ol>
        </div>
      </section>

      <section v-if="page.templateLinks?.length" class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
        <div class="mx-auto max-w-7xl">
          <div class="max-w-2xl">
            <p class="text-sm font-semibold text-brand-600">תבניות להתחלה מהירה</p>
            <h2 class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
              {{ page.sectionHeadings.templates }}
            </h2>
          </div>
          <div class="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <NuxtLink
              v-for="link in page.templateLinks"
              :key="link.to"
              :to="link.to"
              class="rounded-lg border border-ink-100 bg-white p-5 text-sm font-semibold text-ink-800 t-fast hover:-translate-y-0.5 hover:border-brand-200 hover:text-brand-700 hover:shadow-sm"
            >
              {{ link.label }}
            </NuxtLink>
          </div>
        </div>
      </section>

      <section v-if="page.guideLinks?.length" class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
        <div class="mx-auto max-w-7xl">
          <div class="max-w-2xl">
            <p class="text-sm font-semibold text-brand-600">מדריכים שיעזרו לכם</p>
            <h2 class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
              {{ page.sectionHeadings.guides }}
            </h2>
          </div>
          <div class="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <NuxtLink
              v-for="link in page.guideLinks"
              :key="link.to"
              :to="link.to"
              class="flex items-center gap-3 rounded-lg border border-ink-100 bg-white p-5 text-sm font-semibold text-ink-800 t-fast hover:-translate-y-0.5 hover:border-brand-200 hover:text-brand-700 hover:shadow-sm"
            >
              <UIcon name="i-lucide-book-open" class="h-4 w-4 shrink-0 text-brand-500" aria-hidden="true" />
              {{ link.label }}
            </NuxtLink>
          </div>
        </div>
      </section>

      <section class="border-t border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
        <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12">
          <div class="lg:col-span-5">
            <p class="text-sm font-semibold text-brand-600">שאלות נפוצות</p>
            <h2 class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
              {{ page.sectionHeadings.faq }}
            </h2>
          </div>
          <div class="space-y-3 lg:col-span-7">
            <details
              v-for="faq in page.faqs"
              :key="faq.question"
              class="group rounded-lg border border-ink-100 bg-white p-5"
            >
              <summary class="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-semibold text-ink-950">
                {{ faq.question }}
                <UIcon name="i-lucide-chevron-down" class="h-4 w-4 shrink-0 text-ink-500 t-fast group-open:rotate-180" aria-hidden="true" />
              </summary>
              <p class="mt-3 text-sm leading-7 text-ink-600">{{ faq.answer }}</p>
              <ul v-if="faq.links?.length" class="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
                <li v-for="link in faq.links" :key="link.to">
                  <NuxtLink :to="link.to" class="font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800">
                    {{ link.label }}
                  </NuxtLink>
                </li>
              </ul>
            </details>
          </div>
        </div>
      </section>

      <section class="px-5 pb-16 sm:px-6 sm:pb-20 lg:px-10 lg:pb-28 pt-14 sm:pt-18 lg:pt-24">
        <div class="mx-auto max-w-5xl rounded-lg border border-ink-100 bg-white px-6 py-10 text-center shadow-sm sm:px-10">
          <h2 class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
            {{ page.sectionHeadings.closing }}
          </h2>
          <p class="mx-auto mt-4 max-w-2xl text-base leading-8 text-ink-600">
            פתחו עורך, בחרו תבנית ושתפו קישור ראשון בתוך דקות.
          </p>
          <div class="mt-8 flex flex-wrap justify-center gap-3">
            <NuxtLink
              :to="{ name: 'register', query: { ref: `compare_${page.slug}_bottom` } }"
              class="inline-flex min-h-11 items-center justify-center rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
            >
              {{ page.primaryCta }}
            </NuxtLink>
            <NuxtLink
              v-for="other in relatedComparisons"
              :key="other.slug"
              :to="`/compare/${other.slug}`"
              class="inline-flex min-h-11 items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-sm font-semibold text-ink-800 hover:bg-ink-50"
            >
              {{ other.eyebrow }}
            </NuxtLink>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { getCompareRoutePage, comparisonPages } from '~/data/seo/comparison-pages'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors'
import { isNoindexedMarketingPath } from '~/lib/seo/indexability-contract.js'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import CompareSwitchBody from '~/components/pages/compare/CompareSwitchBody.vue'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const route = useRoute()
const runtimeConfig = useRuntimeConfig()
const slug = Array.isArray(route.params.slug) ? route.params.slug[0] : route.params.slug
// A comparison, or a switching page (`kind: 'switch'`), which states only
// Formy's facts and the law and stays out of the index.
const page = getCompareRoutePage(slug)

if (!page) {
  throw createError({ statusCode: 404, message: 'עמוד ההשוואה לא נמצא' })
}

const isSwitchPage = page.kind === 'switch'
const author = TOMER_GAL
const publicAssetUrl = usePublicAssetUrl()

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/compare/${page.slug}` : `/compare/${page.slug}`))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const keywords = computed(() => (page.keywords?.length ? page.keywords.join(', ') : undefined))
// The page shows two checks: the competitor's facts (verifiedOnIso) and Formy's
// own claims (provenance.lastVerified). Its JSON-LD carries the later one. A
// switching page has only the second.
const dateModified = [page.verifiedOnIso, page.provenance?.lastVerified].filter(Boolean).sort().at(-1)
// A verdict-2 rival's facts (hostVerdict in comparison-pages.js) are not read
// again, so they keep the dates they were read and the page says so.
const notReread = page.hostVerdict === 2
// Hebrew attaches the preposition directly to a Hebrew name (מטופסי) and with a
// maqaf to a Latin one (מ-Jotform).
const switchTitle = page.switchTitle
  || `כדאי לעבור ${/^[\u0590-\u05FF]/.test(page.competitor) ? 'מ' : 'מ-'}${page.competitor} אם צריך:`
const relatedComparisons = computed(() => {
  // Balanced ring of sibling comparisons (next 3 in catalog order, wrapping) so
  // every competitor page receives an even share of internal links instead of
  // the catalog tail being permanently starved by a fixed slice.
  const idx = comparisonPages.findIndex((entry) => entry.slug === page.slug)
  const n = comparisonPages.length
  return Array.from({ length: 3 }, (_, k) => comparisonPages[(idx + k + 1) % n])
})

useOpnSeoMeta({
  title: page.metaTitle,
  description: page.metaDescription,
  keywords,
  // A switching page shares the site's default card; the ones still out of
  // the index say "noindex, follow" (NOINDEXED_MARKETING_PAGES).
  ...(isNoindexedMarketingPath(`/compare/${page.slug}`) ? { robots: 'noindex, follow' } : {}),
  ...(isSwitchPage ? { pageCard: false } : {}),
  ogTitle: page.metaTitle,
  ogDescription: page.metaDescription,
  ogType: 'article',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
  ogImage,
  ogImageAlt: page.heroAlt,
  twitterCard: 'summary_large_image',
  twitterTitle: page.metaTitle,
  twitterDescription: page.metaDescription,
  twitterImage: ogImage,
})

useHead({
  link: [{ rel: 'canonical', href: canonicalUrl, key: 'canonical' }],
  script: [
    {
      type: 'application/ld+json',
      key: 'compare-webpage-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalUrl.value}#webpage`,
        url: canonicalUrl.value,
        name: page.metaTitle,
        headline: page.title,
        description: page.metaDescription,
        keywords: keywords.value,
        inLanguage: 'he-IL',
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        author: authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' }),
        publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        dateModified,
      })),
    },
    {
      type: 'application/ld+json',
      key: 'compare-faq-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        '@id': `${canonicalUrl.value}#faq`,
        inLanguage: 'he-IL',
        mainEntity: page.faqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: { '@type': 'Answer', text: faq.answer },
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'compare-breadcrumb-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        '@id': `${canonicalUrl.value}#breadcrumb`,
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: appName.value,
            item: seoOrigin.value ? `${seoOrigin.value}/` : '/',
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'השוואות',
            item: seoOrigin.value ? `${seoOrigin.value}/compare` : '/compare',
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: page.eyebrow,
            item: canonicalUrl.value,
          },
        ],
      })),
    },
  ],
})
</script>
