<template>
  <UModal
    v-model:open="open"
    :title="connection ? `לנתק את ״\u2068${connection.label}\u2069״?` : 'ניתוק החיבור'"
    :close="{ 'aria-label': 'סגירה', class: 'max-sm:size-11 max-sm:justify-center' }"
    :ui="{ title: 'text-balance pe-9 max-sm:pe-12' }"
  >
    <template #body>
      <div class="grid gap-3 text-[0.9375rem] leading-relaxed text-ink-700">
        <p :class="connection?.forms_count ? 'font-medium text-ink-800' : undefined">
          {{ consequence }}
        </p>
        <p>תשלומים שכבר התחילו ייבדקו מול קארדקום ויושלמו כרגיל.</p>
        <p class="text-[0.8125rem] text-ink-600">
          Formy שומרת את פרטי החיבור עוד יומיים, כדי לאמת תשלומים שכבר התחילו, ואז מוחקת אותם. בחשבון בקארדקום לא משתנה דבר. אם תרצו לבטל גם את המפתח עצמו בקארדקום, חכו יומיים.
        </p>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full flex-wrap justify-end gap-2">
        <UButton
          color="neutral"
          variant="ghost"
          class="max-sm:min-h-11"
          @click="open = false"
        >
          ביטול
        </UButton>
        <UButton
          color="error"
          class="max-sm:min-h-11"
          :loading="disconnecting"
          @click="confirm"
        >
          ניתוק
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { computed, ref } from 'vue'
import { paymentsApi } from '~/api/payments'
import { readableMessage, readableServerMessage } from '~/lib/server-message.js'
import { disconnectConsequence } from '~/lib/payments/cardcom-connect.js'

/**
 * Confirms a disconnect after saying exactly what it stops. Disconnecting
 * works even when payments are no longer available to the workspace.
 */
const props = defineProps({
  workspaceId: { type: Number, required: true },
  connection: { type: Object, default: null },
})

const emit = defineEmits(['disconnected'])
const open = defineModel('open', { type: Boolean, default: false })

const alert = useAlert()
const disconnecting = ref(false)

const consequence = computed(() => disconnectConsequence(props.connection?.forms_count ?? 0))

function confirm () {
  if (!props.connection || disconnecting.value) return
  disconnecting.value = true

  return paymentsApi.connections.delete(props.workspaceId, props.connection.id)
    .then((response) => {
      alert.success(readableMessage(response?.message) || 'החיבור לקארדקום נותק.')
      open.value = false
      emit('disconnected', props.connection)
    })
    .catch((error) => {
      alert.error(readableServerMessage(error) || 'הניתוק לא הצליח. נסו שוב.')
    })
    .finally(() => {
      disconnecting.value = false
    })
}
</script>
