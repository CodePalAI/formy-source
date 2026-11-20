<template>
  <div class="border-t border-neutral-200 pt-3 dark:border-neutral-700">
    <p class="mb-2 break-words text-sm font-medium text-ink-800 dark:text-neutral-100">
      {{ $t('editor.field_options.repeater.condition_target', {
        name: field.name || $t('editor.field_options.repeater.untitled'),
      }) }}
    </p>
    <p
      v-if="summaryText && !editing"
      class="mb-2 break-words text-sm leading-relaxed text-ink-700 dark:text-neutral-200"
    >
      {{ summaryText }}
    </p>
    <p class="mb-2 text-xs leading-relaxed text-ink-600 dark:text-neutral-300">
      {{ $t(field.hidden
        ? 'editor.field_options.repeater.condition_hidden_help'
        : 'editor.field_options.repeater.condition_scope_help') }}
    </p>

    <template v-if="editing">
      <ConditionEditor
        :model-value="draft"
        :form="conditionForm"
        compact
        preserve-on-error
        @update:model-value="draft = $event"
      />
      <p
        role="status"
        class="mt-3 text-xs leading-relaxed"
        :class="validationErrors.length ? 'text-red-700 dark:text-red-300' : 'text-ink-600 dark:text-neutral-300'"
      >
        {{ $t(validationErrors.length
          ? 'editor.field_options.repeater.condition_invalid'
          : 'editor.field_options.repeater.condition_draft_help') }}
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <UButton
          class="min-h-11"
          :disabled="!canApply"
          :label="$t('editor.field_options.repeater.condition_save')"
          @click="applyCondition"
        />
        <UButton
          color="neutral"
          variant="ghost"
          class="min-h-11"
          :label="$t('editor.field_options.repeater.condition_cancel')"
          @click="editing = false"
        />
      </div>
    </template>
    <div
      v-else
      class="flex flex-wrap gap-2"
    >
      <UButton
        color="neutral"
        variant="outline"
        icon="i-heroicons-adjustments-horizontal"
        class="min-h-11"
        :disabled="!!field.hidden || !conditionForm.properties.length"
        :label="$t(field.show_when
          ? 'editor.field_options.repeater.condition_edit'
          : 'editor.field_options.repeater.condition_title')"
        @click="startEditing"
      />
      <UButton
        v-if="field.show_when"
        color="neutral"
        variant="ghost"
        class="min-h-11"
        :label="$t('editor.field_options.repeater.condition_clear')"
        @click="clearCondition"
      />
    </div>
    <p
      v-if="!conditionForm.properties.length"
      class="mt-2 text-xs leading-relaxed text-ink-600 dark:text-neutral-300"
    >
      {{ $t('editor.field_options.repeater.condition_no_sources') }}
    </p>
    <p
      v-if="field.show_when"
      class="mt-2 text-xs leading-relaxed text-ink-600 dark:text-neutral-300"
    >
      {{ $t('editor.field_options.repeater.condition_answer_help') }}
    </p>
  </div>
</template>

<script setup>
import cloneDeep from 'clone-deep'
import isEqual from 'lodash/isEqual'
import ConditionEditor from '~/components/open/forms/components/form-logic-components/ConditionEditor.client.vue'
import { hasCompleteConditions } from '~/lib/forms/FormLogicConditionChecker.js'
import { buildConditionSummary, conditionSummaryText } from '~/lib/forms/conditionSummary.js'
import {
  REPEATER_CONDITION_VERSION,
  fromRepeaterConditionEditorTree,
  repeaterConditionEditorFields,
  repeaterDependencyPlan,
  toRepeaterConditionEditorTree,
} from '~/lib/forms/repeater-conditions.js'

const props = defineProps({
  field: { type: Object, required: true },
  repeater: { type: Object, required: true },
  form: { type: Object, default: null },
})
const emit = defineEmits(['change'])
const { t } = useI18n()
const editing = ref(false)
const draft = ref(null)

const conditionForm = computed((previous) => {
  const definition = {
    workspace_id: props.form?.workspace_id,
    slug: props.form?.slug,
    properties: repeaterConditionEditorFields(props.form, props.repeater, props.field.id).map(field => ({
      ...field,
      condition_group: t(field.repeater_reference.scope === 'item'
        ? 'editor.field_options.repeater.condition_scope_item'
        : 'editor.field_options.repeater.condition_scope_form'),
    })),
  }
  // Unchanged autosave echoes must not recreate rule components and close an open picker.
  return previous && isEqual(previous, definition) ? previous : definition
})

const candidateShowWhen = computed(() => ({
  version: REPEATER_CONDITION_VERSION,
  conditions: fromRepeaterConditionEditorTree(draft.value, props.form, props.repeater),
}))

const validationErrors = computed(() => {
  if (!editing.value || !hasCompleteConditions(draft.value)) return []
  const candidate = {
    ...props.repeater,
    repeater: {
      ...props.repeater.repeater,
      fields: props.repeater.repeater.fields.map(field => field.id === props.field.id
        ? { ...field, show_when: candidateShowWhen.value }
        : field),
    },
  }
  return repeaterDependencyPlan(candidate, props.form).errors.filter(error => error.childId === props.field.id)
})

const canApply = computed(() => !props.field.hidden
  && hasCompleteConditions(draft.value) && !validationErrors.value.length)

const summaryText = computed(() => {
  if (!props.field.show_when) return ''
  const conditions = toRepeaterConditionEditorTree(props.field.show_when.conditions, props.form, props.repeater)
  const properties = conditionForm.value.properties.map(field => ({
    ...field,
    name: field.repeater_reference.scope === 'form'
      ? `${field.name} (${t('editor.field_options.repeater.condition_scope_form')})`
      : field.name,
  }))
  const summary = buildConditionSummary(conditions, { properties, translate: t })
  return summary ? `${t('editor.field_options.repeater.condition_summary_prefix')} ${conditionSummaryText(summary, t)}` : ''
})

function startEditing() {
  draft.value = props.field.show_when
    ? cloneDeep(toRepeaterConditionEditorTree(props.field.show_when.conditions, props.form, props.repeater))
    : {
        operatorIdentifier: 'and',
        children: [{ identifier: conditionForm.value.properties[0].id, value: null }],
      }
  editing.value = true
}

function applyCondition() {
  if (!canApply.value) return
  props.field.show_when = cloneDeep(candidateShowWhen.value)
  editing.value = false
  emit('change')
}

function clearCondition() {
  delete props.field.show_when
  editing.value = false
  emit('change')
}

watch(() => props.field.id, () => {
  editing.value = false
  draft.value = null
})
</script>
