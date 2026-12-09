import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * Interpolates the real locale files in component tests.
 *
 * Tests normally stub `$t` with the identity function, which is fine when the
 * assertion is only "some translation was used". It is not fine when the
 * assertion is about what a person actually hears or reads, because it cannot
 * see two mistakes that ship regularly:
 *
 *   - a placeholder the component never supplies. vue-i18n does not raise on
 *     `{completed}` with no matching parameter; it renders the braces straight
 *     out to the user. An identity stub returns the key, so the braces never
 *     appear and the test passes.
 *   - a message assembled from the wrong values — "3 of 8" versus "8 of 3" —
 *     which an identity stub flattens into the same string either way.
 *
 * Missing keys throw rather than falling back, so deleting a key that a
 * component still renders fails here instead of surfacing as a raw key in the
 * interface.
 */

const CATALOGUES = { he, en } as const

export type Locale = keyof typeof CATALOGUES

type Params = Record<string, unknown> | number | string | undefined

function lookup(locale: Locale, key: string): string {
  const found = key
    .split('.')
    .reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], CATALOGUES[locale])

  if (typeof found !== 'string') {
    throw new Error(`Missing translation for "${key}" in ${locale}.json`)
  }

  return found
}

/**
 * Mirrors the shapes vue-i18n accepts, including `$t(key, count)` where the
 * second argument is a bare number, and pipe-separated plural forms. The
 * plural rule here is not vue-i18n's — tests that care about plural selection
 * should assert on the chosen branch explicitly rather than rely on this.
 */
export function translateWith(locale: Locale, key: string, params: Params = {}): string {
  const template = lookup(locale, key)
  const named = params !== null && typeof params === 'object' ? params : {}
  const count = typeof params === 'number' ? params : (named.n ?? named.count)

  const chosen = template.includes('|')
    ? (template.split('|')[Number(count) === 1 ? 0 : 1] ?? template.split('|')[0]).trim()
    : template

  return chosen.replace(/\{(\w+)\}/g, (whole, name: string) => {
    if (name in named) return String(named[name])
    if (count !== undefined && (name === 'count' || name === 'n')) return String(count)
    return whole
  })
}

export const translateHe = (key: string, params?: Params) => translateWith('he', key, params)
export const translateEn = (key: string, params?: Params) => translateWith('en', key, params)
