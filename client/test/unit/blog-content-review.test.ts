import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  BLOG_REVIEW_CHECKS,
  blogReviewProblems,
  blogReviewRevision,
  currentBlogReviewPages,
  recordStandingApprovals,
} from '../../scripts/blog-content-review.mjs'
import { blogCoverAlt, blogPosts, getBlogPost } from '../../data/seo/blog-posts.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'

const now = new Date('2026-10-17T00:00:00Z')
const fixtures: string[] = []
afterEach(() => {
  for (const path of fixtures.splice(0)) rmSync(path, { recursive: true, force: true })
})
const post = {
  slug: 'fixture', title: 'Title', metaTitle: 'Search title', metaDescription: 'Description',
  heroImage: '/fixture.jpg', heroAlt: 'Alt', author: 'Publisher', updatedAt: '2026-10-01',
  sections: [{ paragraphs: ['Body'] }], faqs: [{ question: 'Q', answer: 'A' }],
}
const inputs = { 'page.vue': 'renderer-hash', 'public/fixture.jpg': 'image-hash' }
const revision = blogReviewRevision(post, inputs)
const pages = [{ route: '/blog/fixture', revision }]
function reviewed() {
  return {
    version: 1,
    reviews: [{
      route: '/blog/fixture', revision, method: 'manual-factcheck',
      reviewer: 'Test reviewer (fixture only)', reviewedAt: '2026-10-11T09:00:00Z',
      checks: Object.fromEntries(BLOG_REVIEW_CHECKS.map(key => [key, true])),
      evidence: [{ claim: 'Fixture claim', source: 'Fixture source', finding: 'Fixture comparison' }],
    }],
  }
}

function standing(overrides: Record<string, unknown> = {}) {
  return {
    version: 1,
    reviews: [{
      route: '/blog/fixture', revision, method: 'standing-approval',
      approvedBy: 'Tomer Gal (CTO)',
      approval: 'approved by Tomer Gal (CTO) — standing approval, 2026-10-16',
      recordedAt: '2026-10-16T10:00:00+03:00',
      decision: 'docs/seo/decision-log/2026-10-16-tomer-authorship-standing-approval.md',
      ...overrides,
    }],
  }
}

describe('static blog publication review', () => {
  it('requires a current approval record, not an inventory or automated pass', () => {
    expect(blogReviewProblems(pages, { version: 1, reviews: [] }, now)).toHaveLength(1)
    expect(blogReviewProblems(pages, reviewed(), now)).toEqual([])
    expect(blogReviewProblems(pages, standing(), now)).toEqual([])
    const automated = reviewed()
    automated.reviews[0].method = 'automated-checks'
    expect(blogReviewProblems(pages, automated, now)).toContain('/blog/fixture: method must be manual-factcheck or standing-approval')
  })

  it('records the standing approval exactly as the decision states it', () => {
    expect(STANDING_APPROVAL).toEqual({
      method: 'standing-approval',
      approvedBy: 'Tomer Gal (CTO)',
      date: '2026-10-16',
      approval: 'approved by Tomer Gal (CTO) — standing approval, 2026-10-16',
      decision: 'docs/seo/decision-log/2026-10-16-tomer-authorship-standing-approval.md',
    })
    expect(existsSync(fileURLToPath(new URL(`../../../${STANDING_APPROVAL.decision}`, import.meta.url)))).toBe(true)
    expect(blogReviewProblems(pages, standing({ approvedBy: 'Someone else' }), now))
      .toContain('/blog/fixture: a standing approval must name Tomer Gal (CTO)')
    expect(blogReviewProblems(pages, standing({ approval: 'approved' }), now))
      .toContain('/blog/fixture: a standing approval must read "approved by Tomer Gal (CTO) — standing approval, 2026-10-16"')
    expect(blogReviewProblems(pages, standing({ decision: 'docs/other.md' }), now))
      .toContain(`/blog/fixture: a standing approval must cite ${STANDING_APPROVAL.decision}`)
  })

  it('never lets a standing approval read as a manual fact-check', () => {
    for (const extra of [
      { reviewer: 'Tomer Gal' },
      { reviewedAt: '2026-10-16T10:00:00+03:00' },
      { checks: Object.fromEntries(BLOG_REVIEW_CHECKS.map(key => [key, true])) },
      { evidence: [{ claim: 'c', source: 's', finding: 'f' }] },
    ]) {
      expect(blogReviewProblems(pages, standing(extra), now))
        .toContain('/blog/fixture: a standing approval must not claim manual fact-check fields')
    }
  })

  it('dates a standing approval no earlier than the approval and never in the future', () => {
    for (const recordedAt of ['2026-10-15T20:59:59Z', '2026-10-18T00:00:00Z', '2026-10-16', 'yesterday']) {
      expect(blogReviewProblems(pages, standing({ recordedAt }), now))
        .toContain('/blog/fixture: a real recording time on or after 2026-10-16 is required')
    }
    expect(blogReviewProblems(pages, standing({ recordedAt: '2026-10-16T00:00:00+03:00' }), now)).toEqual([])
  })

  it('records the standing approval for missing and stale routes only, and keeps current records', () => {
    const added = { ...post, slug: 'new-fixture', title: 'New article' }
    const stalePost = { ...post, slug: 'stale-fixture' }
    const current = [
      { route: '/blog/fixture', revision },
      { route: '/blog/new-fixture', revision: blogReviewRevision(added, inputs) },
      { route: '/blog/stale-fixture', revision: blogReviewRevision({ ...stalePost, title: 'Rewritten' }, inputs) },
    ]
    const manual = reviewed()
    const manifest = {
      version: 1,
      reviews: [
        manual.reviews[0],
        { ...standing().reviews[0], route: '/blog/stale-fixture', revision: blogReviewRevision(stalePost, inputs) },
        { ...standing().reviews[0], route: '/blog/deleted-fixture' },
      ],
    }
    const before = JSON.stringify(manifest)
    const next = recordStandingApprovals(current, manifest, now)
    expect(JSON.stringify(manifest)).toBe(before)
    expect(next.reviews.map(review => review.route)).toEqual(current.map(page => page.route))
    expect(next.reviews[0]).toBe(manifest.reviews[0])
    for (const record of next.reviews.slice(1)) {
      expect(record).toEqual({
        route: record.route,
        revision: current.find(page => page.route === record.route)!.revision,
        method: 'standing-approval',
        approvedBy: 'Tomer Gal (CTO)',
        approval: 'approved by Tomer Gal (CTO) — standing approval, 2026-10-16',
        recordedAt: '2026-10-17T00:00:00Z',
        decision: STANDING_APPROVAL.decision,
      })
    }
    expect(blogReviewProblems(current, next, now)).toEqual([])
    expect(recordStandingApprovals(current, next, now).reviews.every((record, index) => record === next.reviews[index])).toBe(true)
  })

  it('keeps every committed record truthful about what it attests', () => {
    const manifest = JSON.parse(readFileSync(new URL('../../data/editorial/blog-reviews.json', import.meta.url), 'utf8'))
    expect(manifest.version).toBe(1)
    for (const record of manifest.reviews) {
      expect(['manual-factcheck', 'standing-approval'], record.route).toContain(record.method)
      if (record.method !== 'standing-approval') continue
      expect(record.approvedBy, record.route).toBe(STANDING_APPROVAL.approvedBy)
      expect(record.approval, record.route).toBe(STANDING_APPROVAL.approval)
      expect(record.decision, record.route).toBe(STANDING_APPROVAL.decision)
      for (const key of ['reviewer', 'reviewedAt', 'checks', 'evidence']) expect(record, record.route).not.toHaveProperty(key)
    }
  })

  it('requires a separate review for a newly added article without relabeling an existing review', () => {
    const added = { ...post, slug: 'new-fixture', title: 'New article' }
    const newPage = { route: '/blog/new-fixture', revision: blogReviewRevision(added, inputs) }
    const manifest = reviewed()
    const before = JSON.stringify(manifest)
    expect(blogReviewProblems([...pages, newPage], manifest, now)).toEqual([
      `/blog/new-fixture: approval record missing (${newPage.revision})`,
    ])
    expect(JSON.stringify(manifest)).toBe(before)
  })

  it.each(Object.keys(post))('invalidates review after a %s change', key => {
    const changed = { ...post, [key]: 'changed' }
    expect(blogReviewRevision(changed, inputs)).not.toBe(revision)
    const next = [{ route: '/blog/fixture', revision: blogReviewRevision(changed, inputs) }]
    expect(blogReviewProblems(next, reviewed(), now)).toContain('/blog/fixture: recorded revision is stale')
    expect(blogReviewProblems(next, standing(), now)).toContain('/blog/fixture: recorded revision is stale')
  })

  it('binds rendered metadata and actual image bytes, without depending on key order', () => {
    expect(blogReviewRevision(post, { ...inputs, 'page.vue': 'new' })).not.toBe(revision)
    expect(blogReviewRevision(post, { ...inputs, 'public/fixture.jpg': 'new' })).not.toBe(revision)
    expect(blogReviewRevision({ ...post, title: post.title }, { ...inputs })).toBe(revision)
  })

  it.each(BLOG_REVIEW_CHECKS)('rejects missing human coverage of %s', key => {
    const manifest = reviewed()
    manifest.reviews[0].checks[key] = false
    expect(blogReviewProblems(pages, manifest, now)).toContain(`/blog/fixture: review must cover ${key}`)
  })

  it('rejects incomplete attribution, evidence, future dates and duplicate records', () => {
    const manifest = reviewed()
    manifest.reviews[0].reviewer = ''
    manifest.reviews[0].reviewedAt = '2027-01-01T00:00:00Z'
    manifest.reviews[0].evidence = []
    expect(blogReviewProblems(pages, manifest, now)).toHaveLength(3)
    const duplicate = reviewed()
    duplicate.reviews.push(duplicate.reviews[0])
    expect(blogReviewProblems(pages, duplicate, now)).toContain('Duplicate review: /blog/fixture')
  })

  it('inventories every existing blog route without fabricating or publishing review records', () => {
    const inventory = currentBlogReviewPages()
    expect(inventory.map(page => page.route)).toEqual(['/blog', ...blogPosts.map(post => `/blog/${post.slug}`)])
    expect(inventory.every(page => /^[a-f0-9]{64}$/.test(page.revision))).toBe(true)
    expect(inventory[0].dependencies).toContain('pages/blog/[slug].vue')
    expect(inventory[0].dependencies).toContain('composables/useOpnSeoMeta.js')
    expect(inventory[0].dependencies).toContain(`public${blogPosts[0].heroImage}`)
  })

  it('keeps review reporting outside lifecycle, development, lint and test commands', () => {
    const { scripts } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
    for (const [command, script] of Object.entries(scripts)) {
      if (['content:review:check', 'content:review:inventory', 'content:review:approve'].includes(command)) continue
      expect(script, command).not.toContain('content:review')
      expect(script, command).not.toContain('blog-content-review')
    }
    expect(scripts['content:review:check']).toBe('node ./scripts/blog-content-review.mjs')
    expect(scripts['content:review:inventory']).toBe('node ./scripts/blog-content-review.mjs --inventory')
    expect(scripts['content:review:approve']).toBe('node ./scripts/blog-content-review.mjs --record-standing-approval')
  })

  it.each([
    'scripts/preflight.sh',
    '.github/workflows/formy-ci.yml',
    '.github/workflows/ci-cd.yml',
    '.github/workflows/deploy-prod.yml',
    'docker/Dockerfile.client',
    'amplify.yml',
    'client/scripts/build.mjs',
    'client/scripts/build-stage.mjs',
    'client/scripts/run-host-dev.mjs',
  ])('keeps %s independent of the optional editorial checker', path => {
    const source = readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8')
    expect(source).not.toContain('content:review')
    expect(source).not.toContain('blog-content-review')
  })

  it('keeps dependency and install metadata aligned with the package lock', () => {
    const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
    const lock = JSON.parse(readFileSync(new URL('../../package-lock.json', import.meta.url), 'utf8'))
    const root = lock.packages['']
    for (const key of ['dependencies', 'devDependencies', 'optionalDependencies', 'engines']) {
      expect(root[key], key).toEqual(manifest[key])
    }
    expect(root.hasInstallScript).toBe(Boolean(
      manifest.scripts.preinstall || manifest.scripts.install || manifest.scripts.postinstall,
    ))
  })

  it.each(['build', 'generate'])('allows npm %s without invoking editorial review', command => {
    const { scripts } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
    const cache = fileURLToPath(new URL('../../.cache/', import.meta.url))
    mkdirSync(cache, { recursive: true })
    const root = mkdtempSync(resolve(cache, 'blog-lifecycle-'))
    fixtures.push(root)
    writeFileSync(resolve(root, 'package.json'), JSON.stringify({
      scripts: {
        [`pre${command}`]: scripts[`pre${command}`],
        'content:review:check': 'node -e "process.exit(17)"',
        'seo:og:check': 'node -e "process.exit(0)"',
        'guard:generated': 'node -e "process.exit(0)"',
        'sitemap:lastmod': 'node -e "process.exit(0)"',
        [command]: 'node -e "require(\'node:fs\').writeFileSync(\'compiled\', \'yes\')"',
      },
    }))
    const env = { ...process.env }
    delete env.NODE_OPTIONS // The test runner's relative preload does not exist in the fixture.
    const result = spawnSync('npm', ['run', command], { cwd: root, encoding: 'utf8', env })
    expect(result.status, result.stderr).toBe(0)
    expect(existsSync(resolve(root, 'compiled'))).toBe(true)
  })

  it('reports current review records without blocking or changing the manifest', () => {
    const manifestPath = fileURLToPath(new URL('../../data/editorial/blog-reviews.json', import.meta.url))
    const before = readFileSync(manifestPath, 'utf8')
    const script = fileURLToPath(new URL('../../scripts/blog-content-review.mjs', import.meta.url))
    const result = spawnSync(process.execPath, [script], { encoding: 'utf8' })
    expect(result.status, result.stderr).toBe(0)
    const output = result.stdout + result.stderr
    expect(output).not.toContain('Production npm build/generate require current review records')
    expect(output).not.toContain('Strict blog prepublication review check failed')
    const problems = blogReviewProblems(currentBlogReviewPages(), JSON.parse(before))
    if (problems.length) {
      expect(result.stderr).toContain('Blog review advisory:')
      for (const problem of problems) expect(result.stderr).toContain(problem)
      expect(result.stderr).toContain('missing or stale records do not block')
    } else {
      expect(result.stdout).toContain('Current approval records present')
    }
    expect(readFileSync(manifestPath, 'utf8')).toBe(before)
  })

  it('invalidates actual route revisions when embedded tools, imported facts or image bytes change', () => {
    const cache = fileURLToPath(new URL('../../.cache/', import.meta.url))
    mkdirSync(cache, { recursive: true })
    const root = mkdtempSync(resolve(cache, 'blog-review-'))
    fixtures.push(root)
    function write(path: string, content: string) {
      const target = resolve(root, path)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, content)
    }
    for (const path of [
      'pages/blog/index.vue', 'pages/editorial-policy.vue',
      'composables/useOpnSeoMeta.js', 'lib/seo/global-jsonld.js',
    ]) write(path, '')
    write('pages/blog/[slug].vue', '<LazyToolsFixture />')
    write('components/tools/Fixture.vue', "<script>import facts from '~/data/review-facts.js'</script>")
    write('data/review-facts.js', 'export default "original facts"')
    for (const post of blogPosts) write(`public${post.heroImage}`, 'original image')
    const before = currentBlogReviewPages(root)
    write('data/review-facts.js', 'export default "changed facts"')
    const afterFacts = currentBlogReviewPages(root)
    expect(afterFacts.every((page, index) => page.revision !== before[index].revision)).toBe(true)
    write('components/tools/Fixture.vue', '<template>Different tool content</template>')
    const afterTool = currentBlogReviewPages(root)
    expect(afterTool[1].revision).not.toBe(afterFacts[1].revision)
    write(`public${blogPosts[0].heroImage}`, 'different image bytes')
    const afterImage = currentBlogReviewPages(root)
    expect(afterImage[0].revision).not.toBe(afterTool[0].revision)
    expect(afterImage[1].revision).not.toBe(afterTool[1].revision)
  })
})

describe('blog factual-claim regressions', () => {
  it('describes each shared hero image, not an imagined topic-specific scene', () => {
    for (const post of blogPosts) {
      if (post.heroImage === '/img/social-preview.jpg') {
        expect(post.heroAlt).toBe('כרטיס Formy: טפסים דיגיטליים בעברית מלאה, לצד הדמיה של טופס יצירת קשר')
      } else if (post.heroImage === '/img/templates/photo-1560518883-ce09059eeffa.jpg') {
        expect(post.heroAlt).toBe('תמונת המחשה: דגם של בית ומפתחות על שולחן')
      }
    }
  })

  it('shows the shared brand card as decorative beside a post title, and describes it only in share previews', () => {
    for (const post of blogPosts) {
      expect(blogCoverAlt(post), post.slug).toBe(post.heroImage === '/img/social-preview.jpg' ? '' : post.heroAlt)
    }
    const page = readFileSync(new URL('../../pages/blog/[slug].vue', import.meta.url), 'utf8')
    const hub = readFileSync(new URL('../../pages/blog/index.vue', import.meta.url), 'utf8')
    expect(hub).toContain(':alt="blogCoverAlt(post)"')
    expect(page).toContain(':alt="blogCoverAlt(post)"')
    expect(page).toContain('ogImageAlt: post.heroAlt')
  })

  it('does not promise a tax benefit for merely completing Form 101', () => {
    const post = getBlogPost('form-101-explained')
    expect(post.metaDescription).toContain('אינו מבטיח')
    expect(post.intro).toContain('בכפוף לתנאי הזכאות')
    expect(post.keyTakeaways.join(' ')).not.toContain('מילוי נכון מבטיח')
    expect(post.faqs.find(faq => faq.question === 'למה צריך למלא טופס 101?').answer).toContain('אינו מבטיח')
    expect(post.officialSources[0].url).toBe('https://www.gov.il/he/service/itc101')
  })

  it('does not turn source links into a completed factcheck or all guides into Free features', () => {
    const page = readFileSync(new URL('../../pages/blog/[slug].vue', import.meta.url), 'utf8')
    const hub = readFileSync(new URL('../../pages/blog/index.vue', import.meta.url), 'utf8')
    expect(page).toContain('עצם הקישור למקור אינו מעיד שכל פרט במדריך נבדק')
    expect(page).not.toContain('כל פרט מחייב נבדק מול המקור הרשמי')
    expect(hub).not.toContain('כל מה שמוסבר במדריכים אפשר להריץ בפועל במסלול החינמי')
    expect(hub).toContain('תכונות ומכסות תלויות במסלול')
  })
})
