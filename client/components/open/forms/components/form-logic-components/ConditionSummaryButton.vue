<template>
  <div>
    <!-- See `useConditionPopoverSide` for why the side is what it is. -->
    <UPopover
      :content="{
        align: 'start',
        side: popoverSide,
        sideOffset: 8,
        collisionPadding: 8
      }"
      :ui="{
        content: 'w-[650px] max-w-[calc(100vw-2rem)] overflow-hidden'
      }"
      arrow
    >
      <!--
        Upstream labels this button `2 rules`, which says how much is
        configured and nothing about what — so the only way to answer "what
        does this depend on?" was to open the editor and re-read every row. The
        summary answers it in place, and being a card in its own right it *is*
        its section's box: wrapping it in a second one draws a border inside a
        border.
      -->
      <button
        type="button"
        class="w-full rounded-lg border p-3 text-start text-sm t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
        :class="hasConditions
          ? 'border-brand-200 bg-brand-50/70 hover:bg-brand-50'
          : 'border-dashed border-ink-300 bg-ink-50/60 text-ink-600 hover:border-brand-300 hover:bg-white hover:text-brand-700'"
        :aria-label="triggerAriaLabel"
        :title="hasConditions ? conditionSummaryTitle : undefined"
      >
        <span
          v-if="!hasConditions"
          class="flex items-center gap-2 font-medium"
        >
          <UIcon
            name="i-heroicons-plus"
            class="size-4 shrink-0"
          />
          {{ addLabel || t('editor.logic.add_rule') }}
        </span>

        <span
          v-else
          class="flex items-start gap-2"
        >
          <UIcon
            name="i-heroicons-cog-8-tooth-16-solid"
            class="mt-0.5 size-4 shrink-0 text-brand-600"
          />
          <ConditionSummaryLine :summary="conditionSummary" />
        </span>
      </button>

      <template #content>
        <ScrollableContainer
          direction="both"
          max-width-class="max-w-[650px]"
          max-height-class="max-h-96"
          fade-class="from-white via-white/80 to-transparent"
          left-fade-width="w-4"
          right-fade-width="w-4"
          top-fade-height="h-4"
          bottom-fade-height="h-4"
          :scroll-tolerance="5"
        >
          <ConditionEditor
            class="w-full p-4"
            :model-value="modelValue"
            :form="form"
            @update:model-value="$emit('update:modelValue', $event)"
          />
        </ScrollableContainer>
      </template>
    </UPopover>

    <!--
      The builder lives inside the popover, so its per-row hint is invisible
      the moment it closes. An author who left a value blank otherwise only
      finds out when a respondent hits a condition that never ran.
    -->
    <p
      v-if="hasIncompleteCondition"
      class="mt-2 flex items-start gap-1.5 text-xs text-amber-700"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle-20-solid"
        class="mt-0.5 size-4 shrink-0"
      />
      <span>{{ t('editor.logic.incomplete_warning') }}</span>
    </p>
  </div>
</template>

<script setup>
import ConditionEditor from './ConditionEditor.client.vue'
import ConditionSummaryLine from './ConditionSummaryLine.vue'
import ScrollableContainer from '~/components/dashboard/ScrollableContainer.vue'
import { hasIncompleteConditions } from '~/lib/forms/FormLogicConditionChecker.js'
import { buildConditionSummary, conditionSummaryText } from '~/lib/forms/conditionSummary.js'

/**
 * One way to read and write a condition tree.
 *
 * Field logic and conditional endings ask the author the same question, so
 * they get the same control: a card that says what the rule *is* in plain
 * words, and opens the builder when clicked. Kept in one place because the
 * details that make it work — the direction handling on author content, the
 * accessible name that carries the sentence rather than replacing it, the
 * warning that survives the popover closing — are exactly the details a second
 * copy would quietly lose.
 */
const props = defineProps({
  modelValue: { type: Object, default: null },
  form: { type: Object, required: true },
  addLabel: { type: String, default: null },
})

defineEmits(['update:modelValue'])

const { t } = useI18n()
const popoverSide = useConditionPopoverSide()

const conditionSummary = computed(() => buildConditionSummary(props.modelValue, {
  properties: props.form?.properties || [],
  translate: (key, named) => t(key, named ?? {}),
  limit: 3,
}))

const conditionSummaryTitle = computed(() =>
  conditionSummaryText(conditionSummary.value, (key, named) => t(key, named ?? {})),
)

const conditionsCount = computed(() => conditionSummary.value.total)
const hasConditions = computed(() => conditionsCount.value > 0)
const hasIncompleteCondition = computed(() =>
  hasConditions.value && hasIncompleteConditions(props.modelValue),
)

/**
 * `aria-label` *replaces* a button's content for assistive tech, so a bare
 * "edit conditions" would hide the very summary this control exists to show.
 * The accessible name carries the count and the whole sentence — including the
 * conditions the visible chips abbreviate away.
 */
const triggerAriaLabel = computed(() => {
  if (!hasConditions.value) return props.addLabel || t('editor.logic.add_rule')

  const count = conditionsCount.value === 1
    ? t('editor.logic.rule_singular')
    : t('editor.logic.rule_plural', { count: conditionsCount.value })

  return `${t('form_logic.summary.edit')} — ${count}: ${conditionSummaryTitle.value}`
})
</script>
