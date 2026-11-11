import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'
import {
  SIGNUP_SOURCE_KEYS,
  SIGNUP_SOURCE_LABEL_PREFIX,
  signupSourceKey,
  signupSourceNote,
  signupSourceLabel,
} from '../../lib/signup-sources.js'

/**
 * "How did you hear about us" lives in four places that have to agree:
 * the chips users tap, the server-side allowlist that validates the answer,
 * the labels the backoffice renders in the "מקור" column, and the filter that
 * slices the users list by it.
 *
 * This is the exact shape of the bug that started this work: `hear_about_us`
 * sat in the register payload for months with no input ever bound to it, so
 * every account showed "ללא ייחוס". A field that is declared in one layer and
 * unreachable from another fails silently and looks like low signup intent.
 * Pinning the lists to each other makes that drift a red test instead.
 */

function read(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8')
}

/** The allowlist `UserController::recordSignupSource` validates against. */
function apiAllowlist(): string[] {
  const source = read('../../../api/app/Http/Controllers/Auth/UserController.php')
  const block = source.match(/SIGNUP_SOURCES = \[([\s\S]*?)\]/)

  expect(block, 'SIGNUP_SOURCES not found in UserController.php').not.toBeNull()

  return Array.from(block![1].matchAll(/'([a-z_]+)'/g), (m) => m[1])
}

function labelsFor(bundle: unknown): Record<string, string> {
  return (bundle as Record<string, any>).welcome?.source?.options ?? {}
}

describe('signup source wiring', () => {
  it('offers every option the API accepts, and no option it would reject', () => {
    expect([...SIGNUP_SOURCE_KEYS].sort()).toEqual([...apiAllowlist()].sort())
  })

  it('has no duplicate options', () => {
    expect(new Set(SIGNUP_SOURCE_KEYS).size).toBe(SIGNUP_SOURCE_KEYS.length)
  })

  it('keeps "other" last so the free-text escape hatch reads as a fallback', () => {
    expect(SIGNUP_SOURCE_KEYS.at(-1)).toBe('other')
  })

  it.each([
    ['he', he],
    ['en', en],
  ])('labels every option in %s', (_locale, bundle) => {
    const labels = labelsFor(bundle)

    for (const option of SIGNUP_SOURCE_KEYS) {
      expect(labels[option], `missing label for "${option}"`).toBeTruthy()
    }
  })

  it('labels no option the API would reject, so the backoffice never shows a dead key', () => {
    const allowed = new Set(apiAllowlist())

    for (const locale of [he, en]) {
      for (const key of Object.keys(labelsFor(locale))) {
        expect(allowed.has(key), `stale label "${key}"`).toBe(true)
      }
    }
  })

  it('resolves the label prefix to a namespace both bundles actually populate', () => {
    for (const locale of [he, en]) {
      const resolved = SIGNUP_SOURCE_LABEL_PREFIX
        .split('.')
        .filter(Boolean)
        .reduce<any>((node, part) => node?.[part], locale)

      expect(Object.keys(resolved ?? {}).length).toBeGreaterThan(0)
    }
  })

  /**
   * The card users answer on, the backoffice filter, and the analytics
   * breakdown all need the same list. A second hardcoded copy is exactly how a
   * filter silently stops matching an option that was added to the card.
   */
  it.each([
    ['components/onboarding/SignupSourceCard.vue', '../../components/onboarding/SignupSourceCard.vue'],
    ['pages/admin/users.vue', '../../pages/admin/users.vue'],
    ['pages/admin/analytics.vue', '../../pages/admin/analytics.vue'],
  ])('%s reads the shared list instead of redeclaring it', (_name, path) => {
    const source = read(path)

    expect(source).toMatch(/from ['"]~\/lib\/signup-sources\.js['"]/)
    expect(source, 'inline copy of the option list').not.toMatch(/SIGNUP_SOURCE_OPTIONS\s*=/)
  })
})

describe('signupSourceKey / signupSourceNote', () => {
  it('folds a free-text "other" answer back onto the "other" bucket', () => {
    expect(signupSourceKey('other: שמעתי בפודקאסט')).toBe('other')
    expect(signupSourceNote('other: שמעתי בפודקאסט')).toBe('שמעתי בפודקאסט')
  })

  it('leaves an allowlist answer untouched and noteless', () => {
    expect(signupSourceKey('google_search')).toBe('google_search')
    expect(signupSourceNote('google_search')).toBeNull()
  })

  it('does not mistake a bare "other" for a noted one', () => {
    expect(signupSourceKey('other')).toBe('other')
    expect(signupSourceNote('other')).toBeNull()
  })

  it('treats an "other" prefix with an empty note as no note at all', () => {
    expect(signupSourceKey('other:   ')).toBe('other')
    expect(signupSourceNote('other:   ')).toBeNull()
  })

  it.each([null, undefined, '', '   '])('reports %s as no answer', (value) => {
    expect(signupSourceKey(value as never)).toBeNull()
    expect(signupSourceNote(value as never)).toBeNull()
  })

  /** Legacy rows predate the allowlist and hold whatever was typed then. */
  it('passes an unrecognized legacy value through for the caller to humanize', () => {
    expect(signupSourceKey('Some Old Value')).toBe('Some Old Value')
  })
})

describe('signupSourceLabel', () => {
  const translate = (_t: unknown, prefix: string, key: string) => `${prefix}${key}`
  const t = (key: string) => key

  it('keeps the note beside the label, since the note is why "other" exists', () => {
    expect(signupSourceLabel(translate, t, 'other: פודקאסט'))
      .toBe(`${SIGNUP_SOURCE_LABEL_PREFIX}other — פודקאסט`)
  })

  it('renders an allowlist answer as its plain label', () => {
    expect(signupSourceLabel(translate, t, 'friend'))
      .toBe(`${SIGNUP_SOURCE_LABEL_PREFIX}friend`)
  })

  it('returns nothing for an unanswered account so callers can fall back to a dash', () => {
    expect(signupSourceLabel(translate, t, null)).toBeNull()
    expect(signupSourceLabel(translate, t, '')).toBeNull()
  })
})
