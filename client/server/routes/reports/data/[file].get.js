// The published aggregates of an original data report, as files a reader can
// download and cite (docs/reports/README.md): /reports/data/<slug>.json is
// the committed dataset exactly as Tomer approved it (its SHA-256 is printed
// on the page), and /reports/data/<slug>.csv the same cells as one tidy table
// (lib/reports/signing-report.js, reportCsv). A slug without a published
// report is a 404, so nothing is served before a report is published.
//
// The files are the page's evidence, not pages of their own: they say
// noindex, and the report page's Dataset names them as its distribution.
import { createHash } from 'node:crypto'
import { appendResponseHeader, createError, getRequestHeader, getRouterParam, handleCacheHeaders, setHeader } from 'h3'
import templateMetaHe from '~/data/forms/templates/meta.he.js'
import { getReport } from '~/data/reports/index.js'
import { reportCsv } from '~/lib/reports/signing-report.js'

const FILE = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.(csv|json)$/

const labelFor = (metric, key) => (metric === 'form_template_types' ? templateMetaHe[key]?.name ?? null : null)

export default defineEventHandler((event) => {
  // The marketing site's files, never a customer's form domain.
  if (getRequestHeader(event, 'user-custom-domain')) {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }
  const match = FILE.exec(String(getRouterParam(event, 'file') || ''))
  const report = match ? getReport(match[1]) : null
  if (!report) {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }

  const format = match[2]
  const slug = report.dataset.slug
  // The JSON is the committed file's own bytes (check-report-dataset.mjs
  // writes it with two-space indentation and a final newline), so its
  // SHA-256 is the one in the registry entry.
  const body = format === 'json'
    ? `${JSON.stringify(report.dataset, null, 2)}\n`
    : `\uFEFF${reportCsv(report.dataset, { labelFor })}`
  const etag = `W/"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`

  setHeader(event, 'Content-Type', format === 'json' ? 'application/json; charset=utf-8' : 'text/csv; charset=utf-8; header=present')
  setHeader(event, 'Content-Disposition', `inline; filename="formy-${slug}.${format}"`)
  setHeader(event, 'X-Robots-Tag', 'noindex, follow')
  setHeader(event, 'Access-Control-Allow-Origin', '*')
  appendResponseHeader(event, 'Vary', 'User-Custom-Domain')
  if (handleCacheHeaders(event, { etag, maxAge: 3600 })) {
    return null
  }
  return body
})
