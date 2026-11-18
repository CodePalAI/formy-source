<template>
  <div
    class="grid max-w-xl"
    :class="bare ? 'gap-2' : 'gap-3'"
  >
    <div
      v-if="!bare"
      class="grid gap-1"
    >
      <p class="text-[0.9375rem] font-semibold text-ink-800">
        {{ copy.title }}
      </p>
      <p class="max-w-prose text-[0.9375rem] leading-relaxed text-ink-700">
        {{ copy.body }}
      </p>
    </div>

    <p
      v-if="sent"
      class="flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-[0.8125rem] leading-relaxed text-green-900"
      role="status"
    >
      <UIcon
        name="i-heroicons-check-circle"
        class="mt-0.5 size-4 shrink-0 text-green-700"
        aria-hidden="true"
      />
      קיבלנו את הבקשה. נחזור אליכם במייל.
    </p>

    <div
      v-else
      class="flex flex-wrap items-center gap-2"
    >
      <UButton
        :loading="sending"
        :color="bare ? 'neutral' : 'primary'"
        :variant="bare ? 'outline' : 'solid'"
        :size="bare ? 'sm' : 'md'"
        class="max-sm:min-h-11 max-sm:justify-center"
        :class="bare ? '' : 'max-sm:w-full'"
        @click="sendRequest"
      >
        {{ bare ? 'כתבו לנו ונעזור' : 'שליחת בקשה לתמיכה' }}
      </UButton>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { morningApi } from '~/api/morning'
import { readableServerMessage } from '~/lib/server-message.js'
import { extractEmailVerificationPayload, showEmailVerificationNotice } from '~/composables/useEmailVerificationRequired'

/**
 * A calm request for help, sent to Formy support through the existing
 * setup-request email — the one Morning endpoint deliberately open to every
 * workspace member, because asking for the feature cannot require having it.
 *
 * `gradual`: connecting by approval is not open to this workspace yet. It
 * promises no date, because there is none to promise until Morning issues
 * the production partner code.
 * `unavailable`: Morning is not available to this workspace at all.
 *
 * `bare` renders just the button, for a failure that already explains
 * itself; `reason` tells support which answer the owner got.
 */
const props = defineProps({
  workspaceId: { type: Number, required: true },
  formId: { type: Number, default: null },
  variant: { type: String, default: 'gradual' },
  bare: { type: Boolean, default: false },
  reason: { type: String, default: null },
})

const COPY = {
  gradual: {
    title: 'החיבור למורנינג עוד לא זמין כאן',
    body: 'שלחו לנו בקשה, ונעדכן אתכם במייל כשאפשר יהיה לחבר את החשבון שלכם במורנינג.',
  },
  unavailable: {
    title: 'רוצים שהטופס יפיק מסמכים במורנינג?',
    body: 'שלחו לנו בקשה, ונחזור אליכם עם הדרך לחבר את החשבון שלכם במורנינג.',
  },
}
const copy = computed(() => COPY[props.variant] ?? COPY.gradual)

const alert = useAlert()
const sending = ref(false)
const sent = ref(false)

function sendRequest () {
  if (sending.value) return
  sending.value = true

  return morningApi.connections.requestSetup(props.workspaceId, {
    form_id: props.formId,
    reason: props.reason || undefined,
  })
    .then(() => {
      sent.value = true
    })
    .catch((error) => {
      // Support connects Morning on this request, so it needs a verified
      // email first (FORMY-SEC-1c); the notice offers a one-tap resend.
      const verification = extractEmailVerificationPayload(error)
      if (verification) {
        showEmailVerificationNotice(verification, { titleKey: 'account_verification.connect_morning.title' })
        return
      }
      alert.error(readableServerMessage(error) || 'לא הצלחנו לשלוח את הבקשה. נסו שוב, או כתבו לנו ל-support@formy.co.il.')
    })
    .finally(() => {
      sending.value = false
    })
}
</script>
