export function googleSpreadsheetIdFromUrl(value) {
  if (typeof value !== 'string') return null
  let url
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com'
    || url.username || url.password || url.port) return null
  if (/^\/spreadsheets\/(?:u\/\d+\/)?d\/e\//.test(url.pathname)) return null

  return url.pathname.match(/^\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)(?:\/|$)/)?.[1] || null
}

export function googleSheetsUrl(data) {
  if (typeof data?.url !== 'string' || !data.url.trim()) return null
  let saved
  try {
    saved = new URL(data.url)
  } catch {
    return null
  }
  if (saved.protocol !== 'https:' || saved.hostname !== 'docs.google.com'
    || !/^\/spreadsheets\/d\/[A-Za-z0-9_-]+(?:\/|$)/.test(saved.pathname)) return null

  const id = typeof data.spreadsheet_id === 'string' && /^[A-Za-z0-9_-]+$/.test(data.spreadsheet_id)
    ? data.spreadsheet_id : saved.pathname.split('/')[3]
  const url = `https://docs.google.com/spreadsheets/d/${id}/edit`
  const sheetId = data.sheet_id

  return (typeof sheetId === 'number' || (typeof sheetId === 'string' && /^\d+$/.test(sheetId)))
    && Number.isSafeInteger(Number(sheetId)) && Number(sheetId) >= 0 && Number(sheetId) <= 2147483647
    ? `${url}#gid=${Number(sheetId)}`
    : url
}

export function googleSheetsColumnState(data) {
  if (data?.technical_columns_removed === true) return 'removed'
  return data?.show_technical_columns === false ? 'hidden' : 'shown'
}

export function isGoogleSheetsMigrationPending(data) {
  return ['preflight', 'prepared', 'sending', 'deferred', 'uncertain', 'review'].includes(data?.column_migration_state)
}

export function isGoogleSheetsSetupPending(data) {
  if (data?.setup_status === 'failed') return false
  if (data?.setup_status && data.setup_status !== 'ready') return true
  return !data?.spreadsheet_id || !Object.hasOwn(data, 'columns')
}
