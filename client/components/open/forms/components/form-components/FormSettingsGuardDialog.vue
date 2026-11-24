<template>
  <UModal
    v-model:open="open"
    :title="closing ? $t('editor.settings_guard.close_title') : $t('editor.settings_guard.title')"
    :description="closing ? $t('editor.settings_guard.close_description') : $t('editor.settings_guard.description')"
    :dismissible="false"
    :ui="{ content: 'sm:max-w-lg' }"
    data-testid="settings-guard-dialog"
  >
    <template #body>
      <div class="space-y-4">
        <UAlert
          color="error"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :title="$t('editor.settings_guard.alert_title', { tab: tabLabel })"
        />

        <ul class="space-y-2">
          <li
            v-for="item in issues"
            :key="item.key"
            class="flex items-start gap-2 text-sm text-ink-700"
          >
            <UIcon
              name="i-heroicons-x-circle"
              class="mt-0.5 size-4 shrink-0 text-error-500"
            />
            <span>{{ item.message }}</span>
          </li>
        </ul>
      </div>
    </template>

    <template #footer>
      <!-- "Fix" is the safe default and sits first; "undo" throws work away, so
           it is the muted option rather than the one a reflexive Enter hits. -->
      <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <UButton
          color="neutral"
          variant="ghost"
          icon="i-heroicons-arrow-uturn-left"
          :label="$t('editor.settings_guard.discard')"
          data-testid="settings-guard-discard"
          @click="emit('resolve', 'discard')"
        />
        <UButton
          color="primary"
          icon="i-heroicons-pencil-square"
          :label="$t('editor.settings_guard.fix')"
          data-testid="settings-guard-fix"
          @click="emit('resolve', 'fix')"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup>
const props = defineProps({
  modelValue: {
    type: Boolean,
    default: false,
  },
  issues: {
    type: Array,
    default: () => [],
  },
  tabLabel: {
    type: String,
    default: '',
  },
  // Whether the refused action was closing the modal rather than switching
  // tabs, so the dialog names the thing it is actually refusing to do.
  closing: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits(['resolve'])

// Fully controlled: the dialog can only be dismissed through a decision, so the
// setter deliberately does not write back.
const open = computed({
  get: () => props.modelValue,
  set: () => {},
})
</script>
