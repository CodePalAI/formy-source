import { describe, expect, it } from 'vitest'
import { parseTsv, pasteToCsvFile, rowsToCsv } from '~/composables/employees/bulkPaste'

describe('bulk paste', () => {
  it('splits tab-separated rows and drops blank lines', () => {
    const rows = parseTsv('שם\tת"ז\r\nדנה כהן\t123456782\n\n')
    expect(rows).toEqual([['שם', 'ת"ז'], ['דנה כהן', '123456782']])
  })

  it('keeps empty cells in place', () => {
    expect(parseTsv('a\t\tc\n')).toEqual([['a', '', 'c']])
  })

  it('honours Excel quoting for tabs, newlines and doubled quotes', () => {
    const rows = parseTsv('"גן ""השקד""\tמרכז"\t"שורה\nשנייה"\tx')
    expect(rows).toEqual([['גן "השקד"\tמרכז', 'שורה\nשנייה', 'x']])
  })

  it('writes CSV with quoting only where needed', () => {
    expect(rowsToCsv([['a', 'b,c'], ['d"e', 'f']])).toBe('a,"b,c"\n"d""e",f')
  })

  it('makes a UTF-8 CSV file with a BOM, or null for an empty paste', async () => {
    expect(pasteToCsvFile('  \n\t\n')).toBeNull()
    const file = pasteToCsvFile('שם\tטלפון\nדנה\t0501234567')
    expect(file.name).toBe('paste.csv')
    expect(file.type).toBe('text/csv')
    const bytes = new Uint8Array(await file.arrayBuffer())
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xEF, 0xBB, 0xBF])
    expect(new TextDecoder().decode(bytes.slice(3))).toBe('שם,טלפון\nדנה,0501234567')
  })
})
