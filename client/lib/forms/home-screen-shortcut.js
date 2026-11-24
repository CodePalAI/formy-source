/**
 * The share page's "quick access from the phone" section: which phone the
 * person reading it holds, so the matching instructions open first and a
 * phone gets an "open the form" button instead of a QR code to scan.
 */
export const HOME_SCREEN_PLATFORMS = Object.freeze(['ios', 'android'])

/**
 * `'ios'`, `'android'`, or `null` for anything else (a computer, or a phone
 * we cannot tell). iPadOS reports itself as a Mac, so a touch-screen "Mac" is
 * an iPad, which saves to its home screen the iPhone way.
 */
export function detectPhonePlatform({ userAgent = '', maxTouchPoints = 0 } = {}) {
  const ua = String(userAgent || '')
  if (/android/i.test(ua)) return 'android'
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios'
  if (/macintosh/i.test(ua) && Number(maxTouchPoints) > 1) return 'ios'
  return null
}
