import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import sitemap, { buildLocalTemplateDetailSitemapEntry } from '../../sitemap.js'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { developerDocPath, developerDocs } from '../../data/developers/catalog.js'
import { guidePath, guides } from '../../data/guides/catalog.js'
import { guideFigure } from '../../data/guides/figures.js'
import { helpArticlePath, helpArticles } from '../../data/help/catalog.js'
import { helpScreenshot } from '../../data/help/screenshots.js'
import { INTEGRATION_SCREENSHOTS } from '../../data/integrations/directory.js'
import { FEATURE_HERO_SCREENSHOTS, FEATURE_HERO_SKIPPED } from '../../data/seo/feature-hero-screenshots.js'
import { SETTINGS_SCREENSHOT as MORNING_SETTINGS_SCREENSHOT } from '../../data/seo/morning-integration.js'
import { PAGE_HEROES } from '../../data/seo/page-heroes.generated.js'
import { PAGE_BODY_FIGURE_IMAGES, PAGE_FIGURE_IMAGES } from '../../data/seo/page-images.generated.js'
import { solutionPages } from '../../data/seo/solution-pages.js'
import { changelogMonthImages, changelogMonths, getChangelogMonth, monthImage, monthPath } from '../../lib/changelog.js'
import { developerBodyFigures } from '../../lib/developers/body-figures.js'
import { guideBodyFigureNames, guideBodyFigures } from '../../lib/guides/body-figures.js'
import { helpArticleFigureKeys, helpArticleScreenshots } from '../../lib/help/article-figures.js'
import { absolutePublicAssetUrl } from '../../lib/public-asset-url.js'
import { CAPTURE_TYPES, captureSources } from '../../lib/seo/capture-variants.js'
import { CAPTURE_VARIANTS } from '../../data/seo/capture-variants.generated.js'
import { DEVELOPER_DOC_BODIES, GUIDE_BODIES, HELP_ARTICLE_BODIES } from '../../lib/seo/content-image-bodies.js'
import {
  CONTENT_IMAGE_FAMILIES,
  PAGE_LOCAL_CAPTURES,
  SHARED_EDITOR_SHOT,
  contentImageFamilies,
  contentSitemapImages,
  isContentImagePage,
} from '../../lib/seo/content-image-sitemap.js'
import {
  MAX_SITEMAP_IMAGES_PER_URL,
  SITEMAP_ORIGIN_IMAGES,
  attachSitemapImages,
  mergeSitemapImages,
  pageSitemapFigures,
  sitemapEntriesWithImages,
  takeSitemapOriginImages,
} from '../../lib/seo/image-sitemap.js'
import {
  NOINDEXED_MARKETING_PATHS,
  NOINDEXED_TEMPLATE_PATHS,
  REDIRECTED_MARKETING_PATHS,
  RETIRED_MARKETING_PATHS,
  isNoindexedMarketingPath,
  pathIsInSitemapExclude,
  pathIsIndexableMarketingRoute,
} from '../../lib/seo/indexability-contract.js'
import { pageFigurePrimaryFile, pageHeroFigure } from '../../lib/seo/page-images.js'
import { isFormyOwned } from '../../lib/templates/formy-owned.js'
import {
  ownedTemplatePageOverrideProblems,
  readTemplateContentFiles,
  templateContentEntry,
} from '../../lib/templates/template-content-files.mjs'
import { htmlContentImages, templateDescriptionImages, templateDescriptionIsLocal } from '../../lib/templates/template-description-images.js'
import { resolveTemplateDetail, templatePageTransform } from '../../lib/templates/template-detail.js'
import { applyTemplatePageOverride } from '../../lib/templates/template-page-override.js'
import { readTemplatePageOverride } from '../../lib/templates/template-page-validation.js'

const clientRoot = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const families = contentImageFamilies([])
const content = contentSitemapImages([])
const jpgs = (shots: Array<{ jpg?: string } | null | undefined>) => shots.filter(Boolean).map(shot => shot!.jpg)
// The family's list for a page, as the sitemap names it: a page with nothing to show is not listed.
const listed = (files: string[]) => (files.length ? files : undefined)

const ORIGIN = 'https://formy.example'
const CDN = 'https://assets.formy.example/br'

// The templates' page overrides, read as sitemap.js reads them.
const templatePageOverrides = () => new Map(readdirSync(resolve(clientRoot, 'data/templates/pages'))
  .filter(name => name.endsWith('.json'))
  .map((name) => {
    const slug = name.slice(0, -'.json'.length)
    return [slug, readTemplatePageOverride(JSON.parse(read(`data/templates/pages/${name}`)), { slug })]
  })
  .filter(([, override]) => override))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the bodies the image sitemap reads', () => {
  const directories = [
    ['data/help/articles', HELP_ARTICLE_BODIES, helpArticles],
    ['data/guides/bodies', GUIDE_BODIES, guides],
    ['data/developers/pages', DEVELOPER_DOC_BODIES, developerDocs],
  ] as const

  it.each(directories)('names every body in %s, as the file its page loads', async (directory, bodies, catalog) => {
    const files = readdirSync(resolve(clientRoot, directory)).filter(file => file.endsWith('.js')).map(file => file.slice(0, -3)).sort()
    expect(Object.keys(bodies).sort(), `lib/seo/content-image-bodies.js must import every file in ${directory}`).toEqual(files)
    for (const slug of files) {
      const module = await import(resolve(clientRoot, directory, `${slug}.js`))
      expect(bodies[slug as keyof typeof bodies], `${directory}/${slug}.js`).toBe(module.default)
    }
    for (const entry of catalog) expect(bodies[entry.slug as keyof typeof bodies], entry.slug).toBeTruthy()
  })
})

describe('each family lists what its page shows, read from the data the page renders', () => {
  it('lists the screenshots a help article shows, in order, as its page picks them', () => {
    expect(read('pages/help/[slug].vue')).toContain('helpArticleScreenshots(loadedBody.value)')
    for (const article of helpArticles) {
      const body = HELP_ARTICLE_BODIES[article.slug as keyof typeof HELP_ARTICLE_BODIES]
      const keys = helpArticleFigureKeys(body)
      for (const key of keys) expect(helpScreenshot(key), `${article.slug}: ${key}`).toBeTruthy()
      expect(helpArticleScreenshots(body).map(shot => shot.jpg)).toEqual(keys.map(key => helpScreenshot(key)!.jpg))
      expect(families.help[helpArticlePath(article.slug)], article.slug).toEqual(listed([...new Set(keys.map(key => helpScreenshot(key)!.jpg))]))
    }
    expect(Object.keys(families.help).length).toBeGreaterThan(0)
  })

  it('lists the figures a workflow guide shows: its chain, then each stage\'s', () => {
    for (const guide of guides) {
      const body = GUIDE_BODIES[guide.slug as keyof typeof GUIDE_BODIES]
      const names = guideBodyFigureNames(body)
      expect(names).toEqual([body.chain?.figure, ...body.stages.flatMap((stage: { figures?: string[] }) => stage.figures || [])].filter(Boolean))
      for (const name of names) expect(guideFigure(name), `${guide.slug}: ${name}`).toBeTruthy()
      expect(families.guides[guidePath(guide.slug)], guide.slug).toEqual(listed([...new Set(jpgs(guideBodyFigures(body)))]))
    }
  })

  it('lists the screenshots a developer document shows, as its page picks them', () => {
    expect(read('pages/developers/[slug].vue')).toContain('developerBodyFigures(loadedBody.value)')
    for (const doc of developerDocs) {
      const body = DEVELOPER_DOC_BODIES[doc.slug as keyof typeof DEVELOPER_DOC_BODIES]
      const figures = developerBodyFigures(body)
      expect(families.developers[developerDocPath(doc.slug)], doc.slug).toEqual(listed([...new Set(jpgs(figures))]))
    }
    expect(Object.keys(families.developers).length).toBeGreaterThan(0)
  })

  it('takes a developer document\'s figure only from a block the page renders as a figure', () => {
    // components/developers/DevBlocks.vue tries p, h3, list, steps, code and
    // table before figure: a block that also carries one of those shows that.
    const others = ['p', 'h3', 'list', 'steps', 'code', 'table']
    for (const doc of developerDocs) {
      const body = DEVELOPER_DOC_BODIES[doc.slug as keyof typeof DEVELOPER_DOC_BODIES]
      const blocks = [...(body.sections || []).flatMap((section: { blocks?: object[] }) => section.blocks || [])]
      for (const block of blocks.filter((item: Record<string, unknown>) => item.figure)) {
        expect(others.filter(key => (block as Record<string, unknown>)[key] !== undefined), doc.slug).toEqual([])
      }
    }
    const source = read('components/pages/developers/DevBlocks.vue')
    const figure = source.indexOf('v-else-if="block.figure"')
    expect(figure).toBeGreaterThan(0)
    for (const branch of ['v-if="block.p"', 'v-else-if="block.h3"', 'v-else-if="block.list"', 'v-else-if="block.steps"', 'v-else-if="block.code !== undefined"', 'v-else-if="block.table"']) {
      expect(source.indexOf(branch), branch).toBeGreaterThan(-1)
      expect(source.indexOf(branch), branch).toBeLessThan(figure)
    }
  })

  it('lists every month\'s screenshots, in the order its digest shows them', () => {
    for (const month of changelogMonths()) {
      const images = changelogMonthImages(month)
      expect(images).toEqual(month.entries.map((entry: { image?: unknown }) => entry.image).filter(Boolean))
      expect(monthImage(month)).toBe(images[0] ?? null)
      expect(getChangelogMonth(month.slug)).toEqual(month)
      expect(families.changelog[monthPath(month.slug)], month.slug).toEqual(listed([...new Set(jpgs(images))]))
    }
  })

  it('lists the screenshots of a blog post\'s sections, and none of its own figures twice', () => {
    for (const post of blogPosts) {
      const path = `/blog/${post.slug}`
      const sections = jpgs((post.sections || []).flatMap((section: { figures?: Array<{ jpg: string }> }) => section.figures || []))
      expect(families.blog[path], post.slug).toEqual(listed([...new Set(sections)]))
      const own = [...(PAGE_FIGURE_IMAGES[path] || []), ...(PAGE_BODY_FIGURE_IMAGES[path] || []).map(([, src]: [string, string]) => src)]
      for (const file of sections) expect(own, `${path}: ${file}`).not.toContain(file)
    }
  })

  it('lists a feature page\'s hero capture first, and the editor\'s on a page without one', () => {
    for (const [path, shot] of Object.entries(FEATURE_HERO_SCREENSHOTS)) {
      // A noindexed feature page (payment forms since 2026-11-26) keeps its hero but lists no images.
      if (isNoindexedMarketingPath(path)) {
        expect(families.features[path], path).toBeUndefined()
        continue
      }
      expect(families.features[path]?.[0], path).toBe((shot as { jpg: string }).jpg)
    }
    for (const path of Object.keys(FEATURE_HERO_SKIPPED)) {
      expect(families.features[path], path).toEqual(isNoindexedMarketingPath(path) ? undefined : [SHARED_EDITOR_SHOT])
    }
    for (const path of Object.keys(families.features)) {
      expect(existsSync(resolve(clientRoot, `pages${path}.vue`)), path).toBe(true)
    }
  })

  it('lists the Google Drive page\'s Sheets screenshot only while its section shows', async () => {
    const drive = await import('../../data/seo/google-drive-integration.js')
    const path = '/features/google-drive-integration'
    const { settings, phone, sheets } = drive.SCREENSHOTS
    expect(families.features[path]).toEqual(jpgs([settings, phone, ...(drive.SHOW_SHEETS_SECTION ? [sheets] : [])]))
    vi.resetModules()
    vi.doMock('../../data/seo/google-drive-integration.js', async importOriginal => ({
      ...(await importOriginal<typeof drive>()),
      SHOW_SHEETS_SECTION: false,
    }))
    try {
      const hidden = await import('../../lib/seo/content-image-sitemap.js')
      expect(hidden.contentImageFamilies([]).features[path]).toEqual(jpgs([settings, phone]))
    } finally {
      vi.doUnmock('../../data/seo/google-drive-integration.js')
      vi.resetModules()
    }
  })

  it('lists the Morning page\'s settings screenshot, the figure its section on the form\'s settings shows', () => {
    expect(families.features['/features/morning-integration']).toEqual([MORNING_SETTINGS_SCREENSHOT.jpg])
  })

  it('lists the integrations directory\'s three captures, and the page-local captures as their pages name them', () => {
    expect(families.integrations).toEqual({
      '/integrations': [INTEGRATION_SCREENSHOTS.tab.jpg, INTEGRATION_SCREENSHOTS.catalog.jpg, INTEGRATION_SCREENSHOTS.events.jpg],
    })
    for (const [path, files] of Object.entries(PAGE_LOCAL_CAPTURES)) {
      const source = read(`pages${path}.vue`)
      for (const file of files) expect(source, `${path}: ${file}`).toContain(file)
      expect(content[path], path).toEqual(expect.arrayContaining([...files]))
    }
  })

  it('names only files that exist, each page\'s once', () => {
    for (const [family, pages] of Object.entries(families)) {
      for (const [path, files] of Object.entries(pages)) {
        expect(new Set(files).size, `${family} ${path}`).toBe(files.length)
        for (const file of files) {
          expect(file, `${family} ${path}`).toMatch(/^\/img\/.+\.(?:jpe?g|png|webp)$/)
          expect(existsSync(resolve(clientRoot, `public${file}`)), `${family} ${path}: public${file}`).toBe(true)
        }
      }
    }
  })

  it('lists the master file a capture\'s <img> loads, whatever copies the build found stale', () => {
    // A stale copy only changes the capture's <source> elements
    // (useCaptureSources): its <img> keeps the JPEG the sitemap lists.
    const [path, shot] = Object.entries(FEATURE_HERO_SCREENSHOTS)
      .find(([, item]) => CAPTURE_VARIANTS[(item as { jpg: string }).jpg]) as [string, { jpg: string, webp?: string }]
    const stale = captureSources(shot, { stale: [shot.jpg] })
    expect(captureSources(shot, {})).not.toEqual(stale)
    expect(stale).toEqual(shot.webp ? [{ type: CAPTURE_TYPES.webp, srcset: shot.webp }] : [])
    expect(families.features[path]?.[0]).toBe(shot.jpg)
  })
})

describe('a hero and the capture it replaces', () => {
  const capture = (path: string) => path === '/templates/israeli-government-forms'
    ? SHARED_EDITOR_SHOT
    : solutionPages.find(page => `/solutions/${page.slug}` === path)?.heroImage

  it('lists a page\'s hero while it is current, and the capture it shows instead while it is stale', () => {
    const checked = []
    for (const path of Object.keys(PAGE_HEROES)) {
      const fallback = capture(path)
      if (!fallback || !isContentImagePage(path)) continue
      checked.push(path)
      for (const stale of [[], [path]]) {
        const hero = pageHeroFigure(PAGE_HEROES, path, stale)
        const figures = pageSitemapFigures(PAGE_FIGURE_IMAGES, PAGE_BODY_FIGURE_IMAGES, stale)
        const fallbacks = contentImageFamilies(stale)['hero-fallbacks']
        expect(Boolean(hero), `${path} stale=${stale.length}`).toBe(stale.length === 0)
        expect(fallbacks[path], `${path} stale=${stale.length}`).toEqual(hero ? undefined : [fallback])
        if (hero) expect(figures[path], path).toContain(pageFigurePrimaryFile(hero)!.src)
        else expect(figures[path], path).toBeUndefined()
      }
    }
    expect(checked).toContain('/templates/israeli-government-forms')
    expect(checked.length).toBeGreaterThan(10)
  })

  it('lists the capture of a solution page without a hero, and nothing for a noindex one', () => {
    for (const page of solutionPages) {
      const path = `/solutions/${page.slug}`
      if (PAGE_HEROES[path as keyof typeof PAGE_HEROES]) continue
      expect(families['hero-fallbacks'][path], path).toEqual(isContentImagePage(path) && page.heroImage ? [page.heroImage] : undefined)
    }
    expect(isNoindexedMarketingPath('/solutions/forms-for-clinics')).toBe(true)
    expect(content['/solutions/forms-for-clinics']).toBeUndefined()
  })
})

describe('only indexable pages', () => {
  const blocked = (path: string) => [
    !pathIsIndexableMarketingRoute(path) && 'not an indexable route',
    isNoindexedMarketingPath(path) && 'noindex',
    pathIsInSitemapExclude(path) && 'excluded from the sitemap',
    (REDIRECTED_MARKETING_PATHS as readonly string[]).includes(path) && 'redirected',
    (RETIRED_MARKETING_PATHS as readonly string[]).includes(path) && 'retired',
    (NOINDEXED_TEMPLATE_PATHS as readonly string[]).includes(path) && 'a noindex template',
  ].filter(Boolean)

  it('maps no path that is noindex, redirected, retired or excluded', () => {
    const files = readTemplateContentFiles()
    const overrides = templatePageOverrides()
    const templatePaths = [...files.keys()]
      .filter(slug => templateDescriptionImages(slug, templateContentEntry(files, slug), overrides.get(slug)).length)
      .map(slug => `/templates/${slug}`)
    const paths = new Set([
      ...Object.keys(pageSitemapFigures(PAGE_FIGURE_IMAGES, PAGE_BODY_FIGURE_IMAGES, [])),
      ...Object.keys(contentSitemapImages([])),
      ...Object.keys(contentSitemapImages(Object.keys(PAGE_HEROES))),
      ...templatePaths,
    ])
    expect(templatePaths.length).toBeGreaterThan(0)
    for (const path of paths) expect(blocked(path), path).toEqual([])
  })

  it('keeps a noindex, redirected, retired or excluded page out of every family', () => {
    for (const path of [...NOINDEXED_MARKETING_PATHS, ...REDIRECTED_MARKETING_PATHS, ...RETIRED_MARKETING_PATHS, '/forms/create']) {
      expect(isContentImagePage(path), path).toBe(false)
    }
  })

  it('maps only pages the build lists, so every image lands on an entry', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('sitemap.urls() must not fetch')))
    const urls = new Set((await sitemap.urls()).map((entry: { url: string }) => entry.url))
    for (const path of Object.keys(content)) expect(urls.has(path), path).toBe(true)
  }, 20000)
})

describe('the URL each entry names', () => {
  it('names a capture where its <img> loads it: on the asset CDN when one is set', () => {
    const urls = Object.keys(content).map(path => ({ loc: path }))
    for (const cdnURL of [CDN, '']) {
      const attached = attachSitemapImages(urls, content, { origin: ORIGIN, cdnURL })
      for (const entry of attached) {
        const expected = content[entry.loc].map(src => absolutePublicAssetUrl(src, { origin: ORIGIN, cdnURL }))
        expect(entry.images.map((image: { loc: string }) => image.loc), entry.loc).toEqual(expected)
        for (const image of entry.images) expect(image.loc.startsWith(cdnURL ? `${CDN}/img/` : `${ORIGIN}/img/`)).toBe(true)
      }
    }
  })

  it('names an image inside a template\'s description on the site itself, which serves it', () => {
    const entry = { loc: '/templates/example', [SITEMAP_ORIGIN_IMAGES]: ['/img/product/a.webp', '/img/product/a.webp', 'https://elsewhere.example/b.jpg'] }
    const { urls, images } = takeSitemapOriginImages([entry, { loc: '/other' }], `${ORIGIN}/`)
    expect(urls).toEqual([{ loc: '/templates/example' }, { loc: '/other' }])
    expect(images).toEqual({ '/templates/example': [`${ORIGIN}/img/product/a.webp`, 'https://elsewhere.example/b.jpg'] })
    const attached = sitemapEntriesWithImages([entry], {}, { origin: ORIGIN, cdnURL: CDN })
    expect(attached).toEqual([{ loc: '/templates/example', images: [{ loc: `${ORIGIN}/img/product/a.webp` }, { loc: 'https://elsewhere.example/b.jpg' }] }])
    expect(takeSitemapOriginImages([entry], '').images).toEqual({ '/templates/example': ['https://elsewhere.example/b.jpg'] })
  })
})

describe('each image once, and at most 1,000 a page', () => {
  it('merges the lists, each file once and in order, up to the limit', () => {
    const many = Array.from({ length: MAX_SITEMAP_IMAGES_PER_URL + 5 }, (_, index) => `/img/many-${index}.jpg`)
    const merged = mergeSitemapImages({ '/a': ['/img/1.jpg', '/img/2.jpg'] }, { '/a': ['/img/2.jpg', '/img/3.jpg', ''], '/b': many }, null, { '/c': 'no list' })
    expect(merged['/a']).toEqual(['/img/1.jpg', '/img/2.jpg', '/img/3.jpg'])
    expect(merged['/b']).toHaveLength(MAX_SITEMAP_IMAGES_PER_URL)
    expect(merged['/c']).toBeUndefined()
    expect(MAX_SITEMAP_IMAGES_PER_URL).toBe(1000)
  })

  it('gives every sitemap entry each of its images once, and no page in two families', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('sitemap.urls() must not fetch')))
    const urls = await sitemap.urls()
    const entries = sitemapEntriesWithImages(urls, {
      pageFigures: PAGE_FIGURE_IMAGES,
      bodyFigures: PAGE_BODY_FIGURE_IMAGES,
      content,
      stale: [],
    }, { origin: ORIGIN, cdnURL: CDN })
    const seen = new Set<string>()
    let total = 0
    for (const entry of entries) {
      expect(entry[SITEMAP_ORIGIN_IMAGES], entry.url).toBeUndefined()
      if (!entry.images) continue
      const locs = entry.images.map((image: { loc: string }) => image.loc)
      expect(new Set(locs).size, entry.url).toBe(locs.length)
      expect(locs.length).toBeLessThanOrEqual(MAX_SITEMAP_IMAGES_PER_URL)
      expect(seen.has(entry.url), `${entry.url} carries images on two entries`).toBe(false)
      seen.add(entry.url)
      total += locs.length
    }
    for (const path of Object.keys(content)) expect(seen.has(path), path).toBe(true)
    expect(total).toBeGreaterThan(Object.values(content).flat().length)
    const owners = new Map<string, string>()
    for (const [family, pages] of Object.entries(families)) {
      for (const path of Object.keys(pages)) {
        expect(owners.get(path), `${path} is in ${owners.get(path)} and ${family}`).toBeUndefined()
        owners.set(path, family)
      }
    }
  }, 20000)

  it('lists none of a page\'s own figures again', () => {
    const own = pageSitemapFigures(PAGE_FIGURE_IMAGES, PAGE_BODY_FIGURE_IMAGES, [])
    for (const [path, files] of Object.entries(content)) {
      for (const file of files) expect(own[path] || [], `${path}: ${file}`).not.toContain(file)
    }
  })

  it('covers every family, and caches each stale list once per process', () => {
    expect(CONTENT_IMAGE_FAMILIES).toEqual(['features', 'help', 'guides', 'developers', 'changelog', 'blog', 'hero-fallbacks', 'integrations', 'tools'])
    for (const family of CONTENT_IMAGE_FAMILIES) expect(Object.keys(families[family]).length, family).toBeGreaterThan(0)
    expect(contentSitemapImages([])).toBe(content)
    expect(contentSitemapImages(undefined)).toBe(content)
    const stale = Object.keys(PAGE_HEROES).slice(0, 2)
    expect(contentSitemapImages([...stale].reverse())).toBe(contentSitemapImages(stale))
    expect(Object.isFrozen(content)).toBe(true)
  })
})

describe('the images inside a template\'s description', () => {
  it('reads an <img> with a source and an alt text, once, and leaves decoration out', () => {
    const html = [
      '<p>Intro</p>',
      '<img src="/img/a.webp" alt="A &quot;real&quot; screenshot">',
      '<img alt=\'Second\' src=\'/img/b.jpg\' loading="lazy">',
      '<img src="/img/a.webp" alt="Again">',
      '<img src="/img/decoration.svg" alt="">',
      '<img src="/img/no-alt.png">',
      '<img alt="No source">',
      '<IMG SRC=/img/c.png ALT=Third>',
    ].join('')
    expect(htmlContentImages(html)).toEqual([
      { src: '/img/a.webp', alt: 'A "real" screenshot' },
      { src: '/img/b.jpg', alt: 'Second' },
      { src: '/img/c.png', alt: 'Third' },
    ])
    expect(htmlContentImages(null)).toEqual([])
  })

  it('lists a template\'s images from the description its page shows, whatever the API\'s record says of it', () => {
    const files = readTemplateContentFiles()
    const overrides = templatePageOverrides()
    expect(ownedTemplatePageOverrideProblems(files), 'an owned page override never sets the description').toEqual([])
    const withImages = { owned: 0, other: 0 }
    for (const slug of files.keys()) {
      const entry = templateContentEntry(files, slug)
      const override = overrides.get(slug) ?? null
      const images = templateDescriptionImages(slug, entry, override)
      // The page, given an API record with a description of its own, without images, as the API's are.
      const record = entry?.fallback ? { ...entry.fallback, slug, description: '<p>The API\'s own description</p>' } : null
      const template = resolveTemplateDetail(slug, record, entry, { transform: templatePageTransform })
      if (!templateDescriptionIsLocal(entry, override) || !template || template.publicly_listed === false) {
        expect(images, slug).toEqual([])
        continue
      }
      expect(images, slug).toEqual(htmlContentImages(applyTemplatePageOverride(template, override).description).map(image => image.src))
      if (!images.length) continue
      withImages[isFormyOwned(files.get(slug)) ? 'owned' : 'other']++
      for (const file of images) expect(existsSync(resolve(clientRoot, `public${file}`)), `${slug}: public${file}`).toBe(true)
      const sitemapEntry = buildLocalTemplateDetailSitemapEntry(slug, {
        videos: new Map(),
        overrides,
        owned: isFormyOwned(files.get(slug)) ? files.get(slug) : null,
        content: entry,
      })
      expect(sitemapEntry[SITEMAP_ORIGIN_IMAGES], slug).toEqual(images)
    }
    expect(withImages.owned).toBeGreaterThan(0)
    expect(withImages.other).toBeGreaterThan(0)
  })

  it('lists nothing from a description that only the API knows', () => {
    const html = '<p><img src="/img/product/example-he.webp" alt="צילום מסך"></p>'
    const fallback = { slug: 'example-form-template', name: 'Example', description: html, publicly_listed: true }
    const he = { name: 'דוגמה', description: html }
    expect(templateDescriptionImages('example-form-template', { he, fallback })).toEqual(['/img/product/example-he.webp'])
    // Hebrew content without a description of its own shows the API's description.
    expect(templateDescriptionImages('example-form-template', { he: { name: 'דוגמה' }, fallback })).toEqual([])
    // A page override's description is the repository's too.
    expect(templateDescriptionImages('example-form-template', { he: { name: 'דוגמה' }, fallback }, { slug: 'example-form-template', description: html }))
      .toEqual(['/img/product/example-he.webp'])
    // An author's own template is shown as the API holds it.
    expect(templateDescriptionImages('example-form-template', { he, fallback: { ...fallback, creator_id: 7 } })).toEqual([])
    // An unlisted template is not in the sitemap.
    expect(templateDescriptionImages('example-form-template', { he, fallback: { ...fallback, publicly_listed: false } })).toEqual([])
    expect(templateDescriptionImages('example-form-template', null)).toEqual([])
  })

  it('names them on the template\'s entry', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('sitemap.urls() must not fetch')))
    const files = readTemplateContentFiles()
    const overrides = templatePageOverrides()
    const entries = (await sitemap.urls()).filter((entry: Record<string, unknown>) => entry[SITEMAP_ORIGIN_IMAGES])
    const owned = entries.filter((entry: { url: string }) => isFormyOwned(files.get(entry.url.replace(/^\/templates\//, ''))))
    expect(owned.length).toBeGreaterThan(0)
    expect(entries.length).toBeGreaterThan(owned.length)
    for (const entry of entries) {
      const slug = entry.url.replace(/^\/templates\//, '')
      expect(entry[SITEMAP_ORIGIN_IMAGES], entry.url).toEqual(templateDescriptionImages(slug, templateContentEntry(files, slug), overrides.get(slug)))
    }
  }, 20000)
})

describe('a server-only list', () => {
  it('loads on the first sitemap request, and no page, component or composable imports it', () => {
    const plugin = read('server/plugins/sitemap-images.js')
    expect(plugin).toContain('import(\'~/lib/seo/content-image-sitemap.js\')')
    expect(plugin).not.toMatch(/^import .*content-image-(?:sitemap|bodies)/m)
    const roots = ['pages', 'components', 'composables', 'layouts', 'plugins', 'middleware', 'app.vue', 'error.vue']
    const files: string[] = []
    const walk = (path: string) => {
      if (!existsSync(path)) return
      if (!statSync(path).isDirectory()) {
        if (/\.(?:vue|js|ts|mjs)$/.test(path)) files.push(path)
        return
      }
      for (const item of readdirSync(path)) walk(resolve(path, item))
    }
    for (const root of roots) walk(resolve(clientRoot, root))
    expect(files.length).toBeGreaterThan(100)
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), relative(clientRoot, file)).not.toMatch(/content-image-(?:sitemap|bodies)/)
    }
  })
})
