<template>
  <section
    v-if="loading || batches.length"
    class="space-y-3"
  >
    <div class="flex items-center justify-between gap-3">
      <h2 class="text-base font-semibold text-ink-900">
        {{ $t('bulk_send.history') }}
      </h2>
      <UBadge
        v-if="activeCount"
        color="info"
        variant="subtle"
        icon="i-heroicons-arrow-path"
        :label="$t('bulk_send.history_active', { count: activeCount }, activeCount)"
      />
    </div>

    <div
      v-if="loading"
      class="space-y-2"
      aria-busy="true"
    >
      <USkeleton
        v-for="n in 3"
        :key="n"
        class="h-20 w-full rounded-xl"
      />
    </div>

    <ul
      v-else
      class="divide-y divide-ink-100 overflow-hidden rounded-xl border border-ink-200 bg-white"
      data-testid="bulk-history"
    >
      <li
        v-for="batch in batches"
        :key="batch.id"
      >
        <article class="p-4">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <!--
              A basis wide enough that the row breaks rather than crushing the
              name: on a phone a batch with a retry and a reminder button had
              its title squeezed to two letters.
            -->
            <button
              type="button"
              class="min-w-0 flex-1 basis-48 text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              :data-testid="`bulk-open-${batch.id}`"
              @click="emit('open', batch)"
            >
              <span class="flex items-center gap-2">
                <span class="truncate text-sm font-medium text-ink-900">
                  {{ batch.name || batch.form?.title || $t('bulk_send.untitled') }}
                </span>
                <UBadge
                  :color="statusColor(batch.status)"
                  variant="subtle"
                  size="sm"
                  :label="$t(`bulk_send.status.${batch.status}`)"
                />
              </span>
              <span class="mt-0.5 block truncate text-xs text-ink-500">
                <!--
                  Only when it is not already the heading. An unnamed batch
                  falls back to the form's title above, and repeating it here
                  reads as a stutter rather than as detail.
                -->
                <span v-if="batch.name && batch.form?.title">{{ batch.form.title }} · </span>
                <span v-if="batch.created_at">{{ formatDate(batch.created_at) }}</span>
              </span>
            </button>

            <div class="flex shrink-0 items-center gap-1">
              <!--
                A batch that finished with failures is not finished from the
                owner's point of view: some of their people never got the
                document. Retry chases exactly those — everyone already
                delivered to is left alone, so nobody is sent it twice.
              -->
              <UButton
                v-if="isActionable(batch)"
                color="neutral"
                variant="subtle"
                size="xs"
                icon="i-heroicons-arrow-path"
                :loading="retryingId === batch.id"
                :disabled="busy"
                :data-testid="`bulk-retry-${batch.id}`"
                @click="emit('retry', batch)"
              >
                {{ retryLabel(batch) }}
                <ProTag v-if="planLocked" feature="bulk_send" :allowed="false" :interactive="false" />
              </UButton>
              <!--
                A fill batch is not finished when the invitations go out; it is
                finished when people answer. Chasing the ones who have not is
                the whole of the follow-up, and the server refuses to mail the
                same person twice inside the minimum interval.
              -->
              <UButton
                v-if="canRemind(batch)"
                color="neutral"
                variant="subtle"
                size="xs"
                icon="i-heroicons-bell-alert"
                :loading="reminding"
                :disabled="busy || reminding"
                :data-testid="`bulk-remind-${batch.id}`"
                @click="emit('remind', batch)"
              >
                {{ $t('bulk_send.remind') }}
                <ProTag v-if="planLocked" feature="bulk_send" :allowed="false" :interactive="false" />
              </UButton>
              <UButton
                color="neutral"
                variant="ghost"
                size="xs"
                icon="i-heroicons-arrow-top-right-on-square"
                :aria-label="$t('bulk_send.detail.open_aria', { name: batch.name || batch.form?.title || $t('bulk_send.untitled') })"
                @click="emit('open', batch)"
              />
            </div>
          </div>

          <!--
            A send runs inside the request that started it, so a batch left on
            screen is genuinely moving. The bar is the only thing that says so
            without the owner reloading to find out.
          -->
          <div class="mt-3">
            <div
              class="flex h-1.5 w-full overflow-hidden rounded-full bg-ink-100"
              role="img"
              :aria-label="progressAria(batch)"
            >
              <div
                class="h-full bg-brand-500 t-default"
                :style="{ width: `${percent(batch, batch.sent_count)}%` }"
              />
              <div
                class="h-full bg-red-500 t-default"
                :style="{ width: `${percent(batch, batch.failed_count)}%` }"
              />
            </div>

            <p class="mt-1.5 text-xs text-ink-500">
              {{ $t('bulk_send.sent_summary', {
                sent: batch.sent_count,
                total: batch.total_recipients,
              }, batch.sent_count) }}
              <!--
                For a fill batch the delivered count answers a question nobody
                asked. "How many replied" is the one the owner came back for.
              -->
              <span
                v-if="isFill(batch)"
                class="text-ink-700"
              >
                · {{ $t('bulk_send.answered_count', {
                  count: batch.completed_count ?? 0,
                }, batch.completed_count ?? 0) }}
              </span>
              <span
                v-if="batch.failed_count"
                class="text-red-600"
              >
                · {{ $t('bulk_send.failed_count', { count: batch.failed_count }, batch.failed_count) }}
              </span>
              <!--
                Kept apart from failures: these never went out, by the row
                check's decision before sending, and retrying cannot help.
              -->
              <span
                v-if="batch.skipped_count"
                class="text-ink-700"
                data-testid="bulk-history-not-sent"
              >
                · {{ $t('bulk_send.history_not_sent', { count: batch.skipped_count }, batch.skipped_count) }}
              </span>
            </p>

            <!--
              A stopped progress bar with no explanation reads as a bug. This
              is the one status whose cause is entirely outside the owner's
              form, their plan and their list, so it has to be said in words.
            -->
            <p
              v-if="batch.status === 'paused'"
              class="mt-1.5 flex items-start gap-1.5 text-xs text-amber-700"
            >
              <UIcon
                name="i-heroicons-pause-circle"
                class="mt-0.5 size-3.5 shrink-0"
              />
              <span>{{ $t('bulk_send.paused_hint') }}</span>
            </p>
          </div>
        </article>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
/**
 * What has already gone out.
 *
 * Kept on the same screen as the composer because the most common reason to
 * open bulk send at all is not to start a batch — it is to find out what
 * happened to the last one.
 */
import { computed } from 'vue'
import ProTag from '~/components/app/ProTag.vue'

const props = defineProps({
  batches: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  retryingId: { type: [Number, String], default: null },
  reminding: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  planLocked: { type: Boolean, default: false },
})

const emit = defineEmits(['open', 'retry', 'remind'])

const isFill = (batch) => batch.mode === 'fill'

// Only where there is somebody left to chase. Offering it on a batch everyone
// has already answered invites a round of mail to nobody.
const canRemind = (batch) =>
  isFill(batch)
  && batch.sent_count > 0
  && (batch.completed_count ?? 0) < batch.total_recipients

const { t, locale } = useI18n()

const activeCount = computed(
  () => props.batches.filter((batch) => ['queued', 'sending'].includes(batch.status)).length,
)

const percent = (batch, value) => {
  const total = batch.total_recipients || 0

  return total > 0 ? Math.min(100, Math.round(((value || 0) / total) * 100)) : 0
}

const progressAria = (batch) =>
  t('bulk_send.sent_summary', {
    sent: batch.sent_count,
    total: batch.total_recipients,
  }, batch.sent_count)

const isActionable = (batch) =>
  batch.failed_count > 0
  || batch.status === 'paused'
  || ((batch.status === 'draft' || batch.status === 'failed') && batch.total_recipients > 0)

// A paused batch is the odd one out: nothing failed and nothing is left in
// draft, there is simply more to send than the hour allowed. "Retry" would
// suggest something went wrong and "send" would suggest starting over.
const retryLabel = (batch) => {
  if (batch.status === 'paused') return t('bulk_send.resume')

  return batch.failed_count > 0 ? t('bulk_send.retry') : t('bulk_send.send_draft')
}

const statusColor = (status) =>
  ({
    completed: 'success',
    sending: 'info',
    queued: 'info',
    // Waiting on a clock rather than on capacity, so it reads as pending work
    // like `queued` rather than as the grey of a draft nobody has released.
    scheduled: 'info',
    paused: 'warning',
    failed: 'error',
    cancelled: 'neutral',
  })[status] ?? 'neutral'

const formatDate = (value) => {
  if (!value) return ''

  return formatDateTime(value, locale.value, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}
</script>
