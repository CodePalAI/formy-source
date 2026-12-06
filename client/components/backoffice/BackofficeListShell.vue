<template>
  <section
    :class="compactMobile ? 'space-y-2 sm:space-y-4' : 'space-y-4'"
    :aria-busy="isBusy ? 'true' : 'false'"
  >
    <div class="flex flex-wrap items-start justify-between" :class="compactMobile ? 'gap-2 sm:gap-3' : 'gap-3'">
      <div class="min-w-0">
        <h2 class="flex items-center gap-2 text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          {{ title }}
          <UBadge
            v-if="total !== null"
            color="neutral"
            variant="subtle"
            size="sm"
            class="font-mono"
          >
            {{ formattedTotal }}
          </UBadge>
        </h2>
        <p
          v-if="description"
          class="mt-0.5 text-sm text-neutral-500"
          :class="{ 'hidden sm:block': compactMobile }"
        >
          {{ description }}
        </p>
      </div>

      <div class="flex shrink-0 items-center" :class="compactMobile ? 'gap-1 sm:gap-2' : 'gap-2'">
        <slot name="actions" />

        <slot name="controls">
          <BackofficeTableControls
            v-if="toggleableColumns.length || exportable"
            :toggleable-columns="toggleableColumns"
            :is-visible="isColumnVisible"
            :hidden-count="hiddenCount"
            :density="density"
            :exportable="exportable"
            :is-exporting="isExporting"
            :export-progress="exportProgress"
            @toggle-column="$emit('toggle-column', $event)"
            @show-all-columns="$emit('show-all-columns')"
            @update:density="$emit('update:density', $event)"
            @export="$emit('export')"
          />

          <UTooltip :text="autoRefresh ? t('admin.backoffice.list.auto_refresh_on') : t('admin.backoffice.list.auto_refresh_off')">
            <UButton
              :color="autoRefresh ? 'primary' : 'neutral'"
              :variant="autoRefresh ? 'soft' : 'outline'"
              size="sm"
              icon="i-heroicons-signal"
              :aria-label="t('admin.backoffice.list.auto_refresh')"
              :aria-pressed="autoRefresh"
              data-testid="backoffice-auto-refresh"
              @click="$emit('update:auto-refresh', !autoRefresh)"
            />
          </UTooltip>

          <UTooltip :text="t('admin.backoffice.list.refresh')">
            <UButton
              color="neutral"
              variant="outline"
              size="sm"
              icon="i-heroicons-arrow-path"
              :loading="isFetching"
              :aria-label="t('admin.backoffice.list.refresh')"
              data-testid="backoffice-refresh"
              data-backoffice-action="refresh"
              @click="$emit('refresh')"
            />
          </UTooltip>
        </slot>
      </div>
    </div>

    <slot name="summary" />

    <BackofficeSegments
      v-if="segments.length"
      :segments="segments"
      :filters="segmentFilters"
      @apply="$emit('apply-segment', $event)"
    />

    <div
      class="flex flex-wrap items-center gap-2"
      role="search"
      data-backoffice-action="search"
      :aria-label="t('admin.backoffice.list.filters_label')"
    >
      <slot name="filters" />
      <UButton
        v-if="isFiltered && showClearFilters"
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-heroicons-x-mark"
        data-testid="backoffice-clear-filters"
        @click="$emit('clear-filters')"
      >
        {{ t('admin.backoffice.list.clear_filters') }}
      </UButton>
    </div>

    <!--
      Anything that acts on the rows themselves — bulk selection, scope chips —
      sits between the filters and the table, where it reads as part of the
      list rather than as page chrome.
    -->
    <slot name="toolbar" />

    <div
      v-if="error"
      class="rounded-lg border border-rose-200 bg-rose-50 p-5 dark:border-rose-900 dark:bg-rose-950/30"
      role="alert"
      data-testid="backoffice-error"
    >
      <div class="flex items-start gap-3">
        <UIcon
          name="i-heroicons-exclamation-triangle"
          class="mt-0.5 size-5 shrink-0 text-rose-600 dark:text-rose-400"
          aria-hidden="true"
        />
        <div class="min-w-0 space-y-2">
          <h3 class="font-semibold text-rose-900 dark:text-rose-100">
            {{ t('admin.backoffice.list.error_title') }}
          </h3>
          <p class="text-sm text-rose-800 dark:text-rose-200">
            {{ errorMessage || t('admin.backoffice.list.error_description') }}
          </p>
          <UButton
            size="sm"
            color="error"
            variant="solid"
            icon="i-heroicons-arrow-path"
            :loading="isFetching"
            @click="$emit('refresh')"
          >
            {{ t('admin.backoffice.list.retry') }}
          </UButton>
        </div>
      </div>
    </div>

    <div
      v-if="showSkeleton"
      class="space-y-2"
      data-testid="backoffice-loading"
    >
      <USkeleton
        v-for="index in 6"
        :key="index"
        class="h-10 rounded"
      />
    </div>

    <div
      v-else-if="showEmpty"
      class="rounded-lg border border-dashed border-neutral-200 p-10 text-center dark:border-neutral-800"
      data-testid="backoffice-empty"
    >
      <UIcon
        :name="isFiltered ? 'i-heroicons-funnel' : 'i-heroicons-inbox'"
        class="mx-auto size-8 text-neutral-300 dark:text-neutral-600"
        aria-hidden="true"
      />
      <p class="mt-3 text-sm font-medium text-neutral-700 dark:text-neutral-200">
        {{ isFiltered ? t('admin.backoffice.list.empty_filtered') : t('admin.backoffice.list.empty') }}
      </p>
      <UButton
        v-if="isFiltered"
        class="mt-3"
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-heroicons-x-mark"
        @click="$emit('clear-filters')"
      >
        {{ t('admin.backoffice.list.clear_filters') }}
      </UButton>
    </div>

    <div
      v-else-if="rows.length"
      class="backoffice-table overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800"
      :class="[
        isStale ? 'opacity-60 transition-opacity' : 'transition-opacity',
        density === 'compact' ? 'backoffice-table--compact' : '',
      ]"
    >
      <div class="overflow-x-auto">
        <slot
          name="table"
          :rows="rows"
          :is-loading="isLoading"
        />
      </div>
    </div>

    <!--
      Gated on `meta` alone, not `rows.length`: a bookmarked `?page=7` whose
      result set has since shrunk returns an empty page with `last_page > 1`,
      and hiding the pager there would strand the operator with no in-app way
      back to page 1.
    -->
    <div
      v-if="meta"
      class="flex flex-wrap items-center justify-between gap-3"
    >
      <p
        class="text-xs text-neutral-500"
        role="status"
        aria-live="polite"
      >
        {{ t('admin.backoffice.list.showing', { from: meta.from || 0, to: meta.to || 0, total: meta.total || 0 }) }}
      </p>

      <div class="flex min-w-0 max-w-full items-center gap-3">
        <label class="flex items-center gap-1.5 text-xs text-neutral-500">
          <span>{{ t('admin.backoffice.list.per_page') }}</span>
          <!--
            Bound to the requested size, not `meta.per_page`. The list queries
            use `keepPreviousData`, so `meta` still describes the previous
            response while the new one is in flight and reading it here would
            visibly snap the operator's choice back for the whole refetch.
          -->
          <USelect
            :model-value="perPage"
            :items="perPageOptions"
            size="xs"
            class="w-20"
            :aria-label="t('admin.backoffice.list.per_page')"
            @update:model-value="(value) => $emit('update:per-page', Number(value))"
          />
        </label>
        <div class="min-w-0 max-w-full overflow-x-auto">
          <UPagination
            v-if="meta.last_page > 1"
            :page="page"
            :items-per-page="Number(meta.per_page) || 25"
            :total="Number(meta.total) || 0"
            :sibling-count="paginationSiblingCount"
            :aria-label="t('admin.backoffice.list.pagination_nav')"
            @update:page="onPageChange"
          >
            <!--
              Reka UI hardcodes English aria-labels ("Page 2", "Next Page") with no
              prop to override them, which a screen reader would read out mid-Hebrew.
              Each control is rendered through `as-child` + `mergeProps(attrs, childProps)`,
              so an aria-label set here wins. `showControls` already defaults to true,
              so supplying these slots adds no buttons that weren't rendered before.
            -->
            <template #first="{ ...slotProps }">
              <UButton
                v-bind="slotProps"
                :icon="paginationIcons.first"
                color="neutral"
                variant="outline"
                :aria-label="t('admin.backoffice.list.pagination_first')"
              />
            </template>
            <template #prev="{ ...slotProps }">
              <UButton
                v-bind="slotProps"
                :icon="paginationIcons.prev"
                color="neutral"
                variant="outline"
                :aria-label="t('admin.backoffice.list.pagination_prev')"
              />
            </template>
            <template #next="{ ...slotProps }">
              <UButton
                v-bind="slotProps"
                :icon="paginationIcons.next"
                color="neutral"
                variant="outline"
                :aria-label="t('admin.backoffice.list.pagination_next')"
              />
            </template>
            <template #last="{ ...slotProps }">
              <UButton
                v-bind="slotProps"
                :icon="paginationIcons.last"
                color="neutral"
                variant="outline"
                :aria-label="t('admin.backoffice.list.pagination_last')"
              />
            </template>
            <template #item="{ item, page: currentPage }">
              <UButton
                :label="String(item.value)"
                :color="currentPage === item.value ? 'primary' : 'neutral'"
                :variant="currentPage === item.value ? 'solid' : 'outline'"
                square
                :aria-label="t('admin.backoffice.list.pagination_page', { page: item.value })"
              />
            </template>
          </UPagination>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { breakpointsTailwind, useBreakpoints } from '@vueuse/core'

/**
 * Chrome shared by every backoffice list tab: title + result count, filter bar,
 * error/empty/loading states and the paging footer.
 *
 * Two behaviours matter for operators. Errors no longer collapse into the
 * generic "no records" box — they render a retryable alert with the API's own
 * message. And because the list queries keep the previous page while the next
 * one loads, a refetch dims the table instead of flashing skeletons, so the
 * rows stay readable while filters are being tweaked.
 */
const props = defineProps({
  title: {
    type: String,
    default: '',
  },
  description: {
    type: String,
    default: '',
  },
  compactMobile: {
    type: Boolean,
    default: false,
  },
  data: {
    type: [Object, null],
    default: null,
  },
  isLoading: {
    type: Boolean,
    default: false,
  },
  isFetching: {
    type: Boolean,
    default: false,
  },
  isFiltered: {
    type: Boolean,
    default: false,
  },
  showClearFilters: {
    type: Boolean,
    default: true,
  },
  error: {
    type: [Object, null, Error],
    default: null,
  },
  // The size the page is currently *requesting*. Falls back to whatever the
  // last response reported so callers that do not pass it still show something
  // sensible.
  perPage: {
    type: [Number, String],
    default: null,
  },
  // Quick-filter presets rendered under the toolbar.
  segments: {
    type: Array,
    default: () => [],
  },
  // Live filter state, used only to light up the matching segment.
  segmentFilters: {
    type: Object,
    default: () => ({}),
  },
  // View controls. The page owns the state (via `useBackofficeTablePrefs`);
  // the shell only renders the control and relays intent.
  toggleableColumns: {
    type: Array,
    default: () => [],
  },
  isColumnVisible: {
    type: Function,
    default: () => true,
  },
  hiddenCount: {
    type: Number,
    default: 0,
  },
  density: {
    type: String,
    default: 'comfortable',
  },
  exportable: {
    type: Boolean,
    default: false,
  },
  isExporting: {
    type: Boolean,
    default: false,
  },
  exportProgress: {
    type: Number,
    default: 0,
  },
  autoRefresh: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits([
  'update:page',
  'update:per-page',
  'update:density',
  'update:auto-refresh',
  'refresh',
  'clear-filters',
  'apply-segment',
  'toggle-column',
  'show-all-columns',
  'export',
])

const { t, locale, locales } = useI18n()

// Replacing UPagination's slots means supplying its icons too, and those are
// direction-aware. Read the direction from the app's own i18n config (he is
// declared `dir: 'rtl'` in nuxt.config) rather than Nuxt UI internals, and take
// the glyphs from the same appConfig the component itself uses so a themed icon
// set still applies.
const paginationAppConfig = useAppConfig()
const isRtlLocale = computed(() => {
  const configured = (unref(locales) || []).find((entry) => (entry?.code ?? entry) === unref(locale))
  return (configured?.dir ?? (unref(locale) === 'he' ? 'rtl' : 'ltr')) === 'rtl'
})
const paginationIcons = computed(() => {
  const icons = paginationAppConfig?.ui?.icons ?? {}
  return isRtlLocale.value
    ? {
        first: icons.chevronDoubleRight,
        prev: icons.chevronRight,
        next: icons.chevronLeft,
        last: icons.chevronDoubleLeft,
      }
    : {
        first: icons.chevronDoubleLeft,
        prev: icons.chevronLeft,
        next: icons.chevronRight,
        last: icons.chevronDoubleRight,
      }
})

const rows = computed(() => props.data?.data || [])
const meta = computed(() => props.data?.meta || null)
const total = computed(() => (meta.value ? meta.value.total ?? 0 : null))
const formattedTotal = computed(() => new Intl.NumberFormat('he-IL').format(total.value || 0))

// Skeletons only on the very first load; refetches keep the current rows.
const showSkeleton = computed(() => !props.data && (props.isLoading || props.isFetching) && !props.error)
const isStale = computed(() => Boolean(props.data) && props.isFetching)
// A failed request must not masquerade as "no records" — the error card above
// already explains what happened and offers the retry.
const showEmpty = computed(() => !rows.value.length && !props.error)
const isBusy = computed(() => props.isLoading || props.isFetching)

// `error.message` is ofetch's own string, which embeds the full request URL
// (`[GET] "http://api.internal/admin/users?..." Failed to fetch`). That is noise
// to an operator and needlessly advertises internal hosts, so it is only used
// when it looks like a human sentence rather than a transport dump.
const errorMessage = computed(() => {
  const fromApi = props.error?.data?.message || props.error?.response?.data?.message
  if (fromApi) return fromApi

  const raw = props.error?.message
  if (!raw || /https?:\/\//.test(raw)) return ''
  return raw
})

// The pager is the widest thing in the footer. At phone widths the default two
// siblings render nine buttons, which overflowed the viewport and dragged the
// whole console sideways; the surrounding `overflow-x-auto` makes that
// structurally impossible, and dropping the siblings keeps it from needing to
// scroll in the first place.
const breakpoints = useBreakpoints(breakpointsTailwind)
const isCompactViewport = breakpoints.smaller('sm')
const paginationSiblingCount = computed(() => (isCompactViewport.value ? 0 : 2))

const perPageOptions = [10, 25, 50, 100]
const perPage = computed(() => Number(props.perPage ?? meta.value?.per_page ?? 25))

// `UPagination` is fully controlled, and the parent only reflects the new page
// once the next response lands (queries are debounced and keep previous data).
// Track the selection locally so the active page highlights immediately, then
// re-sync from the server meta once it arrives.
const page = ref(1)

watch(
  () => meta.value?.current_page,
  (current) => {
    if (current) page.value = Number(current)
  },
  { immediate: true },
)

function onPageChange(next) {
  page.value = next
  emit('update:page', next)
}
</script>

<style scoped>
/*
 * Sticky header for the shared <UTable> so column names stay visible while an
 * operator scrolls a 100-row page. Scoped styles cannot reach into the table's
 * internals with plain selectors, hence :deep().
 */
.backoffice-table :deep(thead th) {
  position: sticky;
  top: 0;
  z-index: 1;
  background-color: var(--ui-bg, #fff);
}

.dark .backoffice-table :deep(thead th) {
  background-color: var(--ui-bg, #0a0a0a);
}

/*
 * Compact density. Operators scanning for one row across hundreds care far
 * more about how many fit on screen than about breathing room, so this trims
 * vertical padding and drops a step in type scale — roughly 40% more rows per
 * viewport without touching the comfortable default anyone else sees.
 */
.backoffice-table--compact :deep(td),
.backoffice-table--compact :deep(th) {
  padding-top: 0.3rem;
  padding-bottom: 0.3rem;
}

.backoffice-table--compact :deep(td) {
  font-size: 0.8125rem;
  line-height: 1.15rem;
}
</style>
