<template>
  <div class="space-y-5" data-testid="employees-new">
    <header class="flex flex-wrap items-end gap-x-4 gap-y-3">
      <div class="min-w-0 flex-1">
        <h1 class="text-2xl font-semibold text-ink-900 sm:text-3xl">{{ t('employees.nav.new') }}</h1>
        <p class="mt-1 text-sm text-ink-600">{{ t('employees.new.lede') }}</p>
      </div>
      <div
        v-if="can('create')"
        class="inline-flex rounded-xl bg-ink-100/80 p-1"
        role="tablist"
        :aria-label="t('employees.new.mode_aria')"
        @keydown="onTabKey"
      >
        <button
          v-for="mode in MODES"
          :id="`emp-new-tab-${mode}`"
          :key="mode"
          type="button"
          role="tab"
          class="rounded-lg px-3 py-1.5 text-sm font-medium t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 active:scale-[0.98]"
          :class="tab === mode ? 'bg-white text-ink-900 shadow-[var(--shadow-xs)]' : 'text-ink-600 hover:text-ink-900'"
          :aria-selected="tab === mode"
          :aria-controls="`emp-new-panel-${mode}`"
          :tabindex="tab === mode ? 0 : -1"
          :data-testid="`employees-new-tab-${mode}`"
          @click="setTab(mode)"
        >
          {{ t(`employees.new.mode.${mode}`) }}
        </button>
      </div>
    </header>

    <div v-if="!can('create')" class="rounded-2xl border border-ink-200/70 bg-white px-5 py-10 text-center">
      <p class="text-sm font-medium text-ink-900">{{ t('employees.new.no_permission_title') }}</p>
      <p class="mt-1 text-sm text-ink-600">{{ t('employees.new.no_permission_body') }}</p>
      <UButton class="mt-4" color="neutral" variant="outline" :to="{ name: 'employees' }" :label="t('employees.console.back_overview')" />
    </div>

    <div v-else :id="`emp-new-panel-${tab}`" role="tabpanel" :aria-labelledby="`emp-new-tab-${tab}`">
      <EmployeesNewBulk v-if="tab === 'bulk'" />
      <EmployeesNewSingle v-else />
    </div>
  </div>
</template>

<script setup>
/**
 * קליטת עובד/ת: one hire, or a whole list from Excel. The mode lives in the
 * address (`?tab=bulk`), so the overview's "מקובץ אקסל" lands on the list.
 */
import { computed, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import EmployeesNewSingle from '~/components/employees/console/new/EmployeesNewSingle.vue'
import EmployeesNewBulk from '~/components/employees/console/new/EmployeesNewBulk.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const MODES = ['single', 'bulk']

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { isRtl } = useAppDirection()
const { can } = useEmployeesGate()

useChildBreadcrumbs(() => [{ label: t('employees.nav.new'), key: 'employees-new' }])

const tab = computed(() => (route.query.tab === 'bulk' ? 'bulk' : 'single'))

function setTab(mode) {
  const query = { ...route.query }
  if (mode === 'bulk') query.tab = 'bulk'
  else delete query.tab
  router.replace({ query })
}

function onTabKey(event) {
  const keys = isRtl.value ? { ArrowLeft: 1, ArrowRight: -1 } : { ArrowLeft: -1, ArrowRight: 1 }
  const step = keys[event.key]
  if (!step) return
  event.preventDefault()
  const next = MODES[(MODES.indexOf(tab.value) + step + MODES.length) % MODES.length]
  setTab(next)
  nextTick(() => document.getElementById(`emp-new-tab-${next}`)?.focus())
}
</script>

