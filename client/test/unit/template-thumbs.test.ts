import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createEvent } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PAGE_FIGURE_TYPES, pageFigureFileName } from '../../lib/seo/page-images.js'
import { NOINDEXED_TEMPLATE_SLUGS } from '../../lib/seo/indexability-contract.js'
import { templateContentEntry } from '../../lib/templates/template-content-files.mjs'
import { templateThumbForm, templateThumbFormHash } from '../../lib/templates/template-thumb-forms.js'
import {
  TEMPLATE_THUMB_SIZES,
  createTemplateFormHashes,
  freshTemplateThumbs,
  indexableTemplatesFirst,
  packTemplateThumb,
  templateThumbFigure,
  templateThumbPicture,
} from '../../lib/templates/template-thumbs.js'
import { templateThumbEntries } from '../../scripts/seo/page-images/lib.mjs'
import { templateThumbForms } from '../../scripts/seo/page-images/stale.mjs'

/**
 * A template card without a cover shows its template's form: the phone figure
 * of the template's page, exactly while the page would show it
 * (lib/templates/template-thumbs.js, docs/seo/images/README.md, "Template
 * thumbnails"). test/unit/template-thumb-forms.test.ts checks that the server
 * builds each template's form as its page does. Every slug here is a fixture.
 */

const SLUG = 'synthetic-thumb-template'
const PATH = `/templates/${SLUG}`
const HASHES = { avif390: 'a1a1a1a1a1a1', webp390: 'b2b2b2b2b2b2', avif780: 'c3c3c3c3c3c3', webp780: 'd4d4d4d4d4d4' }
const CONTENT = '0123456789ab'
const PAGE = 'fedcba987654'

function phoneFigure(slug = SLUG) {
  const file = (width: number, format: 'avif' | 'webp', hash: string) => ({
    src: pageFigureFileName(`/templates/${slug}`, 'phone', width, hash, format),
    type: PAGE_FIGURE_TYPES[format],
    width,
    height: Math.round(width * 1688 / 780),
    bytes: 1000,
  })
  return {
    id: 'phone',
    alt: 'טופס לדוגמה: המסך הראשון בטלפון',
    caption: 'טופס לדוגמה, כמו שהוא מגיע בתבנית.',
    width: 780,
    height: 1688,
    sourceType: 'screenCapture',
    files: [
      file(390, 'avif', HASHES.avif390),
      file(390, 'webp', HASHES.webp390),
      file(780, 'avif', HASHES.avif780),
      file(780, 'webp', HASHES.webp780),
    ],
  }
}

const PACKED_FILES = [`390.${HASHES.avif390}.avif`, `390.${HASHES.webp390}.webp`, `780.${HASHES.avif780}.avif`, `780.${HASHES.webp780}.webp`]
const THUMB = [780, 1688, ...PACKED_FILES]

// A template's content file, and the API's record of it.
const contentOf = (slug: string) => ({
  he: {
    name: 'תבנית לדוגמה',
    structure: { title: 'בקשה לדוגמה', properties: [{ id: 'a1', name: 'שם מלא' }, { id: 'b2', name: 'טלפון' }] },
  },
  fallback: {
    slug,
    name: 'A sample template',
    creator_id: null,
    from_prod: false,
    structure: { properties: [{ id: 'a1', type: 'text', name: 'Full name' }, { id: 'b2', type: 'phone_number', name: 'Phone' }] },
  },
})
const recordOf = (slug: string, structure: object = {}) => ({
  slug,
  name: 'A sample template',
  creator_id: null,
  from_prod: true,
  structure: { color: '#2563eb', properties: [{ id: 'a1', type: 'text', name: 'Full name' }, { id: 'b2', type: 'phone_number', name: 'Phone' }], ...structure },
})

// A Formy-owned template's file (data/templates/README.md, "Owned templates").
const ownedFileOf = (slug: string) => ({
  schema: 1,
  origin: 'formy',
  replaced: 'upstream_proxy',
  revamped_at: '2026-10-15',
  template: {
    slug,
    name: 'טופס של Formy',
    short_description: 'תבנית לדוגמה.',
    description: '<p>תבנית לדוגמה.</p>',
    types: [],
    industries: [],
    related_templates: [],
    questions: [],
    structure: { language: 'he', layout_rtl: true, properties: [{ id: 'full_name', type: 'text', name: 'שם מלא' }] },
  },
})

describe('the thumbnail map', () => {
  it('packs a phone figure with the hash of the form it shows', () => {
    expect(packTemplateThumb(SLUG, phoneFigure(), PAGE)).toEqual([PAGE, ...THUMB])
  })

  it('packs nothing without the form\'s hash, a phone figure of this template, or a WebP file', () => {
    const figure = phoneFigure()
    for (const form of [undefined, null, 'owned', 'none', `${PAGE}0`]) expect(packTemplateThumb(SLUG, figure, form)).toBeNull()
    expect(packTemplateThumb(SLUG, { ...figure, id: 'hero' }, PAGE)).toBeNull()
    expect(packTemplateThumb('another-template', figure, PAGE)).toBeNull()
    expect(packTemplateThumb(SLUG, { ...figure, files: figure.files.filter(file => file.type === 'image/avif') }, PAGE)).toBeNull()
  })

  it('unpacks to the very files the template page shows', () => {
    const figure = templateThumbFigure(SLUG, THUMB)
    expect(figure).toEqual({
      id: 'phone',
      width: 780,
      height: 1688,
      files: phoneFigure().files.map(({ src, type, width }) => ({ src, type, width })),
    })
    expect(templateThumbFigure(SLUG, [780, 1688, '390.nothex.webp'])).toBeNull()
    expect(templateThumbFigure(SLUG, [0, 1688, ...PACKED_FILES])).toBeNull()
    expect(templateThumbFigure('', THUMB)).toBeNull()
  })

  it('offers AVIF first and loads WebP as the image, through the asset CDN, at the card\'s widths', () => {
    const assetUrl = (src: string) => `https://assets.formy.example/br${src}`
    const picture = templateThumbPicture(SLUG, THUMB, { assetUrl })
    const url = (width: number, format: 'avif' | 'webp', hash: string) => assetUrl(pageFigureFileName(PATH, 'phone', width, hash, format))
    expect(picture).toMatchObject({
      src: url(780, 'webp', HASHES.webp780),
      srcset: `${url(390, 'webp', HASHES.webp390)} 390w, ${url(780, 'webp', HASHES.webp780)} 780w`,
      sizes: TEMPLATE_THUMB_SIZES,
      width: 780,
      height: 1688,
    })
    expect(picture.sources).toEqual([
      { type: 'image/avif', srcset: `${url(390, 'avif', HASHES.avif390)} 390w, ${url(780, 'avif', HASHES.avif780)} 780w`, sizes: TEMPLATE_THUMB_SIZES },
    ])
  })

  it('takes each live template page\'s phone figure with the hash of its form, and nothing else', () => {
    const entry = (path: string, data: object) => ({ path, file: `${path}.json`, data })
    const live = (slug: string, data: object = {}) => entry(`/templates/${slug}`, {
      schema: 1,
      path: `/templates/${slug}`,
      inputs: { content: CONTENT, page: PAGE },
      figures: [phoneFigure(slug)],
      ...data,
    })
    expect(templateThumbEntries([
      live(SLUG),
      live('synthetic-unhashed', { inputs: { content: CONTENT } }),
      live('synthetic-waiting', { pending: { reason: 'not live yet' } }),
      entry('/help/synthetic-article', { schema: 1, path: '/help/synthetic-article', inputs: { content: CONTENT, page: PAGE }, figures: [phoneFigure()] }),
    ])).toEqual([[SLUG, [PAGE, ...THUMB]]])
  })
})

describe('which thumbnails a card may show', () => {
  const FORM = { he: null, base: null, standIn: false, noRecord: null }
  const FORMS = {
    'owned-template': { fixed: 'a0a0a0a0a0a0' },
    'api-template': FORM,
    'fallback-template': FORM,
  }
  const MAP = {
    'owned-template': ['a0a0a0a0a0a0', ...THUMB],
    'api-template': ['b0b0b0b0b0b0', ...THUMB],
    'fallback-template': ['c0c0c0c0c0c0', ...THUMB],
  }
  const built = new Map([['api-template', 'b0b0b0b0b0b0'], ['fallback-template', 'c0c0c0c0c0c0']])

  it('shows each figure whose page renders the form it shows', () => {
    expect(freshTemplateThumbs(MAP, { forms: FORMS, hashes: built })).toEqual({
      'owned-template': THUMB,
      'api-template': THUMB,
      'fallback-template': THUMB,
    })
  })

  it('hides a figure once its page renders another form or none, or while the server could not build it', () => {
    const changed = new Map<string, string | null>([['api-template', 'ffffffffffff'], ['fallback-template', null]])
    expect(Object.keys(freshTemplateThumbs(MAP, { forms: FORMS, hashes: changed }))).toEqual(['owned-template'])
    expect(Object.keys(freshTemplateThumbs(MAP, { forms: FORMS, hashes: new Map([['api-template', 'b0b0b0b0b0b0']]) })))
      .toEqual(['owned-template', 'api-template'])
  })

  it('hides a figure the build keeps no form for, and a Formy-owned one of an older form', () => {
    const { 'api-template': _, ...rest } = FORMS
    expect(Object.keys(freshTemplateThumbs(MAP, { forms: rest, hashes: built }))).toEqual(['owned-template', 'fallback-template'])
    expect(Object.keys(freshTemplateThumbs(MAP, { forms: { ...FORMS, 'owned-template': { fixed: 'ffffffffffff' } }, hashes: built })))
      .toEqual(['api-template', 'fallback-template'])
  })

  it('shows only Formy\'s own templates until the API is read, and none when the build could not tell the forms', () => {
    expect(Object.keys(freshTemplateThumbs(MAP, { forms: FORMS, hashes: new Map() }))).toEqual(['owned-template'])
    expect(freshTemplateThumbs(MAP, { forms: null, hashes: built })).toEqual({})
    expect(freshTemplateThumbs(MAP)).toEqual({})
  })
})

describe('the order of template cards', () => {
  // Real slugs: two templates whose pages left the index, which get no figure.
  const [left, alsoLeft] = NOINDEXED_TEMPLATE_SLUGS
  const card = (slug: string) => ({ slug })

  it('moves the templates whose page left the index after the others, each group in its own order', () => {
    const cards = ['b-template', left, 'a-template', alsoLeft, 'c-template'].map(card)
    expect(indexableTemplatesFirst(cards).map(entry => entry.slug))
      .toEqual(['b-template', 'a-template', 'c-template', left, alsoLeft])
  })

  it('leaves a list with none of them as it is', () => {
    const cards = ['b-template', 'a-template'].map(card)
    expect(indexableTemplatesFirst(cards)).toBe(cards)
    expect(indexableTemplatesFirst([])).toEqual([])
  })
})

describe('the forms the build keeps for the server', () => {
  const files = new Map<string, object>([
    ['same', contentOf('same')],
    ['owned-current', ownedFileOf('owned-current')],
    ['owned-older', ownedFileOf('owned-older')],
    ['excluded', contentOf('excluded')],
    ['retired', contentOf('retired')],
    ['waiting', contentOf('waiting')],
    ['no-figure', contentOf('no-figure')],
  ])
  const formOf = (slug: string) => templateThumbForm(slug, templateContentEntry(files, slug))
  const record = (path: string, data: object = {}) => ({
    path,
    file: `${path}.json`,
    data: { schema: 1, path, inputs: { content: CONTENT, page: PAGE }, figures: [phoneFigure(path.split('/').pop())], ...data },
  })
  const page = (path: string, extra: object = {}) => ({ path, kind: 'template', content: CONTENT, ...extra })

  it('keeps the form of each indexable template page with a live phone figure, and lists the Formy-owned ones whose figure is older', () => {
    const { forms, older } = templateThumbForms({
      records: [
        record('/templates/same'),
        record('/templates/owned-current', { inputs: { content: CONTENT, page: formOf('owned-current').fixed } }),
        record('/templates/owned-older'),
        record('/templates/no-content'),
        record('/templates/excluded'),
        record('/templates/retired'),
        record('/templates/waiting', { pending: { reason: 'not live yet' } }),
        record('/templates/no-figure', { figures: [] }),
        record('/help/an-article'),
      ],
      facts: [],
      pages: [
        page('/templates/same'),
        page('/templates/owned-current'),
        page('/templates/owned-older'),
        page('/templates/no-content'),
        page('/templates/excluded', { excluded: 'merged' }),
        page('/templates/waiting'),
        page('/templates/no-figure'),
        page('/help/an-article', { kind: 'card' }),
      ],
      files,
    })
    expect(forms).toEqual({
      'same': formOf('same'),
      'owned-current': { fixed: formOf('owned-current').fixed },
      'no-content': { he: null, base: null, standIn: false, noRecord: null },
    })
    expect(older).toEqual(['owned-older'])
  })

  it('settles a Formy-owned template\'s form from its file alone, whatever the API holds', () => {
    const owned = formOf('owned-current')
    expect(owned).toEqual({ fixed: expect.stringMatching(/^[0-9a-f]{12}$/) })
    expect(templateThumbFormHash('owned-current', recordOf('owned-current'), owned)).toBe(owned.fixed)
    expect(templateThumbFormHash('owned-current', null, owned)).toBe(owned.fixed)
  })
})

describe('the API\'s forms, as hashes', () => {
  const hash = (slug: string, record: { v?: number } | null) => `${slug}:${record ? record.v : 'none'}`
  const rec = (slug: string, v = 1) => ({ slug, v })

  it('waits for the first read, then answers from memory and refreshes in the background', async () => {
    let clock = 0
    let catalog: unknown[] = [rec('first'), rec('second'), { name: 'no slug' }, rec('not-asked')]
    const fetchCatalog = vi.fn(async () => catalog)
    const fetchTemplate = vi.fn()
    const forms = createTemplateFormHashes({ slugs: ['first', 'second'], fetchCatalog, fetchTemplate, hash, ttlMs: 100, now: () => clock })

    expect(await forms.hashes()).toEqual({ hashes: new Map([['first', 'first:1'], ['second', 'second:1']]), complete: true })
    await forms.hashes()
    expect(fetchCatalog).toHaveBeenCalledTimes(1)
    expect(fetchTemplate).not.toHaveBeenCalled()

    clock = 150
    catalog = [rec('first', 2), rec('second', 2)]
    expect((await forms.hashes()).hashes.get('first')).toBe('first:1')
    await vi.waitFor(() => expect(fetchCatalog).toHaveBeenCalledTimes(2))
    await vi.waitFor(async () => expect((await forms.hashes()).hashes.get('first')).toBe('first:2'))
  })

  it('asks with a request of its own for each template the catalog leaves out, as its page does', async () => {
    const fetchTemplate = vi.fn(async (slug: string) => (slug === 'unlisted' ? rec('unlisted', 3) : null))
    const forms = createTemplateFormHashes({ slugs: ['listed', 'unlisted', 'gone'], fetchCatalog: async () => [rec('listed')], fetchTemplate, hash })
    expect(await forms.hashes()).toEqual({
      hashes: new Map([['listed', 'listed:1'], ['unlisted', 'unlisted:3'], ['gone', 'gone:none']]),
      complete: true,
    })
    expect(fetchTemplate.mock.calls.map(([slug]) => slug).sort()).toEqual(['gone', 'unlisted'])
  })

  it('gives an incomplete answer, without a template it could not read, and asks for that template alone again after a while', async () => {
    let clock = 0
    let down = true
    const onError = vi.fn()
    const fetchCatalog = vi.fn(async () => [rec('listed')])
    const fetchTemplate = vi.fn(async (slug: string) => {
      if (slug === 'unlisted' && down) throw new Error('API down')
      return rec(slug, 4)
    })
    const forms = createTemplateFormHashes({ slugs: ['listed', 'unlisted', 'other'], fetchCatalog, fetchTemplate, hash, ttlMs: 1000, retryMs: 50, now: () => clock, onError })

    expect(await forms.hashes()).toEqual({ hashes: new Map([['listed', 'listed:1'], ['other', 'other:4']]), complete: false })
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'API down' }))
    await forms.hashes()
    expect(fetchTemplate).toHaveBeenCalledTimes(2)

    clock = 60
    await forms.hashes()
    await vi.waitFor(() => expect(fetchTemplate).toHaveBeenCalledTimes(3))
    // Let that background request settle before the clock moves on.
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(fetchTemplate).toHaveBeenLastCalledWith('unlisted')
    expect((await forms.hashes()).complete).toBe(false)

    clock = 120
    down = false
    await forms.hashes()
    await vi.waitFor(async () => expect(await forms.hashes()).toEqual({
      hashes: new Map([['listed', 'listed:1'], ['other', 'other:4'], ['unlisted', 'unlisted:4']]),
      complete: true,
    }))
    expect(fetchTemplate).toHaveBeenCalledTimes(4)
    expect(fetchCatalog).toHaveBeenCalledTimes(1)

    clock = 1200
    await forms.hashes()
    await vi.waitFor(() => expect(fetchCatalog).toHaveBeenCalledTimes(2))
  })

  // 42 templates the public catalog leaves out have no API record: asking for
  // each of them on every read was most of the API's 404s.
  it('does not ask again for a while for a template the API has no record of', async () => {
    let clock = 0
    const fetchCatalog = vi.fn(async () => [rec('listed')])
    const fetchTemplate = vi.fn(async (slug: string) => (slug === 'gone' ? null : rec(slug, 2)))
    const forms = createTemplateFormHashes({ slugs: ['listed', 'gone', 'unlisted'], fetchCatalog, fetchTemplate, hash, ttlMs: 100, notFoundTtlMs: 1000, now: () => clock })
    const asked = () => fetchTemplate.mock.calls.map(([slug]) => slug).sort()

    const all = { hashes: new Map([['listed', 'listed:1'], ['gone', 'gone:none'], ['unlisted', 'unlisted:2']]), complete: true }
    expect(await forms.hashes()).toEqual(all)
    expect(asked()).toEqual(['gone', 'unlisted'])

    clock = 150
    await forms.hashes()
    await vi.waitFor(() => expect(fetchCatalog).toHaveBeenCalledTimes(2))
    await vi.waitFor(() => expect(fetchTemplate).toHaveBeenCalledTimes(3))
    // Let that background read settle before the clock moves on.
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(asked()).toEqual(['gone', 'unlisted', 'unlisted'])
    expect(await forms.hashes()).toEqual(all)

    clock = 1200
    await forms.hashes()
    await vi.waitFor(() => expect(fetchTemplate).toHaveBeenCalledTimes(5))
    expect(asked()).toEqual(['gone', 'gone', 'unlisted', 'unlisted', 'unlisted'])
  })

  it('reads the API\'s { data } shape too', async () => {
    const forms = createTemplateFormHashes({ slugs: ['listed'], fetchCatalog: async () => ({ data: [rec('listed')] }), fetchTemplate: vi.fn(), hash })
    expect((await forms.hashes()).hashes.get('listed')).toBe('listed:1')
  })

  it('gives an incomplete answer when the catalog cannot be read, and does not ask again at once', async () => {
    let clock = 0
    const onError = vi.fn()
    const fetchCatalog = vi.fn(async () => {
      throw new Error('API down')
    })
    const fetchTemplate = vi.fn()
    const forms = createTemplateFormHashes({ slugs: ['listed'], fetchCatalog, fetchTemplate, hash, retryMs: 50, now: () => clock, onError })

    expect(await forms.hashes()).toEqual({ hashes: new Map(), complete: false })
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'API down' }))
    expect(fetchTemplate).not.toHaveBeenCalled()
    await forms.hashes()
    expect(fetchCatalog).toHaveBeenCalledTimes(1)
    clock = 60
    await forms.hashes()
    expect(fetchCatalog).toHaveBeenCalledTimes(2)
  })

  it('forgets what it built when the API has not been read for three refreshes', async () => {
    let clock = 0
    let down = false
    const fetchCatalog = vi.fn(async () => {
      if (down) throw new Error('API down')
      return [rec('listed')]
    })
    const forms = createTemplateFormHashes({ slugs: ['listed'], fetchCatalog, fetchTemplate: vi.fn(), hash, ttlMs: 100, retryMs: 10, now: () => clock, onError: () => {} })

    expect((await forms.hashes()).complete).toBe(true)
    down = true
    clock = 299
    expect(await forms.hashes()).toEqual({ hashes: new Map([['listed', 'listed:1']]), complete: true })
    clock = 300
    expect(await forms.hashes()).toEqual({ hashes: new Map(), complete: false })
  })

  // A server nobody asked for thumbnails for 30 minutes (a quiet night)
  // dropped its hashes, and its next answer had only Formy's own templates
  // (18 November, 06:03Z): the first request after that waits for a new read.
  it('waits for a new read once it has dropped what it built', async () => {
    let clock = 0
    let version = 1
    const fetchCatalog = vi.fn(async () => [rec('listed', version)])
    const forms = createTemplateFormHashes({ slugs: ['listed'], fetchCatalog, fetchTemplate: vi.fn(), hash, ttlMs: 100, now: () => clock })

    expect((await forms.hashes()).complete).toBe(true)
    clock = 400
    version = 2
    expect(await forms.hashes()).toEqual({ hashes: new Map([['listed', 'listed:2']]), complete: true })
    expect(fetchCatalog).toHaveBeenCalledTimes(2)
  })

  it('stops waiting for a slow first read', async () => {
    vi.useFakeTimers()
    try {
      const forms = createTemplateFormHashes({ slugs: ['listed'], fetchCatalog: () => new Promise(() => {}), fetchTemplate: vi.fn(), hash, waitMs: 2000 })
      const answer = forms.hashes()
      await vi.advanceTimersByTimeAsync(2000)
      expect(await answer).toEqual({ hashes: new Map(), complete: false })
    } finally {
      vi.useRealTimers()
    }
  })

  // The image sitemap is cached as it is built, so it waits longer, 12 s
  // (server/utils/templateFormHashes.js, SITEMAP_WAIT_MS); a page keeps its 2 s.
  it('waits longer for the caller that asks, and 2 s for the others', async () => {
    vi.useFakeTimers()
    try {
      const fetchCatalog = vi.fn(() => new Promise(resolve => setTimeout(() => resolve([rec('listed')]), 3000)))
      const forms = createTemplateFormHashes({ slugs: ['listed'], fetchCatalog, fetchTemplate: vi.fn(), hash, waitMs: 2000 })
      const page = forms.hashes()
      const sitemap = forms.hashes({ waitMs: 12000 })
      await vi.advanceTimersByTimeAsync(2000)
      expect(await page).toEqual({ hashes: new Map(), complete: false })
      await vi.advanceTimersByTimeAsync(1000)
      expect(await sitemap).toEqual({ hashes: new Map([['listed', 'listed:1']]), complete: true })
      expect(fetchCatalog).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops waiting for the longer caller too, at its own limit', async () => {
    vi.useFakeTimers()
    try {
      const forms = createTemplateFormHashes({ slugs: ['listed'], fetchCatalog: () => new Promise(() => {}), fetchTemplate: vi.fn(), hash, waitMs: 2000 })
      let answered = false
      const sitemap = forms.hashes({ waitMs: 12000 }).then((answer) => {
        answered = true
        return answer
      })
      await vi.advanceTimersByTimeAsync(11999)
      expect(answered).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(await sitemap).toEqual({ hashes: new Map(), complete: false })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('/_templates/thumbs route', () => {
  const OWNED = '0f0f0f0f0f0f'
  const FORMS = {
    [SLUG]: templateThumbForm(SLUG, contentOf(SLUG)),
    'changed-template': templateThumbForm('changed-template', contentOf('changed-template')),
    'unlisted-template': templateThumbForm('unlisted-template', contentOf('unlisted-template')),
    'gone-template': templateThumbForm('gone-template', contentOf('gone-template')),
    'owned-template': { fixed: OWNED },
  }
  // Each figure shows the form its page rendered from the record the API held then.
  const shown = (slug: keyof typeof FORMS, record: object | null) => templateThumbFormHash(slug, record, FORMS[slug])
  const MAP = {
    [SLUG]: [shown(SLUG, recordOf(SLUG)), ...THUMB],
    'changed-template': [shown('changed-template', recordOf('changed-template')), ...THUMB],
    'unlisted-template': [shown('unlisted-template', recordOf('unlisted-template')), ...THUMB],
    'gone-template': [shown('gone-template', null), ...THUMB],
    'owned-template': [OWNED, ...THUMB],
    'formless-template': [PAGE, ...THUMB],
  }
  const notFound = () => Object.assign(new Error('Not Found'), { statusCode: 404 })
  let handler: (event: unknown) => Promise<{ thumbs: Record<string, unknown>, complete: boolean, missing: string[] }>
  let api: ReturnType<typeof vi.fn>

  async function load(forms: unknown) {
    vi.resetModules()
    vi.doMock('#template-thumb-forms', () => ({ default: forms }))
    vi.doMock('../../data/seo/page-images.generated.js', () => ({ TEMPLATE_THUMBS: MAP }))
    handler = (await import('../../server/routes/_templates/thumbs.get.js')).default
  }

  async function call() {
    const req = new IncomingMessage(new Socket())
    req.method = 'GET'
    req.url = '/_templates/thumbs'
    req.headers = { host: 'formy.co.il' }
    const res = new ServerResponse(req)
    const body = await handler(createEvent(req, res))
    return { body, header: (name: string) => res.getHeader(name) }
  }

  const asked = () => api.mock.calls.map(([url]) => url)

  beforeEach(async () => {
    const runtimeConfig = {
      privateApiBase: 'http://api.internal/api/',
      apiSecret: 'secret',
      public: { apiBase: '/api', appUrl: 'https://formy.co.il' },
    }
    api = vi.fn(async (url: string) => {
      if (url.endsWith('/api/templates')) {
        return [
          recordOf(SLUG),
          recordOf('changed-template', { properties: [{ id: 'a1', type: 'email', name: 'Email' }] }),
          recordOf('not-asked-template'),
        ]
      }
      if (url.endsWith('/api/templates/unlisted-template')) return recordOf('unlisted-template')
      if (url.endsWith('/api/templates/gone-template')) throw notFound()
      throw new Error(`unexpected request ${url}`)
    })
    vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
    vi.stubGlobal('useRuntimeConfig', () => runtimeConfig)
    vi.stubGlobal('$fetch', (...args: unknown[]) => api(...args))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await load(FORMS)
  })

  afterEach(() => {
    vi.doUnmock('#template-thumb-forms')
    vi.doUnmock('../../data/seo/page-images.generated.js')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('serves the thumbnails whose page renders the form they show, unindexed and briefly cacheable', async () => {
    const { body, header } = await call()
    expect(body).toEqual({
      complete: true,
      missing: [],
      thumbs: { [SLUG]: THUMB, 'unlisted-template': THUMB, 'gone-template': THUMB, 'owned-template': THUMB },
    })
    expect(header('x-robots-tag')).toBe('noindex, nofollow')
    expect(header('cache-control')).toBe('public, max-age=300')
    // The whole records: the summary carries no structure.
    expect(api).toHaveBeenCalledWith('http://api.internal/api/templates', expect.objectContaining({
      query: { public_only: true },
      headers: { accept: 'application/json', 'x-api-secret': 'secret' },
    }))
    // Only the templates the catalog leaves out are asked for on their own.
    expect(asked().slice(1).sort()).toEqual([
      'http://api.internal/api/templates/gone-template',
      'http://api.internal/api/templates/unlisted-template',
    ])
  })

  it('reads the API once for many requests', async () => {
    await call()
    await call()
    expect(asked()).toHaveLength(3)
  })

  it('shows only Formy\'s own templates, uncached, while the catalog is unavailable', async () => {
    api.mockRejectedValueOnce(new Error('API down'))
    const { body, header } = await call()
    expect(body).toEqual({
      complete: false,
      // Every template with a thumbnail but Formy's own.
      missing: [SLUG, 'changed-template', 'unlisted-template', 'gone-template'],
      thumbs: { 'owned-template': THUMB },
    })
    expect(header('cache-control')).toBe('no-store')
  })

  it('gives an incomplete answer, uncached, without a template it could not read', async () => {
    const answer = api.getMockImplementation()!
    api.mockImplementation(async (url: string) => {
      if (url.endsWith('/unlisted-template')) throw Object.assign(new Error('Bad Gateway'), { statusCode: 502 })
      return answer(url)
    })
    const { body, header } = await call()
    expect(body).toEqual({
      complete: false,
      missing: ['unlisted-template'],
      thumbs: { [SLUG]: THUMB, 'gone-template': THUMB, 'owned-template': THUMB },
    })
    expect(header('cache-control')).toBe('no-store')
  })

  // The image sitemap waits up to 12 s for a first read of the API
  // (server/utils/templateFormHashes.js, SITEMAP_WAIT_MS). This route, which
  // every page with template cards asks, keeps its 2 s.
  it('still waits no more than 2 s for a first read', async () => {
    vi.useFakeTimers()
    try {
      const answer = api.getMockImplementation()!
      api.mockImplementation((url: string) => new Promise((resolve, reject) => {
        setTimeout(() => answer(url).then(resolve, reject), 3000)
      }))
      let answered = false
      const response = call().then((result) => {
        answered = true
        return result
      })
      await vi.advanceTimersByTimeAsync(1999)
      expect(answered).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(answered).toBe(true)
      const { body, header } = await response
      expect(body).toEqual({
        complete: false,
        missing: [SLUG, 'changed-template', 'unlisted-template', 'gone-template'],
        thumbs: { 'owned-template': THUMB },
      })
      expect(header('cache-control')).toBe('no-store')
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows none when the build could not tell the forms', async () => {
    await load(null)
    const { body, header } = await call()
    expect(body).toEqual({ thumbs: {}, complete: true, missing: [] })
    expect(header('cache-control')).toBe('public, max-age=300')
    expect(api).not.toHaveBeenCalled()
  })
})
