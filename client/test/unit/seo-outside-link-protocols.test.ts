import { describe, expect, it } from 'vitest'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { comparisonPages } from '../../data/seo/comparison-pages.js'

// pages/blog/[slug].vue renders a paragraph segment's `href` as an outside
// <a>, and pages/compare/[slug].vue renders each source's `href`, the
// answer-first block's included. Vue does not filter a "javascript:" URL in
// :href, so the data itself keeps every outside link on https (the security
// review of 21 Nov 2026, lane H compare item 1).
const HTTPS = /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:[/?#]|$)/i
const SITE_PATH = /^\/(?!\/)/

type Segment = string | null | { text?: string, to?: string, href?: string }
type Post = { slug: string, sections?: { paragraphs?: (string | Segment[])[] }[] }
type Page = { slug: string, sources?: { href: string }[], answerFirst?: { sources?: { items?: { href: string }[] } } }

function outsideLinkFindings(posts: Post[], pages: Page[]) {
  const findings: string[] = []
  let external = 0
  for (const post of posts) {
    for (const section of post.sections ?? []) {
      for (const paragraph of section.paragraphs ?? []) {
        if (!Array.isArray(paragraph)) continue
        for (const segment of paragraph) {
          if (!segment || typeof segment === 'string') continue
          if (!String(segment.text ?? '').trim()) findings.push(`${post.slug}: a link without words`)
          if (segment.href !== undefined) {
            external++
            if (segment.to !== undefined) findings.push(`${post.slug}: both to and href`)
            if (!HTTPS.test(segment.href)) findings.push(`${post.slug}: href ${segment.href}`)
          } else if (segment.to !== undefined && !SITE_PATH.test(segment.to) && !HTTPS.test(segment.to)) {
            // NuxtLink: a site path, or an outside page on https (some guides link an official page this way).
            findings.push(`${post.slug}: to ${segment.to}`)
          }
        }
      }
    }
  }
  for (const page of pages) {
    for (const source of page.sources ?? []) {
      if (!HTTPS.test(source.href)) findings.push(`${page.slug}: source ${source.href}`)
    }
    for (const source of page.answerFirst?.sources?.items ?? []) {
      if (!HTTPS.test(source.href)) findings.push(`${page.slug}: answer-first source ${source.href}`)
    }
  }
  return { findings, external }
}

describe('outside links in page data', () => {
  it('keeps every blog paragraph link and every comparison source on a site path or on https', () => {
    const { findings, external } = outsideLinkFindings(blogPosts as Post[], comparisonPages as Page[])
    expect(findings).toEqual([])
    // The Google Forms guide cites six Google help pages, each with its read date.
    expect(external).toBeGreaterThanOrEqual(6)
  })

  it('catches a script or plain-http link in a blog segment, a source or the answer-first block', () => {
    const { findings } = outsideLinkFindings(
      [{ slug: 'post', sections: [{ paragraphs: [['a ', { text: 'b', href: 'javascript:alert(1)' }, { text: 'c', to: 'javascript:alert(1)' }, { text: 'd', href: 'https://example.com/', to: '/x' }]] }] }],
      [{ slug: 'page', sources: [{ href: 'http://example.com/' }], answerFirst: { sources: { items: [{ href: 'javascript:alert(1)' }] } } }],
    )
    expect(findings).toEqual([
      'post: href javascript:alert(1)',
      'post: to javascript:alert(1)',
      'post: both to and href',
      'page: source http://example.com/',
      'page: answer-first source javascript:alert(1)',
    ])
  })
})
