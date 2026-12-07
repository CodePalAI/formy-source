import { computed, ref, toValue, watch } from 'vue'
import { useEventListener } from '@vueuse/core'
import { FormMode } from '../FormModeStrategy.js'
import {
  canRememberField, rememberedFormKey, rememberedFieldValue, rememberedFieldSignature, rememberedFieldLimit,
  isRememberedChoice, rememberedChoiceNames, readRememberedFields, saveRememberedField, forgetRememberedField,
} from '../remembered-fields.js'

export function useRememberedFields(config, form, mode, fieldState) {
  const entries = ref({})
  const error = ref(null)
  const announcement = ref(null)
  const loadedKey = ref(null)
  const editingSubmission = ref(false)
  const restoring = ref(false)
  const attempted = new Set()
  const restored = new Map()
  let defaultValues = {}
  let protectedFields = new Set()
  const fieldsById = computed(() => new Map((toValue(config)?.properties ?? []).map(field => [field.id, field])))
  const isLive = computed(() => import.meta.client && toValue(mode) === FormMode.LIVE
    && !editingSubmission.value && loadedKey.value !== null
    && loadedKey.value === rememberedFormKey(toValue(config)))
  const isPreview = computed(() => [FormMode.PREVIEW, FormMode.TEST].includes(toValue(mode)))

  function canOffer(field) {
    const currentField = fieldsById.value.get(field.id)
    return (isLive.value || isPreview.value) && canRememberField(currentField)
      && currentField.remember_on_device === true
      && !fieldState.getState(currentField).hidden && !fieldState.getState(currentField).effectiveDisabled
  }

  function load({ submissionId } = {}) {
    restoring.value = false
    attempted.clear()
    restored.clear()
    defaultValues = {}
    protectedFields = new Set()
    entries.value = {}
    error.value = null
    announcement.value = null
    editingSubmission.value = !!submissionId
    loadedKey.value = rememberedFormKey(toValue(config))
    if (!isLive.value) return
    const result = readRememberedFields(toValue(config))
    entries.value = result.entries
    error.value = result.error
  }

  function apply(options) {
    if (!isLive.value || error.value) return
    if (options) {
      defaultValues = options.defaultValues ?? {}
      protectedFields = options.protectedFields ?? new Set()
    }
    restoring.value = true
    for (const [fieldId, entry] of Object.entries(entries.value)) {
      const field = fieldsById.value.get(fieldId)
      if (!field || !canOffer(field) || attempted.has(fieldId) || entry.expiresAt <= Date.now()) continue
      attempted.add(fieldId)
      if (protectedFields.has(fieldId)) continue
      const current = form[fieldId]
      // Only replace an untouched generic default, never an explicit or edited answer.
      if (current != null && current !== defaultValues[fieldId]) continue
      restored.set(fieldId, { value: entry.value, previous: current })
      form[fieldId] = entry.value
    }
    withdrawHiddenDefaults()
  }

  function withdrawHiddenDefaults() {
    if (!isLive.value) return
    for (const [fieldId, entry] of restored) {
      const field = fieldsById.value.get(fieldId)
      if (form[fieldId] !== entry.value) {
        restored.delete(fieldId)
      } else if (!field || !canOffer(field)) {
        restored.delete(fieldId)
        if (entry.previous === undefined) delete form[fieldId]
        else form[fieldId] = entry.previous
      }
    }
  }

  function acceptResult(result, action = null, fieldId = null) {
    // Retain the last known entries on a failed read so Forget stays retryable.
    if (!result.error || Object.keys(result.entries).length) entries.value = result.entries
    error.value = result.error
    announcement.value = !result.error && action ? { fieldId, action } : null
  }

  function refresh() {
    if (isLive.value) acceptResult(readRememberedFields(toValue(config)))
  }

  function save(field) {
    if (!isLive.value || !canOffer(field)) return
    attempted.add(field.id)
    acceptResult(saveRememberedField(toValue(config), field, form[field.id]), 'saved', field.id)
  }

  function forget(field) {
    if (!isLive.value || !canOffer(field)) return
    acceptResult(forgetRememberedField(toValue(config), field), 'forgotten', field.id)
  }

  function stateFor(field) {
    const entry = Object.hasOwn(entries.value, field.id) ? entries.value[field.id] : null
    return {
      saved: !!entry,
      unchanged: !error.value && !!entry && entry.value === form[field.id],
      canSave: isLive.value && rememberedFieldValue(fieldsById.value.get(field.id), form[field.id]) !== null,
      limit: rememberedFieldLimit(fieldsById.value.get(field.id)),
      error: error.value,
      announcement: announcement.value?.fieldId === field.id ? announcement.value.action : null,
    }
  }

  watch(() => (toValue(config)?.properties ?? []).map(field => [
    field.id, field.remember_on_device, canRememberField(field), rememberedFieldSignature(field),
    isRememberedChoice(field) ? rememberedChoiceNames(field) : null,
  ]), refresh, { deep: true })

  watch(() => fieldState.statesById?.value, () => {
    withdrawHiddenDefaults()
    if (restoring.value) apply()
  })

  useEventListener(() => isLive.value ? window : null, 'storage', event => {
    if (event.key === null || event.key === loadedKey.value) refresh()
  })
  useEventListener(() => isLive.value ? window : null, 'focus', refresh)

  return { load, apply, canOffer, stateFor, save, forget, isPreview }
}
