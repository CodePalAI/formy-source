<template>
  <div :dir="direction" class="employees flex flex-col" data-testid="employees-shell">
    <div class="flex-1 px-4 pb-8 pt-5 sm:px-6 lg:px-8">
      <div class="mx-auto w-full max-w-7xl">
        <AppBreadcrumbs :items="breadcrumbs" />

        <!--
          Client-only like the studio: whether onboarding exists here at all is
          the workspace's flag, answered by a query.
        -->
        <ClientOnly>
          <div v-if="!ready" class="space-y-4" aria-busy="true">
            <USkeleton class="h-10 w-full max-w-md rounded-xl" />
            <USkeleton class="h-24 w-full rounded-2xl" />
            <USkeleton class="h-96 w-full rounded-2xl" />
          </div>

          <EmployeesNoAccess
            v-else-if="!enabled"
            class="mt-4"
            :failed="failed"
            :retrying="query.isFetching.value"
            @retry="retry"
          />

          <template v-else>
            <!-- The product is named in the trail and the sidebar; this bar holds its sections and stays in reach -->
            <div class="emp-chrome sticky z-30 -mx-4 mb-5 px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
              <nav
                :aria-label="t('employees.console.nav_aria')"
                class="-mb-px flex min-w-0 gap-0.5 overflow-x-auto sm:gap-1"
              >
                <NuxtLink
                  v-for="tab in tabs"
                  :key="tab.key"
                  :to="tab.to"
                  :aria-current="tab.active ? 'page' : undefined"
                  class="emp-tab relative flex shrink-0 items-center gap-1.5 rounded-md px-2 py-2.5 text-sm font-medium t-fast after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/60 sm:px-3"
                  :class="tab.active
                    ? 'text-brand-700 after:bg-brand-500'
                    : 'text-ink-500 after:bg-transparent hover:text-ink-800 hover:after:bg-ink-200'"
                  :data-testid="`employees-tab-${tab.key}`"
                >
                  <UIcon :name="tab.icon" class="hidden h-4 w-4 sm:block" aria-hidden="true" />
                  {{ tab.label }}
                  <span
                    v-if="tab.count"
                    class="ms-0.5 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums"
                    :class="tab.active ? 'bg-brand-100 text-brand-800' : 'bg-[var(--color-state-review-surface)] text-[var(--color-state-review-ink)]'"
                  >
                    <span class="sr-only">{{ t('employees.console.tab_count_sr', { count: tab.count }, tab.count) }}</span>
                    <span aria-hidden="true">{{ tab.count }}</span>
                  </span>
                </NuxtLink>
              </nav>
            </div>

            <!-- Keyed by workspace: a switch starts each page afresh -->
            <NuxtPage :key="workspace?.id" />
          </template>

          <template #fallback>
            <div class="space-y-4" aria-busy="true">
              <USkeleton class="h-10 w-full max-w-md rounded-xl" />
              <USkeleton class="h-24 w-full rounded-2xl" />
              <USkeleton class="h-96 w-full rounded-2xl" />
            </div>
          </template>
        </ClientOnly>
      </div>
    </div>
  </div>
</template>

<script setup>
/**
 * קליטת עובדים: the shell around every HR page. It owns the gate (the
 * workspace's `employee_onboarding` flag and the member's abilities), the
 * trail and the section bar; children add their own leaf to the trail.
 */
import { computed } from 'vue'
import AppBreadcrumbs from '~/components/dashboard/AppBreadcrumbs.vue'
import EmployeesNoAccess from '~/components/employees/console/EmployeesNoAccess.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useEmployeesOverview } from '~/composables/employees/useEmployeesQueries'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t } = useI18n()
const route = useRoute()
const { direction } = useAppDirection()
const { dashboardCrumb } = useBreadcrumbs()
const childCrumbs = useChildBreadcrumbsState()

const { workspace, ready, enabled, failed, retry, query, can } = useEmployeesGate()
const overview = useEmployeesOverview()

useOpnSeoMeta({
  title: () => t('employees.product_name'),
  robots: 'noindex, nofollow',
})

const breadcrumbs = computed(() => [
  dashboardCrumb(),
  { label: t('employees.product_name'), to: { name: 'employees' }, key: 'employees' },
  ...(childCrumbs.value?.items ?? []),
])

const tabs = computed(() => {
  const name = String(route.name ?? '')
  const reviewCount = Number(overview.data.value?.review_queue_count ?? 0)
  return [
    {
      key: 'overview',
      label: t('employees.nav.overview'),
      icon: 'i-heroicons-squares-2x2',
      to: { name: 'employees' },
      active: name === 'employees' || name.startsWith('employees-id') || name === 'employees-new',
    },
    can('review') && {
      key: 'review',
      label: t('employees.nav.review'),
      icon: 'i-heroicons-inbox-stack',
      to: { name: 'employees-review' },
      active: name === 'employees-review',
      count: reviewCount,
    },
    (can('settings') || can('roles')) && {
      key: 'settings',
      label: t('employees.nav.settings'),
      icon: 'i-heroicons-cog-6-tooth',
      to: { name: 'employees-settings' },
      active: name === 'employees-settings',
    },
  ].filter(Boolean)
})
</script>

<style scoped>
/* Translucent sticky chrome: the register scrolls under it, still legible. */
.emp-chrome {
  /* Under the dashboard's 4rem phone bar (BaseSidebar), which leaves at 640px. */
  inset-block-start: 4rem;
  background: var(--color-surface-glass);
  backdrop-filter: saturate(1.6) blur(14px);
  -webkit-backdrop-filter: saturate(1.6) blur(14px);
  border-bottom: 1px solid var(--color-ink-100);
}

@media (min-width: 640px) {
  .emp-chrome {
    inset-block-start: 0;
  }
}

@media (prefers-reduced-transparency: reduce) {
  .emp-chrome {
    background: var(--color-surface);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}

@media (prefers-contrast: more) {
  .emp-chrome {
    background: var(--color-surface);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    border-bottom-color: var(--color-ink-500);
  }
}

.emp-tab:active {
  background: rgb(15 23 42 / 0.04);
}
</style>
