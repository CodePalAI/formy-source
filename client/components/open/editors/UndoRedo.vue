<template>
  <div
    class="t-fast inline-flex h-8 items-center gap-1"
  >
    <UTooltip
      :text="t('editor.undo')"
      :kbds="['meta','Z']"
      :content="{ side: 'bottom' }"
      arrow
    >
      <UButton
        :disabled="!canUndo"
        :aria-label="t('editor.undo')"
        color="neutral"
        variant="ghost"
        icon="i-material-symbols-undo"
        class="h-8 w-8 justify-center rounded-md px-0 text-ink-500 shadow-none t-fast transition-[background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-ink-50 hover:text-ink-800 disabled:text-ink-300 disabled:hover:bg-transparent disabled:hover:text-ink-300"
        @click="undo"
      />
    </UTooltip>
    <UTooltip
      :text="t('editor.redo')"
      :kbds="['meta','Shift','Z']"
      :content="{ side: 'bottom' }"
      arrow
    >
      <UButton
        :disabled="!canRedo"
        :aria-label="t('editor.redo')"
        icon="i-material-symbols-redo"
        color="neutral"
        variant="ghost"
        class="h-8 w-8 justify-center rounded-md px-0 text-ink-500 shadow-none t-fast transition-[background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-ink-50 hover:text-ink-800 disabled:text-ink-300 disabled:hover:bg-transparent disabled:hover:text-ink-300"
        @click="redo"
      />
    </UTooltip>
  </div>
</template>

<script setup>
const { t } = useI18n()

// Upstream carried an `editor="view"` branch that called `useWorkingViewStore()`,
// a store that has never existed in either tree -- so setting that prop was a
// guaranteed ReferenceError. The only call site renders `<UndoRedo />` with no
// prop, so the branch was unreachable dead code; dropped rather than left armed.
const workingStore = useWorkingFormStore()

const { undo, redo, clearHistory } = workingStore
const { canUndo, canRedo } = storeToRefs(workingStore)

defineShortcuts({
  meta_z: {
    whenever: [canUndo],
    handler: () => {
      undo()
    }
  },
  meta_shift_z: {
    whenever: [canRedo],
    handler: () => {
      redo()
    }
  }
})
onMounted(clearHistory)
</script>
