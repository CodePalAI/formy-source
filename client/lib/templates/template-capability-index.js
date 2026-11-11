/**
 * @fileoverview The reverse of the "built with" chips (SEO + GEO plan item
 * #10): for each capability, the templates whose own form already uses it,
 * best first, with the fields that use it. A capability page lists them, so a
 * reader can open a real template and see the capability at work.
 *
 * Built from the template content files at build time, as the template
 * catalog plugin's `virtual:template-capability-index`
 * (scripts/templates/template-catalog-vite-plugin.mjs): no committed file
 * lists templates, and a template joins or leaves a list when its own form
 * changes. Only the forms this repository holds are read: an owned template's
 * definition, a local template's record with its Hebrew overlay, and an
 * overlay that types its own blocks. A template whose form only the API holds
 * is left out rather than guessed at.
 *
 * "Best" is the investment Formy made in a template's page (an owned rewrite,
 * a tutorial video, a cover, a page override) and whether the capability is a
 * required part of the form, with one template per industry before a second
 * one from any industry.
 */

import { localizeTemplate } from './template-localization.js'
import { formyOwnedRecord, isFormyOwned } from './formy-owned.js'
import { pathIsInSitemapExclude } from '../seo/indexability-contract.js'
import { templateCapabilityBlocks } from './template-capabilities.js'
import { pdfDeliveryToggles, templateChipIds, TEMPLATES_WITHOUT_BUILT_WITH } from './template-capability-chips.js'
import { CAPABILITY_INDEX_DEPTH } from './capability-template-lists.js'

/** Capabilities that never get a list while production cannot deliver them. */
const UNLISTED_CAPABILITIES = new Set(['payment-field'])

/** Field names shown for one template; the rest are counted. */
const FIELD_NAMES_SHOWN = 3

const plainText = (value) => String(value ?? '')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()

/**
 * The record and form a template's page renders, as far as this repository
 * holds it, or null: an owned file's record; a local record with its Hebrew
 * overlay merged as the page merges it (template-localization.js); or an
 * overlay of an API template whose blocks carry their own types.
 */
export function localTemplatePage(slug, file, { cover = null } = {}) {
  if (isFormyOwned(file)) return formyOwnedRecord(file, cover)
  if (file?.fallback) return localizeTemplate(file.fallback, file.he || null) || file.fallback
  const overlay = file?.he?.structure
  if (Array.isArray(overlay?.properties) && overlay.properties.some((property) => typeof property?.type === 'string')) {
    return { slug, ...file.he }
  }
  return null
}

/** What the capability looks like in this form, for its line on the capability page. */
function evidenceOf(structure, id) {
  if (id === 'form-styles-and-pages') {
    const breaks = templateCapabilityBlocks(structure, id).length
    return breaks ? { pages: breaks + 1 } : { focused: true }
  }
  if (id === 'response-pdf') return { pdf: pdfDeliveryToggles(structure) }
  const names = templateCapabilityBlocks(structure, id)
    .map((block) => plainText(block.name))
    .filter(Boolean)
  const unique = [...new Set(names)]
  return unique.length
    ? { fields: unique.slice(0, FIELD_NAMES_SHOWN), more: Math.max(0, unique.length - FIELD_NAMES_SHOWN) }
    : {}
}

/** How much Formy invested in the template's page, and how central the capability is. */
function scoreOf({ owned, video, cover, page }, structure, id) {
  const required = templateCapabilityBlocks(structure, id).some((block) => block.required === true)
  return (owned ? 3 : 0) + (video ? 3 : 0) + (cover ? 1 : 0) + (page ? 1 : 0) + (required ? 1 : 0)
}

/**
 * Best first: by score, then one template per industry before a second from
 * any industry, then the gallery's own order (`local_order`) and the slug.
 */
function rank(candidates, limit) {
  const sorted = [...candidates].sort((a, b) => (b.score - a.score)
    || (a.order - b.order)
    || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
  const picked = []
  const industries = new Set()
  for (const candidate of sorted) {
    if (picked.length >= limit) break
    if (industries.has(candidate.industry)) continue
    industries.add(candidate.industry)
    picked.push(candidate)
  }
  for (const candidate of sorted) {
    if (picked.length >= limit) break
    if (!picked.includes(candidate)) picked.push(candidate)
  }
  return picked
}

/**
 * capability id → `[{ slug, name, description, evidence }]`, best first, at
 * most `limit` each (the page lists the first nine it does not already show). `files` is slug → parsed content file
 * (template-content-files.mjs); `covers` slug → parsed cover; `videos` and
 * `pages` the slugs with a tutorial video or a page override.
 */
export function buildTemplateCapabilityIndex(files, {
  covers = new Map(),
  videos = new Set(),
  pages = new Set(),
  limit = CAPABILITY_INDEX_DEPTH,
} = {}) {
  const candidates = {}
  for (const [slug, file] of files) {
    if (TEMPLATES_WITHOUT_BUILT_WITH.includes(slug) || pathIsInSitemapExclude(`/templates/${slug}`)) continue
    const record = localTemplatePage(slug, file, { cover: covers.get(slug) ?? null })
    const structure = record?.structure
    if (!record || record.publicly_listed === false || !structure) continue
    const name = plainText(record.name)
    if (!name) continue
    const signals = { owned: isFormyOwned(file), video: videos.has(slug), cover: covers.has(slug), page: pages.has(slug) }
    for (const id of templateChipIds(structure)) {
      if (UNLISTED_CAPABILITIES.has(id)) continue
      const evidence = evidenceOf(structure, id)
      // The multi-page list is about pages; a focused form is a style of its own.
      if (id === 'form-styles-and-pages' && !evidence.pages) continue
      ;(candidates[id] ||= []).push({
        slug,
        name,
        description: plainText(record.short_description),
        evidence,
        score: scoreOf(signals, structure, id),
        industry: record.industries?.[0] || record.types?.[0] || slug,
        order: Number.isFinite(file.local_order) ? file.local_order : Number.MAX_SAFE_INTEGER,
      })
    }
  }
  return Object.fromEntries(Object.entries(candidates).map(([id, list]) => [
    id,
    rank(list, limit).map(({ slug, name, description, evidence }) => ({ slug, name, description, evidence })),
  ]))
}
