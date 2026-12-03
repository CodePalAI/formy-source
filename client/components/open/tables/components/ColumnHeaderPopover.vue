<template>
  <div class="w-56 space-y-1 p-2">
    <p class="border-b border-default px-2 py-2 text-sm font-medium break-words">{{ column.columnDef.header }}</p>
    <UButton
      block
      color="neutral"
      variant="ghost"
      icon="i-lucide-pin"
      class="justify-start"
      :disabled="isPinned"
      :label="$t(isPinned ? 'forms.submissions.fields.pinned' : 'forms.submissions.fields.pin')"
      @click="tableState.toggleColumnPin(column.id)"
    />
    <UButton
      block
      color="neutral"
      variant="ghost"
      icon="i-lucide-wrap-text"
      class="justify-start"
      :label="$t(isWrapped ? 'forms.submissions.fields.unwrap' : 'forms.submissions.fields.wrap')"
      @click="tableState.toggleColumnWrapping(column.id)"
    />
    <UButton
      block
      color="neutral"
      variant="ghost"
      icon="i-lucide-eye-off"
      class="justify-start"
      :label="$t('forms.submissions.fields.hide')"
      @click="tableState.toggleColumnVisibility(column.id)"
    />
  </div>
</template>

<script setup>
const props = defineProps({
  column: { type: Object, required: true },
  tableState: { type: Object, required: true },
})
const isPinned = computed(() => props.tableState.columnPinning.value.left.includes(props.column.id))
const isWrapped = computed(() => props.tableState.columnWrapping.value[props.column.id])
</script>
