/**
 * What the studio can say about any form, whoever's library it is: a PDF a
 * screen reader cannot follow, and a printed version date that is old. Nothing
 * here knows a customer: what a library should no longer say (a previous name,
 * a logo, a channel) is the person's own question, asked and saved, never a
 * fixed badge.
 */

/** In the order the badges and the filter chip list them. */
export const HEALTH_KEYS = ['untagged', 'outdated_year']

export const HEALTH_ICONS = {
  untagged: 'i-heroicons-eye-slash',
  outdated_year: 'i-heroicons-calendar',
}

/**
 * Whether an accessibility tag tree exists. Only meaningful for PDFs: a Word
 * file's accessibility comes from its structure, not from PDF tags.
 */
export function isTaggedPdf(doc) {
  if (doc?.format !== 'pdf') return false
  if (doc.tagged === true) return true
  if (doc.tagged === false) return false
  return doc.health?.untagged === false
}

export function isUntaggedPdf(doc) {
  if (doc?.format !== 'pdf') return false
  if (doc.tagged === false) return true
  if (doc.tagged === true) return false
  return doc.health?.untagged === true
}

/**
 * The generic issues the inspection found on one document, in badge order.
 * The server's own `badges` win when it sends them; any badge this client
 * does not know (a customer-specific one) is left out.
 */
export function documentIssues(doc) {
  if (Array.isArray(doc?.badges)) {
    return HEALTH_KEYS.filter(key => doc.badges.includes(key)).map(key => ({ key }))
  }
  const issues = []
  if (isUntaggedPdf(doc)) issues.push({ key: 'untagged' })
  if (doc?.health?.outdated_year === true) issues.push({ key: 'outdated_year' })
  return issues
}
