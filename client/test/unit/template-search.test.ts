import { beforeAll, describe, expect, it } from 'vitest'
import { prepareTemplateCatalog } from '../../composables/query/useTemplates.js'
import { orderGalleryTemplates } from '../../lib/templates/gallery.js'
import { loadTemplateCardIndex, localizeTemplateCards } from '../../lib/templates/template-card-index.js'
import { loadTemplateSearchText, templateSearchDescription } from '../../lib/templates/template-search-text.js'
import {
  TEMPLATE_SEARCH_MODES,
  buildTemplateSearchIndex,
  normalizeSearchText,
  searchTemplateIndex,
  tokenizeSearchText,
} from '../../lib/templates/template-search.js'
import templateTypes from '../../data/forms/templates/types.json'
import industryTypes from '../../data/forms/templates/industries.json'
import metaHe from '../../data/forms/templates/meta.he.js'

type Card = { slug: string, name?: string, short_description?: string, description?: string, types?: string[], industries?: string[] }

// Type and industry names as the gallery shows them (useTemplateMeta).
const named = (entries: Record<string, { name?: string }>, group: 'types' | 'industries') => new Map(
  Object.entries(entries).map(([slug, item]) => [
    slug,
    { ...item, name: (metaHe as Record<string, Record<string, { name?: string }>>)[group]?.[slug]?.name || item.name },
  ]),
)
const meta = { types: named(templateTypes, 'types'), industries: named(industryTypes, 'industries') }

const slugs = (index: ReturnType<typeof buildTemplateSearchIndex>, query: string) =>
  searchTemplateIndex(index, query).results.map(template => (template as Card).slug)

describe('normalizeSearchText', () => {
  it.each([
    ['חֲדַר כּוֹשֶׁר', 'חדר כושר'],
    ["ג'ים", 'גימ'],
    ['ג׳ים', 'גימ'],
    ['ג’ים', 'גימ'],
    ['ג`ים', 'גימ'],
    ['ג´ים', 'גימ'],
    ['דו"ח', 'דוח'],
    ['דו״ח', 'דוח'],
    ['<p>הצהרת&nbsp;בריאות</p>', 'הצהרת בריאות'],
    ['חדר־כושר, מכון-כושר!', 'חדר כושר מכונ כושר'],
    ['  Gym   FITNESS ', 'gym fitness'],
    ['Café', 'cafe'],
    ['טופס 101', 'טופס 101'],
    ['מכון כושר', 'מכונ כושר'],
    [null, ''],
  ])('normalizes %j to %j', (value, expected) => {
    expect(normalizeSearchText(value)).toBe(expected)
  })

  it('maps final letters so a stem meets its plural', () => {
    expect(tokenizeSearchText('הסכם הסכמים צעיף ארץ דרך')).toEqual(['הסכמ', 'הסכמימ', 'צעיפ', 'ארצ', 'דרכ'])
  })
})

describe('searchTemplateIndex', () => {
  const search = (templates: Card[], query: string, options = {}) =>
    searchTemplateIndex(buildTemplateSearchIndex(templates, meta), query, { fuzzy: false, ...options })
  const found = (templates: Card[], query: string, options = {}) =>
    search(templates, query, options).results.map(template => (template as Card).slug)

  it('matches each word through a Hebrew prefix on either side', () => {
    const templates = [
      { slug: 'gym-room', name: 'אימון בחדר' },
      { slug: 'institute', name: 'הרשמה למכון' },
    ]
    expect(found(templates, 'לחדר')).toEqual(['gym-room'])
    expect(found(templates, 'למכוני')).toEqual(['institute'])
    expect(found(templates, 'והרשמה')).toEqual(['institute'])
  })

  it('reads a word that ends in a final letter as complete', () => {
    const templates = [
      { slug: 'institutes', name: 'רשימת מכונים' },
      { slug: 'car', name: 'בדיקת מכונית' },
      { slug: 'agreement', name: 'הסכמים' },
      { slug: 'consent', name: 'הסכמה' },
    ]
    expect(found(templates, 'מכון')).toEqual(['institutes'])
    expect(found(templates, 'הסכם')).toEqual(['agreement'])
    expect(found(templates, 'מכונ')).toEqual(['institutes', 'car'])
  })

  it('does not find a word inside another one', () => {
    const templates = [
      { slug: 'holidays', name: 'ברכות לחגים' },
      { slug: 'alumni', name: 'מפגש בוגרים' },
      { slug: 'donor', name: 'טופס תורם' },
      { slug: 'appointment', name: 'בקשת תור' },
      { slug: 'gym', name: 'חדר כושר' },
    ]
    expect(found(templates, 'גים')).toEqual(['gym'])
    expect(found(templates, 'תור')).toEqual(['appointment'])
  })

  it('matches a finished word of two letters or fewer only whole', () => {
    const templates = [
      { slug: 'garden', name: 'רישום לגן' },
      { slug: 'gardens', name: 'גנים ציבוריים' },
    ]
    expect(found(templates, 'גן')).toEqual(['garden'])
  })

  it('reads a short last word as the start of one still being typed', () => {
    const templates = [
      { slug: 'contract', name: 'חוזה שכירות' },
      { slug: 'service', name: 'חוזה שירות' },
      { slug: 'club', name: 'הרשמה לחוג' },
      { slug: 'survey', name: 'סקר לקוחות' },
    ]
    expect(found(templates, 'ח')).toEqual(['contract', 'service', 'club'])
    expect(found(templates, 'חו')).toEqual(['contract', 'service', 'club'])
    expect(found(templates, 'חוזה ש')).toEqual(['contract', 'service'])
    expect(found(templates, 'חוזה שכ')).toEqual(['contract'])
  })

  it('reads only the last word as still being typed', () => {
    const templates = [
      { slug: 'holiday', name: 'ברכת חג שמח' },
      { slug: 'holidays', name: 'ברכות חגים שמחים' },
    ]
    expect(found(templates, 'חג שמח')).toEqual(['holiday'])
    expect(found(templates, 'שמח חג')).toEqual(['holiday', 'holidays'])
  })

  it('does not count a word still being typed toward near matches', () => {
    const templates = [
      { slug: 'all', name: 'סקר שביעות רצון' },
      { slug: 'missing-last', name: 'סקר שביעות' },
      { slug: 'missing-middle', name: 'סקר רצון' },
    ]
    expect(found(templates, 'סקר שביעות ר')).toEqual(['all'])
    expect(found(templates, 'סקר שביעות רצון')).toEqual(['all', 'missing-last', 'missing-middle'])
  })

  it('does not take the start of a word for a prefix', () => {
    const templates = [
      { slug: 'delivery', name: 'אישור משלוח' },
      { slug: 'board', name: 'לוח מודעות' },
      { slug: 'schedules', name: 'לוחות זמנים' },
      { slug: 'send', name: 'בקשה לשלוח מסמכים' },
      { slug: 'tasks', name: 'רשימת משימות' },
      { slug: 'stage', name: 'בימה ותאורה' },
      { slug: 'duration', name: 'משך הטיפול' },
      { slug: 'later', name: 'פרטים שיינתנו בהמשך' },
      { slug: 'committee', name: 'פרוטוקול ועד בית' },
      { slug: 'deadline', name: 'בקשה לשינוי ומועד' },
    ]
    // משלוח is neither מש and לוח nor, being a word of the catalog, מ and
    // שלוח (as in לשלוח).
    expect(found(templates, 'משלוח')).toEqual(['delivery'])
    expect(found(templates, 'לוח')).toEqual(['board', 'schedules'])
    expect(found(templates, 'משימה')).toEqual(['tasks'])
    expect(found(templates, 'משך')).toEqual(['duration'])
    expect(found(templates, 'ועד')).toEqual(['committee'])
  })

  it('still takes off a two-letter prefix that ends in the article', () => {
    const templates = [
      { slug: 'remote', name: 'בקשה לעבודה מהבית' },
      { slug: 'office', name: 'עבודה במשרד' },
    ]
    expect(found(templates, 'עבודה בבית')).toEqual(['remote'])
  })

  it('requires every meaningful word, but not generic ones', () => {
    const templates = [
      { slug: 'club', name: 'הרשמה לחוג' },
      { slug: 'event', name: 'הרשמה לאירוע' },
    ]
    expect(search(templates, 'טופס הרשמה לחוג')).toMatchObject({ mode: TEMPLATE_SEARCH_MODES.MATCH, results: [templates[0]] })
    expect(found(templates, 'תבנית של טופס')).toEqual([])
  })

  it('treats synonyms as one term, but not מכון on its own', () => {
    const templates = [
      { slug: 'gym', name: 'הצהרת בריאות למתאמן בחדר כושר' },
      { slug: 'salon', name: 'תור למכון יופי' },
      { slug: 'training', name: 'הכשרה מקצועית' },
    ]
    for (const query of ['מכון כושר', 'למכוני כושר', "ג'ים", 'gym', 'fitness', 'פיטנס', 'כושר']) {
      expect(found(templates, query), query).toEqual(['gym'])
    }
    expect(found(templates, 'מכון')).toEqual(['salon'])
  })

  it('ranks the name above the short description, other details and the description', () => {
    const templates = [
      { slug: 'description', name: 'טופס א', description: '<p>רישום מתנדבים</p>' },
      { slug: 'meta', name: 'טופס ב', types: ['volunteers'] },
      { slug: 'short', name: 'טופס ג', short_description: 'רישום מתנדבים' },
      { slug: 'name', name: 'רישום מתנדבים' },
    ]
    const index = buildTemplateSearchIndex(templates, { types: new Map([['volunteers', { name: 'גיוס מתנדבים' }]]) })
    expect(searchTemplateIndex(index, 'מתנדבים').results.map(template => (template as Card).slug))
      .toEqual(['name', 'short', 'meta', 'description'])
  })

  it('ranks the word as typed above a prefixed or synonym match', () => {
    const templates = [
      { slug: 'synonym', name: 'הרשמה לחדר כושר' },
      { slug: 'prefixed', name: 'הרשמה לפיטנס' },
      { slug: 'exact', name: 'הרשמה פיטנס' },
    ]
    expect(found(templates, 'פיטנס')).toEqual(['exact', 'prefixed', 'synonym'])
  })

  it('lists near matches of a long query after a description that carries it, not a link that names it', () => {
    const templates = [
      { slug: 'near', name: 'אישור ביצוע עבודה' },
      { slug: 'linked', name: 'יומן עבודה', description: '<p>ראו גם <a href="/templates/phrase">אישור עזיבת עבודה</a>.</p>' },
      { slug: 'phrase', name: 'מכתב סיום העסקה', description: '<p>אישור עזיבת עבודה ניתן לעובד.</p>' },
    ]
    expect(found(templates, 'אישור עזיבת עבודה')).toEqual(['phrase', 'linked', 'near'])
  })

  it('keeps the given order for equal matches', () => {
    const templates = [{ slug: 'b', name: 'סקר לקוחות' }, { slug: 'a', name: 'סקר עובדים' }]
    expect(found(templates, 'סקר')).toEqual(['b', 'a'])
    expect(found([...templates].reverse(), 'סקר')).toEqual(['a', 'b'])
  })

  it('falls back to the templates that match most of the words', () => {
    const templates = [
      { slug: 'two', name: 'הצהרת בריאות לספורטאים' },
      { slug: 'one', name: 'הצהרת הון' },
    ]
    expect(search(templates, 'הצהרת בריאות לטיסה')).toMatchObject({ mode: TEMPLATE_SEARCH_MODES.PARTIAL, results: [templates[0]] })
    expect(search(templates, 'הצהרת טיסה מלון')).toMatchObject({ mode: TEMPLATE_SEARCH_MODES.NONE, results: [] })
  })

  it('falls back to the fuzzy search for typos, unless asked not to', () => {
    const templates = [{ slug: 'gym', name: 'הצהרת בריאות לחדר כושר' }, { slug: 'other', name: 'סקר שביעות רצון' }]
    expect(search(templates, 'כושרר', { fuzzy: true })).toMatchObject({ mode: TEMPLATE_SEARCH_MODES.FUZZY, results: [templates[0]] })
    expect(search(templates, 'כושרר')).toEqual({ mode: TEMPLATE_SEARCH_MODES.NONE, results: [] })
  })

  it('limits every mode to the templates the filter accepts', () => {
    const templates = [
      { slug: 'kept', name: 'סקר', types: ['survey_templates'] },
      { slug: 'dropped', name: 'סקר' },
    ]
    const filter = (template: Card) => Boolean(template.types?.length)
    expect(found(templates, 'סקר', { filter })).toEqual(['kept'])
    expect(found(templates, '', { filter })).toEqual(['kept'])
    expect(found(templates, 'סקרר', { filter, fuzzy: true })).toEqual(['kept'])
  })

  it('browses everything for an empty query', () => {
    const templates = [{ slug: 'a' }, { slug: 'b' }]
    expect(search(templates, '  ')).toEqual({ mode: TEMPLATE_SEARCH_MODES.BROWSE, results: templates })
  })
})

// The /templates gallery as it searches the real catalog: the Hebrew cards
// built from data/templates/content/*.json (`he` first, then `fallback`), in
// gallery order, each with the description the search loads.
describe('the template catalog search', () => {
  let cards: Card[] = []
  let index: ReturnType<typeof buildTemplateSearchIndex>
  let reversedIndex: ReturnType<typeof buildTemplateSearchIndex>

  beforeAll(async () => {
    const [cardIndex, searchText] = await Promise.all([loadTemplateCardIndex(), loadTemplateSearchText()])
    const localSlugs = new Set(cardIndex.local.map((template: Card) => template.slug))
    // The API lists the templates with no local record; localizeTemplateCards
    // puts their Hebrew content over whatever the row says.
    const apiRows = Object.keys(cardIndex.ownHe)
      .filter(slug => !localSlugs.has(slug))
      .map((slug, position) => ({ id: position + 1, slug, name: slug, short_description: '' }))
    const catalog = prepareTemplateCatalog(apiRows, { summary: true, public_only: true }, cardIndex.local)
    cards = orderGalleryTemplates(localizeTemplateCards(catalog, cardIndex))
      .map((card: Card) => ({ ...card, description: templateSearchDescription(card, searchText) }))
    index = buildTemplateSearchIndex(cards, meta)
    reversedIndex = buildTemplateSearchIndex([...cards].reverse(), meta)
  })

  it('searches the whole Hebrew catalog', () => {
    expect(cards.length).toBeGreaterThan(150)
    expect(cards.find(card => card.slug === 'gym-health-declaration-form-template')).toMatchObject({
      name: 'תבנית להצהרת בריאות למתאמן בחדר כושר',
      types: expect.arrayContaining(['medical_forms']),
    })
  })

  const GYM = 'gym-health-declaration-form-template'
  const GYM_QUERIES = [
    'מכון כושר', 'חדר כושר', 'הצהרת בריאות לחדר כושר', 'הצהרת בריאות למכון כושר', 'הצהרת בריאות מכון כושר',
    'הצהרת בריאות למכוני כושר', "ג'ים", 'ג׳ים', 'גים', 'gym', 'פיטנס', 'כושר', 'הצהרת בריאות', 'טופס הצהרת בריאות',
  ]

  it.each(GYM_QUERIES)('puts the gym health declaration first for %s', (query) => {
    expect(searchTemplateIndex(index, query).mode).toBe(TEMPLATE_SEARCH_MODES.MATCH)
    expect(slugs(index, query)[0]).toBe(GYM)
  })

  it.each(GYM_QUERIES)('puts the gym health declaration first for %s in any catalog order', (query) => {
    expect(slugs(reversedIndex, query)[0]).toBe(GYM)
  })

  it.each(["ג'ים", 'גים'])('finds no holiday or alumni template for %s', (query) => {
    const results = searchTemplateIndex(index, query).results as Card[]
    expect(results.length).toBeGreaterThan(0)
    for (const template of results) {
      expect(template.slug).not.toMatch(/holiday|alumni/)
      expect(normalizeSearchText(template.name)).not.toMatch(/חגימ|בוגרימ/)
    }
  })

  // A cleaning business asked support for an agreement with the subcontractors
  // it sends to its own customers (2026-11-10). The in-app gallery and the
  // dashboard suggestions search the same cards without the descriptions and
  // without the fuzzy fallback, so the agreement must lead there too.
  const SUBCONTRACTOR = 'subcontractor-agreement-form-template'
  const SUBCONTRACTOR_QUERIES = [
    'קבלן משנה', 'קבלני משנה', 'הסכם קבלן משנה', 'חוזה קבלן משנה', 'הסכם עם קבלן משנה',
    'הסכם התקשרות עם קבלן משנה', 'הסכם שירות עם קבלן משנה חיצוני', 'הסכם קבלן ניקיון', 'קבלן חיצוני',
  ]

  it.each(SUBCONTRACTOR_QUERIES)('puts the subcontractor agreement first for %s', (query) => {
    expect(searchTemplateIndex(index, query).mode).toBe(TEMPLATE_SEARCH_MODES.MATCH)
    expect(slugs(index, query)[0]).toBe(SUBCONTRACTOR)
    expect(slugs(reversedIndex, query)[0]).toBe(SUBCONTRACTOR)
  })

  it.each(SUBCONTRACTOR_QUERIES)('puts the subcontractor agreement first for %s in the in-app gallery', (query) => {
    const bare = cards.map(({ description: _description, ...card }) => card)
    for (const order of [bare, [...bare].reverse()]) {
      const result = searchTemplateIndex(buildTemplateSearchIndex(order, meta), query, { fuzzy: false })
      expect(result.mode).toBe(TEMPLATE_SEARCH_MODES.MATCH)
      expect((result.results[0] as Card).slug).toBe(SUBCONTRACTOR)
    }
  })

  // Six templates added for five production usage gaps on 2026-11-25
  // (docs/seo/decision-log/2026-11-25-gap-templates.md). Each leads for its own
  // words in the public gallery and in the in-app one (no descriptions, no fuzzy
  // fallback), in either catalog order. The onboarding email promises the
  // contact form in the gallery (lifecycle.no-form-nudge-2); its page is
  // noindex, so leading the gallery takes nothing from client-inquiry's query.
  const GAP_TEMPLATE_QUERIES: Array<[string, string]> = [
    ['הצהרת בריאות לטיפול קוסמטי', 'cosmetic-treatment-health-declaration-form-template'],
    ['הצהרת בריאות להסרת שיער בלייזר', 'cosmetic-treatment-health-declaration-form-template'],
    ['טופס הסכמה לטיפול קוסמטי', 'cosmetic-treatment-health-declaration-form-template'],
    ['הצהרת בריאות לקוסמטיקאית', 'cosmetic-treatment-health-declaration-form-template'],
    ['הצהרת בריאות לקליניקת יופי', 'cosmetic-treatment-health-declaration-form-template'],
    ['הרשמה לחוג', 'annual-activity-registration-form-template'],
    ['טופס הרשמה לחוג', 'annual-activity-registration-form-template'],
    ['רישום לחוגים', 'annual-activity-registration-form-template'],
    ['טופס רישום לחוגים', 'annual-activity-registration-form-template'],
    ['הרשמה לשנת הפעילות', 'annual-activity-registration-form-template'],
    ['טופס הרשמה עם תקנון', 'annual-activity-registration-form-template'],
    ['טופס אישור הגעה', 'event-rsvp-form-template'],
    ['תבנית אישור הגעה', 'event-rsvp-form-template'],
    ['אישור הגעה למסיבת חברה', 'event-rsvp-form-template'],
    ['אישור הגעה להרמת כוסית', 'event-rsvp-form-template'],
    ['אישור הגעה לערב לקוחות', 'event-rsvp-form-template'],
    ['טופס יצירת קשר', 'simple-contact-form-template'],
    ['יצירת קשר', 'simple-contact-form-template'],
    ['צור קשר', 'simple-contact-form-template'],
    ['טופס צור קשר', 'simple-contact-form-template'],
    ['טופס יצירת קשר לאתר', 'simple-contact-form-template'],
  ]

  it.each(GAP_TEMPLATE_QUERIES)('puts the gap template first for %s', (query, slug) => {
    expect(searchTemplateIndex(index, query).mode).toBe(TEMPLATE_SEARCH_MODES.MATCH)
    expect(slugs(index, query)[0]).toBe(slug)
    expect(slugs(reversedIndex, query)[0]).toBe(slug)
  })

  // Two queries need words that only the description carries.
  const GAP_TEMPLATE_CARD_QUERIES = GAP_TEMPLATE_QUERIES
    .filter(([query]) => !['הצהרת בריאות לקוסמטיקאית', 'אישור הגעה למסיבת חברה'].includes(query))

  it.each(GAP_TEMPLATE_CARD_QUERIES)('puts the gap template first for %s in the in-app gallery', (query, slug) => {
    const bare = cards.map(({ description: _description, ...card }) => card)
    for (const order of [bare, [...bare].reverse()]) {
      const result = searchTemplateIndex(buildTemplateSearchIndex(order, meta), query, { fuzzy: false })
      expect(result.mode).toBe(TEMPLATE_SEARCH_MODES.MATCH)
      expect((result.results[0] as Card).slug).toBe(slug)
    }
  })

  // The general RSVP leads for the bare query; the occasion RSVPs keep theirs.
  it.each([
    ['אישור הגעה למפגש בוגרים', 'alumni-reunion-rsvp-and-information-form-template'],
    ['אישור הגעה לטקס סיום', 'graduation-rsvp-guest-registration-template'],
  ])('keeps the occasion RSVP first for %s', (query, slug) => {
    expect(slugs(index, query)[0]).toBe(slug)
    expect(slugs(reversedIndex, query)[0]).toBe(slug)
  })

  // The general agreement and the addendum (gap templates, 2026-11-25): a new agreement and a change to a signed one are different
  // templates, and each must lead for its own words in the gallery and the
  // in-app search (no descriptions, no fuzzy fallback). A bare הסכם must not
  // put the addendum above every real agreement.
  const TWO_PARTY = 'two-party-agreement-form-template'
  const ADDENDUM = 'contract-addendum-form-template'
  const AGREEMENT_QUERIES: Array<[string, string]> = [
    ['הסכם בין שני צדדים', TWO_PARTY], ['חוזה בין שני צדדים', TWO_PARTY], ['הסכם בין צדדים', TWO_PARTY],
    ['הסכם כללי', TWO_PARTY], ['הסכם עם צד שני', TWO_PARTY],
    ['נספח להסכם', ADDENDUM], ['נספח לחוזה', ADDENDUM], ['תוספת להסכם', ADDENDUM],
    ['תבנית נספח להסכם', ADDENDUM], ['נספח', ADDENDUM],
  ]

  it.each(AGREEMENT_QUERIES)('puts the right agreement first for %s', (query, slug) => {
    expect(searchTemplateIndex(index, query).mode).toBe(TEMPLATE_SEARCH_MODES.MATCH)
    expect(slugs(index, query)[0]).toBe(slug)
    expect(slugs(reversedIndex, query)[0]).toBe(slug)
  })

  it.each(AGREEMENT_QUERIES)('puts the right agreement first for %s in the in-app gallery', (query, slug) => {
    const bare = cards.map(({ description: _description, ...card }) => card)
    for (const order of [bare, [...bare].reverse()]) {
      const result = searchTemplateIndex(buildTemplateSearchIndex(order, meta), query, { fuzzy: false })
      expect(result.mode).toBe(TEMPLATE_SEARCH_MODES.MATCH)
      expect((result.results[0] as Card).slug).toBe(slug)
    }
  })

  it.each(['הסכם', 'חוזה', 'תבנית הסכם', 'טופס הסכם'])('does not put the addendum first for %s', (query) => {
    expect(slugs(index, query)[0]).not.toBe(ADDENDUM)
    expect(slugs(reversedIndex, query)[0]).not.toBe(ADDENDUM)
  })

  it.each(['נספח הארכת חוזה שכירות', 'הארכת חוזה שכירות'])('keeps the rental extension first for %s', (query) => {
    expect(slugs(index, query)[0]).toBe('rental-extension-addendum-form-template')
    expect(slugs(reversedIndex, query)[0]).toBe('rental-extension-addendum-form-template')
  })

  // National Insurance's form 6101 (lane F, batch B2): 29 variants of the query,
  // 71 impressions in all, found no page for the form, and the larger ones landed
  // on the government forms hub (Search Console, 180 days to 10 Nov 2026). The
  // page must lead in the public gallery and in the in-app one, which searches
  // the cards without descriptions or the fuzzy fallback.
  const FORM_6101 = 'form-6101'
  const FORM_6101_QUERIES = [
    'טופס 6101', '6101 טופס', 'טופס 6101 ביטוח לאומי', 'טופס 6101 להורדה', 'טופס 6101 pdf',
    'טופס 6101 מקוון', 'טופס 6101 אונליין', 'דין וחשבון רב שנתי 6101', 'טופס דין וחשבון רב שנתי 6101',
    'דין וחשבון 6101', 'טופס סגירת תיק ביטוח לאומי 6101',
  ]
  // No card has every word of these, and form 6101 matches the most.
  const FORM_6101_PARTIAL_QUERIES = ['טופס 6101 להדפסה', 'מילוי טופס 6101', 'דוח 6101', 'טופס בל 6101']

  it.each(FORM_6101_QUERIES)('puts form 6101 first for %s', (query) => {
    expect(searchTemplateIndex(index, query).mode).toBe(TEMPLATE_SEARCH_MODES.MATCH)
    expect(slugs(index, query)[0]).toBe(FORM_6101)
    expect(slugs(reversedIndex, query)[0]).toBe(FORM_6101)
  })

  it.each(FORM_6101_PARTIAL_QUERIES)('still puts form 6101 first for %s', (query) => {
    expect(searchTemplateIndex(index, query).mode).toBe(TEMPLATE_SEARCH_MODES.PARTIAL)
    expect(slugs(index, query)[0]).toBe(FORM_6101)
    expect(slugs(reversedIndex, query)[0]).toBe(FORM_6101)
  })

  it.each([...FORM_6101_QUERIES, ...FORM_6101_PARTIAL_QUERIES])('puts form 6101 first for %s in the in-app gallery', (query) => {
    const bare = cards.map(({ description: _description, ...card }) => card)
    const mode = FORM_6101_QUERIES.includes(query) ? TEMPLATE_SEARCH_MODES.MATCH : TEMPLATE_SEARCH_MODES.PARTIAL
    for (const order of [bare, [...bare].reverse()]) {
      const result = searchTemplateIndex(buildTemplateSearchIndex(order, meta), query, { fuzzy: false })
      expect(result.mode).toBe(mode)
      expect((result.results[0] as Card).slug).toBe(FORM_6101)
    }
  })

  it.each([
    ['חוזה שכירות', /^rental-agreement/],
    ['טופס 101', /^form-101$/],
    ['הסכם עבודה', /^employment-agreement-form-template$/],
    ['בקשת תור', /^appointment-request-form-template$/],
    ['אישור עזיבת עבודה', /^termination-letter-template$/],
  ])('still puts the expected template first for %s', (query, expected) => {
    expect(slugs(index, query)[0]).toMatch(expected)
  })

  it('does not read תור as תורם', () => {
    expect(slugs(index, 'בקשת תור').filter(slug => /donat/.test(slug))).toEqual([])
  })

  it('finds only templates that mention a delivery for משלוח', () => {
    const names = (ids: string[] | undefined, map: Map<string, { name?: string }>) =>
      (ids ?? []).map(id => map.get(id)?.name)
    const results = searchTemplateIndex(index, 'משלוח').results as Card[]
    expect(results.length).toBeGreaterThan(0)
    for (const template of results) {
      const text = [
        template.name, template.short_description, template.description,
        ...names(template.types, meta.types), ...names(template.industries, meta.industries),
      ].join(' ')
      expect(normalizeSearchText(text), template.slug).toContain('משלוח')
    }
  })

  it.each(['ח', 'חו', 'חוז'])('keeps the rental contracts in view while %s is being typed', (query) => {
    const result = searchTemplateIndex(index, query, { fuzzy: false })
    expect(result.mode).toBe(TEMPLATE_SEARCH_MODES.MATCH)
    expect((result.results as Card[]).some(card => /^rental-agreement/.test(card.slug))).toBe(true)
  })
})
