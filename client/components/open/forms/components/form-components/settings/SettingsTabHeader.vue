<template>
  <!--
    Deliberately titleless: the modal chrome already renders the active tab's
    label in its own header, so repeating it here just printed every tab name
    twice. What is left is the part the chrome cannot show -- what the tab is
    for, whether it needs a plan, and any tab-level action.
  -->
  <header
    v-if="hasContent"
    class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"
  >
    <div class="min-w-0 space-y-1.5">
      <div
        v-if="$slots.badge"
        class="flex flex-wrap items-center gap-2"
      >
        <slot name="badge" />
      </div>
      <p
        v-if="description"
        class="max-w-prose text-sm leading-relaxed text-ink-500"
      >
        {{ description }}
      </p>
      <slot name="description" />
    </div>

    <div
      v-if="$slots.actions || helpArticle || helpPath"
      class="flex shrink-0 items-center gap-2"
    >
      <slot name="actions" />
      <UButton
        v-if="helpPath"
        :label="t('common.help')"
        :to="helpPath"
        target="_blank"
        icon="i-heroicons-question-mark-circle"
        variant="outline"
        color="neutral"
        size="sm"
      />
      <UButton
        v-else-if="helpArticle && crisp.isEnabled"
        :label="t('common.help')"
        icon="i-heroicons-question-mark-circle"
        variant="outline"
        color="neutral"
        size="sm"
        @click="crisp.openHelpdeskArticle(helpArticle)"
      />
    </div>
  </header>
</template>

<script setup>
import { useSlots } from 'vue'

const props = defineProps({
  description: {
    type: String,
    default: '',
  },
  // Crisp helpdesk article slug. The button hides itself when Crisp is off, so
  // callers can pass the slug unconditionally.
  helpArticle: {
    type: String,
    default: '',
  },
  // A public help-center article (/help/...), opened in a new tab so the
  // editor keeps its place. Shown whether or not Crisp is configured, and
  // preferred over helpArticle when both are given.
  helpPath: {
    type: String,
    default: '',
  },
})

const { t } = useI18n()
const crisp = useCrisp()
const slots = useSlots()

// With no title left, an otherwise-empty header would render as bare vertical
// space above the first section.
const hasContent = computed(() => Boolean(
  props.description
  || props.helpArticle
  || props.helpPath
  || slots.badge
  || slots.description
  || slots.actions,
))
</script>
