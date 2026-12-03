<template>
  <div
    v-if="shouldRender"
    :id="id"
    class="flex items-start gap-2 input-help"
  >
    <small
      :class="helpClasses"
      class="grow min-w-0"
    >
      <slot>
        <span
          v-if="help"
          class="field-help block text-start break-words whitespace-break-spaces"
          v-html="help"
        />
      </slot>
    </small>
    <slot name="after-help" />
  </div>
</template>

<script setup>
const slots = useSlots()
const props = defineProps({
  id: { type: String, default: null },
  helpClasses: { type: String, default: "text-neutral-600 dark:text-neutral-400" },
  help: { type: String, required: false },
})

const shouldRender = computed(() => {
  return props.help || !!slots.default || !!slots['after-help']
})
</script>
