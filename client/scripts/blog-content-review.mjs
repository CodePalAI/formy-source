#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { STANDING_APPROVAL } from '../data/editorial/standing-approval.js'
import { blogPosts, getBlogPost } from '../data/seo/blog-posts.js'

export const BLOG_REVIEW_CHECKS = [
  'bodyAndFacts',
  'titlesAndDescriptions',
  'structuredData',
  'imagesAndAltText',
  'authorshipDatesAndDisclosure',
]

const clientRoot = fileURLToPath(new URL('../', import.meta.url))
const manifestPath = resolve(clientRoot, 'data/editorial/blog-reviews.json')

function stable(value) {
  if (Array.isArray(value)) return value.map(stable)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]))
  }
  return value
}

function digest(value) {
  return createHash('sha256').update(JSON.stringify(stable(value))).digest('hex')
}

// A post's `provenance` (capabilities, lastVerified, author, approvedBy; SEO
// plan item #2) is bookkeeping about the post that no reader sees, so recording
// a check against the product does not ask for the post to be approved again.
// If a renderer ever shows it, the renderer's own change re-binds the review.
const withoutProvenance = ({ provenance: _provenance, ...post }) => post

export function blogReviewRevision(post, inputs) {
  const reviewed = Array.isArray(post) ? post.map(withoutProvenance) : withoutProvenance(post)
  return digest({ version: 1, post: reviewed, inputs })
}

const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/

const parseTimestamp = value => (typeof value === 'string' && RFC3339.test(value) ? Date.parse(value) : NaN)

// Keys that belong to a manual fact-check record. A standing-approval record
// must not carry them: it records an approval for publication, and nothing in it
// may read as a line-by-line check that did not happen.
const MANUAL_REVIEW_KEYS = ['reviewer', 'reviewedAt', 'checks', 'evidence']

// Tomer Gal's standing approval (data/editorial/standing-approval.js): the
// approver, the dated approval text and the decision record, bound to the
// revision it was recorded for.
function standingApprovalProblems(page, review, now) {
  const problems = []
  if (review.approvedBy !== STANDING_APPROVAL.approvedBy) {
    problems.push(`${page.route}: a standing approval must name ${STANDING_APPROVAL.approvedBy}`)
  }
  if (review.approval !== STANDING_APPROVAL.approval) {
    problems.push(`${page.route}: a standing approval must read "${STANDING_APPROVAL.approval}"`)
  }
  if (review.decision !== STANDING_APPROVAL.decision) {
    problems.push(`${page.route}: a standing approval must cite ${STANDING_APPROVAL.decision}`)
  }
  const recordedAt = parseTimestamp(review.recordedAt)
  if (!Number.isFinite(recordedAt) || recordedAt > now.getTime()
    || recordedAt < Date.parse(`${STANDING_APPROVAL.date}T00:00:00+03:00`)) {
    problems.push(`${page.route}: a real recording time on or after ${STANDING_APPROVAL.date} is required`)
  }
  if (MANUAL_REVIEW_KEYS.some(key => Object.hasOwn(review, key))) {
    problems.push(`${page.route}: a standing approval must not claim manual fact-check fields`)
  }
  return problems
}

export function blogReviewProblems(pages, manifest, now = new Date()) {
  if (manifest?.version !== 1 || !Array.isArray(manifest.reviews)) return ['Invalid blog review manifest.']
  const problems = []
  const seen = new Set()
  for (const review of manifest.reviews) {
    if (seen.has(review?.route)) problems.push(`Duplicate review: ${review?.route}`)
    seen.add(review?.route)
    if (!pages.some(page => page.route === review?.route)) problems.push(`Unknown review route: ${review?.route}`)
  }
  for (const page of pages) {
    const review = manifest.reviews.find(item => item?.route === page.route)
    if (!review) {
      problems.push(`${page.route}: approval record missing (${page.revision})`)
      continue
    }
    if (review.revision !== page.revision) problems.push(`${page.route}: recorded revision is stale`)
    if (review.method === STANDING_APPROVAL.method) {
      problems.push(...standingApprovalProblems(page, review, now))
      continue
    }
    if (review.method !== 'manual-factcheck') {
      problems.push(`${page.route}: method must be manual-factcheck or ${STANDING_APPROVAL.method}`)
      continue
    }
    if (typeof review.reviewer !== 'string' || review.reviewer.trim().length < 2) {
      problems.push(`${page.route}: an accountable human reviewer is required`)
    }
    const reviewedAt = parseTimestamp(review.reviewedAt)
    if (!Number.isFinite(reviewedAt) || reviewedAt > now.getTime()) {
      problems.push(`${page.route}: a real, non-future review date is required`)
    }
    for (const check of BLOG_REVIEW_CHECKS) {
      if (review.checks?.[check] !== true) problems.push(`${page.route}: review must cover ${check}`)
    }
    if (!Array.isArray(review.evidence) || !review.evidence.length || review.evidence.some(item =>
      typeof item?.claim !== 'string' || !item.claim.trim()
      || typeof item?.source !== 'string' || !item.source.trim()
      || typeof item?.finding !== 'string' || !item.finding.trim(),
    )) {
      problems.push(`${page.route}: claim/source/finding evidence is required`)
    }
  }
  return problems
}

export function currentBlogReviewPages(root = clientRoot) {
  const inputs = { 'blog-lookup': digest(getBlogPost.toString()) }
  const visited = new Set()
  function readInput(path) {
    // Each post is bound separately below, so another post's edit does not
    // invalidate every review. Imported source data and tools remain bound.
    if (visited.has(path) || path === 'data/seo/blog-posts.js') return
    visited.add(path)
    const bytes = readFileSync(resolve(root, path))
    inputs[path] = createHash('sha256').update(bytes).digest('hex')
    if (!/\.(?:vue|[cm]?js|ts)$/.test(path)) return
    const source = bytes.toString('utf8')
    for (const match of source.matchAll(/(?:from\s*|import\s*(?:\(\s*)?)['"]([^'"]+)['"]/g)) {
      const specifier = match[1]
      if (!specifier.startsWith('~/') && !specifier.startsWith('.')) continue
      const base = specifier.startsWith('~/')
        ? resolve(root, specifier.slice(2))
        : resolve(root, dirname(path), specifier)
      const target = [base, ...['.js', '.mjs', '.ts', '.vue', '.json', '/index.js'].map(ext => base + ext)]
        .find(candidate => existsSync(candidate) && statSync(candidate).isFile())
      if (!target) throw new Error(`Unresolved blog review input: ${path} -> ${specifier}`)
      readInput(relative(root, target))
    }
    for (const match of source.matchAll(/<(?:Lazy)?Tools([A-Z][A-Za-z0-9]*)\b/g)) {
      readInput(`components/tools/${match[1]}.vue`)
    }
  }
  // The exact page source also binds generated titles, descriptions and JSON-LD.
  for (const path of [
    'pages/blog/index.vue', 'pages/blog/[slug].vue', 'pages/editorial-policy.vue',
    'composables/useOpnSeoMeta.js', 'lib/seo/global-jsonld.js',
  ]) readInput(path)
  const images = Object.fromEntries(blogPosts.map(post => {
    const path = `public${post.heroImage}`
    return [path, createHash('sha256').update(readFileSync(resolve(root, path))).digest('hex')]
  }))
  return [
    {
      route: '/blog',
      revision: blogReviewRevision(blogPosts, { ...inputs, ...images }),
      dependencies: ['data/seo/blog-posts.js (all evaluated posts)', ...Object.keys(inputs), ...Object.keys(images)].sort(),
    },
    ...blogPosts.map(post => {
      const assetPath = `public${post.heroImage}`
      return {
        route: `/blog/${post.slug}`,
        revision: blogReviewRevision(post, { ...inputs, [assetPath]: images[assetPath] }),
        dependencies: [`data/seo/blog-posts.js (evaluated post: ${post.slug})`, ...Object.keys(inputs), assetPath].sort(),
      }
    }),
  ]
}

/**
 * Records Tomer Gal's standing approval for every route whose record is missing,
 * stale or invalid, bound to the route's current revision. A current, valid
 * record (a manual fact-check or an earlier standing approval) is kept as it is,
 * and records for routes that no longer exist are dropped. Returns a new
 * manifest; the caller writes it.
 */
export function recordStandingApprovals(pages, manifest, now = new Date()) {
  const existing = Array.isArray(manifest?.reviews) ? manifest.reviews : []
  const recordedAt = now.toISOString().replace(/\.\d{3}Z$/, 'Z')
  const reviews = pages.map((page) => {
    const current = existing.find(item => item?.route === page.route)
    if (current && blogReviewProblems([page], { version: 1, reviews: [current] }, now).length === 0) return current
    return {
      route: page.route,
      revision: page.revision,
      method: STANDING_APPROVAL.method,
      approvedBy: STANDING_APPROVAL.approvedBy,
      approval: STANDING_APPROVAL.approval,
      recordedAt,
      decision: STANDING_APPROVAL.decision,
    }
  })
  return { version: 1, reviews }
}

function summarize(manifest) {
  const methods = manifest.reviews.map(review => review.method)
  const standing = methods.filter(method => method === STANDING_APPROVAL.method).length
  return `${methods.length - standing} manual fact-check, ${standing} standing approval`
}

function main() {
  const pages = currentBlogReviewPages()
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const problems = blogReviewProblems(pages, manifest)
  const args = process.argv.slice(2).join(' ')
  if (args === '--inventory') {
    console.log(JSON.stringify({
      version: 1, pages, requiredChecks: BLOG_REVIEW_CHECKS, standingApproval: STANDING_APPROVAL, problems,
      scope: 'Approval-record inventory only; existing visibility is unchanged.',
    }, null, 2))
    return
  }
  if (args === '--record-standing-approval') {
    const next = recordStandingApprovals(pages, manifest)
    writeFileSync(manifestPath, `${JSON.stringify(next, null, 2)}\n`)
    const changed = next.reviews.filter(review => !manifest.reviews?.includes(review)).length
    console.log(`Recorded "${STANDING_APPROVAL.approval}" for ${changed} of ${pages.length} blog routes (${summarize(next)}).`)
    console.log('This records an approval for publication. It is not a manual fact-check, and it does not replace one: verify the content against the product and official sources before you record it.')
    return
  }
  if (process.argv.length !== 2) throw new Error('Usage: node scripts/blog-content-review.mjs [--inventory | --record-standing-approval]')
  if (problems.length) {
    console.warn(`Blog review advisory: ${problems.length} approval-record issues:\n${problems.join('\n')}`)
    console.warn(`After you change a post or its renderer, run \`npm run content:review:approve\` to record ${STANDING_APPROVAL.approvedBy}'s standing approval (${STANDING_APPROVAL.decision}) for the new revisions. Record manual-factcheck entries only for a review a person actually did.`)
    console.warn('Advisory only: missing or stale records do not block build, generation or publication. Existing visibility is unchanged; successful compilation does not establish factual accuracy.')
  } else {
    console.log(`Current approval records present for ${pages.length} blog pages (${summarize(manifest)}). This checks records, not the truth of their attestations.`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main()
