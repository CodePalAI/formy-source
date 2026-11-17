import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, relative, resolve } from 'node:path'
import fg from 'fast-glob'

/**
 * A `progressbar` with no accessible name announces as a bare number — "0,
 * progress bar" — with nothing to say what is progressing. The value is the
 * part that looks done, which is exactly why this keeps shipping: the author
 * writes `aria-valuenow`, sees an ARIA attribute, and stops.
 *
 * Two were found unnamed at once. The public form's bar had no ARIA at all,
 * and the AI generation overlay's had a value but no name — on the screen an
 * owner watches to decide whether their form is being built or is stuck.
 *
 * So this is a class guard rather than two fixes. Anyone adding a progress bar
 * anywhere in the app now has to name it, including on surfaces nobody thought
 * to audit.
 *
 * A missing `aria-valuenow` is deliberately *not* an error: a progressbar with
 * no value is the valid way to express indeterminate progress. A missing name
 * has no such reading.
 */

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

const NAME_ATTRIBUTES = [
  'aria-label',
  ':aria-label',
  'v-bind:aria-label',
  'aria-labelledby',
  ':aria-labelledby',
  'v-bind:aria-labelledby',
]

type Bar = { file: string, tag: string }

function enclosingTag(source: string, matchIndex: number): string {
  const open = source.lastIndexOf('<', matchIndex)
  const close = source.indexOf('>', matchIndex)

  if (open === -1 || close === -1) {
    throw new Error('Could not find the element containing a progressbar role')
  }

  return source.slice(open, close + 1)
}

function collectProgressBars(): Bar[] {
  const files = fg.sync(['components/**/*.vue', 'pages/**/*.vue', 'layouts/**/*.vue'], {
    cwd: clientRoot,
    absolute: true,
  })

  const bars: Bar[] = []

  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    let index = source.indexOf('role="progressbar"')

    while (index !== -1) {
      bars.push({ file: relative(clientRoot, file), tag: enclosingTag(source, index) })
      index = source.indexOf('role="progressbar"', index + 1)
    }
  }

  return bars
}

function hasAccessibleName(tag: string): boolean {
  return NAME_ATTRIBUTES.some(attribute => tag.includes(`${attribute}=`))
}

/**
 * `components/tools/` holds the free Hebrew marketing tools: the signature and
 * stamp makers, Israeli tax and pay calculators, the rental documents. They are
 * written in Hebrew with zero i18n calls between them and sit outside the
 * localized product on purpose, so requiring a translated progress-bar name
 * there would mean translating an Israeli tax calculator into 32 languages.
 *
 * The exclusion proves itself below rather than being taken on trust: if
 * anyone starts localizing that directory, the justification evaporates and
 * the test says so instead of silently keeping a hole open.
 */
const UNLOCALIZED_DIR = 'components/tools/'

/**
 * Top level only. `components/tools/query-builder/` is nested underneath and is
 * ordinary localized product code — the form logic builder — so the exemption
 * has to stop at the directory's own files rather than everything below it.
 */
const UNLOCALIZED_FILE = /^components\/tools\/[^/]+\.vue$/
const UNLOCALIZED_GLOB = 'components/tools/*.vue'

describe('every progress bar says what it is measuring', () => {
  const bars = collectProgressBars()

  it('finds the progress bars it is meant to be checking', () => {
    // Without this the guard passes loudly while checking nothing, which is how
    // a scanning test rots: someone changes the markup style and the scan
    // quietly matches zero files forever after.
    expect(bars.length).toBeGreaterThanOrEqual(5)
  })

  it('extracted a real element around each match, not a stray slice', () => {
    for (const { file, tag } of bars) {
      expect(tag, file).toContain('role="progressbar"')
      expect(tag.startsWith('<'), file).toBe(true)
      expect(tag.endsWith('>'), file).toBe(true)
    }
  })

  it('gives every progress bar an accessible name', () => {
    const unnamed = bars.filter(({ tag }) => !hasAccessibleName(tag)).map(({ file }) => file)

    expect(
      unnamed,
      `These progress bars announce as a bare number with nothing to say what is `
      + `progressing. Add aria-label (or aria-labelledby) naming the thing being `
      + `measured — not the value, which aria-valuenow already carries.`,
    ).toEqual([])
  })

  it('still has grounds to exempt the unlocalized tools directory', () => {
    const toolFiles = fg.sync(UNLOCALIZED_GLOB, { cwd: clientRoot, absolute: true })
    const localized = toolFiles
      .filter(file => /[$\W]t\(['"]/.test(readFileSync(file, 'utf8')))
      .map(file => relative(clientRoot, file))

    // The helpful content program retires tools (docs/seo/decision-log/
    // 2026-11-05-helpful-content-tools-retire.md), so this only proves the glob
    // still finds the directory; the localized check below is the real guard.
    expect(toolFiles.length).toBeGreaterThan(0)
    expect(
      localized,
      `${UNLOCALIZED_DIR} is exempt below because nothing in it is translated. `
      + `These files now are, so the exemption no longer holds — either finish `
      + `localizing the directory and drop the exemption, or keep it untranslated.`,
    ).toEqual([])
  })

  it('never hardcodes that name in the localized product', () => {
    const literal = bars.filter(({ file, tag }) => {
      if (UNLOCALIZED_FILE.test(file)) return false
      const match = tag.match(/(?<!:)\baria-label="([^"]*)"/)
      return match !== null && match[1].trim() !== ''
    })

    expect(
      literal.map(({ file }) => file),
      'A progress bar name is read aloud, so it has to come from i18n rather '
      + 'than a string typed into the template.',
    ).toEqual([])
  })
})
