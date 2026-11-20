export const PARTNER_LABELS = Object.freeze({
  fireberry: 'Fireberry',
  cashcow: 'CashCow',
  morning: 'Morning',
})

export const PARTNER_STATUS_LABELS = Object.freeze({
  provisional: 'זוהה',
  verified: 'מאומת',
  token_connected: 'מחובר',
  disconnected: 'מנותק',
})

export const PARTNER_FUNNEL_LABELS = Object.freeze({
  first_open: 'פתיחה ראשונה',
  account: 'חשבון מאומת',
  first_send: 'שליחה ראשונה',
  first_completion: 'מענה ראשון',
  first_write_back: 'ערך נוצר',
  token_connected: 'טוקן מחובר',
  paid: 'שולם',
})

export function partnerLabel(partner) {
  return PARTNER_LABELS[partner] || partner || '—'
}

export function partnerStatusLabel(status) {
  return PARTNER_STATUS_LABELS[status] || status || '—'
}

export function partnerBadgeColor(status) {
  if (status === 'verified' || status === 'token_connected') return 'success'
  if (status === 'disconnected') return 'neutral'
  return 'neutral'
}

export function partnerFunnelLabel(step) {
  return PARTNER_FUNNEL_LABELS[step] || step || '—'
}

export function funnelProgressLabel(progress) {
  const completed = Number(progress?.completed ?? 0)
  const total = Number(progress?.total ?? 0)
  return `${completed}/${total}`
}

export function formatPartnerMetric(value, unit = '') {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—'
  return `${new Intl.NumberFormat('he-IL', { maximumFractionDigits: 1 }).format(Number(value))}${unit}`
}
