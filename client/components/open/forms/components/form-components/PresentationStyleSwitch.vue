<template>
  <div class="my-4">
    <OptionSelectorInput
      :key="selectorKey"
      :model-value="currentStyle"
      name="presentation_style_switch"
      :options="styleOptions"
      :multiple="false"
      :columns="2"
      :disabled="!!form.document_template"
      :help="form.document_template ? t('document_template.classic_required') : undefined"
      @update:modelValue="onSelectStyle"
    >
      <template #label>
        <div class="flex items-center gap-0.5">
          <span class="text-neutral-700 font-semibold text-xs">{{ t('editor.presentation.style_label') }}</span>
          <UButton
            v-if="crisp.isEnabled"
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-heroicons-question-mark-circle"
            class="text-neutral-500"
            :aria-label="t('common.help')"
            @click="openHelpArticle"
          />
        </div>
      </template>
    </OptionSelectorInput>

    <UModal
      v-model:open="showConfirmModal"
      :dismissible="false"
      :title="modalTitle"
      :description="modalDescription"
    >
      <template #body>
        <div class="space-y-2" v-if="removalList.length">
          <div
            v-for="(item, idx) in removalList"
            :key="idx"
            class="flex items-center gap-2 p-2 border border-gray-200 rounded-md bg-gray-50/50"
          >
            <BlockTypeIcon :type="item.type" />
            <div class="flex flex-col">
              <span class="text-sm font-medium text-neutral-700">{{ item.name || item.title }}</span>
              <span class="text-xs text-neutral-500">{{ item.title }}</span>
            </div>
          </div>
        </div>
        <div v-else class="text-sm text-neutral-600">{{ t('editor.presentation.no_blocks_removed') }}</div>
      </template>
      <template #footer>
        <div class="flex justify-between w-full">
          <UButton color="neutral" variant="outline" :label="t('editor.presentation.cancel')" @click="cancelSwitch" />
          <UButton color="primary" :label="confirmLabel" @click="confirmSwitch" />
        </div>
      </template>
    </UModal>
  </div>

</template>

<script setup>
import BlockTypeIcon from '../BlockTypeIcon.vue'
import { applyPresentationStyle, computeBlocksToRemove } from '~/lib/forms/presentation-style'

const { t } = useI18n()

const workingFormStore = useWorkingFormStore()
const formRef = storeToRefs(workingFormStore).content
const crisp = useCrisp()

const form = computed(() => formRef.value || {})
const currentStyle = computed(() => form.value.document_template ? 'classic' : (form.value.presentation_style || 'classic'))
const autoNextEnabled = useFeatureFlag('upstream_v2.auto_next', false)

const styleOptions = computed(() => [
  {
    name: 'classic',
    label: t('editor.presentation.classic_label'),
    icon: 'opnform:form-style-classic',
    iconClass: 'w-[91px] h-[65px] rounded shadow *:transition-colors duration-150 ease-out [--icon-fg:#737373] [--icon-muted:#D4D4D4] group-hover:[--icon-fg:#1d4ed8] group-hover:[--icon-muted:#60a5fa] group-aria-selected:[--icon-fg:#1d4ed8] group-aria-selected:[--icon-muted:#60a5fa] group-[aria-selected=true]:[--icon-fg:#1d4ed8] group-[aria-selected=true]:[--icon-muted:#60a5fa]',
    tooltip: t('editor.presentation.classic_tooltip'),
  },
  {
    name: 'focused',
    label: t('editor.presentation.focused_label'),
    icon: 'opnform:form-style-focused',
    iconClass: 'w-[91px] h-[65px] rounded shadow *:transition-colors duration-150 ease-out [--icon-fg:#737373] [--icon-muted:#D4D4D4] group-hover:[--icon-fg:#1d4ed8] group-hover:[--icon-muted:#60a5fa] group-aria-selected:[--icon-fg:#1d4ed8] group-aria-selected:[--icon-muted:#60a5fa] group-[aria-selected=true]:[--icon-fg:#1d4ed8] group-[aria-selected=true]:[--icon-muted:#60a5fa]',
    tooltip: t('editor.presentation.focused_tooltip'),
  },
])

const showConfirmModal = ref(false)
const removalList = ref([])
const pendingStyle = ref(null)
const selectorKey = ref(0)

const pendingStyleLabel = computed(() => pendingStyle.value === 'focused'
  ? t('editor.presentation.focused_label')
  : t('editor.presentation.classic_label')
)
const modalTitle = computed(() => t('editor.presentation.switch_title', { style: pendingStyleLabel.value }))
const confirmLabel = computed(() => t('editor.presentation.switch_confirm', { style: pendingStyleLabel.value }))

const modalDescription = computed(() => {
  const count = removalList.value.length
  return count > 0
    ? t('editor.presentation.switch_description_with_removal', { count, style: pendingStyleLabel.value })
    : t('editor.presentation.switch_description', { style: pendingStyleLabel.value })
})

function applyAndCloseSidebars(target) {
  if (form.value.document_template && target !== 'classic') return
  applyPresentationStyle({
    form: form.value,
    target,
    prune: true,
    seedImage: target === 'focused',
    autoNextEnabled,
  })
  workingFormStore.closeAllSidebars()
}

function onSelectStyle(newVal) {
  if (!form.value || form.value.document_template) return
  const oldVal = currentStyle.value
  if (newVal === oldVal) return

  removalList.value = computeBlocksToRemove(form.value, newVal)
  pendingStyle.value = newVal

  // No incompatible blocks → apply immediately.
  if (removalList.value.length === 0) {
    applyAndCloseSidebars(newVal)
    pendingStyle.value = null
    return
  }

  // Show modal; do not change selection until confirm.
  showConfirmModal.value = true
  // Force re-mount so the internal local state of OptionSelectorInput resets to props.modelValue.
  nextTick(() => { selectorKey.value++ })
}

function confirmSwitch() {
  if (!form.value || !pendingStyle.value) return
  applyAndCloseSidebars(pendingStyle.value)
  showConfirmModal.value = false
  pendingStyle.value = null
  removalList.value = []
}

function cancelSwitch() {
  showConfirmModal.value = false
  pendingStyle.value = null
  removalList.value = []
}

function openHelpArticle() {
  crisp.openHelpdeskArticle('how-to-create-a-typeformstyle-onequestionatatime-form-focused-mode-1d5r5x')
}
</script>
