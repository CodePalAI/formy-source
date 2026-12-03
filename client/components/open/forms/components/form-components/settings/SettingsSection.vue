<template>
  <section class="surface-panel-soft rounded-2xl p-4 sm:p-5">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h4 class="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm font-semibold text-ink-900">
          <UIcon
            v-if="icon"
            :name="icon"
            class="h-4 w-4 shrink-0 text-ink-400"
            aria-hidden="true"
          />
          {{ title }}
          <slot name="badge" />
        </h4>
        <p
          v-if="description"
          class="mt-1 max-w-prose text-xs leading-relaxed text-ink-500"
        >
          {{ description }}
        </p>
        <!-- For descriptions that need markup (bold tag names, links). -->
        <slot name="description" />
      </div>

      <div
        v-if="$slots.actions || helpArticle"
        class="flex shrink-0 items-center gap-1"
      >
        <slot name="actions" />
        <UButton
          v-if="helpArticle && crisp.isEnabled"
          :aria-label="t('common.help')"
          icon="i-heroicons-question-mark-circle"
          variant="ghost"
          color="neutral"
          size="xs"
          @click="crisp.openHelpdeskArticle(helpArticle)"
        />
      </div>
    </div>

    <div
      v-if="$slots.default"
      class="mt-4 space-y-4"
    >
      <slot />
    </div>
  </section>
</template>

<script setup>
// The one card used to group related controls across every settings tab. The
// look is lifted from the SEO tab, which already had the most considered
// version of it -- the alternative was inventing a fourth variant nobody
// asked for.
defineProps({
  title: {
    type: String,
    required: true,
  },
  description: {
    type: String,
    default: '',
  },
  icon: {
    type: String,
    default: '',
  },
  // Crisp helpdesk article slug; the button hides itself when Crisp is off.
  helpArticle: {
    type: String,
    default: '',
  },
})

const { t } = useI18n()
const crisp = useCrisp()
</script>
