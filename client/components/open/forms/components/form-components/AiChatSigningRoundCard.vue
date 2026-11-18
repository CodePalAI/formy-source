<!--
  A signing round the assistant prepared, waiting for the owner.

  The round decides who receives every future response and who is asked to
  sign it, so it is never saved on the assistant's word. The card lists the
  round in the order it runs — the respondent first, then each step with what
  is asked of them and who they are — says who leaves the round, and asks.
  Only the owner's yes saves it, through the builder's own endpoint; the
  modal does that and tells the card how it went.
-->
<template>
  <div
    class="mt-2.5 rounded-xl border p-3"
    :class="round.status === 'pending' || round.status === 'saving'
      ? 'border-amber-300 bg-amber-50'
      : 'border-ink-200 bg-white'"
    data-testid="ai-chat-signing-round"
  >
    <p class="flex items-start gap-1.5 text-xs font-semibold leading-5" :class="open ? 'text-amber-900' : 'text-ink-700'">
      <UIcon name="i-heroicons-pencil-square" class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span data-testid="ai-chat-signing-round-title">{{ title }}</span>
    </p>

    <p v-if="!round.enabled && round.steps.length" class="mt-1 text-xs leading-5 text-ink-700">
      {{ t('editor.ai_chat.signing_round.body_off') }}
    </p>

    <ol
      v-if="round.steps.length"
      class="mt-2 space-y-0.5 text-xs leading-5 text-ink-800"
      :aria-label="t('editor.signing.chain_preview')"
      data-testid="ai-chat-signing-round-steps"
    >
      <li class="flex items-start gap-1.5 text-ink-500">
        <span class="w-4 shrink-0 text-end tabular-nums">·</span>
        <span>{{ t('editor.signing.respondent') }}</span>
      </li>
      <li
        v-for="(step, index) in round.steps"
        :key="`step-${index}`"
        class="flex items-start gap-1.5"
        data-testid="ai-chat-signing-round-step"
      >
        <span class="w-4 shrink-0 text-end tabular-nums text-ink-500">{{ index + 1 }}.</span>
        <span class="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <span class="font-medium">{{ actionLabel(step.display.action) }}</span>
          <span v-if="step.display.label" class="text-ink-600"> · {{ step.display.label }}</span>
          <span> — </span>
          <span dir="auto">{{ signingRecipientText(step.display, t) }}</span>
          <span v-if="step.display.optional" class="text-ink-600">&nbsp;{{ t('editor.signing.optional_suffix') }}</span>
          <span v-if="step.display.stamp" class="text-ink-600">&nbsp;{{ t('editor.signing.stamp_suffix') }}</span>
        </span>
      </li>
    </ol>

    <div
      v-if="round.removed.length"
      class="mt-2 text-xs leading-5 text-ink-700"
      data-testid="ai-chat-signing-round-removed"
    >
      <p class="font-medium">{{ t('editor.ai_chat.signing_round.removed', { count: round.removed.length }, round.removed.length) }}</p>
      <ul class="ps-5">
        <li v-for="(row, index) in round.removed" :key="`removed-${index}`" class="[overflow-wrap:anywhere]">
          {{ actionLabel(row.action) }} — <span dir="auto">{{ signingRecipientText(row, t) }}</span>
        </li>
      </ul>
    </div>

    <p
      v-if="open && round.enabled"
      class="mt-2 text-xs leading-5 text-ink-600"
      data-testid="ai-chat-signing-round-cost"
    >{{ t(round.metered ? 'editor.signing.cost_per_submission' : 'editor.signing.cost_none') }}</p>

    <div v-if="open" class="mt-3 flex flex-wrap items-center gap-2">
      <UButton
        color="primary"
        size="xs"
        :loading="round.status === 'saving'"
        :disabled="disabled || round.status === 'saving'"
        :label="t('editor.ai_chat.signing_round.confirm')"
        data-testid="ai-chat-signing-round-confirm"
        @click="emit('confirm')"
      />
      <UButton
        color="neutral"
        variant="outline"
        size="xs"
        :disabled="disabled || round.status === 'saving'"
        :label="t('editor.ai_chat.confirm.decline')"
        data-testid="ai-chat-signing-round-decline"
        @click="emit('decline')"
      />
    </div>

    <p
      v-if="round.error"
      class="mt-2 text-xs leading-5 text-amber-800"
      role="alert"
      data-testid="ai-chat-signing-round-error"
    >{{ round.error }}</p>

    <p
      v-if="!open"
      class="mt-2 flex items-start gap-1.5 text-xs font-medium leading-5 text-ink-600"
      role="status"
      data-testid="ai-chat-signing-round-status"
    >
      <UIcon :name="statusIcon" class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{{ statusText }}</span>
    </p>
  </div>
</template>

<script setup>
import { signingRecipientText } from '~/lib/forms/ai-chat-signing-round'

const props = defineProps({
  round: { type: Object, required: true },
  // Another turn is running; deciding now would race it.
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['confirm', 'decline'])

const { t } = useI18n()

const open = computed(() => ['pending', 'saving'].includes(props.round.status))

const title = computed(() => {
  if (!props.round.steps.length) return t('editor.ai_chat.signing_round.title_remove')
  return t(props.round.enabled ? 'editor.ai_chat.signing_round.title' : 'editor.ai_chat.signing_round.title_off')
})

function actionLabel(action) {
  return t(`editor.signing.action_${action}`)
}

const statusIcon = computed(() => ({
  applied: 'i-heroicons-check-circle',
  declined: 'i-heroicons-x-circle',
  failed: 'i-heroicons-exclamation-triangle',
}[props.round.status] || 'i-heroicons-clock'))

const statusText = computed(() => {
  switch (props.round.status) {
    case 'applied': return t('editor.ai_chat.signing_round.applied')
    case 'declined': return t('editor.ai_chat.confirm.declined')
    case 'failed': return t('editor.ai_chat.signing_round.failed')
    default: return t(props.round.restored ? 'editor.ai_chat.confirm.expired_restored' : 'editor.ai_chat.signing_round.expired')
  }
})
</script>
