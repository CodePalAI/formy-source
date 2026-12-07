import { describe, expect, it } from 'vitest'
import { RECAPTCHA_NORMAL_WIDTH, recaptchaSize } from '../../lib/forms/captcha-size.js'

/*
 * Google draws its reCAPTCHA checkbox 304 px wide. Where that is wider than
 * the space it has - a phone, or a page zoomed to 400% - `auto` asks for the
 * compact widget instead, so nothing scrolls sideways (WCAG 1.4.10).
 */
describe('the reCAPTCHA widget size', () => {
  it('keeps the size a caller asks for', () => {
    expect(recaptchaSize('normal', 200)).toBe('normal')
    expect(recaptchaSize('compact', 800)).toBe('compact')
  })

  it('fits the width it has when asked for auto', () => {
    // At 320 px the converter's card leaves the widget 240 px.
    expect(recaptchaSize('auto', 240)).toBe('compact')
    expect(recaptchaSize('auto', RECAPTCHA_NORMAL_WIDTH - 1)).toBe('compact')
    expect(recaptchaSize('auto', RECAPTCHA_NORMAL_WIDTH)).toBe('normal')
    expect(recaptchaSize('auto', 640)).toBe('normal')
  })

  it('keeps the normal widget where the layout cannot measure its width', () => {
    expect(recaptchaSize('auto', 0)).toBe('normal')
  })
})
