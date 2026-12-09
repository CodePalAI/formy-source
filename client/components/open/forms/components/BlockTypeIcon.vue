<template>
  <div
    class="p-1 rounded-md flex items-center justify-center"
    :class="[bgClass, textClass]"
  >
    <Icon
      :name="icon"
      class="h-4 w-4"
    />
  </div>
</template>

<script setup>
import blocksTypes from '~/data/blocks_types.json'
import { BOT_PROTECTION_APPEARANCE, BOT_PROTECTION_TYPE } from '~/lib/forms/bot-protection'

// Things the editor draws with a block icon that are not blocks: submission
// metadata columns, and bot protection (a form setting the author is shown as a
// block — see `~/lib/forms/bot-protection`).
const extraBlocksTypes = {
  status: {
    icon: 'i-heroicons-clipboard-document-check-20-solid',
    bg_class: 'bg-gray-100',
    text_class: 'text-gray-900',
  },
  ip_address: {
    icon: 'i-heroicons-globe-alt',
    bg_class: 'bg-gray-100',
    text_class: 'text-gray-900',
  },
  [BOT_PROTECTION_TYPE]: BOT_PROTECTION_APPEARANCE,
}

const props = defineProps({
  type: {
    type: String,
    required: true
  },
  bgClass: {
    type: String,
    default: ''
  },
  textClass: {
    type: String,
    default: ''
  },
  // For a palette entry with no `blocks_types.json` record ("מספר רץ").
  icon: {
    type: String,
    default: ''
  }
})

const blockType = computed(() => blocksTypes[props.type] || extraBlocksTypes[props.type])
const bgClass = computed(() => props.bgClass || blockType.value?.bg_class || '')
const textClass = computed(() => props.textClass || blockType.value?.text_class || '')
const icon = computed(() => props.icon || blockType.value?.icon || '')
</script>