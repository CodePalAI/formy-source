<template>
  <div class="flex flex-1 flex-col">
    <main
      id="main"
      tabindex="-1"
      class="flex-1"
    >
      <Breadcrumb :path="breadcrumbs" />

      <TemplateNotFound
        v-if="!industry"
        :title="$t('templates_page.not_found_industry_title')"
        :description="$t('templates_page.not_found_industry_description')"
      />
      <FormUnavailable
        v-else-if="catalogUnavailable"
        title="התבניות לא נטענו"
        description="מאגר התבניות אינו זמין כרגע. אפשר לנסות שוב בעוד רגע."
        :retrying="fetching"
        @retry="refetch"
      />
      <template v-else>
        <section class="relative overflow-hidden border-b border-ink-100 bg-surface-muted py-14 sm:py-20">
          <div class="pointer-events-none absolute inset-x-0 -top-24 h-64 bg-brand-gradient opacity-[0.06] blur-3xl" aria-hidden="true" />
          <div class="relative mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
            <div class="mx-auto text-center">
              <div class="mb-3 inline-flex items-center rounded-full bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-700 ring-1 ring-inset ring-brand-200">
                {{ industry.name }}
              </div>
              <h1
                class="text-balance text-3xl font-bold leading-tight tracking-tight text-ink-900 sm:text-4xl lg:text-5xl"
              >
                {{ headingTitle }}
              </h1>
              <template v-if="hubGuide">
                <p class="mx-auto mt-4 max-w-2xl text-pretty text-base leading-relaxed text-ink-600 sm:text-lg">
                  {{ hubGuide.lead }}
                </p>
                <p
                  class="mt-5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm leading-7 text-ink-600"
                  data-testid="industry-hub-byline"
                >
                  <span class="inline-flex items-center gap-2">
                    <picture class="flex shrink-0">
                      <source :srcset="publicAssetUrl(hubAuthor.photo.avatarWebp)" type="image/webp">
                      <img
                        :src="publicAssetUrl(hubAuthor.photo.avatarJpg)"
                        alt=""
                        width="24"
                        height="24"
                        class="h-6 w-6 rounded-full object-cover"
                        decoding="async"
                        fetchpriority="low"
                      >
                    </picture>
                    <span>
                      מאת
                      <NuxtLink
                        :to="hubAuthor.path"
                        rel="author"
                        class="font-semibold text-brand-700 underline underline-offset-4"
                      >{{ hubAuthor.name }}</NuxtLink>, {{ hubAuthor.role }}
                    </span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>עודכן לאחרונה: <time :datetime="hubGuide.updatedAt">{{ hubGuide.updatedLabel }}</time></span>
                </p>
              </template>
              <template v-else>
                <!-- A hub with no copy of its own shows its templates, not the
                     generic sentence useTemplateMeta builds for its meta tags.
                     An empty hub drops its copy too: it describes templates
                     the hub does not have. -->
                <p
                  v-if="!hubIsEmpty && !industry.generic_meta_description"
                  class="mx-auto mt-4 max-w-xl text-pretty text-base leading-relaxed text-ink-500 sm:text-lg"
                >
                  {{ industry.meta_description }}
                </p>
                <p
                  v-if="!hubIsEmpty && !industry.generic_description && industry.description && industry.description !== industry.meta_description"
                  class="mx-auto mt-6 max-w-2xl text-pretty text-sm leading-relaxed text-ink-600 sm:text-base"
                >
                  {{ industry.description }}
                </p>
              </template>
            </div>
          </div>
        </section>

        <section class="bg-surface">
          <div class="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
            <templates-list
              :templates="displayTemplates"
              :loading="loading"
              :filter-industries="false"
              :show-industries="false"
            >
              <template
                v-if="hubIsEmpty"
                #empty
              >
                <TemplateHubEmptyState category-kind="industry" />
              </template>
            </templates-list>
          </div>
        </section>

        <IndustryHubGuide
          v-if="hubGuide"
          :guide="hubGuide"
        />

        <TemplateCategorySeoContent
          v-if="!hubGuide"
          :category="industry"
          :templates="displayTemplates"
          category-kind="industry"
        />

        <section
          v-if="seoContent && !hubGuide"
          class="bg-surface-muted border-t border-ink-100"
        >
          <div class="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
            <p
              v-if="seoContent.intro"
              class="text-pretty text-base leading-8 text-ink-700 sm:text-lg"
            >
              {{ seoContent.intro }}
            </p>

            <div
              v-if="seoContent.sections && seoContent.sections.length"
              class="mt-10 space-y-10"
            >
              <article
                v-for="(section, sIdx) in seoContent.sections"
                :key="`section-${sIdx}`"
              >
                <h2 class="text-balance break-words text-xl font-bold tracking-tight text-ink-900 sm:text-2xl">
                  {{ section.title }}
                </h2>
                <p
                  v-if="section.body"
                  class="mt-3 text-pretty text-base leading-8 text-ink-600"
                >
                  {{ section.body }}
                </p>
                <ul
                  v-if="section.bullets && section.bullets.length"
                  class="mt-4 space-y-2"
                >
                  <li
                    v-for="(bullet, bIdx) in section.bullets"
                    :key="`bullet-${sIdx}-${bIdx}`"
                    class="flex items-start gap-2 text-base leading-7 text-ink-600"
                  >
                    <!-- A check reads as "Formy does this", so lists that state limits or tasks
                         ask for the neutral dot instead (seo_content.bullet_marker in meta.he.js). -->
                    <span
                      v-if="seoContent.bullet_marker === 'dot'"
                      class="flex h-7 w-5 shrink-0 items-center justify-center"
                      aria-hidden="true"
                    >
                      <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
                    </span>
                    <Icon
                      v-else
                      name="heroicons:check-circle-20-solid"
                      class="mt-1 size-5 shrink-0 text-brand-500"
                      aria-hidden="true"
                    />
                    <span>{{ bullet }}</span>
                  </li>
                </ul>
                <!-- A section's source, or the page that explains it (seo_content in meta.he.js). -->
                <ul
                  v-if="section.links && section.links.length"
                  class="mt-4 space-y-2 text-sm"
                >
                  <li
                    v-for="link in section.links"
                    :key="link.to"
                  >
                    <NuxtLink
                      :to="link.to"
                      class="font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800"
                    >
                      {{ link.label }}
                    </NuxtLink>
                  </li>
                </ul>
              </article>
            </div>

            <div
              v-if="seoContent.useCases && seoContent.useCases.length"
              class="mt-12"
            >
              <h2 class="text-balance break-words text-xl font-bold tracking-tight text-ink-900 sm:text-2xl">
                {{ $t('templates_page.industry_guide_use_cases') }}
              </h2>
              <div class="mt-6 grid gap-4 sm:grid-cols-2">
                <div
                  v-for="(useCase, uIdx) in seoContent.useCases"
                  :key="`usecase-${uIdx}`"
                  class="rounded-2xl border border-ink-100 bg-surface p-5"
                >
                  <h3 class="text-base font-semibold text-ink-900">
                    {{ useCase.title }}
                  </h3>
                  <p class="mt-2 text-sm leading-6 text-ink-600">
                    {{ useCase.description }}
                  </p>
                </div>
              </div>
            </div>

            <div
              v-if="seoContent.templateLinks && seoContent.templateLinks.length"
              class="mt-12"
            >
              <h2 class="text-balance break-words text-xl font-bold tracking-tight text-ink-900 sm:text-2xl">
                {{ $t('templates_page.industry_guide_templates') }}
              </h2>
              <ul class="mt-6 grid gap-3 sm:grid-cols-2">
                <li
                  v-for="(link, lIdx) in seoContent.templateLinks"
                  :key="`tlink-${lIdx}`"
                >
                  <NuxtLink
                    :to="link.to"
                    class="group flex items-center justify-between gap-3 rounded-xl border border-ink-100 bg-surface px-4 py-3 text-sm font-medium text-ink-800 transition hover:border-brand-300 hover:bg-brand-50"
                  >
                    <span>{{ link.label }}</span>
                    <Icon name="heroicons:arrow-left-20-solid" class="size-4 shrink-0 text-ink-400 transition group-hover:text-brand-500" aria-hidden="true" />
                  </NuxtLink>
                </li>
              </ul>
            </div>

            <div
              v-if="seoContent.guideLinks && seoContent.guideLinks.length"
              class="mt-12"
            >
              <h2 class="text-balance break-words text-xl font-bold tracking-tight text-ink-900 sm:text-2xl">
                {{ $t('templates_page.industry_guide_resources') }}
              </h2>
              <ul class="mt-6 space-y-2">
                <li
                  v-for="(link, gIdx) in seoContent.guideLinks"
                  :key="`glink-${gIdx}`"
                >
                  <NuxtLink
                    :to="link.to"
                    class="inline-flex items-center gap-2 text-sm font-medium text-brand-700 underline-offset-4 hover:underline"
                  >
                    <Icon name="heroicons:book-open-20-solid" class="size-4 shrink-0" aria-hidden="true" />
                    <span>{{ link.label }}</span>
                  </NuxtLink>
                </li>
              </ul>
            </div>

            <div
              v-if="seoContent.faqs && seoContent.faqs.length"
              class="mt-12"
            >
              <h2 class="text-balance break-words text-xl font-bold tracking-tight text-ink-900 sm:text-2xl">
                {{ $t('templates_page.industry_guide_faq') }}
              </h2>
              <dl class="mt-6 space-y-5">
                <div
                  v-for="(faq, fIdx) in seoContent.faqs"
                  :key="`faq-${fIdx}`"
                  class="rounded-2xl border border-ink-100 bg-surface p-5"
                >
                  <dt class="text-base font-semibold text-ink-900">
                    {{ faq.question }}
                  </dt>
                  <dd class="mt-2 text-sm leading-7 text-ink-600">
                    {{ faq.answer }}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </section>
        <div
          v-if="!hubGuide"
          class="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8"
        >
          <ContentProvenanceNote
            class="text-ink-600"
            :last-verified="null"
          />
        </div>
      </template>
    </main>

    <!-- After </main>: the custom-build form and the site footer are the same
         on every template page, so they are not this page's main content. -->
    <TemplatePageFooter class="mt-8" />
  </div>
</template>

<script setup>
import { computed } from "vue"
import TemplatePageFooter from "~/components/pages/templates/TemplatePageFooter.vue"
import TemplateCategorySeoContent from "~/components/pages/templates/TemplateCategorySeoContent.vue"
import TemplateHubEmptyState from "~/components/pages/templates/TemplateHubEmptyState.vue"
import Breadcrumb from "~/components/app/Breadcrumb.vue"
import { useTemplateMeta } from "~/composables/data/useTemplateMeta"
import { useTemplateRequestState } from "~/composables/data/useTemplateRequestState"
import { loadTemplateCardIndex, localizeTemplateCards } from "~/lib/templates/template-card-index.js"
import { withoutConsolidatedTemplates } from "~/lib/seo/internal-ref.js"
import { stripBrandSuffix } from "~/lib/seo/serp-appearance.js"
import { isPrunedTemplateIndustrySlug } from "~/lib/seo/indexability-contract.js"
import IndustryHubGuide from "~/components/pages/templates/IndustryHubGuide.vue"
import ContentProvenanceNote from "~/components/global/ContentProvenanceNote.vue"
import { hasIndustryHubGuide, industryHubPageFaqs, loadIndustryHubGuide } from "~/lib/templates/industry-hub-guide.js"
import { TOMER_GAL, authorPersonJsonLd } from "~/data/authors.js"

definePageMeta({
  layout: 'templates',
})

const route = useRoute()
const { list } = useTemplates()
const { industries: industriesMap } = useTemplateMeta()
const { t } = useI18n()
const runtimeConfig = useRuntimeConfig()
const appName = computed(() => runtimeConfig.public?.appName || 'Formy')
const industry = computed(() => industriesMap.get(route.params.slug))

const catalogQuery = list({
  params: { summary: true, public_only: true },
  localize: 'card',
  enabled: computed(() => Boolean(industry.value)),
})
const { data: allTemplates, isLoading: loading, isFetching: fetching, refetch, suspense } = catalogQuery

if (import.meta.server && industry.value) {
  await suspense()
}

const { unavailable: catalogUnavailable } = useTemplateRequestState(catalogQuery, 'public-catalog', { catalog: true })

// The curated meta_title carries a terminal " | Formy" for the SERP; the brand
// belongs in <title>, never in the visible heading.
const headingTitle = computed(() =>
  stripBrandSuffix(industry.value?.meta_title || industry.value?.name || ""),
)

if (import.meta.server && !industry.value) {
  const event = useRequestEvent()
  if (event) {
    setResponseStatus(event, 404, 'Template Industry Not Found')
  }
}

// Computed
const dbTemplates = computed(() => {
  if (!allTemplates.value) return []
  // Curated featured templates always count as members of the category, even
  // when their API industry tags do not yet include this slug. This lets a new
  // industry vertical surface genuinely relevant templates without re-tagging
  // every template record in the database.
  const featuredSlugs = Array.isArray(industry.value?.featured_template_slugs)
    ? industry.value.featured_template_slugs
    : []
  return allTemplates.value.filter((item) => {
    const inIndustry = item.industries && item.industries.length > 0
      ? item.industries.includes(route.params.slug)
      : false
    return inIndustry || featuredSlugs.includes(item.slug)
  })
})
// When no template is tagged with this industry yet, fall back to the curated
// `featured_template_slugs` from the industry meta so niche industry hubs still
// surface real, localized, on-topic templates instead of an empty list.
const curatedTemplates = computed(() => {
  if (!allTemplates.value) return []
  const featuredSlugs = Array.isArray(industry.value?.featured_template_slugs)
    ? industry.value.featured_template_slugs
    : []
  if (!featuredSlugs.length) return []
  const templatesBySlug = new Map(allTemplates.value.map((item) => [item.slug, item]))
  return featuredSlugs
    .map((slug) => templatesBySlug.get(slug))
    .filter(Boolean)
})
const templates = computed(() => (dbTemplates.value.length ? dbTemplates.value : curatedTemplates.value))
// Local templates (data/templates/content/{slug}.json with a `fallback`) that
// declare this industry, even when the live API catalog does not list them
// under it. These render via the data-driven template pages and must surface
// on their industry hub too. Deduped against API templates by slug below so a
// future API import never produces duplicates. Only this industry's cards
// travel in the payload; the card index itself stays on the server.
const { data: localIndustryTemplates } = await useAsyncData(
  () => `template-local-industry:${route.params.slug}`,
  () => (industry.value
    ? loadTemplateCardIndex().then((index) => localizeTemplateCards(
        withoutConsolidatedTemplates(index.local.filter(
          (tpl) => Array.isArray(tpl?.industries) && tpl.industries.includes(route.params.slug),
        )),
        index,
      ))
    : Promise.resolve([])),
  { default: () => [] },
)

// Curated fallback: emerging industries (e.g. aerospace) may not yet have any
// template directly tagged with their slug in the catalog. When that happens we
// surface the industry's hand-picked `featured_template_slugs` so the hub still
// lists genuinely relevant, localized templates instead of rendering empty.
// Populated industries are unaffected — this only runs when `templates` is empty.
const displayTemplates = computed(() => {
  const apiTemplates = templates.value.length > 0
    ? templates.value
    : (() => {
        const featuredSlugs = Array.isArray(industry.value?.featured_template_slugs)
          ? industry.value.featured_template_slugs
          : []
        if (!featuredSlugs.length || !allTemplates.value) return templates.value
        const bySlug = new Map(allTemplates.value.map((item) => [item.slug, item]))
        return featuredSlugs
          .map((slug) => bySlug.get(slug))
          .filter(Boolean)
      })()
  // Merge the local templates that declare this industry, deduped against the
  // API list by slug.
  const apiSlugs = new Set(apiTemplates.map((item) => item.slug))
  const localOnly = (localIndustryTemplates.value || []).filter((item) => !apiSlugs.has(item.slug))
  return [...apiTemplates, ...localOnly]
})
// No template carries this industry, and it features none: the catalog has
// loaded and lists none here.
const hubIsEmpty = computed(() => !loading.value && Boolean(allTemplates.value) && displayTemplates.value.length === 0)
// The use-case guide of an upgraded hub (SEO + GEO plan item #27): its words
// in data/seo/industry-hubs/<slug>.js, what the templates' forms use and the
// plans resolved against the live matrix. Loaded on the server and handed to
// the browser in the payload; a hub without a guide renders as before.
const { matrix: planMatrix } = usePlanMatrix()
const hubFeatureFlags = useState('featureFlags', () => ({}))
const { data: hubGuide } = await useAsyncData(
  () => `template-industry-guide:${route.params.slug}`,
  () => (industry.value && hasIndustryHubGuide(route.params.slug)
    ? loadIndustryHubGuide(route.params.slug, { matrix: planMatrix?.value, flags: hubFeatureFlags.value })
      .catch((error) => {
        // The hub still renders its templates; say why its guide is missing.
        console.error('[industry-hub-guide]', route.params.slug, error)
        return null
      })
    : Promise.resolve(null)),
  { default: () => null },
)
const hubAuthor = TOMER_GAL
const publicAssetUrl = usePublicAssetUrl()
const seoContent = computed(() => industry.value?.seo_content || null)
const breadcrumbs = computed(() => {
  if (!industry.value) {
    return [{ to: { name: "templates" }, name: t('templates_page.breadcrumb_templates') }]
  }
  return [
    { to: { name: "templates" }, name: t('templates_page.breadcrumb_templates') },
    { name: industry.value.name },
  ]
})

useOpnSeoMeta({
  title: () => {
    if (!industry.value) return t('templates_page.not_found_industry_title')
    if (catalogUnavailable.value) return 'התבניות לא נטענו'
    return industry.value.meta_title
  },
  description: () =>
    catalogUnavailable.value && industry.value
      ? 'מאגר התבניות אינו זמין כרגע. אפשר לנסות שוב בעוד רגע.'
      : industry.value
      ? industry.value.meta_description
      : t('templates_page.not_found_industry_description'),
  robots: () => {
    if (!industry.value) return 'noindex, nofollow'
    // Thin hubs pruned in the shared contract; `follow` keeps the links to the
    // templates they wrap.
    if (isPrunedTemplateIndustrySlug(route.params.slug) || route.query.search) return 'noindex, follow'
    return null
  },
  // BreadcrumbList JSON-LD: home -> templates -> <industry name>.
  breadcrumbs: () => {
    if (!industry.value) return []
    return [
      { name: 'בית', url: '/' },
      { name: t('templates_page.breadcrumb_templates'), url: '/templates' },
      { name: industry.value.name, url: `/templates/industries/${route.params.slug}` },
    ]
  },
})
const industryJsonLdCanonical = computed(() => {
  const origin = String(runtimeConfig.public?.appUrl || '').replace(/\/$/, '')
  return origin
    ? `${origin}/templates/industries/${route.params.slug}`
    : `/templates/industries/${route.params.slug}`
})

const industryCollectionJsonLd = computed(() => {
  // An empty hub has no collection to describe.
  if (!industry.value || catalogUnavailable.value || route.query.search || hubIsEmpty.value) return ''
  const origin = String(runtimeConfig.public?.appUrl || '').replace(/\/$/, '')
  const canonical = industryJsonLdCanonical.value
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${canonical}#webpage`,
    url: canonical,
    name: industry.value.meta_title || industry.value.name,
    description: industry.value.meta_description,
    inLanguage: 'he-IL',
    ...(origin ? { isPartOf: { '@id': `${origin}/#website` } } : {}),
    // A guide hub shows a byline, with the author's avatar, and an "updated"
    // date; the node says the same.
    ...(hubGuide.value
      ? { author: authorPersonJsonLd(hubAuthor, origin, { image: 'avatar' }), dateModified: hubGuide.value.updatedAt }
      : {}),
    mainEntity: {
      '@type': 'ItemList',
      itemListOrder: 'https://schema.org/ItemListUnordered',
      numberOfItems: displayTemplates.value.length,
      itemListElement: displayTemplates.value.slice(0, 30).map((tpl, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: tpl.name,
        ...(tpl.short_description ? { description: tpl.short_description } : {}),
        url: origin ? `${origin}/templates/${tpl.slug}` : `/templates/${tpl.slug}`,
      })),
    },
    publisher: origin ? { '@id': `${origin}/#organization` } : { '@type': 'Organization', name: appName.value },
  })
})

const industryFaqJsonLd = computed(() => {
  // Every question the page shows, in its order: the guide's on a guide hub,
  // otherwise the category's (TemplateCategorySeoContent) and then the
  // seo_content section's below it. Reading a single array left a visible FAQ
  // without FAQPage twice: until 2026-08 on every hub whose FAQ lived in
  // industry.faqs, then on human resources, whose FAQ lives in seo_content.
  const faqs = industryHubPageFaqs({ guide: hubGuide.value, industry: industry.value })
  if (!faqs.length || catalogUnavailable.value) return ''
  const canonical = industryJsonLdCanonical.value
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    '@id': `${canonical}#faq`,
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${canonical}#webpage` },
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  })
})

useHead({
  titleTemplate: (titleChunk) => {
    const brand = appName.value
    // Disable title template for longer titles
    if (
      industry.value &&
      industry.value.meta_title.length < 60 &&
      !industry.value.meta_title.toLowerCase().includes(brand.toLowerCase())
    ) {
      return titleChunk
        ? `${titleChunk} - ${brand}`
        : t('templates_page.page_title_with_brand')
    }
    return titleChunk ? titleChunk : t('templates_page.page_title_with_brand')
  },
  // CollectionPage + ItemList JSON-LD listing the templates that belong
  // to this industry. Same shape as the type slug page so SERP rendering
  // is consistent across both category dimensions.
  //
  // Entries are filtered on innerHTML: a block that has nothing to say must be
  // dropped, not emitted empty. useHead renders `innerHTML: ''` as an empty
  // application/ld+json script tag, which every structured-data parser reports
  // as a syntax error - 50 industry pages shipped one because the FAQ block
  // returns '' for the 58 industries with no curated FAQ.
  script: computed(() => [
    {
      key: 'template-industry-collection-jsonld',
      innerHTML: industryCollectionJsonLd.value,
    },
    {
      key: 'template-industry-faq-jsonld',
      innerHTML: industryFaqJsonLd.value,
    },
  ].filter((entry) => entry.innerHTML).map((entry) => ({
    type: 'application/ld+json',
    ...entry,
  }))),
})
</script>
