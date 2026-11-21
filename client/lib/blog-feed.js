/**
 * The blog's RSS 2.0 feed (/blog/feed.xml): every post the sitemap lists,
 * newest first, dated by the day it was first published. Feed readers, Bing
 * and the assistants that follow feeds discover new guides from it the day
 * they ship, without waiting for the next sitemap read.
 *
 * Built from the same data as the pages (data/seo/blog-posts.js), so a post's
 * title, summary, author and dates cannot differ between the page and the
 * feed. No Vue and no network: the server route and the unit tests share it.
 */
import { BLOG_FEED_PATH, blogPosts as BLOG_POSTS } from '../data/seo/blog-posts.js'
import { getAuthor } from '../data/authors.js'
import { escapeXml, rfc822IsraelDate } from './changelog.js'
import { israelMidnightIso } from './video/media-time.js'
import { pathIsInSitemapExclude } from './seo/indexability-contract.js'

export const BLOG_PATH = '/blog'
export { BLOG_FEED_PATH }
export const BLOG_FEED_TITLE = 'הבלוג של Formy'
export const BLOG_FEED_DESCRIPTION = 'מדריכים בעברית על טפסים דיגיטליים, חתימה אלקטרונית וטפסים ממשלתיים בישראל, מאת תומר גל, שותף מייסד ו-CTO של Formy.'

const stripTrailingSlash = (value) => String(value || '').replace(/\/+$/, '')
const postPath = (post) => `${BLOG_PATH}/${post.slug}`
const postDate = (post) => post.updatedAt || post.publishedAt

/** The posts the feed lists: published, in the sitemap, newest first. */
export function blogFeedPosts(posts = BLOG_POSTS) {
  return posts
    .filter((post) => post?.slug && post.publishedAt && !pathIsInSitemapExclude(postPath(post)))
    .slice()
    .sort((a, b) => (b.publishedAt.localeCompare(a.publishedAt)) || a.slug.localeCompare(b.slug))
}

/** The day the newest post was published or last updated, or null. */
export function blogUpdatedAt(posts = BLOG_POSTS) {
  return blogFeedPosts(posts).map(postDate).filter(Boolean).sort().at(-1) ?? null
}

export function buildBlogFeed({ origin = '', posts = BLOG_POSTS } = {}) {
  const base = stripTrailingSlash(origin)
  const listed = blogFeedPosts(posts)
  const updatedAt = blogUpdatedAt(posts)
  const items = listed.map((post) => {
    const url = `${base}${postPath(post)}`
    const author = getAuthor(post.author)
    return [
      '    <item>',
      `      <title>${escapeXml(post.title)}</title>`,
      `      <link>${escapeXml(url)}</link>`,
      `      <guid isPermaLink="true">${escapeXml(url)}</guid>`,
      `      <pubDate>${rfc822IsraelDate(post.publishedAt)}</pubDate>`,
      ...(author ? [`      <dc:creator>${escapeXml(author.name)}</dc:creator>`] : []),
      ...(post.category ? [`      <category>${escapeXml(post.category)}</category>`] : []),
      `      <description>${escapeXml(post.excerpt || post.metaDescription || '')}</description>`,
      '    </item>',
    ].join('\n')
  })
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">',
    '  <channel>',
    `    <title>${escapeXml(BLOG_FEED_TITLE)}</title>`,
    `    <link>${escapeXml(`${base}${BLOG_PATH}`)}</link>`,
    `    <atom:link href="${escapeXml(`${base}${BLOG_FEED_PATH}`)}" rel="self" type="application/rss+xml"/>`,
    `    <description>${escapeXml(BLOG_FEED_DESCRIPTION)}</description>`,
    '    <language>he</language>',
    ...(updatedAt ? [`    <lastBuildDate>${rfc822IsraelDate(updatedAt)}</lastBuildDate>`] : []),
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n')
  return { xml, lastModified: updatedAt ? israelMidnightIso(updatedAt) : null }
}
