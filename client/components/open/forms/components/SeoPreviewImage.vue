<template>
  <div class="relative aspect-[1.91/1] w-full overflow-hidden bg-ink-100">
    <img
      v-if="src && !failed"
      :key="src"
      :src="src"
      alt=""
      class="h-full w-full object-cover"
      @error="failed = true"
    >
    <div
      v-else
      class="flex h-full w-full flex-col items-center justify-center gap-1.5 text-ink-400"
    >
      <UIcon name="i-heroicons-photo" class="h-8 w-8 opacity-60" />
      <p class="text-[11px]">
        {{ failed
          ? $t('editor.form_settings.seo.preview_image_error')
          : $t('editor.form_settings.seo.preview_image_empty') }}
      </p>
    </div>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue'

const props = defineProps({
  src: {
    type: String,
    default: null,
  },
})

const failed = ref(false)

watch(() => props.src, () => {
  failed.value = false
})
</script>
