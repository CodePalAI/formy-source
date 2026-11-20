<template>
  <!--
    What the automatic mode decided, said out loud.

    The automatic mode is faster because it skips the review screen, not because
    it decides less: the same judgement calls are made either way. Without this,
    the author has no way to know which ones happened, and "automatic" becomes
    a box that produces forms for reasons nobody can inspect. With it, the mode
    is a shortcut rather than a leap of faith.

    Body only: no card, no heading, no close button. It is shown inside the
    editor's entry-notice modal, which owns the chrome and the single way out.
    It used to carry all three and sit in a row above the editor, where it took
    height from the editing pane and shunted the whole creator downwards the
    moment it appeared.
  -->
  <div
    v-if="decisions.length > 0"
    class="ai-decisions"
    data-testid="ai-auto-decisions"
  >
    <ul class="space-y-1.5">
      <li
        v-for="(decision, index) in decisions"
        :key="index"
        class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm leading-6"
        :data-testid="`ai-auto-decision-${index}`"
      >
        <span class="font-semibold text-ink-700">{{ decision.header }}</span>
        <!--
          The answer that was applied, not the question that was skipped. An
          author scanning this wants to know what their form does, and the
          question is only interesting once they disagree with the answer.
        -->
        <span class="text-ink-600">{{ chosenLabel(decision) }}</span>
      </li>
    </ul>

    <p class="mt-3 text-xs leading-5 text-ink-500">
      {{ t('forms.create.ai.decisions.change_hint') }}
    </p>
  </div>
</template>

<script setup>
/**
 * Reads the decisions straight from the store rather than taking a prop: it is
 * mounted deep in the editor, and threading a one-shot payload down to it would
 * mean every layer in between knowing about a list none of them use.
 */
const { t } = useI18n()
const workingFormStore = useWorkingFormStore()

const decisions = computed(() => workingFormStore.aiAutoDecisions ?? [])

/**
 * The applied answer, which for an automatic run is always the recommended one.
 * Falls back to the first option so a repaired-but-unflagged question still
 * reads as a sentence rather than a blank.
 */
function chosenLabel(decision) {
  const options = decision?.options ?? []
  const chosen = options.find(option => option.recommended) ?? options[0]

  return chosen?.label ?? ''
}
</script>
