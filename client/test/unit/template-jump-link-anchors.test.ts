import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import templatePageFallbacks from '../support/template-content.js'
import { danglingJumpLinks, readJumpLinkChips } from '../support/template-jump-link-packages.js'
import { isOwnedTemplateSlug } from '../support/template-ownership.js'
import { readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'

// The template landing pages carry a "quick navigation" strip whose entries are
// pure fragment links. Nothing at build time ties an entry to the heading it
// points at, so a renamed or dropped section leaves a chip that scrolls nowhere
// — which is exactly how `#form-1345-attachments` survived: its only `id` in the
// repo belonged to a *form field*, and those render as `block-<id>`.
const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

const templatePage = join(clientRoot, 'pages/templates/[slug].vue')

// Every source that can emit an `id="…"` onto a template page: the page itself,
// the parsed template content files, and any component the page renders.
const idSources = [templatePage]

function collectVueFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) return collectVueFiles(full)
    return full.endsWith('.vue') ? [full] : []
  })
}

const renderedIds = new Set<string>()
const collectStrings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(collectStrings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(collectStrings)
  return []
}

const collectRenderedIds = (source: string) => {
  for (const match of source.matchAll(/\bid=(?:\\?"([^"\\]*)\\?"|'([^']*)')/g)) {
    const id = match[1] ?? match[2]
    if (id) renderedIds.add(id)
  }
}

for (const file of [...idSources, ...collectVueFiles(join(clientRoot, 'components'))]) {
  if (statSync(file).isDirectory()) continue
  collectRenderedIds(readFileSync(file, 'utf8'))
}

for (const [, file] of readTemplateContentFiles()) {
  for (const value of collectStrings(file)) collectRenderedIds(value)
}

// Field ids from local fallback records render prefixed by OpenFormField.
for (const template of Object.values(templatePageFallbacks as Record<string, any>)) {
  for (const field of template?.structure?.properties ?? []) {
    if (typeof field?.id === 'string') renderedIds.add(`block-${field.id}`)
  }
}

const pageSource = readFileSync(templatePage, 'utf8')

// A chip renders only for the template its package is selected by, and no
// package renders for a Formy-owned template, so an owned template's chips are
// dead code the guard leaves alone (test/support/template-jump-link-packages.js).
const chips = readJumpLinkChips(pageSource)

describe('template page jump links', () => {
  it('finds jump links to check, each in its template\'s package', () => {
    expect(chips.length).toBeGreaterThan(100)
    expect(chips.filter(chip => chip.slugs !== null).length).toBeGreaterThan(100)
  })

  it('points every quick-navigation chip at an anchor the page actually renders', () => {
    expect(danglingJumpLinks(chips, renderedIds, isOwnedTemplateSlug)).toEqual([])
  })
})

describe('jump-link packages', () => {
  const page = [
    "const isFooTemplate = computed(() => legacySlug.value === 'foo-template')",
    "const isBarTemplate = computed(() => legacySlug.value === 'bar-template')",
    'const fooJumpLinks = [',
    "  { label: 'Foo', href: '#foo-section' },",
    ']',
    'const barJumpLinks = [',
    "  { label: 'Bar', href: '#bar-section' },",
    ']',
    'const sharedJumpLinks = [',
    "  { label: 'Shared', href: '#shared-section' },",
    ']',
    "const looseChip = { label: 'Loose', href: '#loose-section' }",
    'const enhancedTemplateConfig = computed(() => {',
    '  if (isFooTemplate.value) {',
    '    return {',
    '      jumpLinks: fooJumpLinks,',
    '    }',
    '  }',
    '  if (isBarTemplate.value) {',
    '    return {',
    '      jumpLinks: barJumpLinks,',
    '    }',
    '  }',
    '  if (isBarTemplate.value) {',
    '    return {',
    '      jumpLinks: sharedJumpLinks,',
    '    }',
    '  }',
    '  return null',
    '})',
    'const everyPageLinks = computed(() => sharedJumpLinks)',
    '',
  ].join('\n')
  const ownedFoo = (slug: string) => slug === 'foo-template'

  it('reads each chip with the template its package renders for', () => {
    expect(readJumpLinkChips(page)).toEqual([
      { anchor: 'foo-section', slugs: ['foo-template'] },
      { anchor: 'bar-section', slugs: ['bar-template'] },
      { anchor: 'shared-section', slugs: null },
      { anchor: 'loose-section', slugs: null },
    ])
  })

  it('skips only an owned template\'s package', () => {
    expect(danglingJumpLinks(readJumpLinkChips(page), new Set(), ownedFoo))
      .toEqual(['bar-section', 'shared-section', 'loose-section'])
  })

  it('still fails a dangling chip of a template that is not owned', () => {
    const rendered = new Set(['shared-section', 'loose-section'])
    expect(danglingJumpLinks(readJumpLinkChips(page), rendered, ownedFoo)).toEqual(['bar-section'])
    expect(danglingJumpLinks(readJumpLinkChips(page), rendered, () => false)).toEqual(['foo-section', 'bar-section'])
  })

  it('checks a chip the page can render for any template, even when every template is owned', () => {
    expect(danglingJumpLinks(readJumpLinkChips(page), new Set(), () => true))
      .toEqual(['shared-section', 'loose-section'])
  })
})
