import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * Whole-bundle locale parity.
 *
 * `client/i18n/README.md` states that `he.json` is the source of truth and that
 * `en.json` "is kept in sync". Nothing enforced that, and the two bundles had
 * drifted by 263 keys — the entire `auth.login`, `auth.register`,
 * `auth.password_reset`, `auth.callback`, `auth.forgot_password` and `sso.oidc`
 * namespaces were absent from `en.json`.
 *
 * That is not a silent cosmetic gap: `nuxt.config.ts` sets `fallbackLocale: 'he'`,
 * so a missing English key renders **Hebrew text inside the English UI**. Sign-in
 * and sign-up — the first screens a non-Hebrew speaker ever sees — were affected.
 *
 * Existing namespace-scoped suites (`dashboard-i18n`, `admin-backoffice-i18n`)
 * only guard their own subtree, which is why this went unnoticed. This suite is
 * deliberately bundle-wide.
 */

type Json = string | number | boolean | null | Json[] | { [k: string]: Json }

function flattenLeaves(obj: Json, prefix = ''): Array<[string, Json]> {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
    return [[prefix, obj]]
  }
  return Object.keys(obj).flatMap((k) =>
    flattenLeaves((obj as Record<string, Json>)[k], prefix ? `${prefix}.${k}` : k),
  )
}

const heLeaves = new Map(flattenLeaves(he as Json))
const enLeaves = new Map(flattenLeaves(en as Json))

/** vue-i18n named interpolation, e.g. `{count}`. */
function placeholders(value: Json): string[] {
  if (typeof value !== 'string') return []
  return [...value.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]).sort()
}

describe('he/en locale bundle parity', () => {
  it('defines every Hebrew key in English', () => {
    const missing = [...heLeaves.keys()].filter((k) => !enLeaves.has(k))

    expect(missing, `keys missing from en.json:\n${missing.join('\n')}`).toEqual([])
  })

  it('defines every English key in Hebrew', () => {
    const missing = [...enLeaves.keys()].filter((k) => !heLeaves.has(k))

    expect(missing, `keys missing from he.json:\n${missing.join('\n')}`).toEqual([])
  })

  it('keeps the same interpolation placeholders in both locales', () => {
    // A translation that drops `{count}` renders a sentence with a hole in it.
    const mismatched = [...heLeaves.entries()]
      .filter(([key, heValue]) => {
        if (!enLeaves.has(key)) return false
        const hePlaceholders = placeholders(heValue)
        const enPlaceholders = placeholders(enLeaves.get(key) as Json)
        // Pluralised strings legitimately differ: Hebrew spells out the singular
        // ("form selected") where English repeats "{count}". Compare the union of
        // placeholders used across all plural forms instead of exact equality.
        return hePlaceholders.some((p) => !enPlaceholders.includes(p))
          || enPlaceholders.some((p) => !hePlaceholders.includes(p) && !String(heValue).includes('|'))
      })
      .map(([key]) => key)

    expect(mismatched, `placeholder drift:\n${mismatched.join('\n')}`).toEqual([])
  })

  it('leaves no English value written in Hebrew script', () => {
    // Catches a "translation" that was copy-pasted from he.json.
    const hebrew = /[\u0590-\u05FF]/
    const untranslated = [...enLeaves.entries()]
      .filter(([, value]) => typeof value === 'string' && hebrew.test(value))
      .map(([key]) => key)

    expect(untranslated, `English values containing Hebrew:\n${untranslated.join('\n')}`).toEqual([])
  })

  it('keeps the authentication surface fully translated', () => {
    // The regression that motivated this suite. These namespaces are what an
    // unauthenticated English speaker sees before anything else.
    for (const namespace of ['auth', 'sso', 'oauth']) {
      const heKeys = [...heLeaves.keys()].filter((k) => k.startsWith(`${namespace}.`))
      const enKeys = [...enLeaves.keys()].filter((k) => k.startsWith(`${namespace}.`))

      expect(heKeys.length, `${namespace}.* missing from he.json`).toBeGreaterThan(0)
      expect(enKeys.sort()).toEqual(heKeys.sort())
    }
  })
})

const CLIENT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SOURCE_DIRS = ['components', 'pages', 'layouts', 'composables', 'lib', 'middleware', 'plugins', 'stores', 'utils']

function sourceFiles(dir: string): string[] {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  return entries.flatMap((entry) => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    return /\.(vue|js|ts|mjs)$/.test(entry.name) ? [full] : []
  })
}

describe('translation keys referenced by components', () => {
  it('resolves every statically-written t() key', () => {
    // A `t('a.b.c')` whose key exists in no bundle is not silently ignored: vue-i18n
    // renders the key path itself, so users saw literal strings like
    // "editor.field_options.secret_input_upgrade_desc" inside Pro upgrade modals.
    //
    // Only single-segment-safe string literals are checked. Dynamically composed
    // keys (`t(someVar)`, `t(`a.${x}`)`) cannot be resolved statically and are
    // deliberately out of scope.
    const literalKey = /(?:^|[^\w.$])\$?t\(\s*['"]([a-zA-Z][\w.]*\.[\w.]+)['"]/g

    const dangling = new Map<string, string>()
    for (const dir of SOURCE_DIRS) {
      for (const file of sourceFiles(join(CLIENT_ROOT, dir))) {
        const source = readFileSync(file, 'utf8')
        for (const match of source.matchAll(literalKey)) {
          const key = match[1]
          if (!heLeaves.has(key) && !dangling.has(key)) {
            dangling.set(key, file.slice(CLIENT_ROOT.length + 1))
          }
        }
      }
    }

    const report = [...dangling.entries()].map(([key, file]) => `${key}  (${file})`)

    expect(report, `t() keys absent from he.json:\n${report.join('\n')}`).toEqual([])
  })
})
