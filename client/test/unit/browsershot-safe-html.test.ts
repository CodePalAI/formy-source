// Browsershot refuses to render an entire document that merely *contains*
// certain substrings — `file:/`, `view-source`, a local-host `//` reference —
// anywhere in it, including inside comments and inside a respondent's own text.
//
// That is not a theoretical hazard. A JSDoc comment in `measuredPagination.js`
// used the word `file://` to explain Browsershot's own temp-file mechanism, and
// because that module is inlined verbatim into every document, every
// server-side render failed with `HtmlIsNotAllowedToContainFile` until this
// guard existed. These tests pin the transforms and, more importantly, pin the
// property that actually matters: the finished document is renderable.

import { describe, it, expect } from 'vitest'

import {
  ZERO_WIDTH_SPACE,
  hasBrowsershotUnsafeContent,
  makeHtmlBrowsershotSafe,
  makeScriptBrowsershotSafe,
} from '../../lib/forms/pdf/browsershotSafeHtml.js'

describe('hasBrowsershotUnsafeContent', () => {
  it.each([
    ['file:/etc/passwd', 'a single-slash file scheme'],
    ['file://host/share', 'a double-slash file scheme'],
    ['FILE://HOST', 'an upper-case file scheme'],
    ['file:\\\\server\\share', 'a windows UNC file scheme'],
    ['view-source:https://example.com', 'the view-source scheme'],
    ['see //localhost:3000 for details', 'a protocol-relative localhost reference'],
    ['//127.0.0.1/admin', 'a protocol-relative loopback reference'],
  ])('rejects %j (%s)', (content) => {
    expect(hasBrowsershotUnsafeContent(content)).toBe(true)
  })

  it('rejects a trigger reconstructed by entity decoding', () => {
    // Browsershot checks `html_entity_decode($html)` as well as the raw string,
    // so HTML entities are not an escape hatch — a detector that only looked at
    // the raw text would call this document safe and production would not.
    expect(hasBrowsershotUnsafeContent('file&#58;//host')).toBe(true)
    expect(hasBrowsershotUnsafeContent('file&colon;//host')).toBe(true)
    expect(hasBrowsershotUnsafeContent('&sol;&sol;127&period;0&period;0&period;1/x')).toBe(true)
    expect(hasBrowsershotUnsafeContent('&sol;&sol;&lsqb;&colon;&colon;1&rsqb;/x')).toBe(true)
  })

  it('survives a codepoint outside Unicode instead of throwing', () => {
    // Its contract is a boolean; a `RangeError` out of `String.fromCodePoint`
    // would propagate into whatever is asserting on a document.
    expect(() => hasBrowsershotUnsafeContent('&#99999999; &#xFFFFFFFF;')).not.toThrow()
  })

  it.each([
    'https://formy.co.il/forms/abc',
    'https://localhost:3000/preview',
    'mailto:dayarim@example.com',
    'data:image/png;base64,iVBORw0KGgo=',
    'the tenant filed a profile: see attached',
  ])('accepts %j', (content) => {
    expect(hasBrowsershotUnsafeContent(content)).toBe(false)
  })
})

describe('makeHtmlBrowsershotSafe', () => {
  it.each([
    'file:/etc/passwd',
    'file://host/share',
    'FILE://HOST',
    'view-source:https://example.com',
    'see //localhost:3000 for details',
    '//127.0.0.1/admin',
    '\\\\localhost\\share',
    // Entity-encoded forms. A form description is interpolated as raw markup
    // (`sanitizePdfDescription`), and Browsershot decodes before it checks — so
    // these are triggers even though the raw text holds no `file:/`.
    'file&#58;//host',
    'file&colon;&sol;&sol;host',
    'view&#45;source:https://example.com',
    // Entity-spelled local-host references. Verified against the real vendored
    // `Browsershot::html()`: each of these is rejected before this transform
    // and accepted after it.
    '<p>See &sol;&sol;localhost&sol;share</p>',
    '<p>ping &sol;&sol;127&period;0&period;0&period;1 now</p>',
    '<p>&sol;&sol;&lsqb;&colon;&colon;1&rsqb;/x</p>',
    '//&Tab;localhost/x',
    '//&NewLine;127.0.0.1',
  ])('makes %j renderable', (content) => {
    const safe = makeHtmlBrowsershotSafe(content)

    expect(hasBrowsershotUnsafeContent(safe)).toBe(false)
  })

  it.each([
    'https://formy.co.il/a',
    'https://localhost:3000/preview',
    'mailto:dayarim@example.com',
    'data:image/png;base64,iVBORw0KGgo=',
  ])('leaves %j byte-identical', (content) => {
    expect(makeHtmlBrowsershotSafe(content)).toBe(content)
  })

  it('separates the token rather than deleting or rewriting it', () => {
    // The reader still sees the text they typed; only an invisible separator is
    // added. Dropping characters instead would silently alter a legal document.
    const safe = makeHtmlBrowsershotSafe('file://host')

    expect(safe).toBe(`file:${ZERO_WIDTH_SPACE}//host`)
    expect(safe.replace(new RegExp(ZERO_WIDTH_SPACE, 'g'), '')).toBe('file://host')
  })

  it('leaves ordinary URLs untouched', () => {
    const untouched = 'https://formy.co.il/x https://localhost/y mailto:a@b.c profile: 1'

    expect(makeHtmlBrowsershotSafe(untouched)).toBe(untouched)
  })

  it('survives null and undefined', () => {
    expect(makeHtmlBrowsershotSafe(null)).toBe('')
    expect(makeHtmlBrowsershotSafe(undefined)).toBe('')
  })
})

describe('makeScriptBrowsershotSafe', () => {
  it('makes a comment mentioning the scheme renderable', () => {
    // The exact regression: a comment, not code.
    const source = '// Browsershot renders from a `file://` temp file.\nexport const x = 1'

    expect(hasBrowsershotUnsafeContent(makeScriptBrowsershotSafe(source))).toBe(false)
  })

  it('does not turn a line comment into code', () => {
    // An earlier version rewrote a local-host `//` as `/\x2f`, which ends the
    // comment and leaves a stray regex literal — a syntax error in the one
    // script every PDF depends on. Local-host patterns are left to the test
    // suite precisely because no escape is safe in every JS context.
    const source = '// localhost is fine here\nreturn 7'

    // eslint-disable-next-line no-new-func
    expect(new Function(makeScriptBrowsershotSafe(source))()).toBe(7)
  })

  it('preserves the value of a string literal', () => {
    // A zero-width space would corrupt this, which is why script and markup get
    // different treatments. `\x3a` is exactly `:` to the JS parser.
    const safe = makeScriptBrowsershotSafe('return "file://host/share"')

    expect(hasBrowsershotUnsafeContent(safe)).toBe(false)
    // eslint-disable-next-line no-new-func
    expect(new Function(safe)()).toBe('file://host/share')
  })

  it('preserves the behaviour of a regex literal', () => {
    const safe = makeScriptBrowsershotSafe('return /view-source:/.test("view-source:x")')

    expect(hasBrowsershotUnsafeContent(safe)).toBe(false)
    // eslint-disable-next-line no-new-func
    expect(new Function(safe)()).toBe(true)
  })

  it('leaves ordinary source untouched', () => {
    const source = 'const url = "https://formy.co.il"\nconst re = /^https:\\/\\//'

    expect(makeScriptBrowsershotSafe(source)).toBe(source)
  })
})
