/*
  The phone field, measured.

  The customer could type into his phone field but could not read back what he
  had typed: at a third of the form width the number input rendered 11px of
  usable typing area, with the country selector eating the rest.

  test/unit/phone-input-layout.test.ts pins the *decisions* — which grid
  template applies at which width. It cannot tell you whether those decisions
  produce a field a human can use, because that depends on Tailwind actually
  generating the arbitrary grid classes and on the browser resolving them the
  way we expect. Those two things are exactly what broke, so they are what this
  file measures: real CSS, real browser, real pixels.
*/
import { beforeAll, afterAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

import {
  phoneGridColumnsClass,
  phoneCountrySelectClass,
  phoneNumberInputClass,
  PHONE_STACK_WIDTH_PX,
} from '../../lib/forms/phone-input-layout.js'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

let browser: Browser
let css: string

beforeAll(async () => {
  browser = await chromium.launch()
  const source = readFileSync(resolve(clientRoot, 'css/app.css'), 'utf8')
  css = (await postcss([tailwind({ base: clientRoot })]).process(source, { from: resolve(clientRoot, 'css/app.css') })).css
}, 120_000)

afterAll(async () => {
  await browser?.close()
})

/*
  The shape PhoneInput.vue renders: a grid holding the country selector and the
  number input. The classes come from the shared layout module rather than being
  copied here, so a change there is measured rather than mirrored.
*/
const page = (widthPx: number) => {
  const columns = phoneGridColumnsClass(widthPx, 'default')
  const selector = phoneCountrySelectClass(widthPx, 'w-[120px]')
  const number = phoneNumberInputClass(widthPx)

  return `<!doctype html>
<html dir="rtl" lang="he"><head><meta charset="utf-8"><style>${css}</style>
<style>
  body { margin: 0; font-family: system-ui, sans-serif; }
  #cell { width: ${widthPx}px; }
  /* Stand-ins for the real controls' intrinsic sizing. */
  #selector .fake-flag { display: inline-block; width: 20px; height: 14px; }
  input { box-sizing: border-box; border: 1px solid #ccc; padding: 8px 12px; font-size: 16px; }
</style></head>
<body>
  <div id="cell" class="@container">
    <div id="grid" class="${columns}">
      <div id="selector" class="${selector}">
        <div class="flex items-center gap-1 px-3 py-2 border border-gray-300 overflow-hidden whitespace-nowrap">
          <span class="fake-flag bg-blue-500"></span>
          <span id="dial">+972</span>
        </div>
      </div>
      <input id="number" class="${number}" value="0547442237">
    </div>
  </div>
</body></html>`
}

async function measure(widthPx: number) {
  const tab = await browser.newPage({ viewport: { width: 900, height: 400 } })
  try {
    await tab.setContent(page(widthPx), { waitUntil: 'load' })
    return await tab.evaluate(() => {
      const number = document.querySelector('#number') as HTMLInputElement
      const selector = document.querySelector('#selector') as HTMLElement
      const style = getComputedStyle(number)
      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
      const border = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)

      return {
        // What is left for the digits once the chrome has taken its share.
        typingWidth: number.getBoundingClientRect().width - padding - border,
        numberWidth: number.getBoundingClientRect().width,
        selectorWidth: selector.getBoundingClientRect().width,
        // True when the value is wider than the box that has to show it.
        clipped: number.scrollWidth > number.clientWidth,
        stacked: number.getBoundingClientRect().top > selector.getBoundingClientRect().bottom - 1,
      }
    })
  } finally {
    await tab.close()
  }
}

/*
  An Israeli mobile number is the longest thing this field routinely holds, and
  it is what the customer was typing. If it does not fit, the field has failed.
*/
const READABLE_PX = 90

describe('the phone field at the widths a form actually uses', () => {
  it('shows a whole phone number at a third width, the width that broke', async () => {
    const { typingWidth, clipped } = await measure(176)

    expect(clipped).toBe(false)
    expect(typingWidth).toBeGreaterThan(READABLE_PX)
  })

  it('shows a whole phone number at half and full width too', async () => {
    for (const width of [264, 400, 672]) {
      const { typingWidth, clipped } = await measure(width)
      expect(clipped, `${width}px`).toBe(false)
      expect(typingWidth, `${width}px`).toBeGreaterThan(READABLE_PX)
    }
  })

  it('stacks rather than crushes when the column is too narrow to share', async () => {
    const { stacked, typingWidth, clipped } = await measure(PHONE_STACK_WIDTH_PX - 24)

    expect(stacked).toBe(true)
    expect(clipped).toBe(false)
    expect(typingWidth).toBeGreaterThan(READABLE_PX)
  })

  it('gives the number more room than the country selector wherever they share a row', async () => {
    // The collapse happened because the selector was allowed to hold a fixed
    // width while the number shrank to nothing. The number is the field being
    // filled in; it gets the space.
    for (const width of [176, 264, 400]) {
      const { numberWidth, selectorWidth } = await measure(width)
      expect(numberWidth, `${width}px`).toBeGreaterThan(selectorWidth)
    }
  })

  it('never renders the unusable field that was reported', async () => {
    // 11px was the measured typing area on his form. Nothing may return to it.
    for (const width of [140, 160, 176, 200, 240, 264, 320, 400, 560, 672]) {
      const { typingWidth } = await measure(width)
      expect(typingWidth, `${width}px`).toBeGreaterThan(READABLE_PX)
    }
  })
})
