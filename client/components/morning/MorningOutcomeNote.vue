<template>
  <div
    class="grid max-w-xl gap-1 rounded-xl border border-red-200 bg-red-50 px-3 py-3 text-[0.8125rem] leading-relaxed text-red-700 sm:px-4"
    role="alert"
  >
    <p class="text-[0.9375rem] font-semibold text-red-800">
      {{ title }}
    </p>
    <p>{{ body }}</p>
    <div
      v-if="actions.includes('signup') || actions.includes('help')"
      class="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2"
    >
      <a
        v-if="actions.includes('signup')"
        :href="MORNING_PRICING_URL"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex min-h-11 items-center font-medium text-red-800 underline underline-offset-4 sm:min-h-0"
      >למסלולים של מורנינג<span class="sr-only"> (נפתח בלשונית חדשה)</span></a>
      <MorningRequestHelp
        v-if="actions.includes('help')"
        bare
        :workspace-id="workspaceId"
        :form-id="formId"
        :reason="reason"
      />
    </div>
  </div>
</template>

<script setup>
import MorningRequestHelp from './MorningRequestHelp.vue'
import { MORNING_PRICING_URL } from '~/lib/morning/connect-copy.js'

/**
 * Why connecting stopped, in the owner's words, with the way forward that
 * lives outside the connect steps: Morning's own sign-up, or asking us.
 */
defineProps({
  title: { type: String, required: true },
  body: { type: String, required: true },
  actions: { type: Array, default: () => [] },
  workspaceId: { type: Number, required: true },
  formId: { type: Number, default: null },
  reason: { type: String, default: null },
})
</script>
