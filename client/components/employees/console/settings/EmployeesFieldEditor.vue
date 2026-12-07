<template>
  <div class="space-y-2" :data-testid="nested ? 'employees-field-editor-nested' : 'employees-field-editor'">
    <p v-if="!fields.length" class="rounded-xl bg-ink-50/70 px-4 py-4 text-sm text-ink-600">
      {{ nested ? t('employees.settings.fields_empty_nested') : t('employees.settings.fields_empty') }}
    </p>

    <TransitionGroup v-else tag="ol" name="emp-field" class="relative space-y-2" :aria-label="t('employees.settings.fields_label')">
      <li
        v-for="(field, i) in fields"
        :key="field.id"
        class="rounded-xl border bg-white"
        :class="openId === field.id ? 'border-ink-300 shadow-sm' : 'border-ink-200/80'"
      >
        <div class="flex items-center gap-2 px-3 py-2">
          <UIcon :name="typeIcon(field.type)" class="h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
          <button
            type="button"
            class="min-w-0 flex-1 truncate rounded text-start text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
            :aria-expanded="openId === field.id"
            @click="toggle(field.id)"
          >
            <span class="font-medium text-ink-900">{{ fieldTitle(field) }}</span>
            <span class="text-ink-500"> · {{ t(`employees.settings.field_type.${typeKey(field.type)}`) }}</span>
            <span v-if="field.required" class="text-ink-500"> · {{ t('employees.settings.field_required_short') }}</span>
            <span v-if="field.visible_when?.field" class="text-ink-500"> · {{ t('employees.settings.field_conditional_short') }}</span>
          </button>
          <div class="flex shrink-0 items-center">
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-heroicons-arrow-up"
              :disabled="i === 0"
              :aria-label="t('employees.settings.field_up', { name: fieldTitle(field) })"
              @click="move(i, -1)"
            />
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-heroicons-arrow-down"
              :disabled="i === fields.length - 1"
              :aria-label="t('employees.settings.field_down', { name: fieldTitle(field) })"
              @click="move(i, 1)"
            />
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-heroicons-trash"
              :aria-label="t('employees.settings.field_remove', { name: fieldTitle(field) })"
              @click="remove(i)"
            />
          </div>
        </div>

        <div v-if="openId === field.id" class="space-y-4 border-t border-ink-100 px-3 py-3">
          <div class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
            <UFormField v-if="field.type !== 'nf-text'" :label="field.type === 'checkbox' ? t('employees.settings.field_declaration') : t('employees.settings.field_name')">
              <UInput v-model="field.name" :dir="fieldDir(field.name)" class="w-full" maxlength="500" />
            </UFormField>
            <UFormField v-else :label="t('employees.settings.field_content')" :help="t('employees.settings.field_content_help')">
              <UTextarea v-model="field.content" :dir="fieldDir(field.content)" class="w-full" :rows="3" autoresize />
            </UFormField>
            <UFormField :label="t('employees.settings.field_type_label')">
              <USelect :model-value="field.type" :items="typeItems" class="w-full" @update:model-value="(type) => changeType(field, type)" />
            </UFormField>
          </div>

          <div v-if="field.type !== 'nf-text'" class="flex flex-wrap gap-x-6 gap-y-2">
            <USwitch v-model="field.required" :label="t('employees.settings.field_required')" />
            <USwitch v-if="field.type === 'text'" v-model="field.multi_lines" :label="t('employees.settings.field_multi_lines')" />
            <USwitch v-if="field.type === 'select'" :model-value="Boolean(field.multiple)" :label="t('employees.settings.field_multiple')" @update:model-value="(on) => setMultiple(field, on)" />
          </div>

          <div v-if="field.type !== 'nf-text' && field.type !== 'checkbox'" class="grid gap-3 sm:grid-cols-2">
            <UFormField :label="t('employees.settings.field_help')">
              <UInput v-model="field.help" :dir="fieldDir(field.help)" class="w-full" />
            </UFormField>
            <UFormField v-if="hasPlaceholder(field.type)" :label="t('employees.settings.field_placeholder')">
              <UInput v-model="field.placeholder" :dir="fieldDir(field.placeholder)" class="w-full" />
            </UFormField>
          </div>

          <UFormField v-if="field.type === 'select'" :label="t('employees.settings.field_options')" :help="t('employees.settings.field_options_help')">
            <UTextarea
              :model-value="optionsText(field)"
              :dir="fieldDir(optionsText(field))"
              class="w-full"
              :rows="3"
              autoresize
              @update:model-value="(text) => setOptions(field, text)"
            />
          </UFormField>

          <!-- A repeater's own fields, and how many rows it takes. -->
          <div v-if="field.type === 'repeater'" class="space-y-3 rounded-lg bg-ink-50/60 p-3">
            <div class="grid gap-3 sm:grid-cols-4">
              <UFormField :label="t('employees.settings.repeater_min')">
                <UInput v-model.number="field.repeater.min_entries" type="number" min="0" dir="ltr" class="w-full tabular-nums" />
              </UFormField>
              <UFormField :label="t('employees.settings.repeater_max')">
                <UInput v-model.number="field.repeater.max_entries" type="number" min="1" dir="ltr" class="w-full tabular-nums" />
              </UFormField>
              <UFormField :label="t('employees.settings.repeater_item_label')">
                <UInput v-model="field.repeater.item_label" :dir="fieldDir(field.repeater.item_label)" class="w-full" :placeholder="t('employees.settings.repeater_item_label_placeholder')" />
              </UFormField>
              <UFormField :label="t('employees.settings.repeater_add_label')">
                <UInput v-model="field.repeater.add_label" :dir="fieldDir(field.repeater.add_label)" class="w-full" :placeholder="t('employees.settings.repeater_add_label_placeholder')" />
              </UFormField>
            </div>
            <p class="text-xs font-medium text-ink-600">{{ t('employees.settings.repeater_fields') }}</p>
            <EmployeesFieldEditor v-model="field.repeater.fields" nested />
          </div>

          <!-- Our one condition: show this field only when an earlier answer is X. -->
          <div v-if="!nested && conditionSources(i).length" class="grid gap-3 sm:grid-cols-2">
            <UFormField :label="t('employees.settings.field_visible_when')">
              <USelect
                :model-value="field.visible_when?.field ?? ALWAYS"
                :items="[{ label: t('employees.settings.field_always'), value: ALWAYS }, ...conditionSources(i)]"
                class="w-full"
                @update:model-value="(id) => setCondition(field, id)"
              />
            </UFormField>
            <UFormField v-if="field.visible_when?.field" :label="t('employees.settings.field_equals')">
              <USelect
                :model-value="conditionValue(field)"
                :items="conditionValues(field.visible_when.field)"
                class="w-full"
                @update:model-value="(value) => setConditionValue(field, value)"
              />
            </UFormField>
          </div>
        </div>
      </li>
    </TransitionGroup>

    <UDropdownMenu v-if="fields.length < MAX_FIELDS" :items="addItems" :content="{ align: 'start' }">
      <UButton color="neutral" variant="outline" size="sm" icon="i-heroicons-plus" :label="t('employees.settings.field_add')" />
    </UDropdownMenu>
  </div>
</template>

<script setup>
/**
 * The questions a fill station asks (spec §5): add, reorder and remove
 * fields, set what each needs, and the one condition we support. Fields keep
 * any keys they arrived with (an import may carry more than we edit).
 */
import { computed, ref } from 'vue'
import { FIELD_TYPES } from '~/lib/employees/fields'
import { fieldDir } from '~/lib/bidi.js'

const MAX_FIELDS = 80
const ALWAYS = '__always__'
const NESTED_TYPES = FIELD_TYPES.filter((type) => type !== 'repeater' && type !== 'nf-text')
const ICONS = {
  'text': 'i-heroicons-bars-3-bottom-right',
  'number': 'i-heroicons-hashtag',
  'date': 'i-heroicons-calendar',
  'email': 'i-heroicons-at-symbol',
  'phone_number': 'i-heroicons-phone',
  'select': 'i-heroicons-list-bullet',
  'checkbox': 'i-heroicons-check-circle',
  'nf-text': 'i-heroicons-document-text',
  'repeater': 'i-heroicons-squares-plus',
}

const props = defineProps({
  nested: { type: Boolean, default: false },
})

const model = defineModel({ type: Array, default: () => [] })

const { t } = useI18n()
const openId = ref(null)

const fields = computed(() => model.value ?? [])
const allowedTypes = computed(() => (props.nested ? NESTED_TYPES : FIELD_TYPES))

function typeKey(type) {
  return type === 'nf-text' ? 'static' : type
}

function typeIcon(type) {
  return ICONS[type] ?? ICONS.text
}

const typeItems = computed(() => allowedTypes.value.map((type) => ({ label: t(`employees.settings.field_type.${typeKey(type)}`), value: type })))

const addItems = computed(() => [allowedTypes.value.map((type) => ({
  label: t(`employees.settings.field_type.${typeKey(type)}`),
  icon: typeIcon(type),
  onSelect: () => add(type),
}))])

function fieldTitle(field) {
  if (field.type === 'nf-text') return String(field.content ?? '').replace(/<[^>]+>/g, ' ').trim().slice(0, 60) || t('employees.settings.field_type.static')
  return field.name?.trim() || t('employees.settings.field_untitled')
}

function hasPlaceholder(type) {
  return ['text', 'number', 'email', 'phone_number'].includes(type)
}

function newId() {
  return globalThis.crypto?.randomUUID?.() ?? `f_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

function shape(field, type) {
  const next = { ...field, type }
  if (type === 'select' && !next.select) next.select = { options: [] }
  if (type === 'repeater' && !next.repeater) next.repeater = { fields: [], min_entries: 1, max_entries: null, add_label: '', item_label: '' }
  if (type === 'nf-text') {
    next.content = next.content ?? ''
    next.required = false
  }
  return next
}

function add(type) {
  const field = shape({ id: newId(), name: '', required: false, help: '', placeholder: '' }, type)
  model.value = [...fields.value, field]
  openId.value = field.id
}

function toggle(id) {
  openId.value = openId.value === id ? null : id
}

function move(index, delta) {
  const target = index + delta
  if (target < 0 || target >= fields.value.length) return
  const next = [...fields.value]
  const [field] = next.splice(index, 1)
  next.splice(target, 0, field)
  model.value = next
}

function remove(index) {
  const removed = fields.value[index]
  model.value = fields.value
    .filter((_, i) => i !== index)
    // A condition on a removed field would hide its dependant for good.
    .map((field) => (field.visible_when?.field === removed.id ? { ...field, visible_when: null } : field))
  if (openId.value === removed.id) openId.value = null
}

function changeType(field, type) {
  const index = fields.value.indexOf(field)
  if (index < 0) return
  const next = [...fields.value]
  next[index] = shape(field, type)
  model.value = next
}

function optionsText(field) {
  return (field.select?.options ?? []).map((option) => option.name).join('\n')
}

function setOptions(field, text) {
  const previous = new Map((field.select?.options ?? []).map((option) => [option.name, option.id]))
  const names = String(text ?? '').split('\n').map((line) => line.trim())
  // Keep the trailing empty line while typing; drop empties otherwise.
  const options = names
    .filter((name, i) => name || i === names.length - 1)
    .map((name) => ({ id: previous.get(name) ?? (name || newId()), name }))
  field.select = { ...(field.select ?? {}), options }
}

function setMultiple(field, on) {
  field.multiple = on
  field.select = { ...(field.select ?? { options: [] }), multiple: on }
}

/** Earlier fields with a fixed set of answers can drive a condition. */
function conditionSources(index) {
  return fields.value
    .slice(0, index)
    .filter((field) => ['select', 'checkbox'].includes(field.type))
    .map((field) => ({ label: fieldTitle(field), value: field.id }))
}

function conditionValues(sourceId) {
  const source = fields.value.find((field) => field.id === sourceId)
  if (source?.type === 'checkbox') {
    return [
      { label: t('employees.settings.field_checked'), value: 'true' },
      { label: t('employees.settings.field_unchecked'), value: 'false' },
    ]
  }
  return (source?.select?.options ?? []).filter((option) => option.name).map((option) => ({ label: option.name, value: option.name }))
}

function conditionValue(field) {
  const equals = field.visible_when?.equals
  if (typeof equals === 'boolean') return String(equals)
  return equals ?? undefined
}

function setCondition(field, id) {
  if (id === ALWAYS) {
    field.visible_when = null
    return
  }
  const first = conditionValues(id)[0]?.value
  field.visible_when = { field: id, equals: toEquals(id, first) }
}

function setConditionValue(field, value) {
  field.visible_when = { ...field.visible_when, equals: toEquals(field.visible_when.field, value) }
}

function toEquals(sourceId, value) {
  const source = fields.value.find((field) => field.id === sourceId)
  if (source?.type === 'checkbox') return value === 'true'
  return value ?? ''
}
</script>

<style scoped>
.emp-field-move {
  transition: transform var(--dur) var(--ease-out);
}

.emp-field-enter-active {
  transition: opacity var(--dur) var(--ease-out), transform var(--dur) var(--ease-out);
}

.emp-field-leave-active {
  transition: opacity var(--dur-fast) var(--ease-out);
  position: absolute;
  inset-inline: 0;
}

.emp-field-enter-from {
  opacity: 0;
  transform: translateY(-4px);
}

.emp-field-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .emp-field-move,
  .emp-field-enter-active {
    transition: opacity var(--dur-fast) linear;
  }

  .emp-field-enter-from {
    transform: none;
  }
}
</style>
