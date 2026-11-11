<template>
  <BackofficeLookupPanel
    :title="t('admin.backoffice.lookup.activity_title')"
    icon="i-heroicons-clock"
    :count="entries.length"
    :loading="loading"
    :error="error"
    :permission-denied="permissionDenied"
    :is-empty="!loading && !error && !entries.length"
    :empty-label="t('admin.backoffice.lookup.activity_empty')"
    @reload="load"
  >
    <ol class="space-y-2">
      <li
        v-for="entry in entries"
        :key="entry.id"
        data-testid="lookup-activity-row"
        class="flex gap-3"
      >
        <span
          class="mt-1.5 size-2 shrink-0 rounded-full"
          :class="entry.status === 'failure' ? 'bg-error-500' : 'bg-success-500'"
          aria-hidden="true"
        />
        <div class="min-w-0 flex-1">
          <p class="text-sm text-neutral-900 dark:text-neutral-100">
            <span data-testid="lookup-activity-action">{{ actionLabel(entry.action) }}</span>
            <UBadge
              v-if="entry.status === 'failure'"
              color="error"
              variant="subtle"
              size="sm"
              class="ms-1 align-middle"
            >
              {{ t('admin.backoffice.lookup.activity_failed') }}
            </UBadge>
          </p>
          <p
            v-if="entry.summary"
            class="mt-0.5 break-words text-xs text-neutral-500"
          >
            {{ entry.summary }}
          </p>
          <p class="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-neutral-400">
            <span data-testid="lookup-activity-actor">{{ actorLabel(entry) }}</span>
            <time
              v-if="entry.created_at"
              :datetime="entry.created_at"
              dir="ltr"
            >{{ formatTimestamp(entry.created_at) }}</time>
          </p>
        </div>
      </li>
    </ol>
  </BackofficeLookupPanel>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
import { ref, watch } from 'vue'
import { adminApi } from '~/api/admin'
import { lookupErrorMessage, isPermissionError } from '~/lib/backoffice/lookup.js'
import { translateEnum } from '~/lib/backoffice/labels.js'

/**
 * The audit trail for one account. The full audit tab is admin-only; this
 * narrow, single-target slice is what lets a moderator answer "who blocked
 * this user, and when?" without being handed the whole console's history.
 * The API withholds the actor's email from non-admins.
 */
const props = defineProps({
  userId: { type: [Number, String], required: true },
})

const { t } = useI18n()

const entries = ref([])
const loading = ref(false)
const error = ref('')
const permissionDenied = ref(false)

let requestId = 0

async function load() {
  const current = ++requestId
  loading.value = true
  error.value = ''
  permissionDenied.value = false

  try {
    const response = await adminApi.userActivity(props.userId)
    if (current !== requestId) return
    entries.value = response?.entries ?? []
  } catch (requestError) {
    if (current !== requestId) return
    entries.value = []
    permissionDenied.value = isPermissionError(requestError)
    error.value = lookupErrorMessage(requestError, t('admin.backoffice.lookup.activity_error'))
  } finally {
    if (current === requestId) loading.value = false
  }
}

/**
 * Reuses the audit tab's action vocabulary rather than inventing a second one:
 * `admin.user.viewed` -> `...audit.action_admin_user_viewed`. Anything the
 * translations do not know about degrades to a readable form of the token
 * instead of printing a raw i18n key at a support agent.
 */
function actionLabel(action) {
  return translateEnum(t, 'admin.backoffice.audit.action_', String(action ?? '').replace(/[.-]/g, '_'))
}

function actorLabel(entry) {
  const role = translateEnum(t, 'admin.backoffice.lookup.actor_role_', entry.actor_role, '')
  const name = entry.actor?.name || t('admin.backoffice.lookup.actor_unknown')
  const email = entry.actor?.email

  const who = email ? `${name} (${email})` : name
  return role ? `${who} · ${role}` : who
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

watch(() => props.userId, load, { immediate: true })
</script>
