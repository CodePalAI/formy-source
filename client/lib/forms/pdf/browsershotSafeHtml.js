/**
 * Keep generated PDF HTML acceptable to Browsershot's unsafe-protocol guard.
 *
 * `Browsershot::setHtml()` refuses an entire document that merely *contains*
 * certain substrings, anywhere, in any context:
 *
 *     file:/   file://   file:\   file:\\   view-source
 *     //localhost  //127.  //0.0.0.0  //[::1]  //::1   (and `\\` variants)
 *
 * It is a blunt `str_contains` over `strtolower($html)`, not a parse — a
 * mention inside a comment, a code sample, or a respondent's text answer reads
 * exactly like an attempt to make headless Chromium open a local file. When it
 * trips, nothing renders: the exception aborts the whole document, so one
 * stray token costs every page of the PDF rather than one line of it.
 *
 * That is not hypothetical. A JSDoc comment in `measuredPagination.js` said the
 * word `file://` while explaining Browsershot's own temp-file mechanism, and
 * because that module is inlined verbatim (`?raw`) into every document, *every*
 * server-side render failed until this guard existed. The comment was correct;
 * it was simply also a tripwire.
 *
 * Two transforms, because the document has two regions with different escaping
 * rules and the same tokens are dangerous in both:
 *
 *   - {@link makeHtmlBrowsershotSafe} for markup and user data. HTML entities
 *     are useless as an escape here — Browsershot checks the
 *     `html_entity_decode()`'d content as well as the raw string, so
 *     `file&#58;//` is caught just the same. What does work is a zero-width
 *     space, which breaks the adjacency the guard looks for while leaving the
 *     rendered glyphs unchanged, and which survives entity decoding because it
 *     is a character rather than an escape.
 *   - {@link makeScriptBrowsershotSafe} for inlined JavaScript, where a
 *     zero-width space inside a string literal would corrupt the value. There
 *     the `\xNN` escapes are exactly equivalent to the characters they replace
 *     in every context the tokens can legally appear.
 *
 * Both are deliberately applied to the finished document rather than to each
 * interpolation. The guard is a property of the whole string, so checking it
 * anywhere else leaves a gap for the next contributor to fall through.
 *
 * No regex here may use a lookbehind. This module ships to the browser as well
 * as to Nitro — `buildPdfHtml` also feeds the client-side print iframe — and a
 * lookbehind is a *parse-time* SyntaxError on Safari before 16.4, which would
 * take out the entire PDF export path rather than one document. Nothing else in
 * the client uses one.
 */

/**
 * Zero-width space. Invisible when rendered, absent from PHP's `\s` class, and
 * untouched by `html_entity_decode` — so it separates the tokens the guard
 * matches on without changing what a reader sees.
 */
export const ZERO_WIDTH_SPACE = '\u200B'

// Separators are matched literally *and* as the numeric/named entities that
// `html_entity_decode` would turn back into them. A form description reaches
// the document as raw markup (`sanitizePdfDescription` at buildPdfHtml.js:122,
// 185, 194 is interpolated without `escapeHtml`), and that sanitizer decodes
// only numeric entities plus lt/gt/amp/quot/apos/nbsp — so `&colon;`, `&sol;`
// and friends survive into the output and are still triggers once Browsershot
// decodes them. Respondent answers need none of this, because `escapeHtml`
// turns their `&` into `&amp;` and PHP only decodes one layer.
//
// Only spellings that decode to the exact ASCII character are listed: `&dash;`
// and `&hyphen;` are U+2010, which is not the `-` of `view-source`.
const entity = (literal, dec, hex, ...names) => `(?:${literal}|&#0*${dec};|&#[xX]0*${hex};${names.map((n) => `|&${n};`).join('')})`

const COLON = entity(':', 58, '3[aA]', 'colon')
const HYPHEN = entity('-', 45, '2[dD]')
const DOT = entity('\\.', 46, '2[eE]', 'period')
const LSQB = entity('\\[', 91, '5[bB]', 'lsqb')
const RSQB = entity(']', 93, '5[dD]', 'rsqb')
const FSLASH = entity('/', 47, '2[fF]', 'sol')
const BSLASH = entity('\\\\', 92, '5[cC]', 'bsol')
const SLASH = `(?:${FSLASH}|${BSLASH})`

/** Whitespace, including the entities that spell it — Browsershot's `\s*`. */
const WS = `(?:\\s|&#0*(?:9|10|13|32);|&#[xX]0*(?:9|[aA]|[dD]|20);|&Tab;|&NewLine;|&nbsp;)`

/** `file:` immediately followed by a path separator. Plain `file:` is allowed. */
const FILE_SCHEME_HTML = new RegExp(`(file${COLON})(?=${SLASH})`, 'gi')

/** The `view-source:` scheme, which the guard bans outright by name. */
const VIEW_SOURCE_HTML = new RegExp(`(view${HYPHEN})(?=source)`, 'gi')

/**
 * A protocol-relative or UNC reference to the local machine.
 *
 * Mirrors Browsershot's own pattern. Two deliberate departures:
 *
 *   - Its `(?<!:)` lookbehind — which keeps ordinary `https://localhost` URLs
 *     out of scope — is expressed as a captured leading character instead, for
 *     the portability reason in the module docblock.
 *   - The trailing `[/:\s]` each host token carries there is dropped here.
 *     Matching *more* than the guard does is safe: the cost is an invisible
 *     separator in text that would have rendered anyway, where the cost of
 *     matching less is a document that does not render at all.
 */
const LOCAL_HOST_HTML = new RegExp(
  `(^|[^:])(${SLASH}${SLASH})(?=${WS}*(?:localhost|127${DOT}|0${DOT}0${DOT}0${DOT}0|${LSQB}?${COLON}${COLON}1${RSQB}?))`,
  'gi',
)

/** The same two word-tokens in JavaScript source, literal spellings only. */
const FILE_SCHEME_JS = /(file):(?=[/\\])/gi
const VIEW_SOURCE_JS = /(view)-(?=source)/gi

/**
 * Defuse the guard's trigger substrings in markup.
 *
 * A zero-width space is inserted at the one position that matters — between
 * `file:` and its slash, inside `view-source`, after a local-host `//`. The
 * text still reads identically on the page.
 *
 * A URL that genuinely pointed at `file://` or `//localhost` is broken by this,
 * which is intended: headless Chromium could not have loaded it anyway, and the
 * alternative is not a working link but a document that does not exist at all.
 *
 * @param {string} html A complete HTML document, or any fragment of one.
 * @returns {string}
 */
export const makeHtmlBrowsershotSafe = (html) => String(html ?? '')
  .replace(FILE_SCHEME_HTML, `$1${ZERO_WIDTH_SPACE}`)
  .replace(VIEW_SOURCE_HTML, `$1${ZERO_WIDTH_SPACE}`)
  .replace(LOCAL_HOST_HTML, `$1$2${ZERO_WIDTH_SPACE}`)

/**
 * Defuse the same word-tokens in JavaScript that will be inlined into the
 * document.
 *
 * Uses `\xNN` escapes rather than a zero-width space because the token may sit
 * inside a string or regex literal, where an extra character would change the
 * value. `"file\x3a//"` is the same string as `"file://"`, `/view\x2dsource/`
 * matches the same text, and inside a comment the escape is inert text — so
 * this is transparent in every context these tokens can legally occur.
 *
 * The local-host patterns are deliberately *not* handled here, because no
 * escape is transparent in all of them: rewriting the `//` of a line comment
 * (`// localhost is fine`) would end the comment and leave a stray regex
 * literal behind, and a `\\` may be one escaped backslash in a string or two
 * literal ones in a comment. The inlined script is a constant we own, so
 * `hasBrowsershotUnsafeContent` guards it in the test suite instead — the right
 * place to catch our own source, and the wrong thing to guess about at runtime.
 *
 * @param {string} source JavaScript source destined for a `<script>` block.
 * @returns {string}
 */
export const makeScriptBrowsershotSafe = (source) => String(source ?? '')
  .replace(FILE_SCHEME_JS, '$1\\x3a')
  .replace(VIEW_SOURCE_JS, '$1\\x2d')

/**
 * Whether a string would still be rejected by Browsershot.
 *
 * Models the guard rather than the fix, so a trigger neither transform
 * anticipated fails loudly in CI instead of quietly in production. Used by the
 * `buildPdfHtml` tests, including on the inlined script.
 *
 * @param {string} html
 * @returns {boolean}
 */
export const hasBrowsershotUnsafeContent = (html) => {
  const raw = String(html ?? '')

  // Browsershot lowercases and checks the entity-decoded form as well. This
  // mirrors the subset of PHP's ENT_HTML5 table that can spell one of the
  // tokens below; a name missing here is a false negative, which would green
  // -light a document production then refuses.
  const named = {
    lt: '<', gt: '>', amp: '&', quot: '"', apos: "'",
    sol: '/', bsol: '\\', colon: ':', period: '.', lowbar: '_',
    lsqb: '[', rsqb: ']', num: '#', tab: '\t', newline: '\n', nbsp: ' ',
  }

  const decoded = raw.replace(
    /&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|(lt|gt|amp|quot|apos|sol|bsol|colon|period|lowbar|lsqb|rsqb|num|Tab|NewLine|nbsp));/g,
    (match, dec, hex, name) => {
      const code = dec !== undefined ? Number(dec) : hex !== undefined ? parseInt(hex, 16) : NaN

      if (Number.isFinite(code)) {
        // `&#99999999;` is out of Unicode range and would throw out of a
        // function whose contract is to return a boolean.
        return code >= 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : match
      }

      return named[String(name).toLowerCase()] ?? match
    },
  )

  return [raw, decoded].some((content) => {
    const lower = content.toLowerCase()

    return ['file:/', 'file://', 'file:\\', 'file:\\\\', 'view-source'].some((token) => lower.includes(token))
      || /(^|[^:])\/\/\s*(localhost[/:\s]|127\.|0\.0\.0\.0[/:\s]|\[::1][/:\s]|::1[/:\s])/i.test(content)
      || /\\\\\s*(localhost[/\\\s]|127\.|0\.0\.0\.0[/\\\s]|\[::1][/\\\s]|::1[/\\\s])/i.test(content)
  })
}
