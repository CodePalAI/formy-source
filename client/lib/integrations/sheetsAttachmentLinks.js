export const SHEETS_ATTACHMENT_MODES = ['formy', 'drive_file', 'drive_folder']

export function sheetsAttachmentMode(data) {
  return data?.attachment_link_mode ?? 'formy'
}

export function sheetsDriveSource(sources, id) {
  if (id == null || id === '') return null
  return (sources || []).find(source => String(source.id) === String(id)) ?? null
}

export function sheetsSourceLabel(source, fallback) {
  return [source.account_label || fallback, source.folder_label, source.folder_path]
    .filter(value => typeof value === 'string' && value.trim())
    .join(' · ')
}

export function sheetsAttachmentStatus(integration) {
  const summary = integration?.sheets_delivery_summary || {}
  if (Number(summary.uncertain) > 0) return 'uncertain'
  if (Number(summary.drive_unavailable) > 0) return 'unavailable'
  if (Number(summary.drive_disabled) > 0) return 'disabled'
  if (Number(summary.drive_waiting) > 0) return 'waiting'
  return null
}
