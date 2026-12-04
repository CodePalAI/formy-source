import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LAYOUT_NOTE_BYLINE_PAGES, LAYOUT_PROVENANCE_NOTES } from '../../data/seo/layout-provenance-notes.js'
import { PARTNERS_NOTE_CHECKED_AT, PRICING_NOTE_CHECKED_AT } from '../../data/seo/hub-note-dates.js'
import { STATIC_PAGE_PROVENANCE } from '../../data/seo/page-provenance.js'

// Which note a page shows (docs/seo/decision-log/2026-11-27-authorship-narrow.md):
// R ("he is responsible for this page") only where the page renders Tomer
// Gal's byline, I ("written with AI assistance") everywhere else, and no
// Person author on an I page.

const clientRoot = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const vueFiles = (dir: string): string[] => readdirSync(resolve(clientRoot, dir)).flatMap((name) => {
  const path = join(dir, name)
  return statSync(resolve(clientRoot, path)).isDirectory() ? vueFiles(path) : name.endsWith('.vue') ? [path] : []
})

const NOTE_TAG = /<ContentProvenanceNote\b[^>]*?\/?>/gs
const HAS_NOTE = /<ContentProvenanceNote\b/
const rendersByline = (source: string) => /rel="author"|<IndustryHubGuide\b|<CompareSwitchBody\b|<ChangelogMethod\b/.test(source)
// Components that render the note for a page whose byline sits in the page.
const BYLINE_COMPONENTS: Record<string, string[]> = {
  'components/pages/templates/IndustryHubGuide.vue': ['pages/templates/industries/[slug].vue'],
  'components/pages/compare/CompareSwitchBody.vue': ['components/pages/compare/CompareSwitchBody.vue'],
  'components/pages/changelog/ChangelogMethod.vue': ['pages/changelog/index.vue', 'pages/changelog/[month].vue'],
}

describe('the note on each page', () => {
  const files = [...vueFiles('pages'), ...vueFiles('components')]
  const withNote = files.filter((file) => HAS_NOTE.test(read(file)) && !file.endsWith('ContentProvenanceNote.vue') && !file.endsWith('LayoutProvenanceNote.vue'))

  it('is R only where the page renders his byline, and R wherever it does', () => {
    expect(withNote.length).toBeGreaterThan(40)
    for (const file of withNote) {
      const source = read(file)
      for (const tag of source.match(NOTE_TAG) || []) {
        const r = /\sbyline(?=[\s/>])|:byline=/.test(tag)
        const owners = BYLINE_COMPONENTS[file]
        const bylined = owners ? owners.every((owner) => rendersByline(read(owner))) : rendersByline(source)
        if (file === 'pages/templates/[slug].vue') {
          expect(tag, file).toContain(':byline="Boolean(templateGuideAuthor)"')
          continue
        }
        if (file === 'pages/templates/industries/[slug].vue') {
          // The hub without a guide: its guide hubs render the note in IndustryHubGuide.
          expect(r, file).toBe(false)
          expect(source).toMatch(/v-if="!hubGuide"[\s\S]{0,200}<ContentProvenanceNote/)
          continue
        }
        expect(r, `${file}: R ${r}, byline ${bylined}`).toBe(bylined)
      }
    }
  })

  it('never names the author through a prop', () => {
    for (const file of withNote) {
      for (const tag of read(file).match(NOTE_TAG) || []) expect(tag, file).not.toMatch(/\s:?author=/)
    }
  })

  it('is R in the layout only on the listed pages that render his byline', () => {
    const pageFile = (path: string) => `pages${path}.vue`
    const bylined = Object.keys(LAYOUT_PROVENANCE_NOTES)
      .filter((path) => { try { return rendersByline(read(pageFile(path))) } catch { return false } })
      .sort()
    expect([...LAYOUT_NOTE_BYLINE_PAGES].sort()).toEqual(bylined)
  })

  it('names no Person author on a page whose note is I', () => {
    const iPages = withNote.filter((file) => file.startsWith('pages/') && !rendersByline(read(file)) && file !== 'pages/templates/[slug].vue')
    const layoutI = Object.keys(LAYOUT_PROVENANCE_NOTES)
      .filter((path) => !LAYOUT_NOTE_BYLINE_PAGES.includes(path))
      .map((path) => `pages${path}.vue`)
      .filter((file) => { try { read(file); return true } catch { return false } })
    expect(iPages.length + layoutI.length).toBeGreaterThan(20)
    for (const file of [...iPages, ...layoutI]) {
      expect(read(file), relative('.', file)).not.toMatch(/authorPersonJsonLd|TOMER_GAL/)
    }
  })

  it('shows the check dates of /pricing and /partners from their provenance records', () => {
    expect(PRICING_NOTE_CHECKED_AT).toBe(STATIC_PAGE_PROVENANCE['/pricing'].lastVerified)
    expect(PARTNERS_NOTE_CHECKED_AT).toBe(STATIC_PAGE_PROVENANCE['/partners'].lastVerified)
  })
})

describe('/editorial-policy on the tax and National Insurance guides', () => {
  it('stays true: every blog guide in their category is out of the index', async () => {
    const { blogPosts } = await import('../../data/seo/blog-posts.js')
    const { NOINDEXED_MARKETING_PAGES } = await import('../../lib/seo/indexability-contract.js')
    const category = blogPosts.find((post: { slug: string }) => post.slug === 'form-101-explained')!.category
    const guides = blogPosts.filter((post: { category: string }) => post.category === category)
    expect(guides.length).toBeGreaterThanOrEqual(8)
    for (const post of guides) expect(NOINDEXED_MARKETING_PAGES, post.slug).toHaveProperty(`/blog/${post.slug}`)
    expect(read('pages/editorial-policy.vue')).toContain('עד שאיש מקצוע מוסמך יבדוק את מדריכי הבלוג לטפסי מס ולטפסי ביטוח לאומי,')
  })
})
