/**
 * Notices when an author has asked the same thing several times and got
 * nowhere, so the product can offer a person instead of a fifth attempt.
 *
 * This exists because of a real conversation. An owner asked where a field's
 * identifier lives, four times in nine minutes, rewording and lengthening the
 * question each time. Every turn came back with no change to the form, every
 * turn was charged, and the answer he was given did not exist. All of it was
 * visible while it was happening and nobody was watching.
 *
 * ## Why the obvious measure does not work
 *
 * The first version of this file scored each ask against the previous one and
 * asked how much of the shorter reappeared in the longer. Run against the four
 * real prompts it scored 0.24 to 0.35 and would have stayed silent through the
 * entire incident.
 *
 * The reason is worth keeping, because it will come up again. Someone who is
 * not being understood does not repeat themselves — they re-explain, at length,
 * adding context each time in the hope that this is what was missing. The
 * fourth ask is not the first ask again; it is the first ask plus three
 * paragraphs of new material. Every ratio with a message-sized denominator
 * therefore falls as the author tries harder, which is precisely backwards.
 *
 * ## What actually holds still
 *
 * Across all four real prompts the wording churned but a small core did not:
 * `prefill`, `שדה`, `api`, `url`. That core is the intent. So the signal is a
 * set intersection rather than a ratio, and message length stops mattering.
 *
 * Two guards keep it from firing on ordinary conversation:
 *
 *   - **Several turns in a row that changed nothing.** Alone this is wrong —
 *     three product questions with three good answers also change nothing, and
 *     interrupting that would be insulting.
 *   - **The core has to name something specific.** In a form builder "form" and
 *     "field" are noise; nearly every question contains them. Three different
 *     questions about fields share those two words and nothing else, and that
 *     is not a repeated ask. Requiring at least one term outside that domain
 *     vocabulary is what separates "asked about fields three times" from
 *     "asked about prefill three times".
 */

/**
 * How many consecutive fruitless asks before we say anything.
 *
 * Two is a normal rephrase and the author is still moving under their own
 * steam; interrupting there would be noise on an ordinary conversation. By the
 * third the pattern is established and the fourth is already wasted money.
 */
export const REPEAT_INTENT_MIN_ASKS = 3

/**
 * How many terms have to survive across every ask in the run. One is too easy —
 * any two Hebrew sentences about the same screen share a word by accident.
 */
export const REPEAT_INTENT_MIN_CORE = 2

/**
 * The furthest back a single run is allowed to reach. Bounds the work this does
 * on every transcript change, and past a handful of asks the exact number has
 * stopped carrying information anyway.
 */
export const REPEAT_INTENT_MAX_RUN = 8

/**
 * Below this a token carries no topic. Hebrew in particular is full of two
 * letter function words, and keeping them makes every pair of sentences look
 * alike.
 */
const MIN_TOKEN_LENGTH = 3

/**
 * Words common enough that sharing them means nothing. Both languages, because
 * owners write Hebrew sentences with English product nouns in them and the
 * English carries most of the topic.
 */
const STOPWORDS = new Set([
  // Hebrew
  'אני', 'אתה', 'את', 'של', 'על', 'עם', 'לא', 'כן', 'זה', 'זאת', 'הוא', 'היא',
  'הם', 'אם', 'כי', 'גם', 'רק', 'יש', 'אין', 'מה', 'איך', 'כדי', 'אבל', 'או',
  'כל', 'יותר', 'צריך', 'צריכה', 'רוצה', 'אפשר', 'איפה', 'למה', 'כמו', 'עוד',
  'שם', 'תן', 'לי', 'לך', 'הזה', 'הזאת', 'שלי', 'שלך', 'בבקשה', 'תודה',
  'להיות', 'עושה', 'עושים', 'נמצא', 'מחפש', 'בדיוק', 'ממש', 'כבר', 'אז',
  'כיצד', 'ניתן', 'האם', 'תוך', 'מתוך', 'לעשות', 'עבור', 'שוב', 'פעם',
  'דרך', 'דרכים', 'אופן', 'משהו', 'כלשהו', 'כלשהי', 'דבר', 'אולי', 'בכלל',
  // English
  'the', 'and', 'for', 'that', 'this', 'with', 'you', 'are', 'can', 'how',
  'what', 'where', 'want', 'need', 'have', 'has', 'from', 'not', 'but', 'all',
  'any', 'get', 'got', 'was', 'were', 'there', 'here', 'please', 'thanks',
  'would', 'could', 'should', 'about', 'into', 'they', 'them', 'again',
])

/**
 * The vocabulary of the product itself. These are real topic words — they are
 * not stopwords and they belong in the core — but a core made only of these
 * says nothing more than "we are in a form builder", which we already knew.
 *
 * Kept separate from STOPWORDS on purpose: dropping them entirely would erase
 * the core of a genuine repeat like `{prefill, שדה}` down to a single term.
 */
const DOMAIN_TERMS = new Set([
  'טופס', 'טפסים', 'שדה', 'שדות', 'שאלה', 'שאלות', 'בטופס', 'הטופס',
  'formy', 'form', 'forms', 'field', 'fields', 'question', 'questions',
])

/**
 * Hebrew glues single-letter prepositions and the definite article onto the
 * front of a word, so "טופס", "לטופס", "בטופס" and "הטופס" are the same noun
 * wearing four hats. Without stripping them an author who writes naturally
 * scores as talking about four different things.
 *
 * One letter only, and only when a real word is left behind. Stripping deeper
 * would start merging words that are genuinely different.
 */
const HEBREW_PREFIXES = new Set(['ו', 'ה', 'ב', 'ל', 'מ', 'ש', 'כ'])

function stripPrefix(token) {
  if (token.length <= MIN_TOKEN_LENGTH) return token
  if (!HEBREW_PREFIXES.has(token[0])) return token

  const stem = token.slice(1)

  return stem.length >= MIN_TOKEN_LENGTH ? stem : token
}

/**
 * The topic words of one message, as a set.
 */
export function topicTokens(text) {
  const normalized = String(text || '')
    // Niqqud and cantillation are invisible to the author and would split a
    // word from its bare spelling.
    .replace(/[\u0591-\u05C7]/g, '')
    .toLowerCase()
    // Anything that is not a letter or a digit separates words. Keeping this
    // broad means URLs, quotes and bullet characters do not fuse two words.
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

  if (!normalized) return new Set()

  const tokens = normalized
    .split(' ')
    .filter((token) => token.length >= MIN_TOKEN_LENGTH && !STOPWORDS.has(token))
    .map(stripPrefix)
    .filter((token) => !STOPWORDS.has(token))

  return new Set(tokens)
}

/**
 * The terms every one of these token sets has in common.
 */
function intersect(sets) {
  if (!sets.length) return []

  return [...sets[0]].filter((token) => sets.every((set) => set.has(token)))
}

/**
 * The terms every one of these asks has in common.
 */
export function sharedCore(asks) {
  return intersect(asks.map(topicTokens))
}

/**
 * Whether a core describes one specific thing rather than just "a form".
 */
function coreIsSpecific(core) {
  return core.length >= REPEAT_INTENT_MIN_CORE
    && core.some((token) => !DOMAIN_TERMS.has(token))
}

/**
 * Whether an assistant turn left the author no better off.
 *
 * A turn that changed the form moved things forward even if the author then
 * changed their mind, and a turn holding a confirmation is waiting on them
 * rather than failing them. A turn they cancelled themselves is a decision, not
 * a disappointment. Everything else — an answer that did not land, an error, a
 * refusal — leaves them where they started.
 */
function wentNowhere(reply) {
  if (!reply || reply.role !== 'assistant') return false
  if (reply.cancelled) return false
  if (reply.failed) return true
  if (reply.confirmation && !['declined', 'expired'].includes(reply.confirmation.status)) return false
  if (reply.applicationStatus === 'stale' || reply.applicationStatus === 'not_applied' || reply.rolledBack) return true
  if (reply.execution) return reply.execution.counts?.applied === 0

  return !reply.changes?.some(change => !['refused', 'rename_too_long'].includes(change?.type))
}

/**
 * Pair each user message with the assistant reply that followed it. A trailing
 * user message with no reply yet is skipped: that turn has not happened.
 */
function exchanges(messages) {
  const paired = []

  for (let index = 0; index < messages.length; index += 1) {
    if (messages[index]?.role !== 'user') continue

    const reply = messages[index + 1]
    if (reply?.role !== 'assistant') continue

    paired.push({ ask: String(messages[index].content || ''), reply })
  }

  return paired
}

/**
 * Decide whether the author is stuck, and on what.
 *
 * Returns `null` for every ordinary conversation, or a description of the run:
 * how many asks it covers, the terms they have in common, and the fullest
 * statement of what the author was trying to do.
 */
export function detectRepeatIntent(messages, { minAsks = REPEAT_INTENT_MIN_ASKS } = {}) {
  const paired = exchanges(Array.isArray(messages) ? messages : [])

  // Only the unbroken tail counts, and only so much of it. One successful edit
  // means the conversation recovered, and an author who got what they wanted
  // three messages ago is not stuck now.
  //
  // The cap is there because this runs on every change to the transcript and a
  // long unhappy conversation would otherwise tokenize its whole history each
  // time. It costs nothing that matters: the offer does not get more useful for
  // saying "you have asked forty times" instead of "you have asked eight".
  const stuck = []
  for (let index = paired.length - 1; index >= 0 && stuck.length < REPEAT_INTENT_MAX_RUN; index -= 1) {
    if (!wentNowhere(paired[index].reply)) break
    stuck.unshift(paired[index])
  }

  if (stuck.length < minAsks) return null

  // Tokenized once each, then intersected. Doing it inside the widening loop
  // below would re-tokenize the same messages on every step.
  const tokenized = stuck.map((exchange) => ({ ...exchange, tokens: topicTokens(exchange.ask) }))

  // Widen from the most recent asks outward. The newest ask is what they are
  // asking *now*, so the offer has to be about that rather than about something
  // they moved on from; but if an older ask shares the same core it belongs in
  // the run, because it is evidence of how long this has been going on.
  let run = tokenized.slice(-minAsks)
  let core = intersect(run.map((exchange) => exchange.tokens))

  if (!coreIsSpecific(core)) return null

  for (let start = tokenized.length - minAsks - 1; start >= 0; start -= 1) {
    // Each step only adds one older ask, so the running core can be narrowed
    // against it rather than rebuilt from the whole window.
    const widerCore = core.filter((token) => tokenized[start].tokens.has(token))

    if (!coreIsSpecific(widerCore)) break

    run = tokenized.slice(start)
    core = widerCore
  }

  const asks = run.map((exchange) => exchange.ask)

  return {
    asks: asks.length,
    core,
    // The fullest attempt, not the latest. By the third try authors have
    // usually stopped explaining and started repeating a shortened version,
    // and a person picking this up needs the one that says the most.
    question: asks.reduce((longest, ask) => (ask.length > longest.length ? ask : longest), ''),
  }
}
