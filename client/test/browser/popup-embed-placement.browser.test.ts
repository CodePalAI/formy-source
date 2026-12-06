import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Where the popup embed opens, on the customer's own page.
 *
 * `public/widgets/embed.js`, and the hand-kept `embed-min.js` the snippet
 * actually loads, put a round button in a bottom corner of somebody else's site
 * and open the form in a panel above it. The button is placed with physical
 * left/right. The panel was lined up with `align-items: end` / `start` on a
 * column flexbox, and those follow the host page's direction: on a dir="rtl"
 * site, which is most of the sites this script runs on, the panel opened on
 * the far side of the screen from the button. With the button on the left
 * it was worse — `right: inherit` over-constrained the button itself, and an
 * rtl page resolved that by moving the button to the right edge.
 *
 * Where a box ends up is a question for a rendering engine, so this serves
 * both files to real host pages, ltr and rtl, with the button on each side, on
 * a page that sets box-sizing and on one that leaves the default, and
 * measures. Nothing leaves the process: every request is answered by a route.
 */

const WIDGETS = resolve(__dirname, '../../public/widgets')
const HOST = 'https://customer.example'
const FORMY = 'https://formy.example'
const FORM_URL = `${FORMY}/forms/workshop-health-declaration`
const VIEWPORT = { width: 1280, height: 800 }

type Box = { left: number; right: number; top: number; bottom: number }

let browser: Browser

beforeAll(async () => {
  browser = await chromium.launch()
})

afterAll(async () => {
  await browser?.close()
})

const hostPage = (dir: 'ltr' | 'rtl', boxSizing: string, script: string, position: string) => `<!doctype html>
<html lang="${dir === 'rtl' ? 'he' : 'en'}" dir="${dir}">
<head>
  <style>*, *::before, *::after { box-sizing: ${boxSizing}; } body { margin: 0; font-family: sans-serif; }</style>
</head>
<body>
  <main><h1>${dir === 'rtl' ? 'סדנת יולי' : 'July workshop'}</h1><p>${'Lorem ipsum dolor sit amet. '.repeat(40)}</p></main>
  <script data-nf='${JSON.stringify({ formurl: FORM_URL, position, emoji: '💬', bgcolor: '#b45309', width: '500' })}' src="${FORMY}/widgets/${script}"></script>
</body>
</html>`

async function openPopup(script: string, dir: 'ltr' | 'rtl', position: 'right' | 'left', boxSizing: string) {
  const page = await browser.newPage({ viewport: VIEWPORT })
  await page.route(`${HOST}/**`, route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: hostPage(dir, boxSizing, script, position),
  }))
  await page.route(`${FORMY}/widgets/*`, route => route.fulfill({
    contentType: 'application/javascript; charset=utf-8',
    body: readFileSync(resolve(WIDGETS, script), 'utf8'),
  }))
  // The form is Hebrew whatever the host page is, so it must stay rtl inside
  // the panel even where the panel itself is pinned to ltr.
  await page.route(`${FORM_URL}*`, route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><html lang="he" dir="rtl"><body><h1>הצהרת בריאות</h1></body></html>',
  }))

  await page.goto(`${HOST}/`)
  await page.click('.nf-main .nf-emoji')
  // Settled: the panel fades and slides up for 0.2s before it rests.
  await page.waitForFunction(() => {
    const popup = document.querySelector('.nf-main.open .nf-popup')
    if (!popup) return false
    const { opacity, transform } = getComputedStyle(popup)
    return opacity === '1' && ['none', 'matrix(1, 0, 0, 1, 0, 0)'].includes(transform)
  })

  const boxes = await page.evaluate(() => {
    const box = (selector: string) => {
      const { left, right, top, bottom } = document.querySelector(selector)!.getBoundingClientRect()
      return { left, right, top, bottom }
    }
    return { button: box('.nf-main .nf-emoji'), panel: box('.nf-main .nf-popup iframe'), width: window.innerWidth }
  })
  const frame = await (await page.$('.nf-main .nf-popup iframe'))!.contentFrame()
  await frame!.waitForURL(url => url.href.startsWith(FORM_URL))
  await frame!.waitForLoadState('domcontentloaded')
  const formDirection = await frame!.evaluate(() => getComputedStyle(document.body).direction)
  await page.close()

  return { ...boxes, formDirection }
}

const side = ({ left, right }: Box, width: number) => ((left + right) / 2 < width / 2 ? 'left' : 'right')

describe.each(['embed.js', 'embed-min.js'])('the popup embed (%s)', (script) => {
  describe.each(['ltr', 'rtl'] as const)('on a %s host page', (dir) => {
    it.each([
      ['right', 'border-box'],
      ['left', 'border-box'],
      ['right', 'content-box'],
      ['left', 'content-box'],
    ] as const)('opens the panel on the %s, beside its button (host box-sizing: %s)', async (position, boxSizing) => {
      const { button, panel, width, formDirection } = await openPopup(script, dir, position, boxSizing)

      expect(side(button, width), 'button').toBe(position)
      expect(side(panel, width), 'panel').toBe(position)

      // Against the same edge as the button, entirely on screen, and above it.
      const gap = (box: Box) => (position === 'right' ? width - box.right : box.left)
      expect(gap(button)).toBeCloseTo(28, 0)
      expect(gap(panel)).toBeGreaterThanOrEqual(0)
      expect(gap(panel)).toBeLessThanOrEqual(28)
      expect(panel.left).toBeGreaterThanOrEqual(0)
      expect(panel.right).toBeLessThanOrEqual(width)
      expect(panel.bottom).toBeLessThanOrEqual(button.top)

      expect(formDirection).toBe('rtl')
    })
  })
})
