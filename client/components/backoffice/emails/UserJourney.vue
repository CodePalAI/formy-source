<template>
  <div class="flex flex-col gap-6">
    <div
      v-if="isLoading"
      class="flex justify-center py-12"
    >
      <UIcon
        name="i-heroicons-arrow-path"
        class="size-6 animate-spin text-neutral-400"
      />
    </div>

    <UAlert
      v-else-if="error"
      color="error"
      variant="subtle"
      icon="i-heroicons-exclamation-triangle"
      :title="t('admin.backoffice.user_journey.load_failed')"
    />

    <template v-else-if="journey">
      <!--
        Where they are, in one line, before anything else. Every other panel
        here is only meaningful relative to this.
      -->
      <div class="flex flex-col gap-3 rounded-lg border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-neutral-900/50">
        <div class="flex flex-wrap items-center gap-2">
          <UBadge
            :color="stageColor"
            variant="subtle"
            size="lg"
          >
            {{ t(`admin.backoffice.user_email.stage.${journey.state?.stage || 'unknown'}`) }}
          </UBadge>
          <UBadge
            v-if="journey.enrolment && !journey.enrolment.enrolled"
            color="neutral"
            variant="outline"
            icon="i-heroicons-no-symbol"
          >
            {{ t(`admin.backoffice.user_journey.enrolment.${journey.enrolment.status}`) }}
          </UBadge>
          <span class="text-xs text-neutral-500 dark:text-neutral-400">
            {{ journey.user?.email }}
          </span>
        </div>

        <dl class="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
          <div
            v-for="milestone in milestoneCells"
            :key="milestone.key"
            class="flex flex-col gap-1"
          >
            <dt class="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
              <UIcon
                :name="milestone.at ? 'i-heroicons-check-circle-solid' : 'i-heroicons-minus-circle'"
                class="size-3.5 shrink-0"
                :class="milestone.at ? 'text-emerald-500' : 'text-neutral-300 dark:text-neutral-600'"
                aria-hidden="true"
              />
              {{ t(`admin.backoffice.user_journey.milestone.${milestone.key}`) }}
            </dt>
            <dd
              class="text-sm"
              :class="milestone.at
                ? 'font-medium text-neutral-900 dark:text-neutral-100'
                : 'text-neutral-400 dark:text-neutral-400'"
            >
              <template v-if="milestone.at">
                <BackofficeTimeAgo :value="milestone.at" />
              </template>
              <template v-else>
                {{ t('admin.backoffice.user_journey.milestone_pending') }}
              </template>
            </dd>
          </div>
        </dl>
      </div>

      <!--
        What happens next, stated even when the answer is "nothing". An empty
        space here is the exact ambiguity this whole view exists to remove.
      -->
      <section class="flex flex-col gap-2">
        <h3 class="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
          {{ t('admin.backoffice.user_journey.next_title') }}
        </h3>

        <div class="flex flex-col gap-2 rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
          <p class="text-sm text-neutral-800 dark:text-neutral-200">
            {{ nextSentence }}
          </p>

          <div
            v-if="journey.next?.purpose"
            class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400"
          >
            <span v-if="journey.next.template_key">
              {{ t('admin.backoffice.user_journey.next_template', { key: journey.next.template_key }) }}
            </span>
            <span>
              {{ t('admin.backoffice.user_journey.remaining', { count: journey.next.remaining_allowance }) }}
            </span>
            <span v-if="journey.next.manual_hold_until">
              {{ t('admin.backoffice.user_journey.manual_hold') }}
              <BackofficeTimeAgo :value="journey.next.manual_hold_until" />
            </span>
          </div>
        </div>
      </section>

      <!-- The story itself. -->
      <section class="flex flex-col gap-3">
        <div class="flex items-center justify-between">
          <h3 class="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
            {{ t('admin.backoffice.user_journey.timeline_title') }}
          </h3>
          <UButton
            v-if="hasQuietEntries"
            size="xs"
            color="neutral"
            variant="ghost"
            :icon="showQuiet ? 'i-heroicons-eye-slash' : 'i-heroicons-eye'"
            @click="showQuiet = !showQuiet"
          >
            {{ showQuiet
              ? t('admin.backoffice.user_journey.hide_waits')
              : t('admin.backoffice.user_journey.show_waits', { count: quietCount }) }}
          </UButton>
        </div>

        <p
          v-if="journey.counts?.decision_history_available === false"
          class="rounded-md bg-neutral-50 px-3 py-2 text-xs text-neutral-500 dark:bg-neutral-900/60 dark:text-neutral-400"
        >
          {{ t('admin.backoffice.user_journey.no_decision_history') }}
        </p>

        <ol class="flex flex-col">
          <li
            v-for="entry in visibleTimeline"
            :key="entry.id"
            class="relative flex gap-3 pb-4 last:pb-0"
          >
            <!-- The rail. Drawn per-item so the last one stops at its own dot. -->
            <span
              class="absolute start-[7px] top-4 bottom-0 w-px bg-neutral-200 dark:bg-neutral-800"
              :class="{ hidden: entry.id === visibleTimeline[visibleTimeline.length - 1]?.id }"
              aria-hidden="true"
            />
            <span
              class="relative mt-1 flex size-4 shrink-0 items-center justify-center rounded-full ring-4 ring-white dark:ring-neutral-950"
              :class="dotClass(entry)"
            >
              <UIcon
                :name="entryIcon(entry)"
                class="size-2.5 text-white"
                aria-hidden="true"
              />
            </span>

            <div class="flex min-w-0 flex-1 flex-col gap-0.5">
              <div class="flex flex-wrap items-baseline gap-x-2">
                <p class="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                  {{ entryTitle(entry) }}
                </p>
                <BackofficeTimeAgo
                  :value="entry.occurred_at"
                  class="text-xs text-neutral-400 dark:text-neutral-400"
                />
              </div>

              <p
                v-if="entryDetail(entry)"
                class="text-xs text-neutral-600 dark:text-neutral-400"
              >
                {{ entryDetail(entry) }}
              </p>

              <div
                v-if="entry.kind === 'decision' && entry.repeat_count > 1"
                class="text-xs text-neutral-400 dark:text-neutral-400"
              >
                {{ t('admin.backoffice.user_journey.repeated', { count: entry.repeat_count }) }}
                <BackofficeTimeAgo
                  v-if="entry.last_occurred_at"
                  :value="entry.last_occurred_at"
                />
              </div>

              <button
                v-if="messageOf(entry)"
                type="button"
                class="mt-1 inline-flex w-fit items-center gap-1.5 rounded-md bg-neutral-50 px-2 py-1 text-xs text-neutral-700 transition hover:bg-neutral-100 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800"
                @click="emit('open-message', messageOf(entry).uuid)"
              >
                <UIcon
                  name="i-heroicons-envelope"
                  class="size-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span class="truncate">{{ messageOf(entry).subject }}</span>
                <UBadge
                  :color="emailStatusColor(messageOf(entry).status)"
                  variant="subtle"
                  size="xs"
                >
                  {{ statusLabel(messageOf(entry).status) }}
                </UBadge>
              </button>
            </div>
          </li>
        </ol>

        <p
          v-if="!visibleTimeline.length"
          class="py-6 text-center text-sm text-neutral-400 dark:text-neutral-400"
        >
          {{ t('admin.backoffice.user_journey.empty') }}
        </p>
      </section>
    </template>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { emailStatusColor } from '~/lib/backoffice/emails.js'
import { isQuietEntry } from '~/lib/backoffice/user-email.js'

/**
 * One person's whole email path, told in order.
 *
 * The design problem here is that the interesting entries are the ones where
 * nothing happened, and there are a lot of them. A run reconsidered every
 * minute for two hours is real history, but rendering it as 120 rows buries
 * the one send that matters underneath it.
 *
 * Two things keep it readable. The server collapses identical verdicts into a
 * single row with a count and a span. And waits — the ordinary "not due yet"
 * and "they are still typing" — are folded away behind a toggle by default,
 * because they are the answer to "why hasn't it sent" only when somebody is
 * asking that specific question.
 */
const props = defineProps({
  journey: { type: Object, default: null },
  isLoading: { type: Boolean, default: false },
  error: { type: [Object, String], default: null },
})

const emit = defineEmits(['open-message'])

const { t } = useI18n()

const showQuiet = ref(false)

const milestoneCells = computed(() => {
  const m = props.journey?.milestones || {}
  return [
    { key: 'registered', at: m.registered_at },
    { key: 'verified', at: m.verified_at },
    { key: 'first_form', at: m.first_form_at },
    { key: 'first_response', at: m.first_response_at },
  ]
})

const stageColor = computed(() => ({
  unverified: 'warning',
  no_form: 'warning',
  draft_form: 'info',
  published_no_responses: 'info',
  activated: 'success',
}[props.journey?.state?.stage] || 'neutral'))

/**
 * The next action as one sentence an operator can act on, rather than a
 * decision code they have to look up.
 */
const nextSentence = computed(() => {
  const next = props.journey?.next
  if (!next) return ''

  if (!next.purpose) return t('admin.backoffice.user_journey.next_none')

  if (next.decision === 'send') return t('admin.backoffice.user_journey.next_ready')

  const reason = reasonText(next.reason)

  return next.next_eligible_at
    ? t('admin.backoffice.user_journey.next_held_until', { reason })
    : t('admin.backoffice.user_journey.next_held', { reason })
})

const quietEntries = computed(() =>
  (props.journey?.timeline || []).filter(isQuietEntry),
)

const quietCount = computed(() => quietEntries.value.length)
const hasQuietEntries = computed(() => quietCount.value > 0)

const visibleTimeline = computed(() => {
  const timeline = props.journey?.timeline || []
  return showQuiet.value ? timeline : timeline.filter((entry) => !isQuietEntry(entry))
})

function messageOf(entry) {
  return entry.message || null
}

function entryIcon(entry) {
  if (entry.kind === 'milestone') return 'i-heroicons-flag'
  if (entry.kind === 'message') return 'i-heroicons-envelope'

  return {
    send: 'i-heroicons-paper-airplane',
    defer: 'i-heroicons-clock',
    skip: 'i-heroicons-forward',
    exit: 'i-heroicons-x-mark',
    attention: 'i-heroicons-exclamation-triangle',
  }[entry.decision] || 'i-heroicons-information-circle'
}

function dotClass(entry) {
  if (entry.kind === 'milestone') return 'bg-emerald-500'
  if (entry.kind === 'message') return 'bg-blue-500'

  return {
    send: 'bg-blue-500',
    defer: 'bg-neutral-400 dark:bg-neutral-600',
    skip: 'bg-neutral-400 dark:bg-neutral-600',
    exit: 'bg-neutral-400 dark:bg-neutral-600',
    // The only row that asks for a person. It is not allowed to look like
    // the greys around it.
    attention: 'bg-amber-500',
  }[entry.decision] || 'bg-neutral-400'
}

function entryTitle(entry) {
  if (entry.kind === 'milestone') {
    return t(`admin.backoffice.user_journey.milestone_event.${entry.milestone}`)
  }

  if (entry.kind === 'message') return entry.message?.subject || t('admin.backoffice.user_journey.message')

  if (entry.channel === 'manual') {
    return entry.decision === 'send'
      ? t('admin.backoffice.user_journey.manual_send')
      : t('admin.backoffice.user_journey.manual_action')
  }

  return t(`admin.backoffice.user_journey.decision.${entry.decision}`)
}

/**
 * A reason in words. The vocabulary is a closed set on the server, but it is
 * still a server string arriving on a screen: a reason the copy has not caught
 * up with is shown raw rather than as a dotted i18n path, which would tell an
 * operator nothing at the exact moment they came here for an answer.
 */
function reasonText(reason) {
  if (!reason) return ''
  const key = `admin.backoffice.user_email.reason.${reason}`
  const text = t(key)

  return text === key ? reason : text
}

function entryDetail(entry) {
  if (entry.kind === 'milestone') return entry.subject || ''
  if (entry.kind === 'message') return null

  const parts = []

  if (entry.reason) parts.push(reasonText(entry.reason))
  if (entry.actor?.name) parts.push(t('admin.backoffice.user_journey.by_actor', { name: entry.actor.name }))

  return parts.join(' · ')
}

const statusLabel = (status) =>
  t(`admin.backoffice.emails.status_${status}`, status)
</script>
