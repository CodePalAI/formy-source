<template>
  <!--
    Shown under the dashboard's "no forms found" state: a search of the
    workspace's own forms that found nothing may well be someone looking for a
    form Formy already has as a template. The public catalog loads only here.
  -->
  <section
    class="@container/suggestions rounded-2xl border border-ink-200 bg-white p-4 text-start sm:p-6"
    :aria-labelledby="headingId"
    :aria-busy="isLoading ? 'true' : undefined"
    data-testid="dashboard-template-suggestions"
  >
    <h2
      :id="headingId"
      class="text-balance text-base font-semibold leading-7 text-ink-900"
    >
      {{ heading }}
    </h2>

    <div
      v-if="isLoading"
      class="mt-4"
      role="status"
      data-testid="dashboard-template-suggestions-loading"
    >
      <span class="sr-only">{{ t('dashboard.template_suggestions.loading', { query }) }}</span>
      <div
        class="grid grid-cols-1 gap-3 @[32rem]/suggestions:grid-cols-2 @[48rem]/suggestions:grid-cols-3"
        aria-hidden="true"
      >
        <div
          v-for="n in 3"
          :key="n"
          class="h-36 animate-pulse rounded-xl border border-ink-100 bg-ink-50 motion-reduce:animate-none"
        />
      </div>
    </div>

    <div
      v-else-if="loadFailed"
      class="mt-2"
      role="alert"
      data-testid="dashboard-template-suggestions-error"
    >
      <p class="max-w-xl text-sm leading-6 text-ink-600">
        {{ t('dashboard.template_suggestions.error_body') }}
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <UButton
          color="neutral"
          variant="outline"
          icon="i-heroicons-arrow-path"
          class="min-h-11"
          :label="t('dashboard.template_suggestions.retry')"
          :loading="isFetching"
          data-testid="dashboard-template-suggestions-retry"
          @click="() => refetch()"
        />
        <UButton
          color="neutral"
          variant="ghost"
          class="min-h-11"
          :to="gallerySearchTo"
          :label="t('dashboard.template_suggestions.search_gallery')"
        />
      </div>
    </div>

    <template v-else-if="suggestions.length">
      <p class="mt-1 max-w-2xl text-sm leading-6 text-ink-600">
        {{ t('dashboard.template_suggestions.body') }}
      </p>
      <ul
        class="mt-4 grid grid-cols-1 gap-3 @[32rem]/suggestions:grid-cols-2 @[48rem]/suggestions:grid-cols-3"
        data-testid="dashboard-template-suggestions-list"
      >
        <li
          v-for="template in suggestions"
          :key="template.slug"
          class="flex min-w-0"
        >
          <TemplateGalleryCard
            class="w-full"
            :template="template"
            heading-level="h3"
            :display-name="homeTemplateCardName(template.name)"
            :category="categoryLabel(template)"
            :use-to="startTarget(template.slug)"
            :use-label="t('dashboard.template_suggestions.use')"
            @preview="openPreview"
          />
        </li>
      </ul>
      <UButton
        color="primary"
        variant="link"
        class="mt-3 min-h-11 px-0"
        :to="gallerySearchTo"
        :trailing-icon="forwardIcon"
        :label="t('dashboard.template_suggestions.view_all', { query })"
        data-testid="dashboard-template-suggestions-all"
      />
    </template>

    <div
      v-else
      class="mt-1"
      data-testid="dashboard-template-suggestions-empty"
    >
      <p class="max-w-xl text-sm leading-6 text-ink-600">
        {{ t('dashboard.template_suggestions.empty_body') }}
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <UButton
          color="neutral"
          variant="outline"
          icon="i-heroicons-document-duplicate"
          class="min-h-11"
          :to="galleryTo"
          :label="t('dashboard.template_suggestions.browse_all')"
          data-testid="dashboard-template-suggestions-browse"
        />
        <UButton
          v-if="aiAvailable"
          color="primary"
          variant="soft"
          icon="i-heroicons-sparkles"
          class="min-h-11"
          :label="t('dashboard.template_suggestions.build_with_ai')"
          data-testid="dashboard-template-suggestions-ai"
          @click="$emit('start-ai')"
        />
        <UButton
          v-else
          color="primary"
          variant="soft"
          icon="i-heroicons-plus"
          class="min-h-11"
          :to="{ name: 'forms-create' }"
          :label="t('dashboard.template_suggestions.start_blank')"
          data-testid="dashboard-template-suggestions-blank"
        />
      </div>
    </div>

    <NuxtErrorBoundary v-if="selected">
      <TemplateGalleryPreview
        v-model:open="previewOpen"
        :template="selected"
        :use-to="startTarget(selected.slug)"
        @closed="restorePreviewFocus"
      />
    </NuxtErrorBoundary>
  </section>
</template>

<script setup>
import { defineAsyncComponent } from 'vue'
import { useTemplates } from '~/composables/query/useTemplates'
import { useTemplateMeta } from '~/composables/data/useTemplateMeta'
import { useAppDirection } from '~/composables/useAppDirection'
import { orderGalleryTemplates } from '~/lib/templates/gallery'
import { homeTemplateCardName } from '~/lib/templates/home-template-shelf'
import {
  TEMPLATE_SEARCH_MODES,
  buildTemplateSearchIndex,
  normalizeSearchText,
  searchTemplateIndex,
} from '~/lib/templates/template-search'
import TemplateGalleryCard from '~/components/pages/templates/TemplateGalleryCard.vue'

const TemplateGalleryPreview = defineAsyncComponent(() => import('~/components/pages/templates/TemplateGalleryPreview.vue'))

const props = defineProps({
  /** The dashboard search that found none of the workspace's forms. */
  query: { type: String, required: true },
  aiAvailable: { type: Boolean, default: false },
})

defineEmits(['start-ai'])

const SUGGESTION_LIMIT = 3
const START_REF = 'dashboard_search'

const { t } = useI18n()
const { forwardIcon } = useAppDirection()
const { types, industries } = useTemplateMeta()
const headingId = `dashboard-template-suggestions-${useId()}`

const query = computed(() => props.query.trim())
// A query with no letters or digits ("?", "-", an emoji) has no word to look
// for. The search would list every template for it, none of them a match, so
// there is nothing to suggest and no catalog to load.
const searchable = computed(() => normalizeSearchText(query.value) !== '')

// The gallery's own request (MyTemplatesGallery shares its cache), made only
// once this component renders with a query it can search.
const { data, isPending, isError, isFetching, refetch } = useTemplates().list({
  params: { summary: true, public_only: true },
  localize: 'card',
  staleTime: 5 * 60 * 1000,
  retry: 1,
  enabled: searchable,
})

// A disabled query stays pending until it first loads.
const isLoading = computed(() => searchable.value && isPending.value)
const catalog = computed(() => orderGalleryTemplates(data.value || []))
const loadFailed = computed(() => isError.value && !catalog.value.length)
const searchIndex = computed(() => buildTemplateSearchIndex(catalog.value, { types, industries }))
// No fuzzy fallback: a near miss of someone's own form name is no reason to
// suggest a template. The gallery link still offers the fuzzy matches.
const result = computed(() => (searchable.value
  ? searchTemplateIndex(searchIndex.value, query.value, { fuzzy: false })
  : { mode: TEMPLATE_SEARCH_MODES.NONE, results: [] }))
const suggestions = computed(() => result.value.results.slice(0, SUGGESTION_LIMIT))

const heading = computed(() => {
  if (isLoading.value) return t('dashboard.template_suggestions.loading', { query: query.value })
  if (loadFailed.value) return t('dashboard.template_suggestions.error_title', { query: query.value })
  if (!suggestions.value.length) return t('dashboard.template_suggestions.empty_title', { query: query.value })
  return t(result.value.mode === TEMPLATE_SEARCH_MODES.PARTIAL
    ? 'dashboard.template_suggestions.title_closest'
    : 'dashboard.template_suggestions.title', { query: query.value })
})

const galleryTo = { name: 'templates', hash: '#all-templates' }
const gallerySearchTo = computed(() => ({ name: 'templates', query: { search: query.value }, hash: '#all-templates' }))
const startTarget = slug => ({ name: 'forms-create', query: { template: slug, ref: START_REF } })

function categoryLabel(template) {
  return (template.types || []).map(slug => types.get(slug)?.name).find(Boolean) || ''
}

const selected = shallowRef(null)
const previewOpen = ref(false)
const previewTrigger = shallowRef(null)

function openPreview(template, trigger) {
  previewTrigger.value = trigger
  selected.value = template
  previewOpen.value = true
}

function restorePreviewFocus() {
  if (previewOpen.value) return
  if (previewTrigger.value?.isConnected) previewTrigger.value.focus({ preventScroll: true })
}
</script>
