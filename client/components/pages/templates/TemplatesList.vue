<template>
  <div>
    <!-- A list with no template at all, an empty hub's, shows the page's own
         empty state when the page gives one, in place of the search and the
         grid: there is nothing in it to search or filter. -->
    <slot
      v-if="!loading && templates.length === 0 && $slots.empty"
      name="empty"
    />
    <section
      v-else
      class="bg-white"
    >
        <VForm
          size="md"
          class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 relative z-20"
        >
          <div class="flex items-center gap-2">
            <div class="flex-1 sm:flex-none" :class="{ 'max-sm:hidden': typeChips.length > 1 }">
              <select-input
                v-if="filterTypes"
                v-model="selectedType"
                name="type"
                :options="typesOptions"
                class="w-full sm:w-auto md:min-w-48"
              />
            </div>
            <div class="flex-1 sm:flex-none">
              <select-input
                v-if="filterIndustries"
                v-model="selectedIndustry"
                name="industry"
                :options="industriesOptions"
                class="w-full sm:w-auto md:min-w-48"
              />
            </div>
          </div>
          <div
            class="flex-1 w-full md:max-w-xs"
            @focusin="loadSearchText"
          >
            <text-input
              v-model="search"
              autocomplete="off"
              name="search"
              :label="t('templates_page.search_label')"
              hide-field-name
              :placeholder="t('templates_page.search_placeholder')"
            />
          </div>
        </VForm>

        <!-- On a phone the kinds of form are chips under the search, one tap
             each, in place of the type menu. They scroll sideways. -->
        <div
          v-if="typeChips.length > 1"
          class="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 sm:hidden [scrollbar-width:none]"
          role="group"
          :aria-label="t('templates_page.type_chips_label')"
          data-testid="templates-type-chips"
        >
          <button
            v-for="chip in typeChips"
            :key="chip.value"
            type="button"
            class="inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-medium t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            :class="selectedType === chip.value
              ? 'border-brand-600 bg-brand-600 text-white'
              : 'border-ink-200 bg-white text-ink-700'"
            :aria-pressed="selectedType === chip.value"
            @click="selectedType = chip.value"
          >
            {{ chip.name }}
          </button>
        </div>

        <div
          v-if="loading"
          class="relative z-10"
        >
          <div
            class="grid gap-8 sm:gap-y-12"
            :class="gridClasses"
          >
            <div
              v-for="i in 8"
              :key="i"
              class="w-full"
            >
              <!-- Template Card Skeleton -->
              <div class="w-full">
                <!-- Image Skeleton -->
                <USkeleton class="aspect-[4/3] rounded-lg w-full" />
                
                <!-- Title Skeleton -->
                <USkeleton class="h-6 mt-4 mb-2 w-full" />
                
                <!-- Description Skeleton -->
                <div class="space-y-2 mt-2 mb-4">
                  <USkeleton class="h-4 w-full" />
                  <USkeleton class="h-4 w-3/4" />
                </div>
                
                <!-- Tags Skeleton -->
                <div class="flex flex-wrap gap-2 mt-4">
                  <USkeleton class="h-6 rounded-full w-16" />
                  <USkeleton class="h-6 rounded-full w-20" />
                  <USkeleton class="h-6 rounded-full w-14" />
                </div>
              </div>
            </div>
          </div>
        </div>
        <p
          v-else-if="enrichedTemplates.length === 0"
          class="text-center mt-4"
        >
          {{ t('templates_page.empty_results') }}
        </p>
        <div
          v-else
          class="relative z-10"
        >
          <p
            v-if="showClosestResults"
            class="mt-6 text-sm text-neutral-600"
            data-testid="templates-closest-results"
          >
            {{ t('templates_page.closest_results', { query: searchTerm.trim() }) }}
          </p>
          <div
            ref="grid"
            class="grid gap-8 sm:gap-y-12"
            :class="gridClasses"
          >
            <single-template
              v-for="(template, index) in enrichedTemplates"
              :key="template.slug"
              :template="template"
              :thumb="thumbFor(template.slug)"
              :priority="prioritizeFirstCard && index === 0"
              :class="{ 'max-sm:hidden': index >= phoneLimit }"
            />
          </div>
          <!-- A phone shows the cards a page at a time. The rest stay in the
               page, hidden, so every template is still one link away. -->
          <div
            v-if="enrichedTemplates.length > phoneLimit"
            class="mt-8 flex flex-col items-center gap-2 sm:hidden"
            data-testid="templates-show-more"
          >
            <p class="text-sm text-ink-600" aria-live="polite">
              {{ t('templates_page.showing_count', { shown: phoneLimit, total: enrichedTemplates.length }) }}
            </p>
            <UButton
              color="neutral"
              variant="outline"
              size="lg"
              class="min-h-11 justify-center px-6"
              :label="t('templates_page.show_more')"
              @click="showMoreOnPhone"
            />
          </div>
        </div>
    </section>

    <slot name="before-lists" />

    <!-- Formy: the category directories are navigation, so they are <nav>
         landmarks, and they list the hubs that are pages in their own right:
         the ones in the sitemap. Every type and industry stays reachable
         from the filters above and from each template's own tags. -->
    <nav
      v-if="showTypes"
      class="py-12 bg-white border-t border-neutral-200 sm:py-16"
      aria-labelledby="templates-types-directory-heading"
    >
      <div class="px-4 mx-auto sm:px-6 lg:px-8 max-w-7xl">
        <div class="flex items-center justify-between">
          <h2
            id="templates-types-directory-heading"
            class="text-xl font-bold tracking-tight text-neutral-900 sm:text-2xl"
          >
            {{ t('templates_page.all_types_label') }}
          </h2>
          <UButton
            v-if="$route.name !== 'templates'"
            :to="{ name: 'templates' }"
            color="neutral"
            size="sm"
            :trailing-icon="forwardIcon"
            :label="t('templates_page.view_all')"
          />
        </div>

        <div
          class="grid grid-cols-1 gap-x-8 gap-y-4 mt-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        >
          <NuxtLink
            v-for="row in directoryTypes"
            :key="row.slug"
            :to="{ params: { slug: row.slug }, name: 'templates-types-slug' }"
            :title="row.name"
            class="text-neutral-600 dark:text-neutral-400 transition-colors duration-300 hover:text-brand-600"
          >
            {{ row.name }}
          </NuxtLink>
        </div>
      </div>
    </nav>

    <nav
      v-if="showIndustries"
      class="py-12 bg-white border-t border-neutral-200 sm:py-16"
      aria-labelledby="templates-industries-directory-heading"
    >
      <div class="px-4 mx-auto sm:px-6 lg:px-8 max-w-7xl">
        <div class="flex items-center justify-between">
          <h2
            id="templates-industries-directory-heading"
            class="text-xl font-bold tracking-tight text-neutral-900 sm:text-2xl"
          >
            {{ t('templates_page.all_industries_label') }}
          </h2>
          <UButton
            v-if="$route.name !== 'templates'"
            :to="{ name: 'templates' }"
            color="neutral"
            size="sm"
            :trailing-icon="forwardIcon"
            :label="t('templates_page.view_all')"
          />
        </div>

        <div
          class="grid grid-cols-1 gap-x-8 gap-y-4 mt-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        >
          <NuxtLink
            v-for="row in directoryIndustries"
            :key="row.slug"
            :to="{
              params: { slug: row.slug },
              name: 'templates-industries-slug',
            }"
            :title="row.name"
            class="text-neutral-600 dark:text-neutral-400 transition-colors duration-300 hover:text-brand-600"
          >
            {{ row.name }}
          </NuxtLink>
        </div>
      </div>
    </nav>
  </div>
</template>

<script setup>
import SingleTemplate from "./SingleTemplate.vue"
import { refDebounced } from "@vueuse/core"
import { useRouteQuery } from "@vueuse/router"
import { useTemplateMeta } from "~/composables/data/useTemplateMeta"
import { useTemplateThumbs } from "~/composables/useTemplateThumbs"
import { pathIsInSitemapExclude } from "~/lib/seo/indexability-contract.js"
import { indexableTemplatesFirst } from "~/lib/templates/template-thumbs.js"
import { loadTemplateSearchText, templateSearchDescription } from "~/lib/templates/template-search-text.js"
import {
  TEMPLATE_SEARCH_MODES,
  buildTemplateSearchIndex,
  searchTemplateIndex,
} from "~/lib/templates/template-search.js"

const props = defineProps({
  templates: {
    type: Array,
    default: () => [],
    required: true,
  },
  loading: {
    type: Boolean,
    default: false,
  },
  showTypes: {
    type: Boolean,
    default: true,
  },
  filterTypes: {
    type: Boolean,
    default: true,
  },
  showIndustries: {
    type: Boolean,
    default: true,
  },
  filterIndustries: {
    type: Boolean,
    default: true,
  },
  gridClasses: {
    type: String,
    default: "grid-cols-1 mt-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4",
  },
  // For a page whose grid starts inside the first phone viewport, so the first
  // card's cover is the LCP element (the /templates/types/* hubs).
  prioritizeFirstCard: {
    type: Boolean,
    default: false,
  },
})

const { t } = useI18n()
const { forwardIcon } = useAppDirection()
const { industries: industriesMap, types: typesMap } = useTemplateMeta()

const industries = computed(() => [...industriesMap.values()])
const types = computed(() => [...typesMap.values()])
const directoryTypes = computed(() => types.value.filter((type) => !pathIsInSitemapExclude(`/templates/types/${type.slug}`)))
const directoryIndustries = computed(() => industries.value.filter((industry) => !pathIsInSitemapExclude(`/templates/industries/${industry.slug}`)))

const search = useRouteQuery('search', '', {
  mode: 'replace',
  transform: value => typeof value === 'string' ? value : '',
})
const debouncedSearch = refDebounced(search, 500)

// The templates arrive as Hebrew cards. The search also matches each
// template's description, which only searchers download: the text loads when
// the search field takes focus or a search starts, and a page rendered with
// ?search= waits for it, so the server and the browser filter the same way.
// The search waits for the text, and searches without it if it cannot load.
const searchText = shallowRef(null)
const searchTextFailed = ref(false)
const loadSearchText = () => (searchText.value
  ? Promise.resolve()
  : loadTemplateSearchText()
      .then((text) => {
        searchText.value = text
        searchTextFailed.value = false
      })
      .catch((error) => {
        searchTextFailed.value = true
        console.error('[templates-search]', error)
      }))
if (search.value) {
  await loadSearchText()
}
watch(search, (value) => {
  if (value) loadSearchText()
})
const searchTerm = computed(() => (searchText.value || searchTextFailed.value ? debouncedSearch.value : ''))

const displayTemplates = computed(() => {
  const text = searchText.value
  return text
    ? props.templates.map((card) => ({ ...card, description: templateSearchDescription(card, text) }))
    : props.templates
})

const selectedType = ref("all")
const selectedIndustry = ref("all")

// A filter offers only the types and industries some listed template carries,
// so no choice in it leads on its own to an empty grid.
const carriedSlugs = (key) => new Set(props.templates.flatMap((template) => (
  Array.isArray(template?.[key]) ? template[key] : []
)))

const industriesOptions = computed(() => {
  const carried = carriedSlugs('industries')
  return [{ name: t('templates_page.all_industries_label'), value: "all" }].concat(
    industries.value
      .filter((industry) => carried.has(industry.slug))
      .map((industry) => ({
        name: industry.name,
        value: industry.slug,
      })),
  )
})

const typesOptions = computed(() => {
  const carried = carriedSlugs('types')
  return [{ name: t('templates_page.all_types_label'), value: "all" }].concat(
    types.value
      .filter((type) => carried.has(type.slug))
      .map((type) => ({
        name: type.name,
        value: type.slug,
      })),
  )
})

const matchesFilters = (item) => {
  if (props.filterTypes && selectedType.value && selectedType.value !== "all"
    && !(Array.isArray(item.types) && item.types.includes(selectedType.value))) {
    return false
  }
  if (props.filterIndustries && selectedIndustry.value && selectedIndustry.value !== "all"
    && !(Array.isArray(item.industries) && item.industries.includes(selectedIndustry.value))) {
    return false
  }
  return true
}

// A template whose page left the index keeps its card but comes after the
// others (indexableTemplatesFirst): the grid opens with the pages in the
// index, which have images of their own.
const filteredBase = computed(() => indexableTemplatesFirst(displayTemplates.value.filter(matchesFilters)))

// Indexed once per templates array (again when the descriptions arrive), not
// per keystroke, and only once someone searches.
const searchIndex = computed(() => buildTemplateSearchIndex(displayTemplates.value, {
  types: typesMap,
  industries: industriesMap,
}))

const searchResult = computed(() => {
  const query = searchTerm.value.trim()
  return query ? searchTemplateIndex(searchIndex.value, query, { filter: matchesFilters }) : null
})

// No template matched every word of the query; say these are the nearest.
const showClosestResults = computed(() => [
  TEMPLATE_SEARCH_MODES.PARTIAL,
  TEMPLATE_SEARCH_MODES.FUZZY,
].includes(searchResult.value?.mode))

const enrichedTemplates = computed(() => searchResult.value?.results ?? filteredBase.value)

// Phone kind-of-form chips: "all", then every type a listed template carries,
// the most used first.
const typeChips = computed(() => {
  if (!props.filterTypes) return []
  const counts = new Map()
  for (const template of props.templates) {
    for (const slug of Array.isArray(template?.types) ? template.types : []) {
      counts.set(slug, (counts.get(slug) || 0) + 1)
    }
  }
  const carried = types.value
    .filter((type) => counts.has(type.slug))
    .sort((a, b) => counts.get(b.slug) - counts.get(a.slug))
    .map((type) => ({ name: type.name, value: type.slug }))
  return [{ name: t('templates_page.all_chip'), value: 'all' }, ...carried]
})

// A phone shows PHONE_PAGE cards, then "more" adds another page. A new search
// or filter starts again from the first page.
const PHONE_PAGE = 24
const phoneLimit = ref(PHONE_PAGE)
const grid = ref(null)
watch([searchTerm, selectedType, selectedIndustry], () => {
  phoneLimit.value = PHONE_PAGE
})
const showMoreOnPhone = () => {
  const firstNew = phoneLimit.value
  phoneLimit.value += PHONE_PAGE
  // Focus moves to the first card that just appeared, so keyboard and screen
  // reader users carry on from where the list grew.
  nextTick(() => grid.value?.children?.[firstNew]?.focus?.())
}

// Every listed template's thumbnail, so a search or a filter asks for nothing.
const { thumbFor } = await useTemplateThumbs(`list:${useRoute().path}`, () => props.templates.map((template) => template?.slug))
</script>
