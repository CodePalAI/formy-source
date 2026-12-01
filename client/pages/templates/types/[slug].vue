<template>
  <div class="flex flex-1 flex-col">
    <main
      id="main"
      tabindex="-1"
      class="flex-1"
    >
      <Breadcrumb :path="breadcrumbs" />

      <TemplateNotFound
        v-if="!currentType"
        :title="$t('templates_page.not_found_type_title')"
        :description="$t('templates_page.not_found_type_description')"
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
                {{ currentType.name }}
              </div>
              <h1
                class="text-balance text-3xl font-bold leading-tight tracking-tight text-ink-900 sm:text-4xl lg:text-5xl"
              >
                {{ headingTitle }}
              </h1>
              <!-- A hub with no copy of its own shows its templates, not the
                   generic sentence useTemplateMeta builds for its meta tags.
                   An empty hub drops its copy too: it describes templates
                   the hub does not have. -->
              <p
                v-if="!hubIsEmpty && !currentType.generic_meta_description"
                class="mx-auto mt-4 max-w-xl text-pretty text-base leading-relaxed text-ink-500 sm:text-lg"
              >
                {{ currentType.meta_description }}
              </p>
              <p
                v-if="!hubIsEmpty && !currentType.generic_description && currentType.description && currentType.description !== currentType.meta_description"
                class="mx-auto mt-6 max-w-2xl text-pretty text-sm leading-relaxed text-ink-600 sm:text-base"
              >
                {{ currentType.description }}
              </p>
              <!-- What the templates do and don't do, for a hub whose cards
                   could read as more (scope_note in meta.he.js). -->
              <template v-if="!hubIsEmpty && currentType.scope_note?.text">
                <p class="mx-auto mt-4 max-w-2xl text-pretty text-sm font-medium leading-relaxed text-ink-700 sm:text-base">
                  {{ currentType.scope_note.text }}
                </p>
                <ul
                  v-if="currentType.scope_note.links?.length"
                  class="mx-auto mt-3 flex max-w-2xl flex-wrap justify-center gap-x-5 gap-y-2 text-sm"
                >
                  <li
                    v-for="link in currentType.scope_note.links"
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
              </template>
              <OwnerReviewNote class="mx-auto mt-4 max-w-2xl text-sm leading-6 text-ink-600" />
            </div>
          </div>
        </section>

        <section class="bg-surface">
          <div class="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
            <templates-list
              :templates="templates"
              :loading="loading"
              :filter-types="false"
              :show-industries="false"
              prioritize-first-card
            >
              <template
                v-if="hubIsEmpty"
                #empty
              >
                <TemplateHubEmptyState category-kind="type" />
              </template>
            </templates-list>
          </div>
        </section>

        <TemplateCategorySeoContent
          :category="currentType"
          :templates="templates"
          category-kind="type"
        />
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
import { isPrunedTemplateTypeSlug } from "~/lib/seo/indexability-contract.js"
import { stripBrandSuffix } from "~/lib/seo/serp-appearance.js"

definePageMeta({
  layout: 'templates',
})

const route = useRoute()
const { list } = useTemplates()
const { types: typesMap } = useTemplateMeta()
const { t } = useI18n()
const runtimeConfig = useRuntimeConfig()
const appName = computed(() => runtimeConfig.public?.appName || 'Formy')
const currentType = computed(() => typesMap.get(route.params.slug))

const catalogQuery = list({
  params: { summary: true, public_only: true },
  localize: 'card',
  enabled: computed(() => Boolean(currentType.value)),
})
const { data: allTemplates, isLoading: loading, isFetching: fetching, refetch, suspense } = catalogQuery

if (import.meta.server && currentType.value) {
  await suspense()
}

const { unavailable: catalogUnavailable } = useTemplateRequestState(catalogQuery, 'public-catalog', { catalog: true })

// The curated meta_title carries a terminal " | Formy" for the SERP; the brand
// belongs in <title>, never in the visible heading.
const headingTitle = computed(() =>
  stripBrandSuffix(currentType.value?.meta_title || currentType.value?.name || ""),
)

if (import.meta.server && !currentType.value) {
  const event = useRequestEvent()
  if (event) {
    setResponseStatus(event, 404, 'Template Type Not Found')
  }
}

// Computed
const templates = computed(() => {
  if (!allTemplates.value) return []
  return allTemplates.value.filter((item) => (
    item.types && item.types.length > 0
      ? item.types.includes(route.params.slug)
      : false
  ))
})
// No template carries this type: the catalog has loaded and lists none here.
const hubIsEmpty = computed(() => !loading.value && Boolean(allTemplates.value) && templates.value.length === 0)
const breadcrumbs = computed(() => {
  if (!currentType.value) {
    return [{ to: { name: "templates" }, name: t('templates_page.breadcrumb_templates') }]
  }
  return [
    { to: { name: "templates" }, name: t('templates_page.breadcrumb_templates') },
    { name: currentType.value.name },
  ]
})

useOpnSeoMeta({
  title: () => {
    if (!currentType.value) return t('templates_page.not_found_type_title')
    if (catalogUnavailable.value) return 'התבניות לא נטענו'
    return currentType.value.meta_title
  },
  description: () =>
    catalogUnavailable.value && currentType.value
      ? 'מאגר התבניות אינו זמין כרגע. אפשר לנסות שוב בעוד רגע.'
      : currentType.value
      ? currentType.value.meta_description
      : t('templates_page.not_found_type_description'),
  robots: () => {
    if (!currentType.value) return 'noindex, nofollow'
    // Rows 8 + 44: empty and single-item type hubs with no measured demand are
    // noindexed in the shared contract. `follow` keeps the internal link to the
    // one template the hub wraps. Rendering the tag here as well as in the
    // nuxt.config.ts route rule means an SWR-cached edge response can never
    // serve an indexable version of a pruned hub.
    if (isPrunedTemplateTypeSlug(route.params.slug) || route.query.search) return 'noindex, follow'
    return null
  },
  // BreadcrumbList JSON-LD: home -> templates -> <type name>. Mirrors
  // the trail emitted on the templates index and slug pages so the
  // crumb chain reads consistently across the templates tree.
  breadcrumbs: () => {
    if (!currentType.value) return []
    return [
      { name: 'בית', url: '/' },
      { name: t('templates_page.breadcrumb_templates'), url: '/templates' },
      { name: currentType.value.name, url: `/templates/types/${route.params.slug}` },
    ]
  },
})
const templateTypeCollectionJsonLd = computed(() => {
  // An empty hub has no collection to describe.
  if (!currentType.value || catalogUnavailable.value || route.query.search || hubIsEmpty.value) return ''
  const origin = String(runtimeConfig.public?.appUrl || '').replace(/\/$/, '')
  const canonical = origin
    ? `${origin}/templates/types/${route.params.slug}`
    : `/templates/types/${route.params.slug}`
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${canonical}#webpage`,
    url: canonical,
    name: currentType.value.meta_title || currentType.value.name,
    description: currentType.value.meta_description,
    inLanguage: 'he-IL',
    ...(origin ? { isPartOf: { '@id': `${origin}/#website` } } : {}),
    mainEntity: {
      '@type': 'ItemList',
      itemListOrder: 'https://schema.org/ItemListUnordered',
      numberOfItems: templates.value.length,
      // Cap at 30 - Google ignores beyond ~30 in an ItemList for SERP rendering.
      // Each item carries a description so the rich result text reads usefully
      // even before click-through.
      itemListElement: templates.value.slice(0, 30).map((tpl, i) => ({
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

const templateTypeFaqJsonLd = computed(() => {
  const faqs = currentType.value?.faqs?.filter((faq) => faq?.question && faq?.answer)
  if (!faqs?.length || catalogUnavailable.value) return ''
  const canonical = `${String(runtimeConfig.public?.appUrl || '').replace(/\/$/, '')}/templates/types/${route.params.slug}`
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    '@id': `${canonical}#faq`,
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${canonical}#webpage` },
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: { '@type': 'Answer', text: faq.answer },
    })),
  })
})

useHead({
  titleTemplate: (titleChunk) => {
    const brand = appName.value
    // Disable title template for longer titles
    if (
      currentType.value &&
      currentType.value.meta_title.length < 60 &&
      !currentType.value.meta_title.toLowerCase().includes(brand.toLowerCase())
    ) {
      return titleChunk
        ? `${titleChunk} - ${brand}`
        : t('templates_page.page_title_with_brand')
    }
    return titleChunk ? titleChunk : t('templates_page.page_title_with_brand')
  },
  // CollectionPage + ItemList JSON-LD listing the templates that belong
  // to this type. Lets Google render the category as a real list result
  // (with the templates inside) instead of a single page link.
  // Entries are filtered on innerHTML so a block with nothing to say is dropped
  // rather than emitted as an empty application/ld+json script tag, which
  // structured-data parsers report as a syntax error.
  script: computed(() => [
    {
      key: 'template-type-collection-jsonld',
      innerHTML: templateTypeCollectionJsonLd.value,
    },
    {
      key: 'template-type-faq-jsonld',
      innerHTML: templateTypeFaqJsonLd.value,
    },
  ].filter((entry) => entry.innerHTML).map((entry) => ({
    type: 'application/ld+json',
    ...entry,
  }))),
})
</script>
