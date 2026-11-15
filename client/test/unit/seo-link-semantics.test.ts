import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const readClientFile = (relativePath: string) => readFileSync(resolve(clientRoot, relativePath), 'utf8')

describe('SEO link semantics', () => {
  it('keeps public card links wrapped around visible anchor text', () => {
    for (const relativePath of [
      'components/pages/templates/SingleTemplate.vue',
      'pages/integrations/index.vue',
    ]) {
      const source = readClientFile(relativePath)

      expect(source, relativePath).not.toMatch(/<(?:NuxtLink|a)\b[^>]*(?:aria-label|:aria-label)[^>]*absolute inset-0/)
      expect(source, relativePath).not.toMatch(/<(?:NuxtLink|a)\b[^>]*(?:aria-label|:aria-label)[\s\S]{0,400}<span[^>]*absolute inset-0/)
    }
  })

  it('keeps public marketing surfaces free of dummy hash links', () => {
    for (const relativePath of [
      'pages/pricing.vue',
      'pages/integrations/index.vue',
      'components/pages/templates/TemplatePageFooter.vue',
    ]) {
      expect(readClientFile(relativePath), relativePath).not.toMatch(/href=["']\s*#?\s*["']/)
    }
  })

  it('never links template content to an undefined /templates slug', () => {
    // Real template-route segments that are pages in their own right, not slugs.
    const HUB_SEGMENTS = new Set(['types', 'industries', 'israeli-government-forms'])
    const contentFiles = readTemplateContentFiles()
    const definedSlugs = new Set<string>(contentFiles.keys())

    const collectStrings = (value: unknown): string[] => {
      if (typeof value === 'string') return [value]
      if (Array.isArray(value)) return value.flatMap(collectStrings)
      if (value && typeof value === 'object') return Object.values(value).flatMap(collectStrings)
      return []
    }

    const sources: Array<[string, string]> = [
      ...[...contentFiles.entries()].flatMap(([slug, file]) =>
        collectStrings(file).map(value => [`data/templates/content/${slug}.json`, value] as [string, string]),
      ),
      ['data/forms/templates/meta.he.js', readClientFile('data/forms/templates/meta.he.js')],
    ]

    const brokenLinks: string[] = []
    for (const [relativePath, source] of sources) {
      // Match real `/templates/<slug>` page links only. The negative lookbehind
      // skips `/img/templates/photo-*.jpg` image-asset paths, which are static
      // assets — not template-page links — and must not be treated as slugs.
      for (const match of source.matchAll(/(?<!\/img)\/templates\/([a-z0-9][a-z0-9-]+)/g)) {
        const slug = match[1]
        if (HUB_SEGMENTS.has(slug)) continue
        if (!definedSlugs.has(slug)) brokenLinks.push(`${slug} (linked from ${relativePath})`)
      }
    }

    expect([...new Set(brokenLinks)].sort()).toEqual([])
  })
})
