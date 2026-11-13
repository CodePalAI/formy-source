import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parse as parseSfc } from '@vue/compiler-sfc'
import { selfHostedFontFamilies } from '../../scripts/self-hosted-font-families.mjs'
import { readCodepoints } from './support/woff2-cmap'

/**
 * Font-subset guard.
 *
 * `css/fonts.css` preloads ONE small Rubik subset (Hebrew + Latin + a handful of
 * punctuation) and declares an explicit `unicode-range` for it. That subset is on
 * the LCP critical path of every marketing page.
 *
 * If any rendered copy uses a codepoint outside that range, the browser falls
 * through the `--font-sans` stack hunting for a glyph and downloads the FULL
 * Rubik variable face (~110 KB) and then Heebo (~63 KB) — 173 KB of blocking
 * font traffic for a single decorative character.
 *
 * That regression shipped once already: the landing copy was written with
 * dingbats (⌖ ☰ ✦ ⌘ ☺ ▣ ⏱ ✉ ✎ ⌥ ▦ ◉ ⌬) and an emoji, and it cost ~1.3 s of LCP
 * on mobile. They were replaced with inline SVG (`components/landing/LandingIcon.vue`).
 *
 * This test statically scans the marketing source for out-of-subset codepoints
 * in *user-visible text* so the regression can't come back silently. If you need
 * a new symbol, add a path to LandingIcon.vue — do not paste a glyph.
 */

const clientRoot = resolve(__dirname, '../..')

/**
 * Google Search Console pulls land in `data/seo/gsc/` as raw API JSON. That is
 * analytics data, not marketing copy: nothing under it is ever rendered, so a
 * query string containing an emoji is a fact about what people searched for,
 * not a glyph this page ships. Scanning it also races `seo-gsc-pull.test.ts`,
 * which creates and deletes `unit-pull-*` scratch directories there while the
 * suite runs in parallel — the directory is present when this test globs and
 * gone by the time it reads, surfacing as a spurious ENOENT rather than a
 * codepoint failure. The path is gitignored for the same reason.
 */
const EXCLUDED_DIRS = new Set([join(clientRoot, 'data/seo/gsc')])

/**
 * Codepoints that are out of the *preloaded* subset's range but are still safe,
 * because another `@font-face` in css/fonts.css claims them with its own narrow
 * `unicode-range` — so they never fall through to the full 112 KB face.
 */
const DEDICATED_SUBSET_RANGES: Array<[number, number]> = [
  [0x0400, 0x04ff], // Rubik-Cyrillic-subset.woff2 — Russian SEO copy on /templates/form-101
]

/**
 * Invisible formatting characters. They carry no glyph, so they never trigger
 * a font fetch, but they legitimately appear in bidirectional Hebrew copy.
 *
 * The isolates are the modern replacements for LRM/RLM and are what
 * `lib/bidi.js` emits. Like the marks above them they are Unicode category Cf
 * with `Default_Ignorable_Code_Point=Yes`, so no glyph is ever requested for
 * them and no fallback face can be pulled in on their account.
 */
const INVISIBLE = new Set([
  0x200e, // LRM
  0x200f, // RLM
  0x200b, // ZWSP
  0x200c, // ZWNJ
  0x200d, // ZWJ
  0x2060, // word joiner
  0x2066, // LRI — left-to-right isolate
  0x2067, // RLI — right-to-left isolate
  0x2068, // FSI — first-strong isolate
  0x2069, // PDI — pop directional isolate
  0xfeff, // BOM
])

/** Parse a CSS `unicode-range` value into inclusive `[start, end]` pairs. */
function parseUnicodeRange(value: string): Array<[number, number]> {
  return value
    .split(',')
    .map((token) => token.trim())
    .filter(Boolean)
    .map((token) => {
      const [from, to] = token.replace(/^U\+/i, '').split('-')
      const start = parseInt(from, 16)
      return [start, to ? parseInt(to, 16) : start] as [number, number]
    })
}

/** Parse the `unicode-range` declared for the preloaded subset in css/fonts.css. */
function loadSubsetRanges(): Array<[number, number]> {
  const css = readFileSync(join(clientRoot, 'css/fonts.css'), 'utf8')
  const block = css.match(/Rubik-Hebrew-Latin-subset[\s\S]*?unicode-range:\s*([^;]+);/)
  expect(block, 'css/fonts.css must declare a unicode-range for the Rubik subset').toBeTruthy()

  return parseUnicodeRange(block![1])
}

const SUBSET_RANGES = loadSubsetRanges()

function isCovered(codePoint: number): boolean {
  // Control characters and whitespace never trigger a font fetch.
  if (codePoint < 0x20 || codePoint === 0x7f) return true
  if (INVISIBLE.has(codePoint)) return true
  if (DEDICATED_SUBSET_RANGES.some(([start, end]) => codePoint >= start && codePoint <= end)) return true
  return SUBSET_RANGES.some(([start, end]) => codePoint >= start && codePoint <= end)
}

/**
 * Strip the parts of a `.vue`/`.js` file that never reach the DOM as text:
 * comments, imports, and SVG path data. What's left is close enough to
 * "visible copy" for a guard.
 *
 * Every replacement preserves the newline count of what it removes, so the
 * line numbers this test reports still point at the real source line. Blanking
 * a 12-line block comment to a single space used to shift every offender below
 * it, which sent us hunting for an arrow on a `<li v-for>` line that never had
 * one.
 */
function blankKeepingLines(match: string): string {
  return match.replace(/[^\n]/g, ' ')
}

function visibleText(source: string): string {
  return source
    .replace(/<!--[\s\S]*?-->/g, blankKeepingLines)
    .replace(/\/\*[\s\S]*?\*\//g, blankKeepingLines)
    .replace(/(^|[^:])\/\/[^\n]*/g, (_m, lead: string) => lead + ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, blankKeepingLines)
    .replace(/\bd="[^"]*"/g, blankKeepingLines)
}

function collectFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (EXCLUDED_DIRS.has(full)) continue
      collectFiles(full, out)
    }
    else if (/\.(vue|js|ts|txt|json)$/.test(entry)) {
      out.push(full)
    }
  }
  return out
}

/**
 * Everything that renders marketing copy. This started as just the landing
 * page, which left a hole big enough to drive a bus through: /pricing shipped
 * 14 × U+2713, /templates shipped 21 emoji and /features shipped 31 dingbats,
 * all of them defeating the preloaded subset on their own LCP path while this
 * test stayed green. Scan the whole surface instead of a hand-picked corner.
 */
const SCANNED = [
  join(clientRoot, 'pages'),
  join(clientRoot, 'components/landing'),
  join(clientRoot, 'composables/useLandingContent.js'),
  join(clientRoot, 'data/seo'),
  // Hebrew overrides for the Notion-sourced /integrations/* guides.
  join(clientRoot, 'data/integrations'),
  // The calculator widgets embedded in the /tools/* SEO pages. `pages/` alone
  // missed them: the markup lives here, so /tools/tax-refund-estimator and
  // /tools/net-salary-calculator kept rendering U+2212 MINUS SIGN in their
  // result tables — a codepoint the subset does not carry but full Rubik does,
  // which is exactly what drags the 110 KB face onto the critical path.
  join(clientRoot, 'components/tools'),
  // The i18n catalogues for the two locales the marketing site actually
  // renders. `templates_page.*` prefixed three CTA lines with U+2713, so every
  // /templates/* page shipped a subset-defeating glyph from outside any file
  // the scan covered. Only he/en are listed on purpose: the other locales are
  // legitimately written in Tamil, Hindi, Arabic and CJK, and those scripts are
  // served by the system font on form-fill screens, not by the marketing subset.
  join(clientRoot, 'i18n/lang/he.json'),
  join(clientRoot, 'i18n/lang/en.json'),
  // The per-page marketing components that `pages/` only composes. This is
  // where the last leaks hid: a decorative U+2190 in TemplatePageFooter's link
  // affordance (rendered on every /templates/* page) and 12 emoji across the
  // /integrations/* guides. Listed per-directory rather than as the whole of
  // `components/pages`, because that tree also holds the signed-in app —
  // dashboard, auth, form editor, billing modals — where an emoji on the
  // register screen is a deliberate product choice, not an LCP regression.
  join(clientRoot, 'components/pages/templates'),
  join(clientRoot, 'components/pages/integrations'),
  // The changelog (plan item #33): its entries, the components that render
  // them and the helpers that word their dates and plan lines.
  join(clientRoot, 'data/changelog'),
  join(clientRoot, 'components/pages/changelog'),
  join(clientRoot, 'lib/changelog.js'),
  join(clientRoot, 'components/pages/FaqSection.vue'),
  join(clientRoot, 'components/pages/pricing/PricingTable.vue'),
  join(clientRoot, 'components/pages/pricing/MonthlyYearlySelector.vue'),
  join(clientRoot, 'components/pages/pricing/CustomPlan.vue'),
  // One content file, one video file and one page override per template,
  // written by a separate author for each page. Descriptions, comparison
  // tables, chapter titles, transcripts, intros and source titles all render
  // verbatim on /templates/<slug> (the content `he` HTML reaches the DOM as
  // is), so a single pasted arrow or emoji there would put the full face on
  // that page's critical path. /templates/form-101 once shipped ✓/✗ in its
  // comparison tables from exactly this kind of copy.
  join(clientRoot, 'data/templates'),
  // The help center (/help, plan item #31): every article's text, the labels
  // it quotes and the components that render them.
  join(clientRoot, 'data/help'),
  join(clientRoot, 'components/pages/help'),
  // The workflow guides (/guides, plan item #29): every guide's text, the
  // labels and figures it quotes, and the components that render them.
  join(clientRoot, 'data/guides'),
  join(clientRoot, 'components/pages/guides'),
  // The developer docs (/developers, plan item #32): every page's text, the
  // Hebrew labels it quotes, and the components that render them.
  join(clientRoot, 'data/developers'),
  join(clientRoot, 'components/pages/developers'),
  // The chrome of every public page (plan item #11): the header menu's groups
  // and the two components that render them, the shared Navbar and the site
  // footer. A glyph here is on every page's critical path, the home page's too.
  join(clientRoot, 'data/site-navigation.js'),
  join(clientRoot, 'components/global/SiteNavMenu.vue'),
  join(clientRoot, 'components/global/SiteNavSheet.vue'),
  join(clientRoot, 'components/global/Navbar.vue'),
  join(clientRoot, 'components/global/SiteFooter.vue'),
]

describe('marketing copy stays inside the preloaded font subset', () => {
  it('declares a subset unicode-range that covers Hebrew and Latin', () => {
    expect(SUBSET_RANGES.length).toBeGreaterThan(3)
    expect(isCovered(0x05d0)).toBe(true) // א
    expect(isCovered(0x0041)).toBe(true) // A
    expect(isCovered(0x2316)).toBe(false) // ⌖ — the exact class of glyph that regressed
  })

  it('exempts the bidi isolates without widening the subset', () => {
    // `lib/bidi.js` wraps Latin runs inside Hebrew sentences in LRI…PDI, and
    // Hebrew locale copy carries those characters directly. They are Cf /
    // default-ignorable, so no glyph is requested and no fallback face can be
    // pulled in — but they sit far outside the Rubik subset's ranges and would
    // otherwise be reported as offenders.
    for (const isolate of [0x2066, 0x2067, 0x2068, 0x2069]) {
      expect(isCovered(isolate)).toBe(true)
    }

    // The exemption must stay a list of named characters, not a range: the
    // printable neighbours of the isolates are still genuine offenders.
    expect(isCovered(0x2065)).toBe(false)
    expect(isCovered(0x206a)).toBe(false)
  })

  it('uses no out-of-subset codepoints in marketing copy', () => {
    const files = SCANNED.flatMap((target) =>
      statSync(target).isDirectory() ? collectFiles(target) : [target],
    )
    expect(files.length).toBeGreaterThan(5)

    const offenders: string[] = []

    for (const file of files) {
      const lines = visibleText(readFileSync(file, 'utf8')).split('\n')
      const seen = new Set<string>()

      lines.forEach((line, index) => {
        for (const char of line) {
          const cp = char.codePointAt(0)!
          if (isCovered(cp) || seen.has(char)) continue
          seen.add(char)
          offenders.push(
            `${file.replace(`${clientRoot}/`, '')}:${index + 1}: "${char}" `
            + `(U+${cp.toString(16).toUpperCase().padStart(4, '0')})`,
          )
        }
      })
    }

    expect(
      offenders,
      'These codepoints are outside the preloaded Rubik subset and will force a '
      + '112 KB fallback font download on the LCP critical path. Use '
      + '<LandingIcon> (components/landing/LandingIcon.vue) instead of pasting a glyph, '
      + 'or write the meaning as Hebrew words.',
    ).toEqual([])
  })

  it('serves Cyrillic from its own narrow subset rather than the full face', () => {
    // The Russian copy on /templates/form-101 is real content we want indexed,
    // so it can't be deleted like the dingbats were. It gets a dedicated 18 KB
    // face instead, scoped by unicode-range so Hebrew-only pages never fetch it.
    const css = readFileSync(join(clientRoot, 'css/fonts.css'), 'utf8')

    expect(css).toContain('Rubik-Cyrillic-subset.woff2')
    const cyrillicFace = css.match(/Rubik-Cyrillic-subset\.woff2[\s\S]*?unicode-range:\s*([^;]+);/)
    expect(cyrillicFace, 'the Cyrillic face must be scoped with a unicode-range').toBeTruthy()

    // Scoped to Cyrillic and nothing else. Asserting the exact string would
    // just re-encode whatever the subset happens to contain; what actually
    // matters is that no Hebrew/Latin codepoint can route here.
    const declared = parseUnicodeRange(cyrillicFace![1])
    expect(declared.length).toBeGreaterThan(0)
    for (const [start, end] of declared) {
      expect(start, `unicode-range ${start.toString(16)} escapes the Cyrillic block`).toBeGreaterThanOrEqual(0x0400)
      expect(end, `unicode-range ${end.toString(16)} escapes the Cyrillic block`).toBeLessThanOrEqual(0x04FF)
    }

    expect(existsSync(join(clientRoot, 'public/fonts/rubik/Rubik-Cyrillic-subset.woff2'))).toBe(true)
  })

  it('never declares a unicode-range wider than the font file actually covers', () => {
    // The bug this catches is subtle and expensive. `unicode-range` is a promise,
    // not a fact. If the CSS claims a block the woff2 does not contain, the
    // browser matches this face for those characters, finds nothing, and then
    // walks the whole --font-sans stack — pulling the full 110 KB Rubik AND
    // Heebo — before finally rendering in a system font anyway.
    //
    // That is exactly what shipped: the subset declared tidy round blocks
    // (U+2000-206F, U+20A0-20CF, U+2190-21FF, U+0590-05FF, U+FB1D-FB4F, U+25CF)
    // and over-promised by 337 codepoints, including the entire arrows block of
    // which it contains none. A single `⇄` on /features was enough to pull both
    // catch-all faces onto the LCP path, and the copy-level guard above could
    // not see it because it trusted the same wrong declaration.
    const css = readFileSync(join(clientRoot, 'css/fonts.css'), 'utf8')
    // Parse each @font-face block on its own. A regex spanning the whole file
    // happily jumps from one face's `url()` to a LATER face's `unicode-range`,
    // which reports the offending range against the wrong file.
    const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)]
      .map((block) => ({
        href: block[1].match(/url\("(\/fonts\/[^"]+\.woff2)"\)/)?.[1],
        range: block[1].match(/unicode-range:\s*([^;]+);/)?.[1],
      }))
      .filter((face): face is { href: string, range: string } => Boolean(face.href && face.range))
    expect(faces.length, 'expected the subset faces to declare a unicode-range').toBeGreaterThan(0)

    const overPromised: string[] = []
    for (const { href, range } of faces) {
      const file = join(clientRoot, 'public', href.replace(/^\//, ''))
      expect(existsSync(file), `${href} is declared in fonts.css but missing on disk`).toBe(true)

      const covered = readCodepoints(readFileSync(file))
      for (const [start, end] of parseUnicodeRange(range)) {
        const missing: number[] = []
        for (let cp = start; cp <= end; cp++) {
          if (!covered.has(cp)) missing.push(cp)
        }
        if (missing.length) {
          const sample = missing.slice(0, 6).map((cp) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`)
          overPromised.push(
            `${href}: declares U+${start.toString(16).toUpperCase().padStart(4, '0')}`
            + `-U+${end.toString(16).toUpperCase().padStart(4, '0')} but is missing `
            + `${missing.length} of them (${sample.join(', ')}${missing.length > sample.length ? ', …' : ''})`,
          )
        }
      }
    }

    expect(
      overPromised,
      'A subset font declares codepoints it does not contain. Narrow the '
      + 'unicode-range in css/fonts.css to the glyphs actually in the file, or '
      + 'rebuild the subset to include them. Over-promising costs ~173 KB of '
      + 'blocking font traffic and still renders in a fallback face.',
    ).toEqual([])
  })

  it('gives every Rubik face a unicode-range so unrenderable characters cost nothing', () => {
    // The mirror image of the over-promise above, and just as expensive. A face
    // with NO unicode-range matches every codepoint in existence. So a character
    // that no Rubik file contains still selects the catch-all face, downloads
    // 112 KB, finds no glyph, and renders in a system font anyway — the traffic
    // buys literally nothing.
    //
    // That is what shipped: three pages pulled the full variable font for
    // U+2066/U+2069, the invisible bidi isolates lib/bidi.js emits to hold LTR
    // numeric runs together inside Hebrew sentences. They are zero-width format
    // controls, so no font has them and no font should. Declaring each face's
    // real cmap makes such a character match no face at all, which is free.
    const css = readFileSync(join(clientRoot, 'css/fonts.css'), 'utf8')
    const undeclared = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)]
      .map((block) => ({
        href: block[1].match(/url\("(\/fonts\/rubik\/[^"]+\.woff2)"\)/)?.[1],
        range: block[1].match(/unicode-range:\s*([^;]+);/)?.[1],
      }))
      .filter((face) => face.href && !face.range)
      .map((face) => face.href as string)

    expect(
      undeclared,
      'A Rubik @font-face declares no unicode-range, so it matches every '
      + 'codepoint — including ones the file cannot render. Add the file\'s real '
      + 'cmap to css/fonts.css (the test above proves the range is not wider '
      + 'than the file).',
    ).toEqual([])
  })

  it('never names a self-hosted face in marketing component styles', () => {
    // A family named in component CSS is one @nuxt/fonts (bundled with
    // @nuxt/ui) resolves for that chunk unless nuxt.config.ts opts it out: it
    // then prepends its own whole-file faces there, which outrank the
    // preloaded subset, so text reflows while the full face loads. One
    // `video::cue { font-family: Rubik }` in the how-to player did that to
    // every template page (mobile CLS 0.27) until nuxt.config.ts opted out
    // every family fonts.css declares (seo-core-web-vitals-guard.test.ts pins
    // that). Component styles use var(--font-sans), the same stack, so they do
    // not depend on the opt-out.
    const selfHosted = selfHostedFontFamilies()
    expect(selfHosted).toContain('Rubik')

    // A family name delimited the way CSS delimits it: `Rubik Fallback` and
    // `Inter-Variable` are other families, not mentions of Rubik or Inter.
    const mentions = selfHosted.map((family) => ({
      family,
      pattern: new RegExp(
        `(?:^|[\\s,"'])${family.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')}(?=\\s*(?:["']|,|$))`,
        'i',
      ),
    }))

    const files = [...SCANNED, join(clientRoot, 'components/pages/videos')]
      .flatMap((target) => (statSync(target).isDirectory() ? collectFiles(target) : [target]))
      .filter((file) => file.endsWith('.vue'))
    expect(files.length).toBeGreaterThan(5)

    const offenders: string[] = []
    for (const file of files) {
      const { descriptor } = parseSfc(readFileSync(file, 'utf8'), { filename: file })
      for (const style of descriptor.styles) {
        const content = style.content.replace(/\/\*[\s\S]*?\*\//g, ' ')
        for (const [, value] of content.matchAll(/(?:^|[\s;{])font(?:-family)?\s*:\s*([^;}]+)/g)) {
          const literal = value.replace(/var\([^)]*\)/g, ' ').trim()
          for (const { family, pattern } of mentions) {
            if (pattern.test(literal)) {
              offenders.push(`${file.replace(`${clientRoot}/`, '')}: "${value.trim()}" names ${family}`)
            }
          }
        }
      }
    }

    expect(
      offenders,
      'A marketing component names a self-hosted font family in its <style>. '
      + 'Only the fonts.families opt-out in nuxt.config.ts then keeps '
      + '@nuxt/fonts from adding whole-file faces for it that outrank the '
      + 'preloaded subset. Use var(--font-sans) (or inherit) instead.',
    ).toEqual([])
  })

  it('keeps the preloaded subset the only preloaded font', () => {
    const config = readFileSync(resolve(clientRoot, 'nuxt.config.ts'), 'utf8')
    const preloadedFonts = [...config.matchAll(/['"](\/fonts\/[^'"]+)['"]/g)].map((m) => m[1])

    expect(preloadedFonts.filter((href) => href.includes('Cyrillic'))).toEqual([])
  })

  it('resolves every <LandingIcon name> to a real path set', () => {
    // LandingIcon falls back to the `spark` glyph for an unknown name, so a typo
    // renders the WRONG icon silently instead of throwing. Since the dingbats
    // above were replaced by these icons, a typo is now a visual regression.
    const iconSource = readFileSync(join(clientRoot, 'components/landing/LandingIcon.vue'), 'utf8')
    const iconBody = iconSource.slice(iconSource.indexOf('const ICONS'))
    const known = new Set(
      [...iconBody.matchAll(/^\s{2}([a-zA-Z][a-zA-Z0-9]*):\s*\[/gm)].map((m) => m[1]),
    )
    expect(known.size).toBeGreaterThan(20)

    const files = [
      ...collectFiles(join(clientRoot, 'pages')),
      ...collectFiles(join(clientRoot, 'components')),
    ].filter((file) => /\.vue$/.test(file))

    const missing: string[] = []
    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      const names = [...source.matchAll(/<LandingIcon[^>]*?\bname="([a-zA-Z0-9]+)"/gs)].map((m) => m[1])

      // Data-driven usages: `icon: 'foo'` entries feeding `:name="row.icon"`.
      if (/:name="[^"]*\.icon"/.test(source)) {
        names.push(...[...source.matchAll(/\bicon:\s*'([a-zA-Z0-9]+)'/g)].map((m) => m[1]))
      }

      for (const name of new Set(names)) {
        if (!known.has(name)) missing.push(`${file.replace(`${clientRoot}/`, '')}: "${name}"`)
      }
    }

    expect(
      missing,
      'These names are not defined in LandingIcon.vue, so they render the generic '
      + '"spark" fallback instead of the intended icon.',
    ).toEqual([])
  })
})
