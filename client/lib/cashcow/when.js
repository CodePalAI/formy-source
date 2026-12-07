/*
 * Short, human times for the activity trail: "היום, 14:05", "אתמול, 09:12",
 * "3 במרץ, 18:40". The merchant reads these in their own timezone.
 */

const DAY = 86_400_000

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

export function shortWhen(value, now = new Date()) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''

  const time = new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false }).format(date)
  const days = Math.round((startOfDay(now) - startOfDay(date)) / DAY)

  if (days === 0) return `היום, ${time}`
  if (days === 1) return `אתמול, ${time}`
  if (days === -1) return `מחר, ${time}`

  const day = new Intl.DateTimeFormat('he-IL', {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  }).format(date)
  return `${day}, ${time}`
}

/** "לפני 5 דקות" for the last few hours, then the short form above. */
export function agoOrWhen(value, now = new Date()) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''

  const minutes = Math.round((now.getTime() - date.getTime()) / 60_000)
  if (minutes >= 0 && minutes < 1) return 'עכשיו'
  if (minutes >= 1 && minutes < 60) return minutes === 1 ? 'לפני דקה' : `לפני ${minutes} דקות`
  if (minutes >= 60 && minutes < 6 * 60) {
    const hours = Math.round(minutes / 60)
    if (hours === 1) return 'לפני שעה'
    if (hours === 2) return 'לפני שעתיים'
    return `לפני ${hours} שעות`
  }
  return shortWhen(date, now)
}
