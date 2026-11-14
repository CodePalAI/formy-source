<template>
  <UPopover
    v-model:open="open"
    :content="{ side: 'bottom', align: 'center', collisionPadding: 12 }"
  >
    <button
      type="button"
      class="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-ink-400 t-fast hover:text-ink-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
      :aria-label="ariaLabel || title"
      :aria-expanded="open"
      data-testid="bulk-help-tip"
      @click.stop
      @mouseenter="open = true"
    >
      <UIcon
        name="i-heroicons-question-mark-circle"
        class="h-4 w-4"
        aria-hidden="true"
      />
    </button>

    <template #content>
      <div
        class="max-w-xs p-3"
        :dir="isRtl ? 'rtl' : 'ltr'"
        @mouseleave="open = false"
      >
        <p class="text-sm font-medium text-ink-900">
          {{ title }}
        </p>
        <p class="mt-1 text-xs leading-relaxed text-ink-600">
          {{ body }}
        </p>

        <ULink
          v-if="to"
          class="mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700"
          :to="to"
        >
          {{ linkLabel }}
          <UIcon
            :name="isRtl ? 'i-heroicons-arrow-left' : 'i-heroicons-arrow-right'"
            class="h-3 w-3"
            aria-hidden="true"
          />
        </ULink>
      </div>
    </template>
  </UPopover>
</template>

<script setup>
/**
 * A word, and what it means, next to the word itself.
 *
 * This screen is full of terms only the product knows — "signing round",
 * "signatures used", "quota" — and the previous version stated their
 * consequences ("cannot be bulk-sent") without ever explaining the cause. A
 * badge that says something is wrong and nothing about why is worse than no
 * badge: it is an alarm with no instructions.
 *
 * Click rather than hover-only, because a tooltip that only opens on hover is
 * invisible on the phones half the recipients lists are built on.
 */
import { ref } from 'vue'

defineProps({
  title: { type: String, required: true },
  body: { type: String, required: true },
  ariaLabel: { type: String, default: '' },
  to: { type: [String, Object], default: null },
  linkLabel: { type: String, default: '' },
})

const { isRtl } = useAppDirection()

const open = ref(false)
</script>
