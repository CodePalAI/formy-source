import { describe, expect, it } from 'vitest'
import {
  sheetsAttachmentMode, sheetsAttachmentStatus, sheetsDriveSource, sheetsSourceLabel,
} from '../../lib/integrations/sheetsAttachmentLinks.js'

describe('Sheets attachment choices', () => {
  it('preserves Formy by default without changing or guessing the saved choice', () => {
    const data = {}
    expect(sheetsAttachmentMode(data)).toBe('formy')
    expect(data).toEqual({})
    expect(sheetsAttachmentMode({ attachment_link_mode: 'drive_folder' })).toBe('drive_folder')
  })

  it('uses exact saved integration identity rather than the first eligible source', () => {
    const sources = [{ id: 1, eligible: true }, { id: 2, eligible: false }]
    expect(sheetsDriveSource(sources, '2')).toBe(sources[1])
    expect(sheetsDriveSource(sources, 99)).toBeNull()
    expect(sheetsDriveSource(sources, null)).toBeNull()
  })

  it('labels configuration context without guessing a response folder', () => {
    expect(sheetsSourceLabel({ account_label: 'owner@example.test', folder_label: 'קבלות', folder_path: '2026' }, 'Missing'))
      .toBe('owner@example.test · קבלות · 2026')
    expect(sheetsSourceLabel({}, 'Missing')).toBe('Missing')
  })

  it('distinguishes waiting, unavailable, disabled and uncertain without hiding stronger evidence', () => {
    expect(sheetsAttachmentStatus({ sheets_delivery_summary: { drive_waiting: 2 } })).toBe('waiting')
    expect(sheetsAttachmentStatus({ sheets_delivery_summary: { drive_disabled: 1 } })).toBe('disabled')
    expect(sheetsAttachmentStatus({ sheets_delivery_summary: { drive_unavailable: 1, drive_waiting: 2 } })).toBe('unavailable')
    expect(sheetsAttachmentStatus({ sheets_delivery_summary: { uncertain: 1, drive_unavailable: 2 } })).toBe('uncertain')
    expect(sheetsAttachmentStatus({ sheets_delivery_summary: { blocked: 2 } })).toBeNull()
  })
})
