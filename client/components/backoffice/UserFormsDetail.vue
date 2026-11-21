<template>
  <div
    class="space-y-3"
    data-testid="user-forms-panel"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-sm text-neutral-500">
        {{ summary }}
      </p>
      <UButton
        :to="`/admin/forms?creator=${userId}&state=all`"
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-heroicons-arrow-top-right-on-square"
      >
        {{ t('admin.backoffice.users.forms_open_tab') }}
      </UButton>
    </div>

    <div
      v-if="isLoading"
      class="space-y-2"
    >
      <USkeleton
        v-for="index in 4"
        :key="index"
        class="h-12 rounded"
      />
    </div>

    <div
      v-else-if="error"
      class="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm dark:border-rose-900 dark:bg-rose-950/30"
      role="alert"
    >
      <p class="text-rose-800 dark:text-rose-200">
        {{ t('admin.backoffice.list.error_description') }}
      </p>
      <UButton
        class="mt-2"
        size="xs"
        color="error"
        variant="soft"
        icon="i-heroicons-arrow-path"
        :loading="isFetching"
        @click="refetch"
      >
        {{ t('admin.backoffice.list.retry') }}
      </UButton>
    </div>

    <p
      v-else-if="!forms.length"
      class="rounded-lg border border-dashed border-neutral-200 p-6 text-center text-sm text-neutral-500 dark:border-neutral-800"
    >
      {{ t('admin.backoffice.users.forms_empty') }}
    </p>

    <ul
      v-else
      class="divide-y divide-neutral-100 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800"
    >
      <li
        v-for="form in forms"
        :key="form.id"
        class="flex items-center gap-3 p-3"
      >
        <div class="min-w-0 flex-1">
          <NuxtLink
            :to="`/admin/forms/${form.slug}`"
            class="block truncate text-sm font-medium text-primary-600 dark:text-primary-400 hover:underline"
            dir="auto"
          >
            {{ formTitle(form) }}
          </NuxtLink>
          <div class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-500">
            <span
              v-if="form.workspace?.name"
              class="max-w-40 truncate"
              dir="auto"
            >{{ form.workspace.name }}</span>
            <span
              v-if="form.workspace?.name"
              aria-hidden="true"
            >·</span>
            <BackofficeTimeAgo :value="form.created_at" />
          </div>
        </div>

        <div class="flex shrink-0 items-center gap-3 text-xs">
          <span
            class="flex items-center gap-1 text-neutral-500"
            :title="t('admin.backoffice.forms.col_submissions')"
          >
            <UIcon
              name="i-heroicons-inbox-arrow-down"
              class="size-3.5"
              aria-hidden="true"
            />
            <span class="font-mono">{{ formatNumber(form.submissions_count) }}</span>
          </span>
          <span
            class="hidden items-center gap-1 text-neutral-500 sm:flex"
            :title="t('admin.backoffice.forms.col_views')"
          >
            <UIcon
              name="i-heroicons-eye"
              class="size-3.5"
              aria-hidden="true"
            />
            <span class="font-mono">{{ formatNumber(form.views_count) }}</span>
          </span>
          <UBadge
            :color="statusColor(form)"
            variant="subtle"
            size="sm"
          >
            {{ statusLabel(form) }}
          </UBadge>
        </div>
      </li>
    </ul>

    <p
      v-if="truncated"
      class="text-xs text-neutral-400"
    >
      {{ t('admin.backoffice.users.forms_truncated', { count: formatNumber(total), shown: formatNumber(forms.length) }) }}
    </p>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useBackofficeForms } from '~/composables/query/useBackoffice.js'
import { formEffectiveState, formStatusColor, formStatusLabel } from '~/lib/backoffice/forms.js'

/**
 * Every form a user has authored, fetched on demand when the operator opens
 * the forms tab of the detail panel.
 *
 * Scoped by `creator_id` rather than by searching the list for their email:
 * the free-text search also matches form titles and workspace names, so an
 * address that happens to appear in a title would pull in forms this person
 * never touched — and an account whose email has since changed would return
 * nothing at all.
 */
const props = defineProps({
  userId: {
    type: [Number, String],
    required: true,
  },
  // The count the row already displayed. Used only to phrase the summary
  // before the request lands, so the panel does not open on an empty state
  // for a user the table just said owns twelve forms.
  expectedCount: {
    type: Number,
    default: null,
  },
  enabled: {
    type: Boolean,
    default: true,
  },
})

const { t } = useI18n()

const PER_PAGE = 100

const params = computed(() => ({
  creator_id: props.userId,
  // Trashed forms included: "where did my form go" is one of the most common
  // reasons an operator opens this panel at all.
  state: 'all',
  sort: 'newest',
  per_page: PER_PAGE,
}))

const { data, isLoading, isFetching, error, refetch } = useBackofficeForms(params, {
  enabled: computed(() => Boolean(props.enabled && props.userId)),
})

const forms = computed(() => data.value?.data || [])
const total = computed(() => data.value?.meta?.total ?? forms.value.length)
const truncated = computed(() => total.value > forms.value.length)

const summary = computed(() => {
  const count = data.value ? total.value : (props.expectedCount ?? 0)
  // The plural form is chosen by the raw number; the formatted one is what
  // the message interpolates.
  return t('admin.backoffice.users.forms_summary', { count: formatNumber(count) }, count)
})

// Module-level: the users table renders this once per counter per row, and a
// fresh `Intl.NumberFormat` for each of those is the expensive half.
const NUMBER_FORMAT = new Intl.NumberFormat('he-IL')

function formatNumber(value) {
  return NUMBER_FORMAT.format(Number(value) || 0)
}

function formTitle(form) {
  const title = typeof form?.title === 'string' ? form.title.trim() : form?.title
  return title || t('admin.backoffice.forms.untitled')
}

function statusColor(form) {
  return formStatusColor(formEffectiveState(form))
}

function statusLabel(form) {
  return formStatusLabel(t, formEffectiveState(form))
}
</script>
