/**
 * A template video's play facade shows where keyboard focus is.
 *
 * The facade fills a clipped frame, so the page's outline ring would be cut
 * off: it draws its own ring as an inset shadow on a layer above the poster
 * (`::after`). Forced colours (Windows contrast themes) drop every box
 * shadow, which left the focused facade with no indicator at all (form-116's
 * accessibility check). There the ring is an outline on the same layer; an
 * outline on the facade itself is painted under the poster once hover scales
 * it. Whether a ring shows is a question about painting, so this renders the
 * component's own styles in Chromium and compares each side of the frame
 * before and after the facade takes keyboard focus.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compileStyle, parse } from '@vue/compiler-sfc'

const clientRoot = resolve(__dirname, '../..')
const SCOPE = 'data-v-template-video'
const RING = 3

// The component's styles, scoped as Vue scopes them.
function componentCss() {
  const path = resolve(clientRoot, 'components/pages/templates/TemplateVideo.vue')
  const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
  return descriptor.styles.map((style) => {
    const compiled = compileStyle({ id: SCOPE, source: style.content, filename: path, scoped: style.scoped })
    if (compiled.errors.length) throw new Error(compiled.errors.join('\n'))
    return compiled.code
  }).join('\n')
}

// The page-wide focus ring in css/app.css, which the facade replaces.
function pageFocusRing() {
  const css = readFileSync(resolve(clientRoot, 'css/app.css'), 'utf8')
  const start = css.indexOf('/* ── Editorial focus ring')
  const rules = css.slice(start, css.indexOf('\n/*', start + 1))
  if (start < 0 || !rules.includes(':focus-visible') || !rules.includes('forced-colors')) {
    throw new Error('css/app.css no longer declares the page focus ring the way this test reads it')
  }
  return rules
}

const POSTER = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><rect width="480" height="270" fill="#4a7d6b"/><circle cx="240" cy="135" r="60" fill="#f2c14e"/></svg>',
)}`

// The facade as TemplateVideo renders it; the layout utilities its classes
// carry are spelled out here.
const html = () => `<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><style>
:root { --color-focus-ring: #2563eb; --color-brand-600: #0f766e; --color-ink-50: #f7f7f7; --color-ink-950: #0a0a0a; }
body { margin: 32px; }
#before { display: block; margin-block-end: 32px; }
.frame { position: relative; width: 480px; aspect-ratio: 16 / 9; border-radius: 16px; overflow: hidden; }
.template-video__facade { position: absolute; inset: 0; display: block; width: 100%; height: 100%; overflow: hidden; cursor: pointer; }
.template-video__poster { display: block; width: 100%; height: 100%; object-fit: cover; }
${pageFocusRing()}
${componentCss()}
</style></head><body>
<button id="before" type="button">לפני</button>
<div class="frame">
  <a class="template-video__facade" ${SCOPE} role="button" tabindex="0" aria-label="ניגון הסרטון">
    <picture ${SCOPE}><img class="template-video__poster" ${SCOPE} src="${POSTER}" alt="" width="480" height="270"></picture>
  </a>
</div>
</body></html>`

// The middle of each side of the frame, clear of its rounded corners, as
// deep as the ring.
async function sides(page: Page) {
  const box = await page.locator('.frame').boundingBox()
  if (!box) throw new Error('the frame did not render')
  const { x, y, width, height } = box
  const clips = {
    top: { x: x + width / 4, y, width: width / 2, height: RING },
    bottom: { x: x + width / 4, y: y + height - RING, width: width / 2, height: RING },
    left: { x, y: y + height / 4, width: RING, height: height / 2 },
    right: { x: x + width - RING, y: y + height / 4, width: RING, height: height / 2 },
  }
  const shots: Record<string, Buffer> = {}
  for (const [side, clip] of Object.entries(clips)) {
    shots[side] = await page.screenshot({ clip, animations: 'disabled' })
  }
  return shots
}

describe('a template video\'s play facade', () => {
  let browser: Browser

  beforeAll(async () => {
    browser = await chromium.launch()
  })

  afterAll(async () => {
    await browser?.close()
  })

  it.each([
    ['without forced colours', 'none'],
    ['with forced colours', 'active'],
  ] as const)('rings the whole picture when it takes keyboard focus, %s, under the pointer or not', async (_label, forcedColors) => {
    const page = await browser.newPage({ deviceScaleFactor: 1 })
    try {
      await page.emulateMedia({ forcedColors })
      await page.setContent(html())

      for (const hovered of [false, true]) {
        if (hovered) await page.hover('.template-video__facade')
        else await page.mouse.move(0, 0)
        await page.focus('#before')
        const idle = await sides(page)
        expect(await sides(page)).toEqual(idle)

        await page.keyboard.press('Tab')
        const state = await page.evaluate(() => {
          const facade = document.querySelector('.template-video__facade')!
          return {
            focusVisible: facade.matches(':focus-visible'),
            forced: matchMedia('(forced-colors: active)').matches,
            shadow: getComputedStyle(facade, '::after').boxShadow,
          }
        })
        // The emulation took: with forced colours the shadow ring is gone,
        // so a ring that shows is the outline.
        expect(state).toEqual({
          focusVisible: true,
          forced: forcedColors === 'active',
          shadow: forcedColors === 'active' ? 'none' : expect.stringContaining('inset'),
        })

        const focused = await sides(page)
        for (const side of Object.keys(idle)) {
          expect(focused[side].equals(idle[side]), `the ${side} side, ${hovered ? 'hovered' : 'not hovered'}`).toBe(false)
        }
      }
    } finally {
      await page.close()
    }
  })
})
