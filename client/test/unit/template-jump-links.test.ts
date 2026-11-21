import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import { extractAnchorIds, resolveJumpLinks } from '../../lib/seo/jump-links.js'
import { demoteHeadings } from '../../lib/seo/demote-headings.js'
import { templateContentHe as catalog } from '../support/template-content.js'
import { readJumpLinkChips } from '../support/template-jump-link-packages.js'
import { legacyExample } from '../support/template-ownership.js'

const read = (relativePath) =>
  readFileSync(fileURLToPath(new URL(`../../${relativePath}`, import.meta.url)), 'utf8')

// The shipped catalog, assembled exactly the way template pages render it.
// The hard-coded chip arrays live inside the (very large) page component, so
// read them out of the source rather than mounting it.
const pageSource = read('pages/templates/[slug].vue')

const jumpLinkHrefsFor = (constantName) => {
  const start = pageSource.indexOf(`const ${constantName} = [`)
  if (start === -1) return null
  const end = pageSource.indexOf('\n]', start)
  const block = pageSource.slice(start, end)
  return [...block.matchAll(/href:\s*'([^']+)'/g)].map((match) => match[1])
}

// A template whose page package carries chips while its body has no anchor at
// all: the price quote while it is not Formy-owned, else the first other legacy
// template of that shape. The owned price quote's body anchors its own
// sections, and price-quote-form-template.test.ts pins that none of its old
// package's chips resolve into it.
const packageChips = readJumpLinkChips(pageSource)
const chipHrefsFor = (slug: string) => packageChips
  .filter((chip) => chip.slugs?.includes(slug))
  .map((chip) => `#${chip.anchor}`)
const bodyFor = (slug: string) => demoteHeadings((catalog as Record<string, any>)[slug]?.description || '', 1)
const UNANCHORED = legacyExample('price-quote-form-template', (_file: unknown, slug: string) =>
  chipHrefsFor(slug).length > 0 && extractAnchorIds(bodyFor(slug)).size === 0)

describe('template jump links', () => {
  it('reads anchor ids out of rendered body html', () => {
    const html = '<h2 id="alpha">א</h2><p>x</p><h2 id="beta">ב</h2>'
    expect([...extractAnchorIds(html)]).toEqual(['alpha', 'beta'])
  })

  it('does not treat an id-like substring inside text as an anchor', () => {
    // `\sid="` requires a real attribute boundary, so `data-id="x"` is not an anchor.
    expect([...extractAnchorIds('<p data-id="x">id="y"</p>')]).toEqual([])
  })

  it('reads single-quoted anchor ids too, which the catalog also uses', () => {
    const html = `<h2 id='alpha'>א</h2><p>x</p><h2 id="beta">ב</h2>`
    expect([...extractAnchorIds(html)]).toEqual(['alpha', 'beta'])
    expect([...extractAnchorIds(`<p data-id='x'>id='y'</p>`)]).toEqual([])
    expect(resolveJumpLinks([{ label: 'א', href: '#alpha' }], html)).toEqual([{ label: 'א', href: '#alpha' }])
  })

  it('keeps only in-page links whose target exists', () => {
    const html = '<h3 id="present">כותרת</h3>'
    const links = [
      { label: 'קיים', href: '#present' },
      { label: 'חסר', href: '#absent' },
    ]
    expect(resolveJumpLinks(links, html)).toEqual([{ label: 'קיים', href: '#present' }])
  })

  it('keeps route links, which cannot be verified against the body', () => {
    const links = [{ label: 'תבניות', href: '/templates' }]
    expect(resolveJumpLinks(links, '')).toEqual(links)
  })

  it('tolerates a missing or malformed chip list', () => {
    expect(resolveJumpLinks(undefined, '<h2 id="a"></h2>')).toEqual([])
    expect(resolveJumpLinks(null, '')).toEqual([])
    expect(resolveJumpLinks([{}, { href: '' }], '')).toEqual([])
  })

  // Production evidence: these pages each rendered a full bar of chips that
  // pointed at ids present nowhere in the document.
  it.runIf(UNANCHORED)('drops every chip on a template whose body carries no anchors at all', () => {
    const hrefs = chipHrefsFor(UNANCHORED!)
    expect(hrefs.length).toBeGreaterThan(0)

    const body = bodyFor(UNANCHORED!)
    expect(extractAnchorIds(body).size).toBe(0)

    const links = hrefs.map((href) => ({ label: href, href }))
    expect(resolveJumpLinks(links, body)).toEqual([])
  })

  // Partial resolution against the real chip list and the real rendering
  // pipeline, but with one anchor deliberately removed rather than relying on
  // a template's copy happening to be incomplete. It used to assert that
  // work-log resolved *fewer* chips than it declares; when work-log's body
  // gained the missing headings, this failed — a content fix reported as a
  // jump-link regression. The behaviour worth guarding is that a body missing
  // one anchor loses exactly that chip and keeps the rest.
  it('keeps the chips that do resolve when one anchor is missing from the body', () => {
    const hrefs = jumpLinkHrefsFor('workLogJumpLinks')
    expect(hrefs).not.toBeNull()

    const body = demoteHeadings(catalog['work-log-form-template']?.description || '', 1)
    const links = hrefs.map((href) => ({ label: href, href }))
    const anchored = links.filter((link) => body.includes(`id="${link.href.slice(1)}"`))
    expect(anchored.length).toBeGreaterThan(1)

    const [dropped, ...survivors] = anchored
    const holed = body.replace(`id="${dropped.href.slice(1)}"`, 'id="renamed-by-an-editor"')
    const resolved = resolveJumpLinks(links, holed)

    expect(resolved).toEqual(survivors)
    for (const link of resolved) {
      expect(holed).toContain(`id="${link.href.slice(1)}"`)
    }
  })

  it('never renders a chip whose anchor is absent, for every template on the page', () => {
    const constants = [...pageSource.matchAll(/const (\w*JumpLinks) = \[/g)].map((m) => m[1])
    expect(constants.length).toBeGreaterThan(30)

    for (const constant of constants) {
      const hrefs = jumpLinkHrefsFor(constant) || []
      for (const slug of Object.keys(catalog)) {
        const body = demoteHeadings(catalog[slug]?.description || '', 1)
        const links = hrefs.map((href) => ({ label: href, href }))
        for (const link of resolveJumpLinks(links, body)) {
          const id = link.href.slice(1)
          expect([`id="${id}"`, `id='${id}'`].some(attribute => body.includes(attribute)), `${constant}: #${id} on ${slug}`).toBe(true)
        }
      }
    }
  })

  // The chips and the structured data's section links trust extractAnchorIds to
  // know which sections a body renders, so check it against an HTML parser over
  // the whole catalog: an anchor the browser renders must never be invisible to it.
  it('reads every element id the browser parses out of each template body', () => {
    const container = new JSDOM('').window.document.createElement('div')
    const missed: string[] = []
    let parsed = 0

    for (const slug of Object.keys(catalog)) {
      const body = demoteHeadings(catalog[slug]?.description || '', 1)
      container.innerHTML = body
      const ids = [...container.querySelectorAll('[id]')].map(element => element.id).filter(Boolean)
      const read = extractAnchorIds(body)
      parsed += ids.length
      missed.push(...ids.filter(id => !read.has(id)).map(id => `${slug}: #${id}`))
    }

    expect(parsed).toBeGreaterThan(500)
    expect(missed).toEqual([])
  })

  it('keeps form-101 section navigation off crawlable fragment URLs', () => {
    const itemListStart = pageSource.indexOf('const form101ItemListJsonLd = computed(() => {')
    const itemListEnd = pageSource.indexOf('\n})', itemListStart)
    const itemListBlock = pageSource.slice(itemListStart, itemListEnd)

    expect(pageSource).toContain('canonical: () => (localizedTemplate.value?.slug ? `/templates/${localizedTemplate.value.slug}` : undefined)')
    expect(pageSource).toContain('v-if="isForm101Template"')
    expect(pageSource).toContain('@click="scrollToTemplateSection(link.href)"')
    expect(pageSource).toContain('enhancedTemplateConfig.value && !isForm101Template.value')
    expect(itemListBlock).toContain('url: templateCanonicalUrl.value')
    expect(itemListBlock).not.toContain('url: `${templateCanonicalUrl.value}${section.id}`')
  })
})
