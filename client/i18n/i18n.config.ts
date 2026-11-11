// Formy: runtime vue-i18n options. `@nuxtjs/i18n` merges this into the root
// i18n config so we can set behaviour that is not expressible on the module
// options alone (missing-key warnings, custom pluralization, etc.).

const isDev = process.env.NODE_ENV !== 'production'

export default defineI18nConfig(() => ({
  legacy: false,
  // Surface missing-key and fallback-key warnings only in dev so translation
  // gaps show up as console noise while working locally. Production stays
  // silent to avoid leaking internals or flooding logs.
  missingWarn: isDev,
  fallbackWarn: isDev,
  silentFallbackWarn: !isDev,
  silentTranslationWarn: !isDev,
}))
