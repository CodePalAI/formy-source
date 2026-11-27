/**
 * @fileoverview The content images the image sitemap lists beside the pages'
 * own figures (PAGE_FIGURE_IMAGES and PAGE_BODY_FIGURE_IMAGES, read by
 * lib/seo/image-sitemap.js): the captures and figures every other indexable
 * page shows, by family, as path -> the files its <img> elements load, before
 * the asset CDN (server/plugins/sitemap-images.js makes them absolute).
 *
 * Each family reads the very data its page renders. Where the page picks its
 * images in code (a body's figures, a month's entries, a hero that may be
 * stale), the family calls the same function the page does. Where the page
 * names its images in its own file, the family names the same entries, and
 * test/nuxt/content-image-sitemap.spec.ts renders each page and fails when the
 * two differ.
 *
 * Left out on purpose: video posters (a video sitemap's job), avatars, logos,
 * icons and decorative images, share cards, and the generated template covers.
 * docs/seo/images/README.md, "Image sitemap".
 *
 * Server-only: the sitemap plugin imports it on its first request, so no page
 * bundle carries the bodies it reads.
 */

import { blogPosts } from '../../data/seo/blog-posts.js'
import { developerDocPath, developerDocs } from '../../data/developers/catalog.js'
import { guidePath, guides } from '../../data/guides/catalog.js'
import { helpArticlePath, helpArticles } from '../../data/help/catalog.js'
import { INTEGRATION_SCREENSHOTS } from '../../data/integrations/directory.js'
import { ASSISTANT_GUIDES, SCREENSHOTS as AI_ASSISTANTS_SHOTS } from '../../data/seo/ai-assistants.js'
import { SCREENSHOTS as BARCODE_SHOTS } from '../../data/seo/barcode-scanner-field.js'
import { SCREENSHOTS as CALCULATED_FIELDS_SHOTS } from '../../data/seo/calculated-fields.js'
import { SCREENSHOTS as CONVERSION_TRACKING_SHOTS } from '../../data/seo/conversion-tracking.js'
import {
  FEATURE_HERO_SCREENSHOTS,
  FEATURE_HERO_SKIPPED,
  WEBHOOKS_SETTINGS_SCREENSHOT,
} from '../../data/seo/feature-hero-screenshots.js'
import { SCREENSHOTS as FORM_ACCESS_SHOTS } from '../../data/seo/form-access-controls.js'
import { SCREENSHOTS as GOOGLE_DRIVE_SHOTS, SHOW_SHEETS_SECTION } from '../../data/seo/google-drive-integration.js'
import { SETTINGS_SCREENSHOT as MORNING_SETTINGS_SCREENSHOT } from '../../data/seo/morning-integration.js'
import { PAGE_HEROES } from '../../data/seo/page-heroes.generated.js'
import { SCREENSHOTS as PREFILLED_LINKS_SHOTS } from '../../data/seo/prefilled-links.js'
import { SCREENSHOTS as QUOTE_ACCEPTANCE_SHOTS } from '../../data/seo/quote-acceptance.js'
import { SCREENSHOTS as REPEATABLE_ITEMS_SHOTS } from '../../data/seo/repeatable-items.js'
import { SCREENSHOTS as RESPONSES_SHOTS } from '../../data/seo/responses-and-exports.js'
import { SIGNATURE_SCREENSHOTS } from '../../data/seo/signature-screenshots.js'
import { solutionPages } from '../../data/seo/solution-pages.js'
import { TEMPLATE_BUILT_WITH_SCREENSHOTS } from '../../data/seo/template-built-with-screenshots.js'
import { changelogMonthImages, changelogMonths, monthPath } from '../changelog.js'
import { developerBodyFigures } from '../developers/body-figures.js'
import { guideBodyFigures } from '../guides/body-figures.js'
import { helpArticleScreenshots } from '../help/article-figures.js'
import { DEVELOPER_DOC_BODIES, GUIDE_BODIES, HELP_ARTICLE_BODIES } from './content-image-bodies.js'
import { isNoindexedMarketingPath, pathIsIndexableMarketingRoute } from './indexability-contract.js'
import { MAX_SITEMAP_IMAGES_PER_URL } from './image-sitemap.js'
import { normalizePageImagePath, pageHeroFigure } from './page-images.js'

/** The real screenshot of the editor that a page without a capture of its own shows. */
export const SHARED_EDITOR_SHOT = '/img/product/form-editor-he.jpg'

/**
 * Captures that a page names in its own file rather than in a data module, as
 * its <img> loads them (the JPEG; CaptureSources offers the rest). The render
 * test holds each list to its page.
 */
export const PAGE_LOCAL_CAPTURES = Object.freeze({
  // pages/features/sms-notifications.vue: heroImage, then `figures`.
  '/features/sms-notifications': Object.freeze([
    '/img/product/sms-settings-respondent-he-900.jpg',
    '/img/product/sms-catalog-card-he-900.jpg',
    '/img/product/sms-settings-fixed-he-900.jpg',
    '/img/product/sms-consent-public-mobile-he-585.jpg',
    '/img/product/sms-events-not-sent-he-900.jpg',
  ]),
  // pages/tools/signature-maker.vue: `checkCaptures`, then the customer's signature field.
  '/tools/signature-maker': Object.freeze([
    '/img/tools/signature-maker-desktop-mouse-he.jpg',
    '/img/tools/signature-maker-phone-touch-he.jpg',
    '/img/tools/signature-png-on-pdf-he.jpg',
    '/img/tools/customer-signature-form.png',
  ]),
  // pages/tools/signature-verification.vue: `checkCaptures`.
  '/tools/signature-verification': Object.freeze([
    '/img/tools/signature-verification-signed-pdf-he.jpg',
    '/img/tools/signature-verification-markers-only-he.jpg',
    '/img/tools/signature-verification-p7s-he.jpg',
    '/img/tools/signature-verification-unsigned-pdf-he.jpg',
  ]),
  // pages/tools/price-quote-generator.vue: `quoteCaptures`.
  '/tools/price-quote-generator': Object.freeze([
    '/img/tools/price-quote-pdf-discount-he.jpg',
    '/img/tools/price-quote-pdf-exempt-he.jpg',
  ]),
  // pages/tools/work-hours-calculator.vue: `exportCapture`.
  '/tools/work-hours-calculator': Object.freeze([
    '/img/tools/work-hours-timesheet-pdf-he.jpg',
  ]),
})

const jpgs = (shots) => shots.filter(Boolean).map((shot) => shot.jpg).filter(Boolean)

const GOVERNMENT_FORMS_HUB_PATH = '/templates/israeli-government-forms'

/**
 * The feature pages' captures, in page order. A page reads its screenshots
 * from its own data module; the keys here are the ones its template shows.
 */
function featureImages() {
  const AI = AI_ASSISTANTS_SHOTS
  const SIG = SIGNATURE_SCREENSHOTS
  const pages = Object.fromEntries(
    Object.entries(FEATURE_HERO_SCREENSHOTS).map(([path, shot]) => [path, jpgs([shot])]),
  )
  pages['/features/form-templates'] = jpgs([FEATURE_HERO_SCREENSHOTS['/features/form-templates'], TEMPLATE_BUILT_WITH_SCREENSHOTS.desktop])
  // The pages without a capture of their own keep the editor's (FEATURE_HERO_SKIPPED).
  for (const path of Object.keys(FEATURE_HERO_SKIPPED)) pages[path] = [SHARED_EDITOR_SHOT]
  return {
    ...pages,
    '/features/webhooks': jpgs([WEBHOOKS_SETTINGS_SCREENSHOT]),
    '/features/morning-integration': jpgs([MORNING_SETTINGS_SCREENSHOT]),
    '/features/ai-assistants': jpgs([
      AI.guide,
      AI.consent,
      AI.scope,
      ...ASSISTANT_GUIDES.filter((guide) => guide.screenshot).map((guide) => AI[guide.screenshot]),
      AI.connection,
    ]),
    '/features/barcode-scanner-field': jpgs(['idle', 'scanning', 'scanned', 'editor', 'denied', 'responses'].map((key) => BARCODE_SHOTS[key])),
    '/features/calculated-fields': jpgs([CALCULATED_FIELDS_SHOTS.editor, CALCULATED_FIELDS_SHOTS.respondent]),
    '/features/conversion-tracking': jpgs([CONVERSION_TRACKING_SHOTS.settings, CONVERSION_TRACKING_SHOTS.consentPhone]),
    '/features/form-access-controls': jpgs([FORM_ACCESS_SHOTS.settings, FORM_ACCESS_SHOTS.password, FORM_ACCESS_SHOTS.closed]),
    // The Sheets screenshot sits in a section that shows only while Formy
    // delivers to Sheets with Drive links (SHOW_SHEETS_SECTION).
    '/features/google-drive-integration': jpgs([
      GOOGLE_DRIVE_SHOTS.settings,
      GOOGLE_DRIVE_SHOTS.phone,
      ...(SHOW_SHEETS_SECTION ? [GOOGLE_DRIVE_SHOTS.sheets] : []),
    ]),
    '/features/prefilled-links': jpgs([PREFILLED_LINKS_SHOTS.share, PREFILLED_LINKS_SHOTS.phone, PREFILLED_LINKS_SHOTS.editor]),
    '/features/quote-acceptance': jpgs([QUOTE_ACCEPTANCE_SHOTS.round, QUOTE_ACCEPTANCE_SHOTS.customer, QUOTE_ACCEPTANCE_SHOTS.timeline]),
    '/features/repeatable-items': jpgs([REPEATABLE_ITEMS_SHOTS.editor, REPEATABLE_ITEMS_SHOTS.respondent, REPEATABLE_ITEMS_SHOTS.exportRows]),
    '/features/responses-and-exports': jpgs([RESPONSES_SHOTS.table, RESPONSES_SHOTS.phone, RESPONSES_SHOTS.exportDialog, RESPONSES_SHOTS.summary]),
    '/features/digital-signature': jpgs([
      SIG.formSigned,
      SIG.pdfAttach,
      SIG.pdfEditor,
      SIG.pdfRespondentPhone,
      SIG.completionCertificate,
      SIG.recordCheck,
      SIG.certificateSetting,
    ]),
    '/features/send-for-signature': jpgs([SIG.roundSettings, SIG.pdfEditor, SIG.roundTimeline, SIG.signerPhone, SIG.bulkRecipients]),
    '/features/paper-form-to-digital': jpgs([SIG.pdfEditor, SIG.pdfRespondentPhone]),
    '/features/sms-notifications': [...PAGE_LOCAL_CAPTURES['/features/sms-notifications']],
  }
}

/** Each help article's screenshots, as its page reads its body. */
function helpImages() {
  return Object.fromEntries(helpArticles.map((article) => [
    helpArticlePath(article.slug),
    jpgs(helpArticleScreenshots(HELP_ARTICLE_BODIES[article.slug])),
  ]))
}

/** Each workflow guide's figures, as its page reads its body. */
function guideImages() {
  return Object.fromEntries(guides.map((guide) => [
    guidePath(guide.slug),
    jpgs(guideBodyFigures(GUIDE_BODIES[guide.slug])),
  ]))
}

/** Each developer document's screenshots, as its page reads its body. */
function developerImages() {
  return Object.fromEntries(developerDocs.map((doc) => [
    developerDocPath(doc.slug),
    jpgs(developerBodyFigures(DEVELOPER_DOC_BODIES[doc.slug])),
  ]))
}

/** Each month's digest: the screenshot of every entry that has one. */
function changelogImages() {
  return Object.fromEntries(changelogMonths().map((month) => [
    monthPath(month.slug),
    jpgs(changelogMonthImages(month)),
  ]))
}

/**
 * The screenshots a blog post's sections hold (blog-posts.js), shown under
 * the section they illustrate. Its cover and the figures inside its text are
 * the page's own figures, listed already.
 */
function blogImages() {
  return Object.fromEntries(blogPosts.map((post) => [
    `/blog/${post.slug}`,
    jpgs((post.sections || []).flatMap((section) => section.figures || [])),
  ]))
}

/**
 * A solution page, and the government forms hub, show their hero while it is
 * current; the hero is a page figure, listed already. Without one, or while
 * it is stale, the page shows the capture it showed before, listed here.
 */
function heroFallbackImages(stale) {
  const fallbacks = Object.fromEntries(solutionPages.map((page) => [`/solutions/${page.slug}`, page.heroImage]))
  fallbacks[GOVERNMENT_FORMS_HUB_PATH] = SHARED_EDITOR_SHOT
  return Object.fromEntries(Object.entries(fallbacks).map(([path, capture]) => [
    path,
    pageHeroFigure(PAGE_HEROES, path, stale) || !capture ? [] : [capture],
  ]))
}

/** The integrations directory: its setup tab, its catalog and its events. */
function integrationImages() {
  return { '/integrations': jpgs(['tab', 'catalog', 'events'].map((key) => INTEGRATION_SCREENSHOTS[key])) }
}

function toolImages() {
  return {
    '/tools/signature-maker': [...PAGE_LOCAL_CAPTURES['/tools/signature-maker']],
    '/tools/signature-verification': [...PAGE_LOCAL_CAPTURES['/tools/signature-verification']],
    '/tools/price-quote-generator': [...PAGE_LOCAL_CAPTURES['/tools/price-quote-generator']],
    '/tools/work-hours-calculator': [...PAGE_LOCAL_CAPTURES['/tools/work-hours-calculator']],
  }
}

const FAMILIES = Object.freeze({
  features: featureImages,
  help: helpImages,
  guides: guideImages,
  developers: developerImages,
  changelog: changelogImages,
  blog: blogImages,
  'hero-fallbacks': heroFallbackImages,
  integrations: integrationImages,
  tools: toolImages,
})

/** The families, in the order the sitemap and its report list them. */
export const CONTENT_IMAGE_FAMILIES = Object.freeze(Object.keys(FAMILIES))

/** A page the sitemap may list: indexable, neither noindexed, redirected nor excluded. */
export const isContentImagePage = (path) => pathIsIndexableMarketingRoute(path) && !isNoindexedMarketingPath(path)

const unique = (sources) => [...new Set(sources)].slice(0, MAX_SITEMAP_IMAGES_PER_URL)

/**
 * family -> path -> [file], only for pages the sitemap may list and only the
 * images each shows. `stale` is runtimeConfig.public.pageImagesStale.
 */
export function contentImageFamilies(stale) {
  return Object.fromEntries(CONTENT_IMAGE_FAMILIES.map((family) => {
    const pages = {}
    for (const [path, sources] of Object.entries(FAMILIES[family](stale))) {
      const key = normalizePageImagePath(path)
      const files = unique(sources)
      if (key && files.length && isContentImagePage(key)) pages[key] = files
    }
    return [family, pages]
  }))
}

const cache = new Map()

/**
 * path -> [file] across the families, computed once per process for each
 * stale list. A page in two families gets each file once.
 */
export function contentSitemapImages(stale) {
  const list = Array.isArray(stale) ? [...stale].sort() : []
  const key = JSON.stringify(list)
  if (!cache.has(key)) {
    const merged = {}
    for (const pages of Object.values(contentImageFamilies(list))) {
      for (const [path, files] of Object.entries(pages)) merged[path] = unique([...(merged[path] || []), ...files])
    }
    cache.set(key, Object.freeze(merged))
  }
  return cache.get(key)
}
