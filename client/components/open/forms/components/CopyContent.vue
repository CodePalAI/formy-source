<!--
  The button's text is `hidden md:inline`, so below the `md` breakpoint this is
  an icon-only control. Icon-only buttons need an explicit name: without one a
  screen reader on a phone announces "button" and nothing else, on the single
  action this page exists for. axe reports it as `button-name`, critical.
-->
<template>
  <div class="flex gap-2">
    <div
      data-testid="copy-content-value"
      dir="ltr"
      class="flex-1 truncate sm:w-auto border border-neutral-300 rounded-md px-2 py-1 flex-grow select-all bg-neutral-100 relative text-start"
    >
      <div class="absolute end-0 top-0 bottom-0 w-12 ltr:bg-gradient-to-r rtl:bg-gradient-to-l from-transparent to-neutral-100"></div>
      <p class="select-all text-neutral-900 text-sm">
        {{ content }}
      </p>
    </div>
    <div class="shrink-0">
      <TrackClick
        v-if="trackingEvent"
        :name="trackingEvent"
        :properties="trackingProperties"
      >
        <UButton
          :color="copySuccess ? 'success' : 'primary'"
          :icon="copySuccess ? 'i-heroicons-check' : 'i-heroicons-clipboard-document'"
          class="w-full"
          :aria-label="copySuccess ? $t('copy_content.copied') : resolvedLabel"
          data-testid="copy-content-button"
          @click.prevent="copyToClipboard"
        >
          <span class="hidden md:inline">{{ copySuccess ? $t('copy_content.copied') : resolvedLabel }}</span>
        </UButton>
      </TrackClick>
      <UButton
        v-else
        :color="copySuccess ? 'success' : 'primary'"
        :icon="copySuccess ? 'i-heroicons-check' : 'i-heroicons-clipboard-document'"
        class="w-full"
        :aria-label="copySuccess ? $t('copy_content.copied') : resolvedLabel"
        data-testid="copy-content-button"
        @click.prevent="copyToClipboard"
      >
        <span class="hidden md:inline">{{ copySuccess ? $t('copy_content.copied') : resolvedLabel }}</span>
      </UButton>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from "vue"
import TrackClick from '~/components/global/TrackClick.vue'

const { copy } = useClipboard()

const props = defineProps({
  content: {
    type: String,
    required: true,
  },
  isDraft: {
    type: Boolean,
    default: false,
  },
  label: {
    type: String,
    default: null,
  },
  trackingEvent: {
    type: String,
    default: null,
  },
  trackingProperties: {
    type: Object,
    default: () => ({}),
  },
})

const emit = defineEmits(['copied'])
const { t } = useI18n()
const resolvedLabel = computed(() => props.label || t('copy_content.copy_link'))

const copySuccess = ref(false)

const copyToClipboard = () => {
  if (import.meta.server) return
  
  copy(props.content)
  emit('copied')
  
  // Show success state
  copySuccess.value = true
  
  // Reset after 2 seconds
  setTimeout(() => {
    copySuccess.value = false
  }, 2000)
}
</script>
