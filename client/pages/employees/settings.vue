<template>
  <div class="space-y-6" data-testid="employees-settings">
    <EmployeesNoAccess v-if="!sections.length" />

    <template v-else>
      <header>
        <h1 class="text-2xl font-semibold text-ink-900 sm:text-3xl">{{ t('employees.settings.title') }}</h1>
        <p class="mt-1 text-sm text-ink-600">{{ t('employees.settings.lede') }}</p>
      </header>

      <div class="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
        <!-- Sections: a list at the start on desktop, a row of chips on a phone. -->
        <nav :aria-label="t('employees.settings.nav_aria')" class="emp-settings-nav lg:sticky lg:self-start">
          <ul class="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0">
            <li v-for="item in sections" :key="item.key" class="shrink-0">
              <NuxtLink
                :to="{ query: { section: item.key } }"
                replace
                :aria-current="current === item.key ? 'page' : undefined"
                class="emp-section-link flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                :class="current === item.key ? 'bg-ink-100 text-ink-900' : 'text-ink-600 hover:bg-ink-50 hover:text-ink-900'"
                :data-testid="`employees-settings-nav-${item.key}`"
              >
                <UIcon :name="item.icon" class="h-4 w-4 shrink-0" :class="current === item.key ? 'text-primary-600' : 'text-ink-400'" aria-hidden="true" />
                <span class="whitespace-nowrap">{{ t(`employees.settings.section.${item.key}`) }}</span>
                <span
                  v-if="item.badge"
                  class="ms-auto inline-flex min-w-5 items-center justify-center rounded-full bg-[var(--color-state-review-surface)] px-1.5 text-xs font-semibold tabular-nums text-[var(--color-state-review-ink)]"
                >
                  <span class="sr-only">{{ t('employees.settings.pending_sr', { count: item.badge }) }}</span>
                  <span aria-hidden="true">{{ item.badge }}</span>
                </span>
              </NuxtLink>
            </li>
          </ul>
        </nav>

        <div class="min-w-0">
          <Transition name="emp-section" mode="out-in">
            <EmployeesSettingsOrg v-if="current === 'org'" key="org" :settings="settings" :loading="settingsLoading" />
            <EmployeesSettingsContracts v-else-if="current === 'contracts'" key="contracts" :settings="settings" />
            <EmployeesSettingsCatalog v-else-if="current === 'catalog'" key="catalog" />
            <EmployeesSettingsRoles v-else-if="current === 'roles'" key="roles" />
            <EmployeesSettingsMessages v-else-if="current === 'messages'" key="messages" :settings="settings" :loading="settingsLoading" />
            <EmployeesSettingsSample v-else-if="current === 'sample'" key="sample" :settings="settings" :loading="settingsLoading" />
          </Transition>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
/**
 * Settings, one section at a time (`?section=`): the organisation, its
 * contracts, the catalog of stations, who may do what, the messages a hire
 * receives, and the sample set. Roles need their own ability.
 */
import { computed } from 'vue'
import EmployeesNoAccess from '~/components/employees/console/EmployeesNoAccess.vue'
import EmployeesSettingsOrg from '~/components/employees/console/settings/EmployeesSettingsOrg.vue'
import EmployeesSettingsContracts from '~/components/employees/console/settings/EmployeesSettingsContracts.vue'
import EmployeesSettingsCatalog from '~/components/employees/console/settings/EmployeesSettingsCatalog.vue'
import EmployeesSettingsRoles from '~/components/employees/console/settings/EmployeesSettingsRoles.vue'
import EmployeesSettingsMessages from '~/components/employees/console/settings/EmployeesSettingsMessages.vue'
import EmployeesSettingsSample from '~/components/employees/console/settings/EmployeesSettingsSample.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useContractTypes, useEmployeesSettings } from '~/composables/employees/useEmployeesQueries'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t } = useI18n()
const route = useRoute()
const { can } = useEmployeesGate()

useChildBreadcrumbs(() => [{ label: t('employees.nav.settings'), key: 'employees-settings' }])
useOpnSeoMeta({ title: () => `${t('employees.nav.settings')} · ${t('employees.product_name')}` })

const canSettings = computed(() => can('settings'))
const { data: settings, isLoading: settingsLoading } = useEmployeesSettings({ enabled: canSettings })
const { data: contracts } = useContractTypes({ enabled: canSettings })

const pendingContracts = computed(() => (contracts.value ?? [])
  .filter((contract) => !contract.archived_at && contract.status === 'needs_review').length)

const sections = computed(() => [
  canSettings.value && { key: 'org', icon: 'i-heroicons-building-office-2' },
  canSettings.value && { key: 'contracts', icon: 'i-heroicons-document-text', badge: pendingContracts.value },
  canSettings.value && { key: 'catalog', icon: 'i-heroicons-queue-list' },
  can('roles') && { key: 'roles', icon: 'i-heroicons-user-group' },
  canSettings.value && { key: 'messages', icon: 'i-heroicons-chat-bubble-left-right' },
  canSettings.value && { key: 'sample', icon: 'i-heroicons-beaker' },
].filter(Boolean))

const current = computed(() => {
  const asked = typeof route.query.section === 'string' ? route.query.section : null
  return sections.value.some((item) => item.key === asked) ? asked : sections.value[0]?.key ?? null
})
</script>

<style scoped>
/* Clears the product's sticky section tabs. */
@media (min-width: 1024px) {
  .emp-settings-nav {
    inset-block-start: 4rem;
  }
}

.emp-section-link {
  transition: background-color var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}

.emp-section-link:active {
  background: var(--color-ink-100);
}

.emp-section-enter-active,
.emp-section-leave-active {
  transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}

.emp-section-enter-from {
  opacity: 0;
  transform: translateY(4px);
}

.emp-section-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .emp-section-enter-from {
    transform: none;
  }
}

@media (prefers-contrast: more) {
  .emp-section-link[aria-current='page'] {
    box-shadow: inset 0 0 0 1px var(--color-ink-900);
  }
}
</style>
