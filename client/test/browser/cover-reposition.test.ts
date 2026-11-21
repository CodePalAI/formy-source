import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, firefox, webkit, type Browser, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { compileScript, compileStyle, parse } from '@vue/compiler-sfc'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

/**
 * Dragging a cover into place is a question about pixels.
 *
 * The overlay converts a pointer delta into an `object-position` percentage,
 * and the conversion depends on how far the image actually overflows its band
 * — which is a product of the image's intrinsic size, the band's size and
 * `object-fit: cover`. None of that exists outside a rendering engine, so the
 * arithmetic is asserted here rather than against a mocked bounding box that
 * would agree with whatever the code happened to compute.
 */

const clientRoot = resolve(__dirname, '../..')
const engine = [chromium, firefox, webkit].find(candidate =>
  candidate.name() === (process.env.FORM_LOGO_BROWSER || 'chromium'),
)
if (!engine) throw new Error('Unknown FORM_LOGO_BROWSER')

let browser: Browser
let bundle: string
let css: string
let componentCss: string[] = []

const FRAME_WIDTH = 600
const FRAME_HEIGHT = 224
// 4:1 artwork in a ~2.7:1 band: `cover` scales it to the band's height and lets
// it overflow horizontally, so x can pan and y is flush.
const IMAGE_WIDTH = 1200
const IMAGE_HEIGHT = 300

type FixtureOptions = {
  zoom?: number
  focal?: { x: number, y: number }
  imageWidth?: number
  imageHeight?: number
  frameHeight?: number
  seam?: boolean
}

beforeAll(async () => {
  componentCss = []
  const result = await build({
    stdin: {
      resolveDir: clientRoot,
      contents: `
        import { createApp, h, reactive } from 'vue'
        import BlockMediaLayout from '~/components/open/forms/components/BlockMediaLayout.vue'
        import CoverRepositionOverlay from '~/components/open/forms/components/media/CoverRepositionOverlay.vue'

        let app
        window.patches = []
        window.renderCoverFixture = (options) => {
          app?.unmount()
          const width = options.imageWidth ?? ${IMAGE_WIDTH}
          const height = options.imageHeight ?? ${IMAGE_HEIGHT}
          const image = reactive({
            url: 'data:image/svg+xml,' + encodeURIComponent(
              '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height
              + '"><rect width="100%" height="100%" fill="#d88c23"/>'
              // A hard vertical seam at the artwork's midpoint, so a screenshot
              // can report where the image actually landed on screen.
              + (options.seam ? '<rect x="' + (width / 2) + '" width="' + (width / 2) + '" height="100%" fill="#1d4ed8"/>' : '')
              + '</svg>'
            ),
            focal_point: { ...(options.focal ?? { x: 50, y: 50 }) },
            brightness: 0,
            zoom: options.zoom ?? 100,
            overlay: 0,
          })
          window.coverImage = image

          // Stands in for FormEditorPreview's provide: record the patch and
          // apply it, the way the real editor writes through to the form the
          // preview re-renders from.
          const editor = {
            patchCover(patch) {
              window.patches.push(JSON.parse(JSON.stringify(patch)))
              if (patch.focal_point) image.focal_point = { ...patch.focal_point }
            },
          }

          app = createApp({
            setup: () => () => h('div', {
              id: 'cover-picture',
              // Mirrors OpenForm.vue's band: inert to the pointer, with the
              // overlay re-enabling hit testing on itself alone.
              class: 'relative w-full overflow-hidden pointer-events-none',
              style: { width: '${FRAME_WIDTH}px', height: (options.frameHeight ?? ${FRAME_HEIGHT}) + 'px' },
            }, [
              h('div', { class: 'h-full w-full' }, [
                h(BlockMediaLayout, {
                  image,
                  imgClass: 'w-full h-full object-cover',
                  fallbackHeight: null,
                  alt: 'cover',
                }),
              ]),
              h(CoverRepositionOverlay, { image, editor }),
            ]),
          })
          app.config.globalProperties.$t = key => key
          app.component('UIcon', { render: () => null })
          app.mount('#app')
        }
      `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    alias: { '~': clientRoot },
    define: {
      'process.env.NODE_ENV': '"production"',
      'import.meta.client': 'true',
      'import.meta.server': 'false',
      __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
    plugins: [{
      name: 'real-cover-components',
      setup(builder) {
        builder.onLoad({ filter: /\.vue$/ }, ({ path }) => {
          const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
          const id = `data-v-${createHash('sha256').update(path).digest('hex').slice(0, 8)}`
          const component = compileScript(descriptor, { id, inlineTemplate: true, genDefaultAs: 'Component' })
          // Stand in for Nuxt's auto-imports.
          const imports = ['computed', 'ref', 'watch', 'onMounted', 'onBeforeUnmount', 'nextTick']
            .filter(name => !component.imports?.[name])
          for (const style of descriptor.styles) {
            const result = compileStyle({ id, source: style.content, filename: path, scoped: style.scoped })
            if (result.errors.length) throw new Error(result.errors.join('\n'))
            componentCss.push(result.code)
          }
          return {
            contents: `
              import { ${imports.join(', ')} } from 'vue'
              const useI18n = () => ({ t: key => key })
              ${component.content}
              ${descriptor.styles.some(style => style.scoped) ? `Component.__scopeId = '${id}'` : ''}
              export default Component
            `,
            resolveDir: dirname(path),
          }
        })
      },
    }],
  })
  bundle = result.outputFiles[0].text
  // The overlay is positioned, hidden and revealed entirely by utility classes,
  // so the real stylesheet is part of what is under test.
  const stylesheet = resolve(clientRoot, 'css/app.css')
  css = (await postcss([tailwind({ base: clientRoot })])
    .process(readFileSync(stylesheet, 'utf8'), { from: stylesheet })).css + componentCss.join('\n')
  browser = await engine.launch()
}, 120_000)

afterAll(async () => {
  await browser?.close()
})

declare global {
  interface Window {
    renderCoverFixture: (options: FixtureOptions) => void
    patches: { focal_point?: { x: number, y: number } }[]
    coverImage: { focal_point: { x: number, y: number } }
  }
}

async function openCover(options: FixtureOptions = {}) {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } })
  await page.route('**/*', route => route.abort())
  await page.setContent(`<!doctype html><html dir="rtl">
    <head><style>${css}</style></head>
    <body style="margin:0"><div id="app"></div></body></html>`)
  await page.addScriptTag({ content: bundle })
  await page.evaluate(options => window.renderCoverFixture(options), options)
  await page.getByAltText('cover').evaluate((image: HTMLImageElement) => image.decode())
  return page
}

const focal = (page: Page) => page.evaluate(() => window.coverImage.focal_point)

const objectPosition = (page: Page) =>
  page.getByAltText('cover').evaluate(element => getComputedStyle(element).objectPosition)

/**
 * Where the artwork's seam actually lands on screen, in CSS pixels from the
 * left edge of the band — read back off a screenshot rather than recomputed
 * from the same arithmetic the component uses.
 */
async function seamX(page: Page) {
  // The affordance is drawn *over* the image, and `onPointerDown` focuses the
  // overlay, so it is still painted after a drag however far the pointer has
  // moved away. Its antialiased text fringes pixels that a naive "bluer than
  // it is red" scan mistakes for the seam — glyph rasterisation differs by
  // engine, so this reads correctly in one browser and lands inside the pill
  // in another. The probe is asking where the artwork landed, and chrome
  // painted on top is not artwork: take it out of the frame.
  const overlay = page.getByTestId('cover-reposition-overlay')
  await overlay.evaluate((element: HTMLElement) => { element.style.visibility = 'hidden' })
  const shot = await page.locator('#cover-picture').screenshot()
  await overlay.evaluate((element: HTMLElement) => { element.style.visibility = '' })

  const found = await page.evaluate(async (dataUrl) => {
    const bitmap = new Image()
    bitmap.src = dataUrl
    await bitmap.decode()
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.naturalWidth
    canvas.height = bitmap.naturalHeight
    const context = canvas.getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    const row = context.getImageData(0, Math.floor(bitmap.naturalHeight / 2), bitmap.naturalWidth, 1).data
    // The halves are flatly and deliberately far apart, so demand a margin no
    // antialiasing can manufacture — and demand it holds, because a seam is
    // the start of the blue half rather than one odd pixel.
    const decisive = (x: number) => row[x * 4 + 2] - row[x * 4] > 60
    for (let x = 0; x < bitmap.naturalWidth - 8; x++) {
      if (decisive(x) && decisive(x + 4) && decisive(x + 8)) return x
    }
    return -1
  }, `data:image/png;base64,${shot.toString('base64')}`)

  if (found < 0) throw new Error('the artwork seam is not visible inside the band')
  return found
}

async function dragBy(page: Page, dx: number, dy: number) {
  const box = (await page.locator('#cover-picture').boundingBox())!
  const startX = box.x + box.width / 2
  const startY = box.y + box.height / 2
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + dx, startY + dy, { steps: 4 })
  await page.mouse.up()
}

describe(`${engine.name()} cover reposition overlay`, () => {
  it('fills a short band exactly instead of overflowing it', async () => {
    // `BlockMediaLayout` reserves `fallbackHeight` (12rem / 192px by default)
    // as a `min-height` so a block image does not collapse before it loads.
    // A cover band already has a height of its own, and for the `short` preset
    // (h-40 / 160px) that floor wins outright — the image would paint 192px
    // tall in a 160px band, the bottom 32px silently clipped, and every focal
    // percentage measured against a frame the respondent never sees. The
    // overlay measures the band, so the two must agree exactly.
    const page = await openCover({ frameHeight: 160 })
    try {
      const measured = await page.getByAltText('cover').evaluate((image) => {
        const band = document.getElementById('cover-picture')!
        return {
          band: band.getBoundingClientRect().height,
          overlay: band.querySelector('[role="application"]')!.getBoundingClientRect().height,
          image: image.getBoundingClientRect().height,
        }
      })
      expect(measured.band).toBeCloseTo(160, 1)
      expect(measured.image).toBe(measured.band)
      expect(measured.overlay).toBe(measured.band)
    } finally { await page.close() }
  })

  it('stops tracking once the button is released, even if the pointerup is lost', async () => {
    // A `pointerup` is not guaranteed. Releasing outside the window, over
    // browser chrome, or while the page loses focus can swallow it — Firefox
    // drops it outright when the release lands past the viewport edge. If the
    // drag stayed armed, the next idle mouse move would fling the cover across
    // the frame with no button held at all.
    const page = await openCover({ focal: { x: 50, y: 50 } })
    try {
      const box = (await page.locator('#cover-picture').boundingBox())!
      const startX = box.x + box.width / 2
      const startY = box.y + box.height / 2
      // Engines number mouse pointers differently (Firefox 0, Chromium 1), and
      // the overlay ignores a pointer it is not tracking — so the release has
      // to carry the id the drag actually started with.
      await page.evaluate(() => {
        document.addEventListener('pointerdown', (event) => {
          (window as unknown as { dragPointerId: number }).dragPointerId = event.pointerId
        }, { capture: true, once: true })
      })
      await page.mouse.move(startX, startY)
      await page.mouse.down()
      await page.mouse.move(startX + 40, startY, { steps: 2 })
      const dragged = (await focal(page)).x
      expect(dragged).toBeLessThan(50)

      // The release the page never hears about, followed by a plain hover.
      await page.evaluate(() => {
        document.querySelector('[role="application"]')!.dispatchEvent(new PointerEvent('pointermove', {
          bubbles: true,
          pointerId: (window as unknown as { dragPointerId: number }).dragPointerId,
          pointerType: 'mouse',
          buttons: 0,
          clientX: 0,
          clientY: 0,
        }))
      })
      expect((await focal(page)).x).toBe(dragged)
    } finally { await page.close() }
  })

  it('moves the image against the drag, scaled by the real overflow', async () => {
    const page = await openCover()
    try {
      // `cover` scales 1200x300 to fill a 600x224 band: 224/300 wins, so the
      // image paints 896px wide and 296px of it hangs outside the frame.
      const overflow = (IMAGE_WIDTH * (FRAME_HEIGHT / IMAGE_HEIGHT)) - FRAME_WIDTH
      await dragBy(page, 100, 0)

      // Dragging right carries the image right, which reveals more of its left
      // edge — so the focal percentage falls.
      const expected = 50 - (100 / overflow) * 100
      const point = await focal(page)
      expect(point.x).toBeCloseTo(expected, 0)
      expect(point.x).toBeLessThan(50)
    } finally { await page.close() }
  })

  it('stores a rounded focal point rather than raw drag arithmetic', async () => {
    const page = await openCover()
    try {
      // The raw sum produces values like 81.33333901829374, which would be
      // written to the form payload and straight into `object-position`.
      await dragBy(page, 37, 0)
      const point = await focal(page)
      for (const axis of [point.x, point.y]) {
        expect(Number.isFinite(axis)).toBe(true)
        expect(Math.round(axis * 100) / 100).toBe(axis)
      }
      expect(String(point.x)).not.toMatch(/\.\d{3,}/)
    } finally { await page.close() }
  })

  it('leaves a flush axis alone instead of swallowing the gesture', async () => {
    const page = await openCover()
    try {
      // The same 4:1 image is exactly as tall as the band, so there is nothing
      // above or below to reveal. A vertical drag must be a no-op, not a
      // silent clamp to 0% or 100%.
      await dragBy(page, 0, 120)
      expect((await focal(page)).y).toBe(50)
    } finally { await page.close() }
  })

  it('clamps at the edge of the image rather than panning past it', async () => {
    const page = await openCover({ focal: { x: 10, y: 50 } })
    try {
      await dragBy(page, 400, 0)
      const point = await focal(page)
      expect(point.x).toBe(0)
      expect(await objectPosition(page)).toBe('0% 50%')
    } finally { await page.close() }
  })

  it('tracks the cursor at any zoom instead of racing away from it', async () => {
    // Zoom enlarges the image, so the same 100px of travel is a smaller share
    // of a larger overflow — which is exactly what keeps the image moving with
    // the cursor rather than leaping. Ignoring zoom in the measurement would
    // make a zoomed-in cover fly off under the same gesture.
    const plain = await openCover()
    const zoomed = await openCover({ zoom: 200 })
    try {
      await dragBy(plain, 100, 0)
      await dragBy(zoomed, 100, 0)
      const plainShift = 50 - (await focal(plain)).x
      const zoomedShift = 50 - (await focal(zoomed)).x
      expect(zoomedShift).toBeGreaterThan(0)
      expect(zoomedShift).toBeLessThan(plainShift)
    } finally {
      await plain.close()
      await zoomed.close()
    }
  })

  it.each([100, 200, 300])('carries the image with the cursor pixel for pixel at %i%% zoom', async (zoom) => {
    // The drag converts a pointer delta into an `object-position` percentage,
    // and at zoom the `transform: scale()` magnifies whatever that percentage
    // moves. Asserting the recomputed percentage would only restate the
    // component's own arithmetic, so this reads the artwork's seam off a
    // screenshot: whatever was under the cursor must still be under it.
    const page = await openCover({ zoom, seam: true })
    try {
      const before = await seamX(page)
      expect(before).toBeGreaterThan(0)
      await dragBy(page, 60, 0)
      const after = await seamX(page)

      expect(after - before).toBeGreaterThan(55)
      expect(after - before).toBeLessThan(65)
    } finally { await page.close() }
  })

  it('repositions from the keyboard the same way the drag does', async () => {
    const page = await openCover()
    try {
      await page.locator('#cover-picture [role="application"]').focus()
      // Right carries the image right — the same direction as a drag right —
      // which reveals more of its left edge, so the focal percentage falls.
      await page.keyboard.press('ArrowRight')
      expect((await focal(page)).x).toBe(49)
      await page.keyboard.press('Shift+ArrowLeft')
      expect((await focal(page)).x).toBe(54)
      // The 4:1 artwork is exactly as tall as the band, so there is nothing
      // above or below to reveal and the vertical arrows are inert — exactly
      // as a vertical drag is.
      await page.keyboard.press('ArrowDown')
      expect((await focal(page)).y).toBe(50)
    } finally { await page.close() }
  })

  it('stays silent when an arrow key cannot move the image', async () => {
    // A live region that reports a new position for a locked axis tells a
    // screen reader user about a change that never reached the screen.
    const page = await openCover()
    try {
      await page.locator('#cover-picture [role="application"]').focus()
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('ArrowUp')
      expect(await page.locator('[role="status"]').textContent()).toBe('')
      expect(await page.evaluate(() => window.patches.length)).toBe(0)
    } finally { await page.close() }
  })

  it('announces the position it moved to', async () => {
    // The overlay has no visual anchor a screen reader can follow, so the
    // percentages are the only feedback a keyboard user gets.
    const page = await openCover()
    try {
      await page.locator('#cover-picture [role="application"]').focus()
      await page.keyboard.press('ArrowRight')
      await expect.poll(() => page.locator('[role="status"]').textContent())
        .toContain('editor.media.reposition_position')
    } finally { await page.close() }
  })

  it('keeps the image itself inert so a drag never selects it', async () => {
    const page = await openCover()
    try {
      const events = await page.getByAltText('cover').evaluate(element =>
        getComputedStyle(element.parentElement!.parentElement!).pointerEvents)
      expect(events).toBe('none')
    } finally { await page.close() }
  })

  it('reveals the affordance on hover and hides it at rest', async () => {
    const page = await openCover()
    try {
      const hint = page.locator('#cover-picture [aria-hidden="true"]').first()
      expect(await hint.evaluate(element => getComputedStyle(element).opacity)).toBe('0')
      await page.locator('#cover-picture').hover()
      await expect.poll(() => hint.evaluate(element => getComputedStyle(element).opacity))
        .toBe('1')
    } finally { await page.close() }
  })
})
