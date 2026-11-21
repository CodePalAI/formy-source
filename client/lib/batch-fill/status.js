/**
 * "Who has not had a response since…": each row's last response from batch
 * fill, read against a date in Israel.
 *
 * The product's calendar is Israel's (the server's PrefillLinkValue::TIMEZONE),
 * so "since the 1st" means midnight on the 1st in Jerusalem, wherever the
 * browser happens to be and whichever side of a daylight-saving change the
 * date falls on.
 */
export const TIMEZONE = 'Asia/Jerusalem'

/** The calendar date in Israel at an instant, as YYYY-MM-DD. */
export function israelDate(instant = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant)
  const get = type => parts.find(part => part.type === type)?.value
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** The first day of the month it currently is in Israel, as YYYY-MM-DD. */
export function israelMonthStart(instant = new Date()) {
  return `${israelDate(instant).slice(0, 8)}01`
}

/**
 * Whether a row has had no response from batch fill since a date (an Israeli
 * calendar day). A row that never had one has not had one since.
 *
 * Compared on Israeli calendar dates, not instants: a response at 00:30 on the
 * 1st in Jerusalem is 22:30 on the 31st in UTC, and belongs to the new month.
 *
 * @param {{ last?: { created_at?: string }|null }} row
 * @param {string} since YYYY-MM-DD
 */
export function lacksResponseSince(row, since) {
  const created = row?.last?.created_at
  if (!created || !since) return true
  const instant = new Date(created)
  if (Number.isNaN(instant.getTime())) return true
  return israelDate(instant) < since
}

/**
 * The status cell's words for a row's last response: its date in Israel and
 * its running number.
 *
 * @returns {{ date: string, number: string|null }|null}
 */
export function lastResponseLabel(row, locale = 'he') {
  const created = row?.last?.created_at
  if (!created) return null
  const date = new Intl.DateTimeFormat(locale === 'he' ? 'he-IL' : 'en-GB', {
    timeZone: TIMEZONE,
    day: 'numeric',
    month: 'numeric',
    year: '2-digit',
  }).format(new Date(created))
  return { date, number: row.last.number ?? null }
}
