<template>
  <div ref="galleryElement" class="@container/gallery" data-testid="template-gallery">
    <TemplateGallerySkeleton v-if="isPending" />
    <div v-else-if="isError && !catalog.length" class="rounded-xl border border-ink-200 bg-white p-6 sm:p-8" role="alert" data-testid="template-gallery-error">
      <h3 class="font-semibold text-ink-900">{{ t('templates_page.gallery.error_title') }}</h3>
      <p class="mt-2 max-w-xl text-sm leading-6 text-ink-600">{{ t('templates_page.gallery.error_body') }}</p>
      <UButton
        color="neutral"
        variant="outline"
        icon="i-heroicons-arrow-path"
        class="mt-4 min-h-11"
        :label="t('templates_page.my_templates.error_retry')"
        :loading="isFetching"
        data-testid="template-gallery-retry"
        @click="() => refetch()"
      />
    </div>
    <div v-else-if="!catalog.length" class="rounded-xl border border-ink-200 bg-white px-6 py-8" data-testid="template-gallery-empty">
      <h3 class="font-semibold text-ink-900">{{ t('templates_page.gallery.empty_title') }}</h3>
      <p class="mt-2 text-sm leading-6 text-ink-600">{{ t('templates_page.gallery.empty_body') }}</p>
      <UButton
        color="neutral"
        variant="outline"
        class="mt-4 min-h-11"
        :to="{ name: 'forms-create' }"
        :label="t('templates_page.my_templates.new_form')"
      />
    </div>
    <template v-else>
      <div v-if="isError" class="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-600" role="status" data-testid="template-gallery-stale">
        <p>{{ t('templates_page.gallery.refresh_error') }}</p>
        <UButton
          color="neutral"
          variant="link"
          class="min-h-11"
          :label="t('templates_page.my_templates.error_retry')"
          :loading="isFetching"
          @click="() => refetch()"
        />
      </div>

      <div class="flex flex-col gap-3 @[32rem]/gallery:flex-row">
        <UInput
          v-model="search"
          type="search"
          :dir="fieldDir(search)"
          icon="i-heroicons-magnifying-glass"
          size="lg"
          :placeholder="t('templates_page.gallery.search_placeholder')"
          :aria-label="t('templates_page.gallery.search_label')"
          :ui="{ root: 'min-w-0 flex-1', base: 'min-h-12 text-base' }"
          data-testid="template-gallery-search"
        />
        <UButton
          color="neutral"
          :variant="filtersOpen || activeFilterCount ? 'soft' : 'outline'"
          icon="i-heroicons-adjustments-horizontal"
          class="min-h-12 justify-center @[32rem]/gallery:shrink-0"
          :label="activeFilterCount
            ? t('templates_page.gallery.filters_active', { count: activeFilterCount })
            : t('templates_page.gallery.filters')"
          :aria-expanded="filtersOpen"
          :aria-controls="filterPanelId"
          data-testid="template-gallery-filters-toggle"
          @click="filtersOpen = !filtersOpen"
        />
      </div>

      <div v-if="filtersOpen" :id="filterPanelId" class="mt-3 grid gap-3 rounded-xl border border-ink-200 bg-white p-4 @[32rem]/gallery:grid-cols-2">
        <div class="min-w-0">
          <label :for="typeId" class="mb-1.5 block text-sm font-medium text-ink-700">{{ t('templates_page.gallery.type_label') }}</label>
          <USelectMenu
            :id="typeId"
            v-model="selectedType"
            :items="typeOptions"
            value-key="value"
            :aria-label="filterControlLabel('templates_page.gallery.type_label', typeOptions, selectedType)"
            :search-input="{ placeholder: t('templates_page.gallery.find_type'), 'aria-label': t('templates_page.gallery.find_type') }"
            :ui="{ base: 'min-h-11 w-full', item: 'min-h-11', input: 'min-h-11 text-base' }"
            data-testid="template-gallery-type"
          />
        </div>
        <div class="min-w-0">
          <label :for="industryId" class="mb-1.5 block text-sm font-medium text-ink-700">{{ t('templates_page.gallery.industry_label') }}</label>
          <USelectMenu
            :id="industryId"
            v-model="selectedIndustry"
            :items="industryOptions"
            value-key="value"
            :aria-label="filterControlLabel('templates_page.gallery.industry_label', industryOptions, selectedIndustry)"
            :search-input="{ placeholder: t('templates_page.gallery.find_industry'), 'aria-label': t('templates_page.gallery.find_industry') }"
            :ui="{ base: 'min-h-11 w-full', item: 'min-h-11', input: 'min-h-11 text-base' }"
            data-testid="template-gallery-industry"
          />
        </div>
      </div>

      <div class="mt-3 flex flex-wrap gap-1.5" role="group" :aria-label="t('templates_page.gallery.quick_types')">
        <UButton
          v-for="type in quickTypes"
          :key="type.value"
          :color="selectedType === type.value ? 'primary' : 'neutral'"
          :variant="selectedType === type.value ? 'soft' : 'ghost'"
          class="min-h-11 px-3"
          :aria-pressed="selectedType === type.value"
          :label="type.label"
          :data-testid="`gallery-type-${type.value}`"
          @click="selectedType = type.value"
        />
      </div>

      <div class="sr-only" role="status" aria-atomic="true" data-testid="gallery-search-announcement">
        {{ isFiltering ? t('templates_page.gallery.matches', { count: filteredTemplates.length }) : '' }}
      </div>

      <section v-if="!isFiltering && featured.length" class="mt-7" aria-labelledby="gallery-featured-title" data-testid="gallery-featured">
        <h3 id="gallery-featured-title" class="text-lg font-semibold text-ink-900">{{ t('templates_page.gallery.featured_title') }}</h3>
        <p class="mt-1 text-sm leading-6 text-ink-600">{{ t('templates_page.gallery.featured_body') }}</p>
        <div class="mt-4 grid grid-cols-1 gap-4 @[32rem]/gallery:grid-cols-2 @[48rem]/gallery:grid-cols-3">
          <TemplateGalleryCard
            v-for="template in featured"
            :key="template.slug"
            :template="template"
            :category="categoryLabel(template)"
            featured
            @preview="openPreview"
          />
        </div>
      </section>

      <section v-if="isFiltering || browseTemplates.length" class="mt-8" aria-labelledby="gallery-results-title">
        <div class="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h3 id="gallery-results-title" class="text-lg font-semibold text-ink-900">
            {{ isFiltering
              ? t('templates_page.gallery.results_title', { count: filteredTemplates.length })
              : t(featured.length ? 'templates_page.gallery.browse_more' : 'templates_page.gallery.browse_all') }}
          </h3>
          <UButton
            v-if="isFiltering"
            color="neutral"
            variant="link"
            class="min-h-11"
            :label="t('templates_page.my_templates.reset_filters')"
            data-testid="template-gallery-reset"
            @click="resetFilters"
          />
        </div>

        <p v-if="isFiltering && showClosestResults && browseTemplates.length" class="-mt-2 mb-4 text-sm leading-6 text-ink-600" data-testid="gallery-closest-results">
          {{ t('templates_page.closest_results', { query: debouncedSearch.trim() }) }}
        </p>
        <div v-if="!browseTemplates.length" class="rounded-xl border border-ink-200 bg-white px-5 py-8 sm:px-8" data-testid="template-gallery-no-results">
          <h4 class="font-semibold text-ink-900">{{ t('templates_page.gallery.no_results_title') }}</h4>
          <p class="mt-2 max-w-xl text-sm leading-6 text-ink-600">
            {{ search.trim()
              ? t('templates_page.gallery.no_results_body', { query: search.trim() })
              : t('templates_page.gallery.no_results_filtered') }}
          </p>
          <UButton
            color="primary"
            variant="soft"
            class="mt-4 min-h-11"
            :label="t('templates_page.gallery.describe_instead')"
            data-testid="gallery-describe-instead"
            @click="$emit('compose', search.trim())"
          />
        </div>
        <div v-else ref="resultsElement" class="grid grid-cols-1 gap-3 @[32rem]/gallery:grid-cols-2 @[48rem]/gallery:grid-cols-3" data-testid="gallery-results">
          <TemplateGalleryCard
            v-for="template in visibleTemplates"
            :key="template.slug"
            :template="template"
            :category="categoryLabel(template)"
            @preview="openPreview"
          />
        </div>

        <div v-if="browseTemplates.length" class="mt-5 flex flex-col items-center gap-3">
          <p class="text-sm tabular-nums text-ink-500" role="status" data-testid="gallery-visible-count">
            {{ t('templates_page.gallery.visible_count', { shown: visibleTemplates.length, total: browseTemplates.length }) }}
          </p>
          <UButton
            v-if="visibleTemplates.length < browseTemplates.length"
            color="neutral"
            variant="outline"
            icon="i-heroicons-plus"
            class="min-h-11 justify-center px-5"
            :label="t('templates_page.gallery.load_more')"
            data-testid="gallery-load-more"
            @click="loadMore"
          />
        </div>
      </section>

      <NuxtErrorBoundary v-if="selectedTemplate">
        <TemplateGalleryPreview
          v-model:open="previewOpen"
          :template="selectedTemplate"
          @closed="restorePreviewFocus"
        />
        <template #error="{ clearError }">
          <div class="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-ink-200 bg-white p-4" role="alert">
            <p class="text-sm text-ink-600">{{ t('templates_page.gallery.preview_error') }}</p>
            <UButton color="neutral" variant="outline" class="min-h-11" :label="t('templates_page.my_templates.error_retry')" @click="clearError" />
          </div>
        </template>
      </NuxtErrorBoundary>
    </template>
  </div>
</template>

<script setup>
import { defineAsyncComponent } from 'vue'
import { refDebounced } from '@vueuse/core'
import { useTemplateMeta } from '~/composables/data/useTemplateMeta'
import {
  GALLERY_PAGE_SIZE,
  QUICK_TEMPLATE_TYPES,
  featuredTemplates,
  orderGalleryTemplates,
} from '~/lib/templates/gallery'
import {
  TEMPLATE_SEARCH_MODES,
  buildTemplateSearchIndex,
  searchTemplateIndex,
} from '~/lib/templates/template-search'
import { fieldDir } from '~/lib/bidi.js'
import TemplateGalleryCard from './TemplateGalleryCard.vue'
import TemplateGallerySkeleton from './TemplateGallerySkeleton.vue'

defineEmits(['compose'])

const TemplateGalleryPreview = defineAsyncComponent(() => import('./TemplateGalleryPreview.vue'))
const { t, locale } = useI18n()
const { types, industries } = useTemplateMeta()
const uid = useId()
const filterPanelId = `gallery-filters-${uid}`
const typeId = `gallery-type-${uid}`
const industryId = `gallery-industry-${uid}`

const { data, isPending, isError, isFetching, refetch } = useTemplates().list({
  params: { summary: true, public_only: true },
  localize: 'card',
  staleTime: 5 * 60 * 1000,
  retry: 1,
})

const search = ref('')
const debouncedSearch = refDebounced(search, 200)
const selectedType = ref('all')
const selectedIndustry = ref('all')
const filtersOpen = ref(false)
const visibleCount = ref(GALLERY_PAGE_SIZE)
const selectedTemplate = ref(null)
const previewOpen = ref(false)
const previewTrigger = shallowRef(null)
const galleryElement = ref(null)
const resultsElement = ref(null)

const catalog = computed(() => orderGalleryTemplates(data.value || []))
const featured = computed(() => featuredTemplates(catalog.value))
const featuredSlugs = computed(() => new Set(featured.value.map(template => template.slug)))
const searchIndex = computed(() => buildTemplateSearchIndex(catalog.value, { types, industries }))
const activeFilterCount = computed(() => Number(selectedType.value !== 'all') + Number(selectedIndustry.value !== 'all'))
const isFiltering = computed(() => Boolean(search.value.trim()) || Boolean(activeFilterCount.value))

function optionsFor(key, metadata, allLabel) {
  const used = new Set(catalog.value.flatMap(template => template[key] || []))
  const collator = new Intl.Collator(locale.value || 'he')
  return [
    { label: t(allLabel), value: 'all' },
    ...[...metadata.values()]
      .filter(item => used.has(item.slug))
      .sort((a, b) => collator.compare(a.name, b.name))
      .map(item => ({ label: item.name, value: item.slug })),
  ]
}

const typeOptions = computed(() => optionsFor('types', types, 'templates_page.all_types_label'))
const industryOptions = computed(() => optionsFor('industries', industries, 'templates_page.all_industries_label'))
const quickTypes = computed(() => [
  { label: t('templates_page.gallery.all'), value: 'all' },
  ...QUICK_TEMPLATE_TYPES
    .filter(slug => typeOptions.value.some(option => option.value === slug))
    .map(slug => ({ label: t(`templates_page.gallery.quick.${slug}`), value: slug })),
])

const matchesFilters = template => (
  (selectedType.value === 'all' || template.types?.includes(selectedType.value))
  && (selectedIndustry.value === 'all' || template.industries?.includes(selectedIndustry.value))
)
// No fuzzy fallback here: a search that finds nothing offers to describe the
// form instead.
const searchResult = computed(() => {
  const query = debouncedSearch.value.trim()
  return query ? searchTemplateIndex(searchIndex.value, query, { filter: matchesFilters, fuzzy: false }) : null
})
const filteredTemplates = computed(() => searchResult.value?.results ?? catalog.value.filter(matchesFilters))
const showClosestResults = computed(() => searchResult.value?.mode === TEMPLATE_SEARCH_MODES.PARTIAL)
const browseTemplates = computed(() => (
  isFiltering.value
    ? filteredTemplates.value
    : catalog.value.filter(template => !featuredSlugs.value.has(template.slug))
))
const visibleTemplates = computed(() => browseTemplates.value.slice(0, visibleCount.value))

watch([debouncedSearch, selectedType, selectedIndustry], () => {
  visibleCount.value = GALLERY_PAGE_SIZE
})

function categoryLabel(template) {
  return (template.types || []).map(slug => types.get(slug)?.name).find(Boolean) || ''
}

function filterControlLabel(labelKey, options, selected) {
  const value = options.find(option => option.value === selected)?.label
  return [t(labelKey), value].filter(Boolean).join(': ')
}

function resetFilters() {
  search.value = ''
  selectedType.value = 'all'
  selectedIndustry.value = 'all'
}

function openPreview(template, trigger) {
  previewTrigger.value = trigger
  selectedTemplate.value = template
  previewOpen.value = true
}

function restorePreviewFocus() {
  if (previewOpen.value) return
  const target = previewTrigger.value?.isConnected
    ? previewTrigger.value
    : galleryElement.value?.querySelector('input[type="search"]')
  target?.focus({ preventScroll: true })
}

function loadMore() {
  const previousCount = visibleTemplates.value.length
  visibleCount.value += GALLERY_PAGE_SIZE
  nextTick(() => resultsElement.value?.querySelectorAll('button')[previousCount]?.focus())
}
</script>
