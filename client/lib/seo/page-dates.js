/**
 * The visible "updated" date of a page and the dateModified its structured
 * data carries, from one source so the two never disagree with each other or
 * with the sitemap. For data-driven URLs (/solutions/{slug},
 * /integrations/{slug}) that source is the per-URL date the sitemap's lastmod
 * generator writes from git history (client/scripts/generate-sitemap-lastmod.mjs):
 * the commit where that URL's own text last changed, never a deploy time.
 * A URL with no generated date shows none; a date is never invented.
 */

// Generated before builds and tests; optional in a fresh development checkout.
const generated = Object.values(import.meta.glob('../../data/seo/lastmod.generated.json', {
  eager: true,
  import: 'default',
}))[0] || {}

const ISRAEL_TIME_ZONE = 'Asia/Jerusalem'

const israelDayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: ISRAEL_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const hebrewDayFormat = new Intl.DateTimeFormat('he-IL', {
  timeZone: ISRAEL_TIME_ZONE,
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

function parse(value) {
  if (typeof value !== 'string' || !value) return null
  // A bare day is a day in Israel, not midnight UTC.
  const parsed = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00Z` : value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

/** 'YYYY-MM-DD' of the day in Israel, or null. */
export function israelDay(value) {
  const parsed = parse(value)
  return parsed ? israelDayFormat.format(parsed) : null
}

/** "15 בנובמבר 2026", the day in Israel, or null. */
export function hebrewDayLabel(value) {
  const parsed = parse(value)
  return parsed ? hebrewDayFormat.format(parsed) : null
}

/** The sitemap's own date for a data-driven URL, as 'YYYY-MM-DD', or null. */
export function sitemapEntryDay(path, map = generated) {
  return israelDay(map?.entries?.[path] ?? null)
}

/** The sitemap's own date for a static marketing page, as 'YYYY-MM-DD', or null. */
export function sitemapPageDay(path, map = generated) {
  return israelDay(map?.pages?.[path] ?? null)
}
