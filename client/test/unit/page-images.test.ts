import { readFileSync, readdirSync } from 'node:fs'
import { basename, extname, join, relative, resolve, sep } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import {
  PAGE_CARD_SIZE,
  PAGE_FIGURE_TYPES,
  PAGE_HERO_FIGURE_ID,
  PAGE_IMAGE_RECORD_FILE,
  createPageCardLookup,
  normalizePageImagePath,
  pageCardFileName,
  pageFigureFileName,
  pageFigureImageObject,
  pageFigurePicture,
  pageFigurePreload,
  pageFigureSitemapSource,
  pageHeroFigure,
  pageImageFamily,
  pageImageKey,
  pageImageKeyFromRecordFile,
  pageImagePathFromKey,
  pageImageRecordFile,
  pageImageStem,
  parsePageCardFileName,
  parsePageFigureFileName,
  stableHash,
  stableStringify,
  validatePageImageData,
  withoutStaleFigures,
} from '../../lib/seo/page-images.js'
import { PREVIEW_ROBOTS_DIRECTIVES, robotsIsNoindex, robotsWithPreviewDirectives } from '../../lib/seo/robots-directives.js'
import { TEMPLATE_IMAGE_FIELDS, templateContentInputs, templateRenderHash } from '../../lib/seo/template-page-images.js'
import { attachSitemapImages, sitemapImageUrl } from '../../lib/seo/image-sitemap.js'
import { pageImageXmp } from '../../lib/seo/image-metadata.js'
import { findDeployedVersion, findQueryData, unflattenPayload } from '../../scripts/seo/page-images/capture.mjs'
import { altLabels, cardText, displayName, figureText, hebrewList, isGovernmentFormSlug, pageWords, speakableText, wordFacts } from '../../scripts/seo/page-images/families/templates.mjs'
import { checkPageImages, checkVideoPosters } from '../../scripts/seo/page-images/check.mjs'
import { howToVideoCatalog } from '../../data/seo/how-to-videos.catalog.js'
import { howToVideos, posterAltFor } from '../../data/seo/how-to-videos.js'
import { parseArgs as parseRenderArgs, rewordedData } from '../../scripts/seo/page-images/render.mjs'
import { formEnd, heroHtml, heroScreenHeights, heroScreenWidths, rowSpreads } from '../../scripts/seo/page-images/hero.mjs'
import { fanCss, fanMarkup, fanPhones, fanScreenWidths } from '../../scripts/seo/page-images/fan.mjs'
import { keepAvif } from '../../scripts/seo/page-images/encode.mjs'
import { stalePageFigures } from '../../scripts/seo/page-images/stale.mjs'
import { useTemplatePageImages } from '../../composables/useTemplatePageImages.js'
import { DATA_DIR, cardEntries, dataFileFor, figureEntries, heroEntries, heroMapSource, imageMapSource, readPageImageData, referencedFiles, rendererVersion, retainCards } from '../../scripts/seo/page-images/lib.mjs'

const HASH = 'a1b2c3d4e5f6'
const OTHER_HASH = '0123456789ab'

function figureFor(path: string, id = 'phone') {
  const files = [390, 780].flatMap(width => (['avif', 'webp'] as const).map(format => ({
    src: pageFigureFileName(path, id, width, format === 'avif' ? HASH : OTHER_HASH, format),
    type: PAGE_FIGURE_TYPES[format],
    width,
    height: width * 2,
    bytes: 1000,
  })))
  return {
    id,
    alt: 'טופס בקשת תור: המסך הראשון בטלפון',
    caption: 'טופס בקשת תור: כך נראה המסך הראשון בטלפון, כמו שהוא מגיע בתבנית.',
    width: 780,
    height: 1560,
    sourceType: 'screenCapture',
    files,
  }
}

function dataFor(path: string) {
  return {
    schema: 1,
    path,
    inputs: { content: HASH, page: OTHER_HASH },
    card: {
      src: pageCardFileName(path, HASH),
      type: 'image/jpeg',
      width: PAGE_CARD_SIZE.width,
      height: PAGE_CARD_SIZE.height,
      bytes: 1000,
      sourceType: 'composite',
      alt: 'טופס בקשת תור: תבנית ב-Formy',
    },
    figures: [figureFor(path)],
  }
}

describe('page image names', () => {
  it('keys every page by its path, with the home page as index', () => {
    expect(normalizePageImagePath('/templates/a/?x=1#y')).toBe('/templates/a')
    expect(normalizePageImagePath('')).toBe('/')
    expect(pageImageKey('/')).toBe('index')
    expect(pageImageKey('/help/a')).toBe('help/a')
    expect(pageImagePathFromKey('index')).toBe('/')
    expect(pageImagePathFromKey('help/a.json')).toBe('/help/a')
  })

  it('names files after the family, the page and the hash of their bytes', () => {
    expect(pageImageFamily('/')).toBe('home')
    expect(pageImageFamily('/templates/form-119')).toBe('templates')
    expect(pageImageStem('/templates')).toBe('index')
    expect(pageImageStem('/templates/types/hr')).toBe('types--hr')
    expect(pageCardFileName('/templates/form-119', HASH)).toBe(`/img/og/templates/form-119.${HASH}.jpg`)
    expect(pageFigureFileName('/templates/form-119', 'phone', 780, HASH, 'webp'))
      .toBe(`/img/figures/templates/form-119-phone-780.${HASH}.webp`)
  })

  it('reads a name back one way only', () => {
    expect(parsePageCardFileName(`/img/og/templates/types--hr.${HASH}.jpg`))
      .toEqual({ family: 'templates', stem: 'types--hr', hash: HASH })
    expect(parsePageFigureFileName(`/img/figures/templates/appointment-request-phone-390.${HASH}.avif`))
      .toEqual({ family: 'templates', stem: 'appointment-request', figureId: 'phone', width: 390, hash: HASH, format: 'avif' })
    expect(parsePageCardFileName('/img/og/templates/form-119.jpg')).toBeNull()
    expect(parsePageFigureFileName(`/img/figures/templates/a-phone-390.${HASH}.png`)).toBeNull()
  })

  it('hashes the same value the same way, whatever the key order', () => {
    expect(stableStringify({ b: 1, a: [2, { d: undefined, c: 3 }] })).toBe('{"a":[2,{"c":3}],"b":1}')
    expect(stableHash({ a: 1, b: 2 })).toBe(stableHash({ b: 2, a: 1 }))
    expect(stableHash({ a: 1 })).not.toBe(stableHash({ a: 2 }))
    expect(stableHash('x')).toMatch(/^[0-9a-f]{12}$/)
  })
})

describe('page figure markup', () => {
  const path = '/templates/appointment-request'
  const figure = figureFor(path)
  const cdn = (src: string) => `https://assets.example.test/br${src}`

  it('offers AVIF first and falls back to the largest WebP, at every width', () => {
    const picture = pageFigurePicture(figure, { assetUrl: cdn, sizes: '288px' })!
    expect(picture.sources).toEqual([{
      type: 'image/avif',
      srcset: `${cdn(figure.files[0].src)} 390w, ${cdn(figure.files[2].src)} 780w`,
      sizes: '288px',
    }])
    expect(picture.src).toBe(cdn(figure.files[3].src))
    expect(picture.srcset).toBe(`${cdn(figure.files[1].src)} 390w, ${cdn(figure.files[3].src)} 780w`)
    expect(picture).toMatchObject({ width: 780, height: 1560, alt: figure.alt })
  })

  it('preloads the candidates its picture offers, and nothing for a figure with no picture', () => {
    const media = 'not all and (min-width: 40rem)'
    const preload = pageFigurePreload(figure, { assetUrl: cdn, sizes: '100vw', media })!
    const picture = pageFigurePicture(figure, { assetUrl: cdn, sizes: '100vw' })!
    expect(preload).toMatchObject({ rel: 'preload', as: 'image', type: 'image/avif', imagesizes: '100vw', media, fetchpriority: 'high' })
    expect(preload.imagesrcset).toBe(picture.sources[0].srcset)
    expect(preload.href).toBe(cdn(figure.files[2].src))

    const webpOnly = { ...figure, files: figure.files.filter(file => file.type === 'image/webp') }
    const webpPreload = pageFigurePreload(webpOnly, { assetUrl: cdn, sizes: '100vw' })!
    expect(webpPreload.type).toBe('image/webp')
    expect(webpPreload.imagesrcset).toBe(pageFigurePicture(webpOnly, { assetUrl: cdn, sizes: '100vw' })!.srcset)
    expect(webpPreload).not.toHaveProperty('media')

    // An <img> needs a WebP: with AVIF alone there is no picture to preload for.
    const avifOnly = { ...figure, files: figure.files.filter(file => file.type === 'image/avif') }
    expect(pageFigurePicture(avifOnly)).toBeNull()
    expect(pageFigurePreload(avifOnly)).toBeNull()
  })

  it('describes in JSON-LD the very file the image element loads', () => {
    const picture = pageFigurePicture(figure, { assetUrl: cdn })!
    const object = pageFigureImageObject(figure, { assetUrl: cdn, origin: 'https://formy.example', id: 'https://formy.example/x#form-preview' })!
    expect(object.url).toBe(picture.src)
    expect(object.contentUrl).toBe(picture.src)
    expect(object).toMatchObject({
      '@type': 'ImageObject',
      '@id': 'https://formy.example/x#form-preview',
      encodingFormat: 'image/webp',
      width: 780,
      height: 1560,
      caption: figure.caption,
      creator: { '@id': 'https://formy.example/#organization' },
      digitalSourceType: 'https://schema.org/ScreenCaptureDigitalSource',
    })
    expect(pageFigureImageObject(figure, { origin: 'https://formy.example' })!.url)
      .toBe(`https://formy.example${figure.files[3].src}`)
    expect(pageFigureSitemapSource(figure)).toBe(figure.files[3].src)
  })

  it('loads a page\'s images through publicAssetUrl wherever its JSON-LD names one by absoluteAsset', () => {
    // absoluteAsset names the URL publicAssetUrl gives (the asset CDN in
    // production); an <img> with a literal /img/ src loads the origin's copy
    // instead, and the markup would name a URL the page never loads.
    const clientRoot = resolve(__dirname, '../..')
    const vueFiles = (dir: string): string[] => readdirSync(resolve(clientRoot, dir), { withFileTypes: true })
      .flatMap((entry) => {
        if (entry.isDirectory()) return vueFiles(`${dir}/${entry.name}`)
        return entry.name.endsWith('.vue') ? [`${dir}/${entry.name}`] : []
      })
    const literalSources = [...vueFiles('pages'), ...vueFiles('components')].filter((file) => {
      const source = readFileSync(resolve(clientRoot, file), 'utf8')
      return source.includes('absoluteAsset(') && /<img\b[^>]*\ssrc="\/img\//.test(source)
    })
    expect(literalSources).toEqual([])
  })

  it('accepts a complete page image file and names every gap in a broken one', () => {
    expect(validatePageImageData(dataFor(path), { path })).toEqual([])
    const broken = dataFor(path)
    broken.figures[0].alt = ' '
    broken.figures[0].caption = ''
    broken.figures[0].files = broken.figures[0].files.filter(file => file.type !== 'image/webp')
    broken.card.src = pageCardFileName('/templates/other', HASH)
    const errors = validatePageImageData(broken, { path }).join('\n')
    expect(errors).toContain('no alt text')
    expect(errors).toContain('no caption')
    expect(errors).toContain('no image/webp file')
    expect(errors).toContain('belongs to another page')
  })

  it('takes WebP alone, or AVIF at every width the WebP has', () => {
    const webpOnly = dataFor(path)
    webpOnly.figures[0].files = webpOnly.figures[0].files.filter(file => file.type !== 'image/avif')
    expect(validatePageImageData(webpOnly, { path })).toEqual([])
    expect(pageFigurePicture(webpOnly.figures[0])?.sources).toEqual([])
    const partial = dataFor(path)
    partial.figures[0].files = partial.figures[0].files.filter(file => !(file.type === 'image/avif' && file.width === 780))
    expect(validatePageImageData(partial, { path }).join('\n')).toContain('its AVIF files are not at the widths of its WebP files')
  })

  it('keeps AVIF only where it is clearly smaller than WebP at every width', () => {
    const file = (format: string, width: number, bytes: number) => ({ format, width, bytes })
    expect(keepAvif([file('avif', 390, 60), file('webp', 390, 100), file('avif', 780, 80), file('webp', 780, 100)])).toBe(true)
    expect(keepAvif([file('avif', 390, 60), file('webp', 390, 100), file('avif', 780, 81), file('webp', 780, 100)])).toBe(false)
    expect(keepAvif([file('webp', 390, 100)])).toBe(false)
  })

  it('looks a card up by path and gives the head its size and type', () => {
    const lookup = createPageCardLookup({ [path]: [pageCardFileName(path, HASH), 'כרטיס'] })
    expect(lookup(`${path}/`)).toEqual({
      src: pageCardFileName(path, HASH),
      width: 1200,
      height: 630,
      type: 'image/jpeg',
      alt: 'כרטיס',
    })
    expect(lookup('/templates/none')).toBeNull()
    expect(createPageCardLookup({ [path]: ['/img/social-preview.jpg', 'x'] })(path)).toBeNull()
  })

  it('marks every image as Formy\'s in XMP, with its digital source type', () => {
    const xmp = pageImageXmp('screenCapture')
    expect(xmp).toContain('screenCapture')
    expect(xmp).toContain('Formy')
  })
})

describe('the image sitemap', () => {
  const path = '/templates/appointment-request'
  const figures = { [path]: [`/img/figures/templates/appointment-request-phone-780.${HASH}.webp`] }

  it('names the file at the URL the page loads it from', () => {
    expect(sitemapImageUrl(figures[path][0], { origin: 'https://formy.example', cdnURL: 'https://assets.example.test/br/' }))
      .toBe(`https://assets.example.test/br${figures[path][0]}`)
    expect(sitemapImageUrl(figures[path][0], { origin: 'https://formy.example/' }))
      .toBe(`https://formy.example${figures[path][0]}`)
    expect(sitemapImageUrl(figures[path][0], {})).toBeNull()
  })

  it('adds a page\'s figures once, to its first entry, and leaves other pages alone', () => {
    const urls = [
      { loc: `${path}/`, lastmod: '2026-11-01' },
      { loc: `https://formy.example${path}` },
      { loc: '/templates/other' },
    ]
    const result = attachSitemapImages(urls, figures, { origin: 'https://formy.example' })
    expect(result[0]).toEqual({
      loc: `${path}/`,
      lastmod: '2026-11-01',
      images: [{ loc: `https://formy.example${figures[path][0]}` }],
    })
    expect(result[1]).toBe(urls[1])
    expect(result[2]).toBe(urls[2])
  })
})

describe('preview directives in the robots meta', () => {
  it('lets an indexable page show a large image, any snippet and any video preview', () => {
    expect(robotsWithPreviewDirectives(null, { indexable: true })).toBe(PREVIEW_ROBOTS_DIRECTIVES.join(', '))
    expect(robotsWithPreviewDirectives('index, follow', { indexable: true }))
      .toBe(`index, follow, ${PREVIEW_ROBOTS_DIRECTIVES.join(', ')}`)
  })

  it('never adds them to a noindex page or a page that is not indexable', () => {
    expect(robotsIsNoindex('noindex, follow')).toBe(true)
    expect(robotsWithPreviewDirectives('noindex, follow', { indexable: true })).toBe('noindex, follow')
    expect(robotsWithPreviewDirectives('none', { indexable: true })).toBe('none')
    expect(robotsWithPreviewDirectives('index, follow', { indexable: false })).toBe('index, follow')
    expect(robotsWithPreviewDirectives(null, { indexable: false })).toBeNull()
  })

  it('keeps a page\'s own, stricter preview rules', () => {
    const robots = robotsWithPreviewDirectives('max-image-preview:standard, nosnippet', { indexable: true })
    expect(robots).toBe('max-image-preview:standard, nosnippet')
  })
})

describe('a template page\'s render hash', () => {
  const structure = {
    title: 'טופס בקשת תור',
    layout_rtl: true,
    properties: Array.from({ length: TEMPLATE_IMAGE_FIELDS + 2 }, (_, index) => ({ id: `f${index}`, name: `שדה ${index}`, type: 'text' })),
  }

  it('changes with what the first screen shows', () => {
    const renamed = structuredClone(structure)
    renamed.properties[0].name = 'שם מלא'
    expect(templateRenderHash(renamed)).not.toBe(templateRenderHash(structure))
    const rounded = { ...structure, border_radius: 'full' }
    expect(templateRenderHash(rounded)).not.toBe(templateRenderHash(structure))
  })

  it('ignores field ids and the fields past the first screen', () => {
    const reIded = structuredClone(structure)
    reIded.properties.forEach((property, index) => { property.id = `new-${index}` })
    reIded.properties[TEMPLATE_IMAGE_FIELDS].name = 'שדה רחוק'
    expect(templateRenderHash(reIded)).toBe(templateRenderHash(structure))
  })

  it('has no hash for a template without fields, and hashes a content file by what its images show', () => {
    expect(templateRenderHash({ title: 'x' })).toBeNull()
    const entry = { he: { name: 'תבנית לטופס בקשת תור', structure }, fallback: null }
    expect(templateContentInputs(entry)).toBe(templateContentInputs(structuredClone(entry)))
    expect(templateContentInputs({ ...entry, he: { ...entry.he, name: 'תבנית אחרת' } })).not.toBe(templateContentInputs(entry))
    expect(templateContentInputs(null)).toBeNull()
  })
})

describe('a template page\'s own images', () => {
  const form = { title: 'טופס בקשת תור', properties: [{ id: 'a', name: 'שם מלא', type: 'text' }] }
  const stored = (page: string | null, extra: Record<string, unknown> = {}) => ({
    schema: 1,
    path: '/templates/appointment',
    inputs: { content: 'c0ffee', page },
    card: { src: '/img/og/templates/appointment.0123456789ab.jpg', alt: 'כרטיס' },
    figures: [{ id: 'phone', alt: 'טופס', caption: 'טופס', files: [] }],
    ...extra,
  })
  const withStoredImages = (data: unknown) => {
    const states = new Map<string, ReturnType<typeof ref>>()
    vi.stubGlobal('useState', (key: string, initial: () => unknown) => {
      if (!states.has(key)) states.set(key, ref(initial()))
      return states.get(key)
    })
    vi.stubGlobal('usePageImages', () => Promise.resolve(ref(data)))
  }
  afterEach(() => vi.unstubAllGlobals())

  it('shows the figure and the card while they picture the form the page renders', async () => {
    withStoredImages(stored(templateRenderHash(form)))
    const { figure, showCard } = await useTemplatePageImages('/templates/appointment', ref(form))
    expect(figure.value?.id).toBe('phone')
    expect(showCard.value).toBe(true)
  })

  it('hides both when the form changed after the capture, or the page waits for a render', async () => {
    withStoredImages(stored('0000'))
    const changed = await useTemplatePageImages('/templates/appointment', ref(form))
    expect([changed.figure.value, changed.showCard.value]).toEqual([null, false])

    withStoredImages(stored(templateRenderHash(form), { pending: { reason: 'השדות השתנו' } }))
    const pending = await useTemplatePageImages('/templates/appointment', ref(form))
    expect([pending.figure.value, pending.showCard.value]).toEqual([null, false])

    withStoredImages(null)
    const none = await useTemplatePageImages('/templates/appointment', ref(form))
    expect([none.figure.value, none.showCard.value]).toEqual([null, false])
  })

  it('decides once, when the form arrives, and keeps it while a visitor tries the preview', async () => {
    withStoredImages(stored(templateRenderHash(form)))
    const current = ref<Record<string, unknown> | null>(null)
    const scope = effectScope()
    const images = await scope.run(() => useTemplatePageImages('/templates/appointment', current))!
    expect(images.figure.value).toBeNull()
    current.value = form
    await nextTick()
    expect(images.figure.value?.id).toBe('phone')
    current.value = { ...form, title: 'טופס אחר' }
    await nextTick()
    expect(images.showCard.value).toBe(true)
    scope.stop()
  })
})

describe('the live page payload', () => {
  const sha = '58153f2f7645e0e517bebf2047fa0f3dfdba2a96'
  // devalue's flat array, as Nuxt writes it into __NUXT_DATA__.
  const values = [
    { state: 1, config: 14 },
    ['ShallowReactive', 2],
    { 'vue-query': 3 },
    { queries: 4 },
    [5],
    { queryKey: 6, state: 10 },
    [7, 8, 9],
    'templates',
    'slug',
    'appointment-request',
    { data: 11, dataUpdatedAt: 19 },
    { name: 12, structure: 13 },
    'תבנית לטופס בקשת תור',
    { title: 12, description: -1 },
    { public: 15 },
    { featureFlags: 16 },
    { version: 17, self_hosted: 18 },
    sha,
    false,
    ['Date', '2026-11-08T10:00:00.000Z'],
  ]

  it('reads the template the page rendered and the commit it runs', () => {
    const payload = unflattenPayload(values)
    expect(findQueryData(payload, ['templates', 'slug', 'appointment-request'])).toEqual({
      name: 'תבנית לטופס בקשת תור',
      structure: { title: 'תבנית לטופס בקשת תור', description: undefined },
    })
    expect(findQueryData(payload, ['templates', 'slug', 'other'])).toBeNull()
    expect(findDeployedVersion(payload)).toBe(sha)
  })
})

describe('the words of a template page\'s images', () => {
  it('names a template the way people do', () => {
    expect(displayName('תבנית לטופס בקשת תור')).toBe('טופס בקשת תור')
    expect(displayName('תבנית לסקר שביעות רצון')).toBe('סקר שביעות רצון')
    expect(displayName('תבנית חוזה שכירות')).toBe('חוזה שכירות')
    expect(displayName('תבנית לוח זמנים')).toBe('לוח זמנים')
    expect(displayName('הצהרת בריאות לחוגים')).toBe('הצהרת בריאות לחוגים')
    expect(isGovernmentFormSlug('form-119')).toBe(true)
    expect(isGovernmentFormSlug('form-builder')).toBe(false)
  })

  it('writes text the way a screen reader should say it', () => {
    expect(speakableText('שם מוסר/ת הפרטים')).toBe('שם מוסר הפרטים')
    expect(speakableText('אזור / מחוז')).toBe('אזור או מחוז')
    expect(speakableText('ח.פ. / מספר עוסק')).toBe('ח.פ. או מספר עוסק')
    expect(speakableText('ת.ז. / ח"פ המשכיר')).toBe('ת.ז. או ח"פ המשכיר')
    expect(speakableText('מנה 1/2')).toBe('מנה 1/2')
    expect(speakableText('הערכת טרייד\u2060-אין\u200F')).toBe('הערכת טרייד-אין')
  })

  it('joins a Hebrew list with ו', () => {
    expect(hebrewList(['שם מלא'])).toBe('שם מלא')
    expect(hebrewList(['שם', 'טלפון', 'אימייל'])).toBe('שם, טלפון ואימייל')
    expect(hebrewList(['שם', 'LinkedIn'])).toBe('שם ו-LinkedIn')
    expect(hebrewList(['שם', '"מספר תיק"'])).toBe('שם ו"מספר תיק"')
    expect(hebrewList(['שם', 'צוות או קבוצה'])).toBe('שם, וצוות או קבוצה')
  })

  it('names up to four whole labels, the telling ones before name, email and phone', () => {
    const { picked, more } = altLabels(['שם פרטי', 'שם משפחה', 'מספר זהות', 'אימייל', 'טלפון נייד', 'סוג התואר או ההסמכה', 'שם המוסד האקדמי', 'תחום הלימודים'])
    expect(picked).toEqual(['מספר זהות', 'סוג התואר או ההסמכה', 'שם המוסד האקדמי'])
    expect(more).toBe(true)
    expect(altLabels(['שם מלא', 'אימייל', 'טלפון']).picked).toEqual(['שם מלא', 'אימייל', 'טלפון'])
    expect(altLabels(['שם מלא', 'אימייל', 'טלפון', 'הודעה']).picked).toEqual(['שם מלא', 'אימייל', 'הודעה'])
    expect(altLabels(['איך היה הביקור?', 'פריטים, כמויות ומחירים', 'התקבל מאת', 'ודרגו את מרכיבי הקורס', 'סכום', 'תאריך הפעולה:']).picked)
      .toEqual(['סכום', 'תאריך הפעולה'])
  })

  it('names labels that follow each other on the screen, passing over only name, email, phone, a bare date and notes', () => {
    // A label it cannot name ends the list: no "A, B, D" over a C.
    expect(altLabels(['מעמד העסק של הקבלן', 'שם הקבלן או שם החברה', 'מספר ת.ז., עוסק או ח.פ.', 'כתובת העסק'])).toMatchObject({
      picked: ['מעמד העסק של הקבלן', 'שם הקבלן או שם החברה'],
      more: true,
    })
    // So does one it has no room for, though a shorter one after it would fit.
    expect(altLabels(['יצרן ודגם הרכב', 'מספר רישוי', 'שנת ייצור', 'קילומטראז\' (קריאת מד המרחק)', 'שם הבודק']).picked)
      .toEqual(['יצרן ודגם הרכב', 'מספר רישוי', 'שנת ייצור'])
    // Before the list, a label it cannot name cuts off the names above it.
    expect(altLabels(['שם מלא', 'גן, קבוצה או כיתה', 'סכום', 'תאריך הפעולה']).picked).toEqual(['סכום', 'תאריך הפעולה'])
    // Name, email, phone, a bare date and notes inside the stretch fill a short list.
    expect(altLabels(['שם הסועד שעל שמו הבקשה', 'טלפון', 'אימייל', 'איך נוח שנחזור אליכם', 'התאריך המבוקש']).picked)
      .toEqual(['שם הסועד שעל שמו הבקשה', 'טלפון', 'אימייל'])
    // With no telling label to name, the stretch runs from the first filler (name, email, phone, a bare date or notes) to the next label of another kind.
    expect(altLabels(['אימייל', 'עד כמה אתם מרוצים?', 'הערות נוספות'])).toMatchObject({ picked: ['אימייל'], more: true })
  })

  it('takes a label that asks for a question, with or without a question mark', () => {
    expect(altLabels(['למה ממלאים את הטופס', 'מה התפקיד שלך?', 'סכום'])).toEqual({
      picked: ['סכום'],
      more: true,
      questions: ['למה ממלאים את הטופס', 'מה התפקיד שלך?'],
    })
    // "כמה" also means "a few".
    expect(altLabels(['כמה מילים עליך']).picked).toEqual(['כמה מילים עליך'])
    expect(altLabels(['מהנדס אחראי']).picked).toEqual(['מהנדס אחראי'])
    // A preposition before "מה" or "מי" asks too, but "על" before another word does not.
    expect(altLabels(['עבור מה החיוב', 'סכום החיוב בשקלים', 'עם מי לתאם'])).toEqual({
      picked: ['סכום החיוב בשקלים'],
      more: true,
      questions: ['עבור מה החיוב', 'עם מי לתאם'],
    })
    expect(altLabels(['למי לשלוח את הקבלה', 'ממה עשוי המוצר', 'סכום'])).toEqual({
      picked: ['סכום'],
      more: true,
      questions: ['למי לשלוח את הקבלה', 'ממה עשוי המוצר'],
    })
    expect(altLabels(['על המשתתף']).picked).toEqual(['על המשתתף'])
  })

  it('describes the figure by the form\'s title and the fields a visitor sees first', () => {
    const appointment = figureText({
      name: 'תבנית לטופס בקשת תור',
      title: 'טופס בקשת תור',
      labels: ['שם מלא', 'כתובת אימייל', 'מספר טלפון', 'תאריך ושעה מועדפים', 'סיבת הפנייה', 'פרטים נוספים'],
      fieldCount: 6,
    })
    expect(appointment).toEqual({
      alt: 'טופס בקשת תור, עם השדות שם מלא, תאריך ושעה מועדפים, סיבת הפנייה ועוד',
      caption: 'כך נראה "טופס בקשת תור" בטלפון, עוד לפני שתשנו בו משהו.',
    })
    expect(figureText({ name: 'x', title: 'הצהרת בריאות', labels: ['אלרגיות ידועות', 'תרופות קבועות'], fieldCount: 2, introShare: 0.5 })).toEqual({
      alt: 'הצהרת בריאות, עם טקסט פתיחה ואחריו השדות אלרגיות ידועות ותרופות קבועות',
      caption: 'כך נראה הטופס "הצהרת בריאות" בטלפון, עוד לפני שתשנו בו משהו.',
    })
    expect(figureText({ name: 'x', title: 'טופס הרשמה', labels: [], fieldCount: 0, multiPage: true })).toEqual({
      alt: 'טופס הרשמה. בתחילת הטופס יש רק טקסט, והשדות מופיעים בהמשך',
      caption: 'כך נראה בטלפון העמוד הראשון של "טופס הרשמה", עוד לפני שתשנו בו משהו.',
    })
  })

  it('names one field in the singular, and a question as a question', () => {
    expect(figureText({ name: 'x', title: 'הצהרת בריאות', labels: ['אלרגיות ידועות'], fieldCount: 1, introShare: 0.5 }).alt)
      .toBe('הצהרת בריאות, עם טקסט פתיחה ואחריו השדה אלרגיות ידועות')
    expect(figureText({ name: 'x', title: 'בקשת החזר', labels: ['סכום', 'למה?'], fieldCount: 2 }).alt)
      .toBe('בקשת החזר, עם השדות סכום ועוד')
    expect(figureText({ name: 'שאלון הכנה לטופס 5329', title: 'שאלון הכנה לטופס 5329', labels: ['למה ממלאים את הטופס'], introShare: 0.13, fieldCount: 1, multiPage: true, government: true }))
      .toEqual({
        alt: 'שאלון הכנה לטופס 5329, עם טקסט פתיחה ואחריו השאלה "למה ממלאים את הטופס"',
        caption: 'כך נראה בטלפון העמוד הראשון בתבנית "שאלון הכנה לטופס 5329" של Formy, עוד לפני שתשנו בה משהו.',
      })
    expect(figureText({ name: 'x', title: 'סקר קצר', labels: ['איך שמעתם עלינו?'], fieldCount: 1 }).alt)
      .toBe('סקר קצר. בראש הטופס השאלה "איך שמעתם עלינו?"')
  })

  it('says when an opening text comes before the question', () => {
    expect(figureText({
      name: 'שאלון הכנה לטופס 6101 (דין וחשבון רב שנתי)',
      title: null,
      formTitle: 'שאלון הכנה לטופס 6101',
      labels: ['מה צריך לעשות בביטוח הלאומי?'],
      introShare: 0.19,
      fieldCount: 1,
      multiPage: true,
      government: true,
    })).toEqual({
      alt: 'שאלון הכנה לטופס 6101, עם טקסט פתיחה ואחריו השאלה "מה צריך לעשות בביטוח הלאומי?"',
      caption: 'כך נראה בטלפון העמוד הראשון בתבנית "שאלון הכנה לטופס 6101" של Formy, עוד לפני שתשנו בה משהו.',
    })
  })

  it('quotes a title in the caption only when it holds no quotes of its own', () => {
    expect(figureText({ name: 'x', title: 'עדכון פרטי ח"פ', labels: ['שם החברה'], fieldCount: 1 }).caption)
      .toBe('כך נראה הטופס עדכון פרטי ח"פ בטלפון, עוד לפני שתשנו בו משהו.')
  })

  it('never calls the form by a placeholder, a question or a heading below its fields', () => {
    const firearms = figureText({
      name: 'הצהרת בריאות לרישיון נשק: מסמכים לפני הכשרה במטווח',
      title: 'הצהרת בריאות ומסמכים לפני הכשרה ב[שם המטווח]',
      formTitle: 'הצהרת בריאות ומסמכים לפני הכשרה ב[שם המטווח]',
      labels: ['שם מלא', 'מספר תעודת זהות'],
      fieldCount: 2,
    })
    expect(firearms.alt).toBe('הצהרת בריאות לרישיון נשק: מסמכים לפני הכשרה במטווח, עם השדות שם מלא ומספר תעודת זהות. בכותרת יש מקום לשם המטווח')
    // "[להשלמה: ...]" names what goes there after its colon.
    expect(figureText({ name: 'הסכם בין שני צדדים', title: '[להשלמה: שם ההסכם, למשל "הסכם לאירוח ערב השקה"]', formTitle: 'הסכם בין שני צדדים', labels: ['תאריך ההסכם'], fieldCount: 1 }).alt)
      .toBe('הסכם בין שני צדדים, עם השדה תאריך ההסכם. בכותרת יש מקום לשם ההסכם, למשל "הסכם לאירוח ערב השקה"')
    expect(figureText({ name: 'סקר שביעות רצון מטופלים', title: 'איך היה הביקור?:', labels: ['באופן כללי, איך היה הביקור?'], introShare: 0.36, fieldCount: 1 }).alt)
      .toBe('סקר שביעות רצון מטופלים, עם טקסט פתיחה ואחריו השאלה "באופן כללי, איך היה הביקור?"')
    expect(figureText({ name: 'תבנית לטופס השכרת ציוד', title: 'הצדדים להשכרה', titleBelowField: true, formTitle: 'טופס השכרת ציוד לאירועים', labels: ['מזהה ההשכרה'], fieldCount: 1 }).alt)
      .toBe('טופס השכרת ציוד לאירועים, עם השדה מזהה ההשכרה')
    expect(figureText({ name: 'סקר שירות', title: 'מה דעתך על השירות', formTitle: 'סקר שירות', labels: ['ציון'], fieldCount: 1 }).alt)
      .toBe('סקר שירות, עם השדה ציון')
  })

  it('calls the form by its own title, not by the heading of its first section', () => {
    const workLog = figureText({
      name: 'תבנית לטופס יומן עבודה דיגיטלי',
      title: 'פרטי יום העבודה',
      formTitle: 'טופס יומן עבודה',
      labels: ['תאריך', 'שם העובד או הצוות', 'שעת התחלה', 'שעת סיום'],
      fieldCount: 4,
    })
    expect(workLog.alt).toMatch(/^טופס יומן עבודה, עם השדות /)
    expect(workLog.caption).toBe('כך נראה "טופס יומן עבודה" בטלפון, עוד לפני שתשנו בו משהו.')
    // A title of its own in another language leaves the screen's.
    expect(figureText({ name: 'x', title: 'טופס תרומה', formTitle: 'Donation form', labels: ['סכום'], fieldCount: 1 }).alt)
      .toBe('טופס תרומה, עם השדה סכום')
  })

  it('says a government form\'s figure is Formy\'s template for the form', () => {
    expect(figureText({ name: 'טופס 119', title: 'בקשת נקודות זיכוי על לימודים', labels: ['מספר זהות'], fieldCount: 1, government: true }).caption)
      .toBe('כך נראית בטלפון התבנית "בקשת נקודות זיכוי על לימודים" של Formy, עוד לפני שתשנו בה משהו.')
  })

  it('puts a government form\'s number in the kicker, and ends the card\'s alt with what it shows', () => {
    expect(cardText({ name: 'טופס 119 - נקודות זיכוי על תואר ולימודי מקצוע', government: true, withShot: true })).toEqual({
      kicker: 'טופס 119',
      headline: 'נקודות זיכוי על תואר ולימודי מקצוע',
      alt: 'טופס 119 - נקודות זיכוי על תואר ולימודי מקצוע. תבנית ב-Formy, עם צילום מסך שלה בטלפון.',
    })
    expect(cardText({ name: 'טופס 116 ותיאום מס 2026', government: true, withShot: false }))
      .toEqual({ kicker: 'טפסים ממשלתיים', headline: 'טופס 116 ותיאום מס 2026', alt: 'טופס 116 ותיאום מס 2026. תבנית ב-Formy.' })
    expect(cardText({ name: 'תבנית לטופס בקשת תור', government: false, withShot: true }).kicker).toBe('תבנית טופס')
    expect(cardText({ name: 'הצהרת בריאות לרישיון נשק: מסמכים לפני הכשרה במטווח', government: false, withShot: true }).alt)
      .toBe('הצהרת בריאות לרישיון נשק: מסמכים לפני הכשרה במטווח. תבנית ב-Formy, עם צילום מסך של הטופס בטלפון.')
    expect(cardText({ name: 'מה דעתך?', government: false, withShot: false }).alt).toBe('מה דעתך? תבנית ב-Formy.')
  })

  it('makes every word from the facts a render keeps, so they can be written again without a browser', () => {
    const capture = { title: 'טופס בקשת תור', formTitle: 'טופס בקשת תור', labels: ['שם מלא', 'סיבת הפנייה'], titleBelowField: false, introShare: 0, fieldCount: 2, multiPage: false, png: Buffer.from('x'), hash: HASH }
    const facts = wordFacts({ name: 'תבנית לטופס בקשת תור', government: false, withShot: true, capture })
    expect(JSON.parse(JSON.stringify(facts))).toEqual(facts)
    expect(facts.form).not.toHaveProperty('png')
    expect(pageWords(facts)).toEqual({
      card: cardText({ name: 'תבנית לטופס בקשת תור', government: false, withShot: true }),
      figures: { phone: figureText({ ...capture, name: 'תבנית לטופס בקשת תור' }) },
    })
    expect(pageWords(wordFacts({ name: 'Lead form', government: false, withShot: false, capture })).figures).toEqual({})
  })
})

describe('words written again from facts', () => {
  const path = '/templates/appointment-request'
  const facts = wordFacts({
    name: 'תבנית לטופס בקשת תור',
    government: false,
    withShot: true,
    capture: { title: 'טופס בקשת תור', formTitle: null, labels: ['סיבת הפנייה'], titleBelowField: false, introShare: 0, fieldCount: 1, multiPage: false },
  })
  const words = pageWords(facts)
  const current = { ...dataFor(path), card: { ...dataFor(path).card, alt: words.card.alt }, figures: [{ ...figureFor(path), ...words.figures.phone }] }

  it('change only the alt text and captions, and nothing when they are current', () => {
    const stale = dataFor(path)
    expect(rewordedData(stale, words)).toEqual(current)
    expect(rewordedData(current, words)).toBeNull()
  })

  it('fail the check while the data, or the card image, says older words', () => {
    const records = [{ path, file: `${path}.json`, data: dataFor(path) }]
    const pages = { templates: () => [{ path, content: HASH }] }
    const drawn = { kicker: words.card.kicker, headline: words.card.headline }
    const errorsFor = (data: object, known: object[]) => checkPageImages({ records: [{ ...records[0], data }], facts: known, familyPages: pages }).errors.join('\n')
    expect(errorsFor(dataFor(path), [{ path, file: 'f', data: { facts, drawn } }])).toContain('alt text or captions are older')
    expect(errorsFor(current, [{ path, file: 'f', data: { facts, drawn } }])).not.toContain('older')
    expect(errorsFor(current, [{ path, file: 'f', data: { facts, drawn: { ...drawn, headline: 'אחר' } } }])).toContain('its card shows older words')
    expect(errorsFor(current, [])).toContain('no facts file')
    expect(checkPageImages({ records: [], facts: [{ path, file: 'f', data: { facts, drawn } }], familyPages: pages }).errors.join('\n'))
      .toContain('has no page images; delete the file')
  })

  const known = [{ path, file: 'f', data: { facts, drawn: { kicker: words.card.kicker, headline: words.card.headline } } }]
  const checkWith = (records: object[], pages: object[], cards: object[] = []) => {
    const { errors, warnings } = checkPageImages({ records, facts: known, familyPages: { templates: () => pages, help: () => cards } })
    return { errors: errors.join('\n'), warnings: warnings.join('\n') }
  }
  const record = { path, file: `${path}.json`, data: current }

  it('fail on an indexable page with no images of its own, until it waits for its render with a reason', () => {
    const newTemplate = '/templates/new-template'
    const newArticle = { path: '/help/new-article', kind: 'card', content: null, missing: 'no entry in data/seo/page-image-cards/' }
    const added = checkWith([record], [{ path, content: HASH }, { path: newTemplate, content: HASH }], [newArticle])
    expect(added.errors).toContain(`${newTemplate}: no page images of its own; run \`npm run seo:images:render -- --only ${newTemplate}\` once the page is live; until then, \`npm run seo:images:defer -- --only ${newTemplate} --reason "..."\` lets it wait`)
    expect(added.errors).toContain('/help/new-article: no card of its own (no entry in data/seo/page-image-cards/); add the entry and run')
    expect(added.warnings).not.toContain(newTemplate)
    expect(added.warnings).not.toContain('/help/new-article')

    // What seo:images:defer writes: no images, and the reason.
    const waiting = (page: string) => ({
      path: page,
      file: `${page}.json`,
      data: { schema: 1, path: page, inputs: { content: null, page: null }, figures: [], pending: { reason: 'not live yet' } },
    })
    const deferred = checkWith([record, waiting(newTemplate), waiting('/help/new-article')], [{ path, content: HASH }, { path: newTemplate, content: HASH }], [newArticle])
    expect(deferred.errors).not.toContain(newTemplate)
    expect(deferred.errors).not.toContain('/help/new-article')
    expect(deferred.warnings).toContain(`${newTemplate}: images hidden until they are rendered again (not live yet)`)
    expect(deferred.warnings).toContain('/help/new-article: images hidden until they are rendered again (not live yet)')
  })

  it('warn, and never fail, when a change made elsewhere leaves a page\'s images behind', () => {
    const changed = checkWith([record], [{ path, content: OTHER_HASH }])
    expect(changed.warnings).toContain(`${path}: its images show an older version of the page`)
    expect(changed.errors).not.toContain('older version')

    const retired = checkWith([record], [])
    expect(retired.warnings).toContain(`${path} is no longer an indexable page`)
    expect(retired.errors).not.toContain('indexable')
    // Its files are still checked: these test files are not on disk.
    expect(retired.errors).toContain(`${current.card.src} is missing`)
  })
})

describe('the render\'s options', () => {
  it('trusts the commit a payload reports, unless told which commit a local client runs', () => {
    expect(parseRenderArgs([]).siteVersion).toBeNull()
    expect(parseRenderArgs(['--base-url', 'http://localhost:3000/', '--site-version', 'abc1234'])).toMatchObject({
      baseUrl: 'http://localhost:3000',
      siteVersion: 'abc1234',
    })
    expect(() => parseRenderArgs(['--site-version'])).toThrow(/needs a value/)
  })

  it('draws with the renderer the check holds every record to', () => {
    expect(parseRenderArgs([]).renderer).toBe(rendererVersion())
    expect(rendererVersion()).toMatch(/^[0-9a-f]{12}$/)
  })
})

describe('the renderer version', () => {
  const path = '/templates/appointment-request'
  const pages = { templates: () => [{ path, content: HASH }] }
  const errorsWith = (inputs: object, extra: object = {}) => checkPageImages({
    records: [{ path, file: `${path}.json`, data: { ...dataFor(path), inputs, ...extra } }],
    facts: [],
    familyPages: pages,
    renderer: 'c0ffeec0ffee',
  }).errors.join('\n')

  it('fails the check on images an older renderer drew, and on none the current one drew', () => {
    expect(errorsWith({ content: HASH, page: OTHER_HASH })).toContain('1 pages show images drawn by an older renderer (/templates/appointment-request)')
    expect(errorsWith({ content: HASH, page: OTHER_HASH, renderer: 'a1a1a1a1a1a1' })).toContain('drawn by an older renderer')
    expect(errorsWith({ content: HASH, page: OTHER_HASH, renderer: 'c0ffeec0ffee' })).not.toContain('older renderer')
    // Hidden images wait for their render anyway.
    expect(errorsWith({ content: null, page: null }, { pending: { reason: 'r' } })).not.toContain('older renderer')
  })

  it('draws a hero again when hero.mjs changes, unless its page is drawn again for a change of its own', () => {
    const solution = '/solutions/forms-for-clinics'
    const errorsOf = (inputs: object, content = HASH) => checkPageImages({
      records: [{ path: solution, file: `${solution}.json`, data: { ...dataFor(solution), inputs } }],
      facts: [],
      familyPages: { solutions: () => [{ path: solution, kind: 'card', content, entry: { hero: { phones: ['/templates/a', '/templates/b'] } } }] },
      renderer: 'c0ffeec0ffee',
      heroRenderer: 'beefbeefbeef',
    }).errors.join('\n')
    expect(errorsOf({ content: HASH, renderer: 'c0ffeec0ffee', hero: 'beefbeefbeef' })).not.toContain('older renderer')
    expect(errorsOf({ content: HASH, renderer: 'c0ffeec0ffee', hero: 'a1a1a1a1a1a1' })).toContain('1 pages show images drawn by an older renderer (/solutions/forms-for-clinics)')
    expect(errorsOf({ content: HASH, renderer: 'c0ffeec0ffee' })).toContain('drawn by an older renderer')
    // A page that changed waits for its render, and its hero is hidden till then.
    expect(errorsOf({ content: OTHER_HASH, renderer: 'c0ffeec0ffee', hero: 'a1a1a1a1a1a1' })).not.toContain('older renderer')
  })

  it('holds the repository\'s records to the current renderer, and records passed in to none unless asked', () => {
    expect(checkPageImages({ records: [{ path, file: `${path}.json`, data: dataFor(path) }], facts: [], familyPages: pages }).errors.join('\n'))
      .not.toContain('older renderer')
  })

  it('draws a card with phones again when fan.mjs changes, and no other card', () => {
    const hub = '/templates/industries/retail_forms'
    const errorsOf = (inputs: object, visual: object) => checkPageImages({
      records: [{ path: hub, file: `${hub}.json`, data: { ...dataFor(hub), inputs } }],
      facts: [],
      familyPages: { templates: () => [{ path: hub, kind: 'card', content: HASH, entry: { visual } }] },
      renderer: 'c0ffeec0ffee',
      fanRenderer: 'f00df00df00d',
    }).errors.join('\n')
    const phones = { phones: ['/templates/a', '/templates/b'] }
    expect(errorsOf({ content: HASH, renderer: 'c0ffeec0ffee', fan: 'f00df00df00d' }, phones)).not.toContain('older renderer')
    expect(errorsOf({ content: HASH, renderer: 'c0ffeec0ffee', fan: 'a1a1a1a1a1a1' }, phones)).toContain('1 pages show images drawn by an older renderer (/templates/industries/retail_forms)')
    expect(errorsOf({ content: HASH, renderer: 'c0ffeec0ffee' }, phones)).toContain('drawn by an older renderer')
    // A card with one phone, or none, keeps no fan version.
    expect(errorsOf({ content: HASH, renderer: 'c0ffeec0ffee' }, { phone: '/templates/a' })).not.toContain('older renderer')
  })
})

describe('the phones on a card', () => {
  // A template's phone capture (780×1688) scaled to each screen's width.
  const heights = (count: number) => fanScreenWidths(count).map(width => Math.round(1688 * width / 780))

  it('ends a phone with its capture, so no phone shows an empty screen', () => {
    for (const count of [2, 3]) {
      const phones = fanPhones(heights(count))
      for (const [index, phone] of phones.entries()) {
        const capture = heights(count)[index]
        if (phone.radius === '28px') {
          // It ends on the card: as tall as its capture and its edge, its corners round, well above the bottom edge.
          expect(phone.height).toBe(capture + 2)
          expect(PAGE_CARD_SIZE.height - phone.top - phone.height).toBeGreaterThanOrEqual(24)
          expect(phone.shown).toBe(capture)
        } else {
          // It runs off the bottom edge, and its capture reaches that edge.
          expect(phone.radius).toBe('28px 28px 0 0')
          expect(phone.top + 1 + capture).toBeGreaterThanOrEqual(PAGE_CARD_SIZE.height)
          expect(phone.shown).toBe(PAGE_CARD_SIZE.height - phone.top - 1)
        }
      }
    }
    // In a cascade the front phone, nearest the reader, runs off the card;
    // of two side by side, the lower one does.
    expect(fanPhones(heights(3)).map(phone => phone.radius)).toEqual(['28px 28px 0 0', '28px', '28px'])
    expect(fanPhones(heights(2)).map(phone => phone.radius)).toEqual(['28px', '28px 28px 0 0'])
  })

  it('fails a phone that would end a hair above the bottom edge, and a card of one or four phones', () => {
    // The back phone of three stands 40 px from the top: a capture 570 px tall ends 18 px above the edge.
    expect(() => fanPhones([515, 483, 570])).toThrow('phone 3 of 3 ends 18 px above the card\'s bottom edge')
    expect(() => fanPhones([515, 483, 589])).not.toThrow()
    expect(() => fanPhones([515])).toThrow('two or three phones')
    expect(() => fanScreenWidths(4)).toThrow('two or three phones')
  })

  it('draws each capture at its own pixels, inside a phone its size', () => {
    const html = fanMarkup({ images: ['data:image/png;base64,a', 'data:image/png;base64,b', 'data:image/png;base64,c'], heights: heights(3) })
    const images = [...html.matchAll(/<img alt="" width="(\d+)" height="(\d+)"/g)].map(match => [Number(match[1]), Number(match[2])])
    expect(images).toEqual(fanScreenWidths(3).map((width, index) => [width, heights(3)[index]]))
    expect(fanCss(630)).toContain('.fan .device img { display: block; }')
    // Each phone rounds its own corners: the lower ones only where it ends on the card.
    expect(fanCss(630)).not.toContain('border-radius')
    expect([...html.matchAll(/border-radius:([^;]+);/g)].map(match => match[1])).toEqual(['28px 28px 0 0', '28px', '28px'])
  })
})

describe('the hero drawing', () => {
  it('scales each capture to the width of its screen, so the browser draws it pixel for pixel', () => {
    expect(heroScreenWidths(3)).toEqual([380, 380, 380])
    expect(heroScreenWidths(2)).toEqual([440, 440])
    expect(() => heroScreenWidths(4)).toThrow('two or three phones')
    for (const count of [2, 3]) {
      const html = heroHtml({ images: Array.from({ length: count }, (_, index) => `data:image/png;base64,${index}`) })
      const devices = [...html.matchAll(/class="device" style="[^"]*width:(\d+)px/g)].map(match => Number(match[1]))
      const bezel = Number(html.match(/padding: (\d+)px \1px 0;/)?.[1])
      expect(devices.map(width => width - 2 * bezel)).toEqual(heroScreenWidths(count))
      // The bezel sits inside each device's width, so its image is the screen's width.
      expect(html).toContain('* { box-sizing: border-box;')
      expect(html).toContain('.device img { display: block; width: 100%; height: auto; }')
      // The captures come with their corners cut round, so nothing clips them.
      expect(html).not.toMatch(/\.device[^{]*\{[^}]*overflow/)
    }
  })

  it('finds where the form on a screen ends, above the bare ground of its page', () => {
    // Each screen shows from its top down to the hero's bottom edge.
    expect(heroScreenHeights(3)).toEqual([598, 706, 814])
    expect(heroScreenHeights(2)).toEqual([676, 814])
    // A screen four pixels wide: a form's card between the page's margins,
    // a row with a label on it, the card again, then the page's bare ground.
    const gray = Uint8Array.from([
      249, 255, 255, 249,
      249, 120, 255, 249,
      249, 255, 255, 249,
      249, 249, 249, 249,
      249, 249, 249, 249,
    ])
    const spreads = rowSpreads(gray, 4)
    expect(spreads).toHaveLength(5)
    expect(spreads[0]).toBeCloseTo(3)
    expect(spreads[1]).toBeGreaterThan(spreads[0])
    expect(spreads.slice(3)).toEqual([0, 0])
    expect(formEnd(spreads)).toBe(3)
    // Only the part of the screen the hero shows counts.
    expect(formEnd(spreads.slice(0, 2))).toBe(2)
    expect(formEnd([0, 0])).toBe(0)
    // The faintest row of a form still counts as form; a hint of noise does not.
    expect(formEnd([0.16, 0.04])).toBe(1)
  })
})

describe('the generated image maps', () => {
  const path = '/templates/appointment-request'
  const records = [
    { path, file: 'x', data: dataFor(path) },
    { path: '/templates/later', file: 'y', data: { ...dataFor('/templates/later'), pending: { reason: 'not live yet' } } },
  ]

  it('lists the cards and figures of live pages only', () => {
    expect(cardEntries(records)).toEqual([[path, [records[0].data.card.src, records[0].data.card.alt]]])
    expect(figureEntries(records)).toEqual([[path, [records[0].data.figures[0].files[3].src]]])
    expect(imageMapSource(records)).toContain('export const PAGE_CARDS = Object.freeze({')
    expect(imageMapSource([])).toContain('export const PAGE_FIGURE_IMAGES = Object.freeze({})')
  })
})

describe('a page\'s hero', () => {
  const path = '/solutions/forms-for-clinics'
  const heroFor = (height = 900) => ({
    id: PAGE_HERO_FIGURE_ID,
    alt: 'שתי תבניות של Formy בטלפון: "טופס קליטת מטופל" ו"הצהרת בריאות"',
    caption: 'כך נראות בטלפון התבניות האלה, עוד לפני שתשנו בהן משהו.',
    width: 1200,
    height,
    sourceType: 'composite',
    files: [800, 1200].flatMap(width => (['avif', 'webp'] as const).map(format => ({
      src: pageFigureFileName(path, PAGE_HERO_FIGURE_ID, width, format === 'avif' ? HASH : OTHER_HASH, format),
      type: PAGE_FIGURE_TYPES[format],
      width,
      height: Math.round(width * height / 1200),
      bytes: 1000,
    }))),
  })
  const withHero = (hero: object, extra: object = {}) => ({ ...dataFor(path), figures: [hero], ...extra })

  it('fills a 4:3 frame', () => {
    expect(validatePageImageData(withHero(heroFor()), { path })).toEqual([])
    expect(validatePageImageData(withHero(heroFor(1000)), { path }).join('\n')).toContain('a hero fills a 4:3 frame')
  })

  it('reaches its page whole, with its words, and not while the page waits for a render or the build finds it older', () => {
    const records = [
      { path, file: 'x', data: withHero(heroFor()) },
      { path: '/solutions/later', file: 'y', data: withHero(heroFor(), { pending: { reason: 'not live yet' } }) },
      { path: '/templates/appointment-request', file: 'z', data: dataFor('/templates/appointment-request') },
    ]
    expect(heroEntries(records)).toEqual([[path, records[0].data.figures[0]]])
    expect(heroMapSource(records)).toContain('export const PAGE_HEROES = Object.freeze({')
    expect(heroMapSource([])).toContain('export const PAGE_HEROES = Object.freeze({})')
    const heroes = Object.fromEntries(heroEntries(records))
    expect(pageHeroFigure(heroes, `${path}/`, [])).toBe(records[0].data.figures[0])
    expect(pageHeroFigure(heroes, path, ['/solutions/other'])).toBe(records[0].data.figures[0])
    expect(pageHeroFigure(heroes, path, [path])).toBeNull()
    expect(pageHeroFigure(heroes, '/solutions/later', [])).toBeNull()
  })
})

describe('a replaced card', () => {
  const path = '/templates/appointment-request'
  const before = dataFor(path)
  const next = { ...before.card, src: pageCardFileName(path, OTHER_HASH), bytes: 2000 }

  it('stays on the site for 180 days after the page gets a new one', () => {
    const card = retainCards(before, next, '2026-11-08')
    expect(card.src).toBe(next.src)
    expect(card.previous).toEqual([{ src: before.card.src, bytes: 1000, until: '2027-05-07' }])
    expect(referencedFiles({ card }).map(file => file.src)).toEqual([next.src, before.card.src])
    expect(validatePageImageData({ ...before, card }, { path })).toEqual([])
  })

  it('goes once its last day has passed, and is not kept when the page gets the same card back', () => {
    const kept = { card: { ...next, previous: [{ src: before.card.src, bytes: 1000, until: '2027-05-07' }] } }
    expect(retainCards(kept, next, '2027-05-07').previous).toHaveLength(1)
    expect(retainCards(kept, next, '2027-05-08')).toEqual(next)
    expect(retainCards(kept, { ...before.card }, '2026-12-01')).toEqual({
      ...before.card,
      previous: [{ src: next.src, bytes: 2000, until: '2027-05-30' }],
    })
    expect(retainCards(before, before.card, '2026-12-01')).toEqual(before.card)
  })

  it('is not kept when it never shipped, since no one can have shared it', () => {
    const published = (src: string) => src !== before.card.src
    expect(retainCards(before, next, '2026-11-08', { published })).toEqual(next)
    const shipped = { src: pageCardFileName(path, 'fedcba987654'), bytes: 1000, until: '2027-05-07' }
    const kept = { card: { ...next, previous: [shipped] } }
    expect(retainCards(kept, { ...before.card }, '2026-12-01', { published: () => false }).previous).toEqual([shipped])
  })

  it('must be one of the page\'s own cards', () => {
    const card = { ...before.card, previous: [{ src: pageCardFileName('/templates/other', HASH), bytes: 1000 }] }
    const errors = validatePageImageData({ ...before, card }, { path }).join('\n')
    expect(errors).toContain('is not one of this page\'s cards')
    expect(errors).toContain('has no last day')
  })
})

// Rollup names a lazy chunk after its file, and Nuxt's build cache hands the
// Vue build to the isolated Nitro phase in a ustar archive whose names stop at
// 100 bytes (PAGE_IMAGE_RECORD_FILE in lib/seo/page-images.js).
describe('the page records\' chunks', () => {
  const longSlug = 'teacher-professional-development-workshop-registration-form-template'
  const recordFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? recordFiles(join(dir, entry.name)) : [join(dir, entry.name)])

  it('keeps each page\'s record in one file name, in a directory named after the page', () => {
    expect(pageImageRecordFile('/')).toBe('index/record.json')
    expect(pageImageRecordFile(`/templates/${longSlug}/`)).toBe(`templates/${longSlug}/record.json`)
    expect(pageImageKeyFromRecordFile(`templates/${longSlug}/record.json`)).toBe(`templates/${longSlug}`)
    expect(pageImageKeyFromRecordFile(`templates\\${longSlug}\\record.json`)).toBe(`templates/${longSlug}`)
    expect(pageImageKeyFromRecordFile(`templates/${longSlug}.json`)).toBeNull()
    expect(pageImageKeyFromRecordFile('record.json')).toBeNull()
    expect(dataFileFor(`/templates/${longSlug}`)).toBe(join(DATA_DIR, 'templates', longSlug, 'record.json'))
  })

  it('finds no other file among the records', () => {
    const files = recordFiles(DATA_DIR).map(file => relative(DATA_DIR, file).split(sep).join('/'))
    expect(files.filter(file => pageImageKeyFromRecordFile(file) === null)).toEqual([])
    expect(readPageImageData().map(({ file }) => file).sort()).toEqual(recordFiles(DATA_DIR).sort())
  })

  it('loads a page\'s own record by its path', async () => {
    const { hasPageImages, loadPageImages } = await import('../../lib/seo/page-image-registry.js')
    // The longest slug's template is noindexed since 2026-11-26 and has no record; the next longest has one.
    const path = '/templates/product-feedback-feature-evaluation-survey-template'
    expect(hasPageImages(`/templates/${longSlug}`)).toBe(false)
    expect(hasPageImages(path)).toBe(true)
    expect(hasPageImages(`${path}/`)).toBe(true)
    expect(hasPageImages('/templates/no-such-template')).toBe(false)
    expect(await loadPageImages(path)).toEqual(JSON.parse(readFileSync(dataFileFor(path), 'utf8')))
    expect(await loadPageImages('/templates/no-such-template')).toBeNull()
  })

  it('loads only record files, so every chunk is named after the record file', () => {
    const registry = readFileSync(new URL('../../lib/seo/page-image-registry.js', import.meta.url), 'utf8')
    const globs = [...registry.matchAll(/import\.meta\.glob\(\s*(['"`])([^'"`]+)\1/g)].map(match => match[2])
    expect(globs).toEqual([`../../data/seo/page-images/**/${PAGE_IMAGE_RECORD_FILE}`])
  })

  it('keeps the longest server path of every record chunk within a ustar name', () => {
    const tooLong = recordFiles(DATA_DIR)
      .map(file => `dist/server/_nuxt/${basename(file, extname(file))}-CQrr_KIo.js.map.json`)
      .filter(path => Buffer.byteLength(path) > 100)
    expect(tooLong).toEqual([])
  })
})

describe('images older than their page', () => {
  const record = (path: string, extra: object = {}) => ({ path, file: `${path}.json`, data: { path, inputs: { content: HASH }, figures: [{ id: 'cover' }], ...extra } })
  const page = (path: string, extra: object = {}) => ({ path, kind: 'card', content: HASH, ...extra })

  it('are the figures of a page that changed, went or lost its entry, and never a template\'s', () => {
    const records = [
      record('/blog/current'),
      record('/blog/changed'),
      record('/blog/gone'),
      record('/blog/no-entry'),
      record('/blog/waiting', { pending: { reason: 'the form changes on Sunday' } }),
      record('/blog/card-only', { figures: [] }),
      record('/templates/appointment-request'),
      record('/templates/retired-template'),
    ]
    const pages = [
      page('/blog/current'),
      page('/blog/changed', { content: OTHER_HASH }),
      page('/blog/no-entry', { content: null, missing: 'no entry in data/seo/page-image-cards/' }),
      page('/blog/waiting', { content: OTHER_HASH }),
      page('/blog/card-only', { content: OTHER_HASH }),
      page('/templates/appointment-request', { kind: 'template', content: OTHER_HASH }),
    ]
    expect(stalePageFigures({ records, facts: [], pages })).toEqual(['/blog/changed', '/blog/gone', '/blog/no-entry'])
  })

  it('leave the page, which keeps its card', () => {
    const data = { card: { src: 'card' }, figures: [{ id: 'cover' }] }
    expect(withoutStaleFigures(data, '/blog/changed/', ['/blog/changed'])).toEqual({ card: { src: 'card' }, figures: [] })
    expect(withoutStaleFigures(data, '/blog/current', ['/blog/changed'])).toBe(data)
    expect(withoutStaleFigures(data, '/blog/changed', undefined)).toBe(data)
    expect(withoutStaleFigures(null, '/blog/changed', ['/blog/changed'])).toBeNull()
  })
})

// The width and height in a JPEG's start-of-frame segment.
function jpegSize(bytes: Buffer) {
  let offset = 2
  while (offset + 9 < bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1]
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { width: bytes.readUInt16BE(offset + 7), height: bytes.readUInt16BE(offset + 5) }
    }
    offset += 2 + bytes.readUInt16BE(offset + 2)
  }
  return null
}

describe('a video poster\'s share preview', () => {
  const watchPage = readFileSync(resolve(__dirname, '../../pages/videos/[slug].vue'), 'utf8')

  it('describes the poster of its own recording, and otherwise says the title', () => {
    const entry = { posterAlt: { version: 'aaaaaaaa', text: 'תיאור הפריים' } }
    expect(posterAltFor(entry, 'aaaaaaaa')).toBe('תיאור הפריים')
    expect(posterAltFor(entry, 'bbbbbbbb')).toBeNull()
    expect(posterAltFor({}, 'aaaaaaaa')).toBeNull()
    expect(watchPage).toContain('ogImageAlt: video.posterAlt || video.title')
  })

  it('declares the poster\'s real size', () => {
    expect(watchPage).toMatch(/ogImageWidth: 1280,\s*ogImageHeight: 720,/)
    for (const video of howToVideos) {
      const poster = readFileSync(resolve(__dirname, '../../public', video.poster.slice(1)))
      expect(jpegSize(poster), video.poster).toEqual({ width: 1280, height: 720 })
    }
  })

  it('writes each description plainly, about the frame rather than the clip', () => {
    for (const { slug, title, posterAlt } of howToVideoCatalog) {
      if (!posterAlt) continue
      expect(posterAlt.version, slug).toMatch(/^[0-9a-f]{8}$/)
      expect(posterAlt.text, slug).not.toBe(title)
      expect(posterAlt.text.length, slug).toBeLessThanOrEqual(125)
      expect(posterAlt.text, slug).not.toMatch(/[\u00ab\u00bb]|\.$|^(צילום מסך|תמונה של)/)
    }
  })

  it('warns, and never fails, while a new poster waits for its description', () => {
    const catalog = [
      { slug: 'a', posterAlt: { version: '11111111', text: 'תיאור' } },
      { slug: 'b' },
      { slug: 'c', posterAlt: { version: '22222222', text: 'תיאור' } },
    ]
    const timeline = { a: { version: '11111111' }, b: { version: '33333333' }, c: { version: '44444444' } }
    const warnings = checkVideoPosters({ catalog, timeline })
    expect(warnings).toHaveLength(2)
    expect(warnings[0]).toContain('/videos/b: its poster has no alt text')
    expect(warnings[1]).toContain('recording 22222222, not 44444444')
  })
})

describe('the repository\'s page images', () => {
  it('are all present, current and named after their bytes', () => {
    const result = checkPageImages()
    const { errors } = result
    const warnings = [...result.warnings, ...checkVideoPosters()]
    // Work waiting for a render never fails CI; the run shows it, once of
    // the two time zones (docs/seo/images/README.md, "The check").
    if (process.env.GITHUB_ACTIONS && warnings.length && !/Jerusalem/.test(process.env.TZ || '')) {
      console.log(`::warning title=Page images::${warnings.length} page image warnings; \`npm run seo:images:check\` lists them, with the command that renders each again`)
      for (const warning of warnings) console.log(`page images: ${warning}`)
    }
    expect(errors).toEqual([])
  })
})
