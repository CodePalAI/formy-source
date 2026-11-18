import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * The date field's timezone is Israel, always, and is never asked about.
 *
 * Upstream exposes a 51-entry timezone picker because the value exists to line
 * a form up with a Notion database. Formy has no Notion integration and every
 * author and respondent is on Israel time, so the control was a decision with
 * exactly one right answer. It is gone; the value is stamped in code instead.
 * These are source-read assertions on purpose: the absent control and the
 * stamping handler are the whole feature, so a refactor that reintroduces
 * either the picker or a blank value should fail here.
 */

const fieldOptionsSource = readFileSync(
  resolve(__dirname, '../../components/open/forms/fields/components/FieldOptions.vue'),
  'utf8'
)

const timezones = JSON.parse(
  readFileSync(resolve(__dirname, '../../data/timezones.json'), 'utf8')
) as Array<{ utc: string[] }>

const heLocale = JSON.parse(
  readFileSync(resolve(__dirname, '../../i18n/lang/he.json'), 'utf8')
)

const enLocale = JSON.parse(
  readFileSync(resolve(__dirname, '../../i18n/lang/en.json'), 'utf8')
)

describe('date field timezone default', () => {
  it('ships Asia/Jerusalem in the timezone dataset', () => {
    const zones = timezones.flatMap(entry => entry.utc)
    expect(zones).toContain('Asia/Jerusalem')
  })

  it('declares Asia/Jerusalem as the default timezone constant', () => {
    expect(fieldOptionsSource).toMatch(/const DEFAULT_TIMEZONE = 'Asia\/Jerusalem'/)
  })

  it('stamps the timezone when the author enables time', () => {
    expect(fieldOptionsSource).toContain('onFieldWithTimeChange')
    expect(fieldOptionsSource).toMatch(
      /onFieldWithTimeChange\(val\) \{[\s\S]*?this\.field\.timezone = DEFAULT_TIMEZONE/
    )
  })

  it('wires the handler to the with_time toggle', () => {
    expect(fieldOptionsSource).toMatch(
      /name="with_time"[\s\S]{0,200}@update:model-value="onFieldWithTimeChange"/
    )
  })

  it('only stamps a blank timezone so an already stored zone survives', () => {
    expect(fieldOptionsSource).toMatch(/if \(val && !this\.field\.timezone\)/)
  })

  it('renders no timezone control in the field options panel', () => {
    expect(fieldOptionsSource).not.toMatch(/name="timezone"/)
    expect(fieldOptionsSource).not.toContain('timezonesOptions')
  })

  it('drops the timezone strings from both locales', () => {
    expect(heLocale.editor.field_options.timezone).toBeUndefined()
    expect(heLocale.editor.field_options.timezone_help).toBeUndefined()
    expect(enLocale.editor.field_options.timezone).toBeUndefined()
    expect(enLocale.editor.field_options.timezone_help).toBeUndefined()
  })
})
