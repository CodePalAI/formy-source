import { formatDateTime } from '../../utils.js'

// PDFs outlive the browser that prints them, and server-generated copies may
// use UTC. Print the zone as evidence instead of implying the reader's clock.
// Keep values plain: PDF renderers isolate localized stamps with dir="auto".
export function formatPdfTimestamp(value, isRtl, dateStyle = 'short') {
  return formatDateTime(value, isRtl ? 'he-IL' : 'en-GB', { dateStyle, timeStyle: 'long' })
}
