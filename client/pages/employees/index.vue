<template>
  <div class="space-y-5" data-testid="employees-overview">
    <header class="flex flex-wrap items-end gap-x-4 gap-y-3">
      <div class="min-w-0 flex-1">
        <h1 class="text-2xl font-semibold text-ink-900 sm:text-3xl">{{ t('employees.product_name') }}</h1>
        <p class="mt-1 min-h-5 text-sm text-ink-600" aria-live="polite">
          <USkeleton v-if="isLoading" class="inline-block h-4 w-64 rounded-md align-middle" />
          <template v-else>
            <template v-for="(part, i) in digest" :key="i">
              <span v-if="i" aria-hidden="true"> · </span><span class="whitespace-nowrap">{{ part }}</span>
            </template>
          </template>
        </p>
      </div>

      <div v-if="can('create') || can('send')" class="flex items-center">
        <UButton
          v-if="can('create')"
          :to="{ name: 'employees-new' }"
          icon="i-heroicons-user-plus"
          :label="t('employees.nav.new')"
          class="emp-press"
          :class="menuItems.length ? 'rounded-e-none' : ''"
          data-testid="employees-new-hire"
        />
        <UDropdownMenu v-if="menuItems.length" :items="menuItems" :content="{ align: 'end' }">
          <UButton
            :color="can('create') ? 'primary' : 'neutral'"
            :variant="can('create') ? 'solid' : 'outline'"
            :icon="can('create') ? 'i-heroicons-chevron-down-20-solid' : 'i-heroicons-bell-alert'"
            :label="can('create') ? undefined : t('employees.console.send_reminders')"
            :aria-label="can('create') ? t('employees.console.more_actions') : undefined"
            class="emp-press"
            :class="can('create') ? 'rounded-s-none border-s border-white/25' : ''"
            data-testid="employees-new-menu"
          />
        </UDropdownMenu>
      </div>
    </header>

    <EmployeesSampleBanner v-if="setup?.sample_loaded" :can-remove="can('settings')" />

    <EmployeesSetupFlow v-if="showSetup" :setup="setup" />

    <DashboardErrorState
      v-if="isError && !overview"
      :title="t('employees.console.overview_error')"
      :loading="isFetching"
      @retry="refetch()"
    />

    <EmployeesStatusStrip
      :model-value="filters.status"
      :counts="overview?.counts ?? {}"
      :loading="isLoading"
      @update:model-value="(status) => setFilters({ status })"
    />

    <div class="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,20rem)]">
      <EmployeesRegister
        :filters="filters"
        :filter-options="overview?.filters ?? {}"
        :can-create="can('create')"
        :can-send="can('send')"
        @update:filters="setFilters"
      />
      <EmployeesAttentionRail
        class="lg:sticky lg:top-20"
        :attention="overview?.attention ?? []"
        :total="Number(overview?.attention_total ?? 0)"
        :review-count="Number(overview?.review_queue_count ?? 0)"
        :loading="isLoading"
        :can-review="can('review')"
      />
    </div>

    <EmployeesRemindModal v-if="can('send')" v-model:open="remindOpen" :rows="null" />
  </div>
</template>

<script setup>
/**
 * The overview: who is on their way in, and what is waiting on HR. The
 * status strip and the register's filters live in the address bar, so a
 * filtered view can be shared and the back button returns to it.
 */
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import EmployeesStatusStrip from '~/components/employees/console/EmployeesStatusStrip.vue'
import EmployeesRegister from '~/components/employees/console/EmployeesRegister.vue'
import EmployeesAttentionRail from '~/components/employees/console/EmployeesAttentionRail.vue'
import EmployeesSetupFlow from '~/components/employees/console/EmployeesSetupFlow.vue'
import EmployeesSampleBanner from '~/components/employees/console/EmployeesSampleBanner.vue'
import EmployeesRemindModal from '~/components/employees/console/EmployeesRemindModal.vue'
import { CASE_STATUSES } from '~/lib/employees/status'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useEmployeesOverview } from '~/composables/employees/useEmployeesQueries'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const SORTS = ['recent', 'name', 'status', 'start_date']

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { can } = useEmployeesGate()
const { data, isLoading, isError, isFetching, refetch } = useEmployeesOverview()

useChildBreadcrumbs(() => [])

const overview = computed(() => data.value ?? null)
const setup = computed(() => overview.value?.setup ?? null)
const showSetup = computed(() => !!setup.value && !setup.value.setup_completed && can('settings'))

const remindOpen = ref(false)

const menuItems = computed(() => [
  can('create') && {
    label: t('employees.console.from_excel'),
    icon: 'i-heroicons-table-cells',
    to: { name: 'employees-new', query: { tab: 'bulk' } },
  },
  can('send') && {
    label: t('employees.console.send_reminders'),
    icon: 'i-heroicons-bell-alert',
    onSelect: () => {
      remindOpen.value = true
    },
  },
].filter(Boolean))

const digest = computed(() => {
  const value = overview.value
  if (!value) return []
  const active = Number(value.counts?.total_active ?? 0)
  const review = Number(value.review_queue_count ?? 0)
  const attention = Number(value.attention_total ?? 0)
  if (!active && !review && !attention) return [t('employees.console.digest_quiet')]
  return [
    t('employees.console.digest_active', { count: active }, active),
    review && t('employees.console.digest_review', { count: review }, review),
    attention && t('employees.console.digest_attention', { count: attention }, attention),
  ].filter(Boolean)
})

function readQuery(key) {
  const value = route.query[key]
  return Array.isArray(value) ? String(value[0] ?? '') : String(value ?? '')
}

const filters = computed(() => {
  const status = readQuery('status')
  const sort = readQuery('sort')
  return {
    status: CASE_STATUSES.includes(status) ? status : '',
    q: readQuery('q'),
    contract_type_id: readQuery('contract_type_id'),
    site: readQuery('site'),
    sort: SORTS.includes(sort) ? sort : 'recent',
  }
})

function setFilters(patch) {
  const next = { ...filters.value, ...patch }
  const query = { ...route.query }
  Object.entries(next).forEach(([key, value]) => {
    if (!value || (key === 'sort' && value === 'recent')) delete query[key]
    else query[key] = String(value)
  })
  router.replace({ query })
}
</script>

<style scoped>
.emp-press:active {
  transform: scale(0.98);
  transition-duration: 0s;
}
</style>
