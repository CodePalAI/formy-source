import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getFormPasswordCookieOptions } from '../../lib/forms/password-cookie.js'

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('active upstream parity fixes', () => {
  it('uses cross-site secure cookies on HTTPS', () => {
    expect(getFormPasswordCookieOptions(3600, 'https:')).toEqual({
      maxAge: 3600,
      sameSite: 'none',
      secure: true,
    })
  })

  it('uses first-party non-secure cookies on plain HTTP', () => {
    expect(getFormPasswordCookieOptions(3600, 'http:')).toEqual({
      maxAge: 3600,
      sameSite: 'lax',
      secure: false,
    })
  })

  it('mirrors date arrows in RTL documents', () => {
    const source = read('components/forms/heavy/DateInput.vue')

    // `:dir(rtl)` matches inherited direction, so the arrows flip inside the
    // app shell (which sets `dir` once on <html>) rather than only when the
    // calendar itself carries the attribute. `.vc-nav-arrow` covers the
    // month/year navigation pane, which the original selector missed.
    expect(source).toContain(':dir(rtl) .vc-arrow svg')
    expect(source).toContain(':dir(rtl) .vc-nav-arrow svg')
    expect(source).not.toContain('[dir="rtl"] .vc-arrow svg')
  })

  it('keeps the date time picker reading hours before minutes in RTL', () => {
    const source = read('components/forms/heavy/DateInput.vue')

    // `.vc-time-select-group` is an inline-flex row whose DOM order is
    // [icon, hours, ':', minutes]. Under an RTL shell the flex row lays its
    // children out right-to-left, so 07:16 renders as "16 : 7". Pinning just
    // that row to LTR restores the clock reading while the rest of the
    // calendar stays RTL. Measured in a browser harness, not assumed.
    expect(source).toContain(':dir(rtl) .vc-time-select-group')
    expect(source).toContain('direction: ltr')

    // v-calendar spaces the time header with physical `margin-left`, which in
    // RTL both reverses the row and drops every gap onto the wrong side.
    expect(source).toContain('.vc-time-weekday')
    expect(source).toContain('margin-inline-start')
  })

  it('localizes v-calendar meridiem labels after its time picker renders', () => {
    const source = read('components/forms/heavy/DateInput.vue')

    expect(source).toContain("AM: 'לפנה״צ'")
    expect(source).toContain("PM: 'אחה״צ'")
    expect(source).toContain('new MutationObserver')
    expect(source).toContain('meridiemObserver?.disconnect()')

    // Only Hebrew 12-hour pickers get relabelled: `en` is a supported form
    // language, and a 24-hour picker has no meridiem select to rewrite.
    expect(source).toContain('needsMeridiemLocalization')
  })

  it('keeps VSelect focus and highlighted scrolling inside its container', () => {
    const source = read('components/forms/core/components/VSelect.vue')

    expect(source).toContain('focus({ preventScroll: true })')
    expect(source).toContain('scrollContainer.scrollTop = optionTop')
    expect(source).not.toContain('highlightedOption.scrollIntoView')
  })

  it('preserves decimal slider configuration and midpoint labels', () => {
    const renderer = read('components/open/forms/BlockRenderer.vue')
    const slider = read('components/forms/core/SliderInput.vue')

    expect(renderer).toContain('parseFloat(field.slider_step_value)')
    expect(renderer).not.toContain('parseInt(field.slider_step_value)')
    expect(slider).toContain('parseFloat(midPoint.toFixed(2))')
  })

  it('targets the configured PostgreSQL database in both health checks', () => {
    for (const file of ['../docker-compose.dev.yml', '../docker-compose.yml']) {
      expect(read(file)).toContain('pg_isready -U \\"$${POSTGRES_USER}\\" -d \\"$${POSTGRES_DB}\\"')
    }
  })
})
