<template>
  <BackofficeLookupPanel
    :title="t('admin.backoffice.lookup.feature_flags_title')"
    icon="i-heroicons-flag"
    :count="enabledCount"
    :is-loading="loading"
    :error="error"
    :permission-denied="permissionDenied"
    :is-empty="!loading && !error && !flags.length"
    :empty-label="t('admin.backoffice.lookup.feature_flags_empty')"
    @reload="load"
  >
    <!--
      A grant that is stored but doing nothing is the single most confusing
      state this panel can be in: the toggle reads "on" and the customer still
      cannot use the feature. Say so once, at the top, rather than leaving the
      operator to conclude the flag is broken.
    -->
    <div
      v-if="!systemEnabled && !loading"
      class="mb-3 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/30"
      role="status"
      data-testid="lookup-feature-flags-disabled"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle"
        class="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
        aria-hidden="true"
      />
      <p class="min-w-0 text-xs text-amber-900 dark:text-amber-100">
        {{ t('admin.backoffice.lookup.feature_flags_system_disabled') }}
      </p>
    </div>

    <ul class="divide-y divide-neutral-200 dark:divide-neutral-800">
      <li
        v-for="flag in flags"
        :key="flag.key"
        data-testid="lookup-feature-flag-row"
        class="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
      >
        <div class="min-w-0">
          <p class="flex flex-wrap items-center gap-x-2 text-sm font-medium text-neutral-900 dark:text-neutral-100">
            <span data-testid="lookup-feature-flag-label">{{ flag.label }}</span>
            <UBadge
              v-if="flag.dangerous"
              color="warning"
              variant="subtle"
              size="sm"
              data-testid="lookup-feature-flag-sensitive"
            >
              {{ t('admin.backoffice.lookup.feature_flags_sensitive') }}
            </UBadge>
            <!--
              Stored on, but the master switch is off. Independent of the
              sensitive badge rather than chained after it: the two answer
              different questions ("what is this flag" vs "is it doing
              anything"), and every dangerous flag is precisely the kind whose
              inertness an operator most needs to see.
            -->
            <UBadge
              v-if="flag.enabled && !flag.effective"
              color="neutral"
              variant="subtle"
              size="sm"
              data-testid="lookup-feature-flag-inactive"
            >
              {{ t('admin.backoffice.lookup.feature_flags_inactive') }}
            </UBadge>
          </p>
          <p
            v-if="flag.description"
            class="mt-0.5 text-xs text-neutral-500"
          >
            {{ flag.description }}
          </p>
          <p
            v-if="flag.granted_by || flag.note"
            class="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-neutral-400"
          >
            <!--
              Shown for a withdrawn grant too. The row survives being switched
              off precisely so "who had this, and when was it taken away" stays
              answerable; hiding the answer the moment it is withdrawn would
              throw away the reason for keeping it.
            -->
            <span
              v-if="flag.granted_by"
              data-testid="lookup-feature-flag-granted-by"
            >{{ flag.enabled
              ? t('admin.backoffice.lookup.feature_flags_granted_by', { name: flag.granted_by.name })
              : t('admin.backoffice.lookup.feature_flags_withdrawn_by', { name: flag.granted_by.name }) }}</span>
            <time
              v-if="flag.updated_at"
              :datetime="flag.updated_at"
              dir="ltr"
            >{{ formatTimestamp(flag.updated_at) }}</time>
            <span
              v-if="flag.note"
              class="break-words"
            >· {{ flag.note }}</span>
          </p>
        </div>

        <USwitch
          :model-value="flag.enabled"
          :disabled="!canManage || Boolean(saving)"
          :loading="saving === flag.key"
          :aria-label="flag.label"
          :data-testid="`lookup-feature-flag-toggle-${flag.key}`"
          class="mt-0.5 shrink-0"
          @update:model-value="onToggle(flag, $event)"
        />
      </li>
    </ul>

    <!--
      Turning a flag *on* hands out a capability nobody paid for — for the
      first flag, one that issues tax documents that cannot be voided. That
      gets a confirmation with a mandatory reason, which becomes the note on
      the grant and the audit entry. Turning one off is the safe direction and
      applies immediately.
    -->
    <BackofficeLookupConfirm
      v-model:open="confirmOpen"
      :title="t('admin.backoffice.lookup.feature_flags_confirm_title')"
      :subject="confirmSubject"
      :consequence="t('admin.backoffice.lookup.feature_flags_confirm_consequence')"
      :confirm-label="t('admin.backoffice.lookup.feature_flags_confirm_action')"
      color="warning"
      tone="warning"
      :busy="Boolean(saving)"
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
 * Per-account feature flags for one customer.
 *
 * These are not the deployment feature flags served from `/content/feature-flags`
 * — that payload is public and install-wide. These are grants written against a
 * single account to open a capability their plan, or this deployment, does not
 * otherwise sell. Every write is audited server-side.
 */
const props = defineProps({
  user: { type: Object, required: true },
  /** Moderators without support permissions get a read-only view. */
  canManage: { type: Boolean, default: false },
})

const { t } = useI18n()
const alert = useAlert()

const flags = ref([])
const systemEnabled = ref(true)
const loading = ref(false)
const error = ref('')
const permissionDenied = ref(false)

const saving = ref('')
const confirmOpen = ref(false)
const confirmError = ref('')
const pending = ref(null)

const enabledCount = computed(() => flags.value.filter((flag) => flag.enabled).length)

const confirmSubject = computed(() => {
  const who = t('admin.backoffice.lookup.confirm_subject', {
    name: props.user.name || t('admin.backoffice.lookup.unnamed'),
    email: props.user.email,
  })

  if (!pending.value) return who

  return t('admin.backoffice.lookup.feature_flags_confirm_subject', {
    flag: pending.value.label,
    user: who,
  })
})

let requestId = 0

function load() {
  const current = ++requestId
  loading.value = true
  error.value = ''
  permissionDenied.value = false

  return adminApi.featureFlags
    .list(props.user.id)
    .then((response) => {
      if (current !== requestId) return
      applyResponse(response)
    })
    .catch((requestError) => {
      if (current !== requestId) return
      flags.value = []
      permissionDenied.value = isPermissionError(requestError)
      error.value = lookupErrorMessage(requestError, t('admin.backoffice.lookup.feature_flags_error'))
    })
    .finally(() => {
      if (current === requestId) loading.value = false
    })
}

function applyResponse(response) {
  flags.value = response?.flags ?? []
  systemEnabled.value = response?.system_enabled !== false
}

function onToggle(flag, next) {
  if (!props.canManage || saving.value) return

  // Withdrawing a grant is the safe direction: it can only ever remove access,
  // so it does not need a gate in front of it.
  if (!next) {
    write(flag, false, null)
    return
  }

  pending.value = flag
  confirmError.value = ''
  confirmOpen.value = true
}

function onConfirm(reason) {
  if (!pending.value) return
  write(pending.value, true, reason)
}

function write(flag, enabled, note) {
  saving.value = flag.key
  confirmError.value = ''

  return adminApi.featureFlags
    .set(props.user.id, { flag: flag.key, enabled, note: note || undefined })
    .then((response) => {
      // The write returns the whole list, so the panel re-renders from the
      // server's answer rather than from what we hoped we just did.
      applyResponse(response)
      confirmOpen.value = false
      pending.value = null
      alert.success(response?.message ?? t('admin.backoffice.lookup.feature_flags_saved'))
    })
    .catch((requestError) => {
      const message = lookupErrorMessage(requestError, t('admin.backoffice.lookup.feature_flags_save_error'))
      if (confirmOpen.value) {
        confirmError.value = message
      } else {
        alert.error(message)
      }
      // The switch is bound to the stored state, not to local intent, so a
      // failed write has to leave the row showing what the server still holds.
      return load()
    })
    .finally(() => {
      saving.value = ''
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

// Dismissing the dialog has to drop the grant it was asking about, or the next
// confirmation inherits a subject line naming the wrong flag.
watch(confirmOpen, (open) => {
  if (open) return
  pending.value = null
  confirmError.value = ''
})

watch(() => props.user.id, load, { immediate: true })
</script>
