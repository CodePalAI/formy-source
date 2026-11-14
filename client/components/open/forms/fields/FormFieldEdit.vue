<template>
  <div
    ref="inspector"
    :class="{ 'sidebar-bounce': sidebarBounce }"
    class="sidebar-container flex h-full min-h-0 flex-col bg-ink-50/60"
  >
    <div class="sticky top-0 z-20 border-b border-ink-100 bg-white/95 px-3 py-2 backdrop-blur">
      <div class="flex items-center gap-2">
        <UButton
          size="sm"
          color="neutral"
          icon="i-heroicons-arrow-uturn-right-20-solid"
          variant="outline"
          @click="goToAddField"
        >
          {{ t('editor.field_panel.back_to_add_field') }}
        </UButton>

        <UButton
          size="sm"
          color="neutral"
          icon="i-heroicons-x-mark-20-solid"
          variant="ghost"
          :aria-label="t('common.close')"
          @click="closeSidebar"
        />

        <div class="flex-grow" />

        <UDropdownMenu
          v-if="field"
          :items="dropdownItems"
          :content="{ side: 'bottom', align: 'start' }"
          arrow
        >
          <UButton
            color="neutral"
            variant="outline"
            icon="i-heroicons-ellipsis-vertical"
            :aria-label="parentActionsLabel"
          />
          <template #duplicate-label="{ item }">
            <span class="inline-flex items-center gap-1.5">
              {{ item.label }}
              <ProTag
                v-if="duplicateRestriction"
                :scenario="duplicateRestriction.code"
                :plan="duplicateRestriction.target_plan"
                :allowed="false"
                :interactive="false"
              />
            </span>
          </template>
        </UDropdownMenu>
      </div>

      <div
        v-if="field"
        tabindex="-1"
        data-field-move-focus
        :aria-label="inspectorLabel"
        class="mt-2 flex min-w-0 items-center gap-2 rounded-lg border border-ink-200 bg-ink-50/80 px-2.5 py-2"
      >
        <div class="inline-flex h-8 w-8 items-center justify-center rounded-md border border-ink-200 bg-white text-ink-600">
          <BlockTypeIcon :type="field.type" />
        </div>
        <div class="min-w-0 flex-1">
          <template v-if="field.type === 'repeater'">
            <p
              data-repeater-child-context
              class="break-words text-sm font-semibold text-ink-800"
            >
              <span>{{ field.name || t('editor.field_options.repeater.title') }}</span>
              <template v-if="inspectedRepeaterChild">
                <Icon
                  name="heroicons:chevron-right-20-solid"
                  class="mx-1 inline-block h-3 w-3 rtl:rotate-180"
                  aria-hidden="true"
                />
                <span>{{ inspectedRepeaterChild.name || t('editor.field_options.repeater.untitled') }}</span>
              </template>
            </p>
            <p class="mt-0.5 break-words text-xs text-ink-600">
              {{ inspectedRepeaterChild
                ? t(`editor.field_options.repeater.child_types.${inspectedRepeaterChild.type}`)
                : t('editor.field_options.repeater.fields_title') }}
            </p>
          </template>
          <template v-else>
            <p class="truncate text-sm font-semibold text-ink-800">
              {{ fieldTypeMeta.title }}
            </p>
            <p class="truncate text-xs text-ink-500">
              {{ t('editor.field_panel.panel_subtitle') }}
            </p>
          </template>
        </div>
      </div>
      <p
        v-else
        class="mt-2 text-xs text-ink-500"
      >
        {{ $t('editor.field_panel.click_to_edit') }}
      </p>
      <RepeaterMoveMenu
        v-if="field && field.type !== 'repeater' && hasRepeaters"
        :field-id="field.id"
        surface="inspector"
        class="mt-2"
      />
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto">
      <template v-if="field">
        <section class="px-3 py-3">
          <div class="edge-clip relative overflow-hidden rounded-xl border border-ink-200 bg-white shadow-xs">
            <FieldOptions
              v-if="!isBlockField"
              :form="form"
              :field="field"
              :selected-child-id="selectedRepeaterChildId"
              @active-child-change="activeRepeaterChild = $event"
            />
            <BlockOptions
              v-else
              :form="form"
              :field="field"
            />
          </div>
        </section>

        <!--
          Rendered on demand. A closed <details> still lays its content out
          (Chromium only applies content-visibility:hidden), which left the
          logic/validation editors in the accessibility tree with unresolvable
          accessible names, and mounted two heavy editors per field selection.
        -->
        <details
          data-field-settings-section="logic"
          class="advanced-panel group mx-3 mb-3 rounded-xl border border-ink-200 bg-white"
          :open="logicOpen"
          @toggle="logicOpen = $event.target.open"
        >
          <summary class="advanced-summary cursor-pointer select-none px-3 py-3 hover:bg-ink-50">
            <div class="flex items-start gap-2">
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium text-ink-800">{{ $t('editor.field_panel.advanced_logic') }}</p>
                <p class="text-xs text-ink-500">{{ $t('editor.field_panel.advanced_logic_hint') }}</p>
              </div>
              <!--
                Same trailing chevron and same "something is configured in here"
                pill as the settings groups above, so a folded disclosure reads
                the same way wherever it appears in the panel.
              -->
              <span
                v-if="hasLogic"
                class="mt-0.5 shrink-0 rounded-full bg-primary-50 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary-700 ring-1 ring-inset ring-primary-200"
              >{{ $t('editor.field_panel.configured') }}</span>
              <Icon
                name="heroicons:chevron-down-20-solid"
                class="mt-0.5 h-4 w-4 shrink-0 text-ink-400 transition-transform duration-200 group-open:rotate-180"
              />
            </div>
          </summary>
          <div
            v-if="logicOpen"
            class="border-t border-ink-200 bg-ink-50/60 px-3 py-3"
          >
            <FormBlockLogicEditor
              :form="form"
              :field="field"
            />
          </div>
        </details>

        <details
          v-if="!isBlockField"
          class="advanced-panel group mx-3 mb-4 rounded-xl border border-ink-200 bg-white"
          :open="validationOpen"
          @toggle="validationOpen = $event.target.open"
        >
          <summary class="advanced-summary cursor-pointer select-none px-3 py-3 hover:bg-ink-50">
            <div class="flex items-start gap-2">
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium text-ink-800">{{ $t('editor.field_panel.advanced_validation') }}</p>
                <p class="text-xs text-ink-500">{{ $t('editor.field_panel.advanced_validation_hint') }}</p>
              </div>
              <span
                v-if="hasValidation"
                class="mt-0.5 shrink-0 rounded-full bg-primary-50 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary-700 ring-1 ring-inset ring-primary-200"
              >{{ $t('editor.field_panel.configured') }}</span>
              <Icon
                name="heroicons:chevron-down-20-solid"
                class="mt-0.5 h-4 w-4 shrink-0 text-ink-400 transition-transform duration-200 group-open:rotate-180"
              />
            </div>
          </summary>
          <div
            v-if="validationOpen"
            class="border-t border-ink-200 bg-ink-50/60 px-3 py-3"
          >
            <CustomFieldValidation
              :form="form"
              :field="field"
            />
          </div>
        </details>

        <EmailFieldSubmissionCopySettings
          v-if="field.type === 'email'"
          :form="form"
          :field="field"
        />
      </template>

      <div
        v-else
        class="p-6"
      >
        <div class="rounded-xl border border-dashed border-ink-300 bg-white p-6 text-center">
          <Icon
            name="heroicons:cursor-arrow-rays"
            class="mx-auto mb-3 h-7 w-7 text-ink-400"
          />
          <p class="text-sm font-medium text-ink-700">
            {{ $t('editor.field_panel.empty_state_title') }}
          </p>
          <p class="mt-1 text-sm text-ink-500">
            {{ $t('editor.field_panel.click_to_edit') }}
          </p>
          <div class="mt-4 flex items-center justify-center gap-2">
            <UButton
              size="sm"
              color="neutral"
              icon="i-heroicons-arrow-uturn-right-20-solid"
              variant="outline"
              @click="goToAddField"
            >
              {{ t('editor.field_panel.back_to_add_field') }}
            </UButton>
            <UButton
              size="sm"
              color="neutral"
              icon="i-heroicons-x-mark-20-solid"
              variant="ghost"
              @click="closeSidebar"
            >
              {{ t('common.close') }}
            </UButton>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>


<script setup>
import { storeToRefs } from 'pinia'
import { isStorageFlagEnabled } from '~/lib/browser/safe-storage'
import FieldOptions from './components/FieldOptions.vue'
import BlockOptions from './components/BlockOptions.vue'
import BlockTypeIcon from '../components/BlockTypeIcon.vue'
import blocksTypes from '~/data/blocks_types.json'
import FormBlockLogicEditor from '../components/form-logic-components/FormBlockLogicEditor.vue'
import CustomFieldValidation from '../components/CustomFieldValidation.vue'
import EmailFieldSubmissionCopySettings from './components/EmailFieldSubmissionCopySettings.vue'
import { hasCompleteConditions } from '~/lib/forms/FormLogicConditionChecker.js'
import ProTag from '~/components/app/ProTag.vue'
import { blockPlanRestriction } from '~/lib/forms/block-plan-gates'
import RepeaterMoveMenu from '../components/RepeaterMoveMenu.vue'

const workingFormStore = useWorkingFormStore()
const { content: form, sidebarBounce } = storeToRefs(workingFormStore)
const { t } = useI18n()
const { current: workspace } = useCurrentWorkspace()

const selectedFieldIndex = computed(() => workingFormStore.selectedFieldIndex)
const hasRepeaters = computed(() => form.value?.properties?.some(field => field.type === 'repeater'))
const inspector = ref(null)

watch(() => workingFormStore.repeaterChildFocusNonce, (nonce) => {
  if (!nonce) return
  nextTick(() => {
    const selection = workingFormStore.selectedRepeaterChild
    const target = selection
      ? Array.from(inspector.value?.querySelectorAll('[data-repeater-child-id]') || [])
        .find(element => element.closest('[data-repeater-id]')?.dataset.repeaterId === selection.repeaterId
          && element.dataset.repeaterChildId === selection.fieldId)
      : inspector.value?.querySelector('[data-field-move-focus]')
    if (target && !target.contains(target.ownerDocument.activeElement)) {
      target.focus({ preventScroll: true })
    }
    target?.scrollIntoView({ block: 'nearest', behavior: 'auto' })
  })
}, { flush: 'post', immediate: true })

const logicOpen = ref(false)
const validationOpen = ref(false)
// Switching fields should not carry the previous field's expanded panels over.
watch(selectedFieldIndex, () => {
  logicOpen.value = false
  validationOpen.value = false
})

const isEditorDebugEnabled = () => {
  if (!import.meta.client) return false

  const queryFlag = String(new URLSearchParams(window.location.search).get('editorDebug') || '').toLowerCase()
  if (queryFlag === '0' || queryFlag === 'false') return false

  return import.meta.dev ||
    queryFlag === '1' ||
    queryFlag === 'true' ||
    isStorageFlagEnabled('local', 'formy:editor-debug')
}

const logFieldPanelEvent = (event, payload = {}, level = 'info') => {
  if (!isEditorDebugEnabled()) return

  const logger = typeof console[level] === 'function' ? console[level] : console.info
  logger('[editor:field-panel]', {
    event,
    at: new Date().toISOString(),
    selectedFieldIndex: selectedFieldIndex.value,
    fieldId: field.value?.id ?? null,
    fieldType: field.value?.type ?? null,
    ...payload,
  })
}

const field = computed(() => {
  return form.value && selectedFieldIndex.value !== null
    ? form.value.properties[selectedFieldIndex.value]
    : null
})

const selectedRepeaterChildId = computed(() => {
  const selection = workingFormStore.selectedRepeaterChild
  return field.value?.type === 'repeater' && selection?.repeaterId === field.value.id
    ? selection.fieldId
    : null
})

const activeRepeaterChild = ref(null)
const inspectedRepeaterChild = computed(() => (
  field.value?.type === 'repeater' && activeRepeaterChild.value?.repeaterId === field.value.id
    ? field.value.repeater?.fields?.find(child => child.id === activeRepeaterChild.value.fieldId) ?? null
    : null
))
const inspectorLabel = computed(() => inspectedRepeaterChild.value
  ? `${field.value.name || t('editor.field_options.repeater.title')}: ${inspectedRepeaterChild.value.name || t('editor.field_options.repeater.untitled')}`
  : field.value?.name)
const parentActionsLabel = computed(() => field.value?.type === 'repeater'
  ? t('editor.field_options.repeater.parent_actions', { name: field.value.name || t('editor.field_options.repeater.title') })
  : t('editor.more_actions'))

const duplicateRestriction = computed(() => {
  if (!field.value || !useFeatureFlag('billing.enabled')) return null
  return blockPlanRestriction(field.value, form.value, workspace.value, useFeatureFlag('plans'))
})

const fieldTypeMeta = computed(() => {
  const type = field.value?.type
  if (!type) return { title: t('editor.field_panel.content') }
  return blocksTypes[type] || { title: type }
})

// Only set the page once when the component is mounted
// This prevents page jumps when editing field properties
onMounted(() => {
  logFieldPanelEvent('mounted', {
    showAddFieldSidebar: workingFormStore.showAddFieldSidebar,
    showEditFieldSidebar: workingFormStore.showEditFieldSidebar,
  })

  if (selectedFieldIndex.value !== null) {
    if (workingFormStore.structureService) {
      workingFormStore.structureService.setPageForField(selectedFieldIndex.value)
      logFieldPanelEvent('setPageForField:onMounted', {
        targetIndex: selectedFieldIndex.value,
      })
    }
  }
})

onBeforeUnmount(() => {
  logFieldPanelEvent('beforeUnmount', {
    showAddFieldSidebar: workingFormStore.showAddFieldSidebar,
    showEditFieldSidebar: workingFormStore.showEditFieldSidebar,
  })
})

/**
 * Whether the two collapsed disclosures hold anything.
 *
 * Read from the same trees the runtime evaluates, so the pill cannot claim a
 * rule that would never fire — a half-built condition with no operator counts
 * as nothing here exactly as it does on submit.
 */
const hasLogic = computed(() => hasCompleteConditions(field.value?.logic?.conditions))

const hasValidation = computed(() => (
  hasCompleteConditions(field.value?.validation?.error_conditions?.conditions)
))

const isBlockField = computed(() => {
  return field.value && field.value.type && typeof field.value.type === 'string' && field.value.type.startsWith('nf')
})

const typeCanBeChanged = computed(() => {
  const currentType = field.value?.type
  if (!currentType) return false

  const textualTypes = ["text", "rich_text", "url", "email", "phone_number", "number"]
  const selectionTypes = ["select", "multi_select"]
  const scaleTypes = ["rating", "scale", "slider"]
  const booleanTypes = ["checkbox"]
  return [
    ...textualTypes,
    ...selectionTypes,
    ...scaleTypes,
    ...booleanTypes,
  ].includes(currentType)
})

// Composable for field type changing logic
const useFieldTypeChange = () => {

  const onChangeType = (newType) => {
    if (!field.value) return

    if (["select", "multi_select"].includes(field.value.type)) {
      field.value[newType] = field.value[field.value.type] // Set new options with new type
      delete field.value[field.value.type] // remove old type options
    }

    // Preserve/downgrade content when converting between text and rich_text
    if ((field.value.type === 'text' && newType === 'rich_text') || (field.value.type === 'rich_text' && newType === 'text')) {
      // keep existing value in place; renderer handles component mapping
    }

    field.value.type = newType
  }

  const getChangeTypeOptions = (currentType) => {
    if (!currentType) return []

    const textualTypes = ["text", "rich_text", "url", "email", "phone_number", "number"]
    const selectionTypes = ["select", "multi_select"]
    const scaleTypes = ["rating", "scale", "slider"]
    const booleanTypes = ["checkbox"]

    let candidateTypes = []

    if (textualTypes.includes(currentType)) {
      candidateTypes = [...textualTypes, ...booleanTypes]
    } else if (selectionTypes.includes(currentType)) {
      candidateTypes = [...selectionTypes]
    } else if (scaleTypes.includes(currentType)) {
      candidateTypes = [...scaleTypes]
    } else if (booleanTypes.includes(currentType)) {
      candidateTypes = [...textualTypes, ...booleanTypes]
    }

    return candidateTypes
      .filter((type) => type !== currentType)
      .map((type) => {
        const meta = blocksTypes[type] || {}
        return {
          label: meta.title || type,
          value: type,
          icon: meta.icon || undefined,
          onClick: () => onChangeType(type)
        }
      })
  }

  return {
    getChangeTypeOptions
  }
}

const { getChangeTypeOptions } = useFieldTypeChange()

function removeBlock() {
  if (!field.value) return
  workingFormStore.removeField(field.value)
}

function goToAddField() {
  const target = selectedFieldIndex.value !== null ? selectedFieldIndex.value : null
  logFieldPanelEvent('goToAddField:click', {
    target,
    showAddFieldSidebar: workingFormStore.showAddFieldSidebar,
    showEditFieldSidebar: workingFormStore.showEditFieldSidebar,
  })
  workingFormStore.openAddFieldSidebar(target)
  logFieldPanelEvent('goToAddField:afterOpenAddFieldSidebar', {
    target,
    showAddFieldSidebar: workingFormStore.showAddFieldSidebar,
    showEditFieldSidebar: workingFormStore.showEditFieldSidebar,
  })
}

function closeSidebar() {
  // Explicitly clear the selected field index to prevent issues with subsequent block additions
  logFieldPanelEvent('closeSidebar:click', {
    showAddFieldSidebar: workingFormStore.showAddFieldSidebar,
    showEditFieldSidebar: workingFormStore.showEditFieldSidebar,
  })
  workingFormStore.selectedFieldIndex = null
  workingFormStore.closeEditFieldSidebar()
}

const dropdownItems = computed(() => {
  if (!field.value) return []

  const baseItems = [
    ...(field.value.type === 'repeater' ? [[{
      type: 'label',
      label: parentActionsLabel.value
    }]] : []),
    [{
      label: t('editor.field_panel.copy_field_id'),
      icon: 'i-heroicons-clipboard-20-solid',
      onClick: () => {
        navigator?.clipboard?.writeText?.(field.value.id)
        useAlert().success(t('editor.field_panel.field_id_copied'))
      }
    }],
    [{
      label: t('editor.field_panel.duplicate'),
      icon: 'i-heroicons-document-duplicate-20-solid',
      slot: 'duplicate',
      kbds: ['meta', 'd'],
      onClick: () => workingFormStore.duplicateField(field.value, workspace.value)
    }]
  ]

  // Add change type option with nested menu if type can be changed
  if (typeCanBeChanged.value && !isBlockField.value) {
    const changeTypeOptions = getChangeTypeOptions(field.value.type)
    if (changeTypeOptions.length > 0) {
      baseItems.push([{
        label: t('editor.field_panel.change_type'),
        icon: 'i-heroicons-arrows-right-left-20-solid',
        children: [changeTypeOptions]
      }])
    }
  }

  // Add remove option
  baseItems.push([{
    label: t('editor.field_panel.remove'),
    icon: 'i-heroicons-trash-20-solid',
    color: 'error',
    kbds: ['meta', 'backspace'],
    onClick: removeBlock
  }])

  return baseItems
})
defineShortcuts(extractShortcuts(dropdownItems.value))

// Formy MVP (Phase 5F): the legacy options/logic/validation UTabs were removed
// in favor of a single scope plus two collapsible <details> disclosures. The
// `activeTab` / `tabItems` state is no longer needed — the template renders
// FieldOptions/BlockOptions directly and <details open/closed> owns its own UI state.

</script>

<style scoped>
.sidebar-container {
  transition: transform 0.4s cubic-bezier(0.25, 0.46, 0.45, 0.94);
}

.advanced-panel {
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.advanced-panel[open] {
  border-color: rgb(209 213 219);
  box-shadow: 0 1px 2px 0 rgb(15 23 42 / 0.06);
}

.advanced-summary {
  list-style: none;
}

.advanced-summary::-webkit-details-marker {
  display: none;
}

.sidebar-bounce {
  animation: bounce-left 0.8s cubic-bezier(0.25, 0.46, 0.45, 0.94);
}

@keyframes bounce-left {
  0% {
    transform: translateX(0);
  }
  20% {
    transform: translateX(-6px);
  }
  40% {
    transform: translateX(0);
  }
  60% {
    transform: translateX(-3px);
  }
  80% {
    transform: translateX(0);
  }
  90% {
    transform: translateX(-1px);
  }
  100% {
    transform: translateX(0);
  }
}
</style>
