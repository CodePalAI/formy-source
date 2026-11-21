/**
 * Pure helpers for the WhatsApp welcome admin screen: labels, colors and the
 * sentence a rule sends. Kept out of the components so the rules can be read
 * and tested without mounting anything.
 */
import { WHATSAPP_WELCOME_TEMPLATE } from '../messaging/whatsapp-welcome.js'

export const WELCOME_INTENTS = ['default', 'invited', 'template', 'signing', 'plan', 'ai', 'general']

/** Intents an admin can add a rule for; the default rule exists once and is seeded. */
export const RULE_INTENTS = WELCOME_INTENTS.filter((intent) => intent !== 'default')

export const SEND_STATUSES = ['pending', 'sending', 'sent', 'failed', 'skipped']

export const TOPIC_MAX = 120

/** WhatsApp's limit for a video header. */
export const VIDEO_MAX_BYTES = 16 * 1024 * 1024

/** Above this a tutorial still sends, but it is longer than a welcome should be. */
export const VIDEO_LONG_SECONDS = 60

const STATUS_COLORS = {
  pending: 'neutral',
  sending: 'info',
  sent: 'success',
  failed: 'error',
  skipped: 'warning',
}

const DELIVERY_COLORS = {
  accepted: 'neutral',
  sent: 'neutral',
  delivered: 'success',
  read: 'success',
  failed: 'error',
  unknown: 'warning',
}

export function sendStatusColor(status) {
  return STATUS_COLORS[status] || 'neutral'
}

export function deliveryStatusColor(status) {
  return DELIVERY_COLORS[status] || 'neutral'
}

/**
 * Which state a log row shows first. A sent welcome is described by what
 * Meta reported about it (delivered, read, failed) once Meta has said so.
 */
export function rowState(row) {
  const delivery = row?.delivery?.status
  if (row?.status === 'sent' && ['delivered', 'read', 'failed'].includes(delivery)) {
    return { kind: 'delivery', value: delivery, color: deliveryStatusColor(delivery) }
  }

  return { kind: 'status', value: row?.status || 'pending', color: sendStatusColor(row?.status) }
}

/**
 * The SMS fallback of a welcome whose number was not on WhatsApp, or null for
 * a welcome that never needed one. Shown beside the WhatsApp state, which
 * stays the record of what WhatsApp did.
 */
export function smsState(sms) {
  if (!sms?.status) return null

  return { value: sms.status, reason: sms.reason || null, color: sendStatusColor(sms.status) }
}

/** The body line a rule's topic completes, exactly as the approved template words it. */
export function welcomeSentence(topic) {
  const text = String(topic || '').trim()

  return WHATSAPP_WELCOME_TEMPLATE.body(text || '…')
}

/** Problems with a topic before the server is asked; null when it can be sent. */
export function topicProblem(topic) {
  const text = String(topic || '')
  if (!text.trim()) return 'required'
  if (text.length > TOPIC_MAX) return 'too_long'
  if (/[\r\n\t]/.test(text)) return 'line_break'
  if (/ {4,}/.test(text)) return 'spaces'

  return null
}

/** The continue link the button opens, with an example template filled in. */
export function continuePreview(path, templateSlug = null) {
  const route = String(path || '').trim().replace(/^\/+/, '')
  const filled = route.replace(/\{template\}/g, templateSlug || 'example-template')

  return `https://formy.co.il/${filled}`
}

export function formatBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return null
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function formatDuration(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null
  const whole = Math.round(seconds)
  const minutes = Math.floor(whole / 60)

  return `${minutes}:${String(whole % 60).padStart(2, '0')}`
}

/** The wa.me link support can open for an account's number. */
export function whatsappLink(e164) {
  const digits = String(e164 || '').replace(/\D/g, '')

  return digits ? `https://wa.me/${digits}` : null
}

/** Allowed countries as typed in the settings form: "il, us" → ["IL", "US"]. */
export function parseCountries(text) {
  return [...new Set(String(text || '')
    .split(/[\s,]+/)
    .map((code) => code.trim().toUpperCase())
    .filter((code) => /^[A-Z]{2}$/.test(code)))]
}
