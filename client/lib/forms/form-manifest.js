/**
 * A public form as a home-screen app.
 *
 * Saving a page to the home screen (iPhone: Share → Add to Home Screen;
 * Android: Chrome ⋮ → Add to Home screen / Install) takes its name, start URL
 * and identity from the page's web app manifest. Every page used to inherit
 * the site-wide `/site.webmanifest`, so an icon saved from a form was called
 * "Formy" and opened the marketing homepage, and Android treated every form as
 * the one already-installed "Formy" app. A form page therefore links its own
 * manifest, served by `server/routes/_manifest/forms/[slug].get.js` and built
 * here, so the icon opens that exact form — including the query string of a
 * personal prefilled link.
 *
 * Pure and dependency-light: the page head, the Nitro route and the unit tests
 * all share it, so the rule for what a saved icon may open lives in one place.
 */
import { resolveFormDirection, resolveFormLanguage } from './form-language.js'

export const FORM_MANIFEST_ROUTE = '/_manifest/forms'

/**
 * unhead keys shared by `app.vue` (site-wide links) and the public form page
 * (per-form links). A form page emits the same key, so its link replaces the
 * site-wide one instead of being added beside it: links have no natural dedupe
 * key, which is why a second `rel="manifest"` would otherwise ship.
 *
 * Named metas need no key: unhead already dedupes them by `name`, and the
 * page's entry wins. Keying them breaks hydration instead, because unhead only
 * renders `data-hid` on links, so the browser cannot match the server's keyed
 * meta and adds a second copy beside it.
 */
export const HOME_SCREEN_HEAD_KEYS = Object.freeze({
  manifest: 'formy-manifest',
  favicon: 'formy-favicon',
  shortcutIcon: 'formy-shortcut-icon',
  appleTouchIcon: 'formy-apple-touch-icon',
})

/**
 * The colour the public form page paints behind the form: the top stop of the
 * light page gradient in css/app.css, and `--color-notion-dark` for dark forms.
 * The status bar and launch screen take it so the app opens seamlessly.
 */
export const FORM_PAGE_BACKGROUND = Object.freeze({
  light: '#f8fbff',
  dark: '#191919',
})

// Launcher labels show roughly a dozen characters before they ellipsize.
export const SHORT_NAME_MAX = 12
export const NAME_MAX = 75
export const START_PATH_MAX = 2048
export const MANIFEST_ICON_MIN = 144
export const MANIFEST_ICON_MAX = 4096

const FALLBACK_NAME = 'Formy'
// A short label cut at a word must not end on a word that leads into the cut
// one: "מסע אל" from "מסע אל חסידות ארץ ישראל" reads as broken.
const DANGLING_WORDS = new Set([
  'אל', 'של', 'על', 'את', 'עם', 'מול', 'לפי', 'בין', 'עד', 'או', 'גם', 'כל', 'ללא', 'בלי', 'אצל', 'לגבי',
  'a', 'an', 'the', 'of', 'to', 'for', 'and', 'or', 'in', 'on', 'at', 'by', 'with', 'from', 'your', 'our',
])
const TRAILING_PUNCTUATION = /[\s\-–—|·•:,]+$/
const SLUG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/
// Response-specific parameters: an icon must not reopen someone's submission
// for editing, nor settle the same bulk-invite seat again.
const RESPONSE_SPECIFIC_PARAMS = ['submission_id', 'invite']
const PARSE_BASE = 'https://formy.invalid'
// eslint-disable-next-line no-control-regex
const UNSAFE_START_CHARS = /[\u0000-\u001f\u007f\\]/
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g
// Embedding, override and isolate controls, plus the implicit marks. A launcher
// label is a single isolated run; these can only reorder or spoof it.
const BIDI_CONTROLS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g
const TITLE_SEPARATORS = /\s+[-–—|·•]\s+|:\s+/

export const FORMY_MANIFEST_ICONS = Object.freeze([
  Object.freeze({ src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }),
  Object.freeze({ src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }),
])

const ICON_TYPES = {
  png: 'image/png',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
}
// What Chrome accepts as an installable app icon (manifest_icon_selector.cc).
const INSTALLABLE_RASTER_TYPES = new Set(['image/png', 'image/webp'])

export function isValidFormSlug(slug) {
  return typeof slug === 'string' && SLUG_PATTERN.test(slug)
}

export function formPath(slug) {
  return `/forms/${encodeURIComponent(String(slug ?? ''))}`
}

/**
 * The page a saved icon opens, or the form's own path when `start` is not one.
 *
 * Accepted: a same-origin path that is exactly this form's page, with any
 * query (prefill values, `auto_submit`). Rejected, falling back to the plain
 * form path: absolute or protocol-relative URLs, backslashes, control
 * characters, other paths (including `..` tricks and sub-routes such as
 * `/show`) and anything implausibly long. The fragment is dropped, and so are
 * the response-specific parameters.
 */
export function sanitizeFormStartPath(start, slug) {
  const base = formPath(slug)
  if (typeof start !== 'string' || !start) return base
  if (start.length > START_PATH_MAX || UNSAFE_START_CHARS.test(start)) return base
  if (!start.startsWith('/') || start.startsWith('//')) return base

  let url
  try {
    url = new URL(start, PARSE_BASE)
  } catch {
    return base
  }
  if (url.origin !== PARSE_BASE || url.pathname !== base) return base

  const params = new URLSearchParams(url.search)
  RESPONSE_SPECIFIC_PARAMS.forEach(param => params.delete(param))
  const query = params.toString()
  const path = query ? `${base}?${query}` : base

  return path.length > START_PATH_MAX ? base : path
}

/**
 * The reported width of a square favicon, when it qualifies as an app icon.
 * Anything else (missing, non-numeric, too small for Chrome's 144px floor,
 * absurdly large) is `null`, which keeps Formy's own icons.
 */
export function parseManifestIconSize(value) {
  const raw = Array.isArray(value) ? value[0] : value
  if (raw === null || raw === undefined || raw === '') return null
  const text = String(raw)
  if (!/^\d{1,5}$/.test(text)) return null
  const size = Number(text)
  return size >= MANIFEST_ICON_MIN && size <= MANIFEST_ICON_MAX ? size : null
}

export function formManifestHref({ slug, fullPath = '', iconSize = null } = {}) {
  const start = sanitizeFormStartPath(String(fullPath || '').split('#')[0], slug)
  const params = new URLSearchParams()
  if (start !== formPath(slug)) params.set('start', start)
  const icon = parseManifestIconSize(iconSize)
  if (icon) params.set('icon', String(icon))
  const query = params.toString()

  return `${FORM_MANIFEST_ROUTE}/${encodeURIComponent(String(slug ?? ''))}${query ? `?${query}` : ''}`
}

function graphemes(text) {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), part => part.segment)
  }
  return Array.from(text)
}

function lengthOf(text) {
  return graphemes(text).length
}

function truncate(text, max) {
  const parts = graphemes(text)
  if (parts.length <= max) return text
  return `${parts.slice(0, max - 1).join('').trimEnd()}…`
}

export function normalizeFormTitle(title) {
  return String(title ?? '')
    .replace(CONTROL_CHARS, ' ')
    .replace(BIDI_CONTROLS, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function formManifestName(form) {
  const title = normalizeFormTitle(form?.title)
  return title ? truncate(title, NAME_MAX) : FALLBACK_NAME
}

/**
 * The label under the icon. A whole title when it fits; otherwise its lead
 * segment ("דוח שטח" from "דוח שטח - ארבל מערכות"), then whole words, and
 * only as a last resort a hard cut with an ellipsis.
 */
export function formShortName(name) {
  const title = normalizeFormTitle(name) || FALLBACK_NAME
  if (lengthOf(title) <= SHORT_NAME_MAX) return title

  const lead = title.split(TITLE_SEPARATORS)[0]?.trim()
  if (lead && lead !== title && lengthOf(lead) >= 2 && lengthOf(lead) <= SHORT_NAME_MAX) return lead

  const kept = []
  for (const word of title.split(' ')) {
    if (lengthOf([...kept, word].join(' ')) > SHORT_NAME_MAX) break
    kept.push(word)
  }
  while (kept.length && DANGLING_WORDS.has(kept.at(-1).replace(TRAILING_PUNCTUATION, '').toLowerCase())) {
    kept.pop()
  }
  const words = kept.join(' ').replace(TRAILING_PUNCTUATION, '')
  if (lengthOf(words) >= 6) return words

  return truncate(title, SHORT_NAME_MAX)
}

export function formColorScheme(form) {
  if (form?.dark_mode === 'dark') return 'dark'
  if (form?.dark_mode === 'auto') return 'auto'
  return 'light'
}

/**
 * The favicon the form page itself uses, under the same gate as the page
 * (`features.seo_meta`), so a manifest never shows an icon the page would not.
 */
export function formCustomFavicon(form) {
  if (!form?.features?.seo_meta) return null
  const raw = form?.seo_meta?.page_favicon
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  // eslint-disable-next-line no-control-regex
  if (!value || value.length > START_PATH_MAX || /[\u0000-\u001f\u007f\s]/.test(value)) return null
  if (value.startsWith('/') && !value.startsWith('//')) return value
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? value : null
  } catch {
    return null
  }
}

export function iconTypeFromUrl(src) {
  let pathname = ''
  try {
    pathname = new URL(src, PARSE_BASE).pathname
  } catch {
    return null
  }
  const extension = pathname.split('/').pop()?.split('.').slice(1).pop()?.toLowerCase()
  return (extension && ICON_TYPES[extension]) || null
}

/**
 * The form's favicon is only offered as the app icon when it will install:
 * an SVG, or a PNG/WebP whose square size the page measured at 144px or more.
 * A smaller or unknown one would win Chrome's icon selection, fail to
 * download at a usable size, and make the form uninstallable — so those keep
 * Formy's icons on Android. iPhone uses the page's apple-touch-icon, which is
 * the favicon either way.
 */
export function formManifestIcons(favicon, { iconSize = null } = {}) {
  if (!favicon) return FORMY_MANIFEST_ICONS.map(icon => ({ ...icon }))

  const type = iconTypeFromUrl(favicon)
  if (type === 'image/svg+xml') {
    return [{ src: favicon, sizes: 'any', type, purpose: 'any' }]
  }
  const size = parseManifestIconSize(iconSize)
  if (size && INSTALLABLE_RASTER_TYPES.has(type)) {
    return [{ src: favicon, sizes: `${size}x${size}`, type, purpose: 'any' }]
  }

  return FORMY_MANIFEST_ICONS.map(icon => ({ ...icon }))
}

/**
 * Everything a manifest needs from a public form, and nothing else — the
 * route keeps these briefly in memory, and a whole form definition is large.
 * Language is resolved here, from the full form, so the manifest agrees with
 * the `lang`/`dir` the page itself renders.
 */
export function formManifestSource(form) {
  return {
    title: formManifestName(form),
    scheme: formColorScheme(form),
    lang: resolveFormLanguage(form),
    dir: resolveFormDirection(form),
    favicon: formCustomFavicon(form),
  }
}

export function buildManifestFromSource(source, { slug, start = null, iconSize = null } = {}) {
  const startUrl = sanitizeFormStartPath(start, slug)
  const name = source?.title || FALLBACK_NAME
  const background = source?.scheme === 'dark' ? FORM_PAGE_BACKGROUND.dark : FORM_PAGE_BACKGROUND.light

  return {
    // The start URL is the identity, so two forms — or two people's prefilled
    // links to one form — install side by side instead of replacing each other.
    id: startUrl,
    name,
    short_name: formShortName(name),
    lang: source?.lang || 'he',
    dir: source?.dir === 'ltr' ? 'ltr' : 'rtl',
    start_url: startUrl,
    scope: formPath(slug),
    display: 'standalone',
    background_color: background,
    theme_color: background,
    icons: formManifestIcons(source?.favicon, { iconSize }),
  }
}

export function buildFormManifest(form, { slug = form?.slug, start = null, iconSize = null } = {}) {
  return buildManifestFromSource(formManifestSource(form), { slug, start, iconSize })
}

/**
 * The head tags a loaded public form page swaps in for the site-wide ones.
 * Theme colour follows the form's own scheme, and an "auto" form keeps one
 * value per colour scheme. The iOS status bar is opaque (`default`/`black`):
 * `black-translucent` would draw the form under the clock and notch, and the
 * public page has no safe-area padding.
 */
export function formHomeScreenHead(form, { slug = form?.slug, fullPath = '', iconSize = null } = {}) {
  const scheme = formColorScheme(form)
  const title = formManifestName(form)
  const favicon = formCustomFavicon(form)

  const link = [
    { key: HOME_SCREEN_HEAD_KEYS.manifest, rel: 'manifest', href: formManifestHref({ slug, fullPath, iconSize }) },
  ]
  if (favicon) {
    // Keyed tags merge into app.vue's, so `type` is always set: leaving it out
    // would keep the site-wide `image/x-icon` on a PNG or SVG favicon.
    link.push(
      { key: HOME_SCREEN_HEAD_KEYS.favicon, rel: 'icon', type: iconTypeFromUrl(favicon) || 'image/x-icon', href: favicon },
      { key: HOME_SCREEN_HEAD_KEYS.appleTouchIcon, rel: 'apple-touch-icon', type: 'image/png', href: favicon },
      { key: HOME_SCREEN_HEAD_KEYS.shortcutIcon, rel: 'shortcut icon', href: favicon },
    )
  }

  const themeColors = scheme === 'auto'
    ? [
        { name: 'theme-color', content: FORM_PAGE_BACKGROUND.light, media: '(prefers-color-scheme: light)' },
        { name: 'theme-color', content: FORM_PAGE_BACKGROUND.dark, media: '(prefers-color-scheme: dark)' },
      ]
    : [{ name: 'theme-color', content: FORM_PAGE_BACKGROUND[scheme] }]

  const meta = [
    { name: 'apple-mobile-web-app-title', content: title },
    { name: 'application-name', content: title },
    { name: 'apple-mobile-web-app-status-bar-style', content: scheme === 'dark' ? 'black' : 'default' },
    ...themeColors,
  ]

  return { link, meta }
}
