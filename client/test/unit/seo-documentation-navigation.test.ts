import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import docsConfig from '../../../docs/docs.json'

function navigationPages(value: unknown): string[] {
  if (!value || typeof value !== 'object') return []

  return Object.entries(value).flatMap(([key, child]) => {
    if (key === 'pages' && Array.isArray(child)) {
      return child.flatMap((page) => typeof page === 'string' ? [page] : navigationPages(page))
    }
    return navigationPages(child)
  })
}

describe('published documentation SEO', () => {
  const pages = navigationPages(docsConfig.navigation)

  it('publishes a nonempty, unique navigation tree', () => {
    expect(pages.length).toBeGreaterThan(0)
    expect(new Set(pages).size).toBe(pages.length)
  })

  it.each(pages)('keeps %s linked to real content with authored or OpenAPI metadata', (page) => {
    const file = fileURLToPath(new URL(`../../../docs/${page}.mdx`, import.meta.url))
    expect(existsSync(file), `Missing documentation route: ${page}`).toBe(true)
    const source = readFileSync(file, 'utf8')
    const frontmatter = source.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || ''
    if (/^openapi:\s*(get|post|put|patch|delete)\s+\//m.test(frontmatter)) return
    expect(frontmatter).toMatch(/^title:\s*\S/m)
    expect(frontmatter).toMatch(/^description:\s*\S/m)
  })
})
