<template>
  <div
    v-if="memory?.canOffer(field)"
    class="my-1.5 min-w-0 px-2 text-base"
    data-testid="remembered-field-control"
    :data-field-id="field.id"
  >
    <p v-if="memory.isPreview.value" class="text-neutral-600 dark:text-neutral-300">
      {{ copy('preview') }}
    </p>
    <template v-else>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span
          v-if="status.unchanged"
          ref="savedSummary"
          tabindex="-1"
          class="inline-flex min-h-11 items-center text-neutral-700 outline-offset-2 focus-visible:outline-2 dark:text-neutral-200"
        >
          {{ copy('current_saved') }}
        </span>
        <button
          v-else
          ref="saveButton"
          type="button"
          :class="actionClass"
          :disabled="!status.canSave"
          :aria-describedby="helpId"
          :aria-label="copy(status.saved ? 'update_aria' : 'save_aria', { field: field.name })"
          @click="save"
        >
          {{ copy(status.saved ? 'update' : 'save') }}
        </button>
        <button
          v-if="status.saved || status.error === 'corrupt'"
          type="button"
          :class="actionClass"
          :aria-label="copy('forget_aria', { field: field.name })"
          @click="forget"
        >
          {{ copy('forget') }}
        </button>
      </div>
      <p :id="helpId" ref="help" tabindex="-1" class="text-base leading-relaxed text-neutral-600 outline-offset-2 focus-visible:outline-2 dark:text-neutral-300">
        {{ copy('help', { days: REMEMBERED_FIELD_DAYS, max: status.limit }) }}
        <template v-if="listedOnly">
          {{ copy('help_listed_only') }}
        </template>
      </p>
      <p v-if="status.error" role="alert" class="mt-1 text-base text-red-700 dark:text-red-300">
        {{ copy(`error_${status.error}`) }}
      </p>
      <p v-if="status.announcement" role="status" class="mt-1 text-base text-neutral-600 dark:text-neutral-300">
        {{ copy(status.announcement) }}
      </p>
    </template>
  </div>
</template>

<script setup>
import { REMEMBERED_FIELD_DAYS, isRememberedChoice } from '~/lib/forms/remembered-fields.js'

const props = defineProps({
  field: { type: Object, required: true },
  memory: { type: Object, default: null },
})
const { t } = useI18n()
const helpId = useId()
const status = computed(() => props.memory?.stateFor(props.field) ?? {})
const isChoice = computed(() => isRememberedChoice(props.field))
// Typed "other" and created answers are not on the list, so they cannot be saved.
const listedOnly = computed(() => isChoice.value && (props.field.allow_other === true || props.field.allow_creation === true))
// "ערך" is masculine and "בחירה" feminine, so a choice field needs its own sentences, not a swapped noun.
const copy = (key, params) => t(
  isChoice.value && key !== 'error_unavailable' ? `forms.remembered_field.choice.${key}` : `forms.remembered_field.${key}`,
  params ?? {},
)
const actionClass = 'min-h-11 max-w-full cursor-pointer break-words rounded-sm px-0 text-start text-base text-neutral-700 underline decoration-neutral-400 underline-offset-4 outline-offset-2 hover:decoration-current focus-visible:outline-2 disabled:cursor-default disabled:opacity-60 dark:text-neutral-200'
const savedSummary = ref(null)
const saveButton = ref(null)
const help = ref(null)

function save() {
  props.memory.save(props.field)
  if (!status.value.error) nextTick(() => savedSummary.value?.focus())
}

function forget() {
  props.memory.forget(props.field)
  if (!status.value.error) nextTick(() => {
    if (saveButton.value && !saveButton.value.disabled) saveButton.value.focus()
    else help.value?.focus()
  })
}
</script>
