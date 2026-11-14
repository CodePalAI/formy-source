import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, firefox, webkit, type Browser, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { resolve } from 'node:path'
import { compileScript, parse } from '@vue/compiler-sfc'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

// Real components, CSS, touch events and PNG pixels, without a Nuxt/API stack.
const clientRoot = resolve(__dirname, '../..')
const clarityBundle = process.env.SIGNATURE_CLARITY_BUNDLE
const clarityBundleHash = '2ccfead56cd9925fcdd750b198f84f469adc70e9c572d79c040a7d607ccce130'
const downloadEngines = (process.env.SIGNATURE_DOWNLOAD_ENGINES || 'chromium').split(',').map(name => {
    const engine = [chromium, firefox, webkit].find(engine => engine.name() === name)
    if (!engine) throw new Error(`Unsupported signature download engine: ${name}`)
    return { name, engine }
})
let browser: Browser
let server: Server
let origin: string

beforeAll(async () => {
    const filename = resolve(clientRoot, 'components/tools/SignatureMaker.vue')
    const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename })
    const component = compileScript(descriptor, {
        id: 'signature-maker-mobile',
        inlineTemplate: true,
        genDefaultAs: 'SignatureMaker',
    })
    const bundle = await build({
        stdin: {
            contents: `${component.content}
        import { createApp, h } from 'vue'
        import SignaturePage from 'lab:signature-page'
        import SuccessBridge from 'lab:success-bridge'
        let app
        window.exportSignals = []
        window.downloadInitiations = []
        window.downloadInsertions = []
        window.documentPngClicks = 0
        window.productEvents = []
        window.activatedRoutes = []
        document.addEventListener('click', event => {
          const anchor = event.target instanceof Element ? event.target.closest('a') : null
          if (anchor?.href.startsWith('data:image/png;')) window.documentPngClicks++
        }, true)
        const click = HTMLAnchorElement.prototype.click
        HTMLAnchorElement.prototype.click = function () {
          if (this.hasAttribute('download')) {
            window.downloadInitiations.push({
              connected: this.isConnected,
              masked: this.classList.contains('ph-no-capture'),
              clarityMasked: this.getAttribute('data-clarity-mask') === 'true',
              localPng: this.href.startsWith('data:image/png;'),
            })
          }
          return Reflect.apply(click, this, [])
        }
        const appendChild = document.body.appendChild
        document.body.appendChild = function (child) {
          if (child instanceof HTMLAnchorElement && child.hasAttribute('download')) {
            window.downloadInsertions.push({
              masked: child.classList.contains('ph-no-capture'),
              clarityMasked: child.getAttribute('data-clarity-mask') === 'true',
            })
          }
          return Reflect.apply(appendChild, this, [child])
        }
        window.remountSignatureMaker = () => {
          app?.unmount()
          app = window.useSignaturePage ? createApp(SignaturePage) : createApp({
            setup: () => () => h(SignatureMaker, {
              onExportRequested: (...args) => window.exportSignals.push({
                args, initiations: window.downloadInitiations.length,
              }),
            }, window.useNextStepSlot
              ? { 'next-step': () => h('p', { 'data-next-step-slot': '' }, 'Caller-owned next step') }
              : {}),
          })
          app.component('ToolsSignatureMaker', SignatureMaker)
          app.component('ToolsSuccessBridge', SuccessBridge)
          app.component('NuxtLink', {
            props: ['to'],
            setup: (props, { slots }) => () => {
              const target = props.to
              const href = typeof target === 'string' ? target
                : (target.name === 'forms-create' ? '/forms/create' : '/' + target.name)
                  + '?' + new URLSearchParams(target.query)
              return h('a', { href, onClick: (event) => {
                event.preventDefault()
                window.activatedRoutes.push(href)
              } }, slots.default?.())
            },
          })
          app.mount('#app')
        }
        window.remountSignatureMaker()`,
            resolveDir: clientRoot,
        },
        bundle: true,
        write: false,
        format: 'iife',
        alias: { '~': clientRoot },
        plugins: [{
            name: 'actual-signature-page-with-app-boundary-doubles',
            setup(builder) {
                builder.onResolve({ filter: /^lab:signature-page$/ }, () => ({
                    path: resolve(clientRoot, 'pages/tools/signature-maker.vue'),
                    namespace: 'signature-page',
                }))
                builder.onLoad({ filter: /.*/, namespace: 'signature-page' }, ({ path }) => {
                    const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
                    const page = compileScript(descriptor, {
                        id: 'signature-handoff-page',
                        inlineTemplate: true,
                        genDefaultAs: 'SignaturePage',
                    })
                    return {
                        contents: `
                          import { computed, ref } from 'vue'
                          import { useMarketingCtaAuth } from './composables/useMarketingCtaAuth.js'
                          function definePageMeta() {}
                          function defineRouteRules() {}
                          function useOpnSeoMeta() {}
                          function useHead() {}
                          function useRuntimeConfig() {
                            return { public: { appName: 'Formy', appUrl: location.origin } }
                          }
                          function useCurrentActor() {
                            return { isAuthenticated: ref(false), isLocalActorMode: ref(false) }
                          }
                          function useFeatureFlag() { return false }
                          function useJourneyAnalytics() { return { record: () => false } }
                          function useJourneyCta() {}
                          function usePublicAssetUrl() { return path => path }
                          ${page.content}
                          export default SignaturePage
                        `,
                        resolveDir: clientRoot,
                    }
                })
                builder.onResolve({ filter: /^lab:success-bridge$/ }, () => ({
                    path: resolve(clientRoot, 'components/tools/SuccessBridge.vue'),
                    namespace: 'success-bridge',
                }))
                builder.onLoad({ filter: /.*/, namespace: 'success-bridge' }, ({ path }) => {
                    const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
                    const bridge = compileScript(descriptor, {
                        id: 'success-bridge',
                        inlineTemplate: true,
                        genDefaultAs: 'SuccessBridge',
                    })
                    return {
                        contents: `
                          import { ref } from 'vue'
                          function useJourneyCta() {}
                          ${bridge.content}
                          export default SuccessBridge
                        `,
                        resolveDir: clientRoot,
                    }
                })
                // The capture <source> elements in "how we checked": the real
                // CaptureSources, its useCaptureSources reading the committed
                // copies at the masters' own paths, as usePublicAssetUrl does here.
                builder.onResolve({ filter: /\/components\/pages\/CaptureSources\.vue$/ }, () => ({
                    path: resolve(clientRoot, 'components/pages/CaptureSources.vue'),
                    namespace: 'capture-sources',
                }))
                builder.onLoad({ filter: /.*/, namespace: 'capture-sources' }, ({ path }) => {
                    const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
                    const sources = compileScript(descriptor, {
                        id: 'capture-sources',
                        inlineTemplate: true,
                        genDefaultAs: 'CaptureSources',
                    })
                    return {
                        contents: `
                          import { captureSources as labCaptureSources } from './lib/seo/capture-variants.js'
                          function useCaptureSources() {
                            return (shot, { sizes } = {}) => labCaptureSources(shot, { sizes })
                          }
                          ${sources.content}
                          export default CaptureSources
                        `,
                        resolveDir: clientRoot,
                    }
                })
                builder.onResolve({ filter: /^~\/composables\/useProductAnalytics$/ }, () => ({
                    path: 'product-sink',
                    namespace: 'signature-page-sink',
                }))
                builder.onLoad({ filter: /.*/, namespace: 'signature-page-sink' }, () => ({
                    contents: `export function captureProductEvent(name, properties) {
                      window.productEvents.push({ name, properties })
                      return false
                    }`,
                }))
            },
        }],
        define: {
            'process.env.NODE_ENV': '"production"',
            __VUE_OPTIONS_API__: 'true',
            __VUE_PROD_DEVTOOLS__: 'false',
            __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
        },
    })
    const source = readFileSync(resolve(clientRoot, 'css/app.css'), 'utf8')
    const { css } = await postcss([tailwind({ base: clientRoot })]).process(
        source,
        { from: resolve(clientRoot, 'css/app.css') },
    )
    const fontAssets = new Map<string, Buffer>()
    for (const [, pathname] of css.matchAll(/url\(["']?(\/fonts\/[^"')]+)["']?\)/g)) {
        fontAssets.set(pathname, readFileSync(resolve(clientRoot, `public${pathname}`)))
    }
    server = createServer((request, response) => {
        const pathname = new URL(request.url || '/', 'http://localhost')
            .pathname
        const font = fontAssets.get(pathname)
        if (pathname === '/bundle.js') {
            response.setHeader('Content-Type', 'text/javascript')
            response.end(bundle.outputFiles[0].text)
        } else if (pathname === '/style.css') {
            response.setHeader('Content-Type', 'text/css')
            response.end(css)
        } else if (font) {
            response.setHeader('Content-Type', pathname.endsWith('.woff2') ? 'font/woff2' : 'font/ttf')
            response.end(font)
        } else if (pathname === '/' || pathname === '/tools/signature-maker') {
            response.setHeader('Content-Type', 'text/html; charset=utf-8')
            response.end(`<!doctype html><html lang="he" dir="rtl"><head>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <link rel="stylesheet" href="/style.css">
        </head><body><main id="app"></main><script src="/bundle.js"></script></body></html>`)
        } else {
            response.writeHead(404).end()
        }
    })
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', resolve)
    })
    const address = server.address()
    if (!address || typeof address === 'string')
        throw new Error('Missing isolated lab port')
    origin = `http://127.0.0.1:${address.port}`
    browser = await chromium.launch()
    console.info(
        JSON.stringify({
            lab: 'actual signature-maker component/page; app metadata, actor, router and product sink are doubles',
            browser: browser.version(),
            node: process.version,
            platform: process.platform,
            network: 'isolated loopback assets only',
            cpuThrottling: 'none',
        }),
    )
}, 120_000)

afterAll(async () => {
    await browser?.close()
    if (server)
        await new Promise<void>((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
        )
})

async function openTool(width = 390, deviceScaleFactor = 2, pageMode = false, engine = browser) {
    const context = await engine.newContext({
        viewport: { width, height: 844 },
        deviceScaleFactor,
        hasTouch: engine.browserType().name() !== 'firefox',
        isMobile: engine.browserType().name() !== 'firefox',
        acceptDownloads: true,
    })
    await context.route('**/*', (route) =>
        new URL(route.request().url()).origin === origin
            ? route.continue()
            : route.abort(),
    )
    await context.addInitScript(value => Reflect.set(window, 'useSignaturePage', value), pageMode)
    await context.addInitScript(() => {
        const setTimeout = window.setTimeout.bind(window)
        const timings: number[] = []
        Object.assign(window, { resizeTimings: timings })
        window.setTimeout = ((
            handler: TimerHandler,
            delay?: number,
            ...args: unknown[]
        ) => {
            if (typeof handler !== 'function' || delay !== 200)
                return setTimeout(handler, delay, ...args)
            return setTimeout(() => {
                const start = performance.now()
                handler(...args)
                timings.push(performance.now() - start)
            }, delay)
        }) as typeof window.setTimeout
    })
    const page = await context.newPage()
    await page.goto(pageMode ? `${origin}/tools/signature-maker` : origin)
    await page.waitForFunction(() => {
        const canvas = document.querySelector('canvas')
        return (
            canvas &&
            canvas.width ===
                Math.round(
                    canvas.getBoundingClientRect().width *
                        Math.min(devicePixelRatio, 3),
                )
        )
    })
    // A mounted canvas can precede font loading; keep asset traffic before the privacy observation.
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    return { page, context }
}

async function draw(
    page: Page,
    points = [
        [0.18, 0.7],
        [0.34, 0.3],
        [0.5, 0.65],
        [0.72, 0.4],
    ],
) {
    const canvas = page.locator('canvas')
    await canvas.scrollIntoViewIfNeeded()
    await page.evaluate(
        () =>
            new Promise<void>((resolve) =>
                requestAnimationFrame(() => resolve()),
            ),
    )
    const box = await canvas.boundingBox()
    if (!box) throw new Error('Signature canvas not visible')
    const session = await page.context().newCDPSession(page)
    try {
        for (const [index, [x, y]] of points.entries()) {
            await session.send('Input.dispatchTouchEvent', {
                type: index === 0 ? 'touchStart' : 'touchMove',
                touchPoints: [
                    { x: box.x + box.width * x, y: box.y + box.height * y },
                ],
            })
        }
        await session.send('Input.dispatchTouchEvent', {
            type: 'touchEnd',
            touchPoints: [],
        })
    } finally {
        await session.detach()
    }
}

async function ink(page: Page) {
    return page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Missing canvas context')
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
        let pixels = 0
        let minX = canvas.width
        let maxX = -1
        let minY = canvas.height
        let maxY = -1
        let redPixels = 0
        let darkPixels = 0
        for (let y = 0; y < canvas.height; y++) {
            for (let x = 0; x < canvas.width; x++) {
                if (data[(y * canvas.width + x) * 4 + 3] <= 8) continue
                pixels++
                const index = (y * canvas.width + x) * 4
                if (data[index] > 140 && data[index + 1] < 60) redPixels++
                if (data[index] < 70 && data[index + 1] < 70) darkPixels++
                minX = Math.min(minX, x)
                maxX = Math.max(maxX, x)
                minY = Math.min(minY, y)
                maxY = Math.max(maxY, y)
            }
        }
        return {
            pixels,
            redPixels,
            darkPixels,
            aspect: pixels ? (maxX - minX + 1) / (maxY - minY + 1) : null,
            bitmap: canvas.toDataURL(),
        }
    })
}

async function exportedPng(page: Page, transparent = true, verifyOriginalBytes = false) {
    const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', {
            name: transparent ? 'הורדה כ-PNG שקוף' : 'PNG עם רקע לבן',
            exact: true,
        }).click(),
    ])
    expect(await download.failure()).toBeNull()
    expect(download.suggestedFilename()).toBe(
        transparent ? 'signature-transparent.png' : 'signature-white.png',
    )
    const stream = await download.createReadStream()
    if (!stream) throw new Error('PNG download has no readable bytes')
    const chunks: Buffer[] = []
    for await (const chunk of stream) chunks.push(Buffer.from(chunk))
    const bytes = Buffer.concat(chunks)
    expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
    if (verifyOriginalBytes) {
        expect(await page.evaluate(base64 =>
            Reflect.get(window, 'compatibilityDownloads').urls.shift() === `data:image/png;base64,${base64}`,
        bytes.toString('base64'))).toBe(true)
    }
    return page.evaluate(async (base64) => {
        const image = new Image()
        image.src = `data:image/png;base64,${base64}`
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Missing PNG decoding context')
        context.drawImage(image, 0, 0)
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
        let transparentPixels = 0
        let inkPixels = 0
        for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] === 0) transparentPixels++
            if (
                data[i + 3] > 8 &&
                Math.min(data[i], data[i + 1], data[i + 2]) < 200
            )
                inkPixels++
        }
        return {
            width: image.width,
            height: image.height,
            transparentPixels,
            inkPixels,
        }
    }, bytes.toString('base64'))
}

async function settleResize(page: Page) {
    // The component debounces a resize by 200 ms. Observe after that boundary,
    // and then until the canvas is sized to its box again: on a loaded machine
    // (a full local preflight) the debounced callback can run after 300 ms.
    await page.waitForTimeout(300)
    await page.waitForFunction(
        () => {
            const canvas = document.querySelector('canvas')
            if (!canvas) return false
            const rect = canvas.getBoundingClientRect()
            const dpr = Math.min(devicePixelRatio, 3)
            return (
                canvas.width === Math.round(rect.width * dpr) &&
                canvas.height === Math.round(rect.height * dpr)
            )
        },
        undefined,
        { timeout: 5000 },
    )
}

describe('isolated signature-maker font assets', () => {
    it.each([
        { path: '/fonts/rubik/Rubik-Hebrew-Latin-subset.woff2', contentType: 'font/woff2' },
        { path: '/fonts/heebo/Heebo-VariableFont_wght.ttf', contentType: 'font/ttf' },
    ])('serves the real bundled $path font', async ({ path, contentType }) => {
        const response = await fetch(new URL(path, origin), { redirect: 'error' })
        expect(response.status).toBe(200)
        expect(response.headers.get('content-type')).toBe(contentType)
        const bytes = Buffer.from(await response.arrayBuffer())
        const expected = readFileSync(resolve(clientRoot, `public${path}`))
        expect(createHash('sha256').update(bytes).digest('hex'))
            .toBe(createHash('sha256').update(expected).digest('hex'))
    })
})

describe.each(['unchanged-size', 'height-only'])(
    'mobile signature-maker %s resize recovery',
    (resize) => {
        it.each([320, 360, 390])(
            'keeps drawn ink after unchanged-size and height-only resize at %ipx',
            async (width) => {
                const { page, context } = await openTool(
                    width,
                    width === 360 ? 3 : 2,
                )
                try {
                    for (let run = 1; run <= 3; run++) {
                        await page.reload()
                        await draw(page)
                        const before = await ink(page)
                        expect(before.pixels).toBeGreaterThan(50)
                        if (resize === 'unchanged-size')
                            await page.evaluate(() =>
                                window.dispatchEvent(new Event('resize')),
                            )
                        else
                            await page.setViewportSize({
                                width,
                                height: run % 2 ? 620 : 844,
                            })
                        await settleResize(page)
                        const after = await ink(page)
                        const timings = await page.evaluate(() =>
                            Reflect.get(window, 'resizeTimings'),
                        )
                        console.info(
                            JSON.stringify({
                                case: resize,
                                run,
                                width,
                                beforePixels: before.pixels,
                                afterPixels: after.pixels,
                                callbackMs: timings,
                            }),
                        )
                        expect
                            .soft(
                                after.bitmap === before.bitmap,
                                `ink preserved on ${resize}, run ${run}`,
                            )
                            .toBe(true)
                        expect
                            .soft(
                                await page
                                    .getByRole('button', {
                                        name: 'הורדה כ-PNG שקוף',
                                        exact: true,
                                    })
                                    .isEnabled(),
                            )
                            .toBe(true)
                    }
                } finally {
                    await context.close()
                }
            },
        )
    },
)

describe('mobile signature-maker drawing and export', () => {
    it.each([320, 360, 390])(
        'preserves color and aspect ratio through rotation and exports both PNGs at %ipx',
        async (width) => {
            const { page, context } = await openTool(width)
            try {
                await draw(page)
                await page
                    .getByRole('button', { name: 'צבע אדום', exact: true })
                    .click()
                await draw(page, [
                    [0.18, 0.15],
                    [0.35, 0.2],
                    [0.6, 0.15],
                ])
                const before = await ink(page)
                expect(before.redPixels).toBeGreaterThan(50)
                expect(before.darkPixels).toBeGreaterThan(50)
                for (let run = 1; run <= 3; run++) {
                    await page.setViewportSize({ width: 844, height: width })
                    await settleResize(page)
                    const landscape = await ink(page)
                    expect(landscape.pixels).toBeGreaterThan(50)
                    expect(landscape.redPixels).toBeGreaterThan(50)
                    expect(landscape.darkPixels).toBeGreaterThan(50)
                    expect(
                        Math.abs(landscape.aspect! / before.aspect! - 1),
                    ).toBeLessThan(0.02)
                    await page.setViewportSize({ width, height: 844 })
                    await settleResize(page)
                    expect((await ink(page)).bitmap === before.bitmap).toBe(
                        true,
                    )
                }
                const transparent = await exportedPng(page)
                const white = await exportedPng(page, false)
                expect(transparent.inkPixels).toBeGreaterThan(50)
                expect(transparent.transparentPixels).toBeGreaterThan(50)
                expect(white.inkPixels).toBeGreaterThan(50)
                expect(white.transparentPixels).toBe(0)
                expect([white.width, white.height]).toEqual([
                    transparent.width,
                    transparent.height,
                ])
                expect(
                    await page.evaluate(
                        () => document.documentElement.scrollWidth,
                    ),
                ).toBeLessThanOrEqual(width)
                console.info(
                    JSON.stringify({
                        case: 'rotation-export',
                        width,
                        transparent,
                        white,
                        callbackMs: await page.evaluate(() =>
                            Reflect.get(window, 'resizeTimings'),
                        ),
                    }),
                )
            } finally {
                await context.close()
            }
        },
    )

    it('handles actual DPR changes without losing the original drawing', async () => {
        const { page, context } = await openTool()
        const session = await context.newCDPSession(page)
        try {
            await draw(page)
            const before = await ink(page)
            await session.send('Emulation.setDeviceMetricsOverride', {
                width: 391,
                height: 844,
                deviceScaleFactor: 3,
                mobile: true,
            })

            await settleResize(page)
            expect(await page.evaluate(() => devicePixelRatio)).toBe(3)
            expect(
                await page
                    .locator('canvas')
                    .evaluate(
                        (canvas: HTMLCanvasElement) =>
                            canvas.width ===
                            Math.round(
                                canvas.getBoundingClientRect().width * 3,
                            ),
                    ),
            ).toBe(true)
            expect(
                Math.abs((await ink(page)).aspect! / before.aspect! - 1),
            ).toBeLessThan(0.02)
            await session.send('Emulation.clearDeviceMetricsOverride')
            await page.setViewportSize({ width: 390, height: 844 })
            await settleResize(page)
            expect((await ink(page)).pixels).toBeGreaterThan(50)
            expect((await exportedPng(page)).inkPixels).toBeGreaterThan(50)
        } finally {
            await session.detach()
            await context.close()
        }
    })

    it('does not overwrite a newer stroke, or resurrect a cleared drawing, when resize settles', async () => {
        const { page, context } = await openTool()
        try {
            await draw(page)
            await page.setViewportSize({ width: 844, height: 390 })
            await settleResize(page)
            await page
                .getByRole('button', { name: 'צבע אדום', exact: true })
                .click()
            await page.setViewportSize({ width: 360, height: 800 })
            await draw(page, [
                [0.12, 0.15],
                [0.24, 0.25],
                [0.4, 0.15],
            ])
            await settleResize(page)
            const edited = await ink(page)
            expect(edited.redPixels).toBeGreaterThan(50)
            expect(edited.darkPixels).toBeGreaterThan(50)
            await page.setViewportSize({ width: 844, height: 390 })
            await settleResize(page)
            expect((await ink(page)).redPixels).toBeGreaterThan(50)
            await page.setViewportSize({ width: 320, height: 568 })
            await page
                .getByRole('button', { name: 'ניקוי', exact: true })
                .click()
            await settleResize(page)
            expect((await ink(page)).pixels).toBe(0)
            expect(
                await page
                    .getByRole('button', {
                        name: 'הורדה כ-PNG שקוף',
                        exact: true,
                    })
                    .isDisabled(),
            ).toBe(true)
        } finally {
            await context.close()
        }
    })

    it.each([320, 360, 390])(
        'keeps the keyboard typing alternative usable across resize at %ipx',
        async (width) => {
            const { page, context } = await openTool(width)
            try {
                const typeTab = page.getByRole('tab', {
                    name: 'הקלדה',
                    exact: true,
                })
                await typeTab.focus()
                await page.keyboard.press('Space')
                const input = page.getByRole('textbox', {
                    name: 'הקלידו את שמכם לחתימה',
                })
                await input.focus()
                await page.keyboard.insertText('חתימה לבדיקה')
                expect((await ink(page)).pixels).toBeGreaterThan(50)
                await page.setViewportSize({ width, height: 480 })
                await settleResize(page)
                expect(await input.inputValue()).toBe('חתימה לבדיקה')
                await page.setViewportSize({ width: 844, height: width })
                await settleResize(page)
                const exportButton = page.getByRole('button', {
                    name: 'הורדה כ-PNG שקוף',
                    exact: true,
                })
                await exportButton.focus()
                const pending = page.waitForEvent('download')
                await page.keyboard.press('Enter')
                expect(await (await pending).failure()).toBeNull()
                expect((await exportedPng(page)).inkPixels).toBeGreaterThan(50)
                await page
                    .getByRole('button', { name: 'ניקוי', exact: true })
                    .click()
                await page.setViewportSize({ width, height: 844 })
                await settleResize(page)
                expect((await ink(page)).pixels).toBe(0)
                expect(await exportButton.isDisabled()).toBe(true)
                expect(
                    await page.evaluate(
                        () => document.documentElement.scrollWidth,
                    ),
                ).toBeLessThanOrEqual(width)
            } finally {
                await context.close()
            }
        },
    )

    it.each(['pointercancel', 'lostpointercapture'])(
        'stops drawing on %s',
        async (event) => {
            const { page, context } = await openTool()
            try {
                await draw(page)
                const canvas = page.locator('canvas')
                const box = await canvas.boundingBox()
                if (!box) throw new Error('Signature canvas not visible')
                await canvas.dispatchEvent('pointerdown', {
                    clientX: box.x + 40,
                    clientY: box.y + 40,
                    pointerId: 7,
                })
                const before = await ink(page)
                await canvas.dispatchEvent(event, { pointerId: 7 })
                await canvas.dispatchEvent('pointermove', {
                    clientX: box.x + 140,
                    clientY: box.y + 90,
                    pointerId: 7,
                })
                expect((await ink(page)).bitmap === before.bitmap).toBe(true)
            } finally {
                await context.close()
            }
        },
    )

    it('keeps fresh component and browser instances empty without sending or persisting signatures', async () => {
        const { page, context } = await openTool()
        try {
            expect(await page.evaluate(() => ({
                status: document.fonts.status,
                loadedFamilies: Array.from(document.fonts)
                    .filter(font => font.status === 'loaded')
                    .map(font => font.family),
            }))).toEqual({ status: 'loaded', loadedFamilies: expect.arrayContaining(['Rubik']) })
            const requests: string[] = []
            page.on('request', (request) => requests.push(request.url()))
            await draw(page)
            await page.setViewportSize({ width: 844, height: 390 })
            await settleResize(page)
            await exportedPng(page)
            await page.evaluate(() =>
                Reflect.get(window, 'remountSignatureMaker')(),
            )
            expect((await ink(page)).pixels).toBe(0)
            await page.setViewportSize({ width: 390, height: 844 })
            await settleResize(page)
            expect((await ink(page)).pixels).toBe(0)
            expect(requests).toEqual([])
            expect(
                await page.evaluate(() => [
                    localStorage.length,
                    sessionStorage.length,
                ]),
            ).toEqual([0, 0])
            const fresh = await openTool()
            try {
                expect((await ink(fresh.page)).pixels).toBe(0)
                expect(
                    await fresh.page
                        .getByRole('button', {
                            name: 'הורדה כ-PNG שקוף',
                            exact: true,
                        })
                        .isDisabled(),
                ).toBe(true)
            } finally {
                await fresh.context.close()
            }
        } finally {
            await context.close()
        }
    })
})

describe('export request handoff boundary', () => {
    it('never exposes the PNG download to document capture listeners', async () => {
        const { page, context } = await openTool()
        try {
            await draw(page)
            expect((await exportedPng(page)).inkPixels).toBeGreaterThan(50)
            expect(await page.evaluate(() => Reflect.get(window, 'documentPngClicks'))).toBe(0)
            expect(await page.evaluate(() => Reflect.get(window, 'downloadInsertions'))).toEqual([])
        } finally {
            await context.close()
        }
    })

    it('emits no private payload, only after a real local PNG download is initiated', async () => {
        const { page, context } = await openTool()
        try {
            expect(await page.locator('#signature-maker').getAttribute('class')).toContain('ph-no-capture')
            expect(await page.locator('#signature-maker').getAttribute('data-clarity-mask')).toBe('true')
            expect(await page.evaluate(() => Reflect.get(window, 'exportSignals'))).toEqual([])
            await draw(page)
            expect(await page.evaluate(() => Reflect.get(window, 'exportSignals'))).toEqual([])
            expect((await exportedPng(page)).inkPixels).toBeGreaterThan(50)
            expect((await exportedPng(page, false)).inkPixels).toBeGreaterThan(50)
            expect(await page.evaluate(() => Reflect.get(window, 'exportSignals'))).toEqual([
                { args: [], initiations: 1 }, { args: [], initiations: 2 },
            ])
            expect(await page.evaluate(() => Reflect.get(window, 'downloadInitiations'))).toEqual([
                { connected: false, masked: true, clarityMasked: true, localPng: true },
                { connected: false, masked: true, clarityMasked: true, localPng: true },
            ])
            expect(await page.evaluate(() => Reflect.get(window, 'downloadInsertions'))).toEqual([])
            expect(await page.locator('a[download]').count()).toBe(0)
            await page.getByRole('button', { name: 'ניקוי', exact: true }).click()
            expect((await ink(page)).pixels).toBe(0)
            expect(await page.evaluate(() => Reflect.get(window, 'exportSignals').length)).toBe(2)
        } finally {
            await context.close()
        }
    })

    it('preserves the standalone feature exit and allows a caller-owned next-step slot', async () => {
        const { page, context } = await openTool()
        try {
            expect(await page.locator('a[href="/features/digital-signature"]').count()).toBe(1)
            await page.evaluate(() => {
                Reflect.set(window, 'useNextStepSlot', true)
                Reflect.get(window, 'remountSignatureMaker')()
            })
            expect(await page.locator('[data-next-step-slot]').textContent()).toBe('Caller-owned next step')
            expect(await page.locator('a[href="/features/digital-signature"]').count()).toBe(0)
            expect((await ink(page)).pixels).toBe(0)
            expect(await page.evaluate(() => Reflect.get(window, 'exportSignals'))).toEqual([])
            await draw(page)
            expect((await exportedPng(page)).inkPixels).toBeGreaterThan(50)
        } finally {
            await context.close()
        }
    })
})

describe.each(downloadEngines)('detached PNG compatibility: $name', ({ name, engine }) => {
    let downloadBrowser: Browser
    beforeAll(async () => {
        downloadBrowser = await engine.launch({
            executablePath: name === 'firefox' ? process.env.SIGNATURE_FIREFOX_EXECUTABLE : undefined,
        })
        console.info(JSON.stringify({ downloadEngine: name, version: downloadBrowser.version() }))
    })
    afterAll(async () => { await downloadBrowser?.close() })

    it.each(['draw', 'type'])('downloads both %s PNG variants with their original bytes', async (mode) => {
        const { page, context } = await openTool(390, 2, false, downloadBrowser)
        try {
            if (mode === 'draw') {
                // Settle the canvas as draw() does, then take every point of
                // the stroke from the box measured after that frame.
                const canvas = page.locator('canvas')
                await canvas.scrollIntoViewIfNeeded()
                await canvas.hover({ position: { x: 25, y: 70 } })
                await page.evaluate(
                    () =>
                        new Promise<void>((resolve) =>
                            requestAnimationFrame(() => resolve()),
                        ),
                )
                const box = await canvas.boundingBox()
                if (!box) throw new Error('Missing real signature canvas bounds')
                await page.mouse.move(box.x + 25, box.y + 70)
                await page.mouse.down()
                await page.mouse.move(box.x + 75, box.y + 20, { steps: 8 })
                await page.mouse.move(box.x + 125, box.y + 75, { steps: 8 })
                await page.mouse.up()
                // The exports below need ink: a stroke that left none fails
                // here, at the ink check, rather than as a download that
                // never starts.
                await expect
                    .poll(async () => (await ink(page)).pixels, { timeout: 5000 })
                    .toBeGreaterThan(50)
            } else {
                await page.getByRole('tab', { name: 'הקלדה', exact: true }).click()
                await page.locator('input[type="text"]').fill('Synthetic compatibility')
            }
            await page.evaluate(() => {
                const click = HTMLAnchorElement.prototype.click
                const urls: string[] = []
                const anchors: HTMLAnchorElement[] = []
                Reflect.set(window, 'compatibilityDownloads', { urls, anchors })
                HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
                    if (this.hasAttribute('download')) {
                        urls.push(this.href)
                        anchors.push(this)
                    }
                    return Reflect.apply(click, this, [])
                }
            })
            for (const transparent of [true, false]) {
                const pixels = await exportedPng(page, transparent, true)
                expect(pixels.inkPixels).toBeGreaterThan(50)
                expect(pixels.transparentPixels > 0).toBe(transparent)
            }
            expect(await page.evaluate(() => Reflect.get(window, 'compatibilityDownloads').anchors.every(
                (anchor: HTMLAnchorElement) => !anchor.isConnected && !anchor.hasAttribute('href'),
            ))).toBe(true)
            expect(await page.evaluate(() => Reflect.get(window, 'documentPngClicks'))).toBe(0)
            expect(await page.evaluate(() => Reflect.get(window, 'exportSignals'))).toEqual([
                { args: [], initiations: 1 }, { args: [], initiations: 2 },
            ])
        } finally {
            await context.close()
        }
    })
})

// Explicit fixture mode: use the pinned npm clarity-js build, never a live tag/CDN.
describe.skipIf(!clarityBundle)('real Clarity 0.8.68 encoded payload', () => {
    it.each(['draw', 'type'])('keeps %s signatures out while recording ordinary clicks', async (mode) => {
        const source = readFileSync(clarityBundle!, 'utf8')
        expect(createHash('sha256').update(source).digest('hex')).toBe(clarityBundleHash)
        const { page, context } = await openTool()
        try {
            await page.addScriptTag({ content: `(() => {
              const exports = {};
              ${source}
              window.actualClarity = exports.clarity;
              window.clarityPayloads = [];
              exports.clarity.start({
                projectId: 'synthetic-signature-015', delay: 100, content: true,
                upload: payload => window.clarityPayloads.push(JSON.parse(payload)),
              });
            })()` })
            await page.waitForFunction(() => Reflect.get(window, 'clarityPayloads').some((payload: { p?: unknown[] }) => payload.p?.length))
            await page.evaluate(() => {
                const link = document.createElement('a')
                link.href = '/public-recorder-control'
                link.textContent = 'Public recorder control'
                link.addEventListener('click', event => event.preventDefault())
                document.body.appendChild(link)
            })
            await page.getByRole('link', { name: 'Public recorder control' }).click()
            if (mode === 'draw') await draw(page)
            else {
                await page.getByRole('tab', { name: 'הקלדה', exact: true }).click()
                await page.locator('#signature-maker input[type="text"]').fill('SYNTHETIC-PRIVATE-015')
            }
            expect((await exportedPng(page)).inkPixels).toBeGreaterThan(50)
            expect((await exportedPng(page, false)).inkPixels).toBeGreaterThan(50)
            await page.waitForFunction(() => Reflect.get(window, 'clarityPayloads').some(
                (payload: { a?: unknown[][] }) => payload.a?.some(event => event[1] === 9 && JSON.stringify(event).includes('/public-recorder-control')),
            ))
            // Drain the asynchronous encoder before examining every emitted payload.
            await page.evaluate(async () => {
                await Reflect.get(window, 'actualClarity').schedule(() => Promise.resolve())
                Reflect.get(window, 'actualClarity').stop()
            })
            const result = await page.evaluate(() => {
                const payloads = Reflect.get(window, 'clarityPayloads')
                const encoded = JSON.stringify(payloads)
                return {
                    payloads: payloads.length,
                    nativeInitiations: Reflect.get(window, 'downloadInitiations').length,
                    hasReplay: payloads.some((payload: { p?: unknown[] }) => payload.p?.length),
                    clickCount: payloads.flatMap((payload: { a?: unknown[][] }) => payload.a || []).filter((event: unknown[]) => event[1] === 9).length,
                    containsPng: encoded.includes('data:image/png') || encoded.includes('iVBORw0KGgo'),
                    containsTypedName: encoded.includes('SYNTHETIC-PRIVATE-015'),
                }
            })
            console.info(JSON.stringify({ recorder: 'clarity-js@0.8.68', mode, ...result }))
            expect(result.payloads).toBeGreaterThan(0)
            expect(result.nativeInitiations).toBe(2)
            expect(result.hasReplay).toBe(true)
            expect(result.clickCount).toBeGreaterThan(1)
            expect(result.containsPng).toBe(false)
            expect(result.containsTypedName).toBe(false)
        } finally {
            await context.close()
        }
    })
})

describe('actual optional handoff page layout', () => {
    it.each([320, 390, 1280])('preserves export, focus and optional CTA at %ipx', async (width) => {
        const { page, context } = await openTool(width, 2, true)
        try {
            const panel = page.getByTestId('signature-maker-handoff')
            expect(await panel.count()).toBe(0)
            await draw(page)
            const before = await ink(page)
            const download = page.getByRole('button', { name: 'הורדה כ-PNG שקוף', exact: true })
            await download.scrollIntoViewIfNeeded()
            await download.focus()
            const scrollBefore = await page.evaluate(() => window.scrollY)
            expect((await exportedPng(page)).inkPixels).toBeGreaterThan(50)
            await panel.waitFor({ state: 'visible' })
            expect(await download.evaluate(element => element === document.activeElement)).toBe(true)
            expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThanOrEqual(1)
            expect((await ink(page)).bitmap).toBe(before.bitmap)
            expect(page.url()).toBe(`${origin}/tools/signature-maker`)
            expect(await page.evaluate(() => Reflect.get(window, 'activatedRoutes'))).toEqual([])
            expect(await page.evaluate(() => Reflect.get(window, 'productEvents'))).toEqual([
                { name: 'signature_maker_export_requested', properties: { contract: 'signature-maker-handoff-v1' } },
            ])
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
            expect(await panel.evaluate(element => {
                const bounds = element.getBoundingClientRect()
                return [...element.querySelectorAll('a')].every(link => {
                    const box = link.getBoundingClientRect()
                    return box.height >= 44 && box.width >= 44 && box.left >= bounds.left && box.right <= bounds.right
                })
            })).toBe(true)
            await panel.scrollIntoViewIfNeeded()
            if (process.env.SIGNATURE_HANDOFF_ARTIFACT_DIR) {
                await page.screenshot({
                    path: resolve(process.env.SIGNATURE_HANDOFF_ARTIFACT_DIR, `handoff-${width}.png`),
                })
            }
            await page.getByTestId('signature-maker-business-start').click()
            expect(await page.evaluate(() => Reflect.get(window, 'activatedRoutes'))).toEqual([
                '/register?template=work-completion-confirmation-form-template&ref=tools_signature_maker',
            ])
            expect(await page.evaluate(() => Reflect.get(window, 'productEvents'))).toEqual([
                { name: 'signature_maker_export_requested', properties: { contract: 'signature-maker-handoff-v1' } },
                { name: 'signature_maker_business_handoff_selected', properties: {
                    contract: 'signature-maker-handoff-v1', placement: 'post_export',
                } },
            ])
            await page.getByRole('button', { name: 'ניקוי', exact: true }).click()
            expect(await panel.count()).toBe(1)
            expect((await ink(page)).pixels).toBe(0)
            await page.reload()
            expect(await panel.count()).toBe(0)
            expect(await page.evaluate(() => Reflect.get(window, 'productEvents'))).toEqual([])
        } finally {
            await context.close()
        }
    })
})

// Fault injection is separate from the real Chromium positive-path matrix.
describe('unavailable canvas context fixtures', () => {
    it('reports download initiation failure without a signal or retained private URL, then retries', async () => {
        const { page, context } = await openTool()
        try {
            await draw(page)
            const before = await ink(page)
            await page.evaluate(() => {
                const original = HTMLAnchorElement.prototype.click
                HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
                    Reflect.set(window, 'failedDownloadAnchor', this)
                    throw new Error('Synthetic download initiation failure')
                }
                Reflect.set(window, 'restoreDownloadClick', () => { HTMLAnchorElement.prototype.click = original })
            })
            await page.getByRole('button', { name: 'הורדה כ-PNG שקוף', exact: true }).click()
            expect(await page.getByRole('alert').textContent()).toContain('נסו להוריד שוב')
            expect((await ink(page)).bitmap).toBe(before.bitmap)
            expect(await page.evaluate(() => Reflect.get(window, 'exportSignals'))).toEqual([])
            expect(await page.evaluate(() => {
                const anchor = Reflect.get(window, 'failedDownloadAnchor')
                return { connected: anchor.isConnected, href: anchor.getAttribute('href') }
            })).toEqual({ connected: false, href: null })
            await page.evaluate(() => Reflect.get(window, 'restoreDownloadClick')())
            expect((await exportedPng(page)).inkPixels).toBeGreaterThan(50)
            expect(await page.getByRole('alert').count()).toBe(0)
            expect(await page.evaluate(() => Reflect.get(window, 'exportSignals'))).toEqual([
                { args: [], initiations: 1 },
            ])
        } finally {
            await context.close()
        }
    })

    it.each(['draw', 'type'])(
        'recovers from an unavailable initial context using %s',
        async (mode) => {
            const { page, context } = await openTool()
            const errors: string[] = []
            page.on('pageerror', (error) => errors.push(error.message))
            try {
                await page.evaluate(() => {
                    const original = HTMLCanvasElement.prototype.getContext
                    HTMLCanvasElement.prototype.getContext = function (
                        this: HTMLCanvasElement,
                        ...args
                    ) {
                        if (args[0] === '2d') return null
                        return Reflect.apply(original, this, args)
                    } as typeof original
                    Object.assign(window, {
                        restoreCanvasContext: () => {
                            HTMLCanvasElement.prototype.getContext = original
                        },
                    })
                    Reflect.get(window, 'remountSignatureMaker')()
                })
                expect(await page.getByRole('alert').count()).toBe(1)
                expect(
                    await page
                        .getByRole('button', {
                            name: 'הורדה כ-PNG שקוף',
                            exact: true,
                        })
                        .isDisabled(),
                ).toBe(true)
                await page.evaluate(() =>
                    Reflect.get(window, 'restoreCanvasContext')(),
                )
                expect((await ink(page)).pixels).toBe(0)
                if (mode === 'draw') await draw(page)
                else {
                    await page
                        .getByRole('tab', { name: 'הקלדה', exact: true })
                        .click()
                    await page
                        .getByRole('textbox', { name: 'הקלידו את שמכם לחתימה' })
                        .fill('חתימה לבדיקה')
                }
                expect(errors).toEqual([])
                expect(await page.getByRole('alert').count()).toBe(0)
                expect((await exportedPng(page)).inkPixels).toBeGreaterThan(50)
            } finally {
                await context.close()
            }
        },
    )

    it.each([
        ['snapshot', 'resize'],
        ['snapshot', 'pointerdown'],
        ['existing', 'resize'],
        ['existing', 'pointerdown'],
    ])(
        'handles a null %s context during %s without losing ink',
        async (target, trigger) => {
            const { page, context } = await openTool()
            const errors: string[] = []
            page.on('pageerror', (error) => errors.push(error.message))
            page.on('console', (message) => {
                if (
                    message.type() === 'error' &&
                    message.location().url.endsWith('/bundle.js')
                )
                    errors.push(message.text())
            })
            try {
                await draw(page)
                const before = await ink(page)
                expect(before.pixels).toBeGreaterThan(50)
                await page.evaluate(
                    ({ target, trigger }) => {
                        const canvas = document.querySelector('canvas')!
                        const original = HTMLCanvasElement.prototype.getContext
                        HTMLCanvasElement.prototype.getContext = function (
                            this: HTMLCanvasElement,
                            ...args
                        ) {
                            if (
                                args[0] === '2d' &&
                                (target === 'snapshot'
                                    ? this !== canvas
                                    : this === canvas)
                            )
                                return null
                            return Reflect.apply(original, this, args)
                        } as typeof original
                        Object.assign(window, {
                            restoreCanvasContext: () => {
                                HTMLCanvasElement.prototype.getContext =
                                    original
                            },
                        })
                        canvas.style.width = '80%'
                        if (trigger === 'resize') {
                            window.dispatchEvent(new Event('resize'))
                        } else {
                            const rect = canvas.getBoundingClientRect()
                            canvas.dispatchEvent(
                                new PointerEvent('pointerdown', {
                                    clientX: rect.left + 20,
                                    clientY: rect.top + 20,
                                    pointerId: 7,
                                }),
                            )
                            canvas.dispatchEvent(
                                new PointerEvent('pointerup', { pointerId: 7 }),
                            )
                        }
                    },
                    { target, trigger },
                )
                if (target === 'snapshot') {
                    // Wait for the handler's visible answer rather than a fixed
                    // delay: with timers coalesced (an idle machine at night),
                    // the 200 ms debounce could fire after the context was
                    // restored, and the test then observed a normal resize.
                    await expect
                        .poll(() => page.getByRole('alert').count(), { timeout: 5000 })
                        .toBe(1)
                } else {
                    await settleResize(page)
                }
                await page.evaluate(() =>
                    Reflect.get(window, 'restoreCanvasContext')(),
                )
                const after = await ink(page)
                console.info(
                    JSON.stringify({
                        fixture: 'null-context',
                        target,
                        trigger,
                        beforePixels: before.pixels,
                        afterPixels: after.pixels,
                        errors,
                    }),
                )
                expect(errors).toEqual([])
                expect(after.pixels).toBeGreaterThan(50)
                if (target === 'snapshot') {
                    expect(after.bitmap === before.bitmap).toBe(true)
                    expect(await page.getByRole('alert').count()).toBe(1)
                }
                expect((await exportedPng(page)).inkPixels).toBeGreaterThan(50)
                await draw(page)
                await settleResize(page)
                expect(await page.getByRole('alert').count()).toBe(0)
                expect((await ink(page)).pixels).toBeGreaterThan(50)
            } finally {
                await context.close()
            }
        },
    )

    it('reports a failed PNG allocation without downloading or discarding the drawing', async () => {
        const { page, context } = await openTool()
        const errors: string[] = []
        const downloads: string[] = []
        page.on('pageerror', (error) => errors.push(error.message))
        page.on('console', (message) => {
            if (
                message.type() === 'error' &&
                message.location().url.endsWith('/bundle.js')
            )
                errors.push(message.text())
        })
        page.on('download', (download) =>
            downloads.push(download.suggestedFilename()),
        )
        try {
            await draw(page)
            const before = await ink(page)
            await page.evaluate(() => {
                const original = HTMLCanvasElement.prototype.getContext
                HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args) {
                    if (args[0] === '2d' && !this.isConnected) return null
                    return Reflect.apply(original, this, args)
                } as typeof original
                Object.assign(window, {
                    restoreCanvasContext: () => {
                        HTMLCanvasElement.prototype.getContext = original
                    },
                })
            })
            await page
                .getByRole('button', { name: 'הורדה כ-PNG שקוף', exact: true })
                .click()
            expect.soft(errors).toEqual([])
            expect.soft(downloads).toEqual([])
            expect.soft(await page.evaluate(() => Reflect.get(window, 'exportSignals'))).toEqual([])
            expect.soft((await ink(page)).bitmap === before.bitmap).toBe(true)
            expect.soft(await page.getByRole('alert').count()).toBe(1)
            await page.evaluate(() =>
                Reflect.get(window, 'restoreCanvasContext')(),
            )
            expect((await exportedPng(page)).inkPixels).toBeGreaterThan(50)
            expect(await page.getByRole('alert').count()).toBe(0)
            expect(await page.evaluate(() => Reflect.get(window, 'exportSignals'))).toEqual([
                { args: [], initiations: 1 },
            ])
        } finally {
            await context.close()
        }
    })
})
