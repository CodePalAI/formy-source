import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { fieldAsksForCardData } from '../../lib/forms/card-data-fields.js'

/**
 * The form editor warns, without blocking, when a field's label asks for a
 * full card number, its expiry, the CVV or the PIN: the terms forbid
 * collecting them, PCI DSS forbids keeping the CVV or the PIN, and a form
 * keeps every answer. The warning sits under the label in the field's
 * settings (FieldOptions.vue). Source reads for the wiring, as the sibling
 * specs do; the decision itself is a pure function.
 */

const client = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(resolve(client, path), 'utf8')
const FIELD_PANEL = 'components/open/forms/fields/components/FieldOptions.vue'

describe('the card data warning in the form editor', () => {
  it.each([
    ['text', 'מספר כרטיס'],
    ['number', 'מספר כרטיס האשראי'],
    ['date', 'תוקף הכרטיס'],
    ['number', 'קוד אבטחה (CVV)'],
    ['text', 'קוד סודי (PIN)'],
    ['text', '3 הספרות שבגב הכרטיס'],
    ['text', 'Card Number'],
    ['number', 'CVV'],
    ['number', 'PIN'],
  ])('warns on a %s field labelled "%s"', (type, name) => {
    expect(fieldAsksForCardData({ type, name })).toBe(true)
  })

  it.each([
    ['text', '4 הספרות האחרונות של הכרטיס'],
    ['select', 'סוג הכרטיס'],
    ['number', 'מספר כרטיסים'],
    ['text', 'מספר כרטיס חבר'],
    ['date', 'תאריך תפוגה'],
    ['date', 'Expiration Date'],
    ['text', 'קוד הנחה'],
    ['text', ''],
  ])('stays quiet on a %s field labelled "%s"', (type, name) => {
    expect(fieldAsksForCardData({ type, name })).toBe(false)
  })

  it('stays quiet on blocks that ask for nothing, and on no field at all', () => {
    expect(fieldAsksForCardData({ type: 'nf-text', name: 'מספר כרטיס' })).toBe(false)
    expect(fieldAsksForCardData({ type: 'nf-page-break', name: 'קוד אבטחה (CVV)' })).toBe(false)
    expect(fieldAsksForCardData({ type: 'payment', provider: 'cardcom', name: 'מספר כרטיס' })).toBe(false)
    expect(fieldAsksForCardData({ name: 'CVV' })).toBe(false)
    expect(fieldAsksForCardData(null)).toBe(false)
    expect(fieldAsksForCardData(undefined)).toBe(false)
  })

  it('shows the warning under the label, as an alert that blocks nothing', () => {
    const panel = read(FIELD_PANEL)
    const alert = panel.match(/<UAlert[^>]*data-testid="field-card-data-warning"[^>]*\/>/)

    expect(alert, 'the warning is gone from the field settings').not.toBeNull()
    expect(alert![0]).toContain('v-if="asksForCardData"')
    expect(alert![0]).toContain('color="warning"')
    expect(alert![0]).toContain(':description="$t(\'editor.field_options.card_data_warning\')"')
    // Directly under the label input of the General group.
    expect(panel.indexOf('data-testid="field-card-data-warning"'))
      .toBeGreaterThan(panel.indexOf(':label="$t(\'editor.field_options.field_name\')"'))
    expect(panel.indexOf('data-testid="field-card-data-warning"'))
      .toBeLessThan(panel.indexOf('<HiddenRequiredDisabled'))
    expect(panel).toMatch(/asksForCardData\(\) \{\s*return fieldAsksForCardData\(this\.field\)/)
  })

  it('says what to do instead, in Hebrew and in English', () => {
    const he = JSON.parse(read('i18n/lang/he.json'))
    const en = JSON.parse(read('i18n/lang/en.json'))

    expect(he.editor.field_options.card_data_warning).toBe(
      'אסור לבקש בטופס מספר כרטיס מלא, תוקף, קוד אבטחה (CVV) או קוד סודי. לגבייה בכרטיס השתמשו במסוף או בדף תשלום מאובטח.',
    )
    expect(en.editor.field_options.card_data_warning).toMatch(/CVV.*PIN.*payment terminal or a secure payment page/)
  })
})
