import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const page = 'https://formy.co.il/templates'
const fetchSpy = vi.fn(() => Promise.reject(new Error('no network in unit tests')))
let crawlableLinks: (html: string, pageUrl: string) => Set<string>

beforeAll(async () => {
  vi.stubGlobal('fetch', fetchSpy)
  ;({ crawlableLinks } = await import('../../scripts/seo/click-depth-audit.mjs'))
})

afterAll(() => {
  vi.unstubAllGlobals()
})

const links = (html: string, from = page) => [...crawlableLinks(html, from)].sort()

describe('click-depth audit: crawlableLinks', () => {
  it('does not start crawling when imported', () => {
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('collects same-site links and resolves relative hrefs against the page', () => {
    expect(links(`
      <a href="/features">x</a>
      <a class="card" href="https://formy.co.il/compare/jotform/">x</a>
      <a href='types/donation_forms'>x</a>
      <a href=/help>x</a>
    `)).toEqual(['/compare/jotform', '/features', '/help', '/types/donation_forms'])
  })

  it('drops the query string and the fragment, so a ?ref= link counts as its target', () => {
    expect(links(`
      <a href="/templates?type=donation_forms">x</a>
      <a href="/features/conversion-tracking?ref=home&amp;utm_source=x#pricing">x</a>
    `)).toEqual(['/features/conversion-tracking', '/templates'])
  })

  it('skips rel="nofollow" links, whatever else rel says', () => {
    expect(links(`
      <a href="/discount-request" rel="nofollow">x</a>
      <a rel='noopener nofollow' href="/login">x</a>
      <a href="/pricing" rel="noopener">x</a>
    `)).toEqual(['/pricing'])
  })

  it('ignores other origins, bare fragments and non-http schemes', () => {
    expect(links(`
      <a href="https://example.com/features">x</a>
      <a href="https://assets.formy.co.il/media/templates/a.png">x</a>
      <a href="#faq">x</a>
      <a href="mailto:hello@formy.co.il">x</a>
      <a href="tel:+97200000000">x</a>
      <a href="javascript:void(0)">x</a>
      <a name="anchor">x</a>
    `)).toEqual([])
  })

  it('decodes percent-encoded paths and keeps malformed ones as they are', () => {
    expect(links(`
      <a href="/blog/%D7%98%D7%95%D7%A4%D7%A1">x</a>
      <a href="/blog/%E0%A4%A">x</a>
    `)).toEqual(['/blog/%E0%A4%A', '/blog/טופס'])
  })
})
