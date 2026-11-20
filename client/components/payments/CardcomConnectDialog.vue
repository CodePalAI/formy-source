<template>
  <UModal
    v-model:open="open"
    :title="title"
    :description="connection ? undefined : 'הפרטים נבדקים מול קארדקום ונשמרים מוצפנים. פרטי הכרטיס של הלקוחות לא עוברים דרך Formy.'"
    :close="{ 'aria-label': 'סגירה', class: 'max-sm:size-11 max-sm:justify-center' }"
    :ui="{ content: 'sm:max-w-lg', title: 'text-balance pe-9 max-sm:pe-12', description: 'text-pretty' }"
    :content="{ onOpenAutoFocus: focusFirstField }"
  >
    <template #body>
      <div class="grid gap-5">
        <CardcomConnectForm
          ref="connectForm"
          :workspace-id="workspaceId"
          :connection="connection"
          :can-use-test-terminal="canUseTestTerminal"
          @connected="onConnected"
          @updated="onUpdated"
          @show-existing="onShowExisting"
        />
        <CardcomPartnerCta
          v-if="showPartnerCta && !connection"
          class="border-t border-ink-100 pt-4"
          :surface="surface"
          :heading-level="3"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { computed, nextTick, ref } from 'vue'
import CardcomConnectForm from '~/components/payments/CardcomConnectForm.vue'
import CardcomPartnerCta from '~/components/payments/CardcomPartnerCta.vue'
import { readableMessage } from '~/lib/server-message.js'

/**
 * Connecting a Cardcom terminal, or replacing the API name of one, without
 * leaving the page: the form editor's way into the same form the workspace
 * settings tab shows inline. A dialog rather than the settings modal, which
 * would rewrite the editor's URL and ask about unsaved changes.
 */
const props = defineProps({
  workspaceId: { type: Number, required: true },
  // A stored connection to update; null connects a new terminal.
  connection: { type: Object, default: null },
  canUseTestTerminal: { type: Boolean, default: false },
  // "No Cardcom account yet?", where the owner may not have one.
  showPartnerCta: { type: Boolean, default: false },
  surface: { type: String, default: 'form_editor' },
})

const emit = defineEmits(['connected', 'updated', 'show-existing'])
const open = defineModel('open', { type: Boolean, default: false })

const alert = useAlert()
const connectForm = ref(null)

const title = computed(() => (props.connection
  // U+2068/U+2069 isolate a name that may be Latin.
  ? `עדכון הפרטים של ״\u2068${props.connection.label}\u2069״`
  : 'חיבור מסוף קארדקום'))

function focusFirstField (event) {
  event?.preventDefault?.()
  nextTick(() => connectForm.value?.focus?.())
}

function onConnected (connection, message) {
  alert.success(readableMessage(message) || 'קארדקום מחובר. הטופס יגבה תשלום דרך המסוף הזה.')
  open.value = false
  emit('connected', connection)
}

function onUpdated (connection, message) {
  alert.success(readableMessage(message) || 'הפרטים עודכנו ונבדקו מול קארדקום.')
  open.value = false
  emit('updated', connection)
}

function onShowExisting (id) {
  open.value = false
  emit('show-existing', id)
}
</script>
