import { describe, expect, it } from 'vitest'
import { blogPosts, getBlogPost } from '../../data/seo/blog-posts.js'

// Content-depth gate for the Hebrew blog. These posts drive the /blog and
// /blog/[slug] route family and emit BlogPosting + FAQPage + Breadcrumb
// JSON-LD. Thin, near-empty entries hurt both readers and rankings, so this
// suite pins a floor: every post must carry real structured body content, a
// Hebrew voice, FAQ depth, and >=2 down-funnel internal links (the editorial
// guardrail documented at the top of blog-posts.js). The floors sit safely
// below current content so they catch regressions, not legitimate edits.

const MIN_BODY_WORDS = 280
const MIN_SECTIONS = 3
const MIN_FAQS = 3
const MIN_TAKEAWAYS = 3
const MIN_RELATED_LINKS = 2

const hasHebrew = (value: unknown) => /[\u0590-\u05FF]/.test(String(value || ''))
const wordCount = (value: unknown) =>
  String(value || '')
    .split(/\s+/)
    .filter(Boolean).length

const bodyWordCount = (post: any) => {
  let words = wordCount(post.intro)
  for (const section of post.sections || []) {
    words += wordCount(section.heading)
    for (const paragraph of section.paragraphs || []) words += wordCount(paragraph)
    for (const item of section.list || []) words += wordCount(item)
  }
  for (const takeaway of post.keyTakeaways || []) words += wordCount(takeaway)
  for (const faq of post.faqs || []) words += wordCount(faq.question) + wordCount(faq.answer)
  return words
}

describe('blog content-depth gate', () => {
  it('has at least one post and unique, slash-tolerant slugs', () => {
    expect(blogPosts.length).toBeGreaterThan(0)
    const slugs = blogPosts.map((post) => post.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    for (const slug of slugs) {
      expect(slug).toMatch(/^[a-z0-9-]+$/)
      expect(getBlogPost(slug)?.slug).toBe(slug)
    }
  })

  it.each(blogPosts.map((post) => [post.slug, post]))(
    'post "%s" carries the required SEO metadata in Hebrew',
    (_slug, post: any) => {
      for (const field of ['title', 'metaTitle', 'metaDescription', 'excerpt', 'intro']) {
        expect(post[field], `${field} present`).toBeTruthy()
        expect(hasHebrew(post[field]), `${field} is Hebrew`).toBe(true)
      }
      expect(Array.isArray(post.keywords) && post.keywords.length).toBeGreaterThan(0)
      expect(post.publishedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(post.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    },
  )

  it.each(blogPosts.map((post) => [post.slug, post]))(
    'post "%s" meets the structural content floor',
    (_slug, post: any) => {
      expect(post.sections?.length || 0).toBeGreaterThanOrEqual(MIN_SECTIONS)
      for (const section of post.sections || []) {
        expect(hasHebrew(section.heading), 'section heading is Hebrew').toBe(true)
        const hasParagraph = (section.paragraphs || []).some((p: string) => wordCount(p) > 0)
        const hasList = (section.list || []).length > 0
        expect(hasParagraph || hasList, 'section has paragraph or list body').toBe(true)
      }

      expect(post.keyTakeaways?.length || 0).toBeGreaterThanOrEqual(MIN_TAKEAWAYS)

      expect(post.faqs?.length || 0).toBeGreaterThanOrEqual(MIN_FAQS)
      for (const faq of post.faqs || []) {
        expect(hasHebrew(faq.question), 'faq question is Hebrew').toBe(true)
        expect(hasHebrew(faq.answer), 'faq answer is Hebrew').toBe(true)
      }

      expect(bodyWordCount(post)).toBeGreaterThanOrEqual(MIN_BODY_WORDS)
    },
  )

  it.each(blogPosts.map((post) => [post.slug, post]))(
    'post "%s" links down-funnel to internal pages',
    (_slug, post: any) => {
      const links = post.relatedLinks || []
      expect(links.length).toBeGreaterThanOrEqual(MIN_RELATED_LINKS)
      for (const link of links) {
        expect(hasHebrew(link.label), 'related link label is Hebrew').toBe(true)
        expect(String(link.to).startsWith('/'), 'related link is internal').toBe(true)
      }
    },
  )
})
