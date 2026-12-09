import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const CLIENT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

/**
 * Five separate copies of "is this colour light or dark?" existed in this app,
 * and no two agreed:
 *
 *   OpenFormButton     WCAG luminance, threshold 0.45
 *   FormSuccessPage    WCAG luminance, threshold 0.45
 *   ScaleInput         WCAG luminance, threshold 0.55  (and a stale comment
 *                                                       claiming it was dead)
 *   PoweredBy          YIQ brightness, threshold 150
 *
 * All four were wrong in the same direction, and all four handed white text to
 * the mid-tone greens and teals that brand colours actually are. On `#22c55e`,
 * a colour a customer picked, every one of them chose white at 2.27:1 where
 * black would have been 8.1:1.
 *
 * The reason there were five is that each is four lines of arithmetic that
 * looks obviously correct in isolation. So the check is not "did you get the
 * threshold right" — there is no right threshold — but "is there still exactly
 * one place that decides this".
 */
const sourceFiles = () =>
  execFileSync('git', ['ls-files', 'components/**/*.vue', 'components/**/*.js', 'pages/**/*.vue', 'composables/**/*.js', 'lib/**/*.js'], {
    cwd: CLIENT, encoding: 'utf8',
  }).trim().split('\n').filter(Boolean)

/** The coefficients of the two formulas anyone reaches for. */
const HAND_ROLLED = [
  /0\.2126\s*\*/,   // WCAG relative luminance
  /0\.7152\s*\*/,
  /0\.299\s*\*/,    // YIQ brightness
  /0\.587\s*\*/,
]

describe('one authority decides text colour on a brand background', () => {
  it('has no hand-rolled luminance outside lib/forms/readable-text.js', () => {
    const offenders: string[] = []

    for (const file of sourceFiles()) {
      if (file === 'lib/forms/readable-text.js') continue
      const source = readFileSync(resolve(CLIENT, file), 'utf8')
      if (HAND_ROLLED.some(pattern => pattern.test(source))) offenders.push(file)
    }

    expect(offenders).toEqual([])
  })

  it('keeps every foreground decision routed through the helper', () => {
    // The four call sites that paint text on the form owner's colour. Two of
    // them go through `filledControlTheme`, which picks the fill as well as the
    // label and calls `readableTextOn` itself — the point of the check is that
    // the decision lives in this module, not which of its doors was used.
    const callSites = [
      'components/open/forms/OpenFormButton.vue',
      'components/open/forms/FormSuccessPage.vue',
      'components/forms/core/ScaleInput.vue',
      'components/pages/forms/show/PoweredBy.vue',
    ]

    for (const file of callSites) {
      const source = readFileSync(resolve(CLIENT, file), 'utf8')
      expect(source, file).toMatch(/readableTextOn|filledControlTheme/)
      expect(source, file).toContain('lib/forms/readable-text.js')
    }
  })
})
