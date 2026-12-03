<template>
  <section class="space-y-6" :aria-labelledby="headingId" data-testid="employees-settings-roles">
    <div>
      <h2 :id="headingId" class="text-lg font-semibold text-ink-900">{{ t('employees.settings.section.roles') }}</h2>
      <p class="mt-1 text-sm text-ink-600">{{ t('employees.settings.roles_lede') }}</p>
    </div>

    <!-- What each role may do, so the choice below is informed. -->
    <dl class="grid gap-x-6 gap-y-3 rounded-xl bg-ink-50/70 px-4 py-3.5 text-sm sm:grid-cols-2">
      <div v-for="role in ROLES" :key="role">
        <dt class="font-medium text-ink-900">{{ t(`employees.role.${role}`) }}</dt>
        <dd class="text-ink-600">{{ t(`employees.settings.role_help.${role}`) }}</dd>
      </div>
    </dl>

    <div v-if="isLoading" class="divide-y divide-ink-100" aria-hidden="true">
      <div v-for="n in 3" :key="n" class="flex items-center gap-3 py-3">
        <span class="h-9 w-9 animate-pulse rounded-full bg-ink-50" />
        <span class="h-4 w-40 animate-pulse rounded bg-ink-50" />
        <span class="ms-auto h-8 w-44 animate-pulse rounded-lg bg-ink-50" />
      </div>
    </div>

    <DashboardErrorState
      v-else-if="isError"
      :title="t('employees.settings.members_error')"
      :description="t('employees.console.load_error_body')"
      :loading="isFetching"
      @retry="refetch()"
    />

    <ul v-else class="divide-y divide-ink-100" :aria-label="t('employees.settings.members_label')">
      <li v-for="member in members" :key="member.user_id" class="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
        <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink-100 text-sm font-medium text-ink-700" aria-hidden="true">
          {{ initials(member.name) }}
        </span>
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-medium text-ink-900">
            {{ member.name }}
            <span v-if="member.user_id === me" class="font-normal text-ink-500">({{ t('employees.settings.you') }})</span>
          </p>
          <p class="truncate text-xs text-ink-500">
            <bdi dir="ltr">{{ member.email }}</bdi>
            <template v-if="DEFAULT_ROLE[member.workspace_role]">· {{ t(`employees.settings.workspace_role.${member.workspace_role}`) }}</template>
            <template v-if="isReadonly(member)"> · {{ t('employees.settings.readonly_viewer') }}</template>
          </p>
        </div>
        <div class="flex w-full items-center gap-2 sm:w-auto">
          <USelect
            :model-value="member.role_source === 'explicit' ? member.role : DEFAULT"
            :items="optionsFor(member)"
            :aria-label="t('employees.settings.role_for', { name: member.name })"
            :disabled="busy[member.user_id] || isReadonly(member)"
            class="w-full sm:w-56"
            @update:model-value="(value) => setRole(member, value)"
          />
          <span class="inline-flex w-5 justify-center" aria-hidden="true">
            <UIcon v-if="busy[member.user_id]" name="i-heroicons-arrow-path" class="h-4 w-4 animate-spin text-ink-400" />
            <UIcon v-else-if="saved[member.user_id]" name="i-heroicons-check" class="h-4 w-4 text-[var(--color-state-done)]" />
          </span>
        </div>
        <p v-if="errors[member.user_id]" class="w-full text-sm text-[var(--color-state-danger)]" role="alert">{{ errors[member.user_id] }}</p>
      </li>
    </ul>
    <p class="sr-only" aria-live="polite">{{ announcement }}</p>
  </section>
</template>

<script setup>
/** Who may do what in the product, on top of their workspace role. */
import { computed, reactive, ref, useId } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { initials } from '~/lib/employees/format'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useEmployeeMembers, useEmployeesCache } from '~/composables/employees/useEmployeesQueries'

const ROLES = ['manager', 'coordinator', 'reviewer', 'viewer']
const DEFAULT = '__default__'
const DEFAULT_ROLE = { admin: 'manager', editor: 'coordinator', readonly: 'viewer' }

const { t, locale } = useI18n()
const { workspaceId } = useEmployeesGate()
const cache = useEmployeesCache()
const headingId = `emp-set-roles-${useId()}`
const { data: user } = useAuth().user()
const me = computed(() => user.value?.id ?? null)

const { data: members, isLoading, isError, isFetching, refetch } = useEmployeeMembers()

const busy = reactive({})
const saved = reactive({})
const errors = reactive({})
const announcement = ref('')

// A read-only workspace member is always a viewer; the API refuses anything else.
const isReadonly = (member) => member.workspace_role === 'readonly'

function optionsFor(member) {
  const fallback = DEFAULT_ROLE[member.workspace_role] ?? 'viewer'
  return [
    { label: t('employees.settings.role_default', { role: t(`employees.role.${fallback}`) }), value: DEFAULT },
    ...ROLES.map((role) => ({ label: t(`employees.role.${role}`), value: role })),
  ]
}

function setRole(member, value) {
  const role = value === DEFAULT ? null : value
  if (role === (member.role_source === 'explicit' ? member.role : null)) return
  const id = member.user_id
  busy[id] = true
  delete errors[id]
  delete saved[id]
  employeesApi.members.setRole(workspaceId.value, id, { role })
    .then(() => cache.membersChanged())
    .then(() => {
      saved[id] = true
      announcement.value = t('employees.settings.role_saved', { name: member.name })
      setTimeout(() => {
        delete saved[id]
      }, 2600)
    })
    .catch((error) => {
      errors[id] = readableServerMessage(error, { locale: locale.value }) ?? t('employees.settings.save_error')
    })
    .finally(() => {
      busy[id] = false
    })
}
</script>
