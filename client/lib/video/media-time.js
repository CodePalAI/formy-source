// Time helpers shared by the how-to videos (data/seo/how-to-videos.js) and the
// template tutorials (lib/templates/template-video-data.js). Both data sets
// use the same timeline keys (duration, chapters[].start, cues), so durations,
// key moments and deep links read the same on every page.

// ISO 8601 duration for structured data, e.g. 41.4 -> PT41S, 75 -> PT1M15S.
export function isoDuration(seconds) {
  const total = Math.round(seconds)
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  return `PT${minutes ? `${minutes}M` : ''}${rest || !minutes ? `${rest}S` : ''}`
}

// Clock text for people, e.g. 41.4 -> 0:41.
export function clockTime(seconds) {
  const total = Math.floor(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

// Spoken-length text for screen readers and cards, e.g. 41.4 -> "41 שניות".
export function durationLabel(seconds) {
  const total = Math.round(seconds)
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  if (!minutes) return `${rest} שניות`
  const minuteText = minutes === 1 ? 'דקה' : `${minutes} דקות`
  return rest ? `${minuteText} ו-${rest} שניות` : minuteText
}

// Chapter end times, for Clip structured data: a chapter ends where the next
// one starts, and the last one at the end of the video.
export function chapterSpans(video) {
  return video.chapters.map((chapter, index) => ({
    ...chapter,
    end: index + 1 < video.chapters.length ? video.chapters[index + 1].start : video.duration,
  }))
}

// Google needs a clip of at least 30 seconds before it shows key moments.
export const MIN_CLIP_SECONDS = 30

// The `?t=` deep link that Clip and SeekToAction URLs point at: whole or
// decimal seconds, optionally with a trailing "s". Anything else, or a time
// past the end of the video, is ignored rather than guessed.
export function parseSeekSeconds(value, duration = Infinity) {
  const raw = Array.isArray(value) ? value[0] : value
  if (typeof raw !== 'string' && typeof raw !== 'number') return null
  const match = /^\s*(\d{1,6}(?:\.\d+)?)s?\s*$/.exec(String(raw))
  if (!match) return null
  const seconds = Number(match[1])
  if (!Number.isFinite(seconds) || seconds >= duration) return null
  return seconds
}

const ISRAEL_TIME_ZONE = 'Asia/Jerusalem'

function pad(value) {
  return String(value).padStart(2, '0')
}

function lastSundayOf(year, monthIndex) {
  const last = new Date(Date.UTC(year, monthIndex + 1, 0))
  return last.getUTCDate() - last.getUTCDay()
}

// Israel's daylight-saving rule since 2013: summer time (UTC+3) from 02:00 on
// the Friday before the last Sunday of March until 02:00 on the last Sunday of
// October. Both switches happen after midnight, so midnight on a switch day
// still has the previous offset. Used only when the runtime has no time-zone
// data.
export function israelOffsetByRule(year, month, day) {
  const date = Date.UTC(year, month - 1, day)
  const summerStarts = Date.UTC(year, 2, lastSundayOf(year, 2) - 2)
  const summerEnds = Date.UTC(year, 9, lastSundayOf(year, 9))
  return date > summerStarts && date <= summerEnds ? '+03:00' : '+02:00'
}

function israelOffsetFromTimeZoneData(year, month, day) {
  // Two hours before midnight UTC is local midnight in winter and 01:00 in
  // summer, and both switches happen later on the switch day, so this instant
  // carries the offset in force at the start of the local day.
  const instant = new Date(Date.UTC(year, month - 1, day) - 2 * 60 * 60 * 1000)
  const part = new Intl.DateTimeFormat('en-US', {
    timeZone: ISRAEL_TIME_ZONE,
    timeZoneName: 'longOffset',
  }).formatToParts(instant).find((entry) => entry.type === 'timeZoneName')
  const match = /^GMT([+-])(\d{2}):(\d{2})$/.exec(part?.value || '')
  return match ? `${match[1]}${match[2]}:${match[3]}` : null
}

// A calendar date in Israel (YYYY-MM-DD) as the start of that day with the
// offset Israel used on it: +02:00 in winter, +03:00 in summer. Google asks
// for a time zone in uploadDate rather than guessing one. The result does not
// depend on the time zone of the process that renders it.
export function israelMidnightIso(date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''))
  if (!match) return null
  const [year, month, day] = match.slice(1).map(Number)
  const check = new Date(Date.UTC(year, month - 1, day))
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null
  }
  let offset = null
  try {
    offset = israelOffsetFromTimeZoneData(year, month, day)
  }
  catch {
    offset = null
  }
  return `${year}-${pad(month)}-${pad(day)}T00:00:00${offset || israelOffsetByRule(year, month, day)}`
}

// The calendar day in Israel (YYYY-MM-DD) on which an instant fell, given as
// an ISO 8601 timestamp with a zone: '2026-10-13T22:30:00Z' -> '2026-10-14'.
// Null for anything else. Like israelMidnightIso, the answer does not depend
// on the time zone of the process that computes it.
export function israelCalendarDay(timestamp) {
  const text = String(timestamp || '')
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(text)) return null
  const instant = Date.parse(text)
  if (Number.isNaN(instant)) return null
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone: ISRAEL_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(instant)).map(({ type, value }) => [type, value]))
    if (/^\d{4}$/.test(parts.year) && /^\d{2}$/.test(parts.month) && /^\d{2}$/.test(parts.day)) {
      return `${parts.year}-${parts.month}-${parts.day}`
    }
  }
  catch {
    // No time-zone data in this runtime: the rule below.
  }
  // The offset by rule on the UTC day, off only in the hours around a switch.
  const utc = new Date(instant)
  const hours = israelOffsetByRule(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate()) === '+03:00' ? 3 : 2
  const local = new Date(instant + hours * 60 * 60 * 1000)
  return `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}`
}
