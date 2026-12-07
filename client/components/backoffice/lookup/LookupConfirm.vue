<template>
  <UModal
    :open="open"
    :title="title"
    :ui="{ content: 'sm:max-w-lg' }"
    :dismissible="!busy"
    @update:open="onOpenChange"
  >
    <template #body>
      <form
        ref="formRef"
        class="space-y-4"
        data-testid="lookup-confirm"
        @submit.prevent="onSubmit"
      >
        <div
          class="flex items-start gap-3 rounded-md border p-3"
          :class="toneClasses"
        >
          <UIcon
            :name="icon"
            class="mt-0.5 size-5 shrink-0"
            aria-hidden="true"
          />
          <div class="min-w-0 space-y-1">
            <!--
              The account is named inside the dialog, not just in the row that
              opened it. A support agent who has three tabs open needs the
              confirmation itself to say who this is about.
            -->
            <p class="text-sm font-medium">
              {{ subject }}
            </p>
            <p class="text-sm">
              {{ consequence }}
            </p>
          </div>
        </div>

        <!--
          Extra inputs an action needs before it can run (the plan and length
          of a gifted subscription, say). Rendered by the caller so the values
          stay where the request is built, and placed above the reason box so
          the dialog reads top to bottom: who, what, why.
        -->
        <slot name="fields" />

        <div v-if="requireReason">
          <label
            :for="reasonId"
            class="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-200"
          >
            {{ reasonLabel }}
          </label>
          <UTextarea
            :id="reasonId"
            v-model="reason"
            :dir="fieldDir(reason)"
            :rows="3"
            class="w-full"
            :disabled="busy"
            :aria-describedby="reasonHelp ? `${reasonId}-help` : undefined"
            :aria-invalid="reasonMissing ? 'true' : undefined"
            data-testid="lookup-confirm-reason"
          />
          <p
            v-if="reasonHelp"
            :id="`${reasonId}-help`"
            class="mt-1 text-xs text-neutral-500"
          >
            {{ reasonHelp }}
          </p>
          <p
            v-if="reasonMissing"
            class="mt-1 text-xs text-rose-600 dark:text-rose-400"
            role="alert"
          >
            {{ t('admin.backoffice.lookup.confirm_reason_required') }}
          </p>
        </div>

        <!--
          A failed request keeps the dialog open with the server's own message.
          Closing it and toasting "done" would tell the agent the customer was
          handled when nothing happened.
        -->
        <div
          v-if="error"
          class="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200"
          role="alert"
          data-testid="lookup-confirm-error"
        >
          {{ error }}
        </div>

        <div class="flex flex-wrap justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            type="button"
            :disabled="busy"
            @click="close"
          >
            {{ t('admin.backoffice.lookup.confirm_cancel') }}
          </UButton>
          <UButton
            :color="color"
            type="submit"
            :loading="busy"
            :disabled="busy"
            data-testid="lookup-confirm-submit"
          >
            {{ confirmLabel }}
          </UButton>
        </div>
      </form>
    </template>
  </UModal>
</template>

<script setup>
import { computed, nextTick, ref, useId, useSlots, watch } from 'vue'
import { fieldDir } from '~/lib/bidi.js'

/**
 * The one confirmation dialog every privileged lookup action goes through.
 *
 * These operations act on a real customer's account, and the toast-based
 * `useAlert().confirm()` they used to use is neither focus-trapped nor
 * dismissible with Escape — it can also be missed entirely if it auto-closes
 * while the agent is reading. A modal names the account, states the
 * consequence, keeps the keyboard inside itself, and refuses to double-submit.
 */
const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '' },
  /** Who this is about — always rendered, always naming the account. */
  subject: { type: String, default: '' },
  /** What will happen if they confirm. */
  consequence: { type: String, default: '' },
  confirmLabel: { type: String, default: '' },
  color: { type: String, default: 'primary' },
  icon: { type: String, default: 'i-heroicons-exclamation-triangle' },
  tone: { type: String, default: 'warning' },
  busy: { type: Boolean, default: false },
  error: { type: String, default: '' },
  requireReason: { type: Boolean, default: false },
  reasonLabel: { type: String, default: '' },
  reasonHelp: { type: String, default: '' },
})

const emit = defineEmits(['update:open', 'confirm'])

const { t } = useI18n()
const slots = useSlots()

const reason = ref('')
const reasonMissing = ref(false)
const reasonId = useId()
const formRef = ref(null)

watch(
  () => props.open,
  async (isOpen) => {
    if (!isOpen) return

    reason.value = ''
    reasonMissing.value = false

    // The modal traps focus on its own, but it parks it on the dialog shell.
    // Land it where the agent actually has to act instead — the first extra
    // field when the action needs one, then the reason box, then confirm.
    await nextTick()
    const form = formRef.value
    if (!form) return

    const marker = slots.fields ? form.querySelector('[data-lookup-confirm-autofocus]') : null
    // The marker lands on a component root, which may be a wrapper rather than
    // the control itself — walk into it before giving up and falling back.
    const fromMarker = marker?.matches?.('input, select, textarea, button, [tabindex]')
      ? marker
      : marker?.querySelector?.('input, select, textarea, button, [tabindex]')

    const target = fromMarker || form.querySelector(
      props.requireReason
        ? '[data-testid="lookup-confirm-reason"]'
        : '[data-testid="lookup-confirm-submit"]',
    )
    target?.focus?.()
  },
)

const toneClasses = computed(() => {
  switch (props.tone) {
    case 'danger':
      return 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-100'
    case 'info':
      return 'border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-100'
    default:
      return 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100'
  }
})

function close() {
  if (props.busy) return
  emit('update:open', false)
}

function onOpenChange(value) {
  // A request in flight owns the dialog: Escape and the backdrop must not
  // close it, or the agent loses the only place the result will be reported.
  if (props.busy && !value) return
  emit('update:open', value)
}

function onSubmit() {
  if (props.busy) return

  if (props.requireReason && !reason.value.trim()) {
    reasonMissing.value = true
    return
  }

  reasonMissing.value = false
  emit('confirm', reason.value.trim())
}
</script>
