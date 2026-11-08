/**
 * Whether respondents can attach files to a form right now.
 *
 * A template or the AI can put an upload question on a form whose plan has no
 * uploads, and the owner can publish it. Every upload is then refused, so the
 * question is shown as unavailable and never counts as required - the server
 * applies the same rule (`SubmissionAnswerValidator::uploadUnavailable`).
 */
export function isUploadField(field) {
  return field?.type === 'files' || (field?.type === 'url' && !!field?.file_upload)
}

/**
 * Only an explicit "no" from the plan counts. A form that has not been saved
 * yet carries no feature map, and guessing would hide a paying owner's
 * uploader.
 */
export function formRefusesUploads(form) {
  const features = form?.features
  if (!features || typeof features !== 'object' || Array.isArray(features)) return false
  return Object.prototype.hasOwnProperty.call(features, 'file_upload') && features.file_upload === false
}

export function uploadUnavailableFor(field, form) {
  return isUploadField(field) && formRefusesUploads(form)
}
