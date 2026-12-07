/**
 * Keeps IP addresses off browser events.
 *
 * The SDK attaches no IP itself (that needs `sendDefaultPii`, which is off),
 * but Sentry's ingestion fills one in anyway: for a `javascript` event without
 * `user.ip_address`, Relay's legacy default copies the address the envelope
 * arrived from. Ours arrive through the `/_e` tunnel, so that address is always
 * our own NAT gateway, recorded on every browser event as if it were the
 * visitor's. Telling Relay `infer_ip: 'never'` turns that off; it is what SDK
 * 10 sends by default without `sendDefaultPii`, backported here. Remove this
 * when the SDK is upgraded.
 *
 * Applied from an event processor, so errors, transactions and replay events
 * all carry it. Sessions need nothing: Relay fills their address only when the
 * SDK sends `{{auto}}`, which it does only with `sendDefaultPii`.
 *
 * @template T
 * @param {T} event
 * @returns {T}
 */
export function withoutIpAddress(event) {
  if (!event || typeof event !== 'object') return event

  if (event.user && typeof event.user === 'object' && 'ip_address' in event.user) {
    const user = { ...event.user }
    delete user.ip_address
    event.user = user
  }

  event.sdk = {
    ...event.sdk,
    settings: { ...event.sdk?.settings, infer_ip: 'never' },
  }

  return event
}
