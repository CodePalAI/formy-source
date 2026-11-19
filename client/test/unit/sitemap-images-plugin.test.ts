import { afterEach, describe, expect, it, vi } from 'vitest'
import { PAGE_BODY_FIGURE_IMAGES, PAGE_FIGURE_IMAGES } from '../../data/seo/page-images.generated.js'
import { sitemapEntriesWithImages } from '../../lib/seo/image-sitemap.js'

// server/plugins/sitemap-images.js adds every page's images to its sitemap
// entry. The content images come from a module it loads on the first request;
// whether that module fails to load or fails to read a page's data, the
// sitemap must still list each page's own figures, never fail as a whole.
const ORIGIN = 'https://formy.co.il'
const CONTENT_MODULE = '../../lib/seo/content-image-sitemap.js'

type SitemapEntry = { loc: string, images?: Array<{ loc: string }> }
type Hook = (ctx: { event?: undefined, urls: SitemapEntry[] }) => Promise<void>

async function loadPlugin(): Promise<Hook> {
  vi.resetModules()
  let hook: Hook | undefined
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { appUrl: ORIGIN, pageImagesStale: [] }, app: { cdnURL: '' } }))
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
