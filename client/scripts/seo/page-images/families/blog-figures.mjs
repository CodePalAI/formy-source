// The figures inside the text of blog posts and template pages
// (docs/seo/images/README.md, "Figures inside blog posts" and "Figures inside
// template pages"). A post's entry in data/seo/page-image-cards/blog.js lists
// them (`figures`), and a template page's entry in
// data/seo/template-page-figures.js; each sits under the section whose heading
// it names (on a template page at the section's end, or just past the element
// that holds its `after`), and each is made from one source:
//
//   phone:   '/templates/<slug>', that template's own phone figure, shown as
//            it is, from the template's own files (in a post only);
//   diagram: '<name>', drawn from ../diagrams/<name>.html (../diagram.mjs);
//   capture: '<still>', a still of the product that ../captures/blog-stills.mjs
//            takes on a local app stack, cut to the entry's `crop` (CSS px of
//            the still) by ../still.mjs when a render is given the run's
//            folder (--stills).
//
// Each names the words of the page it shows (`quotes`). When one of them
// leaves the page, or the entry or its source changes after the figure was
// made, that figure alone hides (stale.mjs) until someone looks at it again;
// the cover and the other figures stay. A capture's source is the scene that
// takes its still (../captures/scenario.mjs), its crop and the importer, and
// on a template page the template's forms too (figure-text.mjs).
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative } from 'node:path'

import { blogPosts } from '../../../../data/seo/blog-posts.js'
import { templatePageFigures } from '../../../../data/seo/template-page-figures.js'
import {
  PAGE_BODY_FIGURE_KINDS,
  PAGE_BODY_FIGURE_SOURCE_TYPES,
  PAGE_COVER_FIGURE_ID,
  PAGE_HERO_FIGURE_ID,
  isPageBodyFigure,
  normalizePageImagePath,
  pageBodyFigureStaleKey,
  stableHash,
} from '../../../../lib/seo/page-images.js'
import { SCENARIO_DIR, SCENARIO_FILES, stillScenario } from '../captures/scenario.mjs'
import {
  CLIENT_ROOT,
  diagramSourceFile,
  diagramSourceHash,
  figureFileSize,
  publicFile,
  readPageImageData,
  stillEncoderVersion,
} from '../lib.mjs'
import { STILLS_ROOT, stillBudget } from '../still.mjs'
import { BANNED, cardRegistry } from './cards.mjs'
import { imagePages } from './index.mjs'
import { TEMPLATE_FIGURES_FILE, templatePageForm, templatePageText } from './figure-text.mjs'
import { FIGURE_ID as TEMPLATE_FIGURE_ID, cleanText } from './templates.mjs'

const POST_PATH = /^\/blog\/[a-z0-9]+(?:-[a-z0-9]+)*$/
const TEMPLATE_PATH = /^\/templates\/[a-z0-9]+(?:-[a-z0-9]+)*$/
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const HEBREW = /[\u0590-\u05FF]/
const FIELDS = Object.freeze(['id', 'section', 'after', ...PAGE_BODY_FIGURE_KINDS, 'crop', 'alt', 'caption', 'link', 'quotes'])
// Characters each text may take: an alt says what the picture shows, a
// caption one or two plain sentences, a link a few words.
const LIMITS = Object.freeze({ alt: [20, 200], caption: [20, 240], label: [4, 60] })
// A capture shows at its CSS width or narrower, never wider; at most this
// wide, its text still reads on a 360 px phone. Wider screens are cut to the
// part the text talks about, or split.
export const CAPTURE_CROP = Object.freeze({ minWidth: 160, maxWidth: 560, minHeight: 60, maxHeight: 900 })
// A capture's caption says that its data is a sample, and the day it was
// captured as d.m.yyyy, the day its record gives (capturedAt).
const SAMPLE_WORDS = /לדוגמה|בדוי/
const CAPTION_DAY = /(?<![\d.])(\d{1,2})\.(\d{1,2})\.(\d{4})(?![\d.])/g
export const captionDay = capturedAt => {
  const [year, month, day] = String(capturedAt).split('-').map(Number)
  return `${day}.${month}.${year}`
}

// A diagram is laid out at the width it shows at in a post (../diagram.mjs)
// and served at these widths, within these budgets. The check holds every
// diagram to DIAGRAM_LIMIT at the width nearest to it.
export const DIAGRAM_WIDTHS = Object.freeze([480, 800, 1200])
export const DIAGRAM_BUDGETS = Object.freeze({
  webp: Object.freeze({ 480: 24_000, 800: 40_000, 1200: 72_000 }),
  avif: Object.freeze({ 480: 20_000, 800: 32_000, 1200: 58_000 }),
})
export const DIAGRAM_LIMIT = Object.freeze({ width: 800, bytes: 40_000 })

export const rerenderCommand = paths => `npm run seo:images:render -- --only ${[paths].flat().join(',')}`
const REGISTRY_FILE = 'data/seo/page-image-cards/blog.js'
// The file that lists a page's figures, and what the page is called in messages.
const registryFor = path => (TEMPLATE_PATH.test(path) ? TEMPLATE_FIGURES_FILE : REGISTRY_FILE)
const nounOf = path => (TEMPLATE_PATH.test(path) ? 'page' : 'post')

const textOf = value => (Array.isArray(value)
  ? value.map(segment => (typeof segment === 'string' ? segment : segment?.text || '')).join('')
  : value)

/**
 * Every piece of text a post shows, each whole: a quote is found inside one
 * of them, never across two.
 */
export function postTextParts(post) {
  const parts = [post?.title, post?.excerpt, post?.intro]
  if (post?.howTo) {
    parts.push(post.howTo.name, post.howTo.description)
    for (const step of post.howTo.steps || []) parts.push(step?.name, step?.text)
  }
  for (const section of post?.sections || []) {
    parts.push(section.heading, section.listTitle, ...(section.paragraphs || []), ...(section.list || []))
    if (section.table) parts.push(section.table.caption, ...(section.table.headers || []), ...(section.table.rows || []).flat())
  }
  if (post?.clusterIndex) {
    parts.push(post.clusterIndex.heading, post.clusterIndex.intro)
    for (const group of post.clusterIndex.groups || []) {
      parts.push(group.title)
      for (const link of group.links || []) parts.push(link.label, link.description)
    }
  }
  parts.push(...(post?.keyTakeaways || []))
  for (const faq of post?.faqs || []) parts.push(faq.question, faq.answer)
  return parts.map(textOf).filter(part => typeof part === 'string' && part)
}

/**
 * What a post says, as the checks read a page's text (figure-text.mjs has a
 * template page's): `{ noun, headings, sections, parts }`, with no sections,
 * since a figure in a post always sits at its section's end. Null for no post.
 */
export function postText(post) {
  if (!post) return null
  return {
    noun: 'post',
    headings: new Set((post.sections || []).map(section => section.heading)),
    sections: null,
    parts: postTextParts(post),
  }
}

/**
 * The quotes of a figure's entry that its page no longer says, in order;
 * `text` is the page's text (postText, templatePageText) or a post.
 */
export function missingQuotes(definition, text) {
  const parts = Array.isArray(text?.parts) ? text.parts : postTextParts(text)
  return (Array.isArray(definition?.quotes) ? definition.quotes : [])
    .filter(quote => typeof quote !== 'string' || !quote || !parts.some(part => part.includes(quote)))
}

/**
 * Whether an element of the section `definition.section` of a page's text
 * holds `definition.after`; true for a figure with no `after`.
 */
export function afterFound(definition, text) {
  if (definition?.after === undefined) return true
  const blocks = text?.sections?.get(definition.section) || []
  return typeof definition.after === 'string' && Boolean(definition.after) && blocks.some(block => block.includes(definition.after))
}

/** A figure entry's one source, `{ kind, source }`, or null when it names none or more than one. */
export function figureSource(definition) {
  const kinds = PAGE_BODY_FIGURE_KINDS.filter(kind => definition && Object.hasOwn(definition, kind))
  return kinds.length === 1 ? { kind: kinds[0], source: definition[kinds[0]] } : null
}

/**
 * The figure entries of the posts and the template pages, by path:
 * `{ where, figures }`, where `where` is the file that lists them. A template
 * page's key that is not a template page's path is left out
 * (templateFigureRegistryErrors says so).
 */
export function bodyFigureDefinitions(registry = cardRegistry(), templates = templatePageFigures) {
  const definitions = new Map()
  for (const [path, { group, entry }] of registry.entries) {
    if (entry?.figures !== undefined && POST_PATH.test(path)) definitions.set(path, { where: `page-image-cards/${group}.js`, figures: entry.figures })
  }
  for (const [path, entry] of Object.entries(templates || {})) {
    if (TEMPLATE_PATH.test(path)) definitions.set(path, { where: TEMPLATE_FIGURES_FILE, figures: entry?.figures })
  }
  return definitions
}

/** What is wrong with data/seo/template-page-figures.js as a whole: its keys and their entries' shape. */
export function templateFigureRegistryErrors(templates = templatePageFigures) {
  const errors = []
  for (const [path, entry] of Object.entries(templates || {})) {
    const at = message => `${TEMPLATE_FIGURES_FILE}: ${path}: ${message}`
    if (!TEMPLATE_PATH.test(path)) errors.push(at('is not a template page, /templates/<slug>'))
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) errors.push(at('is { figures }'))
    else for (const key of Object.keys(entry)) if (key !== 'figures') errors.push(at(`unknown field ${key}`))
  }
  return errors
}

const postsByPath = posts => (posts instanceof Map
  ? posts
  : new Map(posts.map(post => [normalizePageImagePath(`/blog/${post.slug}`), post])))

/**
 * What the figures inside pages' text are worked out from: the records and
 * pages by path, the registries' entries (bodyFigureDefinitions), the posts,
 * `text(path)`, what a page says (postText, templatePageText), and
 * `form(path)`, the hash of a template page's forms (templatePageForm).
 */
export function bodyFigureContext({
  records = readPageImageData(),
  pages,
  registry = cardRegistry(),
  posts = blogPosts,
  templates = templatePageFigures,
  templateText = templatePageText,
  templateForm = templatePageForm,
} = {}) {
  const recordMap = records instanceof Map
    ? records
    : new Map(records.map(record => [normalizePageImagePath(record.path), record.data]))
  const list = pages instanceof Map ? null : (pages ?? imagePages({ registry }))
  const postMap = postsByPath(posts)
  const texts = new Map()
  const text = (path) => {
    if (!texts.has(path)) {
      texts.set(path, POST_PATH.test(path) ? postText(postMap.get(path)) : TEMPLATE_PATH.test(path) ? templateText(path) : null)
    }
    return texts.get(path)
  }
  const forms = new Map()
  const form = (path) => {
    if (!forms.has(path)) forms.set(path, TEMPLATE_PATH.test(path) ? templateForm(path) : null)
    return forms.get(path)
  }
  return {
    records: recordMap,
    pages: list ? new Map(list.map(page => [normalizePageImagePath(page.path), page])) : pages,
    definitions: bodyFigureDefinitions(registry, templates),
    posts: postMap,
    text,
    form,
  }
}

function wordsErrors(field, value, [min, max]) {
  if (typeof value !== 'string' || !value.trim()) return [`${field} is missing`]
  const errors = []
  if (value !== cleanText(value)) errors.push(`${field} has extra spaces, line breaks or invisible characters`)
  if (!HEBREW.test(value)) errors.push(`${field} is not in Hebrew`)
  if (value.length < min || value.length > max) errors.push(`${field} is ${value.length} characters; it takes ${min} to ${max}`)
  for (const [pattern, what] of BANNED) if (pattern.test(value)) errors.push(`${field} says ${what}: "${value}"`)
  return errors
}

/** What is wrong with a capture's crop: `{ x, y, width, height }`, whole CSS px of its still. */
export function cropErrors(crop) {
  const keys = crop && typeof crop === 'object' && !Array.isArray(crop) ? Object.keys(crop).sort().join(',') : ''
  if (keys !== 'height,width,x,y') return ['crop is { x, y, width, height }, in CSS px of the still']
  if (![crop.x, crop.y, crop.width, crop.height].every(value => Number.isInteger(value) && value >= 0)) return ['crop is in whole CSS px, none below 0']
  const errors = []
  const { minWidth, maxWidth, minHeight, maxHeight } = CAPTURE_CROP
  if (crop.width < minWidth || crop.width > maxWidth) {
    errors.push(`crop is ${crop.width} px wide; a capture is ${minWidth} to ${maxWidth} px wide, so its text reads on a phone: cut it to the part the text talks about, or split it`)
  }
  if (crop.height < minHeight || crop.height > maxHeight) errors.push(`crop is ${crop.height} px high; a capture is ${minHeight} to ${maxHeight} px high`)
  return errors
}

/**
 * What is wrong with one figure entry as it is written: its fields, words,
 * section, source and link. `headings` are the page's section headings and
 * `sections` the words of each element of each (a template page's, for
 * `after`); `noun` says what the page is ('post' or 'page') and `template`
 * whether it is a template page. `indexable(path)` says whether a page is
 * indexable, and `diagramExists(name)` whether ../diagrams has its HTML.
 */
export function figureEntryErrors(figure, {
  headings,
  sections = null,
  noun = 'post',
  template = false,
  indexable = () => true,
  diagramExists = name => existsSync(diagramSourceFile(name)),
  stillKnown = still => Boolean(stillScenario(still)),
} = {}) {
  if (!figure || typeof figure !== 'object' || Array.isArray(figure)) return ['is not an object']
  const errors = []
  for (const key of Object.keys(figure)) if (!FIELDS.includes(key)) errors.push(`unknown field ${key}`)
  if (!NAME.test(String(figure.id ?? ''))) errors.push('id is lowercase words joined by hyphens')
  else if ([PAGE_COVER_FIGURE_ID, PAGE_HERO_FIGURE_ID].includes(figure.id)) errors.push(`id ${figure.id} is the page's own ${figure.id}`)
  else if (template && figure.id === TEMPLATE_FIGURE_ID) errors.push(`id ${figure.id} is the template's own phone figure`)
  const sectionKnown = typeof figure.section === 'string' && Boolean(headings?.has(figure.section))
  if (!sectionKnown) errors.push(`section "${figure.section}" is not the heading of a section of the ${noun}`)
  if (figure.after !== undefined) {
    if (!template) errors.push('after is for a figure inside a template page; a figure in a post sits at its section\'s end')
    else if (typeof figure.after !== 'string' || !figure.after.trim() || figure.after !== figure.after.trim()) errors.push('after is words of the section, with no spaces around them')
    else if (sectionKnown && !afterFound(figure, { sections })) errors.push(`after: no element of the section "${figure.section}" says "${figure.after}"`)
  }

  const source = figureSource(figure)
  if (!source) errors.push(`names one source: ${PAGE_BODY_FIGURE_KINDS.join(', ')}`)
  else if (source.kind === 'phone' && template) errors.push('a template page shows its own phone figure already; a figure inside its text is a capture or a diagram')
  else if (source.kind === 'phone') {
    if (!TEMPLATE_PATH.test(String(source.source))) errors.push('phone is a template\'s page, /templates/<slug>')
    else if (!indexable(source.source)) errors.push(`phone: ${source.source} is not an indexable page`)
    // A template's phone always leads to the template it shows.
    if (figure.link?.to !== source.source) errors.push(`a template's phone links to its page (link: { to: '${source.source}', label })`)
  } else if (!NAME.test(String(source.source))) errors.push(`${source.kind} is a name in lowercase words joined by hyphens`)
  else if (source.kind === 'diagram' && !diagramExists(source.source)) {
    errors.push(`diagram: ${relative(CLIENT_ROOT, diagramSourceFile(source.source))} does not exist`)
  } else if (source.kind === 'capture' && !stillKnown(source.source)) {
    errors.push(`capture: no scene of ${SCENARIO_DIR}/${SCENARIO_FILES.script} takes the still ${source.source}`)
  }
  if (source?.kind === 'capture') errors.push(...cropErrors(figure.crop))
  else if (figure.crop !== undefined) errors.push('crop is for a capture only')

  errors.push(...wordsErrors('alt', figure.alt, LIMITS.alt))
  const caption = wordsErrors('caption', figure.caption, LIMITS.caption)
  errors.push(...caption)
  if (!caption.length) {
    if (!/[.!?]$/.test(figure.caption)) errors.push('caption ends a sentence, with a period')
    if (figure.caption.split(/(?<=[.!?])\s+/).length > 2) errors.push('caption is one or two sentences')
    if (figure.caption === figure.alt) errors.push('caption says something the alt does not: what the picture is for')
    if (source?.kind === 'capture') {
      if (!SAMPLE_WORDS.test(figure.caption)) errors.push('a capture\'s caption says that its data is a sample ("נתונים לדוגמה")')
      if (![...figure.caption.matchAll(CAPTION_DAY)].length) errors.push('a capture\'s caption says the day it was captured, as d.m.yyyy')
    }
  }
  // The times and dates on a captured screen are the sample's, not facts.
  if (source?.kind === 'capture' && /\d:\d\d|(?:19|20)\d\d/.test(String(figure.alt))) {
    errors.push('a capture\'s alt does not give the times or dates on the screen, which are the sample\'s')
  }
  if (figure.link !== undefined) {
    const link = figure.link
    const keys = link && typeof link === 'object' ? Object.keys(link).sort().join(',') : ''
    if (keys !== 'label,to') errors.push('link is { to, label }')
    else {
      if (typeof link.to !== 'string' || normalizePageImagePath(link.to) !== link.to) errors.push(`link.to ${link.to} is not a path written as ${normalizePageImagePath(link.to)}`)
      else if (!indexable(link.to)) errors.push(`link.to ${link.to} is not an indexable page`)
      errors.push(...wordsErrors('link.label', link.label, LIMITS.label))
      if (/[.!?]$/.test(String(link.label))) errors.push('link.label ends with a period')
    }
  }
  const quotes = figure.quotes
  if (!Array.isArray(quotes) || !quotes.length) errors.push(`quotes lists the words of the ${noun} the figure shows`)
  else {
    for (const quote of quotes) {
      if (typeof quote !== 'string' || !quote.trim()) errors.push('a quote is empty')
      else if (quote !== quote.trim()) errors.push(`quote "${quote}" starts or ends with a space`)
    }
    if (new Set(quotes).size !== quotes.length) errors.push('a quote is listed twice')
  }
  return errors
}

/**
 * What is wrong with a page's figure entries, as messages that name the page
 * and the figure. The page's text, the indexable pages, the diagrams and the
 * stills come from `text` (postText, templatePageText; or `post`, a post),
 * `indexable`, `diagramExists` and `stillKnown` (figureEntryErrors).
 */
export function bodyFigureEntryErrors(path, figures, { post, text = postText(post), indexable, diagramExists, stillKnown } = {}) {
  const at = message => `${path}: ${message}`
  const template = TEMPLATE_PATH.test(path)
  if (!template && !POST_PATH.test(path)) return [at('only a blog post or a template page shows figures inside its text')]
  if (!Array.isArray(figures) || !figures.length) return [at('figures lists one figure or more')]
  if (!text) {
    return [at(template
      ? 'no such template page whose text comes from the repository (data/templates/pages or an owned content file); a figure is checked against the words it sits in'
      : 'no such post in data/seo/blog-posts.js')]
  }
  const errors = []
  const ids = new Set()
  for (const [index, figure] of figures.entries()) {
    const label = `figure ${figure?.id || index + 1}`
    const options = { headings: text.headings, sections: text.sections, noun: text.noun, template, indexable, diagramExists, stillKnown }
    errors.push(...figureEntryErrors(figure, options).map(message => at(`${label}: ${message}`)))
    if (ids.has(figure?.id)) errors.push(at(`${label}: another figure of the ${text.noun} has this id`))
    ids.add(figure?.id)
  }
  return errors
}

/**
 * A template's phone figure as a post may show it: `{ figure }` while it is
 * current; `{ figure, reason }` while the template's own images wait for a
 * render or show an older form; `{ reason, missing: true }` when the template
 * has no phone figure to show.
 */
export function templatePhone(source, { records, pages }) {
  const page = pages.get(source)
  if (!page || page.kind !== 'template') return { reason: `${source} is not an indexable template page`, missing: true }
  if (page.excluded) return { reason: `${source} has no phone figure (${page.excluded})`, missing: true }
  const data = records.get(source)
  const figure = (data?.figures || []).find(entry => entry.id === TEMPLATE_FIGURE_ID && !isPageBodyFigure(entry))
  if (!figure) return { reason: `${source} has no phone figure`, missing: true }
  if (data.pending) return { figure, reason: `the images of ${source} wait for a render (${data.pending.reason || 'no reason given'})` }
  if (data.inputs?.content !== page.content) return { figure, reason: `the form of ${source} changed after its phone figure was captured` }
  return { figure }
}

/**
 * What a figure's picture is made from, or null when its source has none. A
 * capture on a template page (`path`) is made from the template's forms too.
 */
export function bodyFigureImage(definition, context, path = null) {
  const found = figureSource(definition)
  if (!found) return null
  const { kind, source } = found
  if (kind === 'phone') {
    const { figure } = templatePhone(source, context)
    return figure ? { kind, source, files: figure.files.map(file => file.src) } : null
  }
  if (kind === 'diagram') {
    const html = diagramSourceHash(source)
    return html ? { kind, source, html } : null
  }
  const scenario = stillScenario(source)
  if (!scenario) return null
  const { x, y, width, height } = definition.crop || {}
  const image = { kind, source, scene: scenario.hash, crop: { x, y, width, height }, encoder: stillEncoderVersion() }
  if (!path || !TEMPLATE_PATH.test(path)) return image
  const form = context.form?.(path) ?? null
  return form ? { ...image, form } : null
}

/**
 * The hashes a figure's record keeps (inputs): `image`, what its picture is
 * made from, and `content`, that and every word of its entry. A change to
 * either hides the figure until it is made again.
 */
export function bodyFigureInputs(definition, image) {
  const words = {
    id: definition.id,
    section: definition.section,
    // Only a template page's figure may have it, so a post's hashes stay as they were.
    ...(definition.after !== undefined ? { after: definition.after } : {}),
    alt: definition.alt,
    caption: definition.caption,
    link: definition.link ?? null,
    quotes: definition.quotes,
  }
  return { content: stableHash({ figure: words, image }), image: stableHash(image) }
}

/** A figure's record, from its entry and its picture; written after the page's own figures. */
export function bodyFigureRecord(definition, { inputs, width, height, files, extra = {} }) {
  const { kind, source } = figureSource(definition)
  return {
    id: definition.id,
    kind,
    source,
    section: definition.section,
    ...(definition.after !== undefined ? { after: definition.after } : {}),
    alt: definition.alt,
    caption: definition.caption,
    ...(definition.link ? { link: { to: definition.link.to, label: definition.link.label } } : {}),
    width,
    height,
    sourceType: PAGE_BODY_FIGURE_SOURCE_TYPES[kind],
    files: files.map(file => ({ ...file })),
    ...extra,
    inputs,
  }
}

/**
 * Why a figure in a page's record should hide, as `{ reason, fix }`, or null
 * while it still shows what the page says.
 */
export function bodyFigureStaleness(path, figure, context) {
  const render = `run \`${rerenderCommand(path)}\``
  const registry = registryFor(path)
  const noun = nounOf(path)
  const definition = (context.definitions.get(path)?.figures || []).find(entry => entry?.id === figure.id)
  if (!definition) return { reason: `it is no longer in ${registry}`, fix: `${render}, which removes it` }
  const text = context.text(path)
  const page = context.pages.get(path)
  if (!text || !page || page.excluded || page.missing) return { reason: `its ${noun} is not an indexable page with images`, fix: `delete its entry in ${registry}` }
  if (!text.headings.has(definition.section)) {
    return { reason: `the ${noun} has no section "${definition.section}"`, fix: `give it the heading of one of the ${noun}'s sections in ${registry}, then ${render}` }
  }
  if (!afterFound(definition, text)) {
    return { reason: `the section "${definition.section}" no longer says "${definition.after}"`, fix: `place it again (after) in ${registry}, then ${render}` }
  }
  const missing = missingQuotes(definition, text)
  if (missing.length) {
    return { reason: `the ${noun} no longer says "${missing[0]}"`, fix: `compare the figure with the ${noun} again, fix its quotes (or the figure) in ${registry}, then ${render}` }
  }
  const source = figureSource(definition)
  if (source?.kind === 'phone') {
    const phone = templatePhone(source.source, context)
    if (phone.reason) return { reason: phone.reason, fix: `run \`${rerenderCommand([source.source, path])}\`` }
  }
  const image = bodyFigureImage(definition, context, path)
  if (source?.kind === 'capture') {
    const found = captureStaleness(path, figure, definition, image)
    if (found) return found
  }
  if (!image || figure.inputs?.content !== bodyFigureInputs(definition, image).content) {
    return { reason: 'its entry or its picture changed after it was made', fix: render }
  }
  return null
}

const home = homedir()
const shortPath = folder => (folder.startsWith(`${home}/`) ? `~${folder.slice(home.length)}` : folder)
/** The commands that capture a still again, from the repository root through the heavy runner. */
export const captureCommand = still => `\`${SCENARIO_DIR}/run-blog-stills.sh build\`, then \`${SCENARIO_DIR}/run-blog-stills.sh capture --only ${still}\`, `
  + 'from the repository root through ~/.cache/formy-heavy/heavy-run.sh'
/** The render that imports a page's captures from a run's folder (`latest` or a path). */
export const importCommand = (path, folder) => `${rerenderCommand(path)} --stills ${folder}`

/**
 * Why a capture in a record no longer is what its entry asks for: its scene,
 * its crop or the importer changed, each with the commands that make it
 * again; null when only its words may differ.
 */
function captureStaleness(path, figure, definition, image) {
  const still = definition.capture
  const again = `capture it again (${captureCommand(still)}), then run \`${importCommand(path, 'latest')}\``
  if (!image && TEMPLATE_PATH.test(path) && stillScenario(still)) {
    return { reason: `the template of ${path} has no form in data/templates/content`, fix: `give ${path} its template, or delete the figure's entry in ${registryFor(path)}` }
  }
  if (!image) return { reason: `no scene of ${SCENARIO_DIR}/${SCENARIO_FILES.script} takes the still ${still}`, fix: `name a still a scene takes in ${registryFor(path)}, then ${again}` }
  if (figure.kind !== 'capture' || figure.source !== still) return { reason: `it was not imported from the still ${still}`, fix: again }
  const sameRun = figure.captureRun ? shortPath(join(STILLS_ROOT, figure.captureRun)) : null
  const reimport = sameRun
    ? `run \`${importCommand(path, sameRun)}\` (the run it came from; if that folder is gone, or the import finds its scene changed, ${again})`
    : again
  // A new importer may hash the scene its own way, so it is cut again from its
  // run first; the import itself refuses a still whose scene changed.
  if (figure.inputs?.encoder !== image.encoder) return { reason: 'the importer (still.mjs, captures/scenario.mjs or encode.mjs) changed after it was imported', fix: reimport }
  if (figure.inputs?.scene !== image.scene) {
    return { reason: `the scene that takes the still ${still} (${SCENARIO_DIR}, with its sample data) changed after it was captured`, fix: again }
  }
  if (image.form !== undefined && figure.inputs?.form !== image.form) {
    return { reason: 'the template\'s form (data/templates/content) changed after it was captured', fix: again }
  }
  if (stableHash(figure.crop ?? null) !== stableHash(image.crop)) return { reason: 'its crop changed after it was imported', fix: reimport }
  return null
}

/**
 * The figures inside pages' text to hide: `{ key, path, id, reason, fix }`,
 * where `key` is how runtimeConfig.public.pageImagesStale names it
 * (pageBodyFigureStaleKey). A page waiting for a render hides them all
 * already (withoutStaleFigures), so it is left out.
 */
export function staleBodyFigures(options = {}) {
  const context = options.context ?? bodyFigureContext(options)
  const stale = []
  for (const [path, data] of context.records) {
    if (data?.pending) continue
    for (const figure of (data?.figures || []).filter(isPageBodyFigure)) {
      const found = bodyFigureStaleness(path, figure, context)
      if (found) stale.push({ key: pageBodyFigureStaleKey(path, figure.id), path, id: figure.id, ...found })
    }
  }
  return stale.sort((a, b) => a.key.localeCompare(b.key))
}

/**
 * What a render does with each figure of each page (`only`: the paths to
 * work on, all by default): `{ path, wait?, figures: [{ id, action, reason,
 * definition, previous, inputs }], drop: [id] }`, where the action is
 *   keep:   it is current;
 *   reword: the same picture, with the entry's new words;
 *   link:   a template's phone, taken from the template's own files;
 *   draw:   a diagram, drawn and encoded again (a browser);
 *   import: a capture, cut and encoded again from its still in the run
 *           folder `stills` (../still.mjs);
 *   wait:   it cannot be made now: a capture waits for a run's folder
 *           (--stills), and a template's phone for the template's own render;
 *   skip:   its entry is wrong, or the post no longer says what it shows.
 * A figure that waits or is skipped keeps what it had, hidden while stale.
 * `drop` lists the figures of the record that no entry names any more.
 */
export function planBodyFigures({ context, only = null, force = false, diagramRenderer, stills = null }) {
  const paths = new Set(context.definitions.keys())
  for (const [path, data] of context.records) if ((data?.figures || []).some(isPageBodyFigure)) paths.add(path)
  const plans = []
  for (const path of [...paths].sort()) {
    if (only && !only.has(path)) continue
    const data = context.records.get(path)
    const page = context.pages.get(path)
    const definitions = context.definitions.get(path)?.figures || []
    const recorded = (data?.figures || []).filter(isPageBodyFigure)
    let wait = null
    if (!page || page.excluded || page.missing) wait = 'it is not an indexable page with images'
    else if (!data) wait = 'it has no images yet; its cover is made first'
    else if (data.pending) wait = `its images wait for a render (${data.pending.reason || 'no reason given'})`
    if (wait) {
      plans.push({ path, wait, figures: [], drop: [] })
      continue
    }
    const text = context.text(path)
    const indexable = target => context.pages.has(target)
    const problems = bodyFigureEntryErrors(path, definitions, { text, indexable })
    const declared = new Set()
    const figures = []
    for (const definition of Array.isArray(definitions) ? definitions : []) {
      const id = definition?.id
      const previous = recorded.find(figure => figure.id === id) || null
      const own = text
        ? figureEntryErrors(definition, { headings: text.headings, sections: text.sections, noun: text.noun, template: TEMPLATE_PATH.test(path), indexable })
        : []
      if (declared.has(id)) own.push(`another figure of the ${nounOf(path)} has this id`)
      declared.add(id)
      figures.push({ id, definition, previous, ...planFigure(definition, { path, own, problems, previous, text, context, force, diagramRenderer, stills }) })
    }
    plans.push({ path, figures, drop: recorded.map(figure => figure.id).filter(id => !declared.has(id)) })
  }
  return plans
}

function planFigure(definition, { path, own, problems, previous, text, context, force, diagramRenderer, stills }) {
  if (own.length || !text) return { action: 'skip', reason: (own.length ? own : problems).join('; ') }
  const missing = missingQuotes(definition, text)
  if (missing.length) return { action: 'skip', reason: `the ${text.noun} no longer says "${missing[0]}"; compare the figure with the ${text.noun} again and fix its quotes` }
  const { kind, source } = figureSource(definition)
  if (kind === 'phone') {
    const phone = templatePhone(source, context)
    if (phone.reason) return { action: 'wait', reason: `${phone.reason}; render the template first` }
  }
  const image = bodyFigureImage(definition, context, path)
  if (!image) return { action: 'skip', reason: `no source for ${kind} ${source}` }
  const inputs = {
    ...bodyFigureInputs(definition, image),
    ...(kind === 'diagram' ? { renderer: diagramRenderer } : {}),
    ...(kind === 'capture' ? { scene: image.scene, encoder: image.encoder } : {}),
    ...(image.form !== undefined ? { form: image.form } : {}),
  }
  const samePicture = previous?.kind === kind && previous.inputs?.image === inputs.image
    && (kind !== 'diagram' || previous.inputs?.renderer === diagramRenderer)
  if (samePicture && !force && previous.inputs?.content === inputs.content) return { action: 'keep', reason: 'current', inputs }
  if (kind === 'phone') return { action: 'link', reason: !previous ? 'new' : samePicture ? 'its words changed' : 'the template\'s phone changed', inputs }
  if (kind === 'diagram') {
    if (samePicture && !force) return { action: 'reword', reason: 'its words changed', inputs }
    return { action: 'draw', reason: !previous ? 'new' : force ? 'forced' : 'its diagram or the diagram renderer changed', inputs }
  }
  if (samePicture && !(force && stills)) {
    return previous.inputs?.content === inputs.content ? { action: 'keep', reason: 'current', inputs } : { action: 'reword', reason: 'its words changed', inputs }
  }
  // Only a new scene needs a new still; a new crop or importer cuts the same
  // still again (and the import refuses it if its scene changed after all).
  // A template's new form needs a new still too: the old one shows the old form.
  const formChanged = inputs.form !== undefined && previous?.inputs?.form !== inputs.form
  const sameSource = previous?.kind === 'capture' && previous.source === source && !formChanged
  const sameStill = sameSource && (previous.inputs?.encoder !== inputs.encoder || previous.inputs?.scene === inputs.scene)
  const change = !previous
    ? 'new'
    : samePicture ? 'forced' : sameStill ? 'its crop or importer changed' : formChanged ? 'the template\'s form changed' : 'its still or its scene changed'
  if (!stills) {
    const reason = sameStill && previous.captureRun
      ? `${change}; import it again from its run with --stills ${shortPath(join(STILLS_ROOT, previous.captureRun))}`
      : `${previous ? change : 'not imported yet'}; capture its still (${captureCommand(source)}) and import it with --stills <run folder or latest>`
    return { action: 'wait', reason }
  }
  return { action: 'import', reason: change, inputs }
}

// What a capture's record keeps of the still it was cut from.
const CAPTURE_FIELDS = Object.freeze(['crop', 'capturedAt', 'stackCommit', 'captureRun'])

/**
 * The record entry of a figure the plan makes without a browser (`link`,
 * `reword`), or null for the others.
 */
export function madeWithoutBrowser(planned, context) {
  const { definition, previous, inputs } = planned
  if (planned.action === 'link') {
    const { figure } = templatePhone(figureSource(definition).source, context)
    return bodyFigureRecord(definition, { inputs, width: figure.width, height: figure.height, files: figure.files })
  }
  if (planned.action === 'reword') {
    const extra = previous.kind === 'capture' ? Object.fromEntries(CAPTURE_FIELDS.map(field => [field, previous[field]])) : {}
    return bodyFigureRecord(definition, { inputs, width: previous.width, height: previous.height, files: previous.files, extra })
  }
  return null
}

/**
 * A post's record with its figures as a plan leaves them: its own figures
 * (the cover) first, then the figures inside its text in the order of their
 * entries. `made` maps an id to the entry made for it; a figure kept,
 * waiting or skipped keeps what it had, and a dropped one leaves.
 */
export function withBodyFigures(data, plan, made = new Map()) {
  const own = (data.figures || []).filter(figure => !isPageBodyFigure(figure))
  const body = plan.figures.flatMap(({ id, previous }) => (made.has(id) ? [made.get(id)] : previous ? [previous] : []))
  return { ...data, figures: [...own, ...body] }
}

function diagramWeightErrors(path, figure) {
  const widths = [...new Set((figure.files || []).map(file => file.width))]
  if (!widths.length) return []
  const nearest = widths.reduce((best, width) => (Math.abs(width - DIAGRAM_LIMIT.width) < Math.abs(best - DIAGRAM_LIMIT.width) ? width : best))
  return figure.files
    .filter(file => file.width === nearest && file.bytes > DIAGRAM_LIMIT.bytes)
    .map(file => `${path}#${figure.id}: ${file.src} is ${file.bytes} bytes; a diagram stays within ${DIAGRAM_LIMIT.bytes} at ${nearest} px, so draw it simpler`)
}

const readPublic = src => (existsSync(publicFile(src)) ? readFileSync(publicFile(src)) : null)

/**
 * Files of a drawn or captured figure whose pixels are not the size its record
 * gives, and a record whose size is not its largest file's. `readFile(src)`
 * gives a file's bytes, or null when it is missing (check.mjs reports that,
 * and bytes that differ).
 */
export function figureFileErrors(path, figure, readFile = readPublic) {
  const errors = []
  for (const file of figure.files || []) {
    const buffer = readFile(file.src)
    if (!buffer) continue
    const size = figureFileSize(buffer)
    if (!size) errors.push(`${path}#${figure.id}: ${file.src} is not a WebP or an AVIF`)
    else if (size.width !== file.width || size.height !== file.height) {
      errors.push(`${path}#${figure.id}: ${file.src} is ${size.width}x${size.height} pixels, the record says ${file.width}x${file.height}`)
    }
  }
  const largest = (figure.files || []).reduce((best, file) => (!best || file.width > best.width ? file : best), null)
  if (largest && (figure.width !== largest.width || figure.height !== largest.height)) {
    errors.push(`${path}#${figure.id}: the record says ${figure.width}x${figure.height}, its largest file is ${largest.width}x${largest.height}`)
  }
  return errors
}

/**
 * What is wrong with a capture's record: a caption whose day is not the day
 * it was captured, files that are not its crop at 1x and 2x, and files over
 * their byte budgets (../still.mjs).
 */
export function captureRecordErrors(path, figure) {
  const at = message => `${path}#${figure.id}: ${message}`
  const errors = []
  const day = captionDay(figure.capturedAt)
  const days = [...String(figure.caption).matchAll(CAPTION_DAY)].map(match => `${+match[1]}.${+match[2]}.${match[3]}`)
  if (!days.length || days.some(said => said !== day)) errors.push(at(`its caption says ${days.join(', ') || 'no day'}; it was captured on ${day} (capturedAt)`))
  const crop = figure.crop || {}
  const smallest = Math.min(...(figure.files || []).map(file => file.width))
  for (const file of figure.files || []) {
    const scale = file.width / smallest
    if (![1, 2].includes(scale) || file.width !== crop.width * scale || file.height !== crop.height * scale) {
      errors.push(at(`${file.src} is ${file.width}x${file.height}; a capture's files are its crop (${crop.width}x${crop.height}) at 1x and 2x`))
      continue
    }
    const format = file.type === 'image/avif' ? 'avif' : 'webp'
    const budget = stillBudget(format, file, scale)
    if (file.bytes > budget) errors.push(at(`${file.src} is ${file.bytes} bytes, over its ${budget} budget; crop it tighter`))
  }
  return errors
}

/**
 * What is wrong with the figures inside the posts and the template pages:
 * errors for entries that cannot be shown as written, a template with no
 * phone figure to show, a diagram that is too heavy or drawn by an older
 * renderer (`diagramRenderer`, when given), a drawn or captured figure whose
 * files are not the size its record says (`readFile`, see figureFileErrors)
 * and a capture whose record breaks captureRecordErrors; warnings for a
 * figure the page hides (stale) or does not show yet, each with its fix.
 * `templates`, `templateText` and `templateForm` stand in for the template
 * pages' registry and repository files (bodyFigureContext).
 */
export function checkBodyFigures({
  registry = cardRegistry(),
  pages,
  records = readPageImageData(),
  posts = blogPosts,
  templates = templatePageFigures,
  templateText,
  templateForm,
  diagramRenderer = null,
  readFile = readPublic,
} = {}) {
  const context = bodyFigureContext({ records, pages, registry, posts, templates, templateText, templateForm })
  const errors = [...templateFigureRegistryErrors(templates)]
  const warnings = []
  const indexable = target => context.pages.has(target)
  for (const [path, { where, figures }] of context.definitions) {
    const noun = nounOf(path)
    errors.push(...bodyFigureEntryErrors(path, figures, { text: context.text(path), indexable }).map(message => `${where}: ${message}`))
    if (!Array.isArray(figures)) continue
    const data = context.records.get(path)
    const recorded = new Map((data?.figures || []).filter(isPageBodyFigure).map(figure => [figure.id, figure]))
    for (const definition of figures) {
      const source = figureSource(definition)
      if (source?.kind === 'phone' && POST_PATH.test(path) && TEMPLATE_PATH.test(String(source.source))) {
        const phone = templatePhone(source.source, context)
        if (phone.missing) errors.push(`${where}: ${path}: figure ${definition.id}: ${phone.reason}`)
      }
      // A page with no images, or images that wait, says so itself.
      if (!data || data.pending || !context.pages.has(path)) continue
      const figure = recorded.get(definition?.id)
      if (!figure) {
        const make = source?.kind === 'capture'
          ? `capture its still (${captureCommand(source.source)}), then run \`${importCommand(path, 'latest')}\``
          : `run \`${rerenderCommand(path)}\``
        warnings.push(`${path}#${definition?.id}: not made yet, so the ${noun} does not show it; ${make}`)
        continue
      }
      const stale = bodyFigureStaleness(path, figure, context)
      if (stale) warnings.push(`${path}#${figure.id}: ${stale.reason}, so the ${noun} hides it; ${stale.fix}`)
      if (figure.kind === 'diagram' || figure.kind === 'capture') errors.push(...figureFileErrors(path, figure, readFile))
      if (figure.kind === 'capture') errors.push(...captureRecordErrors(path, figure))
      if (figure.kind === 'diagram') {
        if (diagramRenderer && figure.inputs?.renderer !== diagramRenderer) {
          errors.push(`${path}#${figure.id}: drawn by an older diagram renderer (diagram.mjs or encode.mjs changed); run \`${rerenderCommand(path)}\``)
        }
        errors.push(...diagramWeightErrors(path, figure))
      }
    }
    for (const id of recorded.keys()) {
      if (!figures.some(definition => definition?.id === id)) warnings.push(`${path}#${id}: no longer in ${where}, so the ${noun} hides it; run \`${rerenderCommand(path)}\`, which removes it`)
    }
  }
  for (const [path, data] of context.records) {
    if (context.definitions.has(path)) continue
    for (const figure of (data?.figures || []).filter(isPageBodyFigure)) {
      warnings.push(`${path}#${figure.id}: no longer in ${registryFor(path)}, so the ${nounOf(path)} hides it; run \`${rerenderCommand(path)}\`, which removes it`)
    }
  }
  return { errors, warnings }
}
