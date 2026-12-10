<template>
  <USlideover
    v-model:open="isOpen"
    :title="contact?.name || contact?.email || $t('contacts.detail.title')"
    :ui="{ content: 'sm:max-w-md' }"
  >
    <template #body>
      <div
        v-if="!contact"
        class="space-y-3"
      >
        <USkeleton
          v-for="n in 5"
          :key="n"
          class="h-12 w-full"
        />
      </div>

      <div
        v-else
        class="space-y-6"
      >
        <div class="flex items-start gap-3">
          <ContactAvatar
            :contact="contact"
            size="lg"
          />

          <div class="min-w-0 flex-1">
            <p class="truncate text-base font-medium text-ink-900">
              <bdi>{{ contact.name || contact.email }}</bdi>
            </p>
            <p
              v-if="contact.company"
              class="truncate text-sm text-ink-500"
            >
              <bdi>{{ contact.company }}</bdi>
            </p>
          </div>
        </div>

        <!--
          Address and phone are the two things somebody opens this panel to
          copy. A one-tap copy is the difference between this and squinting at
          a truncated cell.
        -->
        <div class="space-y-1">
          <button
            v-for="row in contactRows"
            :key="row.key"
            type="button"
            class="group flex w-full items-center gap-3 rounded-lg px-2 py-2 text-start transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800"
            @click="copy(row.value, row.copiedLabel)"
          >
            <UIcon
              :name="row.icon"
              class="size-4 shrink-0 text-ink-400"
              aria-hidden="true"
            />
            <span
              class="min-w-0 flex-1 truncate text-sm text-ink-700"
              dir="ltr"
              :style="{ textAlign: isRtl ? 'right' : 'left' }"
            >{{ row.value }}</span>
            <UIcon
              name="i-heroicons-clipboard-document"
              class="size-4 shrink-0 text-ink-300 opacity-0 transition-opacity group-hover:opacity-100"
              aria-hidden="true"
            />
          </button>

          <p
            v-if="contact.phone && !hasUsablePhone"
            class="flex items-start gap-2 px-2 text-xs text-amber-600"
          >
            <UIcon
              name="i-heroicons-exclamation-triangle"
              class="mt-0.5 size-3.5 shrink-0"
              aria-hidden="true"
            />
            {{ $t('contacts.detail.phone_unusable') }}
          </p>
        </div>

        <div v-if="contact.groups?.length">
          <p class="mb-2 text-xs font-medium uppercase tracking-wide text-ink-500">
            {{ $t('contacts.groups') }}
          </p>
          <div class="flex flex-wrap gap-1.5">
            <UBadge
              v-for="group in contact.groups"
              :key="group.id"
              color="neutral"
              variant="subtle"
              :label="group.name"
            />
          </div>
        </div>

        <div v-if="contact.notes">
          <p class="mb-2 text-xs font-medium uppercase tracking-wide text-ink-500">
            {{ $t('contacts.notes') }}
          </p>
          <p class="whitespace-pre-wrap rounded-lg bg-neutral-50 p-3 text-sm text-ink-700 dark:bg-neutral-800">
            {{ contact.notes }}
          </p>
        </div>

        <!--
          The history, read from participant rows rather than anything stored
          on the contact. It answers the question people actually open a
          contact to ask — "did they ever sign it?" — which today can only be
          answered by hunting through submissions form by form.
        -->
        <div>
          <p class="mb-2 text-xs font-medium uppercase tracking-wide text-ink-500">
            {{ $t('contacts.detail.activity') }}
          </p>

          <div
            v-if="isLoading"
            class="space-y-2"
          >
            <USkeleton
              v-for="n in 3"
              :key="n"
              class="h-10 w-full"
            />
          </div>

          <p
            v-else-if="!activity.length"
            class="rounded-lg border border-dashed border-neutral-200 py-6 text-center text-sm text-ink-500 dark:border-neutral-700"
          >
            {{ $t('contacts.detail.no_activity') }}
          </p>

          <ol
            v-else
            class="space-y-2"
          >
            <li
              v-for="entry in activity"
              :key="entry.id"
              class="flex items-start gap-3 rounded-lg border border-neutral-200 p-3 dark:border-neutral-700"
            >
              <UIcon
                :name="statusIcon(entry.status)"
                class="mt-0.5 size-4 shrink-0"
                :class="statusTone(entry.status)"
                aria-hidden="true"
              />
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm text-ink-800">
                  {{ entry.form_title || $t('contacts.detail.untitled_form') }}
                </p>
                <p class="text-xs text-ink-500">
                  {{ statusLabel(entry.status) }}
                  <span v-if="entry.completed_at || entry.invited_at">
                    · {{ formatDate(entry.completed_at || entry.invited_at) }}
                  </span>
                </p>
              </div>
            </li>
          </ol>
        </div>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full flex-wrap items-center justify-between gap-2">
        <UButton
          color="error"
          variant="ghost"
          icon="i-heroicons-trash"
          :label="$t('contacts.delete_confirm')"
          :disabled="!contact"
          @click="emit('delete', contact)"
        />

        <UButton
          color="primary"
          icon="i-heroicons-pencil-square"
          :label="$t('contacts.detail.edit')"
          :disabled="!contact"
          @click="emit('edit', contact)"
        />
      </div>
    </template>
  </USlideover>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
/**
 * Everything known about one person, in a panel beside the list.
 *
 * A slideover rather than a route: the list is the thing people are working
 * through, and pushing a full page per contact means losing scroll position,
 * filters and selection every time somebody checks an address.
 */
import { computed } from 'vue'
import { useContact } from '~/composables/query/useContacts'
import ContactAvatar from '~/components/contacts/ContactAvatar.vue'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  contactId: { type: [Number, String], default: null },
  workspaceId: { type: [Number, String], default: null },
})

const emit = defineEmits(['update:modelValue', 'edit', 'delete'])

const { t, te } = useI18n()
const { isRtl } = useAppDirection()
const alert = useAlert()

const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
})

const workspaceId = computed(() => props.workspaceId)
const contactId = computed(() => (props.modelValue ? props.contactId : null))

const { query, contact, activity } = useContact(workspaceId, contactId)

const isLoading = computed(() => query.isLoading.value)
const hasUsablePhone = computed(() => query.data.value?.has_usable_phone ?? true)

const contactRows = computed(() => {
  if (!contact.value) return []

  const rows = [
    {
      key: 'email',
      icon: 'i-heroicons-envelope',
      value: contact.value.email,
      copiedLabel: t('contacts.detail.email_copied'),
    },
  ]

  if (contact.value.phone) {
    rows.push({
      key: 'phone',
      icon: 'i-heroicons-device-phone-mobile',
      value: contact.value.phone,
      copiedLabel: t('contacts.detail.phone_copied'),
    })
  }

  return rows
})

// A row that looks pressable and does nothing when pressed is worse than one
// that says why. `navigator.clipboard` is absent over plain HTTP and in a few
// embedded browsers, and the silent return left exactly that.
const copy = (value, message) => {
  if (!navigator.clipboard?.writeText) {
    alert.error(t('contacts.detail.copy_unavailable'))

    return
  }

  navigator.clipboard
    .writeText(value)
    .then(() => alert.success(message))
    .catch(() => alert.error(t('contacts.detail.copy_failed')))
}

const STATUS_ICONS = {
  completed: 'i-heroicons-check-circle',
  declined: 'i-heroicons-x-circle',
  bounced: 'i-heroicons-exclamation-triangle',
  expired: 'i-heroicons-clock',
  changes_requested: 'i-heroicons-arrow-uturn-left',
  viewed: 'i-heroicons-eye',
  notified: 'i-heroicons-paper-airplane',
}

const STATUS_TONES = {
  completed: 'text-emerald-500',
  declined: 'text-red-500',
  bounced: 'text-red-500',
  expired: 'text-amber-500',
  changes_requested: 'text-amber-500',
}

const statusIcon = (status) => STATUS_ICONS[status] ?? 'i-heroicons-clock'
const statusTone = (status) => STATUS_TONES[status] ?? 'text-ink-400'

// Every status the participant model defines has a translation, but the model
// is free to grow one more without this file noticing. Falling back to the raw
// status beats rendering `contacts.detail.status.whatever` at the user.
const statusLabel = (status) => {
  const key = `contacts.detail.status.${status}`

  return te(key) ? t(key) : status
}

const formatDate = (value) => {
  if (!value) return ''

  return formatDateTime(value, isRtl.value ? 'he-IL' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}
</script>
