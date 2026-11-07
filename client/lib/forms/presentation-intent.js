/**
 * Does a form description ask, in so many words, for one question at a time?
 *
 * The AI composer starts every form as רציף (classic), and an author who wants
 * שלב-אחר-שלב (focused) says so either on the control beside the prompt or in
 * the prompt itself: "שאלה אחת בכל פעם", "כמו טייפפורם", "one question per
 * screen". This reads the second case so the control can flip where the author
 * sees it, and be flipped back.
 *
 * Deliberately narrow. Only a phrase that names the one-question experience
 * counts. "שלב" or "steps" on their own describe a classic form split into
 * pages ("טופס בשלושה שלבים", "a multi-step form", "add page breaks"), and
 * "one question" alone is usually a field ("add one question about
 * allergies"). A negation just before the phrase ("לא שאלה אחת בכל פעם",
 * "not step by step") cancels it.
 *
 * Mirrored on the server by `App\Service\AI\Prompts\Form\PresentationIntent`,
 * which applies the same reading to requests that arrive without an author's
 * choice. Change both together; each has its own test with the same phrases.
 */

export const PRESENTATION_INTENT_FOCUSED = 'focused'

// Hebrew points and cantillation (not the maqaf, U+05BE, which joins words),
// Arabic harakat and the superscript alef.
const MARKS = /[\u0591-\u05BD\u05BF-\u05C7\u064B-\u065F\u0670]/g
// Hyphens of every script, the Hebrew maqaf, and the Arabic tatweel.
const JOINERS = /[\u002D\u05BE\u2010-\u2015\u0640_/]+/g
const QUOTES = /[\u0022\u0027\u05F3\u05F4\u2018\u2019\u201C\u201D`]/g

/**
 * Lower-cased, unpointed, with hyphens read as spaces and Arabic letter
 * variants folded, so "שלב-אחר-שלב", "Step-by-Step" and "خطوةً بخطوة" each
 * match one spelling.
 */
export function normalizePromptForIntent(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(MARKS, '')
    // A line break ends a clause as surely as a full stop does.
    .replace(/\s*\n\s*/g, ' . ')
    .replace(QUOTES, '')
    .replace(JOINERS, ' ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
}

const HE_TYPEFORM = '(?:טייפ ?פורם|טייפ ?פורמס|טיפ ?פורם|typeform)'
const AR_TYPEFORM = '(?:تايب ?فورم|تيب ?فورم|typeform)'

/**
 * Each pattern runs against normalised text. Hebrew and Arabic have no word
 * boundary `\b` understands, so their phrases are long enough to stand on their
 * own; English ones are bounded.
 */
const FOCUSED_PATTERNS = [
  // Hebrew
  /שאלה (?:אחת |בודדת )?(?:ב|ל)?כל (?:פעם|מסך|עמוד|דף|שלב|שקופית)/u,
  /שאלה אחת (?:ל|על ה|על)(?:מסך|עמוד|דף)/u,
  /שאלה אחרי שאלה/u,
  /שלב (?:אחר|אחרי) שלב/u,
  /(?:מסך|עמוד|דף|שקופית)(?: נפרד| משלה| אחד)? (?:ל|עבור )כל שאלה/u,
  /כל שאלה (?:ב|על )(?:ה)?(?:מסך|עמוד|דף|שקופית) (?:נפרד|משלה|משלו|חדש)/u,
  new RegExp(`(?:כמו|בסגנון|בדומה ל|סטייל|דמוי|נוסח)\\s?(?:ב|ל|ה)?\\s?${HE_TYPEFORM}`, 'u'),

  // English
  /\bone question (?:at a time|per (?:screen|page|step|slide|view)|(?:on|in) (?:each|every) (?:screen|page|step|slide))\b/u,
  /\b(?:each|every) question (?:on|in|gets) (?:its own|a separate|a new|a single|one) (?:screen|page|step|slide)\b/u,
  /\b(?:a |one )?(?:screen|page|slide) (?:per|for each|for every) question\b/u,
  /\bquestion by question\b/u,
  /\bstep by step\b/u,
  /\btypeform (?:style|like|esque)\b/u,
  /\b(?:like|similar to|style of|in the style of|a la) (?:a )?typeform\b/u,

  // Arabic
  /سؤال(?:ا)? واحد(?:ا)? (?:في كل|بكل|لكل|كل) ?(?:مره|شاشه|صفحه|خطوه)/u,
  /سؤال(?:ا)? (?:في كل|بكل) ?مره/u,
  /سؤال(?:ا)? (?:تلو|بعد) (?:الاخر|سؤال)/u,
  /خطوه بخطوه/u,
  /(?:شاشه|صفحه)(?: منفصله| مستقله| خاصه)? لكل سؤال/u,
  /كل سؤال (?:في|على) (?:شاشه|صفحه) (?:منفصله|مستقله|خاصه|جديده)/u,
  new RegExp(`(?:مثل|على طريقه|باسلوب|بنمط|بشكل)\\s?${AR_TYPEFORM}`, 'u'),
]

// Words that, a few words before a phrase, turn it into its opposite.
const NEGATIONS = new Set([
  'לא', 'בלי', 'ללא', 'אל', 'אין', 'במקום',
  'not', 'no', 'without', 'dont', 'never', 'instead', 'avoid',
  'لا', 'بدون', 'ليس', 'غير', 'دون', 'بلا',
])
const NEGATION_WINDOW = 3

// A negation only reaches as far as its own clause: in "no page breaks, one
// question at a time" the "no" belongs to the page breaks.
const CLAUSE_BREAK = /[.,;:!?\n\u060C\u061B\u061F]/u

function isNegated(normalized, index) {
  const clauses = normalized.slice(0, index).split(CLAUSE_BREAK)
  const before = clauses[clauses.length - 1].trim()
  if (!before) return false
  const words = before.split(' ').slice(-NEGATION_WINDOW)
  return words.some((word) => {
    const bare = word.replace(/[^\p{L}]/gu, '')
    // Hebrew attaches prepositions: "ולא", "שלא", "שבלי".
    return NEGATIONS.has(bare) || /^[ושכה](?:לא|בלי|ללא)$/u.test(bare)
  })
}

/**
 * The presentation the description explicitly asks for, or `null` when it
 * asks for none.
 *
 * @param {string} text the author's description
 * @returns {{ style: 'focused', phrase: string } | null}
 */
export function detectPresentationIntent(text) {
  const normalized = normalizePromptForIntent(text)
  if (normalized.length < 6) return null

  for (const pattern of FOCUSED_PATTERNS) {
    const global = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`)
    for (const match of normalized.matchAll(global)) {
      if (!isNegated(normalized, match.index)) {
        return { style: PRESENTATION_INTENT_FOCUSED, phrase: match[0] }
      }
    }
  }

  return null
}
