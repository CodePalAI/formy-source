<template>
  <FieldSettingsGroup
    v-if="field && field.type === 'repeater' && repeaterAvailable"
    id="type-repeater"
    icon="i-heroicons-queue-list-20-solid"
    :title="$t('editor.field_options.repeater.title')"
    :description="$t('editor.field_options.repeater.one_response')"
    :data-repeater-id="field.id"
  >
    <!--
      Starters, only while the group is still empty. Offering them next to an
      existing list would read as "replace what you built", and an owner who
      clicked one to look at it would lose their work.
    -->
    <div
      v-if="!childFields.length"
      class="mb-4"
    >
      <p class="mb-2 text-xs font-medium text-ink-600">
        {{ $t('editor.field_options.repeater.starter_prompt') }}
      </p>
      <div class="flex flex-wrap gap-2">
        <UButton
          v-for="starter in starters"
          :key="starter.id"
          size="xs"
          color="neutral"
          variant="soft"
          icon="i-heroicons-plus-small"
          @click="applyStarter(starter.id)"
        >
          {{ $t(`editor.field_options.repeater.starter.${starter.id}`) }}
          <ProTag
            v-if="starterRestrictions[starter.id]"
            :scenario="starterRestrictions[starter.id].code"
            :plan="starterRestrictions[starter.id].target_plan"
            :allowed="false"
            :interactive="false"
          />
        </UButton>
      </div>
    </div>

    <div
      v-if="childFields.length"
      class="space-y-2"
    >
      <p class="text-xs font-medium text-ink-600">
        {{ $t('editor.field_options.repeater.fields_title') }}
      </p>

      <div
        v-for="(child, index) in childFields"
        :id="`repeater-child-${field.id}-${child.id}`"
        :key="child.id"
        :data-repeater-child-id="child.id"
        tabindex="-1"
        class="border-b border-neutral-200 pb-3 last:border-b-0 dark:border-neutral-700"
      >
        <UCollapsible
          :open="expandedChildIds.includes(child.id)"
          :unmount-on-hide="false"
          @update:open="setChildOpen(child.id, $event)"
        >
          <UButton
            color="neutral"
            variant="ghost"
            class="min-h-11 w-full justify-between px-1 text-start"
            :trailing-icon="expandedChildIds.includes(child.id) ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
          >
            <span class="min-w-0">
              <span class="block break-words text-sm font-medium text-ink-800 dark:text-neutral-100">
                {{ child.name || $t('editor.field_options.repeater.untitled') }}
              </span>
              <span class="block text-xs font-normal text-ink-600 dark:text-neutral-300">
                {{ $t(`editor.field_options.repeater.child_types.${child.type}`) }}
                <template v-if="child.hidden"> · {{ $t('editor.field_options.repeater.child_hidden') }}</template>
                <template v-else-if="child.show_when"> · {{ $t('editor.field_options.repeater.condition_title') }}</template>
                <template v-else-if="child.required"> · {{ $t('editor.field_options.repeater.child_required') }}</template>
              </span>
            </span>
          </UButton>
          <template #content>
            <div class="space-y-3 pt-3">
              <p class="break-words text-xs text-ink-600 dark:text-neutral-300">
                {{ field.name }} › {{ child.name || $t('editor.field_options.repeater.untitled') }}
              </p>
              <text-input
                :model-value="child.name"
                :name="`repeater_child_name_${child.id}`"
                :label="$t('editor.field_options.repeater.child_name')"
                :ui="{ slots: { input: '!text-base sm:!text-sm' } }"
                wrapper-class="mb-0"
                @update:model-value="updateChild(child, 'name', $event)"
              />
              <select-input
                :model-value="child.type"
                :name="`repeater_child_type_${child.id}`"
                :label="$t('editor.field_options.repeater.child_type')"
                :options="childTypeOptions"
                :searchable="false"
                :clearable="false"
                wrapper-class="mb-0"
                @update:model-value="onTypeChange(child, $event)"
              />

              <div class="space-y-3 py-1">
                <UCheckbox
                  :model-value="child.hidden"
                  :ui="childCheckboxUi"
                  :disabled="!!child.show_when"
                  :name="`repeater_child_hidden_${child.id}`"
                  :label="$t('editor.field_options.repeater.child_hidden')"
                  @update:model-value="updateChild(child, 'hidden', $event)"
                />
                <UCheckbox
                  v-if="child.type !== 'computed'"
                  :model-value="child.required"
                  :ui="childCheckboxUi"
                  :disabled="!!child.hidden"
                  :name="`repeater_child_required_${child.id}`"
                  :label="$t(child.show_when
                    ? 'editor.field_options.repeater.child_required_when_visible'
                    : 'editor.field_options.repeater.child_required')"
                  @update:model-value="updateChild(child, 'required', $event)"
                />
              </div>
              <p
                v-if="child.show_when"
                class="text-xs leading-relaxed text-ink-600 dark:text-neutral-300"
              >
                {{ $t('editor.field_options.repeater.condition_before_hiding') }}
              </p>
              <p
                v-if="child.hidden"
                class="text-xs leading-relaxed text-ink-600 dark:text-neutral-300"
              >
                {{ $t(child.type === 'computed'
                  ? 'editor.field_options.repeater.hidden_computed_help'
                  : 'editor.field_options.repeater.hidden_required_help') }}
              </p>

              <ComputedFieldOptions
                v-if="child.type === 'computed'"
                :key="`computed-${child.id}`"
                :field="child"
                :form="computedForm"
                embedded
              />
              <p
                v-if="child.type === 'computed'"
                class="text-xs leading-relaxed text-ink-600 dark:text-neutral-300"
              >
                {{ $t('editor.field_options.repeater.computed_scope_help') }}
              </p>

              <SelectOptionEditor
                v-if="child.type === 'select'"
                :key="`options-${child.id}`"
                :field="child"
                :workspace="planWorkspace"
                :repeater-id="field.id"
                class="-mx-4"
              />
              <RepeaterChildConditions
                :field="child"
                :repeater="field"
                :form="form"
                @change="touch"
              />

              <div class="flex flex-wrap items-center justify-between gap-2">
                <UButton
                  color="neutral"
                  variant="ghost"
                  icon="i-heroicons-arrow-up"
                  class="min-h-11"
                  :disabled="index === 0"
                  :aria-label="$t('editor.field_options.repeater.move_up')"
                  :label="$t('editor.field_options.repeater.move_up')"
                  @click="moveChild(index, -1)"
                />
                <UButton
                  color="error"
                  variant="ghost"
                  icon="i-heroicons-trash"
                  class="min-h-11"
                  :aria-label="$t('editor.field_options.repeater.remove_field', { name: child.name || $t('editor.field_options.repeater.untitled') })"
                  :label="$t('editor.field_options.repeater.remove_child')"
                  @click="removeChild(index)"
                />
              </div>
            </div>
          </template>
        </UCollapsible>
      </div>

      <UButton
        size="xs"
        color="neutral"
        variant="soft"
        icon="i-heroicons-plus"
        :disabled="!canAddField"
        @click="addChild"
      >
        {{ $t('editor.field_options.repeater.add_field') }}
        <ProTag
          v-if="additionRestriction"
          :scenario="additionRestriction.code"
          :plan="additionRestriction.target_plan"
          :allowed="false"
          :interactive="false"
        />
      </UButton>
      <p
        v-if="!canAddField"
        class="text-xs text-ink-500"
      >
        {{ $t('editor.field_options.repeater.at_field_limit', { max: maxChildFields }) }}
      </p>
    </div>

    <UAlert
      v-if="incompleteMessage"
      class="mt-3"
      color="warning"
      variant="subtle"
      :description="incompleteMessage"
    />
    <UAlert
      v-else-if="availabilityWarning"
      class="mt-3"
      color="warning"
      variant="subtle"
      :description="availabilityWarning"
    />

    <div class="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
      <text-input
        v-model="field.add_label"
        name="repeater_add_label"
        :label="$t('editor.field_options.repeater.add_label')"
        :placeholder="$t('forms.repeaterInput.add')"
        :ui="{ slots: { input: '!text-base sm:!text-sm' } }"
        wrapper-class="mb-0"
      />
      <text-input
        v-model="field.entry_label"
        name="repeater_entry_label"
        :label="$t('editor.field_options.repeater.entry_label')"
        :placeholder="$t('forms.repeaterInput.entry')"
        :ui="{ slots: { input: '!text-base sm:!text-sm' } }"
        wrapper-class="mb-0"
      />
    </div>

    <!--
      Limits and totals stay closed. Most groups need neither, and a panel that
      opens on six numeric settings makes the common case look complicated.
    -->
    <UCollapsible class="mt-4">
      <UButton
        color="neutral"
        variant="link"
        size="xs"
        class="min-h-11 px-0"
        trailing-icon="i-heroicons-chevron-down-20-solid"
        :label="$t('editor.field_options.repeater.limits_title')"
      />
      <template #content>
        <div class="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-2">
          <text-input
            v-model="field.min_entries"
            name="repeater_min_entries"
            native-type="number"
            :min="0"
            :max="maxEntries"
            :label="$t('editor.field_options.repeater.min_entries')"
            :help="$t('editor.field_options.repeater.min_entries_help')"
            :ui="{ slots: { input: '!text-base sm:!text-sm' } }"
            wrapper-class="mb-0"
          />
          <text-input
            v-model="field.max_entries"
            name="repeater_max_entries"
            native-type="number"
            :min="1"
            :max="entriesCeiling"
            :label="$t('editor.field_options.repeater.max_entries')"
            :help="$t('editor.field_options.repeater.max_entries_help', { ceiling: entriesCeiling })"
            :ui="{ slots: { input: '!text-base sm:!text-sm' } }"
            wrapper-class="mb-0"
          />
        </div>
      </template>
    </UCollapsible>

    <div class="mt-4 border-t border-neutral-200 pt-4 dark:border-neutral-700">
      <UCheckbox
        v-model="totalsEnabled"
        :ui="childCheckboxUi"
        name="repeater_totals_enabled"
        :label="$t('editor.field_options.repeater.totals_enabled')"
        :disabled="!totalOptions.length"
      />
      <p
        v-if="!totalOptions.length"
        class="mt-1 text-xs text-ink-500"
      >
        {{ $t('editor.field_options.repeater.totals_need_number') }}
      </p>

      <div
        v-if="totalsEnabled && totalOptions.length"
        class="mt-3 space-y-3"
      >
        <select-input
          v-model="field.total_field"
          name="repeater_total_field"
          :label="$t('editor.field_options.repeater.total_field')"
          :options="totalOptions"
          :searchable="false"
          :clearable="false"
          wrapper-class="mb-0"
        />
        <text-input
          v-model="field.total_label"
          name="repeater_total_label"
          :label="$t('editor.field_options.repeater.total_label')"
          :placeholder="$t('forms.repeaterInput.total')"
          :ui="{ slots: { input: '!text-base sm:!text-sm' } }"
          wrapper-class="mb-0"
        />

        <!--
          Only once there is something to total. Asking which field an
          unspecified total must match is a question with no meaning yet.
        -->
        <template v-if="field.total_field">
          <UCheckbox
            v-model="matchEnabled"
            :ui="childCheckboxUi"
            name="repeater_total_match_enabled"
            :label="$t('editor.field_options.repeater.total_must_equal')"
            :disabled="!comparisonOptions.length"
          />
          <p
            v-if="!comparisonOptions.length"
            class="text-xs text-ink-500"
          >
            {{ $t('editor.field_options.repeater.total_needs_sibling') }}
          </p>
          <select-input
            v-if="matchEnabled && comparisonOptions.length"
            v-model="field.total_must_equal"
            name="repeater_total_must_equal"
            :label="$t('editor.field_options.repeater.total_must_equal_field')"
            :help="$t('editor.field_options.repeater.total_must_equal_help')"
            :options="comparisonOptions"
            :searchable="false"
            :clearable="false"
            wrapper-class="mb-0"
          />
        </template>
      </div>
    </div>

    <!--
      Creating a group changes nothing downstream, so say where the row-per-item
      behaviour actually lives instead of letting an owner assume it followed.
    -->
    <p class="mt-4 text-xs text-ink-500">
      {{ $t('editor.field_options.repeater.reporting_hint') }}
    </p>
  </FieldSettingsGroup>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import FieldSettingsGroup from './FieldSettingsGroup.vue'
import SelectOptionEditor from './SelectOptionEditor.vue'
import ProTag from '~/components/app/ProTag.vue'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import { minimumTierForPlanLimit } from '~/lib/plan/limit-gates'
import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import ComputedFieldOptions from './ComputedFieldOptions.vue'
import RepeaterChildConditions from './RepeaterChildConditions.vue'
import {
  REPEATER_ALLOWED_CHILD_TYPES,
  REPEATER_ENTRIES_CEILING,
  REPEATER_MAX_CHILD_FIELDS,
  repeaterConfig,
  repeaterDefinitionAvailability,
  repeaterPlanFieldCount,
} from '~/lib/forms/repeater.js'
import {
  REPEATER_STARTERS,
  blankChildField,
  canAddChildField,
  starterFields,
  totalCandidates,
  totalComparisonCandidates,
  repeaterReferenceProperties
} from '~/lib/forms/repeater-authoring.js'

/**
 * Settings for the `repeater` field.
 *
 * Writes straight onto the field, like every other panel in this folder — the
 * editor's autosave watches the form object, and a panel that kept its own
 * copy would save the copy's shape and lose everything else.
 */
const props = defineProps({
  field: { type: Object, required: true },
  form: { type: Object, required: false, default: null },
  selectedChildId: { type: String, default: null },
})
const emit = defineEmits(['active-child-change'])

const { t } = useI18n()
const childCheckboxUi = {
  root: 'relative isolate min-h-11 items-center',
  base: 'relative z-10',
  wrapper: 'flex-1',
  label: "before:absolute before:inset-0 before:content-['']",
}
const { current: workspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(props.form, workspace.value))
const repeaterAvailable = useFeatureFlagRef('repeatable_groups', true)

const starters = REPEATER_STARTERS
const maxChildFields = REPEATER_MAX_CHILD_FIELDS
const entriesCeiling = REPEATER_ENTRIES_CEILING

/**
 * The container has to exist before anything writes into it, and seeding it
 * here rather than inside a computed keeps a getter from invalidating itself.
 * Guarded on the type: `<script setup>` runs for whichever field the author
 * opened, so an unguarded seed would put an empty `repeater` key onto every
 * text and date field in the form and autosave it.
 */
function ensureContainer() {
  if (props.field?.type !== 'repeater' || !repeaterAvailable.value) return
  if (!props.field.repeater || typeof props.field.repeater !== 'object') {
    props.field.repeater = { fields: [] }
  }
  if (!Array.isArray(props.field.repeater.fields)) props.field.repeater.fields = []
}

watch([() => props.field, repeaterAvailable], ensureContainer, { immediate: true })

const config = computed(() => repeaterConfig(props.field))
const childFields = computed(() => (
  Array.isArray(props.field?.repeater?.fields) ? props.field.repeater.fields : []
))
const expandedChildIds = ref([])
watch(() => props.field?.id, () => {
  const incomplete = childFields.value.find(child => !child.name?.trim()
    || (child.type === 'select' && !(child.select?.options || []).length))
  expandedChildIds.value = incomplete ? [incomplete.id] : []
}, { immediate: true })

const activeChildId = computed(() => childFields.value.find(child => (
  expandedChildIds.value.includes(child.id)
))?.id ?? null)
watch([() => props.field?.id, activeChildId], ([repeaterId, fieldId]) => {
  emit('active-child-change', { repeaterId, fieldId })
}, { immediate: true })

function setChildOpen(id, open) {
  expandedChildIds.value = open
    ? [id]
    : expandedChildIds.value.filter(candidate => candidate !== id)
}

function focusChild(id) {
  setChildOpen(id, true)
  nextTick().then(() => {
    if (typeof document === 'undefined') return
    const container = document.getElementById(`repeater-child-${props.field.id}-${id}`)
    const target = container?.querySelector('input:not([disabled])') || container
    target?.focus({ preventScroll: true })
    target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  })
}

watch(() => props.selectedChildId, (id) => {
  if (id && childFields.value.some(child => child.id === id)) focusChild(id)
}, { immediate: true })
const maxEntries = computed(() => config.value.maxEntries)
const canAddField = computed(() => canAddChildField(props.field))
const additionRestriction = computed(() => (
  canAddField.value ? childFieldsRestriction([...childFields.value, { type: 'text' }]) : null
))
const starterRestrictions = computed(() => Object.fromEntries(
  starters.map(starter => [starter.id, childFieldsRestriction(starter.fields())]),
))

function childFieldsRestriction(fields) {
  if (!useFeatureFlag('billing.enabled')) return null

  const limit = planWorkspace.value?.limits?.fields_per_form
  if (limit === undefined || limit === null) return null

  // Creation/duplication is gated centrally. Editing a saved group is
  // grandfathered, but adding child questions still consumes the field quota.
  const otherFields = (props.form?.properties || []).filter(property => (
    property && property.id !== props.field.id && !property.type?.startsWith('nf-')
  ))
  const current = otherFields.reduce((count, property) => count + repeaterPlanFieldCount(property), 0)
    + repeaterPlanFieldCount({ ...props.field, repeater: { ...(props.field.repeater || {}), fields } })
  if (current <= Number(limit)) return null

  return {
    type: 'plan_limit',
    code: 'fields_per_form',
    limit: Number(limit),
    current,
    target_plan: minimumTierForPlanLimit('fields_per_form', current, {
      matrix: useFeatureFlag('plans') || undefined,
      currentTier: planWorkspace.value?.plan_tier,
    }),
  }
}

function guardChildFields(fields) {
  const restriction = childFieldsRestriction(fields)
  if (!restriction) return true
  openPlanLimitUpgrade(restriction)
  return false
}

const childTypeOptions = computed(() => REPEATER_ALLOWED_CHILD_TYPES.map(type => ({
  value: type,
  name: t(`editor.field_options.repeater.child_types.${type}`),
})))

const totalOptions = computed(() => totalCandidates(props.field).map(child => ({
  value: child.id,
  name: child.name || t('editor.field_options.repeater.untitled'),
})))

const comparisonOptions = computed(() => (
  totalComparisonCandidates(props.form?.properties, props.field?.id).map(sibling => ({
    value: sibling.id,
    name: sibling.name || t('editor.field_options.repeater.untitled'),
  }))
))

const computedForm = computed(() => ({
  ...(props.form || {}),
  properties: repeaterReferenceProperties(props.form?.properties, props.field),
  entryFieldIds: childFields.value.map(child => child.id),
}))

const incompleteMessage = computed(() => {
  if (!childFields.value.length) return t('editor.field_options.repeater.no_fields')
  if (childFields.value.some(child => !child.name?.trim())) {
    return t('editor.field_options.repeater.unnamed_field')
  }
  if (!childFields.value.some(child => child.type !== 'computed' && !child.hidden)) {
    return t('editor.field_options.repeater.needs_visible_input')
  }

  const emptyDropdown = childFields.value.find(
    child => child.type === 'select' && !(child.select?.options || []).length
  )
  if (emptyDropdown) {
    return t('editor.field_options.repeater.empty_dropdown', {
      name: emptyDropdown.name || t('editor.field_options.repeater.untitled'),
    })
  }

  return null
})
const availabilityWarning = computed(() => {
  const availability = repeaterDefinitionAvailability(props.field)
  return availability.requiresInput && availability.hasInput && !availability.hasUnconditionalInput
    ? t('editor.field_options.repeater.required_conditional_help')
    : null
})

/**
 * Nudges the field object so watchers relying on identity see the edit. Direct
 * writes into an array member are reactive, but the editor's autosave compares
 * a serialised snapshot and a name typed one character at a time otherwise
 * only reaches it on the next unrelated change.
 */
function touch() {
  props.field.repeater = { ...props.field.repeater, fields: [...childFields.value] }
}

function updateChild(child, key, value) {
  if (key === 'hidden' && value && child.show_when) return
  child[key] = key === 'required' && child.hidden ? false : value
  if (key === 'hidden' && value) child.required = false
  touch()
}

function applyStarter(starterId) {
  const fields = starterFields(starterId, t)
  if (!guardChildFields(fields)) return
  props.field.repeater = {
    ...(props.field.repeater || {}),
    fields,
  }
  if (fields.length) focusChild(fields[0].id)
}

function addChild() {
  if (!canAddField.value) return
  const fields = [...childFields.value, blankChildField('text')]
  if (!guardChildFields(fields)) return
  props.field.repeater = {
    ...(props.field.repeater || {}),
    fields,
  }
  focusChild(fields[fields.length - 1].id)
}

function removeChild(index) {
  const removed = childFields.value[index]
  const next = childFields.value.filter((_, i) => i !== index)
  props.field.repeater = { ...(props.field.repeater || {}), fields: next }
  expandedChildIds.value = expandedChildIds.value.filter(id => id !== removed?.id)

  // A total pointing at a field that no longer exists would be checked against
  // nothing and silently pass.
  if (removed?.id && props.field.total_field === removed.id) clearTotals()
}

function moveChild(index, delta) {
  const target = index + delta
  if (target < 0 || target >= childFields.value.length) return

  const next = [...childFields.value]
  const [moved] = next.splice(index, 1)
  next.splice(target, 0, moved)
  props.field.repeater = { ...(props.field.repeater || {}), fields: next }
}

/**
 * Changing a child's type keeps its id, so answers already collected under it
 * stay attached to the same column. Only the type-specific baggage is dropped.
 */
function onTypeChange(child, type) {
  child.type = type
  if (type === 'select') {
    if (!child.select || typeof child.select !== 'object') child.select = { options: [] }
  } else {
    delete child.select
  }

  if (type === 'computed') {
    child.formula ??= ''
    child.mode ??= 'number'
    child.required = false
    delete child.prefill
  }
  if (!['number', 'computed'].includes(type) && props.field.total_field === child.id) clearTotals()
  touch()
}

function clearTotals() {
  props.field.total_field = null
  props.field.total_must_equal = null
  props.field.total_label = null
}

const totalsEnabled = computed({
  get: () => !!props.field.total_field,
  set: (value) => {
    if (value) {
      props.field.total_field = totalOptions.value[0]?.value ?? null
      return
    }
    clearTotals()
  },
})

const matchEnabled = computed({
  get: () => !!props.field.total_must_equal,
  set: (value) => {
    props.field.total_must_equal = value ? (comparisonOptions.value[0]?.value ?? null) : null
  },
})

/**
 * A total whose field was retyped or deleted outside this panel — through the
 * AI editor, or an imported definition — would otherwise sit there pointing at
 * nothing, and the group would validate against a comparison that never runs.
 */
watch(totalOptions, (options) => {
  if (!repeaterAvailable.value) return
  if (!props.field.total_field) return
  if (!options.some(option => option.value === props.field.total_field)) clearTotals()
})

watch(comparisonOptions, (options) => {
  if (props.field.total_must_equal && !options.some(option => option.value === props.field.total_must_equal)) {
    props.field.total_must_equal = null
  }
})
</script>
