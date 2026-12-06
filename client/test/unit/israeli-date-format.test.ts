import { readdirSync, readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  FORM_DATE_FORMAT,
  FORM_TIME_FORMAT_12,
  FORM_TIME_FORMAT_24,
  resolveDateTimeFormat,
  resolveTimeFormat,
} from '../../lib/forms/date-format.js'

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

/** Every `.vue`/`.js`/`.ts` file under a source root, recursively. */
function* walk(root: string): Generator<string> {
  const dir = resolve(process.cwd(), root)
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name)
    if (entry.isDirectory()) {
      yield* walk(relative(process.cwd(), path))
    } else if (/\.(vue|js|ts)$/.test(entry.name)) {
      yield path
    }
  }
}

/**
 * Formy is an Israeli product: a date is day-month-year, always. The editor
 * used to offer an American `MM-dd-yyyy` order and two surfaces derived the
 * order from the browser locale, so the same form read `08/06/2026` for one
 * person and `06/08/2026` for another. These tests pin the invariant so neither
 * seam can come back.
 */
describe('Israeli date format', () => {
  it('exposes day-month-year and the two clock styles', () => {
    expect(FORM_DATE_FORMAT).toBe('dd/MM/yyyy')
    expect(FORM_TIME_FORMAT_24).toBe('HH:mm')
    expect(FORM_TIME_FORMAT_12).toBe('hh:mm a')
  })

  it('ignores a legacy per-field date_format rather than honouring it', () => {
    expect(resolveDateTimeFormat({ date_format: 'MM-dd-yyyy' })).toBe(FORM_DATE_FORMAT)
    expect(resolveDateTimeFormat({ date_format: 'yyyy-MM-dd' })).toBe(FORM_DATE_FORMAT)
    expect(resolveDateTimeFormat()).toBe(FORM_DATE_FORMAT)
  })

  it('appends a clock only when the field asks for one', () => {
    expect(resolveDateTimeFormat({ with_time: true })).toBe('dd/MM/yyyy HH:mm')
    expect(resolveDateTimeFormat({ with_time: true, time_format: '12' })).toBe('dd/MM/yyyy hh:mm a')
    expect(resolveDateTimeFormat({ with_time: false, time_format: '12' })).toBe('dd/MM/yyyy')
  })

  it('defaults an unset time_format to the 24-hour clock', () => {
    expect(resolveTimeFormat(undefined)).toBe(FORM_TIME_FORMAT_24)
    expect(resolveTimeFormat('24')).toBe(FORM_TIME_FORMAT_24)
    expect(resolveTimeFormat(24)).toBe(FORM_TIME_FORMAT_24)
    expect(resolveTimeFormat('12')).toBe(FORM_TIME_FORMAT_12)
    expect(resolveTimeFormat(12)).toBe(FORM_TIME_FORMAT_12)
  })

  it('no longer offers an American order in the field editor', () => {
    const editor = read('components/open/forms/fields/components/FieldOptions.vue')

    expect(editor).not.toContain('MM-dd-yyyy')
    expect(editor).not.toContain('dateFormatOptions')
    // The default written onto a new date field comes from the shared module.
    expect(editor).toContain('date_format: FORM_DATE_FORMAT')
  })

  it('leaves no surface deriving a date order of its own', () => {
    // Scanned as a tree rather than a fixed list: the seam this test exists to
    // catch was first missed because a *third* surface had inlined its own copy
    // of the browser-locale logic, and no list names a file nobody remembers.
    const roots = ['components', 'lib', 'pages', 'composables']
    // The one module allowed to name a date order — including in the docstring
    // explaining why the other one is gone.
    const source_of_truth = 'lib/forms/date-format.js'
    const offenders: string[] = []

    for (const root of roots) {
      for (const path of walk(root)) {
        const rel = relative(process.cwd(), path)
        if (rel === source_of_truth) continue
        const source = readFileSync(path, 'utf8')
        // `yyyy-MM-dd'T'…` is the machine wire format and is fine; a
        // human-facing American or ISO-first *display* order is not.
        if (/MM[-/]dd[-/]yyyy|yyyy[-/]MM[-/]dd['"]\s*$/m.test(source) ||
            source.includes('getLocalDateInputFormat')) {
          offenders.push(rel)
        }
      }
    }

    expect(offenders, 'these files name a date order of their own').toEqual([])

    // Every surface that prints a date reads the pattern from the one module.
    const printers = [
      'components/forms/heavy/DateInput.vue',
      'components/forms/components/FormSubmissionFormatter.js',
      'components/open/tables/components/OpenDate.vue',
    ]
    for (const path of printers) {
      expect(read(path), `${path} must import the shared format`)
        .toContain("lib/forms/date-format.js")
    }
  })

  it('keeps the API formatter pinned to the same order', () => {
    const php = read('../api/app/Service/Forms/FormSubmissionFormatter.php')

    expect(php).toContain("$datePattern = 'DD/MM/YYYY';")
    expect(php).not.toContain("MM/DD/YYYY")
  })
})
