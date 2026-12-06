<template>
  <section
    class="emp-register rounded-2xl border border-ink-200/70 bg-white"
    :aria-labelledby="headingId"
    data-testid="employees-register"
  >
    <h2 :id="headingId" class="sr-only">{{ t('employees.console.register_title') }}</h2>

    <!-- Search and filters -->
    <div class="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3 sm:p-4">
      <UInput
        v-model="search"
        :dir="fieldDir(search)"
        class="min-w-0 flex-[1_1_12rem]"
        icon="i-heroicons-magnifying-glass"
        :placeholder="t('employees.console.search_placeholder')"
        :aria-label="t('employees.console.search_label')"
        type="search"
        autocomplete="off"
        data-testid="employees-search"
      >
        <template v-if="search" #trailing>
          <UButton
            color="neutral"
            variant="link"
            size="xs"
            icon="i-heroicons-x-mark"
            :aria-label="t('employees.console.search_clear')"
            @click="search = ''"
          />
        </template>
      </UInput>
      <USelectMenu
        :model-value="filters.contract_type_id || ALL"
        class="min-w-0 flex-[1_1_10rem] sm:flex-[0_1_12rem]"
        :items="contractTypeItems"
        value-key="value"
        :search-input="false"
        :placeholder="t('employees.console.filter_contract')"
        :aria-label="t('employees.console.filter_contract')"
        @update:model-value="(value) => update({ contract_type_id: value === ALL ? '' : value })"
      />
      <USelectMenu
        v-if="siteItems.length > 1"
        :model-value="filters.site || ALL"
        class="min-w-0 flex-[1_1_8rem] sm:flex-[0_1_10rem]"
        :items="siteItems"
        value-key="value"
        :search-input="siteItems.length > 8 ? { placeholder: t('employees.console.filter_site_search') } : false"
        :placeholder="t('employees.console.filter_site')"
        :aria-label="t('employees.console.filter_site')"
        @update:model-value="(value) => update({ site: value === ALL ? '' : value })"
      />
    </div>

    <!-- Count and select-all: the register says what it is showing -->
    <div
      v-if="rows.length"
      class="flex items-center gap-3 border-b border-ink-100 px-3 py-2 text-xs text-ink-500 sm:px-4"
    >
      <UCheckbox
        v-if="selectable"
        :model-value="allSelected ? true : (selected.length ? 'indeterminate' : false)"
        :aria-label="t('employees.console.select_all')"
        @update:model-value="toggleAll"
      />
      <span class="tabular-nums" aria-live="polite">
        {{ t('employees.console.showing', { shown: formatNumber(rows.length, locale), total: formatNumber(total, locale) }) }}
      </span>
      <div class="ms-auto flex items-center gap-1">
        <UButton
          v-if="hasFilters"
          color="neutral"
          variant="link"
          size="xs"
          :label="t('employees.console.clear_filters')"
          @click="clearFilters"
        />
        <USelectMenu
          :model-value="filters.sort || 'recent'"
          class="min-w-0"
          :items="sortItems"
          value-key="value"
          variant="ghost"
          size="xs"
          :search-input="false"
          :content="{ align: 'end' }"
          :aria-label="t('employees.console.sort_label')"
          data-testid="employees-sort"
          @update:model-value="(value) => update({ sort: value })"
        />
      </div>
    </div>

    <!-- Loading: the shape of the rows to come -->
    <ul v-if="isInitialLoading" class="divide-y divide-ink-100" aria-busy="true" :aria-label="t('common.loading')">
      <li v-for="n in 6" :key="n" class="flex items-center gap-3 px-4 py-3.5">
        <USkeleton class="h-9 w-9 shrink-0 rounded-full" />
        <div class="min-w-0 flex-1 space-y-1.5">
          <USkeleton class="h-4 w-36 rounded-md" />
          <USkeleton class="h-3 w-24 rounded-md" />
        </div>
        <USkeleton class="hidden h-5 w-56 rounded-md sm:block" />
        <USkeleton class="h-5 w-16 rounded-full" />
      </li>
    </ul>

    <div v-else-if="cases.isError.value && !rows.length" class="p-4">
      <DashboardErrorState
        :title="t('employees.console.register_error')"
        :loading="cases.isFetching.value"
        @retry="cases.refetch()"
      />
    </div>

    <!-- Nothing at all yet: teach the first step -->
    <div v-else-if="!rows.length && !hasFilters && !filters.status" class="px-6 py-14 text-center" data-testid="employees-register-empty">
      <div class="mx-auto mb-4 flex w-fit items-center gap-1.5" aria-hidden="true">
        <EmployeesStation index="100" state="missing" size="md" />
        <span class="h-0.5 w-4 rounded-full bg-ink-200" />
        <EmployeesStation index="110" state="missing" size="md" />
        <span class="h-0.5 w-4 rounded-full bg-ink-200" />
        <EmployeesStation index="170" state="missing" size="md" />
      </div>
      <h3 class="text-base font-semibold text-ink-900">{{ t('employees.console.empty_title') }}</h3>
      <p class="mx-auto mt-1.5 max-w-md text-sm leading-6 text-ink-600">{{ t('employees.console.empty_body') }}</p>
      <div v-if="canCreate" class="mt-5 flex flex-wrap justify-center gap-2">
        <UButton :to="{ name: 'employees-new' }" color="primary" icon="i-heroicons-user-plus" :label="t('employees.console.new_hire')" />
        <UButton :to="{ name: 'employees-new', query: { tab: 'bulk' } }" color="neutral" variant="outline" icon="i-heroicons-table-cells" :label="t('employees.console.from_excel')" />
      </div>
    </div>

    <!-- Filtered to nothing: say so, and offer the way back -->
    <div v-else-if="!rows.length" class="px-6 py-12 text-center" data-testid="employees-register-filtered-empty">
      <UIcon name="i-heroicons-funnel" class="mx-auto h-7 w-7 text-ink-300" aria-hidden="true" />
      <h3 class="mt-3 text-sm font-semibold text-ink-900">{{ t('employees.console.filtered_empty_title') }}</h3>
      <p class="mx-auto mt-1 max-w-sm text-sm text-ink-600">{{ t('employees.console.filtered_empty_body') }}</p>
      <UButton class="mt-4" color="neutral" variant="outline" :label="t('employees.console.clear_filters')" @click="clearFilters" />
    </div>

    <template v-else>
      <ul class="emp-register__list" :class="{ 'opacity-70 t-default': cases.isFetching.value && cases.isPlaceholderData.value }">
        <EmployeesRegisterRow
          v-for="row in rows"
          :key="row.id"
          :row="row"
          :selectable="selectable"
          :selected="selected.includes(row.id)"
          @toggle="toggle"
        />
      </ul>
      <div v-if="cases.hasNextPage.value" class="border-t border-ink-100 p-3 text-center">
        <UButton
          color="neutral"
          variant="ghost"
          :loading="cases.isFetchingNextPage.value"
          :label="t('employees.console.load_more')"
          data-testid="employees-load-more"
          @click="cases.fetchNextPage()"
        />
      </div>
    </template>

    <!-- Bulk actions: rises from the bottom while rows are chosen -->
    <Teleport to="body">
      <Transition name="emp-bulkbar">
        <div
          v-if="selected.length"
          class="emp-bulkbar fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-2xl flex-wrap items-center gap-2 rounded-2xl px-3 py-2.5 sm:inset-x-6"
          :dir="direction"
          role="region"
          :aria-label="t('employees.console.bulk_aria')"
          data-testid="employees-bulk-bar"
        >
          <span class="px-1 text-sm font-medium text-ink-900 tabular-nums" aria-live="polite">
            {{ t('employees.console.selected_count', { count: selected.length }, selected.length) }}
          </span>
          <div class="ms-auto flex flex-wrap items-center gap-2">
            <UButton
              color="primary"
              size="sm"
              icon="i-heroicons-bell-alert"
              :label="t('employees.console.bulk_remind')"
              @click="remindOpen = true"
            />
            <UButton
              color="neutral"
              variant="outline"
              size="sm"
              icon="i-heroicons-link"
              :label="t('employees.console.bulk_copy_links')"
              @click="copyOpen = true"
            />
            <UButton
              color="neutral"
              variant="ghost"
              size="sm"
              icon="i-heroicons-x-mark"
              :aria-label="t('employees.console.clear_selection')"
              @click="selected = []"
            />
          </div>
        </div>
      </Transition>
    </Teleport>

    <EmployeesRemindModal v-model:open="remindOpen" :rows="selectedRows" @done="selected = []" />
    <EmployeesCopyLinksModal v-model:open="copyOpen" :rows="selectedRows" />
  </section>
</template>

<script setup>
/**
 * The register: every hire, one row each, filtered by the status strip above
 * and by search, contract and site here. Rows load fifty at a time; the
 * previous result stays on screen (dimmed) while a new filter loads, so the
 * list never collapses to a skeleton mid-session.
 */
import { computed, ref, useId, watch } from 'vue'
import { watchDebounced } from '@vueuse/core'
import { fieldDir } from '~/lib/bidi.js'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import EmployeesStation from '~/components/employees/EmployeesStation.vue'
import EmployeesRegisterRow from '~/components/employees/console/EmployeesRegisterRow.vue'
import EmployeesRemindModal from '~/components/employees/console/EmployeesRemindModal.vue'
import EmployeesCopyLinksModal from '~/components/employees/console/EmployeesCopyLinksModal.vue'
import { useEmployeeCases } from '~/composables/employees/useEmployeesQueries'
import { formatNumber } from '~/lib/employees/format'

const props = defineProps({
  filters: { type: Object, required: true },
  filterOptions: { type: Object, default: () => ({}) },
  canCreate: { type: Boolean, default: false },
  canSend: { type: Boolean, default: false },
})

const emit = defineEmits(['update:filters'])

const { t, locale } = useI18n()
const { direction } = useAppDirection()
const headingId = `emp-register-${useId()}`
// The "everything" choice of a filter (a select item cannot carry an empty value).
const ALL = '__all__'

const cases = useEmployeeCases(computed(() => props.filters))

const rows = computed(() => (cases.data.value?.pages ?? []).flatMap((page) => page?.data ?? []))
const total = computed(() => Number(cases.data.value?.pages?.[0]?.meta?.total ?? rows.value.length))
const isInitialLoading = computed(() => cases.isPending.value && !cases.data.value)
const selectable = computed(() => props.canSend)

const hasFilters = computed(() => Boolean(props.filters.q || props.filters.contract_type_id || props.filters.site))

function update(patch) {
  emit('update:filters', { ...props.filters, ...patch })
}

function clearFilters() {
  search.value = ''
  emit('update:filters', { ...props.filters, q: '', contract_type_id: '', site: '', status: '' })
}

// Search: typed freely, asked for once the typing pauses.
const search = ref(props.filters.q ?? '')
watchDebounced(search, (value) => {
  if ((value ?? '').trim() !== (props.filters.q ?? '')) update({ q: (value ?? '').trim() })
}, { debounce: 300 })
watch(() => props.filters.q, (value) => {
  if ((value ?? '') !== search.value.trim()) search.value = value ?? ''
})

const contractTypeItems = computed(() => [
  { label: t('employees.console.filter_contract_all'), value: ALL },
  ...(props.filterOptions.contract_types ?? []).map((type) => ({ label: type.name, value: type.id })),
])
const siteItems = computed(() => [
  { label: t('employees.console.filter_site_all'), value: ALL },
  ...(props.filterOptions.sites ?? []).map((site) => ({ label: site, value: site })),
])
const sortItems = computed(() => ['recent', 'name', 'status', 'start_date'].map((value) => ({
  label: t(`employees.console.sort.${value}`),
  value,
})))

// Selection survives loading more rows; a new filter starts it afresh.
const selected = ref([])
watch(() => JSON.stringify(props.filters), () => {
  selected.value = []
})
const selectedRows = computed(() => rows.value.filter((row) => selected.value.includes(row.id)))
const allSelected = computed(() => rows.value.length > 0 && rows.value.every((row) => selected.value.includes(row.id)))

function toggle(id) {
  selected.value = selected.value.includes(id)
    ? selected.value.filter((entry) => entry !== id)
    : [...selected.value, id]
}

function toggleAll() {
  selected.value = allSelected.value ? [] : rows.value.map((row) => row.id)
}

const remindOpen = ref(false)
const copyOpen = ref(false)
</script>

<style scoped>
.emp-bulkbar {
  background: var(--color-surface-glass);
  backdrop-filter: saturate(1.6) blur(16px);
  -webkit-backdrop-filter: saturate(1.6) blur(16px);
  box-shadow: var(--shadow-pop), 0 0 0 1px var(--color-ink-200);
}

@media (prefers-reduced-transparency: reduce) {
  .emp-bulkbar {
    background: var(--color-surface);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}

@media (prefers-contrast: more) {
  .emp-bulkbar {
    background: var(--color-surface);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    box-shadow: 0 0 0 2px var(--color-ink-900);
  }
}

/* Enters from below and leaves the same way. */
.emp-bulkbar-enter-active,
.emp-bulkbar-leave-active {
  transition: transform var(--dur-slow) var(--ease-out), opacity var(--dur) var(--ease-out);
}

.emp-bulkbar-enter-from,
.emp-bulkbar-leave-to {
  transform: translateY(calc(100% + 12px));
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .emp-bulkbar-enter-from,
  .emp-bulkbar-leave-to {
    transform: none;
  }
}
</style>
