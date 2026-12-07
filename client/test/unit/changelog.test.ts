import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import keywordMap from '~/data/seo/keyword-map.json'
import { capabilities } from '~/data/capabilities.js'
import { CHANGELOG_AUTHOR_ID, CHANGELOG_FEED_PATH, CHANGELOG_MONTHS, CHANGELOG_PATH } from '~/data/changelog/index.js'
import { STANDING_APPROVAL } from '~/data/editorial/standing-approval.js'
import { CAPABILITY_JOBS, CAPABILITY_ROWS } from '~/data/seo/capability-directory.js'
import { CHANGELOG_EVIDENCE, CHANGELOG_MONTH_VERIFIED_AT, CHANGELOG_PROVENANCE } from '~/data/seo/changelog-provenance.js'
import { CODE_CAPABILITIES, STATIC_PAGE_PROVENANCE } from '~/data/seo/page-provenance.js'
import { getHelpArticle } from '~/data/help/catalog.js'
import { normalizeSignupRef } from '~/lib/auth/signup-ref.js'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix.js'
import {
  availabilityText,
  buildChangelogFeed,
  buildChangelogIndexJsonLd,
  buildDigestJsonLd,
  changelogEntries,
  changelogLinkIsLive,
  changelogMonths,
  changelogUpdatedAt,
  entryPath,
  getChangelogMonth,
  hebrewDate,
  hebrewMonth,
  hebrewMonthIn,
  monthPath,
  neighbourMonths,
  resolveChangelogEntry,
  resolveEntryAvailability,
  rfc822IsraelDate,
} from '~/lib/changelog.js'
import {
  CHANGELOG_MONTH_FILE_PATTERN,
  INDEXABLE_DYNAMIC_ROUTE_FAMILIES,
  STATIC_MARKETING_SITEMAP_ENTRIES,
  changelogMonthSource,
  pathIsIndexableMarketingRoute,
  staticMarketingDataSources,
  staticMarketingPageSources,
} from '~/lib/seo/indexability-contract.js'
import sitemap, { getChangelogDigestUrls } from '../../sitemap.js'
import { collectMarketingPages } from '../../scripts/seo/page-provenance-inventory.mjs'
import { auditResult, linkResolves } from '../../scripts/seo/internal-link-audit.mjs'

/*
 * Formy's public changelog (SEO + GEO plan item #33): /changelog, one digest
 * per month (/changelog/<yyyy-mm>) and an RSS feed. The data rules are in
 * client/data/changelog/index.js and the brief is
 * docs/seo/briefs/changelog/_batch-2026-10-17.md. These tests pin the shape of
 * the data and every place the family is registered; whether an entry is true
 * is the claims ledger's job, checked against main and the production deploys.
 */

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')

const DATE = /^\d{4}-\d{2}-\d{2}$/
const SHA = /^[0-9a-f]{7,12}$/
const months = changelogMonths()
const entries = changelogEntries()

const knownCapabilityIds = new Set<string>([
  ...CAPABILITY_ROWS.map((row: { id: string }) => row.id),
  ...capabilities.map((capability: { id: string }) => capability.id),
  ...CODE_CAPABILITIES.map((capability: { id: string }) => capability.id),
])
const rowIds = new Set<string>(CAPABILITY_ROWS.map((row: { id: string }) => row.id))
const jobIds = new Set<string>(CAPABILITY_JOBS.map((job: { id: string }) => job.id))

/** Width and height from a baseline or progressive JPEG's SOF segment. */
function jpegSize(path: string): { width: number, height: number } | null {
  const bytes = readFileSync(path)
  let offset = 2
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xFF) return null
    const marker = bytes[offset + 1]
    const length = bytes.readUInt16BE(offset + 2)
    if (marker >= 0xC0 && marker <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(marker)) {
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) }
    }
    offset += 2 + length
  }
  return null
}

describe('changelog data', () => {
  it('has one file per month, every one imported, newest first, and no empty month', () => {
    const files = readdirSync(resolve(clientRoot, 'data/changelog'))
      .map((name) => CHANGELOG_MONTH_FILE_PATTERN.exec(name)?.[1])
      .filter(Boolean)
      .sort()
      .reverse()
    expect(CHANGELOG_MONTHS.map((month: { slug: string }) => month.slug)).toEqual(files)
    expect(months.map((month) => month.slug)).toEqual(files)
    for (const month of CHANGELOG_MONTHS) {
      expect(month.entries.length, month.slug).toBeGreaterThan(0)
    }
  })

  it('dates every month honestly and gives it a summary and a meta description', () => {
    for (const month of months) {
      expect(month.slug).toMatch(/^\d{4}-\d{2}$/)
      expect(month.publishedAt).toMatch(DATE)
      expect(month.updatedAt).toMatch(DATE)
      expect(month.updatedAt >= month.publishedAt, month.slug).toBe(true)
      // A month changes when an entry is added, never before its newest entry went live.
      expect(month.updatedAt >= month.entries[0].date, month.slug).toBe(true)
      if (month.backfilledOn) expect(month.backfilledOn).toMatch(DATE)
      expect(month.summary.length, month.slug).toBeGreaterThan(80)
      expect(month.metaDescription.length, month.slug).toBeGreaterThanOrEqual(70)
      expect(month.metaDescription.length, month.slug).toBeLessThanOrEqual(165)
    }
  })

  it('keeps every entry in its month, newest first, with a unique stable anchor', () => {
    const ids = new Set<string>()
    for (const month of CHANGELOG_MONTHS) {
      const dates = month.entries.map((entry: { date: string }) => entry.date)
      expect(dates, `${month.slug} is written newest first`).toEqual([...dates].sort().reverse())
      for (const entry of month.entries) {
        expect(entry.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        expect(ids.has(entry.id), `duplicate id ${entry.id}`).toBe(false)
        ids.add(entry.id)
        expect(entry.date).toMatch(DATE)
        expect(entry.date.startsWith(`${month.slug}-`), entry.id).toBe(true)
        expect(entry.title.length, entry.id).toBeGreaterThan(10)
        expect(entry.summary.length, entry.id).toBeGreaterThan(20)
        expect(entry, `${entry.id}: the commits that shipped it live in CHANGELOG_EVIDENCE, not in the dated month file`).not.toHaveProperty('evidence')
        if (entry.items?.length) {
          const itemDates = entry.items.map((item: { date: string }) => item.date)
          for (const date of itemDates) expect(date.startsWith(`${month.slug}-`), entry.id).toBe(true)
          expect(entry.date, `${entry.id} is dated by its newest item`).toBe([...itemDates].sort().at(-1))
        }
      }
    }
  })

  it('records the commits that shipped every entry, and only for entries that exist', () => {
    const ids = entries.map((entry) => entry.id)
    expect(Object.keys(CHANGELOG_EVIDENCE).sort()).toEqual([...ids].sort())
    for (const id of ids) {
      expect(CHANGELOG_EVIDENCE[id].length, id).toBeGreaterThan(0)
      for (const sha of CHANGELOG_EVIDENCE[id]) expect(sha, id).toMatch(SHA)
    }
  })

  it('names only capabilities the manifest, the /features directory or the code records', () => {
    for (const entry of entries) {
      for (const id of entry.capabilities) expect(knownCapabilityIds.has(id), `${entry.id}: ${id}`).toBe(true)
      if (!entry.items?.length && !entry.planLabel) {
        expect(rowIds.has(entry.capabilities[0]), `${entry.id} needs a /features row first, or a planLabel`).toBe(true)
      }
    }
  })

  it('gives every entry a plan line from the plan matrix, and never presents a switched-off capability', () => {
    for (const entry of entries) {
      const availability = resolveEntryAvailability(entry, { matrix: FALLBACK_PLAN_MATRIX, flags: {} })
      if (entry.items?.length && !entry.planLabel) {
        expect(availability, entry.id).toBeNull()
        continue
      }
      expect(availability, entry.id).not.toBeNull()
      expect(availability!.status, `${entry.id} describes something production has switched off`).not.toBe('unavailable')
      expect(availability!.unavailable, `${entry.id} names a capability production has switched off`).toEqual([])
    }
  })

  it('resolves the plan lines the way /features words them', () => {
    const plan = (id: string) => resolveEntryAvailability(entries.find((entry) => entry.id === id)!, { matrix: FALLBACK_PLAN_MATRIX, flags: {} })
    expect(plan('sms-notifications')).toMatchObject({ label: 'לייט ומעלה', trialWithheld: true })
    expect(plan('sms-notifications')!.details.join(' ')).toContain('הודעות SMS בחודש')
    expect(plan('item-lists')!.label).toBe('בייסיק ומעלה')
    expect(plan('google-drive-file-delivery')!.label).toBe('לייט ומעלה')
    expect(plan('google-drive-file-delivery')!.details).toContain('תת-תיקיות לפי תשובות: בייסיק ומעלה')
    expect(plan('signing-rounds-every-plan')!.label).toBe('בכל המסלולים')
    expect(plan('contacts-and-bulk-send')).toMatchObject({ label: 'לייט ומעלה', trialWithheld: true })
    expect(plan('contacts-and-bulk-send')!.details).toContain('אנשי קשר: בכל המסלולים')
    expect(plan('morning-connect-by-approval')!.label).toBe('בייסיק ומעלה')
    expect(plan('document-studio-pilot')!.label).toBe('פיילוט לארגונים, בתיאום')
    expect(plan('basic-trial-14-days')!.label).toBe('לחשבונות במסלול החינמי')
    // The signing-step quota is null above Basic, but the product caps a round
    // at 20 steps, so no "unlimited" steps ladder is published.
    expect(plan('signing-rounds-every-plan')!.details.join(' ')).not.toContain('שלבים')
    expect(availabilityText(plan('sms-notifications'))).toBe('לייט ומעלה · לא בתקופת ניסיון')
    expect(availabilityText(plan('item-lists'))).toBe('בייסיק ומעלה')
    expect(availabilityText(null)).toBe('')
  })

  it('flags any other capability an entry names once production switches it off', () => {
    const entry = entries.find((candidate) => candidate.id === 'drive-checked-uploads-and-sheets-links')!
    const off = resolveEntryAvailability(entry, {
      matrix: FALLBACK_PLAN_MATRIX,
      flags: { integrations: { google_drive: true }, integrations_configured: { google_drive: true, google_sheets: false } },
    })!
    expect(off.status).not.toBe('unavailable')
    expect(off.unavailable).toHaveLength(1)
    expect(off.details.at(-1)).toMatch(/: לא זמין כרגע$/)
  })

  it('links every entry to a page this site serves, or to its row on /features', () => {
    for (const entry of entries) {
      if (entry.help) {
        expect(getHelpArticle(entry.help), `${entry.id}: help article ${entry.help}`).not.toBeNull()
        expect(resolveChangelogEntry(entry).links.at(-1)?.to).toBe(`/help/${entry.help}`)
      }
      const resolved = resolveChangelogEntry(entry)
      for (const link of resolved.links) {
        expect(changelogLinkIsLive(link.to), `${entry.id}: ${link.to}`).toBe(true)
        expect(linkResolves(link.to), `${entry.id}: ${link.to}`).toBe(true)
        const hash = String(link.to).split('#')[1]
        if (hash?.startsWith('cap-')) expect(rowIds.has(hash.slice(4)), `${entry.id}: ${link.to}`).toBe(true)
        if (hash?.startsWith('job-')) expect(jobIds.has(hash.slice(4)), `${entry.id}: ${link.to}`).toBe(true)
      }
    }
  })

  it('shows only real product captures that exist, at their true size, with alt text and a caption', () => {
    const withImages = entries.filter((entry) => entry.image)
    expect(withImages.length).toBeGreaterThan(5)
    for (const { id, image } of withImages) {
      expect(image.jpg, id).toMatch(/^\/img\/product\/[a-z0-9-]+\.jpg$/)
      expect(image.webp, id).toBe(image.jpg.replace(/\.jpg$/, '.webp'))
      expect(existsSync(resolve(clientRoot, `public${image.webp}`)), id).toBe(true)
      expect(jpegSize(resolve(clientRoot, `public${image.jpg}`)), id).toEqual({ width: image.width, height: image.height })
      expect(image.alt.length, id).toBeGreaterThan(60)
      expect(image.caption, id).toContain('נתונים בדויים')
    }
  })

  it('words dates and months in Hebrew, the same everywhere', () => {
    expect(hebrewDate('2026-08-02')).toBe('2 באוגוסט 2026')
    expect(hebrewMonth('2026-10')).toBe('אוקטובר 2026')
    expect(hebrewMonthIn('2026-09')).toBe('בספטמבר 2026')
    expect(changelogUpdatedAt()).toBe([...months.map((month) => month.updatedAt)].sort().at(-1))
  })

  it('finds a digest only for a month with entries, and links each month to its neighbours', () => {
    expect(getChangelogMonth('2026-10')?.slug).toBe('2026-10')
    expect(getChangelogMonth('2026-07')).toBeNull()
    expect(getChangelogMonth('../etc')).toBeNull()
    const middle = neighbourMonths('2026-09')
    expect(middle.newer?.slug).toBe('2026-10')
    expect(middle.older?.slug).toBe('2026-08')
    expect(neighbourMonths(months[0].slug).newer).toBeNull()
  })
})

describe('changelog structured data and feed', () => {
  const origin = 'https://formy.co.il'

  it('lists every entry on /changelog, dated by the day it went live', () => {
    const jsonLd = buildChangelogIndexJsonLd({ origin, name: 'מה חדש', description: 'תיאור' })
    expect(jsonLd['@type']).toBe('CollectionPage')
    expect(jsonLd.url).toBe(`${origin}${CHANGELOG_PATH}`)
    expect(jsonLd.author).toMatchObject({ '@type': 'Person', name: 'תומר גל', url: `${origin}/authors/tomer-gal` })
    // Both changelog pages show his byline avatar, so the node names that file.
    expect(jsonLd.author.image).toBe(`${origin}/img/authors/tomer-gal-96.jpg`)
    const list = jsonLd.mainEntity
    expect(list.numberOfItems).toBe(entries.length)
    expect(list.itemListElement.map((element: { item: { temporalCoverage: string } }) => element.item.temporalCoverage))
      .toEqual(entries.map((entry) => entry.date))
    expect(list.itemListElement[0].url).toBe(`${origin}${entryPath(entries[0].month, entries[0])}`)
  })

  it('describes a digest as a dated post about its month', () => {
    for (const month of months) {
      const jsonLd = buildDigestJsonLd(month, { origin, headline: 'h', description: 'd' })
      expect(jsonLd['@type']).toBe('BlogPosting')
      expect(jsonLd.url).toBe(`${origin}${monthPath(month.slug)}`)
      expect(jsonLd.datePublished).toMatch(new RegExp(`^${month.publishedAt}T00:00:00\\+0[23]:00$`))
      expect(jsonLd.dateModified).toMatch(new RegExp(`^${month.updatedAt}T00:00:00\\+0[23]:00$`))
      expect(jsonLd.temporalCoverage).toBe(month.slug)
      expect(jsonLd.author.name).toBe('תומר גל')
      expect(jsonLd.author.image).toBe(`${origin}/img/authors/tomer-gal-96.jpg`)
      expect(jsonLd.hasPart.itemListElement).toHaveLength(month.entries.length)
    }
  })

  it('dates feed items by the day they went live, in Israel time', () => {
    expect(rfc822IsraelDate('2026-10-16')).toBe('Fri, 16 Oct 2026 00:00:00 +0300')
    expect(rfc822IsraelDate('2026-11-02')).toBe('Mon, 02 Nov 2026 00:00:00 +0200')
    expect(rfc822IsraelDate('not a date')).toBe('')
  })

  it('builds a valid RSS 2.0 feed of every entry with absolute links', () => {
    const { xml, lastModified } = buildChangelogFeed({ origin })
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"')).toBe(true)
    expect(xml).toContain(`<atom:link href="${origin}${CHANGELOG_FEED_PATH}" rel="self" type="application/rss+xml"/>`)
    expect(xml).toContain('<language>he</language>')
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((match) => match[1])
    expect(items).toHaveLength(entries.length)
    items.forEach((item, index) => {
      const entry = entries[index]
      expect(item).toContain(`<pubDate>${rfc822IsraelDate(entry.date)}</pubDate>`)
      expect(item).toContain(`<guid isPermaLink="true">${origin}${entryPath(entry.month, entry)}</guid>`)
    })
    // Every ampersand is an entity, so the document parses.
    expect(xml.replace(/&(amp|lt|gt|quot|apos);/g, '')).not.toMatch(/&/)
    expect(xml).not.toMatch(/<description>[^<]*<(?!\/description)/)
    expect(lastModified).toMatch(new RegExp(`^${changelogUpdatedAt()}T00:00:00\\+0[23]:00$`))
  })
})

describe('changelog registration', () => {
  it('registers /changelog and its digests as indexable marketing pages', () => {
    expect(STATIC_MARKETING_SITEMAP_ENTRIES.map((entry: { url: string }) => entry.url)).toContain('/changelog')
    expect(INDEXABLE_DYNAMIC_ROUTE_FAMILIES).toContain('/changelog/*')
    for (const month of months) expect(pathIsIndexableMarketingRoute(monthPath(month.slug)), month.slug).toBe(true)
  })

  it('dates /changelog by its page and the changelog data, and each digest by its own month file', () => {
    expect(staticMarketingPageSources('/changelog')).toContain('client/pages/changelog/index.vue')
    expect(staticMarketingDataSources('/changelog')).toEqual(['client/data/changelog'])
    for (const month of months) expect(existsSync(resolve(repoRoot, changelogMonthSource(month.slug))), month.slug).toBe(true)
    // Each digest is dated by its own month file, for its own URL: the second
    // argument names the URL, so a squash's lastmod manifest can keep its date
    // (docs/seo/lastmod-squash-manifest.md).
    const generator = read('client/scripts/generate-sitemap-lastmod.mjs')
    expect(generator).toContain('gitLastCommitIso(changelogMonthSource(match[1]), path)')
    expect(generator).toContain('const path = `/changelog/${match[1]}`')
  })

  it('puts every digest in the XML sitemap, dated no earlier than its updatedAt', async () => {
    const urls = await sitemap.urls()
    const digests = getChangelogDigestUrls()
    expect(digests.map((entry) => entry.url)).toEqual(months.map((month) => monthPath(month.slug)))
    for (const digest of digests) {
      expect(urls.map((entry: { url: string }) => entry.url)).toContain(digest.url)
      const month = months.find((candidate) => monthPath(candidate.slug) === digest.url)!
      expect(Date.parse(digest.lastmod!)).toBeGreaterThanOrEqual(Date.parse(`${month.updatedAt}T00:00:00+03:00`))
    }
  })

  it('lists the hub and every digest in the HTML sitemap and in llms.txt', () => {
    const htmlSitemap = read('client/pages/sitemap.vue')
    expect(htmlSitemap).toContain("'/changelog':")
    expect(htmlSitemap).toContain("{ id: 'changelog', title: 'מה חדש לפי חודש', entries: makeChangelogEntries() }")
    const llms = read('client/public/llms.txt')
    expect(llms).toContain('(https://formy.co.il/changelog)')
    expect(llms).toContain('https://formy.co.il/changelog/feed.xml')
  })

  it('promotes the changelog cluster and registers each month under it', () => {
    const cluster = keywordMap.clusters.find((candidate: { id: string }) => candidate.id === 'changelog')!
    expect(cluster.primaryTarget).toBe('/changelog')
    expect(cluster).not.toHaveProperty('status')
    for (const keyword of cluster.keywords) expect(keyword.status, keyword.keyword).toBe('live')
    for (const month of months) {
      expect(cluster.keywords.some((keyword: { target: string }) => keyword.target === monthPath(month.slug)), month.slug).toBe(true)
    }
  })

  it('records its CTA refs under an allowlisted family, on the client and the server', () => {
    expect(normalizeSignupRef('changelog_index')).toBe('changelog_index')
    for (const month of months) {
      const ref = `changelog_${month.slug.replace('-', '_')}`
      expect(normalizeSignupRef(ref)).toBe(ref)
      expect(read('client/pages/changelog/[month].vue')).toContain("const signupRef = `changelog_${month.slug.replace('-', '_')}`")
    }
    expect(read('client/pages/changelog/index.vue')).toContain("const signupRef = 'changelog_index'")
    expect(read('api/app/Service/Acquisition/SignupRefAttribution.php')).toMatch(/public const FAMILIES = \[[^\]]*'changelog'/)
  })

  it('keeps a provenance record for the hub and every digest, by Tomer Gal under the standing approval', () => {
    const urls = [CHANGELOG_PATH, ...months.map((month) => monthPath(month.slug))]
    for (const url of urls) {
      const record = CHANGELOG_PROVENANCE[url]
      expect(record, url).toBeTruthy()
      expect(STATIC_PAGE_PROVENANCE[url], url).toBe(record)
      expect(record.author).toBe(CHANGELOG_AUTHOR_ID)
      expect(record.approvedBy).toBe(STANDING_APPROVAL.approval)
      for (const id of record.capabilities) expect(knownCapabilityIds.has(id), `${url}: ${id}`).toBe(true)
    }
    for (const month of months) {
      expect(CHANGELOG_PROVENANCE[monthPath(month.slug)].lastVerified).toBe(CHANGELOG_MONTH_VERIFIED_AT[month.slug] ?? null)
    }
    const pages = collectMarketingPages()
    for (const url of urls) {
      const page = pages.find((candidate: { url: string }) => candidate.url === url)
      expect(page, url).toBeTruthy()
      expect(page.family, url).toBe('changelog')
      expect(page.record, url).toBe(CHANGELOG_PROVENANCE[url])
    }
  })

  it('serves the feed outside the page cache, with its own caching headers', () => {
    const config = read('client/nuxt.config.ts')
    expect(config).toContain("'/changelog/feed.xml': {swr: false, cache: false}")
    const route = read('client/server/routes/changelog/feed.xml.get.js')
    expect(route).toContain("setHeader(event, 'Content-Type', 'application/rss+xml; charset=utf-8')")
    expect(route).toContain('handleCacheHeaders(event, { etag, maxAge: 3600')
  })

  it('answers HEAD on the feed with the GET handler, which h3 does not do by itself', () => {
    // Without a .head route h3 answers HEAD with 404 (formy.co.il did on 2026-10-24).
    expect(read('client/server/routes/changelog/feed.xml.head.js')).toContain("export { default } from './feed.xml.get.js'")
  })

  it('gives each page one h1, the shared SEO helper, the byline and the provenance note', () => {
    for (const page of ['client/pages/changelog/index.vue', 'client/pages/changelog/[month].vue']) {
      const source = read(page)
      expect((source.match(/<h1\b/g) || []).length, page).toBe(1)
      expect(source, page).toContain('useOpnSeoMeta({')
      expect(source, page).toContain('rel="author"')
      expect(source, page).toContain('<ChangelogMethod')
      expect(source, page).toContain("rel: 'alternate',")
    }
    expect(read('client/components/pages/changelog/ChangelogMethod.vue')).toContain('<ContentProvenanceNote byline :last-verified="lastVerified"')
    expect(read('client/pages/changelog/[month].vue')).toContain("throw createError({ statusCode: 404")
  })

  it('is linked from pages that tell readers where product news is, and the link audit models it', () => {
    expect(read('client/pages/about.vue')).toContain("to: '/changelog',")
    expect(read('client/pages/authors/tomer-gal.vue')).toContain("to: '/changelog',")
    expect(read('client/pages/features/white-label.vue')).toContain("to: '/changelog',")
    expect(read('client/components/global/SiteFooter.vue')).toContain("{ to: '/changelog', label: 'מה חדש ב-Formy' }")
    expect(auditResult.changelogRoutes).toEqual([CHANGELOG_PATH, ...months.map((month) => monthPath(month.slug))])
    expect(auditResult.underLinkedChangelogPages).toEqual([])
    expect(auditResult.brokenLinks.filter((link: string) => link.startsWith('/changelog'))).toEqual([])
    expect(linkResolves('/changelog/2026-07')).toBe(false)
    expect(linkResolves(CHANGELOG_FEED_PATH)).toBe(true)
  })
})
