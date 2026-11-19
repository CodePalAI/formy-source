/*
| Formy — side-by-side field alignment, measured against a real browser.
|
| The bug: two fields sharing a row are independent cells of a 12-column grid,
| so nothing makes their labels the same height. When one label wrapped to two
| lines its input dropped ~13px below its neighbour's and the row read as
| broken. A customer reported it for a one-line "תאריך" next to a two-line
| "שם ומשפחה…".
|
| The fix is a CSS rule in `css/app.css` that reserves two lines of label height
| for any field that can share a row. Whether that rule *applies* is not
| something source-level assertions can answer: the label ships with
| `display: inline`, on which `min-height` has no effect at all. It only works
| because the label is a flex item and therefore blockified — a fact that lives
| four files away, in `input-wrapper.theme.js`, and that any refactor could
| quietly remove.
|
| So this test compiles the real stylesheet, builds the real DOM shape, and
| measures. It is the only way to know the rule is doing anything.
|
| Runs with the PDF browser suite: `npm run test:browser`.
*/

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { chromium, type Browser } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { tv } from 'tailwind-variants'

import { inputWrapperTheme } from '../../lib/forms/themes/input-wrapper.theme.js'
import { inputLabelTheme } from '../../lib/forms/themes/input-label.theme.js'

const clientRoot = resolve(__dirname, '../..')

let browser: Browser
let appCss: string

beforeAll(async () => {
  const source = readFileSync(resolve(clientRoot, 'css/app.css'), 'utf8')
  const compiled = await postcss([tailwind({ base: clientRoot })])
    .process(source, { from: resolve(clientRoot, 'css/app.css') })
  appCss = compiled.css
  browser = await chromium.launch()
}, 180_000)

afterAll(async () => {
  await browser?.close()
})

// The classes the real components ship with, resolved through the same
// tailwind-variants call the components make, so the measured text size, weight
// and line height are production's — not the browser's defaults, which wrap at
// a completely different character count.
const WRAPPER_CLASS = tv(inputWrapperTheme)({ presentation: 'classic', size: 'md' }).wrapper()
const LABEL_CLASS = tv(inputLabelTheme)({
  theme: 'default',
  size: 'md',
  uppercaseLabels: false,
  presentation: 'classic',
}).label()

/**
 * The DOM shape a public form produces for two fields sharing one row:
 * `@container` → 12-col grid → width cell (`nf-row-field`) → InputWrapper
 * (`flex flex-col`) → InputLabel + input.
 */
const page = (labels: string[], { widthClass = '@xl:col-span-6', shareRow = true } = {}) => `<!doctype html>
<html dir="rtl" lang="he">
  <head><meta charset="utf-8"><style>${appCss}</style>
  <style>
    /* The container the form actually sits in: 672px = max-w-2xl, the public
       form's widest, which is comfortably past the 36rem share-a-row point. */
    body { margin: 0; font-family: system-ui, sans-serif; }
    #form { width: 672px; }
    input { display: block; width: 100%; box-sizing: border-box; height: 42px; border: 1px solid #ccc; }
  </style></head>
  <body>
    <div class="@container" id="form">
      <div class="grid grid-cols-12 gap-x-4">
        ${labels.map((label, i) => `
          <div class="${widthClass} col-span-full ${shareRow ? 'nf-row-field' : ''}" data-cell="${i}">
            <div class="${WRAPPER_CLASS}">
              <label class="${LABEL_CLASS}" data-label="${i}">${label}</label>
              <input data-input="${i}">
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  </body>
</html>`

async function measure(html: string, formWidthPx = 672) {
  const tab = await browser.newPage({ viewport: { width: 900, height: 900 } })
  try {
    await tab.setContent(html.replace('#form { width: 672px; }', `#form { width: ${formWidthPx}px; }`), { waitUntil: 'load' })
    return await tab.evaluate(() => {
      const read = (selector: string) =>
        [...document.querySelectorAll(selector)].map((el) => {
          const rect = el.getBoundingClientRect()
          return { top: rect.top, bottom: rect.bottom, height: rect.height }
        })
      const label = document.querySelector('[data-label="0"]') as HTMLElement
      return {
        inputs: read('[data-input]'),
        labels: read('[data-label]'),
        labelDisplay: getComputedStyle(label).display,
      }
    })
  } finally {
    await tab.close()
  }
}

describe('fields that share a row', () => {
  // A short Hebrew label next to one long enough to wrap — exactly the pair the
  // customer reported ("תאריך" beside "שם ומשפחה של המבקש/ת…").
  const SHORT = 'תאריך'
  const LONG = 'שם ומשפחה של המבקש או המבקשת, כפי שמופיע בתעודת הזהות'

  it('puts both inputs on the same line even when one label wraps', async () => {
    const { inputs, labels } = await measure(page([SHORT, LONG]))

    expect(inputs).toHaveLength(2)

    // Sub-pixel is fine; 13px is what the customer saw and photographed.
    expect(Math.abs(inputs[0].top - inputs[1].top)).toBeLessThan(1)

    // Both labels now occupy the same reserved height — that *is* the fix.
    expect(labels[0].height).toBe(labels[1].height)

    // Guard against a fixture that proves nothing: without the rule, the long
    // label really is taller and the inputs really do step apart.
    const unfixed = await measure(page([SHORT, LONG], { shareRow: false }))
    expect(unfixed.labels[1].height).toBeGreaterThan(unfixed.labels[0].height)
    expect(unfixed.inputs[1].top - unfixed.inputs[0].top).toBeGreaterThan(8)
  })

  it('fails loudly if the label ever stops being blockified', async () => {
    // `min-height` does nothing to an inline box. The label's own classes say
    // `inline`; it works only because InputWrapper is `flex flex-col`, which
    // blockifies its children. If that wrapper stops being a flex container,
    // the alignment rule silently becomes a no-op — so assert the outcome.
    const { labelDisplay } = await measure(page([SHORT, LONG]))
    expect(labelDisplay).toBe('block')
  })

  it('reserves the second line above the label, not between label and input', async () => {
    // A one-line label must still sit tight to the control it names, or every
    // form grows a gap. `align-content: end` is what puts the slack on top.
    const { inputs, labels } = await measure(page([SHORT, LONG]))

    const gapShort = inputs[0].top - labels[0].bottom
    const gapLong = inputs[1].top - labels[1].bottom
    expect(Math.abs(gapShort - gapLong)).toBeLessThan(1)
  })

  it('reserves nothing for a full-width field, which shares a row with no one', async () => {
    // Reserving there would add empty space to every single-column form.
    const shared = await measure(page([SHORT]))
    const fullWidth = await measure(page([SHORT], { shareRow: false }))

    expect(fullWidth.labels[0].height).toBeLessThan(shared.labels[0].height)
  })

  it('reserves nothing below the share-a-row width, where fields stack anyway', async () => {
    // Under 36rem every field is full width, so two lines of label height would
    // be pure wasted space on a phone.
    const wide = await measure(page([SHORT, LONG]))
    const narrow = await measure(page([SHORT, LONG]), 420)

    expect(narrow.labels[0].height).toBeLessThan(wide.labels[0].height)
  })

  /*
    The customer's actual rows, at his actual widths. These are the pairs he
    photographed as misaligned, so they are the ones that have to come out
    level — everything else here is generalisation around them.
  */
  it('levels the rows from the form that was reported', async () => {
    const rows: Array<[string, string, string]> = [
      // 1/2 date beside a 1/3 name: 6 + 4 columns, the pair in his screenshot.
      ['שנעשה ונחתם באילת ביום', 'שם והמשפחה של הסטודנט/ית:', '@xl:col-span-6'],
      ['שם ומשפחה (סטודנט/ית נוסף/ת):', 'ת.ז. (סטודנט/ית נוסף/ת):', '@xl:col-span-6'],
      ['רשות האכסון ניתנת למתאכסן החל מיום:', 'ועד לאחר 10 חודשים ביום:', '@xl:col-span-4'],
    ]

    for (const [first, second, widthClass] of rows) {
      const { inputs } = await measure(page([first, second], { widthClass }))
      expect(
        Math.abs(inputs[0].top - inputs[1].top),
        `"${first}" vs "${second}"`,
      ).toBeLessThan(1)
    }
  })

  /*
    The documented limit, pinned so it stays a known boundary rather than a
    surprise. Two lines are reserved; a label long enough to wrap to three in a
    shared row still pushes its own control down. Reserving three lines for
    every field would cost far more vertical space on every form than this case
    is worth — but if that trade is ever revisited, this test says what changed.
  */
  it('still steps when a label wraps past the two lines it reserves', async () => {
    const threeLines = 'שם ומשפחה של המבקש או המבקשת, בדיוק כפי שהוא מופיע בתעודת הזהות שברשותכם'
    const { inputs, labels } = await measure(page([SHORT, threeLines], { widthClass: '@xl:col-span-4' }))

    expect(labels[1].height).toBeGreaterThan(labels[0].height)
    expect(inputs[1].top).toBeGreaterThan(inputs[0].top)
  })
})
