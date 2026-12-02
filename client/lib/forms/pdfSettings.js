/**
 * pdfSettings — reading and patching the `forms.pdf_settings` JSON column.
 *
 * One storage contract, used from two very different places: the pure PDF
 * model (which runs in the browser, in the print iframe, and server-side under
 * Nitro for Browsershot) and the editor's Vue settings panels. Keeping the
 * shape knowledge here means the two cannot disagree about what an absent key
 * means — and "absent" is load-bearing, because every form saved before a
 * given key existed is missing it and must keep its old behaviour.
 *
 * The column is nullable and hand-written JSON, so `pdf_settings` can arrive as
 * null, an object, or (from a PHP empty-array round-trip) an actual array.
 * `readPdfSetting` treats all of those as "nothing set".
 */

/**
 * True only for a usable settings bag. A PHP `[]` serialises to a JSON array
 * rather than an object, and indexing that would silently read `undefined`
 * from a type we never meant to accept.
 */
const isSettingsBag = (value) => !!value && typeof value === 'object' && !Array.isArray(value)

/**
 * Read one key, falling back when the bag or the key is missing.
 *
 * @param {object} form the form, or anything shaped like one
 * @param {string} key
 * @param {*} [fallback] returned when unset — the old behaviour, by convention
 */
export function readPdfSetting(form, key, fallback = undefined) {
  const bag = form?.pdf_settings
  if (!isSettingsBag(bag)) return fallback

  return bag[key] ?? fallback
}

/**
 * A new settings bag with `patch` applied, leaving the original untouched.
 *
 * Returns a fresh object so Vue sees a new reference and the editor's dirty
 * tracking fires; callers assign the result back onto the form.
 *
 * @param {object} form
 * @param {object} patch keys to set
 * @returns {object}
 */
export function patchPdfSettings(form, patch) {
  const bag = form?.pdf_settings

  return { ...(isSettingsBag(bag) ? bag : {}), ...patch }
}
