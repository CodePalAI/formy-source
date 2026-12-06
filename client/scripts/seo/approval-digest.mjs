/**
 * The fingerprint of a page's authored text, for data/seo/tomer-approvals.js.
 *
 * Tomer Gal's approval covers the words he approved. A change to them needs his
 * OK again; a change to a link's target, a CTA or a generated list does not
 * (the content ruling of 2026-11-27 23:35 IL). So the digest reads the authored
 * strings only: every string in the page's Hebrew and fallback records, with
 * each link's href emptied and the technical fields (ids, types, images, the
 * related-templates list) left out.
 *
 * One extractor per page family, added with that family's first entry.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CLIENT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

const TEMPLATE_TECHNICAL_KEYS = new Set([
  'id', 'slug', 'schema', 'local_order', 'image_url', 'cover_image_url', 'types', 'industries',
  'related_templates', 'type', 'align', 'color', 'language', 'layout_rtl', 'presentation_style',
  're_fillable', 'use_captcha', 'auto_save', 'enable_partial_submissions', 'width', 'hidden',
  'required', 'multiple', 'multi_lines', 'allow_creation', 'without_dropdown', 'generates_uuid',
])

const withoutHrefs = (text) => text.replace(/\bhref\s*=\s*("[^"]*"|'[^']*')/gi, 'href=""')

function authoredStrings(value, path, out) {
  if (typeof value === 'string') {
    out.push([path, withoutHrefs(value)])
    return out
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => authoredStrings(item, `${path}[${index}]`, out))
    return out
  }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value).sort()) {
      if (TEMPLATE_TECHNICAL_KEYS.has(key)) continue
      authoredStrings(value[key], path ? `${path}.${key}` : key, out)
    }
  }
  return out
}

/** The authored strings of a template page, from its content file's Hebrew and fallback records. */
export function templateAuthoredText(slug, { read = (file) => readFileSync(join(CLIENT_DIR, file), 'utf8') } = {}) {
  const file = JSON.parse(read(`data/templates/content/${slug}.json`))
  return authoredStrings({ he: file.he ?? null, fallback: file.fallback ?? null }, '', [])
}

const EXTRACTORS = Object.freeze({
  '/templates/': (path, options) => templateAuthoredText(path.slice('/templates/'.length), options),
})

/** The extractor for a path, or null when its family has none yet. */
export function authoredTextExtractor(path) {
  const prefix = Object.keys(EXTRACTORS).find((key) => path.startsWith(key))
  return prefix ? EXTRACTORS[prefix] : null
}

/** 'sha256:<hex>' of a page's authored text. Throws for a family with no extractor. */
export function approvalDigest(path, options = {}) {
  const extract = authoredTextExtractor(path)
  if (!extract) throw new Error(`No authored-text extractor for ${path}: add one with the family's first approval.`)
  return `sha256:${createHash('sha256').update(JSON.stringify(extract(path, options))).digest('hex')}`
}
