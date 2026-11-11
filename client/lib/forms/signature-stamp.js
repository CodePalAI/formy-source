/**
 * "חתימה וחותמת": a signature field that also takes the signer's company
 * stamp, signed over.
 *
 * The field property `signature_stamp` is 'off' (the default), 'optional' or
 * 'required'. Taking a stamp follows the form owner's plan through the same
 * key as uploading a signature image (`file_upload`); the server applies the
 * same rule (`App\Services\Signature\SignatureStamps::modeFor`).
 */
import { FormMode } from './FormModeStrategy.js'
import { formRefusesUploads } from './upload-availability.js'

export const SIGNATURE_STAMP_MODES = Object.freeze(['off', 'optional', 'required'])

/** The plan key a stamp follows. */
export const SIGNATURE_STAMP_FEATURE = 'file_upload'

// Where a signer is the one signing. An owner opening a response, prefilling
// a link or reading one never places a stamp for the signer.
const SIGNER_MODES = new Set([FormMode.LIVE, FormMode.PREVIEW, FormMode.TEST, FormMode.DEMO, FormMode.TEMPLATE])

/** The mode the field was set to, whatever the plan. */
export function fieldStampMode(field) {
  if (field?.type !== 'signature') return 'off'
  const mode = field?.signature_stamp
  return mode === 'optional' || mode === 'required' ? mode : 'off'
}

/**
 * The mode a signer meets on this form, here. A form whose owner's plan no
 * longer takes stamps keeps working as a plain signature.
 */
export function signatureStampMode(field, form, formMode = FormMode.LIVE) {
  const mode = fieldStampMode(field)
  if (mode === 'off' || formRefusesUploads(form)) return 'off'
  return SIGNER_MODES.has(formMode) ? mode : 'off'
}
