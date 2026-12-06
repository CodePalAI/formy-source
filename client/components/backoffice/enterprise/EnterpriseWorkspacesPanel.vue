<template>
  <div
    class="space-y-4"
    data-testid="enterprise-workspaces-panel"
  >
    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-sm font-semibold">
            {{ t('admin.backoffice.enterprise.workspaces.title') }}
          </h3>
          <div class="flex flex-wrap items-center gap-2">
            <EnterpriseCsvButton
              :columns="csvColumns"
              :rows="links || []"
              :filename="csvFilename(customer.slug, 'workspaces')"
              size="sm"
              test-id="enterprise-workspaces-csv"
            />
            <form
              class="flex items-center gap-2"
              data-testid="enterprise-link-form"
              @submit.prevent="link"
            >
              <UInput
                v-model="linkId"
                type="number"
                dir="ltr"
                min="1"
                size="sm"
                class="w-40"
                :placeholder="t('admin.backoffice.enterprise.workspaces.workspace_id')"
                :aria-label="t('admin.backoffice.enterprise.workspaces.workspace_id')"
                data-testid="enterprise-link-input"
              />
              <UButton
                type="submit"
                size="sm"
                icon="i-heroicons-link"
                :loading="linkWorkspace.isPending.value"
                :disabled="!linkId"
              >
                {{ t('admin.backoffice.enterprise.workspaces.link') }}
              </UButton>
            </form>
          </div>
        </div>
      </template>

      <div
        v-if="isLoading"
        class="space-y-2"
      >
        <USkeleton
          v-for="index in 3"
          :key="index"
          class="h-12 w-full"
        />
      </div>
      <UAlert
        v-else-if="isError && !links"
        color="error"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="t('admin.backoffice.enterprise.errors.load')"
      />
      <p
        v-else-if="!liveLinks.length"
        class="text-sm text-neutral-500"
      >
        {{ t('admin.backoffice.enterprise.workspaces.empty') }}
      </p>
      <ul
        v-else
        class="divide-y divide-neutral-100 dark:divide-neutral-800"
      >
        <li
          v-for="item in liveLinks"
          :key="item.id"
          class="py-3"
          :data-testid="`enterprise-link-${item.workspace_id}`"
        >
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="flex items-center gap-2 font-medium text-neutral-900 dark:text-neutral-100">
                <bdi
                  class="truncate"
                  :title="item.name || undefined"
                >{{ item.name || `#${item.workspace_id}` }}</bdi>
                <span
                  class="text-xs font-normal text-neutral-500"
                  dir="ltr"
                >#{{ item.workspace_id }}</span>
                <UBadge
                  v-if="item.source === 'auto'"
                  color="info"
                  variant="subtle"
                  size="sm"
                >
                  {{ t('admin.backoffice.enterprise.workspaces.source_auto') }}
                </UBadge>
              </p>
              <p class="mt-0.5 flex flex-wrap gap-x-3 text-xs text-neutral-600 dark:text-neutral-400">
                <span>{{ t('admin.backoffice.enterprise.workspaces.members', { count: item.members_count }, item.members_count) }}</span>
                <span>{{ t('admin.backoffice.enterprise.workspaces.last_seen', { date: date(item.last_seen_at, locale) }) }}</span>
                <span>{{ t('admin.backoffice.enterprise.workspaces.last_form', { date: date(item.last_form_at, locale) }) }}</span>
                <span v-if="item.studio">
                  {{ item.studio.enabled ? t('admin.backoffice.enterprise.workspaces.studio_on') : t('admin.backoffice.enterprise.workspaces.studio_off') }}
                  ·
                  {{ item.studio.profile_applied ? t('admin.backoffice.enterprise.workspaces.profile_applied') : t('admin.backoffice.enterprise.workspaces.profile_missing') }}
                </span>
              </p>
            </div>
            <div class="flex items-center gap-1">
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                :icon="expanded[item.id] ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
                :aria-expanded="Boolean(expanded[item.id])"
                @click="expanded[item.id] = !expanded[item.id]"
              >
                {{ t('admin.backoffice.enterprise.workspaces.show_members') }}
              </UButton>
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-heroicons-arrow-top-right-on-square"
                :to="`/admin/workspaces?q=${encodeURIComponent(item.workspace_id)}`"
                :aria-label="t('admin.backoffice.enterprise.workspaces.open_workspace')"
              />
              <UButton
                size="xs"
                color="error"
                variant="ghost"
                icon="i-heroicons-link-slash"
                :loading="unlinking === item.id"
                :data-testid="`enterprise-unlink-${item.workspace_id}`"
                @click="unlink(item)"
              >
                {{ t('admin.backoffice.enterprise.workspaces.unlink') }}
              </UButton>
            </div>
          </div>
          <ul
            v-if="expanded[item.id]"
            class="mt-2 space-y-1 rounded-md bg-neutral-50 p-2 text-sm dark:bg-neutral-800/50"
          >
            <li
              v-for="member in item.members"
              :key="member.id"
              class="flex flex-wrap items-center justify-between gap-2"
            >
              <NuxtLink
                :to="`/admin/users?q=${encodeURIComponent(member.email || member.id)}`"
                class="min-w-0 truncate text-primary-700 hover:underline dark:text-primary-300"
              >
                <bdi>{{ member.name || member.email }}</bdi>
              </NuxtLink>
              <span class="flex items-center gap-2 text-xs text-neutral-500">
                <UBadge
                  color="neutral"
                  variant="subtle"
                  size="sm"
                >
                  {{ t(`admin.backoffice.enterprise.workspaces.role.${member.role || 'user'}`) }}
                </UBadge>
                {{ date(member.last_seen_at, locale) }}
              </span>
            </li>
          </ul>
        </li>
      </ul>

      <details
        v-if="pastLinks.length"
        class="mt-3 text-sm"
      >
        <summary class="cursor-pointer text-neutral-600 dark:text-neutral-400">
          {{ t('admin.backoffice.enterprise.workspaces.past', { count: pastLinks.length }, pastLinks.length) }}
        </summary>
        <ul class="mt-2 space-y-1">
          <li
            v-for="item in pastLinks"
            :key="item.id"
            class="flex justify-between gap-2 text-neutral-500"
          >
            <bdi class="min-w-0 [overflow-wrap:anywhere]">{{ item.name || `#${item.workspace_id}` }}</bdi>
            <span class="shrink-0 text-xs">{{ t('admin.backoffice.enterprise.date_range', { start: date(item.linked_at, locale), end: date(item.unlinked_at, locale) }) }}</span>
          </li>
        </ul>
      </details>
    </UCard>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="text-sm font-semibold">
              {{ t('admin.backoffice.enterprise.people.title') }}
            </h3>
            <p class="text-xs text-neutral-500">
              {{ t('admin.backoffice.enterprise.people.description') }}
            </p>
          </div>
          <form
            class="flex flex-wrap items-center gap-2"
            data-testid="enterprise-person-form"
            @submit.prevent="addPersonSubmit"
          >
            <UInput
              v-model="personForm.email"
              type="email"
              dir="ltr"
              size="sm"
              class="w-56"
              :placeholder="t('admin.backoffice.enterprise.people.email')"
              :aria-label="t('admin.backoffice.enterprise.people.email')"
            />
            <USelect
              v-model="personForm.role"
              :items="roleItems"
              size="sm"
              class="w-40"
              :aria-label="t('admin.backoffice.enterprise.people.role_label')"
            />
            <UButton
              type="submit"
              size="sm"
              icon="i-heroicons-user-plus"
              :loading="addPerson.isPending.value"
              :disabled="!personForm.email"
            >
              {{ t('admin.backoffice.enterprise.people.add') }}
            </UButton>
          </form>
        </div>
      </template>
      <p
        v-if="!customer.people?.length"
        class="text-sm text-neutral-500"
      >
        {{ t('admin.backoffice.enterprise.people.empty') }}
      </p>
      <ul
        v-else
        class="divide-y divide-neutral-100 dark:divide-neutral-800"
      >
        <li
          v-for="person in customer.people"
          :key="person.id"
          class="flex flex-wrap items-center justify-between gap-3 py-2 text-sm"
          :data-testid="`enterprise-person-${person.id}`"
        >
          <span class="min-w-0 [overflow-wrap:anywhere]">
            <bdi class="font-medium">{{ person.user?.name || person.user?.email }}</bdi>
            <span
              class="ms-2 text-xs text-neutral-500"
              dir="ltr"
            >{{ person.user?.email }}</span>
          </span>
          <span class="flex flex-wrap items-center gap-3">
            <USelect
              :model-value="person.role"
              :items="roleItems"
              size="xs"
              class="w-36"
              :aria-label="t('admin.backoffice.enterprise.people.role_for', { name: person.user?.name || person.user?.email })"
              @update:model-value="(role) => patchPerson(person, { role })"
            />
            <USwitch
              :model-value="person.receives_alerts"
              size="sm"
              :label="t('admin.backoffice.enterprise.people.alerts')"
              @update:model-value="(value) => patchPerson(person, { receives_alerts: value })"
            />
            <USwitch
              :model-value="person.receives_reports"
              size="sm"
              :label="t('admin.backoffice.enterprise.people.reports')"
              @update:model-value="(value) => patchPerson(person, { receives_reports: value })"
            />
            <UButton
              size="xs"
              color="error"
              variant="ghost"
              icon="i-heroicons-trash"
              :loading="removing === person.id"
              :aria-label="t('admin.backoffice.enterprise.people.remove_person', { name: person.user?.name || person.user?.email })"
              @click="removePersonClick(person)"
            />
          </span>
        </li>
      </ul>
    </UCard>
  </div>
</template>

<script setup>
import { computed, reactive, ref } from 'vue'
import { useBackofficeEnterpriseMutations, useBackofficeEnterpriseWorkspaces } from '~/composables/query/useBackofficeEnterprise.js'
import { PERSON_ROLES, date, stepUpTarget } from '~/lib/backoffice/enterprise.js'
import { csvFilename, workspaceColumns } from '~/lib/backoffice/enterprise-csv.js'
import EnterpriseCsvButton from './EnterpriseCsvButton.vue'

const props = defineProps({
  customer: { type: Object, required: true },
  contract: { type: Object, default: null },
  stepUpRequired: { type: Boolean, default: true },
})

const { t, locale } = useI18n()
const alert = useAlert()
const slug = computed(() => props.customer.slug)

const { data: links, isLoading, isError } = useBackofficeEnterpriseWorkspaces(slug)
const { linkWorkspace, unlinkWorkspace, addPerson, updatePerson, removePerson } = useBackofficeEnterpriseMutations()
const { guarded, errorMessage } = useEnterpriseStepUp(computed(() => props.stepUpRequired))

const liveLinks = computed(() => (links.value || []).filter((item) => item.live))
const csvColumns = computed(() => workspaceColumns(t))
const pastLinks = computed(() => (links.value || []).filter((item) => !item.live))
const expanded = reactive({})
const linkId = ref('')
const unlinking = ref(null)
const removing = ref(null)

const roleItems = computed(() => PERSON_ROLES.map((role) => ({ value: role, label: t(`admin.backoffice.enterprise.people.role.${role}`) })))
const personForm = reactive({ email: '', role: 'customer_admin' })

function link() {
  const workspaceId = Number(linkId.value)
  if (!Number.isInteger(workspaceId) || workspaceId <= 0) return
  linkWorkspace.mutateAsync({ slug: slug.value, data: { workspace_id: workspaceId } })
    .then(() => {
      linkId.value = ''
      alert.success(t('admin.backoffice.enterprise.workspaces.linked'))
    })
    .catch((error) => alert.error(errorMessage(error)))
}

function unlink(item) {
  alert.confirm(
    t('admin.backoffice.enterprise.workspaces.unlink_confirm', { name: item.name || item.workspace_id }),
    () => {
      unlinking.value = item.id
      guarded('enterprise.destructive', stepUpTarget('link', item.id), {}, (body) => unlinkWorkspace.mutateAsync({ slug: slug.value, linkId: item.id, data: body }))
        .then(() => alert.success(t('admin.backoffice.enterprise.workspaces.unlinked')))
        .catch((error) => alert.error(errorMessage(error)))
        .finally(() => {
          unlinking.value = null
        })
    },
    null,
    10000,
    { color: 'error', successLabel: t('admin.backoffice.enterprise.workspaces.unlink') },
  )
}

function addPersonSubmit() {
  if (!personForm.email) return
  addPerson.mutateAsync({
    slug: slug.value,
    data: { email: personForm.email.trim(), role: personForm.role, receives_alerts: true, receives_reports: personForm.role === 'customer_admin' },
  })
    .then(() => {
      personForm.email = ''
      alert.success(t('admin.backoffice.enterprise.people.added'))
    })
    .catch((error) => alert.error(errorMessage(error)))
}

function patchPerson(person, data) {
  updatePerson.mutateAsync({ slug: slug.value, personId: person.id, data })
    .catch((error) => alert.error(errorMessage(error)))
}

function removePersonClick(person) {
  alert.confirm(
    t('admin.backoffice.enterprise.people.remove_confirm', { name: person.user?.name || person.user?.email || '' }),
    () => {
      removing.value = person.id
      guarded('enterprise.destructive', stepUpTarget('person', person.id), {}, (body) => removePerson.mutateAsync({ slug: slug.value, personId: person.id, data: body }))
        .then(() => alert.success(t('admin.backoffice.enterprise.people.removed')))
        .catch((error) => alert.error(errorMessage(error)))
        .finally(() => {
          removing.value = null
        })
    },
    null,
    10000,
    { color: 'error', successLabel: t('admin.backoffice.enterprise.people.remove') },
  )
}
</script>
