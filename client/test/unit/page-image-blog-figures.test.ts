// The figures inside the text of blog posts and template pages
// (docs/seo/images/README.md, "Figures inside blog posts" and "Figures inside
// template pages"): their entries, their staleness one by one, what a render
// does with each, and where the site lists them.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  PAGE_FIGURE_TYPES,
  PAGE_IMAGE_SCHEMA,
  pageFigureFileName,
  validatePageImageData,
  withoutStaleFigures,
} from '../../lib/seo/page-images.js'
import { attachSitemapImages, pageSitemapFigures } from '../../lib/seo/image-sitemap.js'
import {
  bodyFigureContext,
  bodyFigureEntryErrors,
  bodyFigureImage,
  bodyFigureInputs,
  bodyFigureRecord,
  captureCommand,
  captureRecordErrors,
  checkBodyFigures,
  cropErrors,
  figureEntryErrors,
  figureFileErrors,
  madeWithoutBrowser,
  missingQuotes,
  planBodyFigures,
  postTextParts,
  staleBodyFigures,
  templateFigureRegistryErrors,
  withBodyFigures,
} from '../../scripts/seo/page-images/families/blog-figures.mjs'
import { stillFormProblem, templateFormFiles, templatePageText } from '../../scripts/seo/page-images/families/figure-text.mjs'
import { stalePageFigures } from '../../scripts/seo/page-images/stale.mjs'
import { parseArgs as parseRenderArgs } from '../../scripts/seo/page-images/render.mjs'
import { bodyFigureEntries, diagramRendererVersion, figureEntries, figureFileSize, imageMapSource, publicFile, readPageImageData } from '../../scripts/seo/page-images/lib.mjs'
import { STILLS_ROOT, stillBudget, stillProblems, stillWidths } from '../../scripts/seo/page-images/still.mjs'
import { scenarioSources, stillScenario } from '../../scripts/seo/page-images/captures/scenario.mjs'

const HASH = 'a1b2c3d4e5f6'
const OTHER_HASH = '0123456789ab'
const RENDERER = 'c0ffeec0ffee'
const POST_PATH = '/blog/webhooks-explained'
const TEMPLATE = '/templates/contact-form'

const POST = {
  slug: 'webhooks-explained',
  title: 'מה זה Webhook',
  intro: 'פתיח קצר על חיבור טפסים.',
  sections: [
    {
      heading: 'איך זה עובד',
      paragraphs: [
        'Formy שולחת בקשה אחת לכל תגובה חדשה.',
        ['בעמוד ', { text: 'התבנית', to: TEMPLATE }, ' יש טופס קצר שממלאים מהטלפון.'],
      ],
    },
    { heading: 'סיכום', paragraphs: ['כך עוברת התשובה הלאה.'] },
  ],
  faqs: [{ question: 'צריך שרת?', answer: 'לא, הכתובת נוצרת אצל הפלטפורמה.' }],
}

const PHONE = {
  id: 'contact-phone',
  section: 'איך זה עובד',
  phone: TEMPLATE,
  alt: 'התבנית "טופס יצירת קשר" בטלפון: הכותרת והשדות שם, טלפון והודעה',
  caption: 'התבנית של Formy לטופס יצירת קשר, כפי שהיא נראית בטלפון.',
  link: { to: TEMPLATE, label: 'לעמוד התבנית' },
  quotes: ['יש טופס קצר שממלאים מהטלפון'],
}
const DIAGRAM = {
  id: 'request-flow',
  section: 'סיכום',
  diagram: 'webhook-flow',
  alt: 'תרשים זרימה: תגובה חדשה יוצאת מ-Formy בבקשה אחת ועוברת הלאה',
  caption: 'תרשים של הזרימה שהפרק הזה מתאר.',
  quotes: ['Formy שולחת בקשה אחת לכל תגובה חדשה', 'כך עוברת התשובה הלאה'],
}
// A still a scene of captures/blog-stills.mjs takes.
const STILL = 'create-logic'
const CROP = { x: 2, y: 209, width: 309, height: 514 }
const STACK_COMMIT = '571eb753db562fc2df719b4bc2d9c3966695dd25'
const CAPTURE_RUN = '20261112-192329'
const CAPTURE = {
  id: 'editor-capture',
  section: 'סיכום',
  capture: STILL,
  crop: CROP,
  alt: 'הגדרת לוגיקה מתקדמת לשדה בעורך הטפסים, עם שאלה לדוגמה',
  caption: 'צילום מסך של ההגדרות בעורך של Formy, מ-12.11.2026, עם נתונים לדוגמה.',
  quotes: ['כך עוברת התשובה הלאה'],
}

function files(path: string, id: string, widths: number[], ratio: number, bytes = 1000) {
  return widths.flatMap(width => (['avif', 'webp'] as const).map(format => ({
    src: pageFigureFileName(path, id, width, format === 'avif' ? HASH : OTHER_HASH, format),
    type: PAGE_FIGURE_TYPES[format],
    width,
    height: Math.round(width * ratio),
    bytes,
  })))
}

const cover = (path: string) => ({
  id: 'cover',
  alt: 'מה זה Webhook: מדריך בבלוג של Formy',
  width: 1200,
  height: 630,
  sourceType: 'composite',
  files: files(path, 'cover', [480, 800, 1200], 630 / 1200),
})

const templatePhone = () => ({
  id: 'phone',
  alt: 'טופס יצירת קשר: המסך הראשון בטלפון',
  caption: 'טופס יצירת קשר: כך נראה המסך הראשון בטלפון.',
  width: 780,
  height: 1560,
  sourceType: 'screenCapture',
  files: files(TEMPLATE, 'phone', [390, 780], 2),
})

const registryOf = (figures: unknown, extra: Record<string, unknown> = {}) => ({
  errors: [],
  entries: new Map<string, unknown>([
    [POST_PATH, { group: 'blog', entry: { kicker: 'אוטומציות', headline: 'מה זה Webhook', ...(figures === undefined ? {} : { figures }) } }],
    ...Object.entries(extra),
  ]),
})

const PAGES = () => new Map<string, any>([
  [POST_PATH, { path: POST_PATH, kind: 'card', content: HASH }],
  [TEMPLATE, { path: TEMPLATE, kind: 'template', content: HASH }],
])

function recordsWith(body: object[] = [], extra: Record<string, unknown> = {}) {
  return new Map<string, any>([
    [POST_PATH, { schema: PAGE_IMAGE_SCHEMA, path: POST_PATH, inputs: { content: HASH }, figures: [cover(POST_PATH), ...body], ...extra }],
    [TEMPLATE, { schema: PAGE_IMAGE_SCHEMA, path: TEMPLATE, inputs: { content: HASH }, figures: [templatePhone()] }],
  ])
}

const contextOf = ({ figures = [PHONE, DIAGRAM] as unknown, records = recordsWith(), pages = PAGES(), posts = [POST] as any[] } = {}) => (
  bodyFigureContext({ records, pages, registry: registryOf(figures), posts, templates: {} })
)

// The figures as a render leaves them: the phone from the template's files,
// the diagram as if drawn.
function madeFigures(context = contextOf()) {
  const [plan] = planBodyFigures({ context, diagramRenderer: RENDERER })
  const made = new Map<string, any>()
  for (const planned of plan.figures) {
    if (planned.action === 'link') made.set(planned.id, madeWithoutBrowser(planned, context))
    if (planned.action === 'draw') {
      made.set(planned.id, bodyFigureRecord(planned.definition, {
        inputs: planned.inputs,
        width: 1200,
        height: 1536,
        files: files(POST_PATH, planned.id, [480, 800, 1200], 1536 / 1200),
      }))
    }
  }
  return withBodyFigures(context.records.get(POST_PATH), plan, made)
}

const madeRecords = () => {
  const records = recordsWith()
  records.set(POST_PATH, madeFigures(contextOf({ records })))
  return records
}

// A capture as an import leaves it (render.mjs, still.mjs): its crop at 1x
// and 2x, and the run, the day and the stack it came from.
function importedCapture(definition: any = CAPTURE, change = (image: any) => image) {
  const image = change(bodyFigureImage(definition, contextOf({ figures: [definition] })))
  return bodyFigureRecord(definition, {
    inputs: { ...bodyFigureInputs(definition, image), scene: image.scene, encoder: image.encoder },
    width: definition.crop.width * 2,
    height: definition.crop.height * 2,
    files: files(POST_PATH, definition.id, [definition.crop.width, definition.crop.width * 2], definition.crop.height / definition.crop.width, 4000),
    extra: { crop: { ...definition.crop }, capturedAt: '2026-11-12', stackCommit: STACK_COMMIT, captureRun: CAPTURE_RUN },
  })
}

const withoutQuote = (quote: string) => ({
  ...POST,
  sections: POST.sections.map(section => ({
    ...section,
    paragraphs: section.paragraphs.map(paragraph => (typeof paragraph === 'string' ? paragraph.replace(quote, 'משפט אחר') : paragraph)),
  })),
})

describe('an entry of a figure inside a post', () => {
  const headings = new Set(POST.sections.map(section => section.heading))
  const indexable = (path: string) => [POST_PATH, TEMPLATE, '/features/webhooks'].includes(path)
  const errorsOf = (figure: object) => figureEntryErrors(figure, { headings, indexable, diagramExists: (name: string) => name === 'webhook-flow' }).join('\n')

  it('takes a template\'s phone, a diagram or a capture, written in full', () => {
    for (const figure of [PHONE, DIAGRAM, CAPTURE, { ...DIAGRAM, link: { to: '/features/webhooks', label: 'על חיבור Webhook' } }]) {
      expect(errorsOf(figure), figure.id).toBe('')
    }
  })

  it('sits under a heading of its post, with an id of its own', () => {
    expect(errorsOf({ ...PHONE, section: 'פרק שאין בפוסט' })).toContain('is not the heading of a section of the post')
    expect(errorsOf({ ...PHONE, id: 'cover' })).toContain('id cover is the page\'s own cover')
    expect(errorsOf({ ...PHONE, id: 'hero' })).toContain('id hero is the page\'s own hero')
    expect(errorsOf({ ...PHONE, id: 'Contact_Phone' })).toContain('id is lowercase words joined by hyphens')
    expect(errorsOf({ ...PHONE, width: 400 })).toContain('unknown field width')
  })

  it('names one source, which exists and is indexable', () => {
    expect(errorsOf({ ...PHONE, diagram: 'webhook-flow' })).toContain('names one source')
    const { phone: _phone, ...none } = PHONE
    expect(errorsOf(none)).toContain('names one source')
    expect(errorsOf({ ...PHONE, phone: '/blog/other', link: { to: '/blog/other', label: 'לעמוד אחר' } })).toContain('phone is a template\'s page')
    expect(errorsOf({ ...PHONE, phone: '/templates/retired', link: { to: '/templates/retired', label: 'לעמוד התבנית' } })).toContain('phone: /templates/retired is not an indexable page')
    expect(errorsOf({ ...DIAGRAM, diagram: 'no-such-diagram' })).toContain('diagram: scripts/seo/page-images/diagrams/no-such-diagram.html does not exist')
    expect(errorsOf({ ...CAPTURE, capture: 'Editor Webhook' })).toContain('capture is a name in lowercase words joined by hyphens')
  })

  it('leads a template\'s phone to its template, and every link to an indexable page', () => {
    const { link: _link, ...unlinked } = PHONE
    expect(errorsOf(unlinked)).toContain('a template\'s phone links to its page')
    expect(errorsOf({ ...PHONE, link: { to: '/features/webhooks', label: 'על חיבור Webhook' } })).toContain('a template\'s phone links to its page')
    expect(errorsOf({ ...DIAGRAM, link: { to: '/pricing', label: 'למחירים' } })).toContain('link.to /pricing is not an indexable page')
    expect(errorsOf({ ...DIAGRAM, link: { to: '/features/webhooks/', label: 'על חיבור Webhook' } })).toContain('is not a path written as /features/webhooks')
    expect(errorsOf({ ...DIAGRAM, link: { to: '/features/webhooks' } })).toContain('link is { to, label }')
    expect(errorsOf({ ...DIAGRAM, link: { to: '/features/webhooks', label: 'על חיבור Webhook.' } })).toContain('link.label ends with a period')
  })

  it('says in Hebrew what the picture shows and what it is for, in plain words', () => {
    expect(errorsOf({ ...DIAGRAM, alt: '' })).toContain('alt is missing')
    expect(errorsOf({ ...DIAGRAM, alt: 'A diagram of the webhook request flow' })).toContain('alt is not in Hebrew')
    expect(errorsOf({ ...DIAGRAM, caption: 'Diagram of the flow this section describes.' })).toContain('caption is not in Hebrew')
    expect(errorsOf({ ...DIAGRAM, caption: 'תרשים של הזרימה שהפרק הזה מתאר' })).toContain('caption ends a sentence, with a period')
    expect(errorsOf({ ...DIAGRAM, caption: 'תרשים של הזרימה. הוא קצר. הוא גם ברור.' })).toContain('caption is one or two sentences')
    expect(errorsOf({ ...DIAGRAM, caption: `${DIAGRAM.alt}.`, alt: `${DIAGRAM.alt}.` })).toContain('caption says something the alt does not')
    expect(errorsOf({ ...DIAGRAM, alt: 'תרשים  זרימה של בקשה אחת מ-Formy ליעד' })).toContain('alt has extra spaces')
    expect(errorsOf({ ...DIAGRAM, alt: 'תרשים' })).toContain('alt is 5 characters; it takes 20 to 200')
  })

  it('never says what the claims guard forbids', () => {
    expect(errorsOf({ ...DIAGRAM, caption: 'תרשים של הזרימה \u00abשהפרק הזה\u00bb מתאר.' })).toContain('caption says guillemets')
    expect(errorsOf({ ...DIAGRAM, alt: 'תרשים זרימה של חיבור ללא קוד בין Formy ליעד' })).toContain('alt says a "no code" claim')
    expect(errorsOf({ ...PHONE, caption: 'התבנית של Formy עם חתימה מאושרת, כפי שהיא נראית בטלפון.' })).toContain('caption says a legal-standing claim')
    expect(errorsOf({ ...DIAGRAM, link: { to: '/features/webhooks', label: 'החיבור הטוב ביותר' } })).toContain('link.label says a ranking')
  })

  it('quotes the words of the post it shows', () => {
    expect(errorsOf({ ...DIAGRAM, quotes: [] })).toContain('quotes lists the words of the post the figure shows')
    expect(errorsOf({ ...DIAGRAM, quotes: [' כך עוברת התשובה הלאה'] })).toContain('starts or ends with a space')
    expect(errorsOf({ ...DIAGRAM, quotes: ['כך עוברת התשובה הלאה', 'כך עוברת התשובה הלאה'] })).toContain('a quote is listed twice')
  })

  it('belongs to a blog post, with an id no other figure of the post takes', () => {
    const options = { post: POST, indexable }
    expect(bodyFigureEntryErrors('/features/webhooks', [DIAGRAM], options)).toEqual(['/features/webhooks: only a blog post or a template page shows figures inside its text'])
    expect(bodyFigureEntryErrors(POST_PATH, [], options)).toEqual([`${POST_PATH}: figures lists one figure or more`])
    expect(bodyFigureEntryErrors(POST_PATH, [DIAGRAM], { indexable })).toEqual([`${POST_PATH}: no such post in data/seo/blog-posts.js`])
    expect(bodyFigureEntryErrors(POST_PATH, [DIAGRAM, { ...CAPTURE, id: DIAGRAM.id }], options))
      .toEqual([`${POST_PATH}: figure request-flow: another figure of the post has this id`])
  })
})

describe('the words of a post a figure quotes', () => {
  it('are found whole in any text the post shows, across its links', () => {
    const parts = postTextParts(POST)
    expect(parts).toContain('בעמוד התבנית יש טופס קצר שממלאים מהטלפון.')
    expect(parts).toContain('לא, הכתובת נוצרת אצל הפלטפורמה.')
    expect(missingQuotes({ quotes: ['בעמוד התבנית יש טופס', 'הכתובת נוצרת אצל הפלטפורמה', 'איך זה עובד'] }, POST)).toEqual([])
    // Never across two pieces of text.
    expect(missingQuotes({ quotes: ['חדשה. בעמוד'] }, POST)).toEqual(['חדשה. בעמוד'])
    expect(missingQuotes({ quotes: ['משפט שאינו בפוסט', 'כך עוברת התשובה הלאה'] }, POST)).toEqual(['משפט שאינו בפוסט'])
  })
})

describe('what a render does with the figures inside a post', () => {
  const actions = (plan: any) => Object.fromEntries(plan.figures.map((figure: any) => [figure.id, `${figure.action}: ${figure.reason}`]))

  it('takes a template\'s phone from its files, draws a diagram, and waits for a capture', () => {
    const [plan] = planBodyFigures({ context: contextOf({ figures: [PHONE, DIAGRAM, CAPTURE] }), diagramRenderer: RENDERER })
    expect(plan.path).toBe(POST_PATH)
    expect(actions(plan)).toEqual({
      'contact-phone': 'link: new',
      'request-flow': 'draw: new',
      'editor-capture': `wait: not imported yet; capture its still (${captureCommand(STILL)}) and import it with --stills <run folder or latest>`,
    })
    expect(plan.drop).toEqual([])
  })

  it('writes them after the cover, the phone with the template\'s own files and no new file', () => {
    const data = madeFigures()
    expect(data.figures.map((figure: any) => figure.id)).toEqual(['cover', 'contact-phone', 'request-flow'])
    const [, phone, diagram] = data.figures
    expect(phone).toMatchObject({ kind: 'phone', source: TEMPLATE, section: 'איך זה עובד', link: PHONE.link, sourceType: 'screenCapture', width: 780, height: 1560 })
    expect(phone.files).toEqual(templatePhone().files)
    expect(diagram).toMatchObject({ kind: 'diagram', source: 'webhook-flow', section: 'סיכום', sourceType: 'digitalCreation' })
    expect(diagram).not.toHaveProperty('link')
    expect(diagram.inputs.renderer).toBe(RENDERER)
    expect(validatePageImageData(data, { path: POST_PATH })).toEqual([])
  })

  it('keeps what is current, and makes again only the figure whose inputs changed', () => {
    const records = madeRecords()
    const plan = (figures: unknown, options: object = {}) => planBodyFigures({ context: contextOf({ figures, records }), diagramRenderer: RENDERER, ...options })[0]
    expect(actions(plan([PHONE, DIAGRAM]))).toEqual({ 'contact-phone': 'keep: current', 'request-flow': 'keep: current' })
    expect(actions(plan([PHONE, { ...DIAGRAM, caption: 'תרשים של הבקשה שהפרק הזה מתאר.' }])))
      .toEqual({ 'contact-phone': 'keep: current', 'request-flow': 'reword: its words changed' })
    expect(actions(plan([{ ...PHONE, alt: `${PHONE.alt} ואימייל` }, DIAGRAM])))
      .toEqual({ 'contact-phone': 'link: its words changed', 'request-flow': 'keep: current' })
    expect(actions(plan([PHONE, DIAGRAM], { diagramRenderer: 'beefbeefbeef' })))
      .toEqual({ 'contact-phone': 'keep: current', 'request-flow': 'draw: its diagram or the diagram renderer changed' })
    expect(actions(plan([PHONE, DIAGRAM], { force: true })))
      .toEqual({ 'contact-phone': 'link: its words changed', 'request-flow': 'draw: forced' })
    // An entry that leaves takes its figure with it.
    expect(plan([PHONE]).drop).toEqual(['request-flow'])
    expect(withBodyFigures(records.get(POST_PATH), plan([PHONE])).figures.map((figure: any) => figure.id)).toEqual(['cover', 'contact-phone'])
  })

  it('rewords a capture without taking it again, and keeps when and where it was taken', () => {
    const records = recordsWith([importedCapture()])
    expect(validatePageImageData(records.get(POST_PATH), { path: POST_PATH })).toEqual([])
    const context = (figures: unknown) => contextOf({ figures, records })
    expect(actions(planBodyFigures({ context: context([CAPTURE]), diagramRenderer: RENDERER })[0])).toEqual({ 'editor-capture': 'keep: current' })
    const reworded = { ...CAPTURE, caption: 'צילום מסך של הלוגיקה בעורך של Formy, מ-12.11.2026, עם נתונים לדוגמה.' }
    const [plan] = planBodyFigures({ context: context([reworded]), diagramRenderer: RENDERER })
    expect(actions(plan)).toEqual({ 'editor-capture': 'reword: its words changed' })
    const made = madeWithoutBrowser(plan.figures[0], context([reworded]))
    expect(made).toMatchObject({ caption: reworded.caption, crop: CROP, capturedAt: '2026-11-12', stackCommit: STACK_COMMIT, captureRun: CAPTURE_RUN, files: importedCapture().files })
    expect(made.inputs).toEqual(plan.figures[0].inputs)
    expect(validatePageImageData({ ...records.get(POST_PATH), figures: [cover(POST_PATH), made] }, { path: POST_PATH })).toEqual([])
  })

  it('skips an entry it cannot show, and waits for a template that waits', () => {
    const records = madeRecords()
    const plan = (options: object) => planBodyFigures({ context: contextOf({ records, ...options }), diagramRenderer: RENDERER })[0]
    expect(actions(plan({ posts: [withoutQuote('כך עוברת התשובה הלאה')] }))['request-flow'])
      .toBe('skip: the post no longer says "כך עוברת התשובה הלאה"; compare the figure with the post again and fix its quotes')
    expect(actions(plan({ figures: [{ ...PHONE, section: 'פרק שאין בפוסט' }, DIAGRAM] }))['contact-phone'])
      .toBe('skip: section "פרק שאין בפוסט" is not the heading of a section of the post')
    const changedForm = PAGES()
    changedForm.set(TEMPLATE, { path: TEMPLATE, kind: 'template', content: OTHER_HASH })
    expect(actions(plan({ pages: changedForm }))['contact-phone'])
      .toBe(`wait: the form of ${TEMPLATE} changed after its phone figure was captured; render the template first`)
    const waiting = madeRecords()
    waiting.set(POST_PATH, { ...waiting.get(POST_PATH), pending: { reason: 'the post changes on Sunday' } })
    expect(plan({ records: waiting })).toEqual({ path: POST_PATH, wait: 'its images wait for a render (the post changes on Sunday)', figures: [], drop: [] })
  })

  it('works only on the pages asked for', () => {
    expect(planBodyFigures({ context: contextOf(), only: new Set(['/blog/other']), diagramRenderer: RENDERER })).toEqual([])
    expect(planBodyFigures({ context: contextOf(), only: new Set([POST_PATH]), diagramRenderer: RENDERER })).toHaveLength(1)
  })

  it('draws diagrams by a renderer version of their own', () => {
    expect(parseRenderArgs([]).diagramRenderer).toBe(diagramRendererVersion())
    expect(diagramRendererVersion()).toMatch(/^[0-9a-f]{12}$/)
  })
})

describe('a figure inside a post that no longer shows what the post says', () => {
  it('hides alone: the cover and the other figures stay', () => {
    const records = madeRecords()
    expect(staleBodyFigures({ context: contextOf({ records }) })).toEqual([])

    const stale = staleBodyFigures({ context: contextOf({ records, posts: [withoutQuote('Formy שולחת בקשה אחת לכל תגובה חדשה')] }) })
    expect(stale).toEqual([{
      key: `${POST_PATH}#request-flow`,
      path: POST_PATH,
      id: 'request-flow',
      reason: 'the post no longer says "Formy שולחת בקשה אחת לכל תגובה חדשה"',
      fix: `compare the figure with the post again, fix its quotes (or the figure) in data/seo/page-image-cards/blog.js, then run \`npm run seo:images:render -- --only ${POST_PATH}\``,
    }])
    const shown = withoutStaleFigures(records.get(POST_PATH), POST_PATH, stale.map(figure => figure.key))
    expect(shown.figures.map((figure: any) => figure.id)).toEqual(['cover', 'contact-phone'])
  })

  it('hides when its entry, its section, its template or its registry entry changes', () => {
    const records = madeRecords()
    const reasons = (options: object) => staleBodyFigures({ context: contextOf({ records, ...options }) }).map(figure => `${figure.id}: ${figure.reason}`)
    expect(reasons({ figures: [PHONE, { ...DIAGRAM, alt: `${DIAGRAM.alt} אחת` }] })).toEqual(['request-flow: its entry or its picture changed after it was made'])
    expect(reasons({ figures: [PHONE] })).toEqual(['request-flow: it is no longer in data/seo/page-image-cards/blog.js'])
    const renamed = { ...POST, sections: [{ ...POST.sections[0], heading: 'איך Webhook עובד' }, POST.sections[1]] }
    expect(reasons({ posts: [renamed] })).toEqual(['contact-phone: the post has no section "איך זה עובד"'])
    const changedForm = PAGES()
    changedForm.set(TEMPLATE, { path: TEMPLATE, kind: 'template', content: OTHER_HASH })
    expect(reasons({ pages: changedForm })).toEqual([`contact-phone: the form of ${TEMPLATE} changed after its phone figure was captured`])
  })

  it('leaves the cover to its own staleness, and a stale cover leaves the figures inside the text', () => {
    const data = madeRecords().get(POST_PATH)
    expect(withoutStaleFigures(data, POST_PATH, [POST_PATH]).figures.map((figure: any) => figure.id)).toEqual(['contact-phone', 'request-flow'])
    expect(withoutStaleFigures(data, POST_PATH, [`${POST_PATH}#request-flow`, '/blog/other#contact-phone']).figures.map((figure: any) => figure.id))
      .toEqual(['cover', 'contact-phone'])
    expect(withoutStaleFigures(data, POST_PATH, ['/blog/other'])).toBe(data)
    // A post waiting for a render shows none inside its text.
    const waiting = { ...data, pending: { reason: 'r' } }
    expect(withoutStaleFigures(waiting, POST_PATH, []).figures.map((figure: any) => figure.id)).toEqual(['cover'])
    expect(staleBodyFigures({ context: contextOf({ records: new Map([...madeRecords(), [POST_PATH, waiting]]), posts: [withoutQuote('כך עוברת התשובה הלאה')] }) })).toEqual([])
  })

  it('is listed for the build after the pages whose own figures are stale', () => {
    const records = [...madeRecords()].map(([path, data]) => ({ path, file: `${path}.json`, data }))
    const pages = [...PAGES().values()]
    const bodyFigures = [{ key: `${POST_PATH}#request-flow` }]
    expect(stalePageFigures({ records, facts: [], pages, bodyFigures })).toEqual([`${POST_PATH}#request-flow`])
    const changed = pages.map(page => (page.path === POST_PATH ? { ...page, content: OTHER_HASH } : page))
    expect(stalePageFigures({ records, facts: [], pages: changed, bodyFigures })).toEqual([POST_PATH, `${POST_PATH}#request-flow`])
  })
})

describe('the record of a figure inside a post', () => {
  const data = () => madeRecords().get(POST_PATH)
  const errorsWith = (change: (figure: any) => object, id = 'contact-phone') => {
    const record = data()
    record.figures = record.figures.map((figure: any) => (figure.id === id ? change(figure) : figure))
    return validatePageImageData(record, { path: POST_PATH }).join('\n')
  }

  it('keeps the template\'s own file names for a phone, and the post\'s for the rest', () => {
    expect(errorsWith(figure => ({ ...figure, files: files(POST_PATH, 'contact-phone', [390, 780], 2) }))).toContain('belongs to another figure')
    expect(errorsWith(figure => ({ ...figure, files: files(POST_PATH, 'other-figure', [480, 800, 1200], 1536 / 1200) }), 'request-flow')).toContain('belongs to another figure')
  })

  it('says where it sits, how it was made and from what', () => {
    expect(errorsWith(figure => ({ ...figure, id: 'cover' }))).toContain('id cover is taken by the page\'s own cover')
    expect(errorsWith(figure => ({ ...figure, kind: 'photo' }))).toContain('kind must be one of phone, diagram, capture')
    expect(errorsWith(figure => ({ ...figure, sourceType: 'digitalCreation' }))).toContain('a phone is screenCapture')
    expect(errorsWith(figure => ({ ...figure, sourceType: 'screenCapture' }), 'request-flow')).toContain('a diagram is digitalCreation')
    expect(errorsWith(figure => ({ ...figure, inputs: { content: HASH } }))).toContain('inputs.content and inputs.image are the hashes it was made from')
    expect(errorsWith(figure => ({ ...figure, inputs: { content: HASH, image: HASH } }), 'request-flow')).toContain('a diagram keeps the version of its renderer')
    expect(errorsWith(figure => ({ ...figure, link: { to: 'https://example.com', label: 'קישור' } }))).toContain('link is { to, label }, to a path on the site')
    expect(errorsWith(figure => ({ ...figure, caption: '' }))).toContain('no caption')
  })

  it('names the day a capture was taken, the stack and the run it came from, its crop and its hashes', () => {
    const capture = (change: (figure: any) => object) => {
      const record = data()
      record.figures.push(change(importedCapture()))
      return validatePageImageData(record, { path: POST_PATH }).join('\n')
    }
    expect(capture(figure => figure)).toBe('')
    const without = (field: string) => (figure: any) => Object.fromEntries(Object.entries(figure).filter(([key]) => key !== field))
    expect(capture(without('capturedAt'))).toContain('a capture says the day it was taken (capturedAt, YYYY-MM-DD)')
    expect(capture(figure => ({ ...figure, capturedAt: '12.11.2026' }))).toContain('capturedAt, YYYY-MM-DD')
    expect(capture(without('stackCommit'))).toContain('a capture names the full commit of the app stack it was taken on (stackCommit)')
    expect(capture(figure => ({ ...figure, stackCommit: '571eb753d' }))).toContain('the full commit of the app stack')
    expect(capture(without('captureRun'))).toContain('a capture names the capture run its still came from (captureRun)')
    expect(capture(without('crop'))).toContain('a capture keeps the crop it was cut to')
    expect(capture(figure => ({ ...figure, crop: { ...CROP, width: -1 } }))).toContain('a capture keeps the crop it was cut to')
    expect(capture(figure => ({ ...figure, inputs: { content: HASH, image: HASH } }))).toContain('a capture keeps the hashes of the scene that took it and of its importer (inputs.scene, inputs.encoder)')
  })

  it('belongs to a blog post or a template page', () => {
    const record = { ...data(), path: '/features/webhooks' }
    expect(validatePageImageData(record).join('\n')).toContain('only a blog post or a template page shows figures inside its text')
  })

  it('sits at its section\'s end in a post: after is a template page\'s', () => {
    expect(errorsWith(figure => ({ ...figure, after: 'כך עוברת' }), 'request-flow')).toContain('after is the words of an element of its section, on a template page only')
  })
})

describe('the check of the figures inside posts', () => {
  const check = (figures: unknown, { records = madeRecords(), pages = PAGES(), posts = [POST] as any[], diagramRenderer = RENDERER } = {}) => (
    checkBodyFigures({ registry: registryOf(figures), pages, records, posts, templates: {}, diagramRenderer })
  )

  it('passes figures that show what their post says', () => {
    expect(check([PHONE, DIAGRAM])).toEqual({ errors: [], warnings: [] })
  })

  it('fails an entry that cannot be shown as written', () => {
    const errors = (figures: unknown, options = {}) => check(figures, options).errors.join('\n')
    expect(errors([{ ...PHONE, section: 'פרק שאין בפוסט' }, DIAGRAM])).toContain(`page-image-cards/blog.js: ${POST_PATH}: figure contact-phone: section "פרק שאין בפוסט" is not the heading of a section of the post`)
    expect(errors([PHONE, { ...DIAGRAM, alt: 'A webhook flow diagram, drawn in HTML' }])).toContain('figure request-flow: alt is not in Hebrew')
    expect(errors([PHONE, { ...DIAGRAM, caption: '' }])).toContain('figure request-flow: caption is missing')
    expect(errors([PHONE, { ...DIAGRAM, caption: 'תרשים \u00abזרימה\u00bb של הבקשה.' }])).toContain('caption says guillemets')
    expect(errors([PHONE, { ...DIAGRAM, caption: 'תרשים של חיבור ללא קוד, כמו שהפרק מתאר.' }])).toContain('caption says a "no code" claim')
    expect(errors([PHONE, { ...DIAGRAM, link: { to: '/blog/retired-post', label: 'לפוסט שירד' } }])).toContain('link.to /blog/retired-post is not an indexable page')
  })

  it('fails a template that has no phone figure to show', () => {
    const records = madeRecords()
    records.set(TEMPLATE, { ...records.get(TEMPLATE), figures: [] })
    expect(check([PHONE, DIAGRAM], { records }).errors).toEqual([`page-image-cards/blog.js: ${POST_PATH}: figure contact-phone: ${TEMPLATE} has no phone figure`])
  })

  it('fails a diagram too heavy at 800 px, or drawn by an older renderer', () => {
    const heavy = madeRecords()
    const post = heavy.get(POST_PATH)
    post.figures = post.figures.map((figure: any) => (figure.id === 'request-flow'
      ? { ...figure, files: figure.files.map((file: any) => (file.width === 800 && file.type === 'image/webp' ? { ...file, bytes: 41_000 } : file)) }
      : figure))
    expect(check([PHONE, DIAGRAM], { records: heavy }).errors.join('\n')).toMatch(/request-flow: \/img\/figures\/blog\/webhooks-explained-request-flow-800\.\w+\.webp is 41000 bytes; a diagram stays within 40000 at 800 px/)
    expect(check([PHONE, DIAGRAM], { diagramRenderer: 'beefbeefbeef' }).errors).toEqual([`${POST_PATH}#request-flow: drawn by an older diagram renderer (diagram.mjs or encode.mjs changed); run \`npm run seo:images:render -- --only ${POST_PATH}\``])
  })

  it('warns, without failing, about a figure the post hides or does not show yet', () => {
    const missingQuote = check([PHONE, DIAGRAM], { posts: [withoutQuote('כך עוברת התשובה הלאה')] })
    expect(missingQuote.errors).toEqual([])
    expect(missingQuote.warnings).toEqual([`${POST_PATH}#request-flow: the post no longer says "כך עוברת התשובה הלאה", so the post hides it; compare the figure with the post again, fix its quotes (or the figure) in data/seo/page-image-cards/blog.js, then run \`npm run seo:images:render -- --only ${POST_PATH}\``])
    expect(check([PHONE, DIAGRAM, CAPTURE]).warnings).toEqual([`${POST_PATH}#editor-capture: not made yet, so the post does not show it; capture its still (${captureCommand(STILL)}), then run \`npm run seo:images:render -- --only ${POST_PATH} --stills latest\``])
    expect(check([PHONE]).warnings).toEqual([`${POST_PATH}#request-flow: no longer in page-image-cards/blog.js, so the post hides it; run \`npm run seo:images:render -- --only ${POST_PATH}\`, which removes it`])
  })
})

describe('where the site lists the figures inside posts', () => {
  const records = () => [...madeRecords()].map(([path, data]) => ({ path, file: `${path}.json`, data }))

  it('in maps of their own, by id, leaving the page\'s own figures as they were', () => {
    const list = records()
    const post = list.find(record => record.path === POST_PATH)!.data
    expect(figureEntries(list).find(([path]: [string]) => path === POST_PATH)).toEqual([POST_PATH, [post.figures[0].files.at(-1).src]])
    expect(bodyFigureEntries(list)).toEqual([[POST_PATH, [
      ['contact-phone', templatePhone().files[3].src],
      ['request-flow', post.figures[2].files.at(-1).src],
    ]]])
    expect(imageMapSource(list)).toContain('export const PAGE_BODY_FIGURE_IMAGES = Object.freeze({')
    // A post waiting for a render lists none.
    expect(bodyFigureEntries(list.map(record => ({ ...record, data: { ...record.data, pending: { reason: 'r' } } })))).toEqual([])
  })

  it('in the image sitemap, but for those the build found stale', () => {
    const page = { '/blog/a': ['/img/a-cover.webp'], '/blog/b': ['/img/b-cover.webp'] }
    const body = { '/blog/a': [['x', '/img/a-x.webp'], ['y', '/img/a-y.webp']], '/blog/c': [['z', '/img/c-z.webp']] }
    expect(pageSitemapFigures(page, body, [])).toEqual({ '/blog/a': ['/img/a-cover.webp', '/img/a-x.webp', '/img/a-y.webp'], '/blog/b': ['/img/b-cover.webp'], '/blog/c': ['/img/c-z.webp'] })
    expect(pageSitemapFigures(page, body, ['/blog/a#y', '/blog/c#z', '/blog/b'])).toEqual({ '/blog/a': ['/img/a-cover.webp', '/img/a-x.webp'] })
    // A stale cover leaves the figures inside the text listed, as the page shows them.
    expect(pageSitemapFigures(page, body, ['/blog/a'])).toEqual({ '/blog/a': ['/img/a-x.webp', '/img/a-y.webp'], '/blog/b': ['/img/b-cover.webp'], '/blog/c': ['/img/c-z.webp'] })
    expect(pageSitemapFigures(page, { '/blog/b': [['b', '/img/b-cover.webp']] }, undefined)).toEqual({ '/blog/a': ['/img/a-cover.webp'], '/blog/b': ['/img/b-cover.webp'] })

    const urls = attachSitemapImages([{ loc: '/blog/a' }, { loc: '/blog/c' }], pageSitemapFigures(page, body, ['/blog/a#x']), { origin: 'https://formy.co.il', cdnURL: 'https://assets.formy.co.il' })
    expect(urls.map((entry: any) => entry.images?.map((image: any) => image.loc))).toEqual([
      ['https://assets.formy.co.il/img/a-cover.webp', 'https://assets.formy.co.il/img/a-y.webp'],
      ['https://assets.formy.co.il/img/c-z.webp'],
    ])
  })
})

describe('a capture of the product inside a post', () => {
  const actions = (plan: any) => Object.fromEntries(plan.figures.map((figure: any) => [figure.id, `${figure.action}: ${figure.reason}`]))
  const RUN_FOLDER = '/stills/20261112-192329'
  // How a render names the run a capture came from.
  const runFolder = join(STILLS_ROOT, CAPTURE_RUN)
  const RUN = runFolder.startsWith(`${homedir()}/`) ? `~${runFolder.slice(homedir().length)}` : runFolder

  describe('its entry', () => {
    const headings = new Set(POST.sections.map(section => section.heading))
    const errorsOf = (figure: object) => figureEntryErrors(figure, { headings, stillKnown: (still: string) => still === STILL }).join('\n')

    it('names a still a scene takes, and the part of it the post shows', () => {
      expect(errorsOf(CAPTURE)).toBe('')
      expect(errorsOf({ ...CAPTURE, capture: 'no-such-still' })).toContain('capture: no scene of client/scripts/seo/page-images/captures/blog-stills.mjs takes the still no-such-still')
      const { crop: _crop, ...uncropped } = CAPTURE
      expect(errorsOf(uncropped)).toContain('crop is { x, y, width, height }, in CSS px of the still')
      expect(errorsOf({ ...DIAGRAM, crop: CROP })).toContain('crop is for a capture only')
    })

    it('is cut narrow enough to read on a phone', () => {
      expect(cropErrors(CROP)).toEqual([])
      expect(cropErrors({ ...CROP, width: 910 }).join('\n')).toContain('crop is 910 px wide; a capture is 160 to 560 px wide, so its text reads on a phone')
      expect(cropErrors({ ...CROP, height: 1200 }).join('\n')).toContain('crop is 1200 px high; a capture is 60 to 900 px high')
      expect(cropErrors({ ...CROP, x: 1.5 })).toEqual(['crop is in whole CSS px, none below 0'])
      expect(cropErrors({ ...CROP, y: -1 })).toEqual(['crop is in whole CSS px, none below 0'])
      expect(cropErrors([2, 209, 309, 514])).toEqual(['crop is { x, y, width, height }, in CSS px of the still'])
      expect(cropErrors({ ...CROP, scale: 2 })).toEqual(['crop is { x, y, width, height }, in CSS px of the still'])
    })

    it('says that its data is a sample and the day it was captured, and gives no time from the screen', () => {
      expect(errorsOf({ ...CAPTURE, caption: 'צילום מסך של ההגדרות בעורך של Formy, מ-12.11.2026.' })).toContain('a capture\'s caption says that its data is a sample ("נתונים לדוגמה")')
      expect(errorsOf({ ...CAPTURE, caption: 'צילום מסך של ההגדרות בעורך של Formy, עם נתונים לדוגמה.' })).toContain('a capture\'s caption says the day it was captured, as d.m.yyyy')
      expect(errorsOf({ ...CAPTURE, alt: 'טבלת התגובות, והתגובה האחרונה נשלחה ב-17:50' })).toContain('a capture\'s alt does not give the times or dates on the screen')
      expect(errorsOf({ ...CAPTURE, alt: 'טבלת התגובות לסקר, עם תשובות מנובמבר 2026' })).toContain('a capture\'s alt does not give the times or dates on the screen')
    })
  })

  describe('the scene that takes its still', () => {
    const sources = scenarioSources()
    const hashes = (changed = sources) => ['create-logic', 'create-add-field', 'survey-phone'].map(still => stillScenario(still, changed)?.hash)
    const change = (file: 'script' | 'lib' | 'data', from: string, to: string) => {
      const changed = { ...sources, [file]: sources[file].replace(from, to) }
      expect(changed[file], `${file} says ${from}`).not.toBe(sources[file])
      return changed
    }

    it('is found by the still, and hashed with what makes it', () => {
      expect(stillScenario(STILL, sources)).toEqual({ scene: 'create', hash: expect.stringMatching(/^[0-9a-f]{12}$/) })
      const [logic, addField, phone] = hashes()
      expect(addField).toBe(logic)
      expect(phone).not.toBe(logic)
      expect(stillScenario('no-such-still', sources)).toBeNull()
    })

    it('changes with its own scene\'s code and sample data and with the code scenes share, but not with a comment', () => {
      const [create, , survey] = hashes()
      expect(hashes(change('script', 'async function sceneSurvey(ctx) {', '// What the survey shows.\nasync function sceneSurvey(ctx) {'))).toEqual([create, create, survey])
      const [createAfterSurveyCode, , surveyAfterSurveyCode] = hashes(change('script', 'async function sceneSurvey(ctx) {', 'async function sceneSurvey(ctx) {\n  const unused = 1'))
      expect([createAfterSurveyCode === create, surveyAfterSurveyCode === survey]).toEqual([true, false])
      const [createAfterSurveyData, , surveyAfterSurveyData] = hashes(change('data', "title: 'משוב על סדנת האפייה'", "title: 'משוב על הסדנה'"))
      expect([createAfterSurveyData === create, surveyAfterSurveyData === survey]).toEqual([true, false])
      const [createAfterCreateData, , surveyAfterCreateData] = hashes(change('data', "title: 'הרשמה לסדנת אפייה'", "title: 'הרשמה לסדנה'"))
      expect([createAfterCreateData === create, surveyAfterCreateData === survey]).toEqual([false, true])
      const [createAfterLib, , surveyAfterLib] = hashes(change('lib', 'setTimeout(done, ms)', 'setTimeout(done, ms + 0)'))
      expect([createAfterLib === create, surveyAfterLib === survey]).toEqual([false, false])
    })
  })

  describe('its still', () => {
    const manifest = () => ({
      product: { commit: STACK_COMMIT, uncommitted: [] },
      stills: [{
        id: STILL,
        file: `${STILL}.png`,
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: 2,
        capturedAt: '2026-11-12T19:23:53+02:00',
        product: { commit: STACK_COMMIT, worktreeClean: true },
      }],
    })
    const now = { scene: 'create', hash: HASH }
    const problems = (change: (data: any) => void = () => {}, { crop = CROP, then = now as unknown, size = { width: 2560, height: 1600 } } = {}) => {
      const data = manifest()
      change(data)
      return stillProblems(data, STILL, crop, { folder: RUN_FOLDER, scenario: () => then, now, size: () => size }).join('\n')
    }

    it('is a whole still of the run, from a clean checkout, by the scene as it is now', () => {
      expect(problems()).toBe('')
      expect(stillProblems(manifest(), 'survey-phone', CROP, { folder: RUN_FOLDER, scenario: () => now, now, size: () => ({ width: 2560, height: 1600 }) }))
        .toEqual([`${RUN_FOLDER} has no still survey-phone`])
      expect(problems(undefined, { size: { width: 1280, height: 800 } })).toContain(`${STILL}.png is 1280x800 pixels, not its viewport 1280x800 at 2x`)
      expect(problems(undefined, { crop: { ...CROP, x: 1000 } })).toContain('leaves the still\'s 1280x800 viewport')
      expect(problems(data => { data.stills[0].capturedAt = '' })).toContain(`the manifest gives ${STILL} no capture time`)
      expect(problems(data => { data.stills[0].product.commit = '571eb753d' })).toContain(`the manifest gives ${STILL} no commit of the stack`)
      expect(problems(data => { data.stills[0].product.worktreeClean = false })).toContain('was taken from a checkout with uncommitted changes')
      expect(problems(undefined, { then: { scene: 'create', hash: OTHER_HASH } })).toContain('the scene that takes it has changed since; capture it again')
      expect(problems(undefined, { then: null })).toContain('the scene that takes it has changed since; capture it again')
    })

    it('is served at its CSS width and twice it, never wider than its pixels', () => {
      expect(stillWidths(CROP, 2)).toEqual([309, 618])
      expect(stillWidths({ ...CROP, width: 330 }, 3)).toEqual([330, 660])
      expect(stillWidths(CROP, 1)).toEqual([309])
    })
  })

  describe('its files', () => {
    it('are its crop at 1x and 2x, within their budgets, and say the day it was captured', () => {
      expect(captureRecordErrors(POST_PATH, importedCapture())).toEqual([])
      const heavy = importedCapture()
      const budget = stillBudget('avif', heavy.files[0], 1)
      heavy.files[0].bytes = budget + 1
      expect(captureRecordErrors(POST_PATH, heavy)).toEqual([`${POST_PATH}#editor-capture: ${heavy.files[0].src} is ${budget + 1} bytes, over its ${budget} budget; crop it tighter`])
      expect(stillBudget('webp', { width: 618, height: 1028 }, 2) / (618 * 1028)).toBeLessThan(stillBudget('webp', { width: 309, height: 514 }, 1) / (309 * 514))
      expect(captureRecordErrors(POST_PATH, { ...importedCapture(), crop: { ...CROP, width: 310 } }).join('\n'))
        .toContain('a capture\'s files are its crop (310x514) at 1x and 2x')
      expect(captureRecordErrors(POST_PATH, { ...importedCapture(), capturedAt: '2026-11-13' }))
        .toEqual([`${POST_PATH}#editor-capture: its caption says 12.11.2026; it was captured on 13.11.2026 (capturedAt)`])
    })

    it('are the size their record says, read from their own bytes', () => {
      const [path, figure] = [...readPageImageData()].flatMap(({ path, data }: any) => (data.figures || []).filter((entry: any) => entry.kind === 'capture').map((entry: any) => [path, entry]))[0]
      for (const file of figure.files) expect(figureFileSize(readFileSync(publicFile(file.src))), file.src).toEqual({ width: file.width, height: file.height })
      expect(figureFileErrors(path, figure)).toEqual([])
      const small = figure.files.reduce((best: any, file: any) => (file.width < best.width ? file : best))
      const large = figure.files.find((file: any) => file.width > small.width)
      expect(figureFileErrors(path, figure, () => readFileSync(publicFile(small.src))))
        .toContain(`${path}#${figure.id}: ${large.src} is ${small.width}x${small.height} pixels, the record says ${large.width}x${large.height}`)
      // A missing file is check.mjs's to report, with its bytes.
      expect(figureFileErrors(path, figure, () => null)).toEqual([])
      expect(figureFileErrors(path, figure, () => Buffer.from('not an image at all'))).toContain(`${path}#${figure.id}: ${small.src} is not a WebP or an AVIF`)
      expect(figureFileErrors(path, { ...figure, width: small.width, height: small.height }, () => null))
        .toEqual([`${path}#${figure.id}: the record says ${small.width}x${small.height}, its largest file is ${large.width}x${large.height}`])
    })

    it('fail the check when they are not what the record says', () => {
      const records = recordsWith([importedCapture()])
      const check = (readFile: (src: string) => Buffer | null) => checkBodyFigures({ registry: registryOf([CAPTURE]), pages: PAGES(), records, posts: [POST], templates: {}, readFile })
      expect(check(() => null)).toEqual({ errors: [], warnings: [] })
      expect(check(() => Buffer.from('not an image at all')).errors).toHaveLength(4)
    })
  })

  describe('its render', () => {
    const plan = (figures: unknown, { records = recordsWith(), ...options }: Record<string, any> = {}) => (
      actions(planBodyFigures({ context: contextOf({ figures, records }), diagramRenderer: RENDERER, ...options })[0])
    )

    it('imports a new capture from the run it is given, and waits without one', () => {
      expect(plan([CAPTURE], { stills: RUN_FOLDER })).toEqual({ 'editor-capture': 'import: new' })
      expect(plan([CAPTURE])).toEqual({ 'editor-capture': `wait: not imported yet; capture its still (${captureCommand(STILL)}) and import it with --stills <run folder or latest>` })
      expect(parseRenderArgs(['--stills', 'runs/20261112-192329']).stills).toBe(join(process.cwd(), 'runs/20261112-192329'))
      expect(parseRenderArgs([]).stills).toBeNull()
    })

    it('keeps a current capture, cuts it again from its run for a new crop, and takes it again for a new scene', () => {
      const records = recordsWith([importedCapture()])
      expect(plan([CAPTURE], { records, stills: RUN_FOLDER })).toEqual({ 'editor-capture': 'keep: current' })
      expect(plan([CAPTURE], { records, stills: RUN_FOLDER, force: true })).toEqual({ 'editor-capture': 'import: forced' })
      expect(plan([CAPTURE], { records, force: true })).toEqual({ 'editor-capture': 'keep: current' })
      const recropped = { ...CAPTURE, crop: { ...CROP, height: 500 } }
      expect(plan([recropped], { records, stills: RUN_FOLDER })).toEqual({ 'editor-capture': 'import: its crop or importer changed' })
      expect(plan([recropped], { records })).toEqual({ 'editor-capture': `wait: its crop or importer changed; import it again from its run with --stills ${RUN}` })
      const otherScene = recordsWith([importedCapture(CAPTURE, image => ({ ...image, scene: OTHER_HASH }))])
      expect(plan([CAPTURE], { records: otherScene, stills: RUN_FOLDER })).toEqual({ 'editor-capture': 'import: its still or its scene changed' })
      expect(plan([CAPTURE], { records: otherScene }))
        .toEqual({ 'editor-capture': `wait: its still or its scene changed; capture its still (${captureCommand(STILL)}) and import it with --stills <run folder or latest>` })
      const rehashed = importedCapture(CAPTURE, image => ({ ...image, scene: OTHER_HASH, encoder: OTHER_HASH }))
      expect(plan([CAPTURE], { records: recordsWith([rehashed]) })).toEqual({ 'editor-capture': `wait: its crop or importer changed; import it again from its run with --stills ${RUN}` })
    })
  })

  describe('when it no longer is what its entry asks for', () => {
    const stale = (figure: any, definition: any = CAPTURE) => staleBodyFigures({ context: contextOf({ figures: [definition], records: recordsWith([figure]) }) })

    it('hides alone, with the commands that capture or cut it again', () => {
      expect(stale(importedCapture())).toEqual([])
      const [scene] = stale(importedCapture(CAPTURE, image => ({ ...image, scene: OTHER_HASH })))
      expect(scene).toMatchObject({
        key: `${POST_PATH}#editor-capture`,
        reason: `the scene that takes the still ${STILL} (client/scripts/seo/page-images/captures, with its sample data) changed after it was captured`,
        fix: `capture it again (${captureCommand(STILL)}), then run \`npm run seo:images:render -- --only ${POST_PATH} --stills latest\``,
      })
      const [crop] = stale(importedCapture(), { ...CAPTURE, crop: { ...CROP, height: 500 } })
      expect(crop.reason).toBe('its crop changed after it was imported')
      expect(crop.fix).toBe(`run \`npm run seo:images:render -- --only ${POST_PATH} --stills ${RUN}\` (the run it came from; if that folder is gone, or the import finds its scene changed, capture it again (${captureCommand(STILL)}), then run \`npm run seo:images:render -- --only ${POST_PATH} --stills latest\`)`)
      const imported = importedCapture()
      const [importer] = stale({ ...imported, inputs: { ...imported.inputs, encoder: OTHER_HASH } })
      expect(importer).toMatchObject({ reason: 'the importer (still.mjs, captures/scenario.mjs or encode.mjs) changed after it was imported', fix: crop.fix })
      // A new importer may hash the scene its own way: it is cut again from its run first.
      const rehashed = importedCapture(CAPTURE, image => ({ ...image, scene: OTHER_HASH }))
      expect(stale({ ...rehashed, inputs: { ...rehashed.inputs, encoder: OTHER_HASH } })[0]).toMatchObject({ reason: importer.reason, fix: crop.fix })
      const [otherStill] = stale(importedCapture({ ...CAPTURE, capture: 'create-add-field' }))
      expect(otherStill).toMatchObject({ reason: `it was not imported from the still ${STILL}`, fix: scene.fix })
      const [words] = stale(importedCapture(), { ...CAPTURE, alt: `${CAPTURE.alt} אחת` })
      expect(words.reason).toBe('its entry or its picture changed after it was made')
      const shown = withoutStaleFigures(recordsWith([importedCapture()]).get(POST_PATH), POST_PATH, [scene.key])
      expect(shown.figures.map((figure: any) => figure.id)).toEqual(['cover'])
    })
  })
})

describe('a figure inside a template page', () => {
  const PAGE = '/templates/form-501'
  const SECTION = 'מה התבנית ב-Formy עושה, ומה לא'
  const FORM = 'f0f0f0f0f0f0'
  const TEXT = {
    noun: 'page',
    headings: new Set(['מה זה טופס 501', SECTION]),
    sections: new Map([
      ['מה זה טופס 501', ['טופס 501 הוא תביעה של מעסיק.']],
      [SECTION, ['התבנית אוספת אותם בטופס אחד שהמעסיק ממלא גם מהנייד.', 'כל תביעה מגיעה כתגובה נפרדת עם הקבצים שהמעסיק העלה.']],
    ]),
    parts: ['טופס 501 הוא תביעה של מעסיק.', 'התבנית אוספת אותם בטופס אחד שהמעסיק ממלא גם מהנייד.', 'כל תביעה מגיעה כתגובה נפרדת עם הקבצים שהמעסיק העלה.'],
  }
  const FIGURE = {
    id: 'employer-phone',
    section: SECTION,
    after: 'התבנית אוספת אותם בטופס אחד',
    capture: STILL,
    crop: CROP,
    alt: 'הטופס בטלפון של המעסיק, עם פירוט השכר והקבצים שצורפו',
    caption: 'צילום מסך של הטופס ב-Formy, מ-12.11.2026, עם נתונים לדוגמה.',
    quotes: ['שהמעסיק ממלא גם מהנייד'],
  }
  const phone = () => ({ ...templatePhone(), files: files(PAGE, 'phone', [390, 780], 2) })
  const records = (body: object[] = []) => new Map<string, any>([
    [PAGE, { schema: PAGE_IMAGE_SCHEMA, path: PAGE, inputs: { content: HASH, page: HASH }, figures: [phone(), ...body] }],
  ])
  const pages = () => new Map<string, any>([[PAGE, { path: PAGE, kind: 'template', content: HASH }]])
  const contextWith = ({ figures = [FIGURE] as unknown, body = [] as object[], text = TEXT as any, form = FORM } = {}) => bodyFigureContext({
    records: records(body),
    pages: pages(),
    registry: registryOf(undefined),
    posts: [POST],
    templates: { [PAGE]: { figures } },
    templateText: (path: string) => (path === PAGE ? text : null),
    templateForm: (path: string) => (path === PAGE ? form : null),
  })
  const imported = (definition: any = FIGURE) => {
    const image = bodyFigureImage(definition, contextWith(), PAGE)
    return bodyFigureRecord(definition, {
      inputs: { ...bodyFigureInputs(definition, image), scene: image.scene, encoder: image.encoder, form: image.form },
      width: definition.crop.width * 2,
      height: definition.crop.height * 2,
      files: files(PAGE, definition.id, [definition.crop.width, definition.crop.width * 2], definition.crop.height / definition.crop.width, 4000),
      extra: { crop: { ...definition.crop }, capturedAt: '2026-11-12', stackCommit: STACK_COMMIT, captureRun: CAPTURE_RUN },
    })
  }
  const errorsOf = (figure: object) => bodyFigureEntryErrors(PAGE, [figure], { text: TEXT, stillKnown: (still: string) => still === STILL }).join('\n')

  it('is a capture or a diagram, sitting at its section\'s end or just past the element its after names', () => {
    expect(errorsOf(FIGURE)).toBe('')
    expect(errorsOf(Object.fromEntries(Object.entries(FIGURE).filter(([key]) => key !== 'after')))).toBe('')
    expect(errorsOf({ ...FIGURE, after: 'משפט שאינו בפרק' })).toContain(`after: no element of the section "${SECTION}" says "משפט שאינו בפרק"`)
    expect(errorsOf({ ...FIGURE, after: ' התבנית' })).toContain('after is words of the section, with no spaces around them')
    expect(errorsOf({ ...FIGURE, id: 'phone' })).toContain('id phone is the template\'s own phone figure')
    const { capture, crop, ...rest } = FIGURE
    expect(errorsOf({ ...rest, phone: PAGE, link: { to: PAGE, label: 'לעמוד התבנית' } })).toContain('a template page shows its own phone figure already')
    expect(errorsOf({ ...FIGURE, section: 'פרק אחר' })).toContain('section "פרק אחר" is not the heading of a section of the page')
    expect(bodyFigureEntryErrors(PAGE, [FIGURE], { text: null })).toEqual([`${PAGE}: no such template page whose text comes from the repository (data/templates/pages or an owned content file); a figure is checked against the words it sits in`])
  })

  it('is listed only under a template page\'s path', () => {
    expect(templateFigureRegistryErrors({ [PAGE]: { figures: [] } })).toEqual([])
    expect(templateFigureRegistryErrors({ '/blog/x': { figures: [] }, [PAGE]: { figures: [], cover: 1 } })).toEqual([
      'data/seo/template-page-figures.js: /blog/x: is not a template page, /templates/<slug>',
      `data/seo/template-page-figures.js: ${PAGE}: unknown field cover`,
    ])
  })

  it('is made from its still and from the template\'s forms, and waits for a run\'s folder', () => {
    const image = bodyFigureImage(FIGURE, contextWith(), PAGE)
    expect(image.form).toBe(FORM)
    // A post's capture is made as it always was.
    expect(bodyFigureImage(CAPTURE, contextOf({ figures: [CAPTURE] }))).not.toHaveProperty('form')
    expect(bodyFigureImage(FIGURE, contextWith({ form: null as any }), PAGE)).toBeNull()

    const [plan] = planBodyFigures({ context: contextWith(), diagramRenderer: RENDERER })
    expect(plan.path).toBe(PAGE)
    expect(plan.figures.map((figure: any) => figure.action)).toEqual(['wait'])
    const [importing] = planBodyFigures({ context: contextWith(), diagramRenderer: RENDERER, stills: '/stills/run' })
    expect(importing.figures[0]).toMatchObject({ action: 'import', reason: 'new', inputs: { form: FORM, scene: image.scene } })

    const made = contextWith({ body: [imported()] })
    expect(planBodyFigures({ context: made, diagramRenderer: RENDERER })[0].figures[0]).toMatchObject({ action: 'keep' })
    const reformed = contextWith({ body: [imported()], form: 'abcabcabcabc' })
    expect(planBodyFigures({ context: reformed, diagramRenderer: RENDERER, stills: '/stills/run' })[0].figures[0]).toMatchObject({ action: 'import', reason: 'the template\'s form changed' })
  })

  it('keeps where it sits in its record, which the site validates', () => {
    const figure = imported()
    expect(figure).toMatchObject({ id: 'employer-phone', section: SECTION, after: FIGURE.after, kind: 'capture', sourceType: 'screenCapture' })
    const record = { ...records([figure]).get(PAGE) }
    expect(validatePageImageData(record, { path: PAGE })).toEqual([])
    const withFigure = (change: (entry: any) => object) => validatePageImageData({ ...record, figures: [phone(), change(figure)] }, { path: PAGE }).join('\n')
    expect(withFigure(entry => ({ ...entry, inputs: { ...entry.inputs, form: undefined } }))).toContain('a capture on a template page keeps the hash of the template\'s forms it shows (inputs.form)')
    expect(withFigure(entry => ({ ...entry, id: 'phone' }))).toContain('id phone is taken by the template\'s own phone figure')
    expect(withFigure(entry => ({ ...entry, kind: 'phone', source: PAGE }))).toContain('a template page shows its own phone figure, never another\'s')
  })

  it('hides alone when its page stops saying what it shows, or the template\'s form changes', () => {
    const reasons = (options: object) => staleBodyFigures({ context: contextWith({ body: [imported()], ...options }) }).map((entry: any) => `${entry.key}: ${entry.reason}`)
    expect(reasons({})).toEqual([])
    expect(reasons({ form: 'abcabcabcabc' })).toEqual([`${PAGE}#employer-phone: the template's form (data/templates/content) changed after it was captured`])
    const moved = { ...TEXT, sections: new Map([...TEXT.sections].map(([heading, blocks]) => [heading, blocks.map(block => block.replace('התבנית אוספת אותם', 'הטופס אוסף אותם'))])) }
    expect(reasons({ text: moved })).toEqual([`${PAGE}#employer-phone: the section "${SECTION}" no longer says "${FIGURE.after}"`])
    const unsaid = { ...TEXT, parts: TEXT.parts.map(part => part.replace('ממלא גם מהנייד', 'ממלא')) }
    expect(reasons({ text: unsaid })).toEqual([`${PAGE}#employer-phone: the page no longer says "שהמעסיק ממלא גם מהנייד"`])
    expect(reasons({ text: null })).toEqual([`${PAGE}#employer-phone: its page is not an indexable page with images`])
  })

  it('is checked with the rest, and its page says so when it hides it', () => {
    const check = (options: object = {}) => checkBodyFigures({
      registry: registryOf(undefined),
      pages: pages(),
      records: records([imported()]),
      posts: [POST],
      templates: { [PAGE]: { figures: [FIGURE] } },
      templateText: (path: string) => (path === PAGE ? TEXT : null),
      templateForm: () => FORM,
      readFile: () => null,
      ...options,
    })
    expect(check()).toEqual({ errors: [], warnings: [] })
    expect(check({ templateForm: () => 'abcabcabcabc' }).warnings).toEqual([
      `${PAGE}#employer-phone: the template's form (data/templates/content) changed after it was captured, so the page hides it; capture it again (${captureCommand(STILL)}), then run \`npm run seo:images:render -- --only ${PAGE} --stills latest\``,
    ])
    expect(check({ templates: {} }).warnings).toEqual([`${PAGE}#employer-phone: no longer in data/seo/template-page-figures.js, so the page hides it; run \`npm run seo:images:render -- --only ${PAGE}\`, which removes it`])
  })

  it('reads its page as the repository gives it', () => {
    const text = templatePageText(PAGE)
    expect(text?.noun).toBe('page')
    expect(text?.headings.has(SECTION)).toBe(true)
    expect(text?.sections.get(SECTION)?.some((block: string) => block.includes('התבנית אוספת אותם בטופס אחד שהמעסיק ממלא גם מהנייד'))).toBe(true)
    expect(templateFormFiles(PAGE)).toEqual(['client/data/templates/content/form-501.json', 'client/lib/templates/template-content-aliases.js'])
  })

  it('is imported only from a still taken while the template\'s form was the one the checkout has', () => {
    const repo = mkdtempSync(join(tmpdir(), 'formy-still-form-'))
    try {
      const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim()
      const write = (file: string, text: string) => {
        mkdirSync(dirname(join(repo, file)), { recursive: true })
        writeFileSync(join(repo, file), text)
      }
      git('init', '-q')
      for (const file of templateFormFiles(PAGE)) write(file, `${file}\n`)
      git('add', '.')
      git('-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'forms')
      const manifest = { stills: [{ id: 'form-still', product: { commit: git('rev-parse', 'HEAD') } }] }
      expect(stillFormProblem(manifest, 'form-still', PAGE, { repo })).toBeNull()
      write(templateFormFiles(PAGE)[0], '{"changed":true}\n')
      expect(stillFormProblem(manifest, 'form-still', PAGE, { repo })).toMatch(/^form-still was taken when the template's form was as it was at [0-9a-f]{9}, and it is not the same now; capture it again$/)
      expect(stillFormProblem({ stills: [{ id: 'form-still', product: { commit: 'f'.repeat(40) } }] }, 'form-still', PAGE, { repo })).toMatch(/capture it again$/)
      expect(stillFormProblem({ stills: [{ id: 'form-still', product: {} }] }, 'form-still', PAGE, { repo })).toBeNull()
    } finally {
      rmSync(repo, { recursive: true, force: true })
    }
  })
})
