<template>
  <div class="contents">
    <UButton
      v-if="!sample.url.value"
      size="sm"
      color="neutral"
      variant="outline"
      icon="i-heroicons-document-text"
      class="max-sm:min-h-11"
      :loading="sample.loading.value"
      @click="show"
    >
      {{ label }}
    </UButton>
    <!-- A plain anchor: NuxtLink refuses blob: URLs, which would leave a
         button that does nothing. -->
    <a
      v-else
      :href="sample.url.value"
      target="_blank"
      rel="noopener"
      class="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-ink-800 ring ring-inset ring-ink-300 transition-colors hover:bg-ink-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 max-sm:min-h-11"
    >
      <UIcon
        name="i-heroicons-arrow-top-right-on-square"
        class="size-4 shrink-0"
        aria-hidden="true"
      />
      פתיחת המסמך לדוגמה (PDF)<span class="sr-only"> (נפתח בלשונית חדשה)</span>
    </a>
    <p
      v-if="sample.error.value"
      class="basis-full text-[0.8125rem] text-red-700"
      role="alert"
    >
      {{ sample.error.value }}
    </p>
  </div>
</template>

<script setup>
import { useMorningSamplePreview } from '~/composables/morning/useMorningSamplePreview.js'

/**
 * "Show me a sample document" for one connection. Morning renders it with the
 * business's own header, which is how an owner sees whose books a connection
 * writes to.
 */
const props = defineProps({
  workspaceId: { type: Number, required: true },
  connectionId: { type: Number, required: true },
  label: { type: String, default: 'מסמך לדוגמה' },
})

// `stopped`: Morning refused the connection itself, so the screen around it
// should show the fix rather than "try again".
const emit = defineEmits(['stopped'])

const sample = useMorningSamplePreview()

function show () {
  return sample.load(props.workspaceId, props.connectionId).then(() => {
    if (sample.stopped.value) emit('stopped', sample.stopped.value)
  })
}
</script>
