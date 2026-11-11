/**
 * Formy PDF feature — Nuxt-side i18n loader for server-rendered PDFs.
 *
 * Produces a `t()` translator with the same shape used by the client's
 * `useI18n().t`, backed by the statically imported locale bundles in
 * `pdfLocaleBundles.ts`. Only the dotted keys consumed by `buildPdfHtml`
 * need to resolve; the rest of the bundle is ignored. Keys missing from
 * the requested locale fall back to English so the renderer never throws
 * on a missing key.
 *
 * The bundles are imported rather than read from disk because the
 * production client image ships only the Nitro build output — see the
 * header of `pdfLocaleBundles.ts`.
 */

import { PDF_LOCALE_BUNDLES, type LocaleBundle } from './pdfLocaleBundles'

const FALLBACK_LOCALE = 'en'

const loadLocaleBundle = (locale: string): LocaleBundle => PDF_LOCALE_BUNDLES[locale] ?? {}

const lookup = (bundle: LocaleBundle, dottedKey: string): string | undefined => {
  const segments = dottedKey.split('.')
  let cursor: unknown = bundle
  for (const segment of segments) {
    if (cursor === null || typeof cursor !== 'object') return undefined
    cursor = (cursor as Record<string, unknown>)[segment]
  }
  return typeof cursor === 'string' ? cursor : undefined
}

const interpolate = (template: string, params?: Record<string, unknown>): string => {
  if (!params) return template
  // Match Vue I18n list / named slot syntax: `{name}` (named) — sufficient
  // for the keys consumed in `buildPdfHtml` (e.g. `Page {page} of {total}`).
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = params[name]
    return value === undefined || value === null ? whole : String(value)
  })
}

export const isSupportedLocale = (locale: string): boolean =>
  Object.prototype.hasOwnProperty.call(PDF_LOCALE_BUNDLES, locale)

/**
 * Build a Vue-I18n-compatible `t()` function for the requested locale.
 *
 * Resolution order: requested locale → fallback locale → key itself.
 * The fallback layer ensures that adding a new pdf.* key in `en.json`
 * doesn't require touching every other locale before SSR works.
 */
export const buildPdfTranslator = (locale: string) => {
  const safeLocale = isSupportedLocale(locale) ? locale : FALLBACK_LOCALE
  const primary = loadLocaleBundle(safeLocale)
  const fallback = safeLocale === FALLBACK_LOCALE
    ? primary
    : loadLocaleBundle(FALLBACK_LOCALE)

  return (key: string, params?: Record<string, unknown>): string => {
    const resolved = lookup(primary, key) ?? lookup(fallback, key)
    if (resolved === undefined) return key
    return interpolate(resolved, params)
  }
}
