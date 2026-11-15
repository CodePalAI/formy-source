<template>
  <section class="rounded-2xl border border-ink-100/80 bg-white shadow-sm">
    <h3>
      <button
        :id="buttonId"
        type="button"
        class="flex min-h-11 w-full items-start gap-3 rounded-2xl p-4 text-start t-fast hover:bg-ink-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 sm:px-5"
        :aria-expanded="open ? 'true' : 'false'"
        :aria-controls="panelId"
        :aria-describedby="description ? descriptionId : undefined"
        :data-testid="`${testid}-toggle`"
        @click="toggle"
      >
        <UIcon
          :name="icon"
          class="mt-0.5 size-5 shrink-0 text-brand-600"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">
          <span class="block text-base font-semibold text-ink-900">{{ title }}</span>
          <span
            v-if="description"
            :id="descriptionId"
            class="mt-0.5 block text-sm leading-6 text-pretty text-ink-500"
          >{{ description }}</span>
        </span>
        <UIcon
          name="i-heroicons-chevron-down"
          class="mt-0.5 size-5 shrink-0 text-ink-400 transition-transform duration-200 motion-reduce:transition-none"
          :class="{ 'rotate-180': open }"
          aria-hidden="true"
        />
      </button>
    </h3>
    <!-- v-show, not v-if: what is inside stays mounted while folded, so a
         modal it owns can still be opened from elsewhere on the page. -->
    <div
      v-show="open"
      :id="panelId"
      role="region"
      :aria-labelledby="buttonId"
      class="border-t border-ink-100 px-4 pb-5 pt-4 sm:px-5"
      :data-testid="`${testid}-panel`"
    >
      <slot />
    </div>
  </section>
</template>

<script setup>
import { useStorage } from '@vueuse/core'

const props = defineProps({
  // Remembers, per browser, which sections the owner keeps open, so someone
  // who embeds every form does not unfold "embed" each time.
  storageKey: { type: String, required: true },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  icon: { type: String, required: true },
  testid: { type: String, required: true },
})

const uid = useId()
const buttonId = `share-disclosure-${uid}-button`
const panelId = `share-disclosure-${uid}-panel`
const descriptionId = `share-disclosure-${uid}-description`

// Read after mount so the server render (always folded) matches hydration.
const open = useStorage(`formy:share-page:open:${props.storageKey}`, false, undefined, { initOnMounted: true })

function toggle() {
  open.value = !open.value
}
</script>
