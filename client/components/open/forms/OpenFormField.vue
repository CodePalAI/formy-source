<template>
  <div
    v-if="!isFieldHidden"
    :id="'block-' + field.id"
    :data-testid="`open-form-field-${field.id}`"
    ref="form-block"
    class="px-2"
    :class="[
      {
        'nffield-wrap group/nffield relative box-border rounded-lg border border-transparent transition-[box-shadow,background-color,border-color] duration-200 ease-out hover:bg-blue-50/30 hover:ring-1 hover:ring-inset hover:ring-blue-200/70 hover:z-10 focus-within:bg-blue-50/30 focus-within:ring-1 focus-within:ring-inset focus-within:ring-blue-200/70 focus-within:z-10 dark:hover:bg-blue-950/40 dark:hover:ring-blue-900/60 dark:focus-within:bg-blue-950/40 dark:focus-within:ring-blue-900/60': isAdminPreview,
        'cursor-pointer': workingFormStore.showEditFieldSidebar && isAdminPreview,
        'bg-blue-50/60 ring-2 ring-inset ring-blue-400/70 hover:!bg-blue-50/60 dark:bg-blue-950/50 dark:ring-blue-700/70 dark:hover:!bg-blue-950/50': beingEdited,
      }]"
    @click="setFieldAsSelected"
    @dblclick="fieldDoubleClick"
  >
    <div
      class="-m-[1px] w-full max-w-full mx-auto"
      :class="{'relative':isAdminPreview}"
    >
      <div
        v-if="isAdminPreview"
        class="nffield-toolbar absolute -bottom-1 start-1/2 ltr:-translate-x-1/2 rtl:translate-x-1/2 translate-y-full lg:bottom-0 lg:top-1 lg:-start-1 lg:translate-y-0 ltr:lg:-translate-x-full rtl:lg:translate-x-full opacity-0 pointer-events-none transition-opacity duration-200 ease-out z-10 group-hover/nffield:opacity-100 group-hover/nffield:pointer-events-auto group-focus-within/nffield:opacity-100 group-focus-within/nffield:pointer-events-auto"
      >
        <div
          class="flex lg:flex-col items-center gap-0.5 p-1 rounded-xl bg-white/95 dark:bg-neutral-900/90 backdrop-blur-sm ring-1 ring-black/5 dark:ring-white/10 shadow-md"
        >
          <button
            type="button"
            class="nffield-action group/btn relative inline-flex h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center rounded-lg text-neutral-500 dark:text-neutral-300 transition-[color,background-color,transform] duration-150 ease-out hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/60 dark:hover:text-blue-300 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-1 focus-visible:ring-offset-white dark:focus-visible:ring-offset-neutral-900"
            :aria-label="$t('editor.form_field.add_new_field')"
            @click.stop.prevent="openAddFieldSidebar"
          >
            <UTooltip
              arrow
              :text="$t('editor.form_field.add_new_field')"
              :content="{ side: tooltipSide }"
              :ui="{ container: 'z-50' }"
            >
              <Icon
                name="heroicons:plus-20-solid"
                class="w-[18px] h-[18px] transition-transform duration-200 ease-out group-hover/btn:rotate-90 group-hover/btn:scale-110"
              />
            </UTooltip>
          </button>
          <button
            type="button"
            class="nffield-action group/btn relative inline-flex h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center rounded-lg text-neutral-500 dark:text-neutral-300 transition-[color,background-color,transform] duration-150 ease-out hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/60 dark:hover:text-blue-300 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-1 focus-visible:ring-offset-white dark:focus-visible:ring-offset-neutral-900"
            :aria-label="$t('editor.form_field.edit_field_settings')"
            @click.stop.prevent="editFieldOptions"
          >
            <UTooltip
              arrow
              :text="$t('editor.form_field.edit_field_settings')"
              :content="{ side: tooltipSide }"
              :ui="{ container: 'z-50' }"
            >
              <Icon
                name="heroicons:cog-8-tooth-20-solid"
                class="w-[18px] h-[18px] transition-transform duration-300 ease-out group-hover/btn:rotate-45"
              />
            </UTooltip>
          </button>
          <button
            type="button"
            class="nffield-action group/btn relative inline-flex h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center rounded-lg text-rose-500 dark:text-rose-400 transition-[color,background-color,transform] duration-150 ease-out hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-300 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-1 focus-visible:ring-offset-white dark:focus-visible:ring-offset-neutral-900"
            :aria-label="$t('editor.form_field.delete_field')"
            @click.stop.prevent="removeField"
          >
            <UTooltip
              arrow
              :text="$t('editor.form_field.delete_field')"
              :content="{ side: tooltipSide }"
              :ui="{ container: 'z-50' }"
            >
              <Icon
                name="heroicons:trash-20-solid"
                class="w-[18px] h-[18px] transition-transform duration-200 ease-out group-hover/btn:-translate-y-0.5 group-hover/btn:-rotate-6"
              />
            </UTooltip>
          </button>
        </div>
      </div>
      <div v-if="field">
        <BlockRenderer :block="field" :form-manager="formManager" />
      </div>

      <div
        v-if="isAdminPreview"
        class="nffield-drag absolute end-0 top-0 h-full w-5 ltr:translate-x-full rtl:-translate-x-full flex flex-col justify-center ps-1 pt-3 opacity-0 pointer-events-none transition-opacity duration-200 ease-out z-10 group-hover/nffield:opacity-100 group-hover/nffield:pointer-events-auto group-focus-within/nffield:opacity-100 group-focus-within/nffield:pointer-events-auto"
      >
        <div
          class="handle group/drag flex items-center justify-center h-10 min-h-[40px] rounded-lg bg-white/95 dark:bg-neutral-900/90 backdrop-blur-sm ring-1 ring-black/5 dark:ring-white/10 shadow-sm text-neutral-400 dark:text-neutral-500 cursor-grab active:cursor-grabbing transition-[color,background-color,transform] duration-150 ease-out hover:text-blue-600 hover:bg-blue-50 dark:hover:text-blue-300 dark:hover:bg-blue-950/60 active:scale-95"
        >
          <Icon
            name="heroicons:ellipsis-vertical-20-solid"
            class="h-[18px] w-[18px] block shrink-0 transition-transform duration-150 ease-out group-hover/drag:scale-110"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { FormMode, createFormModeStrategy } from "~/lib/forms/FormModeStrategy.js"
import { useWorkingFormStore } from '~/stores/working_form'
import { useAppDirection } from '~/composables/useAppDirection'
import BlockRenderer from './BlockRenderer.vue'

// Define props
const props = defineProps({
  field: {
    type: Object,
    required: true
  },
  formManager: {
    type: Object,
    required: true
  }
})

// Derive everything from formManager
const form = computed(() => props.formManager?.config?.value || {})
const showHidden = computed(() => props.formManager?.strategy?.value?.display?.showHiddenFields || false)

// Setup stores and reactive state
const workingFormStore = useWorkingFormStore()
const selectedFieldIndex = computed(() => workingFormStore.selectedFieldIndex)
const showEditFieldSidebar = computed(() => workingFormStore.showEditFieldSidebar)
const strategy = computed(() => props.formManager?.strategy?.value || createFormModeStrategy(FormMode.LIVE))
const isAdminPreview = computed(() => strategy.value?.admin?.showAdminControls || false)

// Toolbar tooltip points outward from the field (away from the form area).
// In RTL the toolbar sits on the right edge → tooltip on right; LTR mirrors.
const { isRtl } = useAppDirection()
const tooltipSide = computed(() => (isRtl.value ? 'right' : 'left'))

// Computed properties
// Field rendering is delegated to BlockRenderer

const fieldState = computed(() => props.formManager?.fieldState)
const shouldBeHidden = computed(() => fieldState.value?.getState?.(props.field)?.hidden ?? false)
const isFieldHidden = computed(() => !showHidden.value && shouldBeHidden.value)

// Required/props now handled inside BlockRenderer
/* noop */

const beingEdited = computed(() => 
  isAdminPreview.value && 
  showEditFieldSidebar.value && 
  form.value.properties.findIndex((item) => item.id === props.field.id) === selectedFieldIndex.value
)

// Methods
function editFieldOptions() {
  if (!isAdminPreview.value) return
  workingFormStore.openSettingsForField(props.field, true)
}

function setFieldAsSelected() {
  if (!isAdminPreview.value || !workingFormStore.showEditFieldSidebar) return
  workingFormStore.openSettingsForField(props.field)
}

function fieldDoubleClick() {
  if (!isAdminPreview.value) return
  workingFormStore.openSettingsForField(props.field)
}

function openAddFieldSidebar() {
  if (!isAdminPreview.value) return
  workingFormStore.openAddFieldSidebar(props.field)
}

function removeField() {
  if (!isAdminPreview.value) return
  workingFormStore.removeField(props.field)
}

/**
 * Get the right input component options for the field/options
 */

</script>
