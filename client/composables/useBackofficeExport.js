import { computed, ref } from 'vue'

/**
 * CSV export of the current, fully-filtered list.
 *
 * Exporting only the visible page is the usual half-measure and it is useless
 * for the questions operators actually ask ("every unverified signup this
 * month"). So this walks the same endpoint the table is already bound to, with
 * the same filters, at the maximum page size, and stitches the pages together.
 *
 * Deliberate constraints:
 *
 *  - A hard row cap. An unbounded export against a growing table is an
 *    accidental self-DoS; hitting the cap produces a complete, truncated file
 *    plus an explicit warning rather than a hung tab.
 *  - Requests are sequential, not parallel. The point is a background chore
 *    that does not degrade the API for everyone else on it.
 *  - Cancellable, because the operator who started a 40-page export usually
 *    realises they wanted a narrower filter about two pages in.
 */

export const EXPORT_PAGE_SIZE = 100
export const EXPORT_ROW_CAP = 10000

/**
 * Neutralise CSV/DDE injection: a cell that starts with a formula sigil is
 * executed by Excel and Sheets on open. Prefixing with an apostrophe is the
 * standard mitigation and is stripped by the spreadsheet on display.
 */
export function escapeCsvCell(value) {
  if (value === null || value === undefined) return ''

  let text = typeof value === 'object' ? JSON.stringify(value) : String(value)

  // Strip control characters that would corrupt the row structure.
  text = text.replace(/[\r\n]+/g, ' ').replace(/\t/g, ' ')

  if (/^[=+\-@]/.test(text)) {
    text = `'${text}`
  }

  if (text.includes('"') || text.includes(',') || text.includes(';')) {
    return `"${text.replace(/"/g, '""')}"`
  }

  return text
}

export function toCsv(columns, rows) {
  const header = columns.map((column) => escapeCsvCell(column.label)).join(',')
  const body = rows.map((row) => columns
    .map((column) => escapeCsvCell(column.value(row)))
    .join(','))

  return [header, ...body].join('\r\n')
}

export function useBackofficeExport(options = {}) {
  const { fetchPage, columns, filename = 'export', onWarn } = options

  const isExporting = ref(false)
  const fetchedRows = ref(0)
  const totalRows = ref(0)
  let cancelled = false

  const progress = computed(() => {
    if (!totalRows.value) return 0
    return Math.min(100, Math.round((fetchedRows.value / totalRows.value) * 100))
  })

  function cancel() {
    cancelled = true
  }

  async function run(params = {}) {
    if (isExporting.value) return

    isExporting.value = true
    cancelled = false
    fetchedRows.value = 0
    totalRows.value = 0

    const rows = []
    let page = 1
    let lastPage = 1
    let truncated = false

    try {
      do {
        const response = await fetchPage({
          ...params,
          page,
          per_page: EXPORT_PAGE_SIZE,
        })

        if (cancelled) return null

        const batch = response?.data || []
        const meta = response?.meta || {}

        lastPage = Number(meta.last_page) || 1
        totalRows.value = Math.min(Number(meta.total) || batch.length, EXPORT_ROW_CAP)

        for (const row of batch) {
          if (rows.length >= EXPORT_ROW_CAP) {
            truncated = true
            break
          }
          rows.push(row)
        }

        fetchedRows.value = rows.length

        if (truncated || !batch.length) break
        page += 1
      } while (page <= lastPage)

      if (cancelled) return null

      const csv = toCsv(columns(), rows)
      downloadCsv(csv, `${filename}-${exportTimestamp()}.csv`)

      if (truncated) {
        onWarn?.(EXPORT_ROW_CAP)
      }

      return { rows: rows.length, truncated }
    } finally {
      isExporting.value = false
    }
  }

  return { run, cancel, isExporting, progress, fetchedRows, totalRows }
}

export function exportTimestamp() {
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
}

/**
 * Exported so a partial export — the rows an operator ticked by hand — writes
 * exactly the same file as the full one, BOM and all.
 */
export function downloadCsv(csv, filename) {
  if (!import.meta.client) return

  // The BOM is what makes Excel read the file as UTF-8; without it Hebrew
  // columns open as mojibake, which is most of this product's data.
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
