import { describe, expect, it } from 'vitest'
import {
  PAGE_COVER_FIGURE_ID,
  PAGE_FIGURE_TYPES,
  pageCardFileName,
  pageFigureFileName,
  pageImageFamily,
  pageImageStem,
  validatePageImageData,
} from '../../lib/seo/page-images.js'
import { cardHtml, cardText, codeFontSize, codeLayout, keepTogether } from '../../scripts/seo/page-images/card.mjs'
import {
  cardEntryErrors,
  cardFooter,
  cardImagePages,
  cardRegistry,
  checkCardEntries,
  heroWords,
  pageWords,
  wordFacts,
} from '../../scripts/seo/page-images/families/cards.mjs'
import { coverEntries, coverMapSource, drawnWords } from '../../scripts/seo/page-images/lib.mjs'

const HASH = 'a1b2c3d4e5f6'
const OTHER_HASH = '0123456789ab'

const errorsOf = (path: string, entry: object) => cardEntryErrors(path, entry).join('\n')

function coverFor(path: string, { caption }: { caption?: string } = {}) {
  const files = [480, 800, 1200].flatMap(width => (['avif', 'webp'] as const).map(format => ({
    src: pageFigureFileName(path, PAGE_COVER_FIGURE_ID, width, format === 'avif' ? HASH : OTHER_HASH, format),
    type: PAGE_FIGURE_TYPES[format],
    width,
    height: Math.round(width * 630 / 1200),
    bytes: 1000,
  })))
  return {
    id: PAGE_COVER_FIGURE_ID,
    alt: 'איך בונים טופס הצהרת בריאות. מדריך בבלוג של Formy.',
    ...(caption ? { caption } : {}),
    width: 1200,
    height: 630,
    sourceType: 'composite',
    files,
  }
}

function blogData(path: string, figure = coverFor(path)) {
  return {
    schema: 1,
    path,
    inputs: { content: HASH },
    card: {
      src: pageCardFileName(path, HASH),
      type: 'image/jpeg',
      width: 1200,
      height: 630,
      bytes: 1000,
      sourceType: 'composite',
      alt: figure.alt,
    },
    figures: [figure],
  }
}

describe('the entries of other pages\' cards', () => {
  it('takes each page once, by its normalized path', () => {
    const { entries, errors } = cardRegistry({
      blog: { '/blog/a': { kicker: 'מדריך', headline: 'כותרת ראשונה' }, '/blog/b/': { kicker: 'מדריך', headline: 'כותרת שנייה' } },
      help: { '/blog/a': { kicker: 'עזרה', headline: 'כותרת שלישית' } },
    })
    expect([...entries.keys()]).toEqual(['/blog/a', '/blog/b'])
    expect(errors.join('\n')).toContain('/blog/b/ is not written as /blog/b')
    expect(errors.join('\n')).toContain('/blog/a is also in blog.js')
  })

  it('keeps the words short, plain and inside what Formy can claim', () => {
    expect(errorsOf('/help/x', { kicker: 'מרכז העזרה', headline: 'איך משתפים טופס בוואטסאפ' })).toBe('')
    expect(errorsOf('/help/x', { kicker: 'מרכז העזרה', headline: 'התראה בוואטסאפ על כל תגובה' })).toContain('a WhatsApp message Formy does not send')
    expect(errorsOf('/help/x', { kicker: 'מרכז העזרה', headline: 'Formy שולחת את הטופס בוואטסאפ' })).toContain('a WhatsApp message Formy does not send')
    expect(errorsOf('/help/x', { kicker: 'מרכז העזרה', headline: 'התראת SMS על כל תגובה חדשה' })).toBe('')
    expect(errorsOf('/help/x', { kicker: 'מרכז העזרה', headline: 'תזכורות SMS לפני התור' })).toContain('an SMS use Formy does not offer')
    expect(errorsOf('/help/x', { kicker: 'מרכז העזרה', headline: 'טופס ללא קוד' })).toContain('a "no code" claim')
    expect(errorsOf('/help/x', { kicker: 'מרכז העזרה', headline: 'בונים טפסים בחינם' })).toContain('a price claim')
    expect(errorsOf('/help/x', { kicker: 'מרכז העזרה', headline: 'חתימה עם תוקף משפטי' })).toContain('a legal-standing claim')
    expect(errorsOf('/help/x', { kicker: 'מרכז העזרה', headline: 'הכלי הטוב ביותר לטפסים' })).toContain('a ranking')
    expect(errorsOf('/help/x', { kicker: 'מרכז העזרה', headline: '\u00abטופס\u00bb במרכאות' })).toContain('guillemets')
    expect(errorsOf('/help/x', { kicker: 'מרכז העזרה', headline: 'איך משתפים טופס.' })).toContain('ends with a period')
    expect(errorsOf('/help/x', { kicker: 'מרכז העזרה', headline: 'א'.repeat(45) })).toContain('headline is 45 characters')
    expect(errorsOf('/help/x', { kicker: 'מרכז העזרה', headline: 'How to share a form' })).toContain('headline is not in Hebrew')
    expect(errorsOf('/help/x', { kicker: 'מרכז העזרה', headline: 'איך משתפים טופס', color: 'red' })).toContain('unknown field color')
  })

  it('writes the developer docs in English, and only them', () => {
    expect(errorsOf('/developers/api', { kicker: 'Developers', headline: 'Formy REST API', lang: 'en' })).toBe('')
    expect(errorsOf('/developers/api', { kicker: 'Developers', headline: 'Formy REST API' })).toContain('the developer docs are in English')
    expect(errorsOf('/help/x', { kicker: 'Help', headline: 'Sharing a form', lang: 'en' })).toContain('only the developer docs are in English')
  })

  it('shows only what is real: Formy\'s templates, its own screenshots, or code from the page', () => {
    const entry = (visual: object) => ({ kicker: 'מדריך', headline: 'איך בונים טופס הרשמה', visual })
    expect(errorsOf('/blog/x', entry({ phone: '/templates/event-registration' }))).toBe('')
    expect(errorsOf('/blog/x', entry({ phones: ['/templates/a'] }))).toContain('two or three template pages')
    expect(errorsOf('/blog/x', entry({ phones: ['/templates/a', '/templates/a'] }))).toContain('lists a template twice')
    expect(errorsOf('/blog/x', entry({ phone: '/blog/other' }))).toContain('is not a template page')
    expect(errorsOf('/blog/x', entry({ shot: '/img/templates/photo-1560518883-ce09059eeffa.jpg', alt: 'בית ומפתחות על שולחן' })))
      .toContain('is not a product screenshot')
    expect(errorsOf('/blog/x', entry({ shot: '/img/product/editor.png', alt: 'צילום מסך של עורך הטפסים' })))
      .toContain('starts with "צילום מסך"')
    expect(errorsOf('/blog/x', entry({ shot: '/img/product/editor.png', alt: 'עורך הטפסים של Formy', crop: [0, 0, 300, 600] })))
      .toContain('visual crop is 0.50:1')
    expect(errorsOf('/blog/x', entry({ phone: '/templates/a', shot: '/img/product/editor.png' }))).toContain('it takes one of phone, phones, shot or code')
    expect(errorsOf('/blog/x', entry({ code: 'GET /forms', alt: 'a request' }))).toContain('code is for the English developer docs')
    const api = (code: string) => errorsOf('/developers/x', { kicker: 'Developers', headline: 'The Formy REST API', lang: 'en', visual: { code, alt: 'the start of a response' } })
    expect(api('{\n  "id": 2,')).toContain('visual code stops partway')
    expect(api('{\n  "id": 2,\n  \u2026\n}')).toBe('')
    expect(errorsOf('/blog/x', { kicker: 'מדריך', headline: 'איך בונים טופס הרשמה', sub: 'שורה שנייה של מילים', visual: { phone: '/templates/a' } }))
      .toContain('sub is only for a card of words')
  })

  it('fails an entry for a template\'s own page, a page that keeps its own image, and two cards that say the same', () => {
    const registry = cardRegistry({
      x: {
        '/templates/appointment-request': { kicker: 'תבנית', headline: 'בקשת תור' },
        '/videos/intro': { kicker: 'סרטון', headline: 'סרטון היכרות' },
        '/blog/gone': { kicker: 'מדריך', headline: 'פוסט שירד' },
        '/blog/a': { kicker: 'מדריך', headline: 'אותה כותרת בדיוק' },
        '/blog/b': { kicker: 'מדריך', headline: 'אותה כותרת בדיוק' },
      },
    })
    const pages = cardImagePages({
      pages: [{ url: '/videos/intro', family: 'videos' }, { url: '/blog/a', family: 'blog' }, { url: '/blog/b', family: 'blog' }],
      records: [],
      facts: [],
      registry,
    })
    const { errors, warnings } = checkCardEntries({ registry, pages })
    expect(errors.join('\n')).toContain('/templates/appointment-request is a template\'s page')
    expect(errors.join('\n')).toContain('/videos/intro keeps its own share image')
    expect(errors.join('\n')).toContain('/blog/b has the kicker and headline of /blog/a')
    expect(warnings.join('\n')).toContain('/blog/gone is not an indexable page')
  })
})

describe('the pages that get a card from an entry', () => {
  const registry = cardRegistry({
    blog: {
      '/blog/health-declaration-form': { kicker: 'מדריך', headline: 'איך בונים טופס הצהרת בריאות', visual: { phone: '/templates/form-250' } },
      '/blog/form-161-explained': { kicker: 'טפסים ממשלתיים', headline: 'טופס 161: הודעה על פרישה' },
    },
    site: { '/': { kicker: 'Formy', headline: 'טפסים דיגיטליים בעברית' } },
  })
  const pages = cardImagePages({
    pages: [
      { url: '/blog', family: 'hubs' },
      { url: '/blog/health-declaration-form', family: 'blog' },
      { url: '/blog/new-post', family: 'blog' },
      { url: '/blog/form-161-explained', family: 'blog' },
      { url: '/videos/intro', family: 'videos' },
      { url: '/', family: 'hubs' },
      { url: '/templates/appointment-request', family: 'templates' },
      { url: '/solutions/forms-for-clinics', family: 'solutions' },
    ],
    records: [],
    facts: [],
    registry,
  })
  const byPath = Object.fromEntries(pages.map(page => [page.path, page]))

  it('leaves a template\'s own page to its template, a video page to its poster, and a noindex page out', () => {
    expect(byPath['/templates/appointment-request']).toBeUndefined()
    expect(byPath['/solutions/forms-for-clinics']).toBeUndefined()
    expect(byPath['/videos/intro'].excluded).toContain('poster')
    expect(byPath['/videos/intro'].missing).toBeNull()
  })

  it('names a page with no entry yet, which keeps the image it had', () => {
    expect(byPath['/blog/new-post'].missing).toContain('no entry')
    expect(byPath['/blog/new-post'].content).toBeNull()
  })

  it('gives a blog post a cover, a government form and its article the gold kicker, and a footer that names the hub', () => {
    const post = byPath['/blog/health-declaration-form']
    expect(post.cover).toBe(true)
    expect(post.accent).toBe('gov')
    // The tax and National Insurance guides are out of the index since 2026-11-26, so they get no card.
    expect(byPath['/blog/form-161-explained']).toBeUndefined()
    expect(byPath['/blog/new-post'].accent).toBe('brand')
    expect(post.footer).toBe('formy.co.il/blog')
    expect(post.sources.problems).toEqual(['/templates/form-250 has no phone screenshot to show'])
    expect(byPath['/'].footer).toBe('formy.co.il')
    expect(byPath['/blog'].cover).toBe(false)
    expect(cardFooter('/partners/terms', new Set(['/partners/terms']))).toBe('formy.co.il/partners/terms')
  })

  it('draws a card again when its entry, or what it shows, changes', () => {
    const again = (entry: object) => cardImagePages({
      pages: [{ url: '/', family: 'hubs' }],
      records: [],
      facts: [],
      registry: cardRegistry({ site: { '/': entry } }),
    })[0].content
    expect(again({ kicker: 'Formy', headline: 'טפסים דיגיטליים בעברית' })).toBe(byPath['/'].content)
    expect(again({ kicker: 'Formy', headline: 'טפסים דיגיטליים' })).not.toBe(byPath['/'].content)
  })
})

describe('the words on and about a card', () => {
  const facts = (path: string, entry: object, names: string[] = []) => ({ kind: 'card', path, cover: /^\/blog\/[^/]+$/.test(path), entry, names })

  it('says what the card shows, after the headline', () => {
    const words = pageWords(facts('/blog/x', { kicker: 'מדריך', headline: 'איך בונים טופס הרשמה לאירוע', visual: { phone: '/templates/event-registration' } }, ['טופס הרשמה לאירוע']))
    expect(words.card).toEqual({
      kicker: 'מדריך',
      headline: 'איך בונים טופס הרשמה לאירוע',
      alt: 'איך בונים טופס הרשמה לאירוע. מדריך בבלוג של Formy, עם צילום מסך של התבנית "טופס הרשמה לאירוע" בטלפון.',
    })
    expect(words.figures).toEqual({ [PAGE_COVER_FIGURE_ID]: { alt: words.card.alt } })
  })

  it('names two or three templates as a Hebrew list', () => {
    const { card } = pageWords(facts('/solutions/forms-for-clinics', { kicker: 'מרפאות', headline: 'טפסים למרפאות', visual: { phones: ['/templates/a', '/templates/b'] } }, ['טופס קליטת מטופל', 'הצהרת בריאות']))
    expect(card.alt).toBe('טפסים למרפאות. פתרון של Formy, עם שתי תבניות בטלפון: "טופס קליטת מטופל" ו"הצהרת בריאות".')
    // The quotes end each name, so a name with its own comma or "או" takes no comma before "ו".
    const hub = pageWords(facts('/templates', { kicker: 'תבניות', headline: 'מאגר תבניות טפסים', visual: { phones: ['/templates/a', '/templates/b', '/templates/c'] } }, ['נספח הארכת חוזה שכירות', 'הסכם שירות ותחזוקה תקופתית', 'בקשה לעיון, תיקון או מחיקה של מידע אישי']))
    expect(hub.card.alt).toBe('מאגר תבניות טפסים. אוסף תבניות של Formy, עם שלוש תבניות בטלפון: "נספח הארכת חוזה שכירות", "הסכם שירות ותחזוקה תקופתית" ו"בקשה לעיון, תיקון או מחיקה של מידע אישי".')
  })

  it('calls a template by the title its figure gives the form, not the heading of its first section', () => {
    const records = [{ path: '/templates/work-log', file: 'r', data: { figures: [{ id: 'phone', files: [{ src: '/img/figures/templates/work-log-phone-780.0123456789ab.webp', type: 'image/webp', width: 780 }] }] } }]
    const known = [{ path: '/templates/work-log', file: 'f', data: { facts: { name: 'תבנית לטופס יומן עבודה דיגיטלי', form: { title: 'פרטי יום העבודה', formTitle: 'טופס יומן עבודה', labels: [] } } } }]
    const [page] = cardImagePages({
      pages: [{ url: '/blog/x', family: 'blog' }],
      records,
      facts: known,
      registry: cardRegistry({ blog: { '/blog/x': { kicker: 'מדריך', headline: 'איך מתעדים יום עבודה', visual: { phone: '/templates/work-log' } } } }),
    })
    expect(page.sources.names).toEqual(['טופס יומן עבודה'])
  })

  it('reads a card of words with its second line, and does not repeat a noun the headline says', () => {
    const { card, figures } = pageWords(facts('/features', { kicker: 'היכולות', headline: 'היכולות של Formy', sub: 'שדות, חתימות, תנאים ותשלומים' }))
    expect(card).toEqual({ kicker: 'היכולות', headline: 'היכולות של Formy', sub: 'שדות, חתימות, תנאים ותשלומים', alt: 'היכולות של Formy. שדות, חתימות, תנאים ותשלומים.' })
    expect(figures).toEqual({})
  })

  it('writes the developer docs\' alt text in English, from the code they show', () => {
    const { card } = pageWords(facts('/developers/api', { kicker: 'Developers', headline: 'The Formy REST API', lang: 'en', visual: { code: 'GET /forms', alt: 'a request that lists your forms' } }))
    expect(card.alt).toBe('The Formy REST API. Formy developer docs, with a request that lists your forms.')
  })

  it('keeps what it needs to word the card again without a browser', () => {
    const page = { path: '/blog/x', cover: true, entry: { kicker: 'מדריך', headline: 'איך בונים טופס' }, sources: { names: [] } }
    expect(wordFacts(page)).toEqual({ kind: 'card', path: '/blog/x', cover: true, entry: page.entry, names: [] })
    expect(drawnWords({ kicker: 'א', headline: 'ב', alt: 'ג' })).toEqual({ kicker: 'א', headline: 'ב' })
    expect(drawnWords({ kicker: 'א', headline: 'ב', sub: 'ד' })).toEqual({ kicker: 'א', headline: 'ב', sub: 'ד' })
  })
})

describe('a page\'s hero', () => {
  const pair = ['/templates/a', '/templates/b']
  const entryWith = (hero: unknown) => ({ kicker: 'סוכנויות', headline: 'טפסים לסוכנויות', visual: { phones: pair }, hero })
  const heroErrorsOf = (path: string, hero: unknown) => cardEntryErrors(path, entryWith(hero)).filter(message => message.includes('hero')).join('\n')

  it('belongs to a solution page or the government forms hub, and shows two or three templates, each once', () => {
    expect(cardEntryErrors('/solutions/agency-forms', entryWith({ phones: pair }))).toEqual([])
    expect(heroErrorsOf('/templates/israeli-government-forms', { phones: ['/templates/form-501', '/templates/form-116', '/templates/form-250'] })).toBe('')
    expect(heroErrorsOf('/blog/x', { phones: pair })).toContain('hero is only for a page that shows one beside its title')
    expect(heroErrorsOf('/templates', { phones: pair })).toContain('hero is only for')
    expect(heroErrorsOf('/solutions/agency-forms', 'x')).toContain('hero is not an object')
    expect(heroErrorsOf('/solutions/agency-forms', { phones: ['/templates/a'] })).toContain('hero phones lists two or three template pages')
    expect(heroErrorsOf('/solutions/agency-forms', { phones: [...pair, '/templates/c', '/templates/d'] })).toContain('two or three')
    expect(heroErrorsOf('/solutions/agency-forms', { phones: ['/templates/a', '/templates/a'] })).toContain('hero phones lists a template twice')
    expect(heroErrorsOf('/solutions/agency-forms', { phones: ['/templates/a', '/blog/b'] })).toContain('hero /blog/b is not a template page')
    expect(heroErrorsOf('/solutions/agency-forms', { phones: pair, phone: '/templates/c' })).toContain('hero has an unknown field phone')
  })

  it('is no other page\'s hero, in any order', () => {
    const registry = cardRegistry({
      solutions: {
        '/solutions/a': { kicker: 'מרפאות', headline: 'טפסים למרפאות', hero: { phones: pair } },
        '/solutions/b': { kicker: 'בתי ספר', headline: 'טפסים לבתי ספר', hero: { phones: [...pair].reverse() } },
        '/solutions/c': { kicker: 'עמותות', headline: 'טפסים לעמותות', hero: { phones: ['/templates/c', ...pair] } },
      },
    })
    const pages = cardImagePages({
      pages: ['/solutions/a', '/solutions/b', '/solutions/c'].map(url => ({ url, family: 'solutions' })),
      records: [],
      facts: [],
      registry,
      templatePages: [],
    })
    const errors = checkCardEntries({ registry, pages }).errors
    expect(errors).toEqual(['page-image-cards/solutions.js: /solutions/b has the hero of /solutions/a'])
    expect(pages[0].heroSources.problems).toEqual(['/templates/a has no phone screenshot to show', '/templates/b has no phone screenshot to show'])
  })

  it('leads with a template whose screen opens with a title, and one no other hero leads with', () => {
    const registry = cardRegistry({
      solutions: {
        '/solutions/a': { kicker: 'מרפאות', headline: 'טפסים למרפאות', hero: { phones: ['/templates/a', '/templates/b'] } },
        '/solutions/b': { kicker: 'בתי ספר', headline: 'טפסים לבתי ספר', hero: { phones: ['/templates/a', '/templates/c'] } },
        '/solutions/c': { kicker: 'עמותות', headline: 'טפסים לעמותות', hero: { phones: ['/templates/d', '/templates/b'] } },
        // A template not captured yet is judged once it is.
        '/solutions/d': { kicker: 'רואי חשבון', headline: 'טפסים לרואי חשבון', hero: { phones: ['/templates/e', '/templates/b'] } },
      },
    })
    const captured = (title: string | null) => ({ facts: { name: 'תבנית', form: { title, labels: [] } } })
    const pages = cardImagePages({
      pages: ['/solutions/a', '/solutions/b', '/solutions/c', '/solutions/d'].map(url => ({ url, family: 'solutions' })),
      records: [],
      facts: [
        { path: '/templates/a', data: captured('טופס קליטת מטופל') },
        { path: '/templates/d', data: captured(null) },
      ],
      registry,
      templatePages: [],
    })
    expect(pages.map(page => page.heroSources.frontTitle)).toEqual(['טופס קליטת מטופל', 'טופס קליטת מטופל', null, undefined])
    expect(checkCardEntries({ registry, pages }).errors).toEqual([
      'page-image-cards/solutions.js: /solutions/b leads its hero with /templates/a, as /solutions/a does; lead with a template no other hero leads with',
      'page-image-cards/solutions.js: /solutions/c leads its hero with /templates/d, whose first screen opens with no title; lead with a template whose screen opens with its title',
    ])
  })

  it('draws its page again when a template it shows changes, and leaves a page with no hero as it was', () => {
    const registry = cardRegistry({
      solutions: {
        '/solutions/a': { kicker: 'מרפאות', headline: 'טפסים למרפאות', visual: { phones: pair }, hero: { phones: pair } },
        '/solutions/b': { kicker: 'בתי ספר', headline: 'טפסים לבתי ספר', visual: { phones: pair } },
      },
    })
    const contentWith = (content: string) => Object.fromEntries(cardImagePages({
      pages: [{ url: '/solutions/a', family: 'solutions' }, { url: '/solutions/b', family: 'solutions' }],
      records: [],
      facts: [],
      registry,
      templatePages: [{ path: '/templates/a', content }, { path: '/templates/b', content: 'b1' }],
    }).map(page => [page.path, page.content]))
    const before = contentWith('a1')
    expect(contentWith('a1')).toEqual(before)
    expect(contentWith('a2')['/solutions/a']).not.toBe(before['/solutions/a'])
    expect(contentWith('a2')['/solutions/b']).toBe(before['/solutions/b'])
  })

  it('names the templates it shows in its alt text, and says the government forms themselves are filed as each authority set', () => {
    // The caption, under the image for everyone, does not read the names out
    // a second time after the alt text.
    expect(heroWords({ phones: pair }, ['טופס קליטת מטופל', 'הצהרת בריאות'])).toEqual({
      alt: 'שתי תבניות של Formy בטלפון: "טופס קליטת מטופל" ו"הצהרת בריאות"',
      caption: 'כך נראות בטלפון התבניות האלה, עוד לפני שתשנו בהן משהו.',
    })
    const government = heroWords({ phones: ['/templates/form-501', '/templates/form-116', '/templates/form-250'] }, ['תביעה לדמי לידה', 'בקשה לפריסת מס', 'הצהרת בריאות'])
    expect(government?.alt).toBe('שלוש תבניות של Formy בטלפון: "תביעה לדמי לידה", "בקשה לפריסת מס" ו"הצהרת בריאות"')
    expect(government?.caption).toBe('כך נראות בטלפון התבניות של Formy לטופס 501, לטופס 116 ולטופס 250, עוד לפני שתשנו בהן משהו. את הטפסים הרשמיים עצמם מגישים בדרך שכל רשות קבעה.')
    // A hero that shows any other template takes the plain caption.
    expect(heroWords({ phones: ['/templates/form-501', '/templates/a'] }, ['א', 'ב'])?.caption).toBe('כך נראות בטלפון התבניות האלה, עוד לפני שתשנו בהן משהו.')
    expect(heroWords({ phones: pair }, [])).toBeNull()
    expect(heroWords(undefined, ['א', 'ב'])).toBeNull()
  })

  it('keeps the names of its templates beside the card\'s, so its words can be written again without a browser', () => {
    const entry = entryWith({ phones: pair })
    const page = { path: '/solutions/a', cover: false, entry, sources: { names: ['א', 'ב'] }, heroSources: { names: ['א', 'ב'] } }
    expect(wordFacts(page)).toEqual({ kind: 'card', path: '/solutions/a', cover: false, entry, names: ['א', 'ב'], heroNames: ['א', 'ב'] })
    expect(wordFacts({ ...page, entry: { ...entry, hero: undefined } })).not.toHaveProperty('heroNames')
    expect(pageWords(wordFacts(page)).figures).toEqual({ hero: heroWords(entry.hero, ['א', 'ב']) })
  })
})

describe('a card\'s page', () => {
  it('is right to left in Hebrew and left to right in English', () => {
    expect(cardHtml({ kicker: 'מדריך', headline: 'איך בונים טופס' })).toContain('<html lang="he" dir="rtl">')
    expect(cardHtml({ kicker: 'Developers', headline: 'REST API', lang: 'en', visual: { kind: 'code', code: 'GET /forms' } })).toContain('<html lang="en" dir="ltr">')
  })

  it('draws a template page\'s card as before, and marks a card of words alone with the logo\'s asterisk', () => {
    const words = cardHtml({ kicker: 'תבנית', headline: 'בקשת תור', footer: 'formy.co.il/templates' })
    expect(words).not.toMatch(/class="(?:fan|panel|code)"/)
    expect(words).toContain('width: 820px;')
    expect(words).toContain('class="mark"')
    expect(words).toContain('font-size: 84px;')
    const template = cardHtml({ kicker: 'תבנית', headline: 'בקשת תור', footer: 'formy.co.il/templates', shot: Buffer.from('png') })
    expect(template).toContain('class="phone"')
    expect(template).not.toContain('mark')
    expect(template).toContain('width: 600px;')
    expect(template).toContain('font-size: 72px;')
  })

  it('escapes the code it shows', () => {
    expect(cardHtml({ kicker: 'Developers', headline: 'Webhooks', lang: 'en', visual: { kind: 'code', code: '<script>' } })).toContain('&lt;script&gt;')
  })

  it('sets short code large and long code small enough to fit the panel', () => {
    expect(codeFontSize('await form.nextPage()\nawait form.submit()')).toBe(26)
    expect(codeFontSize('x'.repeat(36))).toBe(22)
    expect(codeFontSize('x'.repeat(42))).toBe(19)
    expect(codeFontSize(Array(12).fill('x').join('\n'))).toBe(22)
    expect(cardHtml({ kicker: 'Developers', headline: 'Embed', lang: 'en', visual: { kind: 'code', code: 'form.submit()' } })).toContain('font-size: 26px;')
  })

  it('keeps a number with its word and a short lead word with the next, without chains', () => {
    expect(keepTogether('טופס 161: הודעה על פרישה')).toBe('טופס\u00A0161: הודעה על\u00A0פרישה')
    expect(keepTogether('מה לא לשכוח')).toBe('מה לא\u00A0לשכוח')
    // "על כל" is a set phrase, so a line never ends on its "על".
    expect(keepTogether('התראה על כל תגובה')).toBe('התראה על\u00A0כל\u00A0תגובה')
    expect(keepTogether('תשובות נכנסות ל-Google Sheets')).toBe('תשובות נכנסות ל-Google\u00A0Sheets')
    expect(keepTogether('Embed a form with the JavaScript SDK', 'en')).toBe('Embed a\u00A0form with the\u00A0JavaScript SDK')
    expect(cardHtml({ kicker: 'מדריך', headline: 'איך בונים טופס', sub: 'מה בודקים לפני' })).toContain('מה\u00A0בודקים לפני')
    // Set phrases stay whole, also behind a prefix letter ("מהצעת מחיר").
    expect(keepTogether('עבודה מקצה לקצה ב-Formy')).toBe('עבודה מקצה\u00A0לקצה ב-Formy')
    expect(keepTogether('מהצעת מחיר ועד חוזה שכירות')).toBe('מהצעת\u00A0מחיר ועד\u00A0חוזה\u00A0שכירות')
    expect(keepTogether('טופס יומן עבודה דיגיטלי')).toBe('טופס יומן\u00A0עבודה דיגיטלי')
    // A construct phrase ("צרכי הדרכה") never ends a line on its first word.
    expect(keepTogether('טופס ראיון עזיבה לעובדים')).toBe('טופס ראיון\u00A0עזיבה לעובדים')
    expect(keepTogether('טופס מיפוי צרכי הדרכה ופיתוח')).toBe('טופס מיפוי צרכי\u00A0הדרכה ופיתוח')
    expect(keepTogether('סקר שביעות רצון מטופלים')).toBe('סקר שביעות\u00A0רצון מטופלים')
    expect(keepTogether('קיים, תיעוד החתימה ומתי להישאר')).toBe('קיים, תיעוד\u00A0החתימה ומתי\u00A0להישאר')
    // A name of three words is two overlapping pairs.
    expect(keepTogether('Formy מול Adobe Acrobat Sign')).toBe('Formy מול\u00A0Adobe\u00A0Acrobat\u00A0Sign')
    // "רק", "כמה" and "דרך" lead into the next word; "רק אחרי" stays whole.
    expect(keepTogether('קוד המעקב נטען רק אחרי שהממלא מאשר')).toBe('קוד המעקב נטען רק\u00A0אחרי\u00A0שהממלא מאשר')
    expect(keepTogether('כמה צפו, כמה שלחו')).toBe('כמה\u00A0צפו, כמה\u00A0שלחו')
    expect(keepTogether('חיבור טופס ל-Notion דרך Webhook או Make')).toBe('חיבור טופס ל-Notion דרך\u00A0Webhook או\u00A0Make')
    // Of two lead words in a row only the second binds, so a pair whose first
    // word must not end a line is a set phrase.
    expect(keepTogether('לא רק טפסים')).toBe('לא\u00A0רק\u00A0טפסים')
    expect(keepTogether('שליחה עם כמה חותמים')).toBe('שליחה עם\u00A0כמה\u00A0חותמים')
  })

  it('never breaks a hyphenated word at its hyphen, and leaves the punctuation after it outside', () => {
    expect(cardText('Send a filled-in document', 'en')).toBe('Send a\u00A0<span class="nw">filled-in</span> document')
    expect(cardText('בודקים DNS ו-HTTPS לפני')).toBe('בודקים DNS <span class="nw">ו-HTTPS</span> לפני')
    expect(cardText('Re-send: a <test> & "e-mail",', 'en')).toBe('<span class="nw">Re-send</span>: a\u00A0&lt;test&gt; &amp; <span class="nw">&quot;e-mail</span>&quot;,')
    expect(cardHtml({ kicker: 'Developers', headline: 'Send a filled-in document', lang: 'en' })).toContain('<span class="nw">filled-in</span>')
  })

  it('narrows the code panel to short code and gives the words the room', () => {
    expect(codeLayout('await form.nextPage()\nawait form.submit()')).toEqual({ size: 26, width: 428, text: 600 })
    expect(codeLayout('x'.repeat(42))).toEqual({ size: 19, width: 539, text: 489 })
    const html = cardHtml({ kicker: 'Developers', headline: 'Embed', lang: 'en', visual: { kind: 'code', code: 'form.submit()' } })
    expect(html).toContain('width: 428px;')
    expect(html).toContain('width: 600px;')
  })
})

describe('a blog post\'s cover', () => {
  const path = '/blog/health-declaration-form'

  it('is a figure with alt text and no caption', () => {
    expect(validatePageImageData(blogData(path), { path })).toEqual([])
    const captioned = blogData(path, coverFor(path, { caption: 'כיתוב' }))
    expect(validatePageImageData(captioned, { path }).join('\n')).toContain('cover')
  })

  it('reaches the blog\'s list at the list\'s widths', () => {
    const records = [{ path, file: 'x', data: blogData(path) }]
    const [[listed, entry]] = coverEntries(records)
    expect(listed).toBe(path)
    expect(entry.width).toBe(1200)
    expect(entry.files.map((file: { width: number }) => file.width)).toEqual([480, 480, 800, 800])
    expect(coverMapSource(records)).toContain('export const PAGE_COVERS = Object.freeze({')
    expect(coverMapSource([])).toContain('export const PAGE_COVERS = Object.freeze({})')
  })
})

describe('page image names of the other families', () => {
  it('turns an underscore in a path into a hyphen, so the industry pages have file names', () => {
    expect(pageImageFamily('/templates/industries/real_estate_forms')).toBe('templates')
    expect(pageImageStem('/templates/industries/real_estate_forms')).toBe('industries--real-estate-forms')
    expect(pageCardFileName('/templates/industries/real_estate_forms', HASH)).toBe(`/img/og/templates/industries--real-estate-forms.${HASH}.jpg`)
  })
})
