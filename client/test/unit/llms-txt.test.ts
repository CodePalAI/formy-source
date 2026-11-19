import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { linkResolves } from '../../scripts/seo/internal-link-audit.mjs'
import { pathIsInSitemapExclude } from '../../lib/seo/indexability-contract.js'
import { SITE_NAV_LINKS } from '../../data/site-navigation.js'

// client/public/llms.txt, served at formy.co.il/llms.txt (plan item #11):
// dated, every link a live page, and in step with the site's own navigation.
// Google does not read the file (developers.google.com/search/docs/fundamentals/ai-optimization-guide);
// it is a fact sheet for the assistants that do, so it is held to the pages.

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const llms = readFileSync(resolve(clientRoot, 'public/llms.txt'), 'utf8')
const ORIGIN = 'https://formy.co.il'
const links = [...new Set((llms.match(/https:\/\/formy\.co\.il[^\s)]*/g) ?? []).map((link) => link.replace(/[.,;]+$/, '')))]
const pathOf = (link: string) => (link.slice(ORIGIN.length).split(/[?#]/)[0].replace(/\/+$/, '') || '/')

// Addresses the file names that are not pages: the MCP endpoint, the API base,
// the changelog's and the blog's RSS feeds and the embed SDK.
const NOT_PAGES = new Set(['/mcp', '/api', '/changelog/feed.xml', '/blog/feed.xml', '/widgets/formy-sdk.min.js'])

describe('llms.txt', () => {
  it('says when it was last updated, no earlier than any fact it dates', () => {
    const updated = llms.match(/^Last updated: (\d{4}-\d{2}-\d{2})\./m)?.[1]
    expect(updated).toBeDefined()
    const dated = [...llms.matchAll(/(?:[Cc]hecked (?:on|against the product on)|As of) (\d{4}-\d{2}-\d{2})/g)].map((match) => match[1])
    expect(dated.length).toBeGreaterThan(10)
    for (const date of dated) expect(date <= updated!, `${date} is newer than "Last updated: ${updated}"`).toBe(true)
  })

  it('links only pages that exist and are indexable, and the few endpoints it names', () => {
    expect(links.length).toBeGreaterThan(100)
    for (const link of links) {
      const path = pathOf(link)
      if (NOT_PAGES.has(path)) continue
      expect(path === '/' || linkResolves(path), `${link} does not resolve to a page`).toBe(true)
      expect(pathIsInSitemapExclude(path), `${link} is out of the sitemap (noindexed, pruned or redirected)`).toBe(false)
    }
  })

  it('names every hub the header menu links', () => {
    for (const { to } of SITE_NAV_LINKS) expect(links, to).toContain(`${ORIGIN}${to}`)
    for (const hub of ['/sitemap', '/tools', '/templates/survey-templates']) expect(links, hub).toContain(`${ORIGIN}${hub}`)
  })

  it('states the switches production keeps off, with the pages that say so', () => {
    const boundaries = llms.slice(llms.indexOf('## Boundaries'), llms.indexOf('## Other Useful Pages'))
    expect(boundaries).toMatch(/takes no payments inside a form: the payment field is switched off/)
    expect(boundaries).toContain(`${ORIGIN}/features/payment-forms`)
    expect(boundaries).toMatch(/connecting a customer's own domain is switched off/)
    expect(boundaries).toContain(`${ORIGIN}/features/custom-domain`)
    expect(boundaries).toMatch(/no WhatsApp messages for customers/)
    expect(boundaries).toMatch(/no published app in Make's or Zapier's public app directory/)
    expect(boundaries).toMatch(/Formy is not an electronic Form 101/)
  })

  it('names the three levels of the Electronic Signature Law and the one Formy provides, as the signature page does', () => {
    const boundaries = llms.slice(llms.indexOf('## Boundaries'), llms.indexOf('## Other Useful Pages'))
    expect(boundaries).toContain('חוק חתימה אלקטרונית, התשס״א-2001')
    expect(boundaries).toMatch(/Formy provides the first level, an ordinary electronic signature/)
    expect(boundaries).toContain(`${ORIGIN}/features/digital-signature`)
    const page = readFileSync(resolve(clientRoot, 'pages/features/digital-signature.vue'), 'utf8')
    expect(page).toContain('Formy מספקת חתימה אלקטרונית רגילה')
  })

  it('gives each section heading once', () => {
    const headings = llms.split('\n').filter((line) => /^#{1,3} /.test(line))
    expect(new Set(headings).size).toBe(headings.length)
  })
})
