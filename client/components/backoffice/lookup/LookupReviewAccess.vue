<template>
  <BackofficeLookupPanel
    :title="t('admin.backoffice.lookup.review_access_title')"
    icon="i-heroicons-document-magnifying-glass"
    :count="state ? openCount : null"
    :is-loading="loading"
    :error="error"
    :permission-denied="permissionDenied"
    :is-empty="!loading && !error && Boolean(state) && !workspaces.length"
    :empty-label="t('admin.backoffice.lookup.review_access_empty')"
    @reload="load"
  >
    <div
      v-if="state && workspaces.length"
      class="flex items-start justify-between gap-3"
    >
      <div class="min-w-0">
        <p class="text-sm font-medium text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.lookup.review_access_label') }}
        </p>
        <p class="mt-0.5 text-xs text-neutral-500">
          {{ t('admin.backoffice.lookup.review_access_description') }}
        </p>
        <p
          class="mt-1 text-xs text-neutral-500"
          data-testid="lookup-review-access-summary"
        >
          {{ summary }}
        </p>
      </div>

      <USwitch
        :model-value="state.enabled"
        :disabled="!canManage || saving"
        :loading="saving"
        :aria-label="t('admin.backoffice.lookup.review_access_label')"
        data-testid="lookup-review-access-toggle"
        class="mt-0.5 shrink-0"
        @update:model-value="onToggle"
      />
    </div>

    <ul
      v-if="workspaces.length"
      class="mt-3 divide-y divide-neutral-200 border-t border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800"
    >
      <li
        v-for="workspace in workspaces"
        :key="workspace.id"
        data-testid="lookup-review-access-workspace"
        class="flex items-start justify-between gap-3 py-2 text-xs"
      >
        <div class="min-w-0">
          <p class="truncate text-neutral-800 dark:text-neutral-200">
            {{ workspace.name }}
            <span
              class="text-neutral-400"
              dir="ltr"
            >#{{ workspace.id }}</span>
          </p>
          <p
            v-if="workspace.enabled && (workspace.enabled_by || workspace.note)"
            class="mt-0.5 flex flex-wrap items-center gap-x-2 text-neutral-400"
          >
            <span v-if="workspace.enabled_by">{{ t('admin.backoffice.lookup.feature_flags_granted_by', { name: workspace.enabled_by.name }) }}</span>
            <time
              v-if="workspace.enabled_at"
              :datetime="workspace.enabled_at"
              dir="ltr"
            >{{ formatTimestamp(workspace.enabled_at) }}</time>
            <span
              v-if="workspace.note"
              class="break-words"
            >· {{ workspace.note }}</span>
          </p>
        </div>
        <UBadge
          :color="workspace.enabled ? 'success' : 'neutral'"
          variant="subtle"
          size="sm"
          class="shrink-0"
        >
          {{ workspace.enabled ? t('admin.backoffice.lookup.review_access_open') : t('admin.backoffice.lookup.review_access_closed') }}
        </UBadge>
      </li>
    </ul>

    <!--
      Opening it sends a customer's clients' health declarations to the AI
      provider, so switching on takes a confirmation with a reason (kept on
      each workspace's grant and in the audit log). Closing it is the safe
      direction and applies at once.
    -->
    <BackofficeLookupConfirm
      v-model:open="confirmOpen"
      :title="t('admin.backoffice.lookup.review_access_confirm_title')"
      :subject="confirmSubject"
      :consequence="t('admin.backoffice.lookup.review_access_confirm_consequence')"
      :confirm-label="t('admin.backoffice.lookup.feature_flags_confirm_action')"
      color="warning"
      tone="warning"
      :busy="saving"
      :error="confirmError"
      require-reason
      :reason-label="t('admin.backoffice.lookup.feature_flags_reason_label')"
      :reason-help="t('admin.backoffice.lookup.feature_flags_reason_help')"
      @confirm="onConfirm"
    />
  </BackofficeLookupPanel>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
import { computed, ref, watch } from 'vue'
import { adminApi } from '~/api/admin'
import { lookupErrorMessage, isPermissionError } from '~/lib/backoffice/lookup.js'

/**
 * "עין שנייה" (proposal review) for one account.
 *
 * Not one of the per-account feature flags beside it: the review is opened
 * per workspace, from an allowlist, because flags feed the entitlement seal.
 * The switch opens or closes every workspace this account administers.
 */
const props = defineProps({
  user: { type: Object, required: true },
  /** Moderators without support permissions get a read-only view. */
  canManage: { type: Boolean, default: false },
})

const { t } = useI18n()
const alert = useAlert()

const state = ref(null)
const loading = ref(false)
const error = ref('')
const permissionDenied = ref(false)
const saving = ref(false)
const confirmOpen = ref(false)
const confirmError = ref('')

const workspaces = computed(() => state.value?.workspaces ?? [])
const openCount = computed(() => workspaces.value.filter((workspace) => workspace.enabled).length)

const summary = computed(() => {
  if (state.value?.enabled) return t('admin.backoffice.lookup.review_access_all_open', { count: workspaces.value.length }, workspaces.value.length)
  if (state.value?.partial) return t('admin.backoffice.lookup.review_access_some_open', { open: openCount.value, count: workspaces.value.length })
  return t('admin.backoffice.lookup.review_access_none_open')
})

const confirmSubject = computed(() => t('admin.backoffice.lookup.feature_flags_confirm_subject', {
  flag: t('admin.backoffice.lookup.review_access_label'),
  user: t('admin.backoffice.lookup.confirm_subject', {
    name: props.user.name || t('admin.backoffice.lookup.unnamed'),
    email: props.user.email,
  }),
}))

let requestId = 0

function load() {
  const current = ++requestId
  loading.value = true
  error.value = ''
  permissionDenied.value = false

  return adminApi.reviewAccess
    .get(props.user.id)
    .then((response) => {
      if (current !== requestId) return
      state.value = response ?? null
    })
    .catch((requestError) => {
      if (current !== requestId) return
      state.value = null
      permissionDenied.value = isPermissionError(requestError)
      error.value = lookupErrorMessage(requestError, t('admin.backoffice.lookup.review_access_error'))
    })
    .finally(() => {
      if (current === requestId) loading.value = false
    })
}

function onToggle(next) {
  if (!props.canManage || saving.value) return

  if (!next) {
    write(false, null)
    return
  }

  confirmError.value = ''
  confirmOpen.value = true
}

function onConfirm(reason) {
  write(true, reason)
}

function write(enabled, note) {
  saving.value = true
  confirmError.value = ''

  return adminApi.reviewAccess
    .set(props.user.id, { enabled, note: note || undefined })
    .then((response) => {
      state.value = response ?? state.value
      confirmOpen.value = false
      alert.success(response?.message ?? t('admin.backoffice.lookup.review_access_saved'))
    })
    .catch((requestError) => {
      const message = lookupErrorMessage(requestError, t('admin.backoffice.lookup.review_access_save_error'))
      if (confirmOpen.value) {
        confirmError.value = message
      } else {
        alert.error(message)
      }
      return load()
    })
    .finally(() => {
      saving.value = false
    })
}

function formatTimestamp(value) {
  return formatDateTime(value, 'he-IL', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

watch(confirmOpen, (open) => {
  if (!open) confirmError.value = ''
})

watch(() => props.user.id, load, { immediate: true })
</script>
