// The cards of every other indexable page: the blog, help, guides, features,
// solutions, comparisons, hubs and the site's own pages
// (docs/seo/images/README.md, "Cards of the other pages").
//
// Each card is drawn from the page's entry in data/seo/page-image-cards/: a
// kicker and a headline that name the page's real subject, beside something
// real when one helps the reader see it. That is a Formy template on a phone
// (the very capture its template page shows), a screenshot the site already
// has, or a code sample from the page itself. A blog post also shows its card
// at the top of the post and in the blog's list (PAGE_COVER_FIGURE_ID). A page
// that offers templates may also show them beside its title (`hero`,
// PAGE_HERO_FIGURE_ID, drawn by ../hero.mjs).
import { existsSync, readFileSync } from 'node:fs'

import cardGroups from '../../../../data/seo/page-image-cards/index.js'
import { isNoindexedMarketingPath } from '../../../../lib/seo/indexability-contract.js'
import {
  PAGE_COVER_FIGURE_ID,
  PAGE_HERO_FIGURE_ID,
  normalizePageImagePath,
  pageFigurePrimaryFile,
  pageImageFamily,
  stableHash,
} from '../../../../lib/seo/page-images.js'
import { collectMarketingPages } from '../../page-provenance-inventory.mjs'
import { contentHash, publicFile, readPageImageData, readPageImageFacts } from '../lib.mjs'
import { FIGURE_ID as TEMPLATE_FIGURE_ID, cleanText, displayName, figureTitle, isGovernmentFormSlug, quoted, speakableText, templateImagePages } from './templates.mjs'

export const KIND = 'card'
// Raise it when the look of these cards changes, so the next render draws
// every one of them again. 2: no line holds a single word, and a headline
// breaks after its colon only when the rest fits on one line. Raising it, or
// changing how a page's `content` is hashed below, makes every card stale with
// no data file changed, and the check works out a branch's base with this
// code too (branch-stale.mjs), so it only warns: draw them again in the same
// branch.
export const CARD_VERSION = 2

// What each family's card is, in its alt text: the family's own hub, and one
// of its pages. A page outside these families names itself (`noun`).
export const FAMILY_NOUNS = Object.freeze({
  blog: { hub: 'הבלוג של Formy', page: 'מדריך בבלוג של Formy' },
  changelog: { hub: 'מה חדש ב-Formy', page: 'חודש ביומן השינויים של Formy' },
  compare: { hub: 'ההשוואות של Formy', page: 'השוואה של Formy' },
  developers: { hub: 'Formy developer docs', page: 'Formy developer docs' },
  features: { hub: 'היכולות של Formy', page: 'יכולת של Formy' },
  guides: { hub: 'המדריכים של Formy', page: 'מדריך של Formy' },
  help: { hub: 'מרכז העזרה של Formy', page: 'מאמר במרכז העזרה של Formy' },
  integrations: { hub: 'החיבורים של Formy', page: 'מדריך חיבור של Formy' },
  partners: { hub: 'תוכנית השותפים של Formy' },
  solutions: { hub: 'הפתרונות של Formy', page: 'פתרון של Formy' },
  templates: { hub: 'אוסף תבניות של Formy', page: 'אוסף תבניות של Formy' },
  tools: { hub: 'הכלים של Formy', page: 'כלי של Formy' },
  videos: { hub: 'סרטוני ההדרכה של Formy' },
})

// The pages that keep a share image of their own, and why.
export function cardExclusion(path) {
  if (/^\/videos\/[^/]+$/.test(path)) return 'A video page shares a frame of its own video (its poster), which shows the page\'s real subject already.'
  return null
}

// Screenshots a card may show: the product's own, which the site already
// serves. Never a photo, a generated picture or another company's image.
const SHOT_ROOTS = ['/img/product/', '/img/tools/']
const SHOT_FILE = /^\/img\/(?:product|tools)\/[a-z0-9][a-z0-9/_.-]*\.(?:png|jpe?g|webp)$/
const TEMPLATE_PAGE = /^\/templates\/([a-z0-9]+(?:-[a-z0-9]+)*)$/
// The pages that show a hero beside their title: every solution page
// (pages/solutions/[slug].vue) and the government forms hub
// (pages/templates/israeli-government-forms.vue). Anywhere else a hero would
// be an image no reader sees.
export const HERO_PAGE = /^\/solutions\/[a-z0-9]+(?:-[a-z0-9]+)*$|^\/templates\/israeli-government-forms$/
const GOVERNMENT_FORM_TEMPLATE = /^\/templates\/form-(\d+)$/
// The blog's articles on Israeli government forms ("טופס 161: ...") share the
// government accent with the government-form templates.
const GOVERNMENT_FORM_ARTICLE = /^\/blog\/form-\d+-explained$/
const BLOG_POST = /^\/blog\/[^/]+$/

// Words no card says (docs/competitive/positioning-and-claims.md, sections 2
// to 5): promises the product does not make, legal standing it does not
// have, channels it does not send on, and rankings. The figures inside blog
// posts keep to them too (blog-figures.mjs).
export const BANNED = [
  [/[\u00ab\u00bb]/, 'guillemets'],
  [/ללא קוד|בלי קוד|\bno[- ]?code\b/i, 'a "no code" claim'],
  [/(?:ללא|בלי) כרטיס אשראי|no credit card/i, 'a "no credit card" claim'],
  [/חינם|ללא עלות|\bfree\b/i, 'a price claim'],
  [/עברית מלאה/, 'a Hebrew-support slogan'],
  [/מאושרת|מוסמכת|קביל|תוקף משפטי|\bQES\b|eIDAS|אימות זהות/i, 'a legal-standing claim'],
  // SMS is live (section 3); reminders and campaigns are not. Formy sends
  // nothing on WhatsApp, though owners share their own links there.
  [/(?:תזכור|קמפיין|דיוור|שיווק|reminder|campaign|marketing)[^.,]{0,16}\bSMS\b|\bSMS\b[^.,]{0,16}(?:תזכור|קמפיין|דיוור|שיווק|reminder|campaign|marketing)/i, 'an SMS use Formy does not offer'],
  [/(?:Formy|פורמי)\s+(?:שולח|תשלח|sends?)[^.,]{0,16}(?:WhatsApp|וו?אטסאפ|ווטסאפ)|(?:התרא|תזכור|קוד|notification|reminder|code)[^.,]{0,16}(?:WhatsApp|וו?אטסאפ|ווטסאפ)|(?:WhatsApp|וו?אטסאפ|ווטסאפ)[^.,]{0,16}(?:התרא|תזכור|notification|reminder)/i, 'a WhatsApp message Formy does not send'],
  [/\bSSO\b|\bSAML\b/i, 'an SSO claim'],
  [/(?:^|[\s"])הכי\s|ביותר|מספר 1|#1|(?:^|[\s"])ה?יחיד(?:ה)?(?=[\s,.]|$)|מוביל/, 'a ranking'],
]

const LIMITS = Object.freeze({
  kicker: [2, 24],
  headline: [6, 44],
  sub: [6, 72],
  noun: [4, 48],
  shotAlt: [10, 90],
  codeAlt: [10, 100],
  codeLines: 12,
  codeColumns: 42,
  cropRatio: [1, 1.9],
})

const HEBREW = /[\u0590-\u05FF]/

/** Every entry of data/seo/page-image-cards/, by path, and what is wrong with the set. */
export function cardRegistry(groups = cardGroups) {
  const entries = new Map()
  const errors = []
  for (const [group, list] of Object.entries(groups || {})) {
    for (const [path, entry] of Object.entries(list || {})) {
      const key = normalizePageImagePath(path)
      if (key !== path) errors.push(`page-image-cards/${group}.js: ${path} is not written as ${key}`)
      if (entries.has(key)) errors.push(`page-image-cards/${group}.js: ${key} is also in ${entries.get(key).group}.js`)
      else entries.set(key, { group, entry })
    }
  }
  return { entries, errors }
}

const isHub = path => path === `/${pageImageFamily(path)}` || pageImageFamily(path) === 'templates'

/** What the card is, in its alt text: the entry's own noun, or its family's. */
export function cardNoun(path, entry) {
  if (entry?.noun) return cleanText(entry.noun)
  const nouns = FAMILY_NOUNS[pageImageFamily(path)]
  return (isHub(path) ? nouns?.hub : nouns?.page) || null
}

const lengthError = (label, value, [min, max]) => {
  const length = cleanText(value).length
  return length < min || length > max ? `${label} is ${length} characters; it takes ${min} to ${max}` : null
}

function textErrors(label, value) {
  const text = String(value ?? '')
  const errors = []
  if (text !== cleanText(text)) errors.push(`${label} has extra spaces, line breaks or invisible characters`)
  for (const [pattern, what] of BANNED) if (pattern.test(text)) errors.push(`${label} says ${what}: "${text}"`)
  if (/[.。]$/.test(text)) errors.push(`${label} ends with a period`)
  return errors
}

/** What is wrong with one entry, as it is written: its words, limits and the kind of its visual. */
export function cardEntryErrors(path, entry) {
  const errors = []
  const at = message => `${path}: ${message}`
  if (!entry || typeof entry !== 'object') return [at('the entry is not an object')]
  const known = new Set(['kicker', 'headline', 'sub', 'noun', 'lang', 'visual', 'hero', 'figures'])
  for (const key of Object.keys(entry)) if (!known.has(key)) errors.push(at(`unknown field ${key}`))
  // The figures inside a post's text (blog-figures.mjs checks them), not part of its card.
  if (entry.figures !== undefined && !BLOG_POST.test(path)) errors.push(at('figures is only for a blog post, which shows them inside its text'))
  for (const field of ['kicker', 'headline']) {
    if (typeof entry[field] !== 'string') {
      errors.push(at(`${field} is missing`))
      continue
    }
    const length = lengthError(field, entry[field], LIMITS[field])
    if (length) errors.push(at(length))
    errors.push(...textErrors(field, entry[field]).map(at))
  }
  const english = entry.lang === 'en'
  if (entry.lang !== undefined && !english) errors.push(at('lang is "en" or absent'))
  if (english !== (pageImageFamily(path) === 'developers')) errors.push(at(english ? 'only the developer docs are in English' : 'the developer docs are in English (lang: \'en\')'))
  for (const field of ['kicker', 'headline', 'sub']) {
    if (typeof entry[field] === 'string' && !english && !HEBREW.test(entry[field]) && field !== 'kicker') errors.push(at(`${field} is not in Hebrew`))
  }
  if (entry.sub !== undefined) {
    if (entry.visual) errors.push(at('sub is only for a card of words, with no visual'))
    const length = lengthError('sub', entry.sub, LIMITS.sub)
    if (length) errors.push(at(length))
    errors.push(...textErrors('sub', entry.sub).map(at))
  }
  if (entry.noun !== undefined) {
    const length = lengthError('noun', entry.noun, LIMITS.noun)
    if (length) errors.push(at(length))
    errors.push(...textErrors('noun', entry.noun).map(at))
  }
  if (!cardNoun(path, entry)) errors.push(at(`its family (${pageImageFamily(path)}) has no noun for its alt text; give the entry a noun`))
  errors.push(...visualErrors(path, entry.visual, { english }).map(at))
  errors.push(...heroErrors(path, entry.hero).map(at))
  return errors
}

function phoneListErrors(label, list) {
  const errors = []
  if (!Array.isArray(list) || list.length < 2 || list.length > 3) errors.push(`${label} phones lists two or three template pages`)
  for (const item of Array.isArray(list) ? list : []) {
    if (!TEMPLATE_PAGE.test(String(item))) errors.push(`${label} ${item} is not a template page (/templates/<slug>)`)
  }
  if (Array.isArray(list) && new Set(list).size !== list.length) errors.push(`${label} phones lists a template twice`)
  return errors
}

function heroErrors(path, hero) {
  if (hero === undefined) return []
  if (!HERO_PAGE.test(path)) return ['hero is only for a page that shows one beside its title: a solution page or the government forms hub']
  if (!hero || typeof hero !== 'object') return ['hero is not an object']
  const errors = []
  for (const key of Object.keys(hero)) if (key !== 'phones') errors.push(`hero has an unknown field ${key}`)
  errors.push(...phoneListErrors('hero', hero.phones))
  return errors
}

function visualErrors(path, visual, { english }) {
  if (visual === undefined) return []
  if (!visual || typeof visual !== 'object') return ['visual is not an object']
  const kinds = ['phone', 'phones', 'shot', 'code'].filter(kind => visual[kind] !== undefined)
  if (kinds.length !== 1) return [`visual has ${kinds.length ? kinds.join(' and ') : 'no kind'}; it takes one of phone, phones, shot or code`]
  const errors = []
  const allowed = { phone: ['phone'], phones: ['phones'], shot: ['shot', 'alt', 'crop'], code: ['code', 'alt'] }[kinds[0]]
  for (const key of Object.keys(visual)) if (!allowed.includes(key)) errors.push(`visual ${kinds[0]} has an unknown field ${key}`)
  if (visual.phone !== undefined || visual.phones !== undefined) {
    if (english) errors.push('an English card shows code or words, not a Hebrew template')
    if (visual.phone !== undefined) {
      if (!TEMPLATE_PAGE.test(String(visual.phone))) errors.push(`visual ${visual.phone} is not a template page (/templates/<slug>)`)
    } else errors.push(...phoneListErrors('visual', visual.phones))
  }
  if (visual.shot !== undefined) {
    if (!SHOT_FILE.test(String(visual.shot)) || /(?:^|\/)photo-/.test(visual.shot)) {
      errors.push(`visual shot ${visual.shot} is not a product screenshot under ${SHOT_ROOTS.join(' or ')}`)
    }
    const length = lengthError('visual alt', visual.alt, LIMITS.shotAlt)
    if (length) errors.push(length)
    errors.push(...textErrors('visual alt', visual.alt))
    if (english) errors.push('an English card shows code or words, not a Hebrew screenshot')
    else if (!HEBREW.test(String(visual.alt))) errors.push('visual alt is not in Hebrew')
    if (/^צילום מסך/.test(String(visual.alt))) errors.push('visual alt starts with "צילום מסך", which the card\'s alt text says already')
    if (visual.crop !== undefined) {
      const crop = visual.crop
      if (!Array.isArray(crop) || crop.length !== 4 || !crop.every(value => Number.isInteger(value) && value >= 0) || !(crop[2] > 0 && crop[3] > 0)) {
        errors.push('visual crop is [x, y, width, height] in whole pixels')
      } else {
        const ratio = crop[2] / crop[3]
        if (ratio < LIMITS.cropRatio[0] || ratio > LIMITS.cropRatio[1]) errors.push(`visual crop is ${ratio.toFixed(2)}:1; it takes ${LIMITS.cropRatio.join(' to ')}`)
      }
    }
  }
  if (visual.code !== undefined) {
    if (!english) errors.push('code is for the English developer docs')
    const lines = String(visual.code).split('\n')
    if (!String(visual.code).trim()) errors.push('visual code is empty')
    if (lines.length > LIMITS.codeLines) errors.push(`visual code has ${lines.length} lines; it takes ${LIMITS.codeLines}`)
    const long = lines.filter(line => line.length > LIMITS.codeColumns)
    if (long.length) errors.push(`visual code has ${long.length} lines over ${LIMITS.codeColumns} characters`)
    if (/\t/.test(visual.code)) errors.push('visual code has tabs; use spaces')
    if (/[,{[(]\s*$/.test(String(visual.code))) errors.push('visual code stops partway; end it with a line of "\u2026" and its closing bracket')
    const length = lengthError('visual alt', visual.alt, LIMITS.codeAlt)
    if (length) errors.push(length)
    errors.push(...textErrors('visual alt', visual.alt))
  }
  return errors
}

const recordMap = list => new Map((list || []).map(record => [normalizePageImagePath(record.path), record.data]))

/**
 * What a card's visual is drawn from, read from the repository: each
 * template's phone figure and name, or a screenshot's bytes. `identity`
 * changes whenever one of them does, so the card is drawn again; `problems`
 * says what is missing.
 */
export function visualSources(visual, { records, facts }) {
  const none = { identity: null, names: [], files: [], problems: [] }
  if (!visual) return none
  if (visual.phone !== undefined || visual.phones !== undefined) {
    const paths = visual.phone !== undefined ? [visual.phone] : visual.phones || []
    const result = { identity: { phones: [] }, names: [], files: [], problems: [] }
    for (const path of paths) {
      const data = records.get(path)
      const figure = data && !data.pending ? (data.figures || []).find(entry => entry.id === TEMPLATE_FIGURE_ID) : null
      const file = figure ? pageFigurePrimaryFile(figure) : null
      // The name the template's own figure calls its form, which its screen shows.
      const known = facts.get(path)?.facts
      const name = known?.form ? figureTitle({ ...known.form, name: known.name }).shown : known?.name
      if (!file || !name) {
        result.problems.push(`${path} has no phone screenshot to show`)
        result.identity.phones.push({ path, src: null })
        continue
      }
      result.identity.phones.push({ path, src: file.src })
      result.names.push(displayName(name))
      result.files.push(file.src)
    }
    return result
  }
  if (visual.shot !== undefined) {
    const src = String(visual.shot)
    const file = publicFile(src)
    if (!SHOT_FILE.test(src) || !existsSync(file)) {
      return { identity: { shot: { src, hash: null, crop: visual.crop || null } }, names: [], files: [], problems: [`${src} is not in public/`] }
    }
    return { identity: { shot: { src, hash: contentHash(readFileSync(file)), crop: visual.crop || null } }, names: [], files: [src], problems: [] }
  }
  return none
}

const hubPaths = pages => new Set(pages.map(page => normalizePageImagePath(page.url)))

// A page's entry as its card sees it: a post's figures (`figures`) are drawn
// on their own (blog-figures.mjs), so they never change its card or its facts.
const cardEntry = entry => (entry?.figures === undefined
  ? entry
  : Object.fromEntries(Object.entries(entry).filter(([key]) => key !== 'figures')))

/** The address a card shows at its foot: the page's hub, or the page itself. */
export function cardFooter(path, hubs) {
  const family = pageImageFamily(path)
  if (family === 'home') return 'formy.co.il'
  const hub = `/${family}`
  return `formy.co.il${hubs.has(hub) ? hub : path}`
}

/**
 * What a hero is drawn from (visualSources), with the content each of its
 * templates has now (`templateContent`, path → hash). A template whose form
 * changes changes the hero's identity too, so the hero hides until it is drawn
 * again (stale.mjs), as the template's own figure does.
 */
export function heroSources(hero, { records, facts, templateContent }) {
  if (!hero) return null
  const sources = visualSources({ phones: hero.phones }, { records, facts })
  const front = Array.isArray(hero.phones) ? facts.get(hero.phones[0])?.facts?.form : undefined
  return {
    ...sources,
    identity: { phones: sources.identity.phones.map(phone => ({ ...phone, content: templateContent.get(phone.path) ?? null })) },
    // The first heading on the front phone's screen: null when its capture
    // shows none, undefined while the template has no capture.
    frontTitle: front ? (front.title ?? null) : undefined,
  }
}

/**
 * Every indexable page whose card comes from data/seo/page-image-cards/:
 * `{ path, kind, family, entry, content, sources, heroSources, footer, accent, cover, excluded, missing }`.
 * A page with no entry yet is `missing`; it keeps the share image it had. A
 * marketing page set to noindex (NOINDEXED_MARKETING_PAGES) gets no card.
 * `templatePages` are the template pages (templates.mjs), for the content of
 * the templates a hero shows.
 */
export function cardImagePages({ pages = collectMarketingPages(), records = readPageImageData(), facts = readPageImageFacts(), registry = cardRegistry(), templatePages } = {}) {
  const recordsByPath = records instanceof Map ? records : recordMap(records)
  const factsByPath = facts instanceof Map ? facts : recordMap(facts)
  const hubs = hubPaths(pages)
  let templateContent = null
  const contentOfTemplates = () => (templateContent ||= new Map((templatePages ?? templateImagePages({ pages }))
    .map(page => [normalizePageImagePath(page.path), page.content])))
  return pages
    .filter(page => page.family !== 'templates' && !isNoindexedMarketingPath(page.url))
    .map((page) => {
      const path = normalizePageImagePath(page.url)
      const found = cardEntry(registry.entries.get(path)?.entry || null)
      const excluded = cardExclusion(path)
      const entry = excluded ? null : found
      const sources = visualSources(entry?.visual, { records: recordsByPath, facts: factsByPath })
      const hero = entry?.hero ? heroSources(entry.hero, { records: recordsByPath, facts: factsByPath, templateContent: contentOfTemplates() }) : null
      const first = entry?.visual?.phone ?? entry?.visual?.phones?.[0]
      return {
        path,
        kind: KIND,
        family: pageImageFamily(path),
        entry,
        // A page with no hero hashes as it did before heroes, so its images stay current.
        content: entry ? stableHash({ version: CARD_VERSION, entry, sources: sources.identity, ...(hero ? { hero: hero.identity } : {}) }) : null,
        sources,
        heroSources: hero,
        footer: cardFooter(path, hubs),
        accent: GOVERNMENT_FORM_ARTICLE.test(path) || (first && isGovernmentFormSlug(String(first).replace('/templates/', ''))) ? 'gov' : 'brand',
        cover: BLOG_POST.test(path),
        excluded,
        missing: excluded || entry ? null : 'no entry in data/seo/page-image-cards/',
      }
    })
    .sort((a, b) => a.path.localeCompare(b.path))
}

/**
 * What is wrong with the entries: their words and visuals, entries of pages
 * that get no card from them, and two cards with the same words.
 */
export function checkCardEntries({ registry = cardRegistry(), pages }) {
  const errors = [...registry.errors]
  const warnings = []
  const byPath = new Map(pages.map(page => [page.path, page]))
  const words = new Map()
  const heroes = new Map()
  const fronts = new Map()
  for (const [path, { group, entry }] of registry.entries) {
    errors.push(...cardEntryErrors(path, entry).map(message => `page-image-cards/${group}.js: ${message}`))
    const page = byPath.get(path)
    if (TEMPLATE_PAGE.test(path) && !page) errors.push(`page-image-cards/${group}.js: ${path} is a template's page, whose card shows its own form`)
    else if (page?.excluded) errors.push(`page-image-cards/${group}.js: ${path} keeps its own share image (${page.excluded}); delete the entry`)
    else if (!page) warnings.push(`page-image-cards/${group}.js: ${path} is not an indexable page; delete the entry`)
    const key = `${cleanText(entry?.kicker)}|${cleanText(entry?.headline)}`
    if (words.has(key)) errors.push(`page-image-cards/${group}.js: ${path} has the kicker and headline of ${words.get(key)}`)
    else words.set(key, path)
    // Each page's hero is its own: no two show the same templates, in any order.
    if (Array.isArray(entry?.hero?.phones)) {
      const set = [...entry.hero.phones].sort().join('|')
      if (heroes.has(set)) errors.push(`page-image-cards/${group}.js: ${path} has the hero of ${heroes.get(set)}`)
      else heroes.set(set, path)
      // The front phone says at a glance what the hero is about: its screen
      // opens with a title, and no other hero leads with it.
      const [front] = entry.hero.phones
      if (page?.heroSources?.frontTitle === null) errors.push(`page-image-cards/${group}.js: ${path} leads its hero with ${front}, whose first screen opens with no title; lead with a template whose screen opens with its title`)
      if (fronts.has(front)) errors.push(`page-image-cards/${group}.js: ${path} leads its hero with ${front}, as ${fronts.get(front)} does; lead with a template no other hero leads with`)
      else fronts.set(front, path)
    }
  }
  return { errors, warnings }
}

/** What a card's words are made from, kept beside its image data (data/seo/page-image-facts/). */
export function wordFacts(page) {
  return {
    kind: KIND,
    path: page.path,
    cover: Boolean(page.cover),
    entry: page.entry,
    names: page.sources?.names || [],
    ...(page.entry?.hero ? { heroNames: page.heroSources?.names || [] } : {}),
  }
}

const COUNTED = Object.freeze({ 2: 'שתי', 3: 'שלוש', 4: 'ארבע' })

// Quoted names as a Hebrew list. The quotes mark where each name ends, so a
// name with a comma or "או" of its own needs no comma before the last "ו".
function quotedNames(names) {
  const items = names.map(name => quoted(speakableText(name)))
  if (items.length < 2) return items.join('')
  const last = items[items.length - 1]
  return `${items.slice(0, -1).join(', ')} ${/^[\u0590-\u05FF"״׳']/.test(last) ? 'ו' : 'ו-'}${last}`
}

// "לטופס 501, לטופס 116 ולטופס 250"
function formList(numbers) {
  const items = numbers.map(number => `לטופס ${number}`)
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ו${items[items.length - 1]}`
}

/**
 * The alt text and caption of a page's hero. The alt text names the templates
 * it shows, front phone first, as each template's own figure names it
 * (figureTitle in templates.mjs); the caption says what the reader is looking
 * at without naming them again. A hero of government-form templates gives
 * their form numbers, with a word that the official forms are filed elsewhere.
 */
export function heroWords(hero, names) {
  if (!hero || !names?.length) return null
  const alt = `${COUNTED[names.length] || names.length} תבניות של Formy בטלפון: ${quotedNames(names)}`
  const forms = (hero.phones || []).map(path => GOVERNMENT_FORM_TEMPLATE.exec(path)?.[1])
  const caption = forms.length && forms.every(Boolean)
    ? `כך נראות בטלפון התבניות של Formy ${formList(forms)}, עוד לפני שתשנו בהן משהו. את הטפסים הרשמיים עצמם מגישים בדרך שכל רשות קבעה.`
    : 'כך נראות בטלפון התבניות האלה, עוד לפני שתשנו בהן משהו.'
  return { alt, caption }
}

function visualPhrase(visual, names, english) {
  if (!visual) return null
  if (visual.code !== undefined) return `with ${cleanText(visual.alt)}`
  if (visual.shot !== undefined) return english ? `with a screenshot of ${cleanText(visual.alt)}` : `עם צילום מסך של ${speakableText(visual.alt)}`
  if (names.length === 1) return `עם צילום מסך של התבנית ${quotedNames(names)} בטלפון`
  if (names.length > 1) return `עם ${COUNTED[names.length] || names.length} תבניות בטלפון: ${quotedNames(names)}`
  return null
}

/**
 * Every word on and about a card, from its facts: the kicker, headline and
 * sub it draws, and the alt text that says what it shows. A blog post's
 * cover has the same alt text and no caption.
 */
export function pageWords(facts) {
  const { entry, names = [] } = facts
  const english = entry.lang === 'en'
  const speak = english ? cleanText : speakableText
  const headline = speak(entry.headline)
  const noun = cardNoun(facts.path, entry)
  const saysNoun = Boolean(noun) && headline.includes(noun)
  const end = /[?!]$/.test(headline) ? '' : '.'
  const visual = visualPhrase(entry.visual, names, english)
  let alt
  if (visual) alt = saysNoun ? `${headline}, ${visual}.` : `${headline}${end} ${noun}, ${visual}.`
  else {
    const sub = entry.sub ? ` ${speak(entry.sub)}.` : ''
    alt = `${headline}${end}${sub}${saysNoun ? '' : ` ${noun}.`}`
  }
  const hero = heroWords(entry.hero, facts.heroNames)
  return {
    card: {
      kicker: cleanText(entry.kicker),
      headline: cleanText(entry.headline),
      ...(entry.sub && !entry.visual ? { sub: cleanText(entry.sub) } : {}),
      alt,
    },
    figures: {
      ...(facts.cover ? { [PAGE_COVER_FIGURE_ID]: { alt } } : {}),
      ...(hero ? { [PAGE_HERO_FIGURE_ID]: hero } : {}),
    },
  }
}
