// What a template page says, as the checks of the figures inside its text
// read it (blog-figures.mjs): the words of its description, cut into the
// sections the page shows, and the rest of its words, worked out from the
// repository the way the page resolves them. Only a page whose description
// comes from the repository can show figures inside it: one whose text comes
// from the API could change under them unseen.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { nestHeadingsUnder } from '../../../../lib/seo/demote-headings.js'
import { templateFormInputs } from '../../../../lib/seo/template-page-images.js'
import { TEMPLATE_CONTENT_ALIASES } from '../../../../lib/templates/template-content-aliases.js'
import { readTemplateContentFiles, templateContentEntry } from '../../../../lib/templates/template-content-files.mjs'
import { templateDescriptionIsLocal } from '../../../../lib/templates/template-description-images.js'
import { descriptionSections, descriptionTextBlocks, htmlText } from '../../../../lib/templates/template-description-sections.js'
import { resolveTemplateDetail, templatePageTransform } from '../../../../lib/templates/template-detail.js'
import { applyTemplatePageOverride } from '../../../../lib/templates/template-page-override.js'
import { readTemplatePageOverride } from '../../../../lib/templates/template-page-validation.js'
import { CLIENT_ROOT } from '../lib.mjs'

export const TEMPLATE_FIGURES_FILE = 'data/seo/template-page-figures.js'
const PAGES_DIR = join(CLIENT_ROOT, 'data/templates/pages')

let contentFiles = null
const readContentFiles = () => (contentFiles ??= readTemplateContentFiles())

const slugOf = path => String(path).replace(/^\/templates\//, '')

/** A template page's own file (data/templates/pages/<slug>.json), as the page reads it, or null. */
export function readPageOverride(slug) {
  const file = join(PAGES_DIR, `${slug}.json`)
  if (!existsSync(file)) return null
  try {
    return readTemplatePageOverride(JSON.parse(readFileSync(file, 'utf8')), { slug })
  }
  catch {
    return null
  }
}

/**
 * What the template page at `path` says: `{ noun, headings, sections, parts }`,
 * where `headings` are its description's section headings, `sections` maps
 * each to the words of each element after it, and `parts` are every piece of
 * text the page shows, each whole (a quote is found inside one of them, never
 * across two). Null when the page's description does not come from the
 * repository, or there is no such template.
 */
export function templatePageText(path, { files = readContentFiles(), override = readPageOverride(slugOf(path)) } = {}) {
  const slug = slugOf(path)
  const content = templateContentEntry(files, slug)
  if (!content || !templateDescriptionIsLocal(content, override)) return null
  const template = applyTemplatePageOverride(resolveTemplateDetail(slug, null, content, { transform: templatePageTransform }), override)
  if (!template?.description) return null
  // The page shows the description under its own <h1>, one level down.
  const description = nestHeadingsUnder(template.description, 1)
  const sections = descriptionSections(description)
  const parts = [template.h1, template.name, override?.intro, template.short_description, ...descriptionTextBlocks(description)]
  for (const question of Array.isArray(template.questions) ? template.questions : []) {
    parts.push(htmlText(question?.question ?? ''), htmlText(question?.answer ?? ''))
  }
  return {
    noun: 'page',
    headings: new Set(sections.map(section => section.heading)),
    sections: new Map(sections.map(section => [section.heading, section.blocks])),
    parts: parts.filter(part => typeof part === 'string' && part),
  }
}

/**
 * The hash of the forms the template page at `path` can show
 * (templateFormInputs), from its content files; null when it has none.
 */
export function templatePageForm(path, { files = readContentFiles() } = {}) {
  const content = templateContentEntry(files, slugOf(path))
  return content ? templateFormInputs({ he: content.he, fallback: content.fallback }) : null
}

/**
 * The files the forms of the template page at `path` come from, as paths from
 * the repository root: its content file, the one its Hebrew may come from
 * (template-content-aliases.js) and that map itself.
 */
export function templateFormFiles(path) {
  const slug = slugOf(path)
  const slugs = [slug, TEMPLATE_CONTENT_ALIASES[slug]].filter(Boolean)
  return [
    ...slugs.map(name => `client/data/templates/content/${name}.json`),
    'client/lib/templates/template-content-aliases.js',
  ]
}

/**
 * Why still `id` of a capture run's manifest cannot picture the form of the
 * template page at `path`: the files its forms come from (templateFormFiles)
 * were otherwise at the commit the stack ran than they are in the checkout,
 * or git cannot tell. Null when they are the same, and when the manifest
 * gives the still no commit, which the import refuses on its own (still.mjs).
 * It sits here, not in still.mjs, whose every line is a capture's encoder
 * version (inputs.encoder).
 */
export function stillFormProblem(manifest, id, path, { repo = join(CLIENT_ROOT, '..') } = {}) {
  const commit = String((manifest?.stills || []).find(entry => entry.id === id)?.product?.commit || '')
  if (!/^[0-9a-f]{40}$/.test(commit)) return null
  try {
    execFileSync('git', ['-C', repo, 'diff', '--quiet', commit, '--', ...templateFormFiles(path)], { stdio: 'ignore' })
    return null
  } catch {
    return `${id} was taken when the template's form was as it was at ${commit.slice(0, 9)}, and it is not the same now; capture it again`
  }
}
