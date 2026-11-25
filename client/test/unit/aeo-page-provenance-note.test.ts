import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { LAYOUT_PROVENANCE_NOTES, layoutProvenanceNoteFor } from '../../data/seo/layout-provenance-notes.js'
import { STATIC_PAGE_PROVENANCE } from '../../data/seo/page-provenance.js'
import { solutionPages } from '../../data/seo/solution-pages.js'

/**
 * Every product page says how it was written, when its claims were last checked
 * against the product and who approved it (DoD WHO-2, H2). Answer engines and
 * readers both look for that date. Feature pages whose own component has no
 * <ContentProvenanceNote> get it from the default layout; solution pages show
 * it in their hero.
 */

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const pageFile = (path: string) => {
  const direct = `pages${path}.vue`
  return existsSync(resolve(clientRoot, direct)) ? direct : `pages${path}/index.vue`
}
const rendersOwnNote = (path: string) => /<ContentProvenanceNote\b/.test(read(pageFile(path)))
const featurePaths = Object.keys(STATIC_PAGE_PROVENANCE).filter((path) => path.startsWith('/features/'))

describe('the layout provenance note', () => {
  it('covers exactly the feature pages that render no note of their own', () => {
    const expected = featurePaths.filter((path) => !rendersOwnNote(path)).sort()
    expect(Object.keys(LAYOUT_PROVENANCE_NOTES).sort()).toEqual(expected)
  })

  it('shows one date per page: none where the page shows its updated date, else the record\'s check date', () => {
    for (const [path, value] of Object.entries(LAYOUT_PROVENANCE_NOTES)) {
      const dated = /<PageUpdatedNote\b|עודכן לאחרונה/.test(read(pageFile(path)))
      const expected = dated ? null : (STATIC_PAGE_PROVENANCE as Record<string, any>)[path].lastVerified
      expect(value, path).toBe(expected)
    }
  })

  it('finds a path with a query, a fragment or a trailing slash, and nothing elsewhere', () => {
    expect(layoutProvenanceNoteFor('/features/webhooks/')).toBe(LAYOUT_PROVENANCE_NOTES['/features/webhooks'])
    expect(layoutProvenanceNoteFor('/features/webhooks?x=1#faq')).toBe(LAYOUT_PROVENANCE_NOTES['/features/webhooks'])
    expect(layoutProvenanceNoteFor('/')).toBeUndefined()
    expect(layoutProvenanceNoteFor('/pricing')).toBeUndefined()
    expect(layoutProvenanceNoteFor('/features/toString')).toBeUndefined()
  })

  it('renders above the site footer, without the owner-review line the page hero already shows', () => {
    const layout = read('layouts/default.vue')
    expect(layout.indexOf('<LayoutProvenanceNote')).toBeGreaterThan(-1)
    expect(layout.indexOf('<LayoutProvenanceNote')).toBeLessThan(layout.indexOf('<SiteFooter'))
    const component = read('components/global/LayoutProvenanceNote.vue')
    expect(component).toMatch(/<ContentProvenanceNote[^>]*:review="false"/)
    // The layout is in every page's bundle: it must not pull in the catalogs page-provenance.js imports.
    expect(read('data/seo/layout-provenance-notes.js')).not.toMatch(/^import /m)
  })
})

describe('solution pages', () => {
  it('show the provenance note under the updated date, carrying no second date, in place of the bare review line', () => {
    const source = read('pages/solutions/[slug].vue')
    expect(source).toMatch(/<PageUpdatedNote\s+:date="contentUpdatedDay"/)
    expect(source).toMatch(/<ContentProvenanceNote\s+:last-verified="null"/)
    expect(source.indexOf('<PageUpdatedNote')).toBeLessThan(source.indexOf('<ContentProvenanceNote'))
    expect(source).not.toMatch(/<OwnerReviewNote\b/)
    for (const page of solutionPages) expect(page.provenance?.author, page.slug).toBe('tomer-gal')
  })
})
