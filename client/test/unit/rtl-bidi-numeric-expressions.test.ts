import { readFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

import { ltr, stripBidiControls } from '../../lib/bidi.js'

/**
 * The app shell renders `dir="rtl"`, so the Unicode bidi algorithm resolves
 * every string against an RTL base direction. A numeric expression built from
 * *bidi-neutral* separators does not bind its operands together, so its parts
 * are laid out right-to-left and reach the screen reversed: `2020–2025` renders
 * as `2025–2020` and `5 / 10` as `10 / 5`.
 *
 * The patterns below were each confirmed against a real browser (Chromium,
 * measuring the visual x of every character run via `Range.getClientRects()`)
 * before being encoded here. Safe alternatives, also browser-confirmed:
 *   - ranges: an unspaced hyphen-minus between bare digits (`2020-2025`,
 *     `10-50%` — note a `%` *between* the numbers re-breaks the binding);
 *   - dimensions: a Latin `x` (`1024x1024`), which is a strong-LTR binder;
 *   - anything else (currency, `=`, spaced separators): `dir="ltr"` markup or
 *     the `ltr()` helper from `lib/bidi.js`.
 */
const HEBREW = /[\u0590-\u05FF]/

const UNSAFE_PATTERNS: Array<{
  name: string
  pattern: RegExp
  hint: string
  hebrewOnly?: boolean
}> = [
  {
    // An en-dash between numbers is always a range. An em-dash is only a range
    // when it is tight against both numbers — spaced, it is Hebrew sentence
    // punctuation joining two independent tokens, which RTL orders correctly.
    name: 'dash range between numbers',
    pattern: /\d[\d,.]*\s*\u2013\s*\d|\d[\d,.]*\u2014\d/,
    hint: 'use an unspaced hyphen-minus (2020-2025) or wrap with ltr()',
  },
  {
    name: 'percent range (the % breaks the digit binding)',
    pattern: /\d[\d,.]*%\s*[-\u2013\u2014]\s*\d[\d,.]*%/,
    hint: 'write the range once and suffix the unit (10-50%)',
  },
  {
    name: 'multiplication sign between numbers',
    pattern: /\d[\d,.]*\s*\u00d7\s*\d/,
    hint: 'use a Latin x for dimensions (1024x1024), or wrap with ltr()',
  },
  {
    // Restricted to lines that carry Hebrew copy: `a / b` and `a - b` are also
    // ordinary JavaScript arithmetic, which is not user-visible text.
    name: 'spaced separator between numbers',
    pattern: /\d[\d,.]*\s+[-/]\s+\d/,
    hint: 'drop the spaces (215/2015) or wrap with ltr()',
    hebrewOnly: true,
  },
  {
    name: 'spaced separator between interpolations',
    pattern: /\{\{[^{}]*\}\}\s+[-–/]\s+\{\{/,
    hint: 'render the pair inside an element with dir="ltr"',
  },
  {
    // `dd/MM/yyyy HH:mm` is two numeric runs joined by a neutral space, so an
    // RTL surface prints the time before the date. This is the shape that keeps
    // reappearing; route it through a helper whose callers isolate, rather than
    // formatting inline at each new call site.
    name: 'inline date-and-time format literal',
    pattern: /['"`][^'"`]*(?:yyyy|YYYY|dd\/MM)[^'"`]*(?:HH|hh):mm[^'"`]*['"`]/,
    hint: 'format via lib/formatDate.js (or lib/forms/time-only.js) and render the result with dir="ltr"',
  },
]

const CLIENT_ROOT = resolve(__dirname, '../..')

function trackedFiles(): string[] {
  return execFileSync('git', ['ls-files', 'components', 'pages', 'layouts', 'i18n', 'lib', 'composables', 'stores', 'server', 'data'], {
    cwd: CLIENT_ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((file) => /\.(vue|js|ts|json)$/.test(file))
}

/** Opting out: the expression is handed to `ltr()`, already carries an LTR
 * isolate, or sits inside an element that declares `dir="ltr"`. The attribute
 * usually lives on the opening tag a few lines above the interpolation, so we
 * look back over a small window rather than at the matching line alone.
 *
 * The isolate is accepted both as the literal character and as a `\u2066`
 * escape: content files (data/) spell it as an escape so the control character
 * stays visible and greppable in source rather than being an invisible byte. */
const ISOLATED = /\bltr\(|dir="ltr"|:dir="[^"]*ltr|\u2066|\\u2066/
const ISOLATE_LOOKBACK = 6

/**
 * Strips content that never reaches a user: JS/HTML comments and `<style>`
 * blocks (CSS values such as `rgb(15 23 42 / 0.04)` or `calc(100% - 42px)`
 * legitimately match the patterns).
 */
function userVisibleLines(source: string): string[] {
  return source
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => {
      const trimmed = line.trim()
      return trimmed.startsWith('//') || trimmed.startsWith('*') ? '' : line
    })
}

describe('RTL bidi safety of numeric expressions', () => {
  it.each(trackedFiles())('%s has no bidi-reversing numeric expressions', (file) => {
    const source = readFileSync(join(CLIENT_ROOT, file), 'utf8')
    const lines = userVisibleLines(source)
    const offences: string[] = []

    lines.forEach((line, index) => {
      const context = lines.slice(Math.max(0, index - ISOLATE_LOOKBACK), index + 1).join('\n')
      if (ISOLATED.test(context)) return

      for (const { name, pattern, hint, hebrewOnly } of UNSAFE_PATTERNS) {
        if (hebrewOnly && !HEBREW.test(line)) continue
        if (pattern.test(line)) {
          offences.push(`${name} — ${hint}\n    ${line.trim().slice(0, 160)}`)
        }
      }
    })

    expect(offences, `${file}\n  ${offences.join('\n  ')}`).toEqual([])
  })
})

/**
 * A source scan cannot tell that `{{ submittedAt }}` will hold a date, so the
 * rules above cannot police the *render* sites — only the places that build the
 * string. This inventory closes that gap by hand.
 *
 * If you render a formatted date or time, add the file here and isolate the
 * value where it is rendered (an ancestor with `dir="ltr"` or `dir="auto"` —
 * see `ISOLATION_MARKER` for which — or `unicode-bidi: isolate`). Isolate at
 * the markup, not inside the value: embedded control characters leak into
 * whatever consumes the string.
 */
const DATE_RENDERING_SITES: Array<{ file: string; note: string }> = [
  { file: 'components/forms/heavy/DateInput.vue', note: 'picker preview' },
  { file: 'components/open/tables/components/OpenDate.vue', note: 'submissions table cell' },
  { file: 'components/dashboard/mvp/FormRow.vue', note: 'created / published columns' },
  { file: 'components/open/components/SubmissionFileModal.vue', note: 'submitted-at and signed-at' },
  { file: 'components/tools/SignatureVerifier.vue', note: 'PDF signing timestamp' },
  { file: 'components/open/forms/components/FormVersionHistory.vue', note: 'version timestamps' },
  { file: 'components/open/integrations/components/MorningIssuanceHistory.vue', note: 'issuance timestamps' },
  { file: 'components/workspaces/settings/Morning.vue', note: 'last-verified timestamp' },
  { file: 'components/open/integrations/MorningIntegration.vue', note: 'sample submission labels' },
  { file: 'components/open/components/ViewSubmissionModal.vue', note: 'submission viewer header timestamp' },
  { file: 'components/open/tables/SubmissionCards.vue', note: 'mobile card timestamp' },
  { file: 'components/backoffice/costs/CostProviderCard.vue', note: 'recorded balance, last out-of-credit error, quota reset' },
]

/**
 * Two ways to isolate, and they are not interchangeable:
 *
 *   - `dir="ltr"` for an all-numeric stamp (`dd/MM/yyyy HH:mm`, `6.8.2026,
 *     3:05`). It has no strong characters of its own, so it needs a direction
 *     imposed on it.
 *   - `dir="auto"` for a locale-formatted stamp that carries a *month or day
 *     name* (`he-IL` + `dateStyle: 'medium'` → "23 באוג׳ 2026, 22:04"). That
 *     Hebrew word is strong RTL, and forcing `ltr` swallows everything after
 *     the leading day number into one RTL run: the string reaches the screen as
 *     "23 22:04 ,2026 באוג׳" (confirmed in Chromium). `auto` resolves from the
 *     value's own first strong character, so the Hebrew form lays out RTL and
 *     the `en-GB` form LTR, on the same markup.
 *
 * Both set `unicode-bidi: isolate` via the UA stylesheet, which is what the
 * surrounding layout needs; only the resolved base direction differs.
 */
const ISOLATION_MARKER = /dir="(?:ltr|auto)"|unicode-bidi:\s*isolate|\bltr:\s*true|\bdir:\s*'ltr'|\bltr\(/

describe('components that render dates isolate them', () => {
  it.each(DATE_RENDERING_SITES)('$file ($note)', ({ file }) => {
    const source = readFileSync(join(CLIENT_ROOT, file), 'utf8')
    expect(ISOLATION_MARKER.test(source)).toBe(true)
  })
})

/**
 * `date.toLocaleString('he-IL')` renders `6.8.2026, 3:05:00` — an all-numeric
 * date and time joined by a neutral ", ", so it reverses on an RTL page just
 * like a hand-built `dd/MM/yyyy HH:mm`. Unlike the inventory above this needs
 * no hand list: any file formatting a Date that way must isolate. Which isolate
 * to reach for depends on whether the format carries a month name — see
 * `ISOLATION_MARKER`.
 *
 * The receiver is matched by name rather than requiring an inline
 * `new Date(...)`: `stamp.toLocaleString()` on a variable is the same bug, and
 * constraining it to the constructed form left `lib/utils.js`'s `formatDateTime`
 * — and its three unisolated callers — unguarded. Numeric receivers are the
 * common false positive (`total.toLocaleString()` is one safe run), so the
 * match is an allowlist of date-ish names instead of a numeric denylist.
 * `toLocaleDateString` / `toLocaleTimeString` each render one run and are safe.
 *
 * The marker is checked per file, not per call site: these helpers are defined
 * in `<script>` and isolated in the template, often a hundred lines apart, so a
 * proximity window reports the isolated sites as failures. The known cost is
 * that one unrelated `dir="ltr"` vouches for the whole file — acceptable, since
 * the inventory above already pins the specific files that render dates.
 */
describe('locale date/time formatting is isolated', () => {
  const DATE_RECEIVER = /\b(?:new Date\([^)]*\)|\w*(?:date|Date|stamp|Stamp|time|Time|_at)\w*)\s*\.toLocaleString\(/g

  /**
   * Shared formatters that cannot isolate their own output — they return a
   * string to an unknown caller, and burying a control character in a library
   * return value is the layering mistake this whole sweep exists to undo. Each
   * one documents the contract at its definition; its callers carry the `dir`.
   */
  const CALLER_ISOLATES = new Set(['lib/utils.js', 'lib/formatDate.js'])

  /** Comments mention `dir="ltr"` while explaining it — that is not a fix. */
  const stripComments = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1')

  const offenders: string[] = []
  for (const file of trackedFiles()) {
    if (CALLER_ISOLATES.has(file)) continue
    const source = readFileSync(join(CLIENT_ROOT, file), 'utf8')
    if (ISOLATION_MARKER.test(stripComments(source))) continue
    for (const match of source.matchAll(DATE_RECEIVER)) {
      offenders.push(`${file}:${source.slice(0, match.index).split('\n').length}`)
    }
  }

  it('has no unisolated Date formatted with toLocaleString', () => {
    expect(offenders).toEqual([])
  })
})

/**
 * `dir` on a block-level element does two things, and only one of them is
 * wanted here: it fixes the bidi ordering of the text *and* it re-resolves
 * `text-align: start`, so an otherwise right-aligned box jumps to the left of
 * an RTL panel. Isolating a timestamp belongs on an inline `<span>`.
 *
 * Scoped to the date-rendering inventory on purpose. Elsewhere — admin
 * dashboards, API docs tables, marketing code samples — a block `dir="ltr"` is
 * usually a deliberate LTR panel, and left alignment is the point.
 *
 * Exempted: an element that opts into an explicit alignment (`text-*`) or
 * centres its children (`items-center` / `justify-center`) has already made
 * that decision deliberately. `<code>` is left out of the tag list entirely —
 * a code or formula block is LTR-aligned by convention.
 */
describe('dir="ltr" does not silently re-align a block', () => {
  const BLOCK_TAG = /<(div|p|dd|dt|li|td|th|h[1-6])\b([^>]*)>/g
  // Both the literal attribute and Vue's bound form, which can resolve to
  // 'ltr' at runtime and is just as capable of re-aligning the box.
  const FORCES_LTR = /\bdir="ltr"|:dir=/
  const ALIGNMENT_OPT_IN = /\btext-(left|right|center|start|end)\b|\bitems-center\b|\bjustify-center\b/

  const offenders: string[] = []
  for (const { file } of DATE_RENDERING_SITES) {
    if (!file.endsWith('.vue')) continue
    const source = readFileSync(join(CLIENT_ROOT, file), 'utf8')
    for (const [, tag, attrs] of source.matchAll(BLOCK_TAG)) {
      if (!FORCES_LTR.test(attrs)) continue
      if (ALIGNMENT_OPT_IN.test(attrs)) continue
      offenders.push(`${file} <${tag}>`)
    }
  }

  it('has no block element carrying dir="ltr" without an explicit alignment', () => {
    expect(offenders).toEqual([])
  })
})

describe('ltr()', () => {
  it('wraps text in an LTR isolate', () => {
    expect(ltr('5 / 10')).toBe('\u20665 / 10\u2069')
  })

  it('leaves empty input untouched so it never emits stray control chars', () => {
    expect(ltr('')).toBe('')
    expect(ltr(null)).toBe('')
    expect(ltr(undefined)).toBe('')
  })

  it('round-trips through stripBidiControls', () => {
    const value = '06/08/2026 - 10/08/2026'
    expect(stripBidiControls(ltr(value))).toBe(value)
  })
})

describe('a Hebrew prefix stays with the Latin word it is attached to', () => {
  it('isolates every prefixed Latin word and gives the text back unchanged', async () => {
    const { splitHebrewPrefixedLatin } = await import('../../lib/bidi.js')
    const text = 'מחברים טופס ל-monday.com דרך Make, וב-Formy בוחרים כרטיס.'
    const parts = splitHebrewPrefixedLatin(text)

    expect(parts.map((part) => part.text).join('')).toBe(text)
    expect(parts.filter((part) => part.keep).map((part) => part.text)).toEqual(['ל-monday.com', 'וב-Formy'])
  })

  it('leaves hyphenated Hebrew, Latin-only and empty text alone', async () => {
    const { splitHebrewPrefixedLatin } = await import('../../lib/bidi.js')

    expect(splitHebrewPrefixedLatin('בית-ספר ו-17 תלמידים').filter((part) => part.keep).map((part) => part.text)).toEqual(['ו-17'])
    expect(splitHebrewPrefixedLatin('Custom webhook')).toEqual([{ text: 'Custom webhook', keep: false }])
    expect(splitHebrewPrefixedLatin('')).toEqual([])
    expect(splitHebrewPrefixedLatin(undefined)).toEqual([])
  })
})
