import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { resolvePrefillValue, prefillSignature } from '../../lib/forms/prefill.js'

/**
 * "Hours only" date fields reuse `prefill_today` to mean "prefill with the
 * current time". This pins both the value that gets filled in and the editor
 * wiring that exposes the toggle in hours-only mode.
 */

const fieldOptionsSource = readFileSync(
  resolve(__dirname, '../../components/open/forms/fields/components/FieldOptions.vue'),
  'utf8'
)

const heLocale = JSON.parse(readFileSync(resolve(__dirname, '../../i18n/lang/he.json'), 'utf8'))
const enLocale = JSON.parse(readFileSync(resolve(__dirname, '../../i18n/lang/en.json'), 'utf8'))

afterEach(() => {
  vi.useRealTimers()
})

const freezeAt = (date: Date) => {
  vi.useFakeTimers()
  vi.setSystemTime(date)
}

describe('prefill with the current time', () => {
  it('fills an hours-only field with a bare HH:mm', () => {
    freezeAt(new Date(2026, 7, 3, 9, 4))

    expect(resolvePrefillValue({ id: 'a', type: 'date', time_only: true, prefill_today: true }))
      .toBe('09:04')
  })

  it('still stamps a regular date field with a full local timestamp', () => {
    freezeAt(new Date(2026, 7, 3, 9, 4))

    // On a UTC runner the offset serializes as `Z`, not `+00:00`, so accept
    // either spelling rather than depending on the runner's timezone.
    const OFFSET = String.raw`(?:Z|[+-]\d{2}:\d{2})`

    const value = resolvePrefillValue({ id: 'a', type: 'date', prefill_today: true })
    expect(value).toMatch(new RegExp(`^2026-08-03T00:00:00${OFFSET}$`))

    const withTime = resolvePrefillValue({ id: 'a', type: 'date', with_time: true, prefill_today: true })
    expect(withTime).toMatch(new RegExp(`^2026-08-03T09:04:00${OFFSET}$`))
  })

  it('re-applies the prefill when the field is flipped to hours-only', () => {
    const asDate = prefillSignature({ id: 'a', type: 'date', prefill_today: true })
    const asTime = prefillSignature({ id: 'a', type: 'date', prefill_today: true, time_only: true })

    expect(asDate).not.toBe(asTime)
  })
})

describe('editor wiring for the hours-only prefill toggle', () => {
  it('offers the prefill toggle in hours-only mode too', () => {
    const toggle = fieldOptionsSource.match(/<FieldSettingToggle[^>]*\n(?:[^<]*\n)*?[^<]*name="prefill_today"[\s\S]*?\/>/)
    expect(toggle).not.toBeNull()
    expect(toggle![0]).not.toMatch(/v-if="!field\.time_only"/)
    expect(toggle![0]).toMatch(/:label="prefillNowLabel"/)
  })

  it('keeps the toggle on when the field is switched to hours-only', () => {
    const handler = fieldOptionsSource.match(/onFieldTimeOnlyChange\(val\) \{[\s\S]*?\n {4}\}/)
    expect(handler).not.toBeNull()
    expect(handler![0]).not.toMatch(/prefill_today/)
  })

  it('has Hebrew and English copy for the hours-only wording', () => {
    for (const locale of [heLocale, enLocale]) {
      expect(locale.editor.field_options.prefill_now).toBeTruthy()
      expect(locale.editor.field_options.prefill_now_placeholder).toBeTruthy()
    }
    expect(heLocale.editor.field_options.prefill_now).toContain('שעה')
  })
})
