import { formsApi } from '~/api/forms'
import { hasFormDefinitionRevision } from '~/lib/forms/definition-revision'
import { normalizeAutoNumberMinDigits, normalizeAutoNumberPrefix } from '~/lib/forms/auto-number'

/**
 * Applies running-number settings to a saved form: the prefix and padding of
 * its auto-number fields and the number the next response receives, in one
 * request the server performs under the form's definition lock
 * (FormAutoNumbering). A response is numbered entirely before it or entirely
 * after it, never with a new prefix and the old counter.
 *
 * Nothing else the editor holds is saved by it. Autosave is held while the
 * request runs (the form reads as busy, which autosave already waits for), and
 * afterwards the editor's copy takes the new revision and the numbering keys
 * only, without an undo step, so the next save of the form is not a conflict
 * and still carries the author's other edits.
 *
 * @param {object} form The editor's working form (a vForm instance).
 * @param {{ next?: number|null, fields?: Array<{id: string, prefix: ?string, min_digits: ?number}> }} change
 * @param {object} [store] The working-form store, for its undo history.
 * @returns {Promise<object>} The numbering state the server now reports.
 */
export async function applyAutoNumbering(form, change, store = null) {
  if (!form?.id) throw new Error('form_not_saved')
  if (form.busy) throw new Error('editor_busy')

  const submittedRevision = form.definition_revision
  const payload = { expected_revision: submittedRevision }
  if (Number.isInteger(change?.next)) payload.next = change.next
  if (Array.isArray(change?.fields) && change.fields.length) payload.fields = change.fields

  form.busy = true
  try {
    const response = await formsApi.autoNumber.update(form.id, payload)
    reconcileAutoNumbering(form, submittedRevision, response, store)
    return response.numbering
  } finally {
    form.busy = false
  }
}

/**
 * Brings the editor's copy in line with what the numbering request saved. Does
 * nothing if an editor save moved the form on while the request was out.
 */
export function reconcileAutoNumbering(form, submittedRevision, response, store = null) {
  const saved = response?.form
  if (!hasFormDefinitionRevision(form.id, saved)) throw new Error('invalid_save_response')
  if (form.definition_revision !== submittedRevision) return false

  store?.flushHistory?.()
  form.definition_revision = saved.definition_revision
  form.etag = saved.etag
  for (const numbered of response.numbering?.fields || []) {
    const field = (form.properties || []).find(property => property?.id === numbered.id)
    if (!field) continue
    setOrRemove(field, 'auto_increment_prefix', normalizeAutoNumberPrefix(numbered.prefix))
    setOrRemove(field, 'auto_increment_min_digits', normalizeAutoNumberMinDigits(numbered.min_digits))
  }
  store?.syncHistory?.()
  return true
}

function setOrRemove(target, key, value) {
  if (value === null) {
    if (Object.hasOwn(target, key)) delete target[key]
    return
  }
  if (target[key] !== value) target[key] = value
}
