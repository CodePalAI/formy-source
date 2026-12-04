import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PAGE_BODY_FIGURE_IMAGES, PAGE_FIGURE_IMAGES, TEMPLATE_THUMBS } from '../../data/seo/page-images.generated.js'
import { sitemapEntriesWithImages } from '../../lib/seo/image-sitemap.js'
import { isPageBodyFigure, pageFigureSitemapSource } from '../../lib/seo/page-images.js'
import { readTemplateContentFiles, templateContentEntry } from '../../lib/templates/template-content-files.mjs'
import { templateThumbForm, templateThumbFormHash } from '../../lib/templates/template-thumb-forms.js'
import { dataFileFor } from '../../scripts/seo/page-images/lib.mjs'
import { templateFormFigures } from '../../scripts/seo/page-images/stale.mjs'

// server/plugins/sitemap-images.js adds every page's images to its sitemap
// entry. The content images come from a module it loads on the first request;
// whether that module fails to load or fails to read a page's data, the
// sitemap must still list each page's own figures, never fail as a whole.
// A template page's phone figure and the captures inside its text are listed
// only while the page renders the form they picture, by the answer the
// template cards get (/_templates/thumbs), which the sitemap waits up to 12 s
// for, and says in one line, at most every 10 minutes, when it lists them
// without it.
const ORIGIN = 'https://formy.co.il'
const CONTENT_MODULE = '../../lib/seo/content-image-sitemap.js'
const HASHES_MODULE = '../../server/utils/templateFormHashes.js'
const GENERATED_MODULE = '../../data/seo/page-images.generated.js'

type SitemapEntry = { loc: string, images?: Array<{ loc: string }> }
type Hook = (ctx: { event?: undefined, urls: SitemapEntry[] }) => Promise<void>
type Templates = {
  forms?: unknown
  formFigures?: unknown
  // What the server has read of the API (null when the build could not tell
  // the forms), or else the API itself (`api`, as $fetch), for the real reader.
  hashes?: Map<string, string> | null
  complete?: boolean
  api?: (url: string) => Promise<unknown>
  thumbs?: object
}

async function loadPlugin({ forms = {}, formFigures = {}, hashes = new Map(), complete = true, api, thumbs }: Templates = {}): Promise<Hook> {
  vi.resetModules()
  let hook: Hook | undefined
  vi.doMock('#template-thumb-forms', () => ({ default: forms }))
  vi.doMock('#template-form-figures', () => ({ default: formFigures }))
  if (thumbs) vi.doMock(GENERATED_MODULE, async importOriginal => ({ ...(await importOriginal<object>()), TEMPLATE_THUMBS: thumbs }))
  if (api) vi.stubGlobal('$fetch', api)
  else {
    vi.doMock(HASHES_MODULE, () => ({
      sitemapTemplateFormHashes: () => (hashes ? Promise.resolve({ hashes, complete }) : null),
    }))
  }
  vi.stubGlobal('useRuntimeConfig', () => ({ privateApiBase: 'http://api.internal/api', public: { appUrl: ORIGIN, pageImagesStale: [] }, app: { cdnURL: '' } }))
  vi.stubGlobal('defineNitroPlugin', (plugin: (app: { hooks: { hook: (name: string, callback: Hook) => void } }) => void) => {
    plugin({
      hooks: {
        hook(name, callback) {
          expect(name).toBe('sitemap:input')
          hook = callback
        },
      },
    })
  })
  await import('../../server/plugins/sitemap-images.js')
  if (!hook) throw new Error('the plugin registered no sitemap:input hook')
  return hook
}

const urls = () => Object.keys(PAGE_FIGURE_IMAGES).slice(0, 5).map(path => ({ loc: path }))
const withoutContent = () => sitemapEntriesWithImages(urls(), {
  pageFigures: PAGE_FIGURE_IMAGES,
  bodyFigures: PAGE_BODY_FIGURE_IMAGES,
  content: {},
  stale: [],
}, { origin: ORIGIN, cdnURL: '' })

afterEach(() => {
  vi.doUnmock(CONTENT_MODULE)
  vi.doUnmock(HASHES_MODULE)
  vi.doUnmock(GENERATED_MODULE)
  vi.doUnmock('#template-thumb-forms')
  vi.doUnmock('#template-form-figures')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.resetModules()
})

describe('the sitemap images plugin', () => {
  it('still lists each page\'s own figures when the content images cannot be read', async () => {
    const expected = withoutContent()
    expect(expected.every(entry => entry.images?.length)).toBe(true)
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.doMock(CONTENT_MODULE, () => ({
      contentSitemapImages: () => {
        throw new Error('a body file is malformed')
      },
    }))
    const hook = await loadPlugin()
    const ctx = { urls: urls() }
    await hook(ctx)
    expect(ctx.urls).toEqual(expected)
    expect(errors).toHaveBeenCalledWith('[sitemap-images] content images not listed:', 'a body file is malformed')
  })

  it('still lists them when the content images fail to load', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.doMock(CONTENT_MODULE, () => {
      throw new Error('cannot load')
    })
    const hook = await loadPlugin()
    const ctx = { urls: urls() }
    await hook(ctx)
    expect(ctx.urls).toEqual(withoutContent())
    expect(errors).toHaveBeenCalledTimes(1)
  })
})

describe('a template page\'s figures in the sitemap', () => {
  // form-501 shows captures inside its text and form-250 a diagram; form-6101
  // is one of Formy's own templates, whose form the build settles.
  const API_TEMPLATES = ['form-501', 'form-250']
  const OWNED = 'form-6101'
  const SLUGS = [...API_TEMPLATES, OWNED]
  const path = (slug: string) => `/templates/${slug}`
  const files = readTemplateContentFiles()
  const forms = Object.fromEntries(SLUGS.map(slug => [slug, templateThumbForm(slug, templateContentEntry(files, slug))]))
  const records = Object.fromEntries(SLUGS.map(slug => [slug, JSON.parse(readFileSync(dataFileFor(path(slug)), 'utf8'))]))
  const at = (figure: unknown) => `${ORIGIN}${pageFigureSitemapSource(figure)}`
  const phone = (slug: string) => records[slug].figures.filter((figure: unknown) => !isPageBodyFigure(figure)).map(at)
  const inText = (slug: string, kind: string) => records[slug].figures
    .filter((figure: { kind?: string }) => isPageBodyFigure(figure) && figure.kind === kind)
    .map(at)

  async function listed(templates: Templates) {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.doMock(CONTENT_MODULE, () => ({ contentSitemapImages: () => ({}) }))
    const hook = await loadPlugin({ forms, formFigures: templateFormFigures(), ...templates })
    const ctx = { urls: SLUGS.map(slug => ({ loc: path(slug) })) }
    await hook(ctx)
    return {
      images: Object.fromEntries(ctx.urls.map(entry => [entry.loc.slice('/templates/'.length), (entry.images || []).map(image => image.loc)])),
      warnings: warn.mock.calls.map(([line]) => line),
    }
  }

  it('has a page with captures, one with a diagram, and one of Formy\'s own templates to test', () => {
    expect(Object.hasOwn(forms[OWNED], 'fixed')).toBe(true)
    expect(API_TEMPLATES.some(slug => Object.hasOwn(forms[slug], 'fixed'))).toBe(false)
    expect(inText('form-501', 'capture').length).toBeGreaterThan(0)
    expect(inText('form-501', 'diagram')).toEqual([])
    expect(inText('form-250', 'diagram').length).toBeGreaterThan(0)
    expect(inText('form-250', 'capture')).toEqual([])
    for (const slug of SLUGS) expect(phone(slug), slug).toHaveLength(1)
  })

  it('lists every figure while each page renders the form they picture', async () => {
    const hashes = new Map(API_TEMPLATES.map(slug => [slug, records[slug].inputs.page]))
    expect(await listed({ hashes })).toEqual({
      images: {
        'form-501': [...phone('form-501'), ...inText('form-501', 'capture')],
        'form-250': [...phone('form-250'), ...inText('form-250', 'diagram')],
        [OWNED]: phone(OWNED),
      },
      warnings: [],
    })
  })

  it('leaves out the phone figure and the captures of a page whose form changed, and keeps its diagrams', async () => {
    const hashes = new Map(API_TEMPLATES.map(slug => [slug, '0123456789ab']))
    expect(await listed({ hashes })).toEqual({
      images: {
        'form-501': [],
        'form-250': inText('form-250', 'diagram'),
        [OWNED]: phone(OWNED),
      },
      warnings: [],
    })
  })

  it('lists only Formy\'s own templates\' while the API has not been read, and says so', async () => {
    expect(await listed({ hashes: new Map(), complete: false })).toEqual({
      images: {
        'form-501': [],
        'form-250': inText('form-250', 'diagram'),
        [OWNED]: phone(OWNED),
      },
      warnings: ['[sitemap-images] 2 template page(s) listed without the figures that picture their form until the sitemap is built again: the API\'s templates could not be read in time, so only Formy\'s own templates list theirs'],
    })
  })

  it('counts the templates the API did not answer for, in fixed words', async () => {
    const hashes = new Map([['form-250', records['form-250'].inputs.page]])
    expect(await listed({ hashes, complete: false })).toEqual({
      images: {
        'form-501': [],
        'form-250': [...phone('form-250'), ...inText('form-250', 'diagram')],
        [OWNED]: phone(OWNED),
      },
      warnings: ['[sitemap-images] 1 template page(s) listed without the figures that picture their form until the sitemap is built again: the API did not answer for some templates'],
    })
  })

  it('lists no template page\'s figures when the build could not tell them, and says so', async () => {
    expect(await listed({ forms: null, formFigures: null, hashes: null })).toEqual({
      images: {
        'form-501': [],
        'form-250': [],
        [OWNED]: [],
      },
      warnings: [`[sitemap-images] ${Object.keys(TEMPLATE_THUMBS).length} template page(s) listed without the figures that picture their form until the sitemap is built again: the build could not tell which figures picture a form, so none of their figures are listed`],
    })
  })
})

describe('the first read of the API, as the sitemap waits for it', () => {
  // The real reader (server/utils/templateFormHashes.js) and a stand-in for the
  // API that answers form-501's record, the form its figures picture. The clock
  // is fake: no test waits.
  const API = 'form-501'
  const OWNED = 'form-6101'
  const path = (slug: string) => `/templates/${slug}`
  const files = readTemplateContentFiles()
  const forms = { [API]: templateThumbForm(API, templateContentEntry(files, API)), [OWNED]: templateThumbForm(OWNED, templateContentEntry(files, OWNED)) }
  const record = {
    slug: API,
    name: 'Employer claim',
    creator_id: null,
    from_prod: true,
    publicly_listed: true,
    structure: { title: 'Employer claim', properties: [{ id: 'employer', type: 'text', name: 'Employer' }] },
  }
  const captured = templateThumbFormHash(API, record, forms[API]) as string
  const thumbs = { ...TEMPLATE_THUMBS, [API]: [captured, ...(TEMPLATE_THUMBS[API as keyof typeof TEMPLATE_THUMBS] as unknown[]).slice(1)] }
  const answer = (url: string) => (url.endsWith('/api/templates') ? [record] : record)
  const NOT_READ = '[sitemap-images] 1 template page(s) listed without the figures that picture their form until the sitemap is built again: the API\'s templates could not be read in time, so only Formy\'s own templates list theirs'
  // A page's own figures and the captures inside its text.
  const images = (slug: string) => {
    const data = JSON.parse(readFileSync(dataFileFor(path(slug)), 'utf8'))
    return data.figures.filter((figure: { kind?: string }) => !isPageBodyFigure(figure) || figure.kind === 'capture')
      .map((figure: unknown) => `${ORIGIN}${pageFigureSitemapSource(figure)}`)
  }

  // The plugin on `api`; each build() asks it for one sitemap, as another
  // host's sitemap or the next build would.
  async function start(api: (url: string) => Promise<unknown>) {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.doMock(CONTENT_MODULE, () => ({ contentSitemapImages: () => ({}) }))
    const hook = await loadPlugin({ forms, formFigures: templateFormFigures(), api, thumbs })
    return {
      build() {
        const ctx = { urls: [API, OWNED].map(slug => ({ loc: path(slug) })) }
        let built = false
        const run = hook(ctx).then(() => {
          built = true
        })
        return {
          run,
          built: () => built,
          listed: () => Object.fromEntries(ctx.urls.map(entry => [entry.loc.slice('/templates/'.length), (entry.images || []).map(image => image.loc)])),
        }
      },
      warnings: () => warn.mock.calls.map(([line]) => line),
    }
  }

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('waits for a first read slower than the 2 s a page waits, within its cap, and lists every figure', async () => {
    expect(captured).toMatch(/^[0-9a-f]{12}$/)
    const api = vi.fn((url: string) => new Promise(resolve => setTimeout(() => resolve(answer(url)), 3000)))
    const sitemap = await start(api)
    const first = sitemap.build()
    await vi.advanceTimersByTimeAsync(2500)
    expect(first.built()).toBe(false)
    await vi.advanceTimersByTimeAsync(500)
    expect(first.built()).toBe(true)
    await first.run
    expect(first.listed()).toEqual({ [API]: images(API), [OWNED]: images(OWNED) })
    expect(images(API)).toHaveLength(4)
    expect(sitemap.warnings()).toEqual([])
    expect(api).toHaveBeenCalledTimes(1)
  })

  it('lists only Formy\'s own templates\' figures when the read fails, and says so in one line', async () => {
    const sitemap = await start(vi.fn(() => Promise.reject(Object.assign(new Error('API down'), { statusCode: 503 }))))
    const first = sitemap.build()
    await first.run
    expect(first.listed()).toEqual({ [API]: [], [OWNED]: images(OWNED) })
    expect(sitemap.warnings()).toEqual([NOT_READ])
  })

  it('answers at the cap when the read outlasts it, logs one line, and no more for 10 minutes', async () => {
    const api = vi.fn(() => new Promise(() => {}))
    const sitemap = await start(api)
    const first = sitemap.build()
    await vi.advanceTimersByTimeAsync(11_999)
    expect(first.built()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(first.built()).toBe(true)
    await first.run
    expect(first.listed()).toEqual({ [API]: [], [OWNED]: images(OWNED) })
    expect(sitemap.warnings()).toEqual([NOT_READ])

    // Another sitemap a minute later: the same answer at the cap, and no line.
    await vi.advanceTimersByTimeAsync(60_000)
    const second = sitemap.build()
    await vi.advanceTimersByTimeAsync(12_000)
    expect(second.built()).toBe(true)
    await second.run
    expect(second.listed()).toEqual({ [API]: [], [OWNED]: images(OWNED) })
    expect(sitemap.warnings()).toEqual([NOT_READ])

    // Ten minutes after the line, the next build may log it again.
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    const third = sitemap.build()
    await vi.advanceTimersByTimeAsync(12_000)
    expect(third.built()).toBe(true)
    await third.run
    expect(sitemap.warnings()).toEqual([NOT_READ, NOT_READ])
    expect(api).toHaveBeenCalledTimes(1)
  })

  it('answers at once from the forms it read before, while it reads them again', async () => {
    let hanging = false
    const api = vi.fn((url: string) => (hanging ? new Promise(() => {}) : Promise.resolve(answer(url))))
    const sitemap = await start(api)
    await sitemap.build().run
    hanging = true
    // Past the 10 minutes the hashes stand for, within the 30 they are kept.
    vi.setSystemTime(Date.now() + 11 * 60_000)
    const before = Date.now()
    const later = sitemap.build()
    await later.run
    expect(Date.now()).toBe(before)
    expect(later.listed()).toEqual({ [API]: images(API), [OWNED]: images(OWNED) })
    expect(api).toHaveBeenCalledTimes(2)
    expect(sitemap.warnings()).toEqual([])
  })

  it('waits at most SITEMAP_WAIT_MS, a fixed 12 s, just above one read of the catalog with its retry', async () => {
    vi.resetModules()
    vi.doMock('#template-thumb-forms', () => ({ default: forms }))
    const { SITEMAP_WAIT_MS } = await import('../../server/utils/templateFormHashes.js')
    expect(SITEMAP_WAIT_MS).toBe(12_000)
    expect(SITEMAP_WAIT_MS).toBeGreaterThan(2 * 5_000)
  })
})
