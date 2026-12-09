import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

/**
 * No hard-coded Hebrew in anything a respondent can be shown.
 *
 * `public-form-language.test.ts` pins the individual strings that had leaked.
 * This one stops the next leak, because fixing them one at a time is how the
 * fourth one ships. Formy is authored Hebrew-first, so writing a Hebrew literal
 * straight into a component is the natural mistake, and on a field input it is
 * invisible to everyone who works in Hebrew — which is everyone here.
 *
 * The scope is not a hand-written list of files. It is derived from
 * `BlockRenderer.vue`, which is the single place that decides which component
 * renders which field type, so adding a field type automatically brings its
 * component under the guard. A hand-maintained list would have been correct on
 * the day it was written and quietly wrong afterwards — the same failure that
 * put a non-existent "Field ID" setting into the assistant's mouth.
 *
 * Two files carry Hebrew on purpose and are listed below with the reason.
 * Anything else has to move into `i18n/lang/*.json`.
 */

const HEBREW = /[\u0590-\u05FF]/
const CLIENT = resolve(process.cwd())

/**
 * Hebrew that is correct where it stands. Each entry needs a reason, and the
 * reason has to be about the string, not about how awkward it is to move.
 */
const DELIBERATE = new Map([
  [
    'components/forms/heavy/DateInput.vue',
    'Meridiem labels that overwrite an English picker\'s AM/PM, applied only '
    + 'when the locale is already Hebrew (`needsMeridiemLocalization`). '
    + 'Translating them would defeat the point.',
  ],
])

function read(relative: string) {
  return readFileSync(resolve(CLIENT, relative), 'utf8')
}

/** Comments explain decisions; they are not shown to anyone filling a form. */
function stripNonUi(source: string) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/<!--[\s\S]*?-->/g, '')
}

function hebrewLiterals(source: string) {
  const literals = stripNonUi(source).match(/'[^'\n]*'|"[^"\n]*"|`[^`\n]*`/g) || []
  return literals.filter((literal) => HEBREW.test(literal))
}

/** Every component name BlockRenderer can resolve a field type to. */
function respondentComponentNames() {
  const source = read('components/open/forms/BlockRenderer.vue')
  const names = new Set<string>()
  for (const [, name] of source.matchAll(/componentName\s*=\s*'([A-Za-z]+)'/g)) {
    names.add(name)
  }
  // The lookup table: `text: 'TextInput',`
  for (const [, name] of source.matchAll(/^\s*[a-z_]+:\s*'([A-Za-z]+)',?\s*$/gm)) {
    names.add(name)
  }
  return names
}

function indexComponents() {
  const index = new Map<string, string>()
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) {
        walk(full)
        continue
      }
      const match = entry.match(/^([A-Za-z]+)(?:\.client)?\.vue$/)
      if (match && !index.has(match[1])) {
        index.set(match[1], full.slice(CLIENT.length + 1))
      }
    }
  }
  for (const root of ['components/forms']) {
    const full = resolve(CLIENT, root)
    if (existsSync(full)) walk(full)
  }
  return index
}

describe('nothing a respondent sees is hard-coded Hebrew', () => {
  const names = respondentComponentNames()
  const index = indexComponents()

  it('reads the field-type map rather than trusting a list in this file', () => {
    // If this ever collapses, the guard below silently checks nothing.
    expect(names.size).toBeGreaterThan(12)
    expect(names).toContain('TextInput')
    expect(names).toContain('PaymentInput')
    expect(names).toContain('CodeInput')
  })

  it('resolves every rendered field type to a component on disk', () => {
    const missing = [...names].filter((name) => !index.has(name))

    // A field type pointing at a component that is not there would drop out of
    // the guard without anyone noticing.
    expect(missing, `unresolved: ${missing.join(', ')}`).toEqual([])
  })

  it('keeps Hebrew out of every component a field type can render', () => {
    const offenders: string[] = []

    for (const name of names) {
      const path = index.get(name)
      if (!path || DELIBERATE.has(path)) continue

      const found = hebrewLiterals(read(path))
      if (found.length) offenders.push(`${path}: ${found.slice(0, 3).join(', ')}`)
    }

    expect(offenders, offenders.join('\n')).toEqual([])
  })

  it('states why each exception is right, not merely that it exists', () => {
    for (const [path, reason] of DELIBERATE) {
      expect(existsSync(resolve(CLIENT, path)), path).toBe(true)

      // An exception without an argument is just an unfixed bug with a note.
      expect(reason.length, path).toBeGreaterThan(80)
      expect(hebrewLiterals(read(path)).length, path).toBeGreaterThan(0)
    }
  })

  it('holds the shared wrapper the fields render inside', () => {
    // These are not in the field-type map but every field passes through them,
    // so a Hebrew literal here reaches every respondent on every form.
    for (const path of [
      'components/forms/core/components/InputWrapper.vue',
      'components/forms/core/components/InputHelp.vue',
      'components/forms/core/components/InputLabel.vue',
      'components/forms/core/components/CharacterCount.vue',
      'components/forms/core/validation/HasError.vue',
      'components/open/forms/OpenForm.vue',
      'components/open/forms/OpenCompleteForm.vue',
      'components/open/forms/FormSuccessPage.vue',
      'components/open/forms/BlockRenderer.vue',
      'components/open/forms/FormProgressbar.vue',
    ]) {
      expect(hebrewLiterals(read(path)), path).toEqual([])
    }
  })
})
