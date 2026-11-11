/**
 * Why a file cannot be uploaded, phrased for the person who chose it.
 *
 * Two things are worth checking before an upload is attempted, because both
 * are already promised to the respondent and neither is enforced by the
 * browser:
 *
 * The size limit is printed under the field ("up to 5MB per file") and was
 * checked nowhere, so we stated a rule, allowed it to be broken, and then
 * failed at the far end — hardest on the person who read the instructions.
 *
 * `accept` filters the operating system's file picker, but a file dragged
 * onto a drop zone never goes near it. On that path the browser enforces
 * nothing, so the extension has to be checked here or not at all. Compared
 * case-insensitively: `Contract.PDF` is a PDF.
 *
 * Returns null when the file is acceptable.
 *
 * @param {File} file
 * @param {number|null} mbLimit  Megabytes; falsy or non-finite means no limit.
 * @param {string} accept        Comma-separated extensions, with or without dots.
 * @param {function} t           Translator, called as t(key, params).
 * @returns {string|null}
 */
export function fileRejectionReason({ file, mbLimit, accept, t }) {
  if (!file) return null

  const limitBytes = Number(mbLimit) * 1024 * 1024
  if (Number.isFinite(limitBytes) && limitBytes > 0 && file.size > limitBytes) {
    return t('forms.fileInput.tooLarge', { name: file.name, limit: mbLimit })
  }

  const allowed = (accept || '')
    .split(',')
    .map(extension => extension.trim().replace(/^\./, '').toLowerCase())
    .filter(Boolean)

  if (allowed.length === 0) return null

  const extension = file.name?.includes('.')
    ? file.name.split('.').pop().toLowerCase()
    : ''

  if (allowed.includes(extension)) return null

  return t('forms.fileInput.wrongType', {
    name: file.name,
    accepted: allowed.join(', '),
  })
}
