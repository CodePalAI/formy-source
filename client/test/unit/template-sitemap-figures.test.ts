import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { computed, ref } from 'vue'
import { PAGE_FIGURE_IMAGES, TEMPLATE_THUMBS } from '../../data/seo/page-images.generated.js'
import { useTemplatePageImages } from '../../composables/useTemplatePageImages.js'
import { hiddenTemplateFigures, sitemapEntriesWithImages, templateFormFigureKeys } from '../../lib/seo/image-sitemap.js'
import { pageFigureFileName, pageFigureSitemapSource, withoutStaleFigures } from '../../lib/seo/page-images.js'
import { templatePageShowsFigure, templateRenderHash } from '../../lib/seo/template-page-images.js'
import { freshTemplateThumbs } from '../../lib/templates/template-thumbs.js'
import { bodyFigureEntries, figureEntries, templateThumbEntries } from '../../scripts/seo/page-images/lib.mjs'
import { templateFormFigures } from '../../scripts/seo/page-images/stale.mjs'

// A template page shows its phone figure, its card and the captures inside its
// text only while it renders the form they picture, and the diagrams inside
// its text either way (composables/useTemplatePageImages.js). The image
// sitemap lists the same figures (server/plugins/sitemap-images.js): the build
// tells it which figures picture the form (templateFormFigures), the answer
// the template cards get tells it whether the page renders that form
// (freshTemplateThumbs), and both sides decide each figure by
// templatePageShowsFigure. The sitemap never lists a card.

const SLUG = 'appointment'
const PATH = `/templates/${SLUG}`
const ORIGIN = 'https://formy.co.il'
const FORM = { title: 'טופס בקשת תור', properties: [{ id: 'a', name: 'שם מלא', type: 'text' }] }
const EDITED = { ...FORM, title: 'טופס בקשת תור מעודכן' }

const figure = (id: string, extra: object = {}) => ({
  id,
  alt: 'צילום של הטופס',
  caption: 'הטופס בטלפון',
  width: 390,
  height: 780,
  sourceType: 'screenCapture',
  files: [390, 780].map(width => ({ src: pageFigureFileName(PATH, id, width, '0123456789ab', 'webp'), type: 'image/webp', width, height: width * 2 })),
  ...extra,
})
const PHONE = figure('phone')
const CAPTURE = figure('answers', { section: 'מה התבנית עושה', kind: 'capture' })
const DIAGRAM = figure('flow', { section: 'איך זה עובד', kind: 'diagram', sourceType: 'digitalCreation' })
const CARD = { src: `/img/og/templates/${SLUG}.0123456789ab.jpg`, alt: 'כרטיס', width: 1200, height: 630 }

// The page's record, its figures captured from `captured`.
const record = (captured: object, extra: object = {}) => ({
  schema: 1,
  path: PATH,
  inputs: { content: 'c0ffee', page: templateRenderHash(captured) },
  card: CARD,
  figures: [PHONE, CAPTURE, DIAGRAM],
  ...extra,
})

// What the page shows when it renders `rendered`: the files its figures'
// image elements load, and whether it shares its card.
async function pageShows(data: object, rendered: object, stale: string[] = []) {
  const states = new Map<string, ReturnType<typeof ref>>()
  vi.stubGlobal('useState', (key: string, initial: () => unknown) => {
    if (!states.has(key)) states.set(key, ref(initial()))
    return states.get(key)
  })
  vi.stubGlobal('usePageImages', () => Promise.resolve(computed(() => withoutStaleFigures(data, PATH, stale))))
  const { figure: phone, showCard, bodyFigures } = await useTemplatePageImages(PATH, ref(rendered))
  return {
    files: [phone.value, ...bodyFigures.value].filter(Boolean).map(pageFigureSitemapSource),
    card: showCard.value,
  }
}

// What the sitemap lists for the page while the server's hash of the form the
// page renders is that of `rendered` (here a Formy-owned template's, which the
// build settles): from the generated maps and the build's lists of the record.
function sitemapLists(data: object, rendered: object, stale: string[] = []) {
  const records = [{ path: PATH, data }]
  const pageFigures = Object.fromEntries(figureEntries(records))
  const bodyFigures = Object.fromEntries(bodyFigureEntries(records))
  const thumbs = Object.fromEntries(templateThumbEntries(records))
  const formFigures = templateFormFigures({ records, facts: [], pages: [{ path: PATH, kind: 'template' }] })
  const shown = Object.keys(freshTemplateThumbs(thumbs, { forms: { [SLUG]: { fixed: templateRenderHash(rendered) } } }))
  const [entry] = sitemapEntriesWithImages([{ loc: PATH }], {
    pageFigures,
    bodyFigures,
    content: {},
    stale: [...stale, ...hiddenTemplateFigures(formFigures, shown, { thumbs, bodyFigures })],
  }, { origin: ORIGIN, cdnURL: '' })
  return (entry.images || []).map((image: { loc: string }) => image.loc.slice(ORIGIN.length))
}

const files = (...figures: object[]) => figures.map(pageFigureSitemapSource)

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a template page\'s figures, on the page and in the image sitemap', () => {
  it('are all shown and listed while the page renders the form they picture, the card shared', async () => {
    const data = record(FORM)
    expect(await pageShows(data, FORM)).toEqual({ files: files(PHONE, CAPTURE, DIAGRAM), card: true })
    expect(sitemapLists(data, FORM)).toEqual(files(PHONE, CAPTURE, DIAGRAM))
  })

  it('leave out the phone figure, the card and the captures once the form changed, and keep the diagrams', async () => {
    const data = record(FORM)
    expect(await pageShows(data, EDITED)).toEqual({ files: files(DIAGRAM), card: false })
    expect(sitemapLists(data, EDITED)).toEqual(files(DIAGRAM))
  })

  it('agree on a capture the build found stale on its own, and on a page waiting for a render', async () => {
    const stale = [`${PATH}#answers`]
    expect(await pageShows(record(FORM), FORM, stale)).toEqual({ files: files(PHONE, DIAGRAM), card: true })
    expect(sitemapLists(record(FORM), FORM, stale)).toEqual(files(PHONE, DIAGRAM))
    const pending = record(FORM, { pending: { reason: 'השדות השתנו' } })
    expect(await pageShows(pending, FORM)).toEqual({ files: [], card: false })
    expect(sitemapLists(pending, FORM)).toEqual([])
  })

  it('never lists the card', () => {
    expect(sitemapLists(record(FORM), FORM)).not.toContain(CARD.src)
  })
})

describe('the figures that picture a template\'s form', () => {
  it('are its own figures and the captures inside its text, never a diagram', () => {
    expect(templateFormFigureKeys(PATH, [PHONE, CAPTURE, DIAGRAM])).toEqual([PATH, `${PATH}#answers`])
    expect(templateFormFigureKeys(`${PATH}/`, [PHONE, DIAGRAM])).toEqual([PATH])
    expect(templateFormFigureKeys(PATH, null)).toEqual([])
    for (const fresh of [true, false, null]) {
      expect(templatePageShowsFigure(DIAGRAM, fresh)).toBe(true)
      expect([templatePageShowsFigure(PHONE, fresh), templatePageShowsFigure(CAPTURE, fresh)]).toEqual([fresh === true, fresh === true])
    }
    expect(templatePageShowsFigure(figure('cover'), true)).toBe(false)
  })

  it('are listed by the build for every template page with a phone figure, and for no other page', () => {
    const lists = templateFormFigures()
    for (const slug of Object.keys(TEMPLATE_THUMBS)) expect(lists[slug], slug).toContain(`/templates/${slug}`)
    // A hub under /templates with a hero of its own is not a template page.
    expect(PAGE_FIGURE_IMAGES).toHaveProperty(['/templates/israeli-government-forms'])
    expect(lists).not.toHaveProperty(['israeli-government-forms'])
  })

  it('are left out for every template but those whose page renders their form', () => {
    const formFigures = { a: ['/templates/a'], b: ['/templates/b', '/templates/b#answers'], c: 'not a list' }
    expect(hiddenTemplateFigures(formFigures, ['a'])).toEqual(['/templates/b', '/templates/b#answers'])
    expect(hiddenTemplateFigures(formFigures, ['a', 'b', 'c'])).toEqual([])
    // A build that could not tell them: every figure of each template with a thumbnail.
    const thumbs = { a: [], b: [] }
    const bodyFigures = { '/templates/b': [['flow', '/img/figures/templates/b-flow-800.0123456789ab.webp']] }
    expect(hiddenTemplateFigures(null, [], { thumbs, bodyFigures })).toEqual(['/templates/a', '/templates/b', '/templates/b#flow'])
  })
})

describe('one rule on the page and in the sitemap', () => {
  const RULE = '../../lib/seo/template-page-images.js'

  afterEach(() => {
    vi.doUnmock(RULE)
    vi.resetModules()
  })

  it('is templatePageShowsFigure, which the page and the build\'s list for the sitemap both call', async () => {
    vi.resetModules()
    vi.doMock(RULE, async (importOriginal) => {
      const actual = await importOriginal<typeof import('../../lib/seo/template-page-images.js')>()
      return { ...actual, templatePageShowsFigure: vi.fn(actual.templatePageShowsFigure) }
    })
    const rule = (await import('../../lib/seo/template-page-images.js')).templatePageShowsFigure as Mock
    const page = await import('../../composables/useTemplatePageImages.js')
    const build = await import('../../scripts/seo/page-images/stale.mjs')

    const states = new Map<string, ReturnType<typeof ref>>()
    vi.stubGlobal('useState', (key: string, initial: () => unknown) => {
      if (!states.has(key)) states.set(key, ref(initial()))
      return states.get(key)
    })
    vi.stubGlobal('usePageImages', () => Promise.resolve(ref(record(FORM))))
    const { figure: phone, bodyFigures } = await page.useTemplatePageImages(PATH, ref(FORM))
    expect([phone.value, ...bodyFigures.value]).toHaveLength(3)
    expect(rule.mock.calls.map(([entry]) => entry.id).sort()).toEqual(['answers', 'flow', 'phone'])

    rule.mockClear()
    const records = [{ path: PATH, data: record(FORM) }]
    expect(build.templateFormFigures({ records, facts: [], pages: [{ path: PATH, kind: 'template' }] })).toEqual({ [SLUG]: [PATH, `${PATH}#answers`] })
    expect(rule.mock.calls.map(([entry, fresh]) => [entry.id, fresh])).toEqual([['phone', false], ['answers', false], ['flow', false]])
  })
})
