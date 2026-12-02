// The templates family: /templates/<slug>, one page per template
// (docs/seo/images/README.md, "Templates").
//
// Each page gets a figure of its form's first screen on a phone, and a share
// card with the template's name beside that screen. Both come from the live
// page, so they show the form as people really get it.
import { templateContentInputs } from '../../../../lib/seo/template-page-images.js'
import { readTemplateContentFiles } from '../../../../lib/templates/template-content-files.mjs'
import { collectMarketingPages } from '../../page-provenance-inventory.mjs'

export const FAMILY = 'templates'
export const FIGURE_ID = 'phone'

// The pages of this family that get no images from this pipeline, and why.
export const TEMPLATE_IMAGE_EXCLUSIONS = Object.freeze({
  'form-101': 'The page is the employer packet for Form 101, with no live form preview to capture; it keeps its own card from data/seo/og-card-definitions.js.',
})

const HEBREW = /[\u0590-\u05FF]/

// Government forms: /templates/form-<number>.
export const isGovernmentFormSlug = slug => /^form-\d+$/.test(slug)

/** Every indexable template page: `{ path, slug, content, government, excluded }`. */
export function templateImagePages({ files = readTemplateContentFiles(), pages = collectMarketingPages() } = {}) {
  return pages
    .filter(page => page.family === FAMILY)
    .map((page) => {
      const slug = page.url.slice('/templates/'.length)
      return {
        path: page.url,
        slug,
        content: templateContentInputs(files.get(slug)),
        government: isGovernmentFormSlug(slug),
        excluded: TEMPLATE_IMAGE_EXCLUSIONS[slug] || null,
      }
    })
    .sort((a, b) => a.path.localeCompare(b.path))
}

// The nouns a template is named for: "תבנית לטופס X" is "טופס X".
const FORM_NOUNS = 'טופס|סקר|שאלון|הסכם|מכתב|צ[׳\']קליסט|הצהרת|משוב|הערכת|פרוטוקול|בקשת|בקשה|חוזה|דוח|יומן|אישור|קבלה|הזמנה|הרשמה|רישום'
const TEMPLATE_PREFIX = new RegExp(`^תבנית\\s+(?:ל(?=(?:${FORM_NOUNS})(?:\\s|$)))?(?=\\S)`)

/** A template's name as a card or an alt text says it: "תבנית לטופס X" is "טופס X". */
export function displayName(name) {
  const trimmed = String(name || '').replace(/\s+/g, ' ').trim()
  return trimmed.replace(TEMPLATE_PREFIX, '') || trimmed
}

// Characters that show nothing, such as a word joiner or a direction mark.
// A screen reader may announce them, so alt text never carries them.
const INVISIBLE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g

export const cleanText = text => String(text || '').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim()

/**
 * Text as a screen reader should hear it. A screen reader reads a slash
 * aloud: "העובד/ת" names the word once, and "אזור / מחוז" is "אזור או מחוז".
 */
export function speakableText(text) {
  return cleanText(text)
    .replace(/([\u0590-\u05FF])\/(?:ת|ה|ית|ים|ות|יות)(?=[\s,.;:)]|$)/g, '$1')
    .replace(/(\p{L}[."״׳']?)\s*\/\s*(?=\p{L})/gu, '$1 או ')
}

// "א, ב וג": a Hebrew list, the last item joined by ו. Before a Latin letter
// or a digit the ו takes a hyphen ("ו-LinkedIn"). A last item that is itself
// a choice ("צוות או קבוצה") takes a comma before its ו, so "שם, וצוות או
// קבוצה" is not read as "שם וצוות, או קבוצה".
export function hebrewList(items) {
  const list = items.filter(Boolean)
  if (list.length <= 1) return list.join('')
  const last = list[list.length - 1]
  const joined = /^[\u0590-\u05FF"״׳']/.test(last) ? `ו${last}` : `ו-${last}`
  return `${list.slice(0, -1).join(', ')}${/\sאו\s/.test(last) ? ', ' : ' '}${joined}`
}

// Text in double quotes, unless it holds a double quote or a gershayim itself
// ("ת"ז"), which a second pair would only blur.
export const quoted = text => (/["״]/.test(text) ? text : `"${text}"`)

// Fillers: name, email, phone, a bare date and notes. An alt text names them
// only to fill a list of fewer than three labels.
const GENERIC_LABELS = new Set([
  'שם', 'שם מלא', 'שם פרטי', 'שם משפחה',
  'אימייל', 'כתובת אימייל', 'דוא"ל', 'דוא״ל', 'כתובת דוא"ל', 'כתובת דוא״ל', 'דואר אלקטרוני',
  'טלפון', 'מספר טלפון', 'טלפון נייד', 'נייד', 'מספר נייד', 'מספר טלפון נייד',
  'תאריך', 'הערות', 'הערות נוספות', 'פרטים נוספים',
])
// A label that only makes sense next to its field: "התקבל מאת", "ועבור".
const ENDS_IN_PREPOSITION = /(?:^|\s)ו?(?:מאת|עבור|על ידי|בשם|של|אצל)$/
// An instruction rather than a name: "ודרגו את מרכיבי הקורס".
const INSTRUCTION = /^ו?(?:דרגו|בחרו|סמנו|כתבו|צרפו|פרטו|ספרו|תארו|ציינו|הזינו|מלאו|העלו|אשרו|הוסיפו|שתפו|דרג|בחר|סמן|כתוב|צרף|פרט|ספר|תאר|ציין|הזן|מלא|העלה|אשר)(?=\s|$)/
const QUESTION_MARK = /[?？]\s*:?$/
// A label that asks without a question mark: "למה ממלאים את הטופס", or
// "עבור מה החיוב": "עבור", "בשביל", "על" or "עם" before "מה" or "מי", and
// "למי", "ממי" or "ממה". Not "כמה", which also means "a few"
// ("כמה מילים עליך"), nor "במה", which also means "a stage".
const ASKS = /^ו?(?:למה|מדוע|מה|מי|איך|כיצד|האם|מתי|איפה|היכן|לאן|מאיפה|מהיכן|איזה|איזו|אילו|באיזה|באיזו|באילו|לאיזה|לאיזו|מאיזה|מאיזו|למי|ממי|ממה|(?:עבור|בשביל|על|עם)\s(?:מה|מי))\s/
const isQuestion = label => QUESTION_MARK.test(label) || ASKS.test(label)

const nameLike = label => (
  !isQuestion(label)
  && !/[,:;]/.test(label)
  && !ENDS_IN_PREPOSITION.test(label)
  && !INSTRUCTION.test(label)
  && label.split(' ').length <= 5
  && label.length <= 32
)

/**
 * The labels a figure's alt text names: up to four, in the order the screen
 * shows them, in about 60 characters. A label is never cut, and `more` says
 * that the screen shows more than the alt names.
 *
 * The labels named follow each other on the screen. The list begins at the
 * first telling label the alt can name, and names every telling label after
 * it until one it cannot name or has no room for, where it ends. Name,
 * email, phone, a bare date and notes only fill a list of fewer than three,
 * from inside that stretch or just before it, so they are the only labels it
 * may pass over.
 */
export function altLabels(labels, { max = 4, budget = 60, genericUpTo = 3 } = {}) {
  const shown = [...new Set(labels.map(label => speakableText(label).replace(/\s*:$/, '')).filter(Boolean))]
  const generic = label => GENERIC_LABELS.has(label)
  const first = shown.findIndex(label => !generic(label) && nameLike(label))
  const named = new Set()
  let used = 0
  const fits = (label) => {
    const cost = label.length + (named.size ? 2 : 0)
    if (named.size && used + cost > budget) return false
    named.add(label)
    used += cost
    return true
  }
  // The stretch: from the label after the last telling one before the list,
  // to the first telling label the list cannot take. On a screen without a
  // telling label to name, from the first name, email, phone, bare date or
  // notes to the next label that is not one.
  let begin = first
  let end = shown.length
  if (first >= 0) {
    while (begin > 0 && generic(shown[begin - 1])) begin -= 1
    for (let index = first; index < shown.length; index += 1) {
      const label = shown[index]
      if (generic(label)) continue
      if (!nameLike(label) || named.size >= max || !fits(label)) {
        end = index
        break
      }
    }
  } else {
    begin = shown.findIndex(generic)
    const after = shown.findIndex((label, index) => index > begin && !generic(label))
    if (after >= 0) end = after
  }
  for (let index = Math.max(begin, 0); begin >= 0 && index < end && named.size < genericUpTo; index += 1) {
    if (generic(shown[index])) fits(shown[index])
  }
  const picked = shown.filter(label => named.has(label))
  return { picked, more: picked.length < shown.length, questions: shown.filter(isQuestion) }
}

const PLACEHOLDER = /\[([^\]]+)\]/

/**
 * What the figure's alt text calls the form: its own title, which names the
 * form, unless it is a placeholder, a question or not Hebrew. Then the title
 * on the screen, unless it is one of those or a heading below the first
 * field; then the template's name. The screen's first heading may name only
 * the form's first section ("פרטי יום העבודה"), so it comes second.
 */
export function figureTitle({ name, title, formTitle, titleBelowField = false }) {
  const usable = text => Boolean(text) && !PLACEHOLDER.test(text) && !isQuestion(text)
  const visible = speakableText(title).replace(/\s*:$/, '')
  const own = speakableText(formTitle).replace(/\s*:$/, '')
  const shown = usable(own) && HEBREW.test(own)
    ? own
    : usable(visible) && !titleBelowField ? visible : speakableText(name)
  // "[להשלמה: שם ההסכם]" is a place for "שם ההסכם": the alt says "מקום לשם
  // ההסכם", not "מקום ללהשלמה: שם ההסכם".
  const placeholder = cleanText(PLACEHOLDER.exec(cleanText(title))?.[1]).replace(/^להשלמה\s*:\s*/, '') || null
  return { shown: displayName(shown), placeholder }
}

/** True when what the figure shows is a Hebrew form: its title or its labels. */
export function capturedFormIsHebrew(capture) {
  const text = [capture.title, ...capture.labels].filter(Boolean).join(' ')
  const hebrew = (text.match(/[\u0590-\u05FF]/g) || []).length
  const latin = (text.match(/[A-Za-z]/g) || []).length
  return HEBREW.test(text) && hebrew >= latin
}

// The figure says what the screen shows: the form's title and the fields a
// visitor sees first. The caption, under the figure for everyone, says what
// the picture is: this form on a phone, as the template comes.
export function figureText({ name, title, formTitle, labels = [], titleBelowField = false, introShare = 0, fieldCount, multiPage = false, government = false }) {
  const { shown, placeholder } = figureTitle({ name, title, formTitle, titleBelowField })
  const { picked, more, questions } = altLabels(labels)
  const list = hebrewList(more ? [...picked, 'עוד'] : picked)
  const fields = picked.length === 1 && !more ? 'השדה' : 'השדות'
  const hasFields = labels.length > 0 || fieldCount > 0
  let alt
  if (!hasFields) alt = `${shown}. בתחילת הטופס יש רק טקסט, והשדות מופיעים בהמשך`
  else if (picked.length && introShare >= 1 / 3) alt = `${shown}, עם טקסט פתיחה ואחריו ${fields} ${list}`
  else if (picked.length) alt = `${shown}, עם ${fields} ${list}`
  else if (questions.length && questions[0].length <= 80) {
    alt = introShare > 0
      ? `${shown}, עם טקסט פתיחה ואחריו השאלה ${quoted(questions[0])}`
      : `${shown}. בראש הטופס השאלה ${quoted(questions[0])}`
  }
  else alt = `${shown}, עם השדות הראשונים של הטופס`
  if (placeholder) {
    alt += /^ה/.test(placeholder) ? `. בכותרת יש מקום שבו ממלאים: ${placeholder}` : `. בכותרת יש מקום ל${placeholder}`
  }
  // "טופס בקשת תור" is named once: not "הטופס "טופס בקשת תור"".
  const form = /^טופס\s/.test(shown) ? quoted(shown) : `הטופס ${quoted(shown)}`
  const caption = government
    ? multiPage
      ? `כך נראה בטלפון העמוד הראשון בתבנית ${quoted(shown)} של Formy, עוד לפני שתשנו בה משהו.`
      : `כך נראית בטלפון התבנית ${quoted(shown)} של Formy, עוד לפני שתשנו בה משהו.`
    : multiPage
      ? `כך נראה בטלפון העמוד הראשון של ${form}, עוד לפני שתשנו בו משהו.`
      : `כך נראה ${form} בטלפון, עוד לפני שתשנו בו משהו.`
  return { alt, caption }
}

const FORM_NUMBER = /^(טופס\s+\d+)\s*[-–—:]\s*(\S.*)$/

/**
 * The card's words: a kicker, the headline, and the alt text of the card. A
 * government form's card says the phone shows Formy's template ("שלה"), not
 * the official form the number names.
 */
export function cardText({ name, government, withShot }) {
  const full = displayName(name)
  const numbered = government ? FORM_NUMBER.exec(full) : null
  const spoken = speakableText(full)
  const lead = /[?!]$/.test(spoken) ? `${spoken} ` : `${spoken}. `
  return {
    kicker: numbered ? numbered[1] : government ? 'טפסים ממשלתיים' : 'תבנית טופס',
    headline: numbered ? numbered[2] : full,
    alt: !withShot
      ? `${lead}תבנית ב-Formy.`
      : government
        ? `${lead}תבנית ב-Formy, עם צילום מסך שלה בטלפון.`
        : `${lead}תבנית ב-Formy, עם צילום מסך של הטופס בטלפון.`,
  }
}

/**
 * What a page's words are made from: what the render saw on the live page.
 * The render keeps them beside the page's image data
 * (data/seo/page-image-facts/), so the words can be written again, and
 * checked, without a browser.
 */
export function wordFacts({ name, government, withShot, capture }) {
  return {
    name,
    government: Boolean(government),
    withShot: Boolean(withShot),
    form: withShot
      ? {
          title: capture.title ?? null,
          formTitle: capture.formTitle ?? null,
          labels: capture.labels || [],
          titleBelowField: Boolean(capture.titleBelowField),
          introShare: capture.introShare || 0,
          fieldCount: capture.fieldCount || 0,
          multiPage: Boolean(capture.multiPage),
        }
      : null,
  }
}

/** Every word on and about a page's images, from its facts: the card's, and each figure's by id. */
export function pageWords(facts) {
  return {
    card: cardText(facts),
    figures: facts.form ? { [FIGURE_ID]: figureText({ ...facts.form, name: facts.name, government: facts.government }) } : {},
  }
}
