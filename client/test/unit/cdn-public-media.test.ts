import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolvePublicAssetUrl } from '~/lib/public-asset-url'
import { usePublicAssetUrl } from '~/composables/usePublicAssetUrl'

const cdnURL = 'https://assets.formy.co.il/br'

describe('resolvePublicAssetUrl', () => {
  it('moves public-folder images and videos to the asset CDN', () => {
    expect(resolvePublicAssetUrl('/img/product/form-editor-he.jpg', cdnURL))
      .toBe('https://assets.formy.co.il/br/img/product/form-editor-he.jpg')
    expect(resolvePublicAssetUrl('/img/auth/formy-product-proof-540.webp', `${cdnURL}/`))
      .toBe('https://assets.formy.co.il/br/img/auth/formy-product-proof-540.webp')
    expect(resolvePublicAssetUrl('/video/demo.mp4', cdnURL))
      .toBe('https://assets.formy.co.il/br/video/demo.mp4')
  })

  it('keeps the page origin when no CDN is configured', () => {
    for (const base of ['', '/', undefined, null]) {
      expect(resolvePublicAssetUrl('/img/templates/a.jpg', base)).toBe('/img/templates/a.jpg')
    }
  })

  it('leaves downloads, embeds, other hosts and non-paths alone', () => {
    for (const value of [
      '/files/work-log-blank.pdf',
      '/widgets/iframe.min.js',
      '/forms/contact',
      '/imgx/a.jpg',
      'img/a.jpg',
      'https://images.example.com/img/a.jpg',
      '//cdn.example.com/img/a.jpg',
      'data:image/png;base64,AAAA',
      'blob:https://formy.co.il/1',
      '',
      null,
      undefined,
    ]) {
      expect(resolvePublicAssetUrl(value, cdnURL)).toBe(value)
    }
  })
})

describe('usePublicAssetUrl', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('resolves against app.cdnURL from the runtime config', () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ app: { cdnURL }, public: {} }))
    expect(usePublicAssetUrl()('/img/a.jpg')).toBe(`${cdnURL}/img/a.jpg`)

    vi.stubGlobal('useRuntimeConfig', () => ({ app: { cdnURL: '' }, public: {} }))
    expect(usePublicAssetUrl()('/img/a.jpg')).toBe('/img/a.jpg')
  })
})

// Nuxt relocates a literal src="/img/..." to app.cdnURL at build time, but a
// bound :src is only known at run time and is fetched from the page origin in
// us-east-1 unless it goes through usePublicAssetUrl. On /templates/form-101
// that origin photo is the LCP element.
describe('bound page media resolves through usePublicAssetUrl', () => {
  const clientRoot = resolve(__dirname, '../..')

  function vueFiles(path: string): string[] {
    const full = resolve(clientRoot, path)
    if (!existsSync(full)) return []
    if (full.endsWith('.vue')) return [full]

    return readdirSync(full, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? vueFiles(relative(clientRoot, join(full, entry.name)))
        : entry.name.endsWith('.vue')
          ? [join(full, entry.name)]
          : [],
    )
  }

  const files = ['app.vue', 'error.vue', 'components', 'layouts', 'pages'].flatMap(vueFiles)
  const mediaBindings = (source: string) =>
    [...source.matchAll(/:(?:src|srcset|poster)="([^"]+)"/g)].map((match) => match[1].trim())

  it('binds no public-folder constant straight into src, srcset or poster', () => {
    const offenders = files.flatMap((file) => {
      const source = readFileSync(file, 'utf8')
      const constants = new Set(
        [...source.matchAll(/\bconst\s+(\w+)\s*=\s*['"`]\/(?:img|video)\//g)].map((match) => match[1]),
      )

      return mediaBindings(source)
        .filter((expression) => constants.has(expression))
        .map((expression) => `${relative(clientRoot, file)}: ${expression}`)
    })

    expect(offenders).toEqual([])
  })

  it('binds no marketing hero media raw', () => {
    const offenders = files.flatMap((file) =>
      mediaBindings(readFileSync(file, 'utf8'))
        .filter((expression) => /\bhero(?:Image|Poster|Video)\b/.test(expression))
        .filter((expression) => !expression.startsWith('publicAssetUrl('))
        .map((expression) => `${relative(clientRoot, file)}: ${expression}`),
    )

    expect(offenders).toEqual([])
  })

  it.each([
    ['components/pages/templates/TemplateGalleryCard.vue', 'imageUrl'],
    ['components/pages/templates/MyTemplateCard.vue', 'coverUrl'],
  ])('%s resolves its catalog photo', (file, expression) => {
    const bindings = mediaBindings(readFileSync(resolve(clientRoot, file), 'utf8'))

    expect(bindings).toContain(`publicAssetUrl(${expression})`)
    expect(bindings).not.toContain(expression)
  })

  // A template page's header shows a cover file or a hero video, or no
  // picture; on a phone the preview's stand-in is the form's own figure
  // (docs/seo/images/README.md, "The template header"). Both come resolved
  // from their helpers, and no catalog photo is bound at all.
  it('shows no catalog photo on a template page', () => {
    const source = readFileSync(resolve(clientRoot, 'pages/templates/[slug].vue'), 'utf8')
    const bindings = mediaBindings(source)

    expect(bindings).toEqual(expect.arrayContaining(['templateHeroCover.src', 'previewStandIn.src']))
    expect(bindings.filter(expression => /image_url|templateImageUrl/.test(expression))).toEqual([])
    expect(source).not.toMatch(/\btemplateImageUrl\b|\bgetTemplateFieldFallback\b/)
    expect(source).toMatch(/pageFigurePicture\(previewStandInFigure\.value, \{ assetUrl: publicAssetUrl/)
  })

  // The catalog's 4:3 card shows a cover or the template's own form
  // (lib/templates/template-thumbs.js), whose URLs come resolved.
  it('shows no catalog photo on the catalog\'s template card', () => {
    const bindings = mediaBindings(readFileSync(resolve(clientRoot, 'components/pages/templates/SingleTemplate.vue'), 'utf8'))

    expect(bindings.length).toBeGreaterThan(0)
    expect(bindings.filter(expression => /\bimage_url\b/.test(expression))).toEqual([])
  })
})
