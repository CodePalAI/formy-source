<template>
  <UModal
    :title="title"
    :description="message"
    :content="{ onCloseAutoFocus: restoreFocus }"
    :close="{ 'aria-label': t('common.close') }"
    :ui="{
      wrapper: 'min-w-0 pe-12',
      description: 'whitespace-pre-wrap break-words',
      close: 'size-11 justify-center',
      footer: 'justify-end',
    }"
    @update:open="onOpenChange"
  >
    <template #footer>
      <div class="flex w-full flex-wrap justify-end gap-3">
        <UButton
          color="neutral"
          variant="outline"
          :label="failureLabel"
          class="min-h-11 min-w-24 justify-center whitespace-normal"
          @click="emit('close', false)"
        />
        <UButton
          :color="color"
          :label="successLabel"
          class="min-h-11 min-w-24 justify-center whitespace-normal"
          @click="emit('close', true)"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup>
defineProps({
  title: { type: String, required: true },
  message: { type: String, required: true },
  successLabel: { type: String, required: true },
  failureLabel: { type: String, required: true },
  color: { type: String, default: 'primary' },
})

const emit = defineEmits(['close'])
const { t } = useI18n()
const previousFocus = import.meta.client ? document.activeElement : null

const restoreFocus = (event) => {
  event.preventDefault()
  if (previousFocus?.isConnected && typeof previousFocus.focus === 'function') {
    previousFocus.focus({ preventScroll: true })
  }
}

const onOpenChange = (open) => {
  if (!open) emit('close', false)
}
</script>
