<template>
  <UCard
    :ui="{ body: 'p-0 sm:p-0' }"
    data-testid="overview-activity"
  >
    <template #header>
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <h3 class="font-semibold text-neutral-900 dark:text-neutral-100">
            {{ t('admin.backoffice.overview.activity_title') }}
          </h3>
          <!--
            A quiet pulse dot rather than a spinner: this panel updates on a
            timer forever, and a control that spins every 30 seconds trains
            people to ignore movement on the page.
          -->
          <span
            class="relative flex size-2"
            :aria-label="t('admin.backoffice.overview.activity_live')"
          >
            <span class="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            <span class="relative inline-flex size-2 rounded-full bg-emerald-500" />
          </span>
        </div>
        <UButton
          to="/admin/audit"
          variant="link"
          color="primary"
          size="xs"
          trailing-icon="i-heroicons-arrow-small-left"
          class="-my-1"
        >
          {{ t('admin.backoffice.overview.activity_view_all') }}
        </UButton>
      </div>
    </template>

    <ul
      class="divide-y divide-neutral-100 dark:divide-neutral-800"
      aria-live="polite"
      :aria-label="t('admin.backoffice.overview.activity_title')"
    >
      <template v-if="loading">
        <li
          v-for="index in 3"
          :key="`activity-skeleton-${index}`"
          class="flex items-center gap-3 px-4 py-2.5"
        >
          <USkeleton class="size-4 shrink-0 rounded-full" />
          <USkeleton class="h-3 w-2/3" />
        </li>
      </template>

      <li
        v-else-if="!events.length"
        class="px-4 py-6 text-center text-sm text-neutral-500"
        data-testid="overview-activity-empty"
      >
        {{ t('admin.backoffice.overview.activity_empty') }}
      </li>

      <template v-else>
        <li
          v-for="event in events"
          :key="event.key"
          class="group"
        >
          <component
            :is="event.to ? NuxtLink : 'div'"
            :to="event.to || undefined"
            class="flex items-start gap-3 px-4 py-2.5 text-sm"
            :class="event.to ? 'transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-900' : ''"
          >
            <UIcon
              :name="event.icon"
              class="mt-0.5 size-4 shrink-0"
              :class="event.tone"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1">
              <span class="text-neutral-800 dark:text-neutral-200">{{ event.message }}</span>
              <span
                v-if="event.label"
                class="ms-1 truncate text-neutral-500"
                dir="auto"
              >— {{ event.label }}</span>
              <!--
                The owning account, on the lines where it is not already the
                subject. "A response came in on Expense report" leaves the
                operator one lookup away from knowing whose console to open.
              -->
              <span
                v-if="event.account"
                class="ms-1 truncate text-neutral-400 dark:text-neutral-400"
                dir="auto"
              >· {{ event.account }}</span>
            </span>
            <BackofficeTimeAgo
              :value="event.at"
              class="shrink-0 text-xs text-neutral-400"
            />
          </component>
        </li>
      </template>
    </ul>
  </UCard>
</template>

<script setup>
import { computed } from 'vue'
import { NuxtLink } from '#components'
import BackofficeTimeAgo from '~/components/backoffice/BackofficeTimeAgo.vue'
import { activityAccountName, isFormActivity } from '~/lib/backoffice/activity-events.js'

/**
 * The console's ticker: the handful of things that just happened, in order.
 *
 * The overview otherwise speaks entirely in aggregates, and an aggregate
 * cannot tell an operator that the platform is *alive right now* — a flat
 * sign-up count looks identical whether the last registration was a minute ago
 * or a fortnight ago. This is also the fastest possible confirmation that a
 * deploy did not break the signup or submission path.
 *
 * Events arrive from `/admin/activity-pulse`, the same cursor-based feed the
 * users console listens to, so the two cannot disagree about what happened.
 */

const props = defineProps({
  events: { type: Array, default: () => [] },
  limit: { type: Number, default: 8 },
  // True until the first poll has landed. Without it the panel spends its
  // first seconds asserting "no activity in the last hour", which is a claim
  // it has not checked yet — and the one on this page most likely to be wrong.
  loading: { type: Boolean, default: false },
})

const { t } = useI18n()

const PRESENTATION = {
  user_registered: {
    icon: 'i-heroicons-user-plus',
    tone: 'text-emerald-500',
    messageKey: 'admin.backoffice.overview.activity_user_registered',
  },
  email_verified: {
    icon: 'i-heroicons-check-badge',
    tone: 'text-sky-500',
    messageKey: 'admin.backoffice.overview.activity_email_verified',
  },
  form_created: {
    icon: 'i-heroicons-document-plus',
    tone: 'text-violet-500',
    messageKey: 'admin.backoffice.overview.activity_form_created',
  },
  submission_received: {
    icon: 'i-heroicons-inbox-arrow-down',
    tone: 'text-amber-500',
    messageKey: 'admin.backoffice.overview.activity_submission_received',
  },
}

/**
 * Newest first — the opposite of the wire order, which is oldest-first so the
 * users console can replay events as they happened. A glanceable list wants
 * the freshest line at the top.
 */
const events = computed(() => [...props.events]
  .sort((a, b) => String(b?.at || '').localeCompare(String(a?.at || '')))
  .slice(0, props.limit)
  .map((event) => {
    const presentation = PRESENTATION[event?.type] || {
      icon: 'i-heroicons-bolt',
      tone: 'text-neutral-400',
      messageKey: 'admin.backoffice.overview.activity_unknown',
    }

    return {
      key: event?.key || `${event?.type}:${event?.at}`,
      at: event?.at,
      icon: presentation.icon,
      tone: presentation.tone,
      message: t(presentation.messageKey),
      label: event?.label || '',
      // Only on form and response lines: on a sign-up the account *is* the
      // label, and repeating it would read as two different people.
      account: isFormActivity(event?.type) ? (activityAccountName(event) || '') : '',
      to: linkFor(event),
    }
  }))

/**
 * Every line that stands for a record links to it. The point of noticing an
 * event is usually to go and look at it.
 */
function linkFor(event) {
  if (event?.type === 'form_created' || event?.type === 'submission_received') {
    return event?.form_slug ? `/admin/forms/${event.form_slug}` : null
  }

  return event?.user_id ? `/admin/users?q=${encodeURIComponent(event.user_id)}` : null
}
</script>
