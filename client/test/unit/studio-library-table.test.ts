import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The library table shows a form's version and file type in their own columns
 * on a wide screen, and inside the form's row below that. Both switch at the
 * same width, so between them one copy always shows (not none, not both).
 */

const source = readFileSync(resolve(__dirname, '../../components/studio/library/LibraryTable.vue'), 'utf8')

function columnBreakpoint(labelKey: string) {
  const header = source.split('\n').find(line => line.includes('<th') && line.includes(`studio.table.${labelKey}`)) ?? ''
  return header.match(/\b(sm|md|lg|xl|2xl):table-cell\b/)?.[1] ?? null
}

describe('library table, version and file type', () => {
  it('moves both columns at one width', () => {
    expect(columnBreakpoint('version')).toBeTruthy()
    expect(columnBreakpoint('format')).toBe(columnBreakpoint('version'))
  })

  it('shows the in-row copy exactly below that width', () => {
    const fallback = source.match(/<span class="contents (sm|md|lg|xl|2xl):hidden">/)
    expect(fallback?.[1]).toBe(columnBreakpoint('version'))
  })
})
