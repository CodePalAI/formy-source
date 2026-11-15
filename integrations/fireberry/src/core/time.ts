/*
 * Times, in Israel. Formy's API sends ISO instants; Fireberry's SDK sends
 * local Israel time with no zone ("2026-10-18T19:11:00"), which must never be
 * read as UTC.
 */

const TZ = 'Asia/Jerusalem'

export function relativeTime(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return ''
  const then = new Date(iso)
  const seconds = Math.round((now.getTime() - then.getTime()) / 1000)
  if (Number.isNaN(seconds)) return ''
  if (seconds < 45) return 'עכשיו'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return minutes === 1 ? 'לפני דקה' : `לפני ${minutes} דק׳`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return hours === 1 ? 'לפני שעה' : hours === 2 ? 'לפני שעתיים' : `לפני ${hours} שעות`
  const days = Math.round(hours / 24)
  if (days === 1) return 'אתמול'
  if (days < 7) return `לפני ${days} ימים`
  return shortDate(iso)
}

export function shortDate(iso: string | null | undefined): string {
  if (!iso) return ''
  return new Intl.DateTimeFormat('he-IL', { timeZone: TZ, day: 'numeric', month: 'numeric', year: '2-digit' }).format(new Date(iso))
}

/** "1.12": a day in the coming weeks, where the year goes without saying. */
export function dayMonth(iso: string | null | undefined): string {
  if (!iso) return ''
  return new Intl.DateTimeFormat('he-IL', { timeZone: TZ, day: 'numeric', month: 'numeric' }).format(new Date(iso))
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  return new Intl.DateTimeFormat('he-IL', { timeZone: TZ, day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
}

/** A Fireberry local date ("1990-05-04T00:00:00", no zone) as "4.5.1990". */
export function fireberryDate(local: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(local ?? '')
  return match ? `${Number(match[3])}.${Number(match[2])}.${match[1]}` : (local ?? '')
}
