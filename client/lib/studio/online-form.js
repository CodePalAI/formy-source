/**
 * A library form imported as an online form (a draft in Formy), as the API
 * starts it (`POST /studio/{ws}/documents/{id}/import-form`) and the bulk
 * import reports it (`POST /open/forms/bulk-import/{ws}/status`).
 */

/**
 * A refusal for the person, which stops every import still to start: the
 * plan's AI allowance (403 `plan_limit`) or the AI service being down (424
 * `ai_unavailable`). Anything else concerns the one form (its file cannot be
 * read) and stays on its row.
 */
export function importRefusal(cause) {
  const status = Number(cause?.status ?? cause?.statusCode ?? cause?.response?.status ?? 0)
  const data = cause?.data ?? cause?.response?._data ?? null
  if (status === 403 && data?.type === 'plan_limit') return 'plan_limit'
  if (status === 424 || data?.code === 'ai_unavailable') return 'unavailable'
  return null
}

/**
 * What a status entry means for its row: still reading, a draft to open, or
 * a failure. A read that completed without a form failed from the person's
 * side, whatever the job says.
 */
export function importOutcome(record) {
  if (!record) return { status: 'reading' }
  if (record.status === 'completed') {
    return record.form?.slug
      ? {
          status: 'done',
          form: { id: record.form.id, slug: record.form.slug, title: record.form.title ?? '' },
          report: record.import_report ?? null,
        }
      : { status: 'failed', reason: 'no_form' }
  }
  if (record.status === 'failed') return { status: 'failed', reason: 'failed', error: record.error ?? null }
  return { status: 'reading' }
}

/**
 * A one-letter Hebrew prefix joined to a Latin word by a hyphen ("ל-Formy")
 * stays on the word's line: a word joiner (U+2060) follows the hyphen. It is
 * never drawn, so unlike a non-breaking hyphen it needs no glyph outside the
 * page's preloaded font.
 */
export function joinPrefix(text) {
  return String(text ?? '').replace(/(^|[\s(«"״])([בהוכלמש])-(?=[^\s-])/gu, '$1$2-\u2060')
}
