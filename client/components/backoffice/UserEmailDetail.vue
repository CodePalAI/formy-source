<template>
  <div
    class="space-y-3"
    data-testid="user-email-panel"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-sm text-neutral-500">
        {{ summary }}
      </p>
      <UButton
        :to="`/admin/emails?user_id=${userId}&view=journey`"
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-heroicons-arrow-top-right-on-square"
      >
        {{ t('admin.backoffice.users.email_open_log') }}
      </UButton>
    </div>

    <!--
      The counters come with the row, so they are correct before the request
      lands and stay correct if it fails. An operator who opened this panel to
      ask "have we already written to them" gets the answer either way.
    -->
    <dl class="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-neutral-200 p-3 text-sm dark:border-neutral-800 sm:grid-cols-4">
      <div>
        <dt class="text-xs text-neutral-500">
          {{ t('admin.backoffice.users.email_sent_total') }}
        </dt>
        <dd
          class="font-mono text-neutral-800 dark:text-neutral-100"
          dir="ltr"
        >
          {{ formatNumber(engagement.sent) }}
        </dd>
      </div>
      <div>
        <dt class="flex items-center gap-1 text-xs text-neutral-500">
          {{ t('admin.backoffice.users.email_opened_total') }}
          <UIcon
            name="i-heroicons-information-circle"
            class="size-3.5 shrink-0"
            :title="t('admin.backoffice.users.email_opens_caveat')"
          />
        </dt>
        <dd
          class="font-mono text-neutral-800 dark:text-neutral-100"
          dir="ltr"
        >
          {{ formatNumber(engagement.opened) }}
        </dd>
      </div>
      <div>
        <dt class="text-xs text-neutral-500">
          {{ t('admin.backoffice.users.email_last_sent') }}
        </dt>
        <dd class="text-neutral-800 dark:text-neutral-100">
          <BackofficeTimeAgo
            :value="engagement.last_sent_at"
            :empty-text="t('admin.backoffice.users.detail_none')"
          />
        </dd>
      </div>
      <div>
        <dt class="text-xs text-neutral-500">
          {{ t('admin.backoffice.users.email_last_opened') }}
        </dt>
        <dd class="text-neutral-800 dark:text-neutral-100">
          <BackofficeTimeAgo
            :value="engagement.last_opened_at"
            :empty-text="t('admin.backoffice.users.detail_none')"
          />
        </dd>
      </div>
    </dl>

    <!--
      Opens are reported as opens and never as "read". Apple's Mail Privacy
      Protection fetches tracking images for recipients who never looked, which
      inflates the figure by an amount nobody can measure. An operator deciding
      whether to contact somebody again needs to know that before treating a
      zero as disinterest.
    -->
    <p class="text-xs text-neutral-400">
      {{ t('admin.backoffice.users.email_opens_caveat') }}
    </p>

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
      v-else-if="!messages.length"
      class="rounded-lg border border-dashed border-neutral-200 p-6 text-center text-sm text-neutral-500 dark:border-neutral-800"
    >
      {{ t('admin.backoffice.users.email_empty') }}
    </p>

    <ul
      v-else
      class="divide-y divide-neutral-100 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800"
    >
      <li
        v-for="message in messages"
        :key="message.uuid"
        class="flex items-center gap-3 p-3"
      >
        <div class="min-w-0 flex-1">
          <NuxtLink
            :to="`/admin/emails?user_id=${userId}&message=${message.uuid}`"
            class="block truncate text-sm font-medium text-primary-600 dark:text-primary-400 hover:underline"
            dir="auto"
          >
            {{ message.subject || message.template_key || t('admin.backoffice.users.email_no_subject') }}
          </NuxtLink>
          <div class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-500">
            <span
              v-if="message.template_key"
              class="max-w-48 truncate font-mono"
              dir="ltr"
            >{{ message.template_key }}</span>
            <span
              v-if="message.template_key"
              aria-hidden="true"
            >·</span>
            <BackofficeTimeAgo :value="message.created_at" />
          </div>
        </div>

        <div class="flex shrink-0 items-center gap-3 text-xs">
          <span
            v-if="message.first_opened_at"
            class="flex items-center gap-1 text-neutral-500"
            :title="t('admin.backoffice.users.email_opened_total')"
          >
            <UIcon
              name="i-heroicons-envelope-open"
              class="size-3.5"
              aria-hidden="true"
            />
            <span class="font-mono">{{ formatNumber(message.open_count) }}</span>
          </span>
          <UBadge
            :color="emailStatusColor(message.status)"
            variant="subtle"
            size="sm"
          >
            {{ t(`admin.backoffice.emails.status_${message.status}`, message.status) }}
          </UBadge>
        </div>
      </li>
    </ul>

    <p
      v-if="truncated"
      class="text-xs text-neutral-400"
    >
      {{ t('admin.backoffice.users.email_truncated', { count: formatNumber(total), shown: formatNumber(messages.length) }) }}
    </p>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useBackofficeEmails } from '~/composables/query/useBackoffice.js'
import { emailStatusColor } from '~/lib/backoffice/emails.js'

/**
 * Everything the app has sent one person, opened on demand from the detail
 * panel.
 *
 * Reuses the email log endpoint rather than adding a per-user one: the ledger
 * already records every outgoing message against `user_id`, already filters on
 * it, and already knows how to describe a row. A second path would be a second
 * definition of "what we sent them", and the two would drift.
 *
 * Scoped by `user_id`, not by address. People change their email, and the
 * history of what we sent belongs to the account rather than to whichever
 * mailbox was on file at the time.
 */
const props = defineProps({
  userId: {
    type: [Number, String],
    required: true,
  },
  // The counters the row already carried. Rendered immediately so the panel
  // does not open on an empty state for an account the table just said we had
  // emailed nine times.
  engagement: {
    type: Object,
    default: () => ({ sent: 0, opened: 0, last_sent_at: null, last_opened_at: null }),
  },
  enabled: {
    type: Boolean,
    default: true,
  },
})

const { t } = useI18n()

const PER_PAGE = 25

/**
 * The log always applies a window and defaults to 30 days, so the panel asks
 * for the widest one it offers. Without this the counters and the list would
 * contradict each other for exactly the people this panel exists to serve: a
 * dormant account we wrote to during onboarding months ago would read "5 sent"
 * above an empty list.
 *
 * A year is the log's ceiling, chosen there because the ledger prunes at 400
 * days. Anything older is gone from the ledger too, so this is the whole of
 * what can still be shown rather than an arbitrary cut.
 */
const WINDOW_DAYS = 365

const params = computed(() => ({
  user_id: props.userId,
  days: WINDOW_DAYS,
  sort: 'newest',
  per_page: PER_PAGE,
}))

const { data, isLoading, isFetching, error, refetch } = useBackofficeEmails(params, {
  enabled: computed(() => Boolean(props.enabled && props.userId)),
})

const messages = computed(() => data.value?.data || [])
const total = computed(() => data.value?.meta?.total ?? messages.value.length)
const truncated = computed(() => total.value > messages.value.length)

const summary = computed(() => {
  const count = data.value ? total.value : (props.engagement?.sent ?? 0)
  return t('admin.backoffice.users.email_summary', { count: formatNumber(count) }, count)
})

const NUMBER_FORMAT = new Intl.NumberFormat('he-IL')

function formatNumber(value) {
  return NUMBER_FORMAT.format(Number(value) || 0)
}
</script>
