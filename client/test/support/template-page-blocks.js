// Which page blocks each special-cased template has, read from
// pages/templates/[slug].vue itself. A page override's quick_facts,
// page_sections, howto and glossary replace a block the template already has
// and add none (client/data/templates/README.md, "Page blocks"), so the file
// test refuses a field aimed at a block its template lacks. Reading the page
// keeps this in step with it: a template that gains or loses a block changes
// the answer here with no list to update. The page selects these blocks by
// its legacySlug, so they render only while the template is not owned
// (lib/templates/legacy-template-package.js); the answer here is the code's.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const TEMPLATE_PAGE_FILE = fileURLToPath(new URL('../../pages/templates/[slug].vue', import.meta.url))

const FLAG = /^const (is\w+Template) = computed\(\(\) => legacySlug\.value === '([^']+)'\)$/gm
const CONFIG_START = 'const baseEnhancedTemplateConfig = computed(() => {'
const SHOWN_HOWTO_START = 'const baseActiveHowTo = computed('
const SHOWN_HOWTO_END = 'const activeHowToTotalTimeLabel'

function between(source, start, end) {
  const from = source.indexOf(start)
  const to = from < 0 ? -1 : source.indexOf(end, from)
  if (from < 0 || to < 0) throw new Error(`pages/templates/[slug].vue no longer has "${start}"; update test/support/template-page-blocks.js`)
  return source.slice(from, to)
}

// Computeds gated on one template, such as
// `const xHowToJsonLd = computed(() => {\n  if (!isXTemplate.value`.
function gatedComputeds(source, suffix) {
  const pattern = new RegExp(`^const (\\w+${suffix}) = computed\\(\\(\\) => \\{\\n  if \\(!(is\\w+Template)\\.value`, 'gm')
  return [...source.matchAll(pattern)].map(([, name, flag]) => ({ name, flag }))
}

// slug → Set of the block fields its page has.
export function readTemplatePageBlocks(source = readFileSync(TEMPLATE_PAGE_FILE, 'utf8')) {
  const slugOf = new Map([...source.matchAll(FLAG)].map(([, flag, slug]) => [flag, slug]))
  const blocks = new Map()
  const add = (flag, block) => {
    const slug = slugOf.get(flag)
    if (!slug) throw new Error(`pages/templates/[slug].vue: ${flag} is not a one-template flag`)
    if (!blocks.has(slug)) blocks.set(slug, new Set())
    blocks.get(slug).add(block)
  }

  const config = between(source, CONFIG_START, '\n})\n')
  for (const [, flag, fields] of config.matchAll(/if \((is\w+Template)\.value\) \{\s*return \{([\s\S]*?)\n {4}\}/g)) {
    if (/\bfacts:/.test(fields)) add(flag, 'quick_facts')
    if (/\b(?:jumpLinks|pageSections):/.test(fields)) add(flag, 'page_sections')
  }

  // Only a HowTo the page shows as its steps has a howto block.
  const shown = between(source, SHOWN_HOWTO_START, SHOWN_HOWTO_END)
  for (const { name, flag } of gatedComputeds(source, 'HowToJsonLd')) {
    if (new RegExp(`\\b${name}\\b`).test(shown)) add(flag, 'howto')
  }

  const glossaries = gatedComputeds(source, 'DefinedTermSetJsonLd')
  const flags = glossaries.map(({ flag }) => flag)
  const twice = flags.find((flag, index) => flags.indexOf(flag) !== index)
  // A glossary replaces the terms of the page's DefinedTermSet, so there must be one.
  if (twice) throw new Error(`pages/templates/[slug].vue: ${slugOf.get(twice)} has two DefinedTermSets`)
  for (const { flag } of glossaries) add(flag, 'glossary')

  return blocks
}
