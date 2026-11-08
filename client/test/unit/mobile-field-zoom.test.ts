import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * iOS Safari zooms the viewport whenever focus lands on a field smaller than
 * 16px, and never zooms back out. On an RTL form that also throws the page
 * sideways. The floor below is the only thing stopping it, and it is invisible
 * on the desktop everyone develops on, so it is pinned here.
 */
describe('touch-device field size floor', () => {
  const css = readFileSync(resolve(process.cwd(), 'css/app.css'), 'utf8')

  const block = css.match(/@media \(pointer: coarse\) \{([\s\S]*?)\n {4}\}/)?.[1] ?? ''

  it('exists at all', () => {
    expect(block).not.toBe('')
  })

  it('lifts every size the phone would zoom on', () => {
    // 12px, 13px and 15px in the type scale — all under the 16px threshold.
    expect(block).toMatch(/--text-xs:\s*1rem/)
    expect(block).toMatch(/--text-sm:\s*1rem/)
    expect(block).toMatch(/--text-base:\s*1rem/)
  })

  it('leaves the sizes above the threshold alone', () => {
    // Re-pointing these would shrink a field the author deliberately made big.
    expect(block).not.toMatch(/--text-(md|lg|xl|2xl):/)
  })

  it('covers the controls a respondent types into', () => {
    expect(block).toContain('textarea')
    expect(block).toContain('select')
    expect(block).toContain('contenteditable')
    expect(block).toMatch(/input:not/)
  })

  it('leaves tick boxes and sliders out, which never trigger the zoom', () => {
    expect(block).toContain("[type='checkbox']")
    expect(block).toContain("[type='radio']")
    expect(block).toContain("[type='range']")
  })

  it('does not buy the fix by taking zoom away from everyone', () => {
    // Pinning maximum-scale would fix the symptom and break WCAG 1.4.4.
    const nuxtConfig = readFileSync(resolve(process.cwd(), 'nuxt.config.ts'), 'utf8')
    expect(nuxtConfig).not.toMatch(/maximum-scale|user-scalable\s*=\s*no/)
  })
})

describe('the form actions on a touch screen', () => {
  const css = readFileSync(resolve(process.cwd(), 'css/app.css'), 'utf8')
  const coarse = css.slice(css.indexOf('@media (pointer: coarse)'))

  it('gives the send button a thumb to aim at', () => {
    // The owner's chosen form size can leave it at 34px -- shorter than the
    // fields above it, on the last action of a document being signed.
    expect(coarse).toMatch(/\.btn\s*\{[^}]*min-height:\s*44px/)
  })

  it('raises a floor rather than fixing a height', () => {
    // A form set to a larger size has to keep the button it was given.
    expect(coarse).not.toMatch(/\.btn\s*\{[^}]*[^-]height:\s*44px/)
  })

  it('only claims the class the form own actions carry', () => {
    // `.btn` is on the submit, next, previous and success-page buttons. If it
    // ever spreads to icon buttons this floor would distort them.
    const users = [
      'components/open/forms/OpenFormButton.vue',
      'components/open/forms/FormSuccessPage.vue',
    ]
    for (const file of users) {
      expect(readFileSync(resolve(process.cwd(), file), 'utf8')).toMatch(/['"\s]btn['"\s]/)
    }
  })
})

describe('the signature pad under a finger', () => {
  const css = readFileSync(resolve(process.cwd(), 'css/app.css'), 'utf8')

  it('refuses the callout iOS offers on a long press', () => {
    // A careful signer pausing mid-stroke is a long press, on the one control
    // where an interrupted gesture means a ruined signature.
    const rule = css.slice(css.indexOf('.signature-pad canvas'))
    expect(rule).toMatch(/-webkit-touch-callout:\s*none/)
    expect(rule).toMatch(/user-select:\s*none/)
  })

  it('has the hook it is styled through', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'components/forms/heavy/SignatureInput.vue'),
      'utf8',
    )
    expect(source).toContain('signature-pad')
  })
})
