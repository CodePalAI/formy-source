const CONTENT_FIELDS = ['subject', 'preheader', 'blocks', 'html']

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

function importError(code) {
  const error = new Error(code)
  error.code = code
  return error
}

/**
 * Reads one email template from pasted JSON, for "ייבוא מ-JSON" in the
 * template editor.
 *
 * Accepts the two shapes the repo produces: a file in
 * `api/database/email-templates`, and the one-item list that
 * `php artisan email:templates:export --stdout` prints. It only reads: the
 * editor copies the result into its form, and nothing reaches the server until
 * the admin saves, through the same endpoint and validation as a template typed
 * by hand. Each locale keeps only the fields the editor has.
 *
 * Throws an Error whose `code` is `invalid_json`, `several_templates` or
 * `not_template`.
 */
export function parseEmailTemplateJson(text) {
  let value
  try {
    value = JSON.parse(String(text ?? ''))
  }
  catch {
    throw importError('invalid_json')
  }

  if (Array.isArray(value)) {
    if (value.length !== 1) throw importError(value.length ? 'several_templates' : 'not_template')
    value = value[0]
  }

  if (!isObject(value) || typeof value.key !== 'string' || value.key.trim() === '' || !isObject(value.content)) {
    throw importError('not_template')
  }

  const locales = Object.entries(value.content)
  if (!locales.length || locales.some(([, entry]) => !isObject(entry) || (entry.blocks !== undefined && !Array.isArray(entry.blocks)))) {
    throw importError('not_template')
  }

  return {
    ...value,
    content: Object.fromEntries(locales.map(([code, entry]) => [
      code,
      Object.fromEntries(CONTENT_FIELDS.filter((field) => entry[field] !== undefined).map((field) => [field, entry[field]])),
    ])),
  }
}
