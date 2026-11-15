/**
 * The owner's text size, measured in a real engine.
 *
 * The setting works by re-pointing the `--text-*` tokens on the form root, so
 * the claims worth testing are about the cascade, which no unit test can see:
 * the `text-*` utilities inside the form actually resolve to the scaled size,
 * nothing outside the form moves, the default emits nothing, and on a touch
 * screen a field never drops below the 16px floor css/app.css sets to stop iOS
 * zooming in — nor gets clamped back down to it when the owner chose larger.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compileStyle, parse } from '@vue/compiler-sfc'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

import { FORM_TEXT_SCALE, formTextSizeAttr, formTextSizeStyle } from '../../lib/forms/form-typography.js'

const clientRoot = resolve(__dirname, '../..')

let browser: Browser
let css: string

beforeAll(async () => {
  const stylesheet = resolve(clientRoot, 'css/app.css')
  const appCss = (await postcss([tailwind({ base: clientRoot })])
    .process(readFileSync(stylesheet, 'utf8'), { from: stylesheet })).css

  const path = resolve(clientRoot, 'components/open/forms/OpenCompleteForm.vue')
  const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
  const componentCss = descriptor.styles.map((style) => {
    const result = compileStyle({
      id: 'data-v-open-complete-form',
      source: style.content,
      filename: path,
      scoped: style.scoped,
      preprocessLang: style.lang as 'scss' | undefined,
    })
    if (result.errors.length) throw new Error(result.errors.join('\n'))
    return result.code
  })

  css = `${appCss}\n${componentCss.join('\n')}`
  browser = await chromium.launch()
}, 120_000)

afterAll(async () => {
  await browser?.close()
})

type Sizes = { label: number, input: number, title: number, outside: number }

async function measure(textSize: string | null, { touch = false } = {}): Promise<Sizes> {
  const form = { text_size: textSize }
  const attr = formTextSizeAttr(form)
  const style = Object.entries(formTextSizeStyle(form)).map(([key, value]) => `${key}:${value}`).join(';')
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: touch, isMobile: touch })
  const page = await context.newPage()
  await page.route('**/*', route => route.abort())
  await page.setContent(`<!doctype html><html dir="rtl"><head><style>${css}</style></head><body>
    <p id="outside" class="text-sm">מחוץ לטופס</p>
    <div class="open-complete-form" ${attr ? `data-text-size="${attr}"` : ''} style="${style}">
      <h2 id="title" class="text-2xl">כותרת הטופס</h2>
      <label id="label" class="text-sm">שם מלא</label>
      <input id="input" class="text-base" value="ישראל ישראלי">
    </div>
  </body></html>`)
  const sizes = await page.evaluate(() => Object.fromEntries(
    ['label', 'input', 'title', 'outside'].map(id => [id, parseFloat(getComputedStyle(document.getElementById(id)!).fontSize)]),
  )) as Sizes
  await context.close()
  return sizes
}

describe('form text size', () => {
  it('renders the default exactly as before: no attribute, the token sizes', async () => {
    expect(formTextSizeAttr({ text_size: 'md' })).toBeUndefined()
    const sizes = await measure('md')
    expect(sizes).toEqual({ label: 13, input: 15, title: 30, outside: 13 })
  })

  it('scales every text utility inside the form and nothing outside it', async () => {
    for (const size of ['sm', 'lg', 'xl'] as const) {
      const scale = FORM_TEXT_SCALE[size]
      const sizes = await measure(size)
      expect(sizes.label).toBeCloseTo(13 * scale, 1)
      expect(sizes.input).toBeCloseTo(15 * scale, 1)
      expect(sizes.title).toBeCloseTo(30 * scale, 1)
      expect(sizes.outside).toBe(13)
    }
  })

  it('keeps the 16px touch floor on fields and still lets them grow past it', async () => {
    expect((await measure('md', { touch: true })).input).toBe(16)
    expect((await measure('sm', { touch: true })).input).toBe(16)
    expect((await measure('xl', { touch: true })).input).toBeCloseTo(15 * FORM_TEXT_SCALE.xl, 1)
    // Labels are not fields; they scale freely.
    expect((await measure('xl', { touch: true })).label).toBeCloseTo(13 * FORM_TEXT_SCALE.xl, 1)
  })
})
