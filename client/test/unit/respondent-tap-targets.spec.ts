/**
 * Controls a respondent has to hit with a thumb.
 *
 * Measured on a running form at 360px, which is where these were found: the
 * submit button rendered 34px on a form whose own fields were 40px, the button
 * that removes an attached file was 24px, and the slider -- where dragging *is*
 * the interaction, so there is nothing else to aim at -- was 16px.
 *
 * 44px is what both Apple and Android ask for. WCAG 2.2 AA only requires 24px,
 * but a legal document signed on a phone is not the place to aim for the floor.
 */
import { describe, expect, it, beforeAll } from 'vitest'

const read = async (path: string) => {
  const { readFileSync } = await import('node:fs')
  const { resolve } = await import('node:path')
  return readFileSync(resolve(__dirname, '../../', path), 'utf8')
}

describe('the slider', () => {
  let source: string
  beforeAll(async () => {
    // The rule lives in the global stylesheet, so the slider's file carries no
    // CSS of its own and can share a file with the form's other inputs
    // (FORMY-PHP-35); the component only names the class.
    const component = await read('components/forms/core/SliderInput.vue')
    expect(component).toMatch(/'slider'\]/)
    source = `${component}\n${(await read('css/app.css')).match(/^\.slider\s*\{[^}]*\}/m)?.[0] ?? ''}`
  })

  it('has a hit area a thumb can catch', () => {
    // Asserted against the stylesheet because a range input is styled by the
    // browser, not by classes -- there is nothing on the element to inspect.
    expect(source).toMatch(/\.slider\s*\{[^}]*min-height:\s*2\.75rem/s)
  })

  it('still lets the browser draw its own control', () => {
    // Overriding the track or the thumb would take `accent-color` out of play
    // and lose the form's colour, which is why the height is set on the
    // element and the browser is left to centre its track inside it.
    expect(source).toMatch(/accent-color:\s*var\(--thumb-color\)/)
    expect(source).not.toMatch(/::-webkit-slider-(runnable-track|thumb)/)
  })
})

describe('the button that submits the form', () => {
  it('is at least as tall as the fields above it', async () => {
    const source = await read('components/open/forms/OpenFormButton.vue')

    expect(source).toContain('min-h-11')
  })
})

describe('the controls on the page after submitting', () => {
  let source: string
  beforeAll(async () => { source = await read('components/open/forms/FormSuccessPage.vue') })

  it('sizes the next step and the PDF download alike', () => {
    // They sit in the same row; one at 34px beside one at 44px looks broken
    // as well as being harder to hit.
    expect(source.match(/min-h-11/g)?.length).toBeGreaterThanOrEqual(2)
  })
})

describe('the focused layout, where two arrows are the whole interaction', () => {
  let source: string
  beforeAll(async () => { source = await read('components/open/forms/OpenFormFocused.vue') })

  /**
   * One question per screen means these arrows are pressed once per question
   * and there is nothing else to press. They measured 32x32 with an 8px gap at
   * 360px, so a thumb aiming at "next" could land on "previous" and throw the
   * respondent back a question -- the worst possible mis-tap, because it looks
   * like the form lost the answer.
   */
  it('sizes both arrows to a thumb', () => {
    const arrows = source.match(/<UButton[^>]*chevron-(up|down)-20-solid[^>]*>/g) ?? []
    expect(arrows).toHaveLength(2)
    for (const arrow of arrows) expect(arrow).toMatch(/min-h-11/)
    for (const arrow of arrows) expect(arrow).toMatch(/min-w-11/)
  })

  it('keeps them far enough apart to tell apart', () => {
    // `gap-2` is 8px. Two opposite actions, adjacent, at thumb size.
    expect(source).toMatch(/chevron-up/)
    const row = source.match(/<div v-if="shouldShowArrows[^"]*"[^>]*class="([^"]*)"/)?.[1]
    expect(row).toBeDefined()
    expect(row).not.toMatch(/\bgap-2\b/)
    expect(row).toMatch(/\bgap-3\b/)
  })

  it('does not use left/right chevrons, which reverse meaning in RTL', () => {
    expect(source).not.toMatch(/chevron-(left|right)-20-solid/)
  })
})
