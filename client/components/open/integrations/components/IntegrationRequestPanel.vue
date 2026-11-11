<template>
  <div
    ref="panelRoot"
    class="rounded-xl border border-dashed border-ink-200 bg-ink-50/60 transition-colors duration-200"
    :class="{ 'border-solid border-brand-200 bg-brand-50/70': !isCollapsed }"
    data-testid="integration-request-panel"
  >
    <!-- Collapsed: a standing offer, not a dead end. Deliberately the last
         thing in the catalogue so it reads as "and if none of these fit…". -->
    <div
      v-if="state === 'idle'"
      class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div class="flex items-start gap-3">
        <span class="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-brand-600 ring-1 ring-inset ring-ink-200">
          <UIcon
            name="i-heroicons-sparkles"
            class="h-5 w-5"
          />
        </span>
        <div>
          <p class="text-sm font-semibold text-ink-900">
            {{ t('integrations.catalog.request.prompt_title') }}
          </p>
          <p class="mt-0.5 text-sm text-ink-500">
            {{ t('integrations.catalog.request.prompt_description') }}
          </p>
        </div>
      </div>
      <UButton
        color="primary"
        variant="soft"
        icon="i-heroicons-plus-circle"
        class="shrink-0 self-start sm:self-auto"
        :label="t('integrations.catalog.request.open_button')"
        data-testid="integration-request-open"
        @click="open()"
      />
    </div>

    <!-- Expanded: two fields, one of them optional. Everything else we need
         (who is asking, where to answer) already exists on the session, so
         asking for it again would only be friction. -->
    <form
      v-else-if="state === 'form'"
      class="flex flex-col gap-4 p-4"
      @submit.prevent="submit"
    >
      <div class="flex items-start justify-between gap-3">
        <div>
          <p class="text-sm font-semibold text-ink-900">
            {{ t('integrations.catalog.request.form_title') }}
          </p>
          <p class="mt-0.5 text-sm text-ink-500">
            {{ t('integrations.catalog.request.form_description') }}
          </p>
        </div>
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-heroicons-x-mark"
          :aria-label="t('integrations.catalog.request.cancel')"
          @click="cancel"
        />
      </div>

      <UFormField
        :label="t('integrations.catalog.request.tool_label')"
        required
      >
        <UInput
          ref="toolInput"
          v-model="tool"
          :dir="fieldDir(tool)"
          size="lg"
          class="w-full"
          maxlength="120"
          :placeholder="t('integrations.catalog.request.tool_placeholder')"
          data-testid="integration-request-tool"
        />
      </UFormField>

      <UFormField
        :label="t('integrations.catalog.request.details_label')"
        :hint="t('integrations.catalog.request.optional')"
      >
        <UTextarea
          v-model="details"
          :dir="fieldDir(details)"
          :rows="3"
          class="w-full"
          maxlength="2000"
          :placeholder="t('integrations.catalog.request.details_placeholder')"
          data-testid="integration-request-details"
        />
      </UFormField>

      <p
        v-if="errorMessage"
        class="flex items-center gap-2 text-sm text-red-600"
        role="alert"
      >
        <UIcon
          name="i-heroicons-exclamation-circle"
          class="h-4 w-4 shrink-0"
        />
        {{ errorMessage }}
      </p>

      <div class="flex items-center gap-2">
        <UButton
          type="submit"
          color="primary"
          icon="i-heroicons-paper-airplane"
          :loading="isSending"
          :disabled="!tool.trim()"
          :label="t('integrations.catalog.request.submit')"
          data-testid="integration-request-submit"
        />
        <UButton
          color="neutral"
          variant="ghost"
          :label="t('integrations.catalog.request.cancel')"
          @click="cancel"
        />
      </div>
    </form>

    <!-- Sent: confirm in their own words, so it is obvious the request was
         about the tool they named and not a generic support ticket. -->
    <div
      v-else
      class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
      aria-live="polite"
      data-testid="integration-request-sent"
    >
      <div class="flex items-start gap-3">
        <span class="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-emerald-600 ring-1 ring-inset ring-emerald-200">
          <UIcon
            name="i-heroicons-check-circle"
            class="h-5 w-5"
          />
        </span>
        <div>
          <p class="text-sm font-semibold text-ink-900">
            {{ t('integrations.catalog.request.sent_title') }}
          </p>
          <p class="mt-0.5 text-sm text-ink-500">
            {{ sentDescription }}
          </p>
        </div>
      </div>
      <UButton
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-heroicons-arrow-path"
        class="shrink-0 self-start sm:self-auto"
        :label="t('integrations.catalog.request.request_another')"
        @click="open()"
      />
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, ref } from 'vue'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  // Context only: which form the author was configuring when they asked.
  formId: { type: [String, Number], default: null },
})

const { t } = useI18n()
const { logEvent } = useAmplitude()
const { requestIntegration } = useFormIntegrations()
const requestMutation = requestIntegration()

const state = ref('idle')
const tool = ref('')
const details = ref('')
const errorMessage = ref('')
const sentTool = ref('')
const toolInput = ref(null)
const panelRoot = ref(null)

const isCollapsed = computed(() => state.value === 'idle')
const isSending = computed(() => requestMutation.isPending.value)

const sentDescription = computed(() => t('integrations.catalog.request.sent_description', { tool: sentTool.value }))

/**
 * Opening from the empty search state carries the query across, so a search
 * that found nothing turns into a half-filled request instead of a retype.
 */
const open = (prefill = '') => {
  if (prefill) tool.value = prefill
  errorMessage.value = ''
  state.value = 'form'
  logEvent('integration_request_opened', { prefilled: Boolean(prefill) })
  nextTick(() => {
    // The panel is the last thing in a scrollable modal, so an expansion the
    // author cannot see reads as nothing having happened.
    if (typeof panelRoot.value?.scrollIntoView === 'function') {
      panelRoot.value.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }
    const input = toolInput.value?.inputRef ?? toolInput.value?.$el?.querySelector?.('input')
    input?.focus?.()
    // A carried-over query is usually right, so put the caret at the end
    // rather than selecting over what they already typed.
    if (prefill && typeof input?.setSelectionRange === 'function') {
      input.setSelectionRange(prefill.length, prefill.length)
    }
  })
}

const reset = () => {
  tool.value = ''
  details.value = ''
  errorMessage.value = ''
  state.value = 'idle'
}

const cancel = () => {
  reset()
}

const submit = () => {
  const requestedTool = tool.value.trim()
  if (!requestedTool || isSending.value) return

  errorMessage.value = ''
  requestMutation.mutateAsync({
    tool: requestedTool,
    details: details.value.trim(),
    form_id: props.formId ?? null,
  }).then(() => {
    sentTool.value = requestedTool
    tool.value = ''
    details.value = ''
    state.value = 'sent'
    logEvent('integration_requested', { tool: requestedTool })
  }).catch((error) => {
    errorMessage.value = error?.data?.message
      || error?.response?.data?.message
      || t('integrations.catalog.request.error')
  })
}

defineExpose({ open, reset })
</script>
