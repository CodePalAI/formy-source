import cloneDeep from '~/lib/cloneDeep'
import { reconcileSavedFormData } from '~/lib/forms/createFlow'

export function hasFormDefinitionRevision(formId, value) {
  return Number.isSafeInteger(formId) && formId > 0
    && Number.isSafeInteger(value?.definition_revision) && value.definition_revision > 0
    && value.etag === `"form-${formId}-v${value.definition_revision}"`
}

export function savedFormFromResponse(response, formId, expectedRevision) {
  const form = response?.form
  if (!hasFormDefinitionRevision(form?.id, form) || !Array.isArray(form.properties)
    || (formId !== undefined && String(form.id) !== String(formId))
    || (expectedRevision !== undefined && form.definition_revision < expectedRevision)) {
    throw new Error('invalid_save_response')
  }
  return form
}

export function snapshotFormDefinition(form, fields = []) {
  return cloneDeep(Object.fromEntries(
    ['id', 'definition_revision', 'etag', ...fields].map(key => [key, form[key]]),
  ))
}

export function reconcileRelatedDefinition(form, submitted, response) {
  if (!Number.isSafeInteger(submitted.definition_revision) || submitted.definition_revision < 1) {
    throw new Error('invalid_form_revision_base')
  }
  if (form.id !== submitted.id || form.definition_revision !== submitted.definition_revision) return false
  const revision = response?.definition_revision
  if (!hasFormDefinitionRevision(submitted.id, response) || revision < submitted.definition_revision) {
    throw new Error('invalid_form_revision_response')
  }

  const serverForm = { id: submitted.id }
  for (const key of Object.keys(submitted)) {
    if (key !== 'id' && Object.hasOwn(response, key)) serverForm[key] = cloneDeep(response[key])
  }
  const reconciled = reconcileSavedFormData({
    submittedData: submitted, currentData: snapshotFormDefinition(form, Object.keys(submitted)), serverForm,
    mergeNestedObjects: true,
  })
  Object.assign(form, reconciled.updates)
  return true
}
