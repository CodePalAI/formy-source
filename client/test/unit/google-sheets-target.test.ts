import { describe, expect, it } from 'vitest'
import {
  googleSheetsUrl, googleSpreadsheetIdFromUrl, isGoogleSheetsSetupPending, googleSheetsColumnState, isGoogleSheetsMigrationPending,
} from '../../lib/integrations/googleSheets.js'

describe('Google Sheets destination links', () => {
  it.each([
    'https://docs.google.com/spreadsheets/d/exact-file_123/edit?usp=sharing#gid=7',
    ' https://docs.google.com/spreadsheets/d/exact-file_123/ ',
    'https://docs.google.com/spreadsheets/u/0/d/exact-file_123/edit',
  ])('extracts exact file identity without treating the tab as a destination: %s', url => {
    expect(googleSpreadsheetIdFromUrl(url)).toBe('exact-file_123')
  })

  it.each([
    null, '', 'exact-file_123', 'javascript:alert(1)',
    'http://docs.google.com/spreadsheets/d/file/edit',
    'https://docs.google.com.evil.test/spreadsheets/d/file/edit',
    'https://docs.google.com@evil.test/spreadsheets/d/file/edit',
    'https://user:secret@docs.google.com/spreadsheets/d/file/edit',
    'https://docs.google.com:444/spreadsheets/d/file/edit',
    'https://docs.google.com/document/d/file/edit',
    'https://docs.google.com/spreadsheets/d/file%2Fother/edit',
    'https://docs.google.com/spreadsheets/d/e/published-file/pubhtml',
  ])('rejects unsupported file links: %s', url => {
    expect(googleSpreadsheetIdFromUrl(url)).toBeNull()
  })

  it('opens the selected tab, including gid zero, rather than an old URL fragment', () => {
    const data = { spreadsheet_id: 'file-id', url: 'https://docs.google.com/spreadsheets/d/file-id/edit#gid=old', sheet_id: 7 }
    expect(googleSheetsUrl(data)).toBe('https://docs.google.com/spreadsheets/d/file-id/edit#gid=7')
    expect(googleSheetsUrl({ ...data, sheet_id: 0 })).toBe('https://docs.google.com/spreadsheets/d/file-id/edit#gid=0')
  })

  it('keeps an unprovisioned existing destination pending despite its non-empty settings', () => {
    expect(googleSheetsUrl({ mode: 'existing', spreadsheet_id: 'file-id' })).toBeNull()
    expect(isGoogleSheetsSetupPending({ mode: 'existing', spreadsheet_id: 'file-id', row_mode: 'items' })).toBe(true)
    expect(isGoogleSheetsSetupPending({ setup_status: 'pending', url: 'https://docs.google.com/file' })).toBe(true)
  })

  it.each([
    'javascript:alert(1)', 'http://docs.google.com/spreadsheets/d/file/edit',
    'https://not-google.test/spreadsheets/d/file/edit', 'https://docs.google.com.evil.test/spreadsheets/d/file/edit',
    'https://docs.google.com/document/d/file/edit', '',
  ])('rejects unsafe or unrelated saved destinations: %s', (url) => {
    expect(googleSheetsUrl({ url, sheet_id: 0 })).toBeNull()
  })

  it('accepts string gid zero but never coerces an invalid tab type into zero', () => {
    const base = { spreadsheet_id: 'file', url: 'https://docs.google.com/spreadsheets/d/file/edit' }
    expect(googleSheetsUrl({ ...base, sheet_id: '0' })).toBe(`${base.url}#gid=0`)
    for (const sheet_id of [null, undefined, '', false, [], {}, -1, 0.5, 2147483648]) {
      expect(googleSheetsUrl({ ...base, sheet_id })).toBe(base.url)
    }
  })

  it('stops polling after confirmed readiness or a visible setup failure', () => {
    expect(isGoogleSheetsSetupPending({ setup_status: 'ready', spreadsheet_id: 'file', columns: [] })).toBe(false)
    expect(isGoogleSheetsSetupPending({ setup_status: 'failed', setup_error: 'Access denied' })).toBe(false)
    expect(isGoogleSheetsSetupPending({ spreadsheet_id: 'file', columns: [] })).toBe(false)
    expect(isGoogleSheetsSetupPending({ url: 'https://docs.google.com/file' })).toBe(true)
    expect(isGoogleSheetsSetupPending({ setup_status: 'ready', spreadsheet_id: 'file' })).toBe(true)
  })

  describe('tracking-column state', () => {
    it('keeps hidden distinct from physically removed, including stale visibility preferences', () => {
      expect(googleSheetsColumnState({})).toBe('shown')
      expect(googleSheetsColumnState({ show_technical_columns: false })).toBe('hidden')
      expect(googleSheetsColumnState({ technical_columns_removed: true, show_technical_columns: true })).toBe('removed')
    })

    it('does not present an unverified removal as completed', () => {
      for (const column_migration_state of ['preflight', 'prepared', 'sending', 'deferred', 'uncertain', 'review']) {
        expect(isGoogleSheetsMigrationPending({ column_migration_state })).toBe(true)
      }
      expect(isGoogleSheetsMigrationPending({ column_migration_state: 'completed' })).toBe(false)
    })
  })
})
