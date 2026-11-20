import { readStorageItem, writeStorageItem } from '~/lib/browser/safe-storage'

/**
 * The line of business a visitor was reading about before they signed up.
 *
 * Someone who arrives from the real-estate page and registers is dropped on
 * the generic "how should we create your form?" screen, and the context that
 * brought them is gone; recent signups from vertical pages left that screen
 * within a minute. The solution page already curates the templates for its
 * audience, so it leaves a short note in this browser and the creation screen
 * offers those templates first. Nothing leaves the browser.
 */
const KEY = 'formy:solution-intent'
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000
const MAX_TEMPLATES = 3
const TEMPLATE_PATH = /^\/templates\/([a-z0-9]+(?:-[a-z0-9]+)*)$/

/**
 * @param {{ slug?: string, templateLinks?: Array<{ label?: string, to?: string }> }} page
 */
export function rememberSolutionIntent(page, now = Date.now()) {
  const templates = templatesOf(page)
  if (!page?.slug || templates.length === 0) return false

  return writeStorageItem('local', KEY, JSON.stringify({ slug: page.slug, at: now, templates }))
}

/**
 * @returns {{ slug: string, templates: Array<{ slug: string, label: string }> } | null}
 */
export function readSolutionIntent(now = Date.now()) {
  let stored
  try {
    stored = JSON.parse(readStorageItem('local', KEY) || 'null')
  } catch {
    return null
  }
  if (!stored || typeof stored.slug !== 'string' || typeof stored.at !== 'number') return null
  if (now - stored.at > MAX_AGE_MS || stored.at > now) return null

  const templates = (Array.isArray(stored.templates) ? stored.templates : [])
    .filter(item => typeof item?.slug === 'string' && TEMPLATE_PATH.test(`/templates/${item.slug}`)
      && typeof item?.label === 'string' && item.label.trim() !== '')
    .slice(0, MAX_TEMPLATES)

  return templates.length ? { slug: stored.slug, templates } : null
}

function templatesOf(page) {
  return (Array.isArray(page?.templateLinks) ? page.templateLinks : [])
    .map((link) => {
      const match = typeof link?.to === 'string' ? link.to.match(TEMPLATE_PATH) : null
      const label = typeof link?.label === 'string' ? link.label.trim() : ''
      return match && label ? { slug: match[1], label: shortLabel(label) } : null
    })
    .filter(Boolean)
    .slice(0, MAX_TEMPLATES)
}

// Link labels on the solution pages are written for search ("טופס 101 להורדה
// PDF ודיגיטלי"); the part before a dash or colon names the form itself.
function shortLabel(label) {
  return label.split(/\s[—–:-]\s|:\s/)[0].trim()
}
