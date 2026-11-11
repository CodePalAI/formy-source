import { describe, expect, it } from 'vitest'
import { detectSpots, groupLines, isPdf } from '~/lib/employees/contract-spots.js'

const PAGE = { width: 600, height: 800 }

function run(str, x, y, w, extra = {}) {
  return { str, x, y, w, h: 12, dir: 'rtl', ...extra }
}

describe('contract spot detection', () => {
  it('groups runs into lines by their vertical centre', () => {
    const lines = groupLines([run('א', 10, 100, 20), run('ב', 50, 102, 20), run('ג', 10, 140, 20)])
    expect(lines).toHaveLength(2)
    expect(lines[0].items).toHaveLength(2)
  })

  it('puts the spot over a blank run to the left of a Hebrew label', () => {
    const spots = detectSpots([{
      ...PAGE,
      items: [
        run('שם העובד/ת:', 450, 100, 100),
        run('____________', 250, 100, 180, { dir: 'ltr' }),
      ],
    }])
    expect(spots).toHaveLength(1)
    const [spot] = spots
    expect(spot.key).toBe('full_name')
    expect(spot.label).toBe('שם העובד/ת')
    expect(spot.page).toBe(1)
    expect(spot.x).toBeCloseTo(250 / 600, 3)
    expect(spot.w).toBeCloseTo(180 / 600, 3)
    expect(spot.y).toBeGreaterThan(0)
    expect(spot.y).toBeLessThan(100 / 800)
  })

  it('finds a blank inside the same run as its label', () => {
    const [spot] = detectSpots([{ ...PAGE, items: [run('תפקיד: __________', 300, 200, 200)] }])
    expect(spot.key).toBe('role')
    // The blank is the left part of the run in right-to-left reading.
    expect(spot.x).toBeCloseTo(300 / 600, 2)
    expect(spot.x + spot.w).toBeLessThan(500 / 600)
  })

  it('proposes a box just past the label when there is no blank', () => {
    const [spot] = detectSpots([{ ...PAGE, items: [run('שכר לשעה', 480, 300, 80)] }])
    expect(spot.key).toBe('hourly_rate')
    expect(spot.x + spot.w).toBeLessThanOrEqual(480 / 600)
    expect(spot.w).toBeCloseTo(0.22, 2)
  })

  it('reads id number labels, including the abbreviation, before a bare name', () => {
    const spots = detectSpots([{
      ...PAGE,
      items: [
        run('ת.ז.:', 520, 100, 40),
        run('שם:', 540, 140, 30),
        run('תאריך תחילת העבודה', 400, 180, 150),
        run('מקום העבודה:', 420, 220, 120),
      ],
    }])
    expect(spots.map((s) => s.key)).toEqual(['full_name', 'id_number', 'start_date', 'site'])
  })

  it('leaves "שם המעסיק" alone and keeps the first occurrence of a field', () => {
    const spots = detectSpots([
      { ...PAGE, items: [run('שם המעסיק:', 450, 100, 100), run('תפקיד', 500, 150, 60)] },
      { ...PAGE, page: 2, items: [run('תפקיד', 500, 150, 60)] },
    ])
    expect(spots).toHaveLength(1)
    expect(spots[0]).toMatchObject({ key: 'role', page: 1 })
  })

  it('understands runs stored in visual order', () => {
    const visual = Array.from('תפקיד:').reverse().join('')
    const [spot] = detectSpots([{ ...PAGE, items: [run(visual, 500, 100, 60, { dir: 'ltr' })] }])
    expect(spot.key).toBe('role')
    expect(spot.x + spot.w).toBeLessThanOrEqual(500 / 600 + 0.001)
  })

  it('clamps every spot inside the page', () => {
    const [spot] = detectSpots([{ ...PAGE, items: [run('תפקיד', 5, 0, 40)] }])
    expect(spot.x).toBeGreaterThanOrEqual(0)
    expect(spot.y).toBeGreaterThanOrEqual(0)
    expect(spot.x + spot.w).toBeLessThanOrEqual(1)
  })

  it('follows a run marked left to right', () => {
    const [spot] = detectSpots([{ ...PAGE, items: [run('תפקיד:', 40, 100, 50, { dir: 'ltr' })] }])
    expect(spot.x).toBeGreaterThanOrEqual(90 / 600)
  })

  it('returns nothing for empty input', () => {
    expect(detectSpots([])).toEqual([])
    expect(detectSpots([{ width: 0, height: 0, items: [] }])).toEqual([])
  })

  it('recognises PDFs by type or name', () => {
    expect(isPdf({ type: 'application/pdf', name: 'x' })).toBe(true)
    expect(isPdf({ type: '', name: 'Contract.PDF' })).toBe(true)
    expect(isPdf({ type: 'image/png', name: 'a.png' })).toBe(false)
  })
})
