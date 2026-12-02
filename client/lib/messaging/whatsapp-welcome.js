/**
 * The WhatsApp welcome exactly as Meta delivers it: the `formy_account_welcome`
 * template (docs/configuration/direct-meta-whatsapp-onboarding.mdx, section 9).
 * The client's one copy of its wording: the phone step's preview and the admin
 * console's preview both draw from it, so it stays Hebrew in every locale and
 * lives here rather than in i18n. When the template changes, change this.
 */
export const WHATSAPP_WELCOME_TEMPLATE = Object.freeze({
  sender: 'Formy',
  greeting: (firstName) => `שלום ${firstName}, ברוכים הבאים ל-Formy 👋`,
  body: (topic) => `החשבון שלכם מוכן. צירפנו סרטון הדרכה קצר שמראה איך ${topic}.`,
  closing: 'כשתרצו להמשיך, הכפתור למטה פותח את Formy בדיוק במקום הנכון.',
  footer: 'להפסקת ההודעות השיבו "הסר"',
  buttons: Object.freeze(['להמשיך ב-Formy', 'כל סרטוני ההדרכה']),
})

// The server's own fallback when a name has no usable first word.
export const WHATSAPP_WELCOME_FALLBACK_NAME = 'לכם'

const META_WELCOME_ERROR_KEYS = Object.freeze({
  // Meta: the named template does not exist in the requested language, which
  // also covers a template that is still pending rather than approved.
  132001: 'template_unavailable',
})

export function whatsappWelcomeFailureReason(errorCode, fallbackReason = 'rejected') {
  const known = META_WELCOME_ERROR_KEYS[String(errorCode ?? '')]
  return known || fallbackReason || 'rejected'
}

/**
 * @param {{ first_name?: string, topic?: string, poster_url?: string|null }|null} preview
 *   `whatsapp_welcome_preview` from GET /user; non-null only when the welcome
 *   will really be sent.
 * @returns {{ lines: string[], footer: string, buttons: readonly string[], posterUrl: string|null }|null}
 */
export function whatsappWelcomeMessage(preview) {
  if (!preview || typeof preview !== 'object') return null
  const topic = typeof preview.topic === 'string' ? preview.topic.trim() : ''
  if (!topic) return null
  const firstName = typeof preview.first_name === 'string' && preview.first_name.trim()
    ? preview.first_name.trim()
    : WHATSAPP_WELCOME_FALLBACK_NAME
  const posterUrl = typeof preview.poster_url === 'string' && /^(https:\/\/|\/)/.test(preview.poster_url)
    ? preview.poster_url
    : null

  return {
    lines: [
      WHATSAPP_WELCOME_TEMPLATE.greeting(firstName),
      WHATSAPP_WELCOME_TEMPLATE.body(topic),
      WHATSAPP_WELCOME_TEMPLATE.closing,
    ],
    footer: WHATSAPP_WELCOME_TEMPLATE.footer,
    buttons: WHATSAPP_WELCOME_TEMPLATE.buttons,
    posterUrl,
  }
}
