/**
 * Embedded ("in-app") browser detection for the sign-in surfaces.
 *
 * Formy buys Meta ads, so a large share of sign-ups arrive inside the Facebook
 * or Instagram app's own browser. Google refuses OAuth in an embedded webview
 * (`403 disallowed_useragent`), which turns the most-used sign-up button into a
 * dead end exactly where the paid traffic lands. The auth pages use this module
 * to lead with the methods that do work there, to offer a way out to a real
 * browser for Google, and to run OAuth as a full-page redirect rather than a
 * popup, which webviews either refuse or open without an opener.
 *
 * Detection is by user agent only. It is deliberately narrow: a false positive
 * hides nothing (Google stays on the page, one tap further away), while a false
 * negative is today's behaviour.
 */

// Meta's apps. FBAN/FBAV are Facebook on iOS, FB_IAB/FB4A Facebook on Android,
// FBIOS/FBSS older iOS builds; Instagram and Messenger tag themselves.
const META = /FBAN|FBAV|FB_IAB|FB4A|FBIOS|FBSS|Instagram|Messenger/i

// Other apps that open links in their own webview.
const OTHER_APPS = /BytedanceWebview|musical_ly|TikTok|LinkedInApp|Snapchat|Pinterest|Line\/|KAKAOTALK|MicroMessenger/i

// A generic Android WebView marks itself with `; wv)`. Chrome Custom Tabs do not.
const ANDROID_WEBVIEW = /; wv\)/

// On iOS, WKWebView-based app browsers drop the `Safari/` token that Safari,
// SFSafariViewController, Chrome (CriOS) and Firefox (FxiOS) all carry.
const IOS_DEVICE = /iPhone|iPad|iPod/
const SAFARI_TOKEN = /Safari\//

const APP_NAMES = [
  ['instagram', /Instagram/i],
  ['messenger', /Messenger/i],
  ['facebook', /FBAN|FBAV|FB_IAB|FB4A|FBIOS|FBSS/i],
  ['tiktok', /BytedanceWebview|musical_ly|TikTok/i],
  ['linkedin', /LinkedInApp/i],
  ['snapchat', /Snapchat/i],
  ['pinterest', /Pinterest/i],
  ['line', /Line\//],
]

/** The apps' own names, shown as written in any language. */
export const IN_APP_BROWSER_NAMES = Object.freeze({
  facebook: 'Facebook',
  instagram: 'Instagram',
  messenger: 'Messenger',
  tiktok: 'TikTok',
  linkedin: 'LinkedIn',
  snapchat: 'Snapchat',
  pinterest: 'Pinterest',
  line: 'LINE',
})

/**
 * @param {string} [userAgent]
 * @returns {{ embedded: boolean, family: 'meta'|'other'|null, app: string|null, platform: 'ios'|'android'|'other' }}
 */
export function detectInAppBrowser(userAgent = '') {
  const ua = typeof userAgent === 'string' ? userAgent : ''
  const platform = /Android/i.test(ua) ? 'android' : IOS_DEVICE.test(ua) ? 'ios' : 'other'

  let family = null
  if (META.test(ua)) {
    family = 'meta'
  } else if (
    OTHER_APPS.test(ua)
    || ANDROID_WEBVIEW.test(ua)
    || (IOS_DEVICE.test(ua) && !SAFARI_TOKEN.test(ua))
  ) {
    family = 'other'
  }

  const app = family ? (APP_NAMES.find(([, pattern]) => pattern.test(ua))?.[0] ?? null) : null

  return { embedded: family !== null, family, app, platform }
}

/**
 * The order to offer providers in. In a webview the methods that work there
 * lead; Google moves last because it can only continue in a real browser.
 * Inside Meta's apps Facebook leads, since the visitor is already signed in.
 *
 * @param {string[]} providers configured providers, in their default order
 * @param {{ family: string|null }} browser result of detectInAppBrowser()
 */
export function orderProvidersFor(providers, browser) {
  const list = Array.isArray(providers) ? [...providers] : []
  if (!browser?.family) return list

  const lead = browser.family === 'meta' ? ['facebook', 'apple'] : ['apple', 'facebook']
  const rank = (name) => {
    if (name === 'google') return 100
    const index = lead.indexOf(name)
    return index === -1 ? 50 : index
  }

  return list
    .map((name, index) => ({ name, index }))
    .sort((a, b) => rank(a.name) - rank(b.name) || a.index - b.index)
    .map(({ name }) => name)
}

/**
 * A link that asks Android to open `href` in the default browser instead of
 * the webview. Meta's Android browsers hand `intent:` links to the system.
 * iOS has no reliable equivalent, so it returns null there and the page offers
 * to copy the link instead.
 *
 * @param {string} href absolute http(s) URL of the current page
 * @param {'ios'|'android'|'other'} platform
 * @returns {string|null}
 */
export function externalBrowserHref(href, platform) {
  if (platform !== 'android' || typeof href !== 'string') return null

  let url
  try {
    url = new URL(href)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null

  const scheme = url.protocol.slice(0, -1)
  const target = `${url.host}${url.pathname}${url.search}${url.hash}`

  return `intent://${target}#Intent;scheme=${scheme};action=android.intent.action.VIEW;S.browser_fallback_url=${encodeURIComponent(url.href)};end`
}

/**
 * Inline <head> script that marks `<html data-iab="meta|other">` before the
 * first paint, so the provider buttons are already in their webview order when
 * the server-rendered page appears. Without it they would render in the
 * default order and jump once the app hydrated, under the visitor's thumb.
 * It is user-agent agnostic text, so the cached HTML stays identical for all.
 */
export const IN_APP_BROWSER_BOOT_SCRIPT = `(function(){try{var u=navigator.userAgent||'';var f=${META}.test(u)?'meta':(${OTHER_APPS}.test(u)||${ANDROID_WEBVIEW}.test(u)||(${IOS_DEVICE}.test(u)&&!${SAFARI_TOKEN}.test(u)))?'other':'';if(f){document.documentElement.setAttribute('data-iab',f)}}catch(e){}})()`
