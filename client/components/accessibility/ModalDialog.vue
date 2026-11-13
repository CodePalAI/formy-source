<template>
  <UModal
    v-bind="$attrs"
    v-model:open="open"
    :title="title"
    :description="description"
    :modal="true"
    :close="
      close === false ? false : { 'aria-label': t('common.close'), ...close }
    "
    :content="{ ...content, onCloseAutoFocus: restoreFocus }"
  >
    <template v-for="(_, slotName) in $slots" #[slotName]="slotProps">
      <slot :name="slotName" v-bind="slotProps || {}" />
    </template>
  </UModal>
</template>

<script setup>
defineOptions({ inheritAttrs: false })
const props = defineProps({
  title: { type: String, required: true },
  description: { type: String, required: true },
  close: { type: [Boolean, Object], default: () => ({}) },
  content: { type: Object, default: () => ({}) },
})
const open = defineModel('open', { type: Boolean, default: false })
const { t } = useI18n()
let previousFocus = null

watch(
  open,
  (isOpen) => {
    if (isOpen && import.meta.client) previousFocus = document.activeElement
  },
  { immediate: true, flush: 'sync' },
)

function restoreFocus(event) {
  props.content.onCloseAutoFocus?.(event)
  if (event.defaultPrevented || !previousFocus?.isConnected) return
  event.preventDefault()
  previousFocus.focus({ preventScroll: true })
}
</script>
