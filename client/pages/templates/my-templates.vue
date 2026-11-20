<template>
  <div :dir="isRtl ? 'rtl' : 'ltr'" class="flex min-h-full flex-col bg-transparent">
    <div class="flex-1 px-4 py-6 sm:px-8 md:px-10">
      <div class="mx-auto w-full max-w-6xl">
        <AppBreadcrumbs :items="breadcrumbs" />

        <header class="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="min-w-0">
            <h1 class="text-2xl font-semibold leading-tight tracking-tight text-ink-900">
              {{ t('templates_page.my_templates_title') }}
            </h1>
            <p class="mt-2 max-w-prose text-sm leading-6 text-ink-600">
              {{ t('templates_page.my_templates.workspace_intro') }}
            </p>
          </div>

          <UButton
            color="primary"
            variant="soft"
            size="md"
            trailing-icon="i-heroicons-arrow-down"
            :label="t('templates_page.my_templates.gallery')"
            class="min-h-11 justify-center sm:flex-shrink-0"
            data-testid="my-templates-gallery"
            @click="showGallery"
          />
        </header>

        <section aria-labelledby="saved-templates-heading">
          <div class="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 id="saved-templates-heading" class="text-lg font-semibold text-ink-900">
              {{ t('templates_page.my_templates.saved_title') }}
            </h2>
            <span v-if="hasTemplates" class="text-sm tabular-nums text-ink-500">
              {{ t('templates_page.my_templates.count_summary', { count: totalCount }, totalCount) }}
            </span>
          </div>
        <ClientOnly>
          <div v-if="isError && hasTemplates" class="mb-4 flex flex-wrap items-center gap-3 text-sm text-ink-600" role="status" data-testid="my-templates-stale">
            <p>{{ t('templates_page.my_templates.refresh_error') }}</p>
            <UButton
              color="neutral"
              variant="link"
              class="min-h-11"
              :loading="isFetching"
              :label="t('templates_page.my_templates.error_retry')"
              @click="() => refetch()"
            />
          </div>
          <!--
            Toolbar. Every control is conditional on being able to do something:
            a shelf of one template needs no sort, no view switch and no
            visibility filter, and rendering them anyway is three dead widgets
            above a single card.
          -->
          <section
            v-if="hasTemplates"
            class="mb-5 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between"
          >
            <UInput
              v-model="search"
              type="search"
              :dir="fieldDir(search)"
              :placeholder="t('templates_page.my_templates.search_placeholder')"
              :aria-label="t('templates_page.my_templates.search_label')"
              icon="i-heroicons-magnifying-glass"
              size="md"
              :ui="{ root: 'w-full xl:max-w-xs', base: 'min-h-11 text-[1rem] sm:text-sm' }"
              data-testid="my-templates-search"
            />

            <div
              v-if="showVisibilityFilter || showSort || showViewToggle"
              class="flex flex-wrap items-center gap-2 xl:flex-shrink-0"
            >
              <USelect
                v-if="showVisibilityFilter"
                v-model="visibility"
                :items="visibilityItems"
                value-key="value"
                icon="i-heroicons-funnel"
                size="md"
                class="min-w-0 flex-1 sm:w-40 sm:flex-none"
                :ui="{ base: 'min-h-11 w-full' }"
                :aria-label="t('templates_page.my_templates.visibility_label')"
                data-testid="my-templates-visibility"
              />
              <USelect
                v-if="showSort"
                v-model="sortBy"
                :items="sortItems"
                value-key="value"
                icon="i-heroicons-bars-arrow-down"
                size="md"
                class="min-w-0 flex-1 sm:w-48 sm:flex-none"
                :ui="{ base: 'min-h-11 w-full' }"
                :aria-label="t('templates_page.my_templates.sort_label')"
                data-testid="my-templates-sort"
              />
              <div
                v-if="showViewToggle"
                class="hidden items-center gap-0.5 rounded-lg border border-ink-200 bg-white p-0.5 sm:flex"
                role="group"
                :aria-label="t('templates_page.my_templates.view_label')"
              >
                <button
                  v-for="option in viewOptions"
                  :key="option.value"
                  type="button"
                  class="flex h-11 w-11 items-center justify-center rounded-md t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
                  :class="view === option.value ? 'bg-brand-50 text-brand-700' : 'text-ink-500 hover:bg-ink-50'"
                  :aria-pressed="view === option.value"
                  :aria-label="option.label"
                  :title="option.label"
                  :data-testid="`my-templates-view-${option.value}`"
                  @click="setView(option.value)"
                >
                  <UIcon :name="option.icon" class="h-4 w-4" />
                </button>
              </div>
            </div>
          </section>

          <!--
            Live region for the filtered count. Mounted from the moment there is
            anything to filter — a region that appears together with its own
            first message is announced unreliably.

            The message and the visible row are deliberately separate: filtering
            down to nothing still has to be announced, but showing "0 of 5" as a
            heading directly above a panel that already says so in prose is just
            saying it twice.
          -->
          <div
            v-if="hasTemplates"
            aria-live="polite"
            data-testid="my-templates-results-count"
            :class="showResultsSummary
              ? 'mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-500'
              : 'sr-only'"
          >
            <span v-if="filterAnnouncement">{{ filterAnnouncement }}</span>
            <button
              v-if="showResultsSummary"
              type="button"
              class="min-h-11 rounded font-medium text-brand-700 t-fast hover:text-brand-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
              data-testid="my-templates-clear"
              @click="resetFilters"
            >
              {{ t('templates_page.my_templates.reset_filters') }}
            </button>
          </div>

          <!--
            Loading. The skeleton mirrors the card it is standing in for — a 44px
            identity tile, three lines of text, one action — so nothing jumps
            when the data lands.
          -->
          <div
            v-if="isInitialLoading"
            class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
            data-testid="my-templates-loading"
          >
            <div v-for="n in 3" :key="`skeleton-${n}`" class="surface-panel flex flex-col gap-3 rounded-xl p-4">
              <div class="flex items-start gap-3">
                <USkeleton class="h-11 w-11 flex-shrink-0 rounded-lg" />
                <div class="min-w-0 flex-1 space-y-2">
                  <USkeleton class="h-4 w-2/3" />
                  <USkeleton class="h-3.5 w-full" />
                  <USkeleton class="h-3 w-1/2" />
                </div>
              </div>
              <div class="mt-auto border-t border-ink-100 pt-3">
                <USkeleton class="h-8 w-full rounded-md" />
              </div>
            </div>
          </div>

          <!-- Error: never silently rendered as "you have no templates". -->
          <div
            v-else-if="isError && !hasTemplates"
            class="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-red-200 bg-red-50/50 px-6 py-12 text-center"
            data-testid="my-templates-error"
          >
            <UIcon name="i-heroicons-exclamation-triangle" class="h-9 w-9 text-red-400" />
            <div>
              <h3 class="text-base font-semibold text-ink-900">
                {{ t('templates_page.my_templates.error_title') }}
              </h3>
              <p class="mx-auto mt-1 max-w-md text-sm leading-6 text-ink-600">
                {{ t('templates_page.my_templates.error_body') }}
              </p>
            </div>
            <UButton
              color="neutral"
              variant="outline"
              icon="i-heroicons-arrow-path"
              :loading="isFetching"
              :label="t('templates_page.my_templates.error_retry')"
              class="min-h-11"
              data-testid="my-templates-retry"
              @click="() => refetch()"
            />
          </div>

          <div
            v-else-if="!hasTemplates"
            class="rounded-xl border border-ink-200 bg-surface-muted p-5 sm:p-6"
            data-testid="my-templates-empty"
          >
            <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div class="max-w-xl">
                <h3 class="text-base font-semibold text-ink-900">
                  {{ t('templates_page.my_templates.empty_title') }}
                </h3>
                <p class="mt-2 text-sm leading-6 text-ink-600">
                  {{ t('templates_page.my_templates.empty_body') }}
                </p>
              </div>
              <UButton
                color="neutral"
                variant="outline"
                :to="{ name: 'home' }"
                :label="t('templates_page.my_templates.empty_primary')"
                class="min-h-11 justify-center sm:shrink-0"
                data-testid="my-templates-empty-forms"
              />
            </div>

            <details class="group mt-4 border-t border-ink-200 pt-2">
              <summary class="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-sm font-medium text-ink-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [&::-webkit-details-marker]:hidden">
                <UIcon name="i-heroicons-chevron-down" class="size-4 shrink-0 t-fast group-open:rotate-180" aria-hidden="true" />
                {{ t('templates_page.my_templates.empty_steps_title') }}
              </summary>
              <ol class="mt-2 grid gap-x-6 gap-y-2.5 sm:grid-cols-3">
                <li
                  v-for="(step, index) in emptySteps"
                  :key="index"
                  class="flex items-start gap-2.5"
                >
                  <span
                    class="mt-px flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-[11px] font-semibold text-brand-700"
                    aria-hidden="true"
                  >{{ index + 1 }}</span>
                  <span class="text-sm leading-5 text-ink-600">{{ step }}</span>
                </li>
              </ol>
            </details>
          </div>

          <!-- Filtered to nothing -->
          <div
            v-else-if="visibleTemplates.length === 0"
            class="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-ink-200 bg-ink-50/40 px-6 py-12 text-center"
            data-testid="my-templates-no-results"
          >
            <UIcon name="i-heroicons-magnifying-glass" class="h-9 w-9 text-ink-300" />
            <div>
              <h3 class="text-base font-semibold text-ink-900">
                {{ t('templates_page.my_templates.no_results_title') }}
              </h3>
              <p class="mx-auto mt-1 max-w-md text-sm leading-6 text-ink-600">
                {{ trimmedSearch
                  ? t('templates_page.my_templates.no_results_body', { query: trimmedSearch })
                  : t('templates_page.my_templates.no_results_body_generic') }}
              </p>
            </div>
            <UButton
              color="neutral"
              variant="outline"
              icon="i-heroicons-arrow-uturn-left"
              :label="t('templates_page.my_templates.reset_filters')"
              class="min-h-11"
              data-testid="my-templates-reset"
              @click="resetFilters"
            />
          </div>

          <!-- Results -->
          <div
            v-else
            :class="view === 'grid'
              ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3'
              : 'flex flex-col gap-3'"
            data-testid="my-templates-list"
          >
            <MyTemplateCard
              v-for="template in visibleTemplates"
              :key="template.id || template.slug"
              :template="template"
              :view="view"
              @edit="openEdit"
              @delete="askDelete"
            />
          </div>

          <template #fallback>
            <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <USkeleton v-for="n in 3" :key="`ssr-skeleton-${n}`" class="h-40 w-full rounded-xl" />
            </div>
          </template>
        </ClientOnly>
        </section>

        <MyTemplatesAiCta
          ref="aiComposer"
          class="mt-6"
          :seed="aiSeed"
          :title="aiCtaTitle"
        />

        <section
          id="template-gallery"
          ref="gallerySection"
          class="mt-10 border-t border-ink-200 pt-8 sm:mt-12 sm:pt-10"
          aria-labelledby="template-gallery-heading"
        >
          <div class="mb-6">
            <h2
              id="template-gallery-heading"
              ref="galleryHeading"
              tabindex="-1"
              class="scroll-mt-24 rounded text-xl font-semibold text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              {{ t('templates_page.my_templates.gallery') }}
            </h2>
            <p class="mt-2 max-w-prose text-sm leading-6 text-ink-600">{{ t('templates_page.gallery.intro') }}</p>
          </div>
          <div class="-mx-2 rounded-2xl bg-surface-muted p-2 sm:-mx-5 sm:p-5">
            <component :is="galleryComponent" v-if="galleryComponent" @compose="composeFromGallery" />
            <div v-else-if="galleryLoadFailed" class="rounded-xl border border-ink-200 bg-white p-6" role="alert" data-testid="template-gallery-load-error">
              <h3 class="font-semibold text-ink-900">{{ t('templates_page.gallery.error_title') }}</h3>
              <p class="mt-2 text-sm leading-6 text-ink-600">{{ t('templates_page.gallery.error_body') }}</p>
              <UButton
                class="mt-4 min-h-11"
                color="neutral"
                variant="outline"
                :loading="galleryLoading"
                :label="t('templates_page.my_templates.error_retry')"
                @click="loadGallery"
              />
            </div>
            <TemplateGallerySkeleton v-else />
          </div>
        </section>
      </div>
    </div>

    <!-- Delete confirmation -->
    <UModal
      v-model:open="deleteOpen"
      :title="t('templates_page.my_templates.delete_title')"
      :dismissible="!deleteMutation.isPending.value"
      :ui="{ content: 'sm:max-w-md' }"
      data-testid="my-templates-delete-modal"
    >
      <template #content>
        <div class="flex flex-col gap-4 p-6">
          <div class="flex items-start gap-3">
            <span class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600" aria-hidden="true">
              <UIcon name="i-heroicons-trash" class="h-5 w-5" />
            </span>
            <div class="min-w-0">
              <h2 class="text-lg font-semibold text-ink-900">
                {{ t('templates_page.my_templates.delete_title') }}
              </h2>
              <p class="mt-1 text-sm leading-6 text-ink-600">
                {{ t('templates_page.my_templates.delete_body', { name: pendingDelete?.name }) }}
              </p>
            </div>
          </div>
          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="outline"
              :label="t('templates_page.my_templates.delete_cancel')"
              :disabled="deleteMutation.isPending.value"
              class="min-h-11"
              data-testid="my-templates-delete-cancel"
              @click="deleteOpen = false"
            />
            <UButton
              color="error"
              :loading="deleteMutation.isPending.value"
              :disabled="!pendingDelete?.id"
              class="min-h-11"
              :label="t('templates_page.my_templates.delete_confirm')"
              data-testid="my-templates-delete-confirm"
              @click="confirmDelete"
            />
          </div>
        </div>
      </template>
    </UModal>

    <!-- Metadata editor, reusing the editor's own template modal. -->
    <FormTemplateModal
      v-if="editingTemplate"
      :key="editingTemplate.id"
      :show="editOpen"
      :form="editingTemplate.structure || {}"
      :template="editingTemplate"
      @close="closeEdit"
    />
  </div>
</template>

<script setup>
import { parseTimestamp } from '~/lib/timestamps.js'
import { computed, defineAsyncComponent, nextTick, onMounted, ref, shallowRef, watch } from 'vue'
import { useIntersectionObserver, usePreferredReducedMotion, useWindowScroll } from '@vueuse/core'
import AppBreadcrumbs from '~/components/dashboard/AppBreadcrumbs.vue'
import MyTemplateCard from '~/components/pages/templates/MyTemplateCard.vue'
import MyTemplatesAiCta from '~/components/pages/templates/MyTemplatesAiCta.vue'
import TemplateGallerySkeleton from '~/components/pages/templates/TemplateGallerySkeleton.vue'
import { useAppDirection } from '~/composables/useAppDirection'
import { fieldDir } from '~/lib/bidi.js'
import { readStorageItem, writeStorageItem } from '~/lib/browser/safe-storage'
import { normalizeTemplateSearch as normalize } from '~/lib/templates/gallery'

const FormTemplateModal = defineAsyncComponent(
  () => import('~/components/open/forms/components/templates/FormTemplateModal.vue'),
)

definePageMeta({
  middleware: 'auth',
  layout: 'dashboard',
})

const VIEW_STORAGE_KEY = 'formy:my-templates-view'

const { t, locale } = useI18n()
const { isRtl } = useAppDirection()
const { dashboardCrumb } = useBreadcrumbs()
const { success: successToast, error: errorToast } = useAlert()

const breadcrumbs = computed(() => [
  dashboardCrumb(),
  { label: t('templates_page.my_templates_title') },
])

useOpnSeoMeta({
  title: t('templates_page.my_templates_seo_title'),
  description: t('templates_page.my_templates_seo_description'),
  noindex: true,
})

const { list, remove } = useTemplates()
const {
  data: templates,
  isLoading,
  isError,
  isFetching,
  isFetched,
  refetch,
} = list({ params: { onlymy: true } })

const deleteMutation = remove()

// ---- Filters -----------------------------------------------------------
const search = ref('')
const visibility = ref('all')
const sortBy = ref('recent')
const view = ref('grid')

const visibilityItems = computed(() => [
  { label: t('templates_page.my_templates.visibility_all'), value: 'all' },
  { label: t('templates_page.my_templates.visibility_public'), value: 'public' },
  { label: t('templates_page.my_templates.visibility_private'), value: 'private' },
])

const sortItems = computed(() => [
  { label: t('templates_page.my_templates.sort_recent'), value: 'recent' },
  { label: t('templates_page.my_templates.sort_created'), value: 'created' },
  { label: t('templates_page.my_templates.sort_name'), value: 'name' },
])

const viewOptions = computed(() => [
  { value: 'grid', icon: 'i-heroicons-squares-2x2', label: t('templates_page.my_templates.view_grid') },
  { value: 'list', icon: 'i-heroicons-bars-3', label: t('templates_page.my_templates.view_list') },
])

function setView(next) {
  view.value = next
  writeStorageItem('local', VIEW_STORAGE_KEY, next)
}

onMounted(() => {
  const stored = readStorageItem('local', VIEW_STORAGE_KEY)
  if (stored === 'grid' || stored === 'list') view.value = stored
})

// ---- Derived lists -----------------------------------------------------
const allTemplates = computed(() => (Array.isArray(templates.value) ? templates.value : []))
const totalCount = computed(() => allTemplates.value.length)
const hasTemplates = computed(() => totalCount.value > 0)
const isInitialLoading = computed(() => isLoading.value && !hasTemplates.value)
const trimmedSearch = computed(() => search.value.trim())
const isFiltering = computed(() => Boolean(trimmedSearch.value) || visibility.value !== 'all')

function timestamp(value) {
  return parseTimestamp(value)?.getTime() ?? 0
}

const visibleTemplates = computed(() => {
  const needle = normalize(trimmedSearch.value)

  const filtered = allTemplates.value.filter((template) => {
    if (visibility.value === 'public' && !template?.publicly_listed) return false
    if (visibility.value === 'private' && template?.publicly_listed) return false
    if (!needle) return true

    return [template?.name, template?.short_description, template?.slug]
      .some(field => normalize(field).includes(needle))
  })

  const sorted = [...filtered]

  if (sortBy.value === 'name') {
    const collator = new Intl.Collator(locale.value || 'he', { sensitivity: 'base', numeric: true })
    sorted.sort((a, b) => collator.compare(a?.name || '', b?.name || ''))
    return sorted
  }

  const field = sortBy.value === 'created' ? 'created_at' : 'updated_at'
  sorted.sort((a, b) => timestamp(b?.[field] ?? b?.created_at) - timestamp(a?.[field] ?? a?.created_at))
  return sorted
})

const showResultsSummary = computed(() => isFiltering.value && visibleTemplates.value.length > 0)

// Announced whenever a filter is active, including when it matches nothing —
// the visible summary row is suppressed in that case because the no-results
// panel below already says it, but a reader who cannot see that panel still
// needs to hear that the list changed.
const filterAnnouncement = computed(() => (
  isFiltering.value
    ? t('templates_page.my_templates.filtered_summary', {
      shown: visibleTemplates.value.length,
      total: totalCount.value,
    })
    : ''
))

// ---- Adaptive chrome ---------------------------------------------------
// A personal shelf is usually two or three templates. Sorting one card,
// switching the layout of one card, or filtering by a visibility the reader
// only uses one of are all controls that cannot change what is on screen, so
// they are not drawn. What is left for a small shelf is a single search box.
const hasMixedVisibility = computed(() => {
  let seenPublic = false
  let seenPrivate = false

  for (const template of allTemplates.value) {
    if (template?.publicly_listed) seenPublic = true
    else seenPrivate = true
    if (seenPublic && seenPrivate) return true
  }

  return false
})

const showVisibilityFilter = computed(() => hasMixedVisibility.value)
const showSort = computed(() => totalCount.value > 1)
const showViewToggle = computed(() => totalCount.value > 1)

// Deleting the last public template hides the visibility filter; without this
// the reader would be left on "public only" with an empty shelf and no control
// to undo it.
watch(hasMixedVisibility, (mixed) => {
  if (!mixed) visibility.value = 'all'
})

function resetFilters() {
  search.value = ''
  visibility.value = 'all'
}

// ---- AI hand-off -------------------------------------------------------
// A search that found nothing is the strongest statement of intent this page
// ever sees, so that exact text becomes the seed of the AI prompt.
const galleryIntent = ref('')
const aiComposer = ref(null)
const aiSeed = computed(() => galleryIntent.value || (visibleTemplates.value.length === 0 ? trimmedSearch.value : ''))
const aiCtaTitle = computed(() => (
  aiSeed.value
    ? t('templates_page.my_templates.ai.search_cta', { query: aiSeed.value })
    : ''
))

// Keep both the catalog request and its browsing UI off the initial shelf path.
const gallerySection = ref(null)
const galleryHeading = ref(null)
const galleryComponent = shallowRef(null)
const galleryLoading = ref(false)
const galleryLoadFailed = ref(false)
const reducedMotion = usePreferredReducedMotion()
const { y: pageScrollY } = useWindowScroll()
const galleryCanObserve = computed(() => isFetched.value || pageScrollY.value > 0)
const { isSupported: observerSupported, resume: startGalleryObserver, stop: stopGalleryObserver } = useIntersectionObserver(
  gallerySection,
  ([entry]) => {
    if (entry?.isIntersecting) loadGallery()
  },
  { rootMargin: '360px', immediate: false },
)

// Do not measure the temporary shelf height. Scrolling or jumping can still
// request the gallery while the personal query is pending.
watch(galleryCanObserve, (ready) => {
  if (ready && !galleryComponent.value && !galleryLoading.value) startGalleryObserver()
}, { immediate: true, flush: 'post' })

onMounted(() => {
  if (!observerSupported.value) loadGallery()
})

function loadGallery() {
  if (galleryComponent.value || galleryLoading.value) return
  galleryLoading.value = true
  galleryLoadFailed.value = false
  stopGalleryObserver()
  import('~/components/pages/templates/MyTemplatesGallery.vue')
    .then(module => { galleryComponent.value = module.default })
    .catch(() => { galleryLoadFailed.value = true })
    .finally(() => { galleryLoading.value = false })
}

function showGallery() {
  loadGallery()
  galleryHeading.value?.scrollIntoView({
    behavior: reducedMotion.value === 'reduce' ? 'auto' : 'smooth',
    block: 'start',
  })
  galleryHeading.value?.focus({ preventScroll: true })
}

function composeFromGallery(prompt) {
  galleryIntent.value = prompt
  nextTick(() => aiComposer.value?.focusPrompt())
}

// ---- Delete ------------------------------------------------------------
const deleteOpen = ref(false)
const pendingDelete = ref(null)

function askDelete(template) {
  pendingDelete.value = template
  deleteOpen.value = true
}

function confirmDelete() {
  const template = pendingDelete.value
  if (!template?.id) {
    deleteOpen.value = false
    return
  }

  deleteMutation.mutateAsync(template.id)
    .then(() => {
      successToast(t('templates_page.my_templates.delete_success'))
      deleteOpen.value = false
      pendingDelete.value = null
    })
    .catch((error) => {
      errorToast(
        error?.response?.data?.message
          || error?.data?.message
          || t('templates_page.my_templates.delete_error'),
      )
    })
}

// ---- Edit --------------------------------------------------------------
const editOpen = ref(false)
const editingTemplate = ref(null)

function openEdit(template) {
  editingTemplate.value = template
  editOpen.value = true
}

function closeEdit() {
  editOpen.value = false
  editingTemplate.value = null
}

const emptySteps = computed(() => [
  t('templates_page.my_templates.empty_step_1'),
  t('templates_page.my_templates.empty_step_2'),
  t('templates_page.my_templates.empty_step_3'),
])
</script>
