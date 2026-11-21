<template>
  <BackofficeLookupPanel
    :title="t('admin.backoffice.lookup.forms_title')"
    icon="i-heroicons-document-text"
    :count="total"
    :loading="loading"
    :error="error"
    :permission-denied="permissionDenied"
    :is-empty="!loading && !error && !total"
    :empty-label="t('admin.backoffice.lookup.forms_empty')"
    @reload="load"
  >
    <div class="space-y-4">
      <section
        v-for="group in groups"
        :key="group.key"
      >
        <h4
          v-if="group.key === 'deleted'"
          class="mb-1 text-xs font-medium uppercase tracking-wide text-neutral-500"
        >
          {{ t('admin.backoffice.lookup.forms_deleted_heading') }}
        </h4>
        <ul class="divide-y divide-neutral-200 dark:divide-neutral-800">
          <li
            v-for="form in group.items"
            :key="`${group.key}-${form.id}`"
            class="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
          >
            <div class="min-w-0">
              <component
                :is="canOpenForm ? NuxtLink : 'span'"
                :data-testid="canOpenForm ? 'lookup-form-link' : 'lookup-form-name'"
                :to="canOpenForm ? `/admin/forms/${form.slug}` : undefined"
                class="block truncate text-sm font-medium"
                :class="canOpenForm
                  ? 'text-primary-600 hover:underline dark:text-primary-400'
                  : 'text-neutral-900 dark:text-neutral-100'"
              >
                {{ form.title || t('admin.backoffice.lookup.forms_untitled') }}
              </component>
              <p class="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-neutral-500">
                <span
                  class="font-mono"
                  dir="ltr"
                >{{ form.slug }}</span>
                <span v-if="form.workspace">{{ form.workspace }}</span>
                <span v-if="form.submissions_count !== undefined">
                  {{ t('admin.backoffice.lookup.forms_submissions', { count: form.submissions_count ?? 0 }) }}
                </span>
                <span
                  v-if="form.deleted_at || form.created_at"
                  dir="ltr"
                >{{ form.deleted_at || form.created_at }}</span>
              </p>
            </div>

            <div class="flex shrink-0 items-center gap-2">
              <UBadge
                v-if="group.key === 'deleted'"
                color="error"
                variant="subtle"
                size="sm"
              >
                {{ t('admin.backoffice.lookup.forms_deleted_badge') }}
              </UBadge>
              <UBadge
                v-else-if="form.visibility"
                color="neutral"
                variant="subtle"
                size="sm"
              >
                {{ visibilityLabel(form.visibility) }}
              </UBadge>
              <UButton
                v-if="group.key === 'deleted'"
                size="xs"
                variant="outline"
                color="neutral"
                icon="i-heroicons-arrow-uturn-left-16-solid"
                :disabled="Boolean(restoring)"
                :loading="restoring === form.slug"
                @click="askRestore(form)"
              >
                {{ t('admin.backoffice.lookup.forms_restore') }}
              </UButton>
            </div>
          </li>
        </ul>
      </section>
    </div>

    <BackofficeLookupConfirm
      v-model:open="confirmOpen"
      :title="t('admin.backoffice.lookup.forms_restore')"
      :subject="restoreTarget?.title || restoreTarget?.slug || ''"
      :consequence="t('admin.backoffice.lookup.forms_restore_consequence')"
      :confirm-label="t('admin.backoffice.lookup.forms_restore')"
      tone="warning"
      icon="i-heroicons-arrow-uturn-left-16-solid"
      :busy="Boolean(restoring)"
      :error="restoreError"
      @confirm="restore"
    />
  </BackofficeLookupPanel>
</template>

<script setup>
import { NuxtLink } from '#components'
import { computed, ref, watch } from 'vue'
import { adminApi } from '~/api/admin'
import { lookupErrorMessage, isPermissionError } from '~/lib/backoffice/lookup.js'
import { translateEnum } from '~/lib/backoffice/labels.js'

/**
 * Active and deleted forms, loaded independently of everything else on the
 * page so a slow forms query never holds up the identity card an agent is
 * reading out loud.
 */
const props = defineProps({
  userId: { type: [Number, String], required: true },
  canOpenForm: { type: Boolean, default: false },
})

const { t } = useI18n()
const alert = useAlert()

const active = ref([])
const deleted = ref([])
const loading = ref(false)
const error = ref('')
const permissionDenied = ref(false)

const confirmOpen = ref(false)
const restoreTarget = ref(null)
const restoring = ref(null)
const restoreError = ref('')

// A stale response from the previously-selected user must never repaint the
// panel for the user now on screen.
let requestId = 0

const total = computed(() => active.value.length + deleted.value.length)

const groups = computed(() => [
  { key: 'active', items: active.value },
  { key: 'deleted', items: deleted.value },
].filter((group) => group.items.length))

async function load() {
  const current = ++requestId
  loading.value = true
  error.value = ''
  permissionDenied.value = false

  try {
    const [activeResult, deletedResult] = await Promise.allSettled([
      adminApi.forms.list(props.userId),
      adminApi.forms.getDeleted(props.userId),
    ])
    if (current !== requestId) return

    active.value = activeResult.status === 'fulfilled' ? toRows(activeResult.value) : []
    deleted.value = deletedResult.status === 'fulfilled' ? toRows(deletedResult.value) : []

    // Only a failure of the primary list is worth blocking the panel for;
    // deleted forms are a bonus and their absence is not an error worth
    // hiding the live forms behind.
    if (activeResult.status === 'rejected') {
      permissionDenied.value = isPermissionError(activeResult.reason)
      error.value = lookupErrorMessage(activeResult.reason, t('admin.backoffice.lookup.forms_error'))
    }
  } finally {
    if (current === requestId) loading.value = false
  }
}

function toRows(payload) {
  if (Array.isArray(payload)) return payload
  return payload?.forms ?? payload?.data ?? []
}

function visibilityLabel(visibility) {
  return translateEnum(t, 'admin.backoffice.forms.visibility_', visibility)
}

function askRestore(form) {
  if (restoring.value) return
  restoreTarget.value = form
  restoreError.value = ''
  confirmOpen.value = true
}

async function restore() {
  const form = restoreTarget.value
  if (!form || restoring.value) return

  restoring.value = form.slug
  restoreError.value = ''

  try {
    const response = await adminApi.forms.restore(form.slug, form.definition_revision)
    confirmOpen.value = false
    alert.success(response?.message || t('admin.backoffice.lookup.forms_restored'))
    await load()
  } catch (requestError) {
    restoreError.value = lookupErrorMessage(requestError, t('admin.backoffice.lookup.forms_restore_failed'))
  } finally {
    restoring.value = null
  }
}

watch(() => props.userId, load, { immediate: true })
</script>
