/**
 * Builders for the "share this form" links.
 *
 * Pure and dependency-free so they can be unit-tested without mounting a
 * component, and so the encoding rules live in exactly one place — every one of
 * these targets breaks in a different way when a Hebrew title meets a query
 * string.
 */

/**
 * WhatsApp click-to-chat.
 *
 * This is a deep link, not an API call: it opens the *sharer's own* WhatsApp
 * with the text pre-filled and lets them choose the recipient. No provider, no
 * sender number, no template approval and no per-message cost — the same class
 * of thing as the `mailto:` builder below. Formy's outbound WhatsApp
 * (`config/messaging.php`) is a separate concern and is not involved here.
 *
 * `wa.me` is used without a phone number deliberately; adding one would force
 * the sharer into a single conversation instead of their contact picker.
 */
export function buildWhatsAppShareUrl(message) {
  return `https://wa.me/?text=${encodeURIComponent(String(message ?? ''))}`
}

export function buildMailtoShareUrl(subject, body) {
  const params = [
    `subject=${encodeURIComponent(String(subject ?? ''))}`,
    `body=${encodeURIComponent(String(body ?? ''))}`,
  ].join('&')

  return `mailto:?${params}`
}

export function buildLinkedInShareUrl(url) {
  return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(String(url ?? ''))}`
}

export function buildTwitterShareUrl(text, url) {
  const params = [
    `text=${encodeURIComponent(String(text ?? ''))}`,
    `url=${encodeURIComponent(String(url ?? ''))}`,
  ].join('&')

  return `https://twitter.com/intent/tweet?${params}`
}
