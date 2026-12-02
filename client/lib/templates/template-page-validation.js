// The shape checks for the per-template data files: the tutorial video
// (client/data/templates/videos/<slug>.json), the page override
// (client/data/templates/pages/<slug>.json) and the cover
// (client/data/templates/covers/<slug>.json). A page reads its files through
// these (lib/templates/template-page-registry.js, loaded only for a slug that
// has a file), the sitemap reads every file through them, and a unit test runs
// them over every committed file, so a malformed file fails CI instead of
// shipping a broken page. Contract: client/data/templates/README.md.

import {
  DESKTOP_TITLE_BUDGET,
  auditDescription,
  auditTitle,
  renderTitleWithBrand,
} from '../seo/serp-appearance.js'
import {
  TEMPLATE_COVER_KEYS,
  TEMPLATE_COVER_SCHEMA,
  TEMPLATE_COVER_VARIANTS,
  isTemplateCoverVersion,
} from './template-cover.js'
import { extractAnchorIds } from '../seo/jump-links.js'
import { isTemplateMediaBasename } from './template-media.js'
import { TEMPLATE_FIELD_OVERRIDES, TEMPLATE_PAGE_BLOCK_FIELDS, TEMPLATE_PAGE_OVERRIDE_SCHEMA, isGovernmentUrl, ownedPageOverrideProblems } from './template-page-override.js'
import {
  TEMPLATE_VIDEO_PLACEMENTS,
  TEMPLATE_VIDEO_POSTER_FORMATS,
  TEMPLATE_VIDEO_SCHEMA,
  YOUTUBE_ID_PATTERN,
  normalizeTemplateVideo,
  templateVideoYoutubeId,
} from './template-video-data.js'

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const isText = (value) => typeof value === 'string' && value.trim().length > 0
const textLength = (value) => [...String(value).trim()].length

// ---------------------------------------------------------------- the video

const VERSION = /^[0-9a-f]{8}$/
const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/
const BYTE_KEYS = Object.freeze(['video', 'jpg', 'webp', 'avif', 'captions'])
// YouTube's chapter rules, which the page shares: 3 or more chapters, the
// first at 0:00, none shorter than 10 seconds. The series uses 3-5.
const MIN_CHAPTERS = 3
const MAX_CHAPTERS = 5
const MIN_CHAPTER_SECONDS = 10
const MAX_VIDEO_BYTES = 16 * 1024 * 1024
// The 9:16 cut plays against the main cut's chapters, captions and ?t= links.
const PORTRAIT_DURATION_TOLERANCE = 0.5
const MAX_POSTER_ALT = 150

const VIDEO_KEYS = new Set([
  'schema', 'slug', 'version', 'recordedAt', 'uploadDate', 'title', 'description', 'duration',
  'width', 'height', 'media', 'portrait', 'chapters', 'cues', 'placement', 'youtubeId',
  'youtube_id', 'placements', 'screenOnly', 'posterAlt',
])

const isPositiveNumber = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0
const isPositiveInteger = (value) => Number.isInteger(value) && value > 0

export function isCalendarDate(value) {
  if (typeof value !== 'string' || !CALENDAR_DATE.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

// Today's date in Israel, YYYY-MM-DD: the calendar the files' dates use.
export function israelToday(now = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(now)
  }
  catch {
    return new Date(now.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10)
  }
}

const isIsoTimestamp = (value) => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  && !Number.isNaN(Date.parse(value))

function checkMedia(media, { prefix, label, errors, warnings }) {
  if (!isObject(media)) {
    errors.push(`${label} must be an object`)
    return
  }
  const named = (key, value, ext) => {
    const expected = `${prefix}.${ext}`
    if (value !== expected || !isTemplateMediaBasename(value)) {
      errors.push(`${label}.${key} must be the bare file name ${expected} (got ${JSON.stringify(value ?? null)})`)
    }
  }
  named('video', media.video, 'mp4')
  if (!isObject(media.poster)) {
    errors.push(`${label}.poster must be an object with jpg, webp and avif`)
  }
  else {
    for (const format of TEMPLATE_VIDEO_POSTER_FORMATS) named(`poster.${format}`, media.poster[format], format)
  }
  named('captions', media.captions, 'he.vtt')
  if (media.bytes !== undefined) {
    if (!isObject(media.bytes)) {
      errors.push(`${label}.bytes must be an object`)
    }
    else {
      for (const key of BYTE_KEYS) {
        if (media.bytes[key] !== undefined && !isPositiveInteger(media.bytes[key])) {
          errors.push(`${label}.bytes.${key} must be a positive whole number of bytes`)
        }
      }
      if (isPositiveInteger(media.bytes.video) && media.bytes.video > MAX_VIDEO_BYTES) {
        warnings.push(`${label}.bytes.video is ${media.bytes.video} bytes, over the 16 MB web encode budget`)
      }
    }
  }
}

// Shape check for one data file. Errors fail CI; warnings are printed.
export function validateTemplateVideo(data, { slug: expectedSlug } = {}) {
  const errors = []
  const warnings = []
  if (!isObject(data)) return { errors: ['the file must hold one JSON object'], warnings }

  for (const key of Object.keys(data)) {
    if (!VIDEO_KEYS.has(key)) warnings.push(`unknown key "${key}" is ignored`)
  }

  if (data.schema !== TEMPLATE_VIDEO_SCHEMA) errors.push(`schema must be ${TEMPLATE_VIDEO_SCHEMA}`)
  if (typeof data.slug !== 'string' || !SLUG.test(data.slug)) {
    errors.push('slug must be a lowercase template slug')
  }
  else if (expectedSlug && data.slug !== expectedSlug) {
    errors.push(`slug "${data.slug}" does not match the file name "${expectedSlug}.json"`)
  }
  const slug = typeof data.slug === 'string' ? data.slug : ''
  if (typeof data.version !== 'string' || !VERSION.test(data.version)) {
    errors.push('version must be 8 lowercase hex characters')
  }
  if (!isIsoTimestamp(data.recordedAt)) errors.push('recordedAt must be an ISO 8601 timestamp with a zone')
  if (!isCalendarDate(data.uploadDate)) errors.push('uploadDate must be a real YYYY-MM-DD date')

  if (!isText(data.title)) errors.push('title is required')
  else if (textLength(data.title) > 70) errors.push(`title is ${textLength(data.title)} characters; the limit is 70`)
  if (!isText(data.description)) {
    errors.push('description is required')
  }
  else {
    const length = textLength(data.description)
    if (length < 120 || length > 200) errors.push(`description is ${length} characters; it must be 120-200`)
  }

  if (!isPositiveNumber(data.duration)) errors.push('duration must be a positive number of seconds')
  if (!isPositiveInteger(data.width) || !isPositiveInteger(data.height)) {
    errors.push('width and height must be positive whole pixels')
  }

  checkMedia(data.media, { prefix: `${slug}.${data.version}`, label: 'media', errors, warnings })

  if (data.portrait !== undefined && data.portrait !== null) {
    if (!isObject(data.portrait)) {
      errors.push('portrait must be null or an object')
    }
    else {
      const portraitVersion = /^[a-z0-9-]+-portrait\.([0-9a-f]{8})\.mp4$/.exec(String(data.portrait.video || ''))?.[1]
      if (!portraitVersion) {
        errors.push(`portrait.video must be named ${slug}-portrait.<8 hex characters>.mp4`)
      }
      else {
        checkMedia(data.portrait, { prefix: `${slug}-portrait.${portraitVersion}`, label: 'portrait', errors, warnings })
      }
      if (!isPositiveNumber(data.portrait.duration)) {
        errors.push('portrait.duration must be a positive number of seconds')
      }
      else if (isPositiveNumber(data.duration) && Math.abs(data.portrait.duration - data.duration) > PORTRAIT_DURATION_TOLERANCE) {
        errors.push(`portrait.duration is ${data.portrait.duration} seconds and duration ${data.duration}: the cuts share one timeline, so they may differ by ${PORTRAIT_DURATION_TOLERANCE} seconds at most`)
      }
      if (!isPositiveInteger(data.portrait.width) || !isPositiveInteger(data.portrait.height)) {
        errors.push('portrait.width and portrait.height must be positive whole pixels')
      }
      else if (data.portrait.height <= data.portrait.width) {
        errors.push(`portrait must be taller than it is wide (got ${data.portrait.width}x${data.portrait.height})`)
      }
    }
  }

  if (!Array.isArray(data.chapters)) {
    errors.push('chapters must be an array')
  }
  else {
    if (data.chapters.length < MIN_CHAPTERS || data.chapters.length > MAX_CHAPTERS) {
      errors.push(`there are ${data.chapters.length} chapters; there must be ${MIN_CHAPTERS}-${MAX_CHAPTERS}`)
    }
    data.chapters.forEach((chapter, index) => {
      const where = `chapters[${index}]`
      if (!isObject(chapter)) {
        errors.push(`${where} must be an object`)
        return
      }
      if (typeof chapter.start !== 'number' || !Number.isFinite(chapter.start) || chapter.start < 0) {
        errors.push(`${where}.start must be a number of seconds`)
      }
      else if (isPositiveNumber(data.duration) && chapter.start >= data.duration) {
        errors.push(`${where}.start is past the end of the video`)
      }
      if (index === 0 && chapter.start !== 0) errors.push('the first chapter must start at 0')
      const next = data.chapters[index + 1]
      const end = next === undefined ? data.duration : isObject(next) ? next.start : undefined
      if (typeof chapter.start === 'number' && typeof end === 'number' && end - chapter.start < MIN_CHAPTER_SECONDS) {
        errors.push(`${where} lasts ${Math.round((end - chapter.start) * 10) / 10} seconds; every chapter needs at least ${MIN_CHAPTER_SECONDS}`)
      }
      if (!isText(chapter.title)) errors.push(`${where}.title is required`)
      else if (textLength(chapter.title) > 28) errors.push(`${where}.title is longer than 28 characters`)
    })
  }

  if (!Array.isArray(data.cues) || data.cues.length === 0) {
    errors.push('cues must be a non-empty array')
  }
  else {
    data.cues.forEach((cue, index) => {
      const where = `cues[${index}]`
      if (!isObject(cue)) {
        errors.push(`${where} must be an object`)
        return
      }
      const timed = typeof cue.start === 'number' && typeof cue.end === 'number'
        && Number.isFinite(cue.start) && Number.isFinite(cue.end)
      if (!timed || cue.start < 0 || cue.end <= cue.start) {
        errors.push(`${where} needs start < end in seconds`)
      }
      else if (isPositiveNumber(data.duration) && cue.start >= data.duration) {
        errors.push(`${where} starts past the end of the video`)
      }
      if (!isText(cue.text)) errors.push(`${where}.text is required`)
      const previous = data.cues[index - 1]
      if (index > 0 && isObject(previous) && typeof previous.start === 'number' && timed && cue.start < previous.start) {
        errors.push(`${where} is out of order`)
      }
    })
  }

  if (data.placement !== undefined && !TEMPLATE_VIDEO_PLACEMENTS.includes(data.placement)) {
    errors.push(`placement must be one of ${TEMPLATE_VIDEO_PLACEMENTS.join(', ')}`)
  }

  const hasCanonical = data.youtubeId !== undefined && data.youtubeId !== null
  const hasAlias = data.youtube_id !== undefined && data.youtube_id !== null
  if (hasCanonical && hasAlias && data.youtubeId !== data.youtube_id) {
    errors.push('youtubeId and youtube_id disagree; keep youtubeId only')
  }
  if (data.youtube_id !== undefined) warnings.push('youtube_id is an alias; write youtubeId')
  const youtubeId = templateVideoYoutubeId(data)
  if (youtubeId !== null && (typeof youtubeId !== 'string' || !YOUTUBE_ID_PATTERN.test(youtubeId))) {
    errors.push('youtubeId must be null or an 11-character YouTube video id')
  }

  if (data.placements !== undefined && !Array.isArray(data.placements)) {
    errors.push('placements must be an array')
  }

  if (data.screenOnly !== undefined && typeof data.screenOnly !== 'boolean') {
    errors.push('screenOnly must be true or false')
  }

  if (data.posterAlt !== undefined) {
    if (!isText(data.posterAlt)) errors.push('posterAlt must be text when present')
    else if (textLength(data.posterAlt) > MAX_POSTER_ALT) {
      errors.push(`posterAlt is ${textLength(data.posterAlt)} characters; the limit is ${MAX_POSTER_ALT}`)
    }
  }

  return { errors, warnings }
}

// Validates and normalizes in one step; null when the file must not render.
export function readTemplateVideo(data, { slug } = {}) {
  const { errors } = validateTemplateVideo(data, { slug })
  return errors.length ? null : normalizeTemplateVideo(data)
}

// ------------------------------------------------------- the page override

const PAGE_FIELDS = Object.freeze(['intro', 'sources', 'keywords', 'last_reviewed', 'official_source', 'online_service', ...TEMPLATE_PAGE_BLOCK_FIELDS])
const OVERRIDE_KEYS = new Set(['schema', 'slug', ...TEMPLATE_FIELD_OVERRIDES, ...PAGE_FIELDS])
const SOURCE_KEYS = new Set(['title', 'url', 'publisher', 'accessed'])
const QUESTION_KEYS = new Set(['question', 'answer'])
const OFFICIAL_SOURCE_KEYS = new Set(['url', 'name', 'publisher', 'date_modified'])
const ONLINE_SERVICE_KEYS = new Set(['url', 'label'])
const ONLINE_SERVICE_LABEL_MAX = 40

const INTRO_MAX = 320
const SEO_DESCRIPTION_RANGE = [120, 155]

const hasMarkup = (value) => /<[a-z!/]/i.test(String(value))

export function isHttpsUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('https://')) return false
  try {
    return Boolean(new URL(value).hostname)
  }
  catch {
    return false
  }
}

// Markup that must never reach v-html from a data file.
export function unsafeHtmlProblems(html, { allowH1 = false } = {}) {
  const problems = []
  const text = String(html)
  if (/<\s*(?:script|style|iframe|object|embed|form|input|button|link|meta|base|svg|math)\b/i.test(text)) {
    problems.push('contains an element that is not allowed (script, style, iframe, form controls, embeds)')
  }
  if (/\son[a-z]+\s*=/i.test(text)) problems.push('contains an inline event handler')
  if (/(?:javascript|vbscript|data):/i.test(text)) problems.push('contains a script or data URL')
  if (!allowH1 && /<h1[\s>]/i.test(text)) problems.push('contains an <h1>; the page owns the only one, start at <h2>')
  return problems
}

// A download is a gov.il-style https link or a file on this site.
const isDownloadUrl = (value) => isHttpsUrl(value) || (typeof value === 'string' && /^\/files\/[\w./-]+$/.test(value))

function checkPlainText(data, key, errors, { max } = {}) {
  if (data[key] === undefined) return
  if (!isText(data[key])) {
    errors.push(`${key} must be non-empty text`)
    return
  }
  if (hasMarkup(data[key])) errors.push(`${key} must be plain text, without HTML`)
  if (max && textLength(data[key]) > max) errors.push(`${key} is ${textLength(data[key])} characters; the limit is ${max}`)
}

// --------------------------------------------------- the page blocks
// quick_facts, page_sections, howto and glossary replace blocks a template's
// page already has, or are the blocks of an owned template's page
// (template-page-override.js). The limits leave room over the longest
// hard-coded block in pages/templates/[slug].vue.

const BLOCK_LIMITS = Object.freeze({
  facts: 8, factLabel: 30, factValue: 240,
  sections: 30, sectionName: 80, sectionDescription: 200,
  minSteps: 2, steps: 12, howtoName: 110, howtoDescription: 320, stepName: 80, stepText: 400,
  terms: 30, term: 60, definition: 320,
})
const FACT_KEYS = new Set(['label', 'value'])
const SECTION_KEYS = new Set(['id', 'name', 'description'])
const HOWTO_KEYS = new Set(['name', 'description', 'steps'])
const STEP_KEYS = new Set(['name', 'text', 'section'])
const TERM_KEYS = new Set(['term', 'definition'])
// An element id in the description, written without its "#".
const SECTION_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const HTML_ENTITIES = { nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' }

// The words a reader sees in an HTML fragment.
export function visibleText(html) {
  return String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (entity, decimal, hex, name) => {
      if (decimal || hex) return String.fromCodePoint(Number.parseInt(decimal || hex, decimal ? 10 : 16))
      return HTML_ENTITIES[name.toLowerCase()] ?? entity
    })
    .replace(/\s+/g, ' ')
}

function checkBlockText(value, where, errors, { max, required = true }) {
  if (value === undefined && !required) return
  if (!isText(value)) errors.push(`${where} must be non-empty text`)
  else if (hasMarkup(value)) errors.push(`${where} must be plain text, without HTML`)
  else if (textLength(value) > max) errors.push(`${where} is ${textLength(value)} characters; the limit is ${max}`)
}

function checkBlockList(list, key, errors, { max, min = 1, itemKeys, check }) {
  if (!Array.isArray(list) || list.length < min) {
    errors.push(min > 1 ? `${key} must list at least ${min} entries` : `${key} must be a non-empty array`)
    return
  }
  if (list.length > max) errors.push(`${key} has ${list.length} entries; the limit is ${max}`)
  list.forEach((item, index) => {
    const where = `${key}[${index}]`
    if (!isObject(item)) {
      errors.push(`${where} must be an object`)
      return
    }
    for (const field of Object.keys(item)) {
      if (!itemKeys.has(field)) errors.push(`${where} has an unknown field "${field}"`)
    }
    check(item, where)
  })
}

// `anchors` holds the description's element ids, when the description is known.
function checkSectionId(value, where, errors, anchors) {
  if (typeof value !== 'string' || !SECTION_ID.test(value)) {
    errors.push(`${where} must be an element id from the description, such as "car-sale-legal", without "#"`)
  }
  else if (anchors && !anchors.has(value)) {
    errors.push(`${where} "${value}" is not an id in the page's description`)
  }
}

// On an owned template's page the facts box and the steps are the file's own,
// shown beside the description, so a text the description already holds word
// for word would say the same thing twice. A text counts from four words, as
// shorter phrases recur naturally; a fact's label with its value counts at
// any length. Punctuation and markup are ignored.
const REPEAT_MIN_WORDS = 4
const wordsOf = (text) => (visibleText(text).match(/[\p{L}\p{N}]+/gu) || []).join(' ')

function checkOwnedRepeats(data, html, errors) {
  const said = ` ${wordsOf(html)} `
  const repeats = (text, minWords = REPEAT_MIN_WORDS) => {
    const words = isText(text) ? wordsOf(text) : ''
    return words !== '' && words.split(' ').length >= minWords && said.includes(` ${words} `)
  }
  const once = 'an owned template\'s page shows it beside the description, so say it in one place'
  if (Array.isArray(data.quick_facts)) {
    data.quick_facts.forEach((fact, index) => {
      if (!isObject(fact) || !isText(fact.label) || !isText(fact.value)) return
      if (repeats(`${fact.label} ${fact.value}`, 1) || repeats(fact.value)) {
        errors.push(`quick_facts[${index}] repeats the description word for word; ${once}`)
      }
    })
  }
  if (!isObject(data.howto)) return
  if (repeats(data.howto.description)) errors.push(`howto.description repeats the description word for word; ${once}`)
  if (Array.isArray(data.howto.steps)) {
    data.howto.steps.forEach((step, index) => {
      if (isObject(step) && repeats(step.text)) errors.push(`howto.steps[${index}].text repeats the description word for word; ${once}`)
    })
  }
}

function checkPageBlocks(data, errors, { description, questions, owned }) {
  const html = typeof data.description === 'string' ? data.description : description
  const anchors = typeof html === 'string' ? extractAnchorIds(html) : null

  if (data.quick_facts !== undefined) {
    const labels = new Set()
    checkBlockList(data.quick_facts, 'quick_facts', errors, {
      max: BLOCK_LIMITS.facts,
      itemKeys: FACT_KEYS,
      check: (fact, where) => {
        checkBlockText(fact.label, `${where}.label`, errors, { max: BLOCK_LIMITS.factLabel })
        checkBlockText(fact.value, `${where}.value`, errors, { max: BLOCK_LIMITS.factValue })
        const label = isText(fact.label) ? fact.label.trim() : null
        if (label && labels.has(label)) errors.push(`${where} repeats a label`)
        if (label) labels.add(label)
      },
    })
  }

  if (data.page_sections !== undefined) {
    const ids = new Set()
    checkBlockList(data.page_sections, 'page_sections', errors, {
      max: BLOCK_LIMITS.sections,
      itemKeys: SECTION_KEYS,
      check: (section, where) => {
        checkSectionId(section.id, `${where}.id`, errors, anchors)
        if (typeof section.id === 'string' && ids.has(section.id)) errors.push(`${where}.id is listed twice`)
        ids.add(section.id)
        checkBlockText(section.name, `${where}.name`, errors, { max: BLOCK_LIMITS.sectionName })
        checkBlockText(section.description, `${where}.description`, errors, { max: BLOCK_LIMITS.sectionDescription })
      },
    })
  }

  if (data.howto !== undefined) {
    const howto = data.howto
    if (!isObject(howto)) {
      errors.push('howto must be an object with its steps')
    }
    else {
      for (const field of Object.keys(howto)) {
        if (!HOWTO_KEYS.has(field)) errors.push(`howto has an unknown field "${field}"`)
      }
      for (const field of ['name', 'description']) {
        if (owned && howto[field] === undefined) {
          errors.push(`howto.${field} is required: an owned template's page has no HowTo of its own to take it from`)
        }
      }
      checkBlockText(howto.name, 'howto.name', errors, { max: BLOCK_LIMITS.howtoName, required: false })
      checkBlockText(howto.description, 'howto.description', errors, { max: BLOCK_LIMITS.howtoDescription, required: false })
      checkBlockList(howto.steps, 'howto.steps', errors, {
        max: BLOCK_LIMITS.steps,
        min: BLOCK_LIMITS.minSteps,
        itemKeys: STEP_KEYS,
        check: (step, where) => {
          checkBlockText(step.name, `${where}.name`, errors, { max: BLOCK_LIMITS.stepName })
          checkBlockText(step.text, `${where}.text`, errors, { max: BLOCK_LIMITS.stepText })
          if (step.section !== undefined) checkSectionId(step.section, `${where}.section`, errors, anchors)
        },
      })
    }
  }

  if (data.glossary !== undefined) {
    // Structured data may only describe what the page shows: every term must
    // be in the words a reader sees on it.
    const shown = typeof html === 'string'
      ? visibleText([
          html,
          ...(Array.isArray(data.questions) ? data.questions : (questions || []))
            .flatMap(item => [item?.question, item?.answer]),
          data.intro,
          ...(Array.isArray(data.quick_facts) ? data.quick_facts.flatMap(fact => [fact?.label, fact?.value]) : []),
          ...(isObject(data.howto) ? [data.howto.name, data.howto.description] : []),
          ...(isObject(data.howto) && Array.isArray(data.howto.steps) ? data.howto.steps.flatMap(step => [step?.name, step?.text]) : []),
        ].filter(text => typeof text === 'string').join(' \n '))
      : null
    const terms = new Set()
    checkBlockList(data.glossary, 'glossary', errors, {
      max: BLOCK_LIMITS.terms,
      itemKeys: TERM_KEYS,
      check: (entry, where) => {
        checkBlockText(entry.term, `${where}.term`, errors, { max: BLOCK_LIMITS.term })
        checkBlockText(entry.definition, `${where}.definition`, errors, { max: BLOCK_LIMITS.definition })
        if (!isText(entry.term)) return
        const term = entry.term.trim()
        if (terms.has(term)) errors.push(`${where} repeats a term`)
        terms.add(term)
        if (shown !== null && !shown.includes(term)) errors.push(`${where}.term "${term}" does not appear on the page`)
      },
    })
  }

  if (owned && typeof html === 'string') checkOwnedRepeats(data, html, errors)
}

// Shape check for one override file. Errors fail CI; warnings are printed.
// `description` and `questions` are the template's own, which the override's
// replace when it has them: knowing them, the section ids and glossary terms
// are checked against what the page shows. `owned` is true for a Formy-owned
// template, whose page blocks are the file's own (template-page-override.js)
// and whose template fields live in its content file only.
export function validateTemplatePageOverride(data, {
  slug: expectedSlug,
  knownSlugs = null,
  today = israelToday(),
  description = null,
  questions = null,
  owned = false,
} = {}) {
  const errors = []
  const warnings = []
  if (!isObject(data)) return { errors: ['the file must hold one JSON object'], warnings }

  for (const key of Object.keys(data)) {
    if (!OVERRIDE_KEYS.has(key)) errors.push(`unknown field "${key}" (a misspelt field would silently change nothing)`)
  }
  // Every field is optional, these two included: the file name is the slug.
  if (data.schema === undefined) warnings.push(`schema is missing; write "schema": ${TEMPLATE_PAGE_OVERRIDE_SCHEMA}`)
  else if (data.schema !== TEMPLATE_PAGE_OVERRIDE_SCHEMA) errors.push(`schema must be ${TEMPLATE_PAGE_OVERRIDE_SCHEMA}`)
  if (data.slug === undefined) {
    if (!expectedSlug) errors.push('slug is required when the file name is unknown')
  }
  else if (typeof data.slug !== 'string' || !SLUG.test(data.slug)) {
    errors.push('slug must be a lowercase template slug')
  }
  else if (expectedSlug && data.slug !== expectedSlug) {
    errors.push(`slug "${data.slug}" does not match the file name "${expectedSlug}.json"`)
  }
  const slug = data.slug ?? expectedSlug
  if (owned) errors.push(...ownedPageOverrideProblems(data, { slug }))

  if (data.seo_title !== undefined) {
    if (!isText(data.seo_title)) {
      errors.push('seo_title must be non-empty text')
    }
    else {
      const rendered = renderTitleWithBrand(data.seo_title.trim())
      if (textLength(rendered) > DESKTOP_TITLE_BUDGET) {
        errors.push(`seo_title renders as ${textLength(rendered)} characters ("${rendered}"); the limit is ${DESKTOP_TITLE_BUDGET}`)
      }
      for (const problem of auditTitle(data.seo_title.trim())) errors.push(`seo_title: ${problem}`)
      if (hasMarkup(data.seo_title)) errors.push('seo_title must be plain text, without HTML')
    }
  }
  if (data.seo_description !== undefined) {
    if (!isText(data.seo_description)) {
      errors.push('seo_description must be non-empty text')
    }
    else {
      const length = textLength(data.seo_description)
      const [min, max] = SEO_DESCRIPTION_RANGE
      if (length < min || length > max) errors.push(`seo_description is ${length} characters; it must be ${min}-${max}`)
      for (const problem of auditDescription(data.seo_description)) errors.push(`seo_description: ${problem}`)
      if (hasMarkup(data.seo_description)) errors.push('seo_description must be plain text, without HTML')
    }
  }
  checkPlainText(data, 'h1', errors)
  checkPlainText(data, 'short_description', errors)
  checkPlainText(data, 'intro', errors, { max: INTRO_MAX })
  checkPlainText(data, 'download_label', errors)

  if (data.description !== undefined) {
    if (!isText(data.description)) {
      errors.push('description must be non-empty HTML')
    }
    else {
      for (const problem of unsafeHtmlProblems(data.description)) errors.push(`description ${problem}`)
      const anonymous = (data.description.match(/<h[23](?:\s(?![^>]*\bid=)[^>]*)?>/gi) || []).length
      if (anonymous) warnings.push(`description has ${anonymous} <h2>/<h3> without an id; the page links to sections by id`)
    }
  }

  if (data.questions !== undefined) {
    if (!Array.isArray(data.questions) || data.questions.length === 0) {
      errors.push('questions must be a non-empty array')
    }
    else {
      const seen = new Set()
      data.questions.forEach((item, index) => {
        const where = `questions[${index}]`
        if (!isObject(item)) {
          errors.push(`${where} must be an object`)
          return
        }
        for (const key of Object.keys(item)) {
          if (!QUESTION_KEYS.has(key)) errors.push(`${where} has an unknown field "${key}"`)
        }
        if (!isText(item.question)) errors.push(`${where}.question is required`)
        else if (hasMarkup(item.question)) errors.push(`${where}.question must be plain text`)
        if (!isText(item.answer)) errors.push(`${where}.answer is required`)
        else for (const problem of unsafeHtmlProblems(item.answer)) errors.push(`${where}.answer ${problem}`)
        const key = isText(item.question) ? item.question.trim() : null
        if (key && seen.has(key)) errors.push(`${where} repeats a question`)
        if (key) seen.add(key)
      })
    }
  }

  if (data.sources !== undefined) {
    if (!Array.isArray(data.sources) || data.sources.length === 0) {
      errors.push('sources must be a non-empty array')
    }
    else {
      const urls = new Set()
      data.sources.forEach((source, index) => {
        const where = `sources[${index}]`
        if (!isObject(source)) {
          errors.push(`${where} must be an object`)
          return
        }
        for (const key of Object.keys(source)) {
          if (!SOURCE_KEYS.has(key)) errors.push(`${where} has an unknown field "${key}"`)
        }
        if (!isText(source.title)) errors.push(`${where}.title is required`)
        else if (hasMarkup(source.title)) errors.push(`${where}.title must be plain text`)
        if (!isHttpsUrl(source.url)) errors.push(`${where}.url must be an https:// URL`)
        else if (urls.has(source.url)) errors.push(`${where}.url is listed twice`)
        else urls.add(source.url)
        if (source.publisher !== undefined && (!isText(source.publisher) || hasMarkup(source.publisher))) {
          errors.push(`${where}.publisher must be plain text`)
        }
        if (source.accessed !== undefined && !isCalendarDate(source.accessed)) {
          errors.push(`${where}.accessed must be a real YYYY-MM-DD date`)
        }
      })
    }
  }

  if (data.related_templates !== undefined) {
    if (!Array.isArray(data.related_templates)) {
      errors.push('related_templates must be an array of template slugs')
    }
    else {
      const seen = new Set()
      data.related_templates.forEach((related, index) => {
        if (typeof related !== 'string' || !SLUG.test(related)) {
          errors.push(`related_templates[${index}] must be a template slug`)
          return
        }
        if (related === slug) errors.push(`related_templates[${index}] is the page itself`)
        if (seen.has(related)) errors.push(`related_templates[${index}] is listed twice`)
        seen.add(related)
        if (knownSlugs && !knownSlugs.has(related)) {
          warnings.push(`related_templates[${index}] "${related}" is not in the local catalog; check that it exists`)
        }
      })
    }
  }

  if (data.keywords !== undefined) {
    if (!Array.isArray(data.keywords) || data.keywords.length === 0) {
      errors.push('keywords must be a non-empty array of phrases')
    }
    else {
      const seen = new Set()
      data.keywords.forEach((keyword, index) => {
        if (!isText(keyword) || hasMarkup(keyword) || keyword.includes(',')) {
          errors.push(`keywords[${index}] must be one plain phrase without commas`)
          return
        }
        const key = keyword.trim()
        if (seen.has(key)) errors.push(`keywords[${index}] is listed twice`)
        seen.add(key)
      })
    }
  }

  if (data.last_reviewed !== undefined) {
    if (!isCalendarDate(data.last_reviewed)) errors.push('last_reviewed must be a real YYYY-MM-DD date')
    // It becomes the visible "עודכן" date and the sitemap lastmod, neither
    // of which may claim a review that has not happened yet.
    else if (data.last_reviewed > today) errors.push(`last_reviewed ${data.last_reviewed} is in the future`)
  }

  if (data.download_url !== undefined && !isDownloadUrl(data.download_url)) {
    errors.push('download_url must be an https:// URL or a /files/... path on this site')
  }

  if (data.official_source !== undefined) {
    const source = data.official_source
    if (!isObject(source) || Object.keys(source).length === 0) {
      errors.push('official_source must be an object with url, name, publisher and/or date_modified')
    }
    else {
      for (const key of Object.keys(source)) {
        if (!OFFICIAL_SOURCE_KEYS.has(key)) errors.push(`official_source has an unknown field "${key}"`)
      }
      if (source.url !== undefined && !isHttpsUrl(source.url)) errors.push('official_source.url must be an https:// URL')
      for (const key of ['name', 'publisher']) {
        if (source[key] !== undefined && (!isText(source[key]) || hasMarkup(source[key]))) {
          errors.push(`official_source.${key} must be plain text`)
        }
      }
      if (source.date_modified !== undefined && !isCalendarDate(source.date_modified)) {
        errors.push('official_source.date_modified must be a real YYYY-MM-DD date')
      }
    }
  }

  // The government's own online service, offered before the PDF.
  if (data.online_service !== undefined) {
    const service = data.online_service
    if (!isObject(service)) {
      errors.push('online_service must be an object with url and label')
    }
    else {
      for (const key of Object.keys(service)) {
        if (!ONLINE_SERVICE_KEYS.has(key)) errors.push(`online_service has an unknown field "${key}"`)
      }
      if (!isHttpsUrl(service.url) || !isGovernmentUrl(service.url)) {
        errors.push('online_service.url must be an https:// URL on gov.il')
      }
      if (!isText(service.label) || hasMarkup(service.label)) {
        errors.push('online_service.label must be plain text')
      }
      else if (textLength(service.label) > ONLINE_SERVICE_LABEL_MAX) {
        errors.push(`online_service.label is ${textLength(service.label)} characters; the limit is ${ONLINE_SERVICE_LABEL_MAX}`)
      }
    }
  }

  checkPageBlocks(data, errors, { description, questions, owned })

  return { errors, warnings }
}

// Validates; null when the file must not change the page. The result always
// carries its slug, from the file name when the file leaves it out.
export function readTemplatePageOverride(data, { slug } = {}) {
  const { errors } = validateTemplatePageOverride(data, { slug })
  if (errors.length) return null
  return { ...data, schema: TEMPLATE_PAGE_OVERRIDE_SCHEMA, slug: data.slug ?? slug }
}

// -------------------------------------------------------------- the cover

const COVER_KEYS = new Set(['schema', 'slug', 'version', 'alt', 'bytes'])
const ALT_RANGE = [30, 120]
const HEBREW_LETTERS = /[\u05D0-\u05EA]/gu
const LATIN_LETTERS = /[a-z]/giu
// A screen reader announces an image already; "a picture of" adds nothing.
const ALT_OPENERS = /^(?:תמונה|תמונת|צילום|איור|image|photo|picture)(?=\s|$)/iu
// The page's name and the brand sit next to the image already.
const ALT_STUFFING = /תבנית|טמפלייט|פורמי|template|formy/iu

// Shape check for one cover file. Errors fail CI; warnings are printed.
export function validateTemplateCover(data, { slug: expectedSlug } = {}) {
  const errors = []
  const warnings = []
  if (!isObject(data)) return { errors: ['the file must hold one JSON object'], warnings }

  for (const key of Object.keys(data)) {
    if (!COVER_KEYS.has(key)) warnings.push(`unknown key "${key}" is ignored`)
  }

  if (data.schema !== TEMPLATE_COVER_SCHEMA) errors.push(`schema must be ${TEMPLATE_COVER_SCHEMA}`)
  if (typeof data.slug !== 'string' || !SLUG.test(data.slug)) {
    errors.push('slug must be a lowercase template slug')
  }
  else if (expectedSlug && data.slug !== expectedSlug) {
    errors.push(`slug "${data.slug}" does not match the file name "${expectedSlug}.json"`)
  }
  if (!isTemplateCoverVersion(data.version)) errors.push('version must be 8 lowercase hex characters')

  if (!isText(data.alt)) {
    errors.push('alt must describe in Hebrew what the cover shows')
  }
  else {
    const alt = data.alt.trim()
    const length = textLength(alt)
    if (length < ALT_RANGE[0] || length > ALT_RANGE[1]) {
      errors.push(`alt is ${length} characters; it must be ${ALT_RANGE[0]}-${ALT_RANGE[1]}`)
    }
    if (/[\r\n]/.test(data.alt)) errors.push('alt must be one line')
    if (/[<>]/.test(alt)) errors.push('alt must be plain text')
    if (/https?:\/\/|www\./i.test(alt)) errors.push('alt must not hold a URL')
    const hebrew = alt.match(HEBREW_LETTERS)?.length ?? 0
    const latin = alt.match(LATIN_LETTERS)?.length ?? 0
    if (hebrew < 2 * latin || hebrew === 0) errors.push('alt must be written in Hebrew')
    if (ALT_OPENERS.test(alt)) errors.push('alt must say what is visible, not open with "תמונה של" or the like')
    if (ALT_STUFFING.test(alt)) warnings.push('alt names the template or the brand; describe what the picture shows')
  }

  if (!isObject(data.bytes)) {
    errors.push(`bytes must list ${TEMPLATE_COVER_KEYS.join(', ')}`)
  }
  else {
    for (const key of Object.keys(data.bytes)) {
      if (!TEMPLATE_COVER_KEYS.includes(key)) errors.push(`bytes has an unknown file "${key}"`)
    }
    for (const variant of TEMPLATE_COVER_VARIANTS) {
      const size = data.bytes[variant.key]
      if (!isPositiveInteger(size)) {
        errors.push(`bytes.${variant.key} must be a positive whole number of bytes`)
      }
      else if (variant.limit && size > variant.limit) {
        errors.push(`bytes.${variant.key} is ${size} bytes, over the ${variant.limit}-byte limit link previews accept`)
      }
      else if (size > variant.budget) {
        warnings.push(`bytes.${variant.key} is ${size} bytes, over its ${variant.budget}-byte budget`)
      }
    }
  }

  return { errors, warnings }
}

// What a page renders of a cover: its version and alt, or null when the file
// must not change the page.
export function usableTemplateCover(data, { slug } = {}) {
  const { errors } = validateTemplateCover(data, { slug })
  return errors.length ? null : { slug: data.slug, version: data.version, alt: data.alt.trim() }
}
