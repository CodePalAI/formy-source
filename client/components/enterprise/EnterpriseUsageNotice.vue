<template>
  <div
    v-if="visible.length"
    class="space-y-3"
    :class="spaced ? 'mb-6' : ''"
    data-testid="enterprise-usage-notices"
  >
    <section
      v-for="notice in visible"
      :key="notice.key"
      class="rounded-xl border px-4 py-3.5 sm:px-5"
      :class="notice.tone === 'error'
        ? 'border-red-200 bg-red-50/80'
        : 'border-amber-200 bg-amber-50/70'"
      :role="notice.tone === 'error' ? 'alert' : 'status'"
      :data-testid="`enterprise-notice-${notice.key}`"
    >
      <div class="flex items-start gap-3">
        <span
          class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg"
          :class="notice.tone === 'error' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'"
          aria-hidden="true"
        >
          <UIcon
            :name="iconFor(notice)"
            class="h-5 w-5"
          />
        </span>
        <div class="min-w-0 flex-1">
          <h2
            class="text-sm font-semibold"
            :class="notice.tone === 'error' ? 'text-red-950' : 'text-amber-950'"
          >
            {{ copy(notice).title }}
          </h2>
          <p
            class="mt-0.5 max-w-[75ch] text-sm leading-6"
            :class="notice.tone === 'error' ? 'text-red-900' : 'text-amber-900'"
          >
            {{ copy(notice).body }}
          </p>
          <UButton
            class="mt-1.5 -ms-2"
            size="xs"
            variant="link"
            :color="notice.tone === 'error' ? 'error' : 'warning'"
            :label="t('enterprise.notice.details')"
            data-testid="enterprise-notice-details"
            @click="openDetails"
          />
        </div>
        <UButton
          v-if="notice.dismissible"
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-heroicons-x-mark"
          :aria-label="t('enterprise.notice.dismiss')"
          :data-testid="`enterprise-notice-dismiss-${notice.key}`"
          @click="dismiss(notice)"
        />
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useEnterpriseUsage } from '~/composables/query/useEnterpriseUsage'
import { enterpriseNotices, noticeStorageKey } from '~/lib/enterprise/notices'
import { contractLastDay, number, percent } from '~/lib/backoffice/enterprise.js'
import { readStorageItem, writeStorageItem } from '~/lib/browser/safe-storage'

/**
 * What the members of an organisation's workspace need to know about its
 * contract, said where they work: the pooled AI quota nearing its end or
 * paused, the SMS/WhatsApp cap reached, and the term ending.
 *
 * Each notice says that everything else keeps working, because a member who
 * sees "AI paused" with nothing else assumes the product stopped.
 */
const props = defineProps({
  workspace: {
    type: Object,
    default: null,
  },
  /** Which subjects this surface speaks about: contract, ai, messages. */
  subjects: {
    type: Array,
    default: () => ['contract', 'ai', 'messages'],
  },
  spaced: {
    type: Boolean,
    default: false,
  },
})

const { t, locale } = useI18n()
const usageQuery = useEnterpriseUsage(() => props.workspace)
const usage = computed(() => usageQuery.data.value ?? null)

// Hidden in this page's life; storage remembers it past that but is not
// reactive, so the list reads both.
const dismissed = ref(new Set())

function isDismissed(notice) {
  const key = noticeStorageKey(usage.value, notice)
  return dismissed.value.has(key) || readStorageItem('local', key) === '1'
}

const visible = computed(() => {
  if (!import.meta.client) return []
  return enterpriseNotices(usage.value, { subjects: props.subjects })
    .filter(notice => !notice.dismissible || !isDismissed(notice))
})

function dismiss(notice) {
  const key = noticeStorageKey(usage.value, notice)
  writeStorageItem('local', key, '1')
  dismissed.value = new Set([...dismissed.value, key])
}

function openDetails() {
  useAppModals().openWorkspaceSettings('enterprise-usage')
}

function iconFor(notice) {
  if (notice.subject === 'contract') return 'i-heroicons-calendar-days'
  if (notice.subject === 'messages') return 'i-heroicons-chat-bubble-left-right'
  return notice.tone === 'error' ? 'i-heroicons-pause-circle' : 'i-heroicons-sparkles'
}

function fmt(value) {
  return number(value, locale.value)
}

function day(value) {
  return contractLastDay(value, locale.value)
}

function copy(notice) {
  const value = usage.value ?? {}
  const contract = value.contract ?? {}
  const ai = value.ai ?? {}
  const messages = value.messages ?? {}
  const customer = value.customer?.name ?? ''

  switch (notice.key) {
    case 'export_only':
      return {
        title: t('enterprise.notice.ended_title', { customer }),
        body: t('enterprise.notice.export_body', { date: day(contract.export_ends_at) }),
      }
    case 'grace':
      return {
        title: t('enterprise.notice.ended_title', { customer }),
        body: t('enterprise.notice.grace_body', { date: day(contract.grace_ends_at) }),
      }
    case 'ai_paused_manually':
      return {
        title: t('enterprise.notice.ai_paused_manually_title'),
        body: t('enterprise.notice.ai_paused_manually_body'),
      }
    case 'ai_paused':
      return {
        title: t('enterprise.notice.ai_paused_title'),
        body: t('enterprise.notice.ai_paused_body', { limit: fmt(ai.limit) }),
      }
    case 'ai_full':
      return {
        title: t('enterprise.notice.ai_full_title'),
        body: t('enterprise.notice.ai_full_body', { used: fmt(ai.used), limit: fmt(ai.limit) }),
      }
    case 'ai_warn': {
      const params = {
        remaining: fmt(ai.remaining),
        limit: fmt(ai.limit),
        date: day(ai.period_end ?? contract.period_end),
      }
      return {
        title: t('enterprise.notice.ai_warn_title', { percent: percent(Math.floor(Number(ai.percent) || 0), locale.value) }),
        // What happens at the end depends on the contract: pause, or carry on.
        body: ai.overage_policy === 'allow'
          ? t('enterprise.notice.ai_warn_body_allow', params)
          : t('enterprise.notice.ai_warn_body', params),
      }
    }
    case 'messages_full':
      return {
        title: t('enterprise.notice.messages_full_title'),
        body: t('enterprise.notice.messages_full_body', { used: fmt(messages.used), limit: fmt(messages.limit) }),
      }
    case 'messages_warn':
      return {
        title: t('enterprise.notice.messages_warn_title', { percent: percent(Math.floor(Number(messages.percent) || 0), locale.value) }),
        body: t('enterprise.notice.messages_warn_body', {
          remaining: fmt(messages.remaining),
          limit: fmt(messages.limit),
          date: day(messages.period_end ?? contract.period_end),
        }),
      }
    default:
      return { title: '', body: '' }
  }
}
</script>
