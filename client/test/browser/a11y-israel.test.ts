import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, firefox, webkit, type Browser, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { basename, dirname, resolve } from 'node:path'
import { compileScript, compileTemplate, parse } from '@vue/compiler-sfc'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { auditPage, WCAG_TAGS } from '../../scripts/a11y/browser-audit.mjs'

const clientRoot = resolve(__dirname, '../..')
const browserName = process.env.PLAYWRIGHT_BROWSER || 'chromium'
const engine = new Map([['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]).get(browserName)
if (!engine) throw new Error(`Unsupported accessibility test browser: ${browserName}`)
let browser: Browser
let bundle: string
let styles: string
const componentStyles: string[] = []

beforeAll(async () => {
    const result = await build({
        stdin: {
            resolveDir: clientRoot,
            contents: `
        import * as Vue from 'vue'
        import SkipLink from './components/accessibility/SkipLink.vue'
        import AccessibleField from './components/accessibility/AccessibleField.vue'
        import ModalDialog from './components/accessibility/ModalDialog.vue'
        import InputWrapper from './components/forms/core/components/InputWrapper.vue'
        import HasError from './components/forms/core/validation/HasError.vue'
        import UModal from '@nuxt/ui/components/Modal.vue'
        import Errors from './composables/lib/vForm/Errors.js'
        import he from './i18n/lang/he.json'
        import en from './i18n/lang/en.json'
        const { createApp, h, ref, reactive } = Vue
        const language = document.documentElement.lang
        const messages = language === 'he' ? he : en
        const t = key => key.split('.').reduce((value, part) => value?.[part], messages) || key
        const fixtureErrors = []
        Object.assign(globalThis, Vue, {
          fixtureErrors,
          useI18n: () => ({ t, locale: ref(language) }),
          useRuntimeConfig: () => ({ public: { defaultDirection: document.documentElement.dir } }),
          useNuxtApp: () => ({ hook: () => () => {} }),
        })
        const app = createApp({
          setup() {
            const open = ref(false)
            const draft = ref('')
            const form = reactive({ email: '', errors: new Errors() })
            return () => h('div', [
              h(SkipLink),
              h('nav', { id: 'primary-navigation', tabindex: -1, 'aria-label': t('accessibility.primary_navigation') }, [
                h('a', { href: '#main' }, 'Formy'),
              ]),
              h('main', { id: 'main', tabindex: -1 }, [
                h('h1', 'בדיקת רכיבי נגישות'),
                h(AccessibleField, {
                  name: 'email', label: 'כתובת דוא"ל', help: 'כתובת לחזרה אליכם',
                  form, nativeType: 'email', dir: 'ltr', autocomplete: 'email', required: true,
                }),
                h('button', { type: 'button', id: 'validate', onClick: () => form.errors.set('email', 'יש להזין כתובת תקינה') }, 'בדיקת שגיאה'),
                h('button', { type: 'button', id: 'open-dialog', onClick: () => { open.value = true } }, 'פתיחת פרטים'),
                h('a', { href: '/guide.PDF?download=1' }, 'מדריך להורדה'),
                h(ModalDialog, {
                  open: open.value, 'onUpdate:open': value => { open.value = value },
                  title: 'פרטי הפעולה', description: 'אפשר לעיין בפרטים בלי לשנות נתונים.',
                  transition: false,
                }, {
                  body: () => [
                    h('label', { for: 'dialog-draft' }, 'טיוטה'),
                    h('input', { id: 'dialog-draft', value: draft.value, onInput: event => { draft.value = event.target.value } }),
                    h('button', { type: 'button', id: 'dialog-done', onClick: () => { open.value = false } }, 'סיום'),
                  ],
                }),
              ]),
            ])
          },
        })
        app.component('UModal', UModal)
        app.component('InputWrapper', InputWrapper)
        app.component('HasError', HasError)
        app.component('VTransition', { setup: (_, { slots }) => () => slots.default?.() })
        app.component('Icon', { setup: () => () => h('span', { 'aria-hidden': 'true' }) })
        app.config.globalProperties.$t = t
        app.config.errorHandler = error => fixtureErrors.push(error.message)
        app.mount('#app')
      `,
        },
        bundle: true,
        write: false,
        format: 'iife',
        define: {
            'process.env.NODE_ENV': '"production"',
            'import.meta.client': 'true',
            'import.meta.server': 'false',
            __VUE_OPTIONS_API__: 'true',
            __VUE_PROD_DEVTOOLS__: 'false',
            __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
        },
        plugins: [
            {
                name: 'real-accessibility-primitives',
                setup(builder) {
                    builder.onResolve(
                        { filter: /^#build\/ui\/modal$/ },
                        () => ({
                            path: resolve(
                                clientRoot,
                                'node_modules/@nuxt/ui/.nuxt/ui/modal.ts',
                            ),
                        }),
                    )
                    builder.onResolve({ filter: /^#imports$/ }, () => ({
                        path: 'imports',
                        namespace: 'nuxt-fixture',
                    }))
                    builder.onResolve(
                        { filter: /^#build\/app\.config$/ },
                        () => ({ path: 'config', namespace: 'nuxt-fixture' }),
                    )
                    // Keep UModal/Reka's actual focus/ARIA behavior; only presentation dependencies are replaced.
                    builder.onResolve({ filter: /^\.\/Button\.vue$/ }, () => ({
                        path: 'button',
                        namespace: 'nuxt-fixture',
                    }))
                    builder.onResolve(
                        { filter: /BlockMediaLayout\.vue$/ },
                        () => ({ path: 'media', namespace: 'nuxt-fixture' }),
                    )
                    builder.onLoad(
                        { filter: /.*/, namespace: 'nuxt-fixture' },
                        ({ path }) => ({
                            resolveDir: clientRoot,
                            contents:
                                path === 'imports'
                                    ? 'export const useAppConfig = () => ({ ui: { icons: {} } })'
                                    : path === 'config'
                                      ? 'export default { ui: { tv: {} } }'
                                      : path === 'button'
                                        ? `import { h } from 'vue'; export default { setup: (_, { attrs }) => () => h('button', { ...attrs, type: 'button' }, '×') }`
                                        : 'export default { render: () => null }',
                        }),
                    )
                    builder.onResolve({ filter: /^~\// }, ({ path, kind }) =>
                        builder.resolve(resolve(clientRoot, path.slice(2)), {
                            resolveDir: clientRoot,
                            kind,
                        }),
                    )
                    builder.onLoad({ filter: /\.vue$/ }, ({ path }) => {
                        const { descriptor } = parse(
                            readFileSync(path, 'utf8'),
                            { filename: path },
                        )
                        const id = `a11y-${basename(path, '.vue')}`
                        const script = compileScript(descriptor, {
                            id,
                            genDefaultAs: 'Component',
                        })
                        const template = compileTemplate({
                            source: descriptor.template!.content,
                            filename: path,
                            id,
                            compilerOptions: {
                                bindingMetadata: script.bindings,
                            },
                        })
                        if (template.errors.length)
                            throw new Error(template.errors.join('\n'))
                        const autoImports = [
                            'computed',
                            'ref',
                            'watch',
                            'inject',
                            'unref',
                            'useId',
                            'useSlots',
                            'nextTick',
                            'onMounted',
                            'onBeforeUnmount',
                        ].filter(
                            (name) =>
                                !script.imports?.[name] &&
                                !script.bindings?.[name],
                        )
                        componentStyles.push(
                            ...descriptor.styles.map((style) => style.content),
                        )
                        return {
                            contents: `import { ${autoImports.join(', ')} } from 'vue'\n${script.content}\n${template.code}\nComponent.render = render\nexport default Component`,
                            resolveDir: dirname(path),
                        }
                    })
                },
            },
        ],
    })
    bundle = result.outputFiles[0].text
    const cssPath = resolve(clientRoot, 'css/app.css')
    styles = (
        await postcss([tailwind({ base: clientRoot })]).process(
            readFileSync(cssPath, 'utf8'),
            { from: cssPath },
        )
    ).css
    styles += componentStyles.join('\n')
    styles += `:root { --ui-bg: #fff; --ui-bg-elevated: #fff; --ui-text-highlighted: #15151c;
    --ui-text-muted: #52526a; --ui-border: #dcdce4; }
    body { background: white; color: #25252f; margin: 0; }
    main { max-inline-size: 40rem; margin-inline: auto; padding: 1rem; }
    nav { padding: 1rem; } #validate, #open-dialog { margin: 1rem; }`
    browser = await engine.launch()
}, 120_000)

afterAll(async () => {
    await browser?.close()
})

async function fixture(width = 1280, language = 'he') {
    const context = await browser.newContext({
        viewport: { width, height: 900 },
        reducedMotion: 'reduce',
    })
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/*', (route) => {
        if (route.request().resourceType() !== 'document') return route.abort()
        return route.fulfill({
            contentType: 'text/html; charset=utf-8',
            body: `<!doctype html><html lang="${language}" dir="${language === 'he' ? 'rtl' : 'ltr'}">
        <head><meta charset="utf-8"><title>בדיקת נגישות</title><style>${styles}</style></head>
        <body><div id="app"></div><script>${bundle}</script></body></html>`,
        })
    })
    await page.goto('http://127.0.0.1/a11y-fixture')
    await page.locator('#open-dialog').waitFor()
    expect(errors).toEqual([])
    expect(
        await page.evaluate(() => Reflect.get(window, 'fixtureErrors')),
    ).toEqual([])
    return page
}

async function expectNoAxeViolations(page: Page) {
    const result = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(
        result.violations.map(({ id, nodes }) => ({
            id,
            targets: nodes.map((node) => node.target),
        })),
    ).toEqual([])
}

describe('actual Hebrew/RTL accessibility primitives', () => {
    it.each([320, 1280])(
        'moves keyboard focus through visible bypass targets at %ipx',
        async (width) => {
            const page = await fixture(width)
            try {
                await page.keyboard.press('Tab')
                const skip = page.locator('[data-a11y-skip="main"]')
                expect(
                    await skip.evaluate(
                        (node) => node === document.activeElement,
                    ),
                ).toBe(true)
                const bounds = (await skip.boundingBox())!
                expect(bounds.width).toBeGreaterThan(1)
                expect(bounds.x).toBeGreaterThanOrEqual(0)
                expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
                await page.keyboard.press('Enter')
                expect(
                    await page
                        .locator('#main')
                        .evaluate((node) => node === document.activeElement),
                ).toBe(true)
                await page.locator('[data-a11y-skip="navigation"]').focus()
                await page.keyboard.press('Enter')
                expect(
                    await page
                        .locator('#primary-navigation')
                        .evaluate((node) => node === document.activeElement),
                ).toBe(true)
                expect(
                    await page.evaluate(
                        () =>
                            document.documentElement.scrollWidth <= innerWidth,
                    ),
                ).toBe(true)
                await expectNoAxeViolations(page)
            } finally {
                await page.context().close()
            }
        },
    )

    it('keeps the real modal named, traps both Tab directions, dismisses with Escape and restores the external trigger', async () => {
        const page = await fixture(320)
        try {
            await page.locator('#open-dialog').focus()
            await page.keyboard.press('Enter')
            const dialog = page.getByRole('dialog', {
                name: 'פרטי הפעולה',
                exact: true,
            })
            await dialog.waitFor()
            expect(await dialog.getAttribute('aria-describedby')).toBeTruthy()
            await dialog.getByLabel('טיוטה').fill('טיוטה שלא נשמרה')
            for (const key of ['Tab', 'Shift+Tab']) {
                for (let i = 0; i < 5; i++) {
                    await page.keyboard.press(key)
                    expect(
                        await dialog.evaluate((node) =>
                            node.contains(document.activeElement),
                        ),
                    ).toBe(true)
                }
            }
            await expectNoAxeViolations(page)
            await page.keyboard.press('Escape')
            await dialog.waitFor({ state: 'hidden' })
            expect(
                await page
                    .locator('#open-dialog')
                    .evaluate((node) => node === document.activeElement),
            ).toBe(true)
            await page.keyboard.press('Enter')
            expect(await dialog.getByLabel('טיוטה').inputValue()).toBe(
                'טיוטה שלא נשמרה',
            )
            await dialog
                .getByRole('button', { name: 'סגירה', exact: true })
                .click()
            await dialog.waitFor({ state: 'hidden' })
            expect(
                await page
                    .locator('#open-dialog')
                    .evaluate((node) => node === document.activeElement),
            ).toBe(true)
        } finally {
            await page.context().close()
        }
    })

    it('exposes real field errors and keeps them readable instead of relying on a red border', async () => {
        const page = await fixture()
        try {
            const field = page.getByLabel('כתובת דוא"ל', { exact: true })
            await page.locator('#validate').click()
            expect(await field.getAttribute('aria-invalid')).toBe('true')
            expect(await page.getByRole('alert').innerText()).toContain(
                'יש להזין כתובת תקינה',
            )
            await expectNoAxeViolations(page)
            await field.fill('reader@example.test')
            expect(await field.getAttribute('aria-invalid')).toBeNull()
        } finally {
            await page.context().close()
        }
    })

    it('retains the shared 2px outline in forced colors and supports LTR bypass', async () => {
        const page = await fixture(320, 'en')
        try {
            await page.emulateMedia({ forcedColors: 'active' })
            await page.locator('#open-dialog').focus()
            const outline = await page
                .locator('#open-dialog')
                .evaluate((node) => ({
                    width: getComputedStyle(node).outlineWidth,
                    style: getComputedStyle(node).outlineStyle,
                    color: getComputedStyle(node).outlineColor,
                }))
            expect(outline.width).toBe('2px')
            expect(outline.style).toBe('solid')
            expect(outline.color).not.toBe('rgba(0, 0, 0, 0)')
            await page.locator('[data-a11y-skip="main"]').focus()
            await page.keyboard.press('Enter')
            expect(
                await page
                    .locator('#main')
                    .evaluate((node) => node === document.activeElement),
            ).toBe(true)
        } finally {
            await page.context().close()
        }
    })
})

describe('route audit uses the rendered DOM and never passes unaudited navigation', () => {
    it('audits a real rendered fixture and inventories query-string document downloads', async () => {
        const page = await fixture()
        try {
            const report = await auditPage(page, {
                url: 'http://127.0.0.1/a11y-fixture',
            })
            expect(report.violations).toEqual([])
            expect(report.checks.every((check) => check.passed)).toBe(true)
            expect(report.observations.documents).toEqual([
                expect.objectContaining({
                    href: 'http://127.0.0.1/guide.PDF?download=1',
                    status: 'manual-review-required',
                }),
            ])
            expect(report.engine.version).toBeTruthy()
            expect(report).toHaveProperty('incomplete')
        } finally {
            await page.context().close()
        }
    })

    it('waits for Nuxt hydration instead of scanning a temporary SSR fallback', async () => {
        const context = await browser.newContext()
        const page = await context.newPage()
        try {
            await page.route('**/*', (route) =>
                route.fulfill({
                    contentType: 'text/html; charset=utf-8',
                    body: `<!doctype html><html lang="he" dir="rtl"><head><title>בדיקת טעינה</title></head>
                <body><div id="__nuxt"><main>Loading</main></div><script>
                const root = document.getElementById('__nuxt')
                root.__vue_app__ = { $nuxt: { isHydrating: true } }
                setTimeout(() => {
                    root.innerHTML = '<a href="#main" data-a11y-skip="main">דלג לתוכן</a><main id="main" tabindex="-1"><h1>תוכן טעון</h1></main>'
                    root.__vue_app__.$nuxt.isHydrating = false
                }, 500)
                </script></body></html>`,
                }),
            )
            const report = await auditPage(page, {
                url: 'http://127.0.0.1/hydration',
            })
            expect(report.checks.every((check) => check.passed)).toBe(true)
            expect(report.violations).toEqual([])
            expect(await page.locator('h1').innerText()).toBe('תוכן טעון')
        } finally {
            await context.close()
        }
    })

    it('rejects a bypass link that can only be focused programmatically', async () => {
        const context = await browser.newContext()
        const page = await context.newPage()
        try {
            await page.route('**/*', (route) =>
                route.fulfill({
                    contentType: 'text/html; charset=utf-8',
                    body: '<!doctype html><html lang="he" dir="rtl"><head><title>בדיקה</title></head><body><a href="#main" data-a11y-skip="main" tabindex="-1">דלג לתוכן</a><main id="main" tabindex="-1"><h1>תוכן</h1></main></body></html>',
                }),
            )
            const report = await auditPage(page, {
                url: 'http://127.0.0.1/untabbable',
            })
            expect(
                report.checks.find(
                    (check) => check.id === 'main-skip-link-in-tab-order',
                )?.passed,
            ).toBe(false)
            expect(
                report.checks.find(
                    (check) => check.id === 'main-skip-link-moves-focus',
                )?.passed,
            ).toBe(true)
        } finally {
            await context.close()
        }
    })

    it('reports actual duplicate IDs and unnamed controls', async () => {
        const context = await browser.newContext()
        const page = await context.newPage()
        try {
            await page.route('**/*', (route) =>
                route.fulfill({
                    contentType: 'text/html; charset=utf-8',
                    body: '<!doctype html><html lang="he" dir="rtl"><head><title>בדיקה</title></head><body><main><h1>בדיקה</h1><input id="duplicate"><input id="duplicate"></main></body></html>',
                }),
            )
            const report = await auditPage(page, {
                url: 'http://127.0.0.1/invalid',
            })
            expect(
                report.checks.find((check) => check.id === 'unique-dom-ids')
                    ?.passed,
            ).toBe(false)
            expect(
                report.checks.find((check) => check.id === 'main-skip-link')
                    ?.passed,
            ).toBe(false)
            expect(
                report.violations.some((violation) => violation.id === 'label'),
            ).toBe(true)
        } finally {
            await context.close()
        }
    })

    it('rejects server/client redirects and HTTP errors rather than auditing the wrong page', async () => {
        const context = await browser.newContext()
        const page = await context.newPage()
        const server = createServer((request, response) => {
            if (request.url === '/home')
                response.writeHead(302, { location: '/login' }).end()
            else if (request.url === '/client-home')
                response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`
                    <main>Loading</main><script>
                    setTimeout(() => {
                        history.replaceState(null, '', '/login')
                        document.querySelector('main').id = 'loaded'
                    }, 25)
                    </script>
                `)
            else
                response
                    .writeHead(request.url === '/missing' ? 404 : 200, {
                        'Content-Type': 'text/html; charset=utf-8',
                    })
                    .end('<main>Login</main>')
        }).listen(0, '127.0.0.1')
        await once(server, 'listening')
        try {
            const address = server.address()
            if (!address || typeof address === 'string')
                throw new Error('Expected a local TCP server.')
            const origin = `http://127.0.0.1:${address.port}`
            await expect(
                auditPage(page, { url: `${origin}/home` }),
            ).rejects.toThrow('Unexpected redirect')
            await expect(
                auditPage(page, { url: `${origin}/missing` }),
            ).rejects.toThrow('HTTP 404')
            await expect(
                auditPage(page, {
                    url: `${origin}/client-home`,
                    readySelector: '#loaded',
                }),
            ).rejects.toThrow('Unexpected redirect')
        } finally {
            await context.close()
            await new Promise<void>((resolve, reject) =>
                server.close((error) => (error ? reject(error) : resolve())),
            )
        }
    })

    it('persists honest CLI reports and exit codes for passes, unaudited routes and missing browsers', async () => {
        const directory = mkdtempSync(resolve(tmpdir(), 'formy-a11y-cli-'))
        const server = createServer((request, response) => {
            response.writeHead(request.url === '/missing' ? 404 : 200, {
                'Content-Type': 'text/html; charset=utf-8',
            }).end(`
        <!doctype html><html lang="he" dir="rtl"><head><title>בדיקה</title>
        <style>[data-a11y-skip] { position: fixed; top: 1rem; right: 1rem; clip-path: inset(50%); }
        [data-a11y-skip]:focus { clip-path: none; background: white; color: black; }</style>
        </head><body><a href="#main" data-a11y-skip="main">דלג לתוכן מרכזי</a>
        <main id="main" tabindex="-1"><h1>בדיקת נגישות</h1></main></body></html>
      `)
        }).listen(0, '127.0.0.1')
        await once(server, 'listening')
        const execute = (args: string[], env: Record<string, string> = {}) =>
            new Promise<{ code: number; output: string }>((resolve, reject) => {
                const child = spawn(
                    process.execPath,
                    ['scripts/a11y-check.mjs', ...args],
                    {
                        cwd: clientRoot,
                        env: { ...process.env, ...env },
                        stdio: ['ignore', 'pipe', 'pipe'],
                    },
                )
                let output = ''
                child.stdout.on('data', (chunk) => {
                    output += chunk
                })
                child.stderr.on('data', (chunk) => {
                    output += chunk
                })
                child.once('error', reject)
                child.once('close', (code, signal) => {
                    if (code === null)
                        reject(new Error(`Audit terminated by ${signal}`))
                    else resolve({ code, output })
                })
            })
        try {
            const address = server.address()
            if (!address || typeof address === 'string')
                throw new Error('Expected a local TCP server.')
            const outputPath = resolve(directory, 'report.json')
            const args = [
                '--browser',
                browserName,
                '--base-url',
                `http://127.0.0.1:${address.port}`,
                '--route',
                '/',
                '--output',
                outputPath,
            ]
            const pass = await execute(args)
            expect(pass.code, pass.output).toBe(0)
            const passedReport = JSON.parse(readFileSync(outputPath, 'utf8'))
            expect(passedReport.status).toBe(
                'automated-checks-passed-manual-review-required',
            )
            expect(passedReport.pages).toHaveLength(2)
            expect(passedReport.certification).toBe(false)
            expect(passedReport.browserVersion).toBeTruthy()
            expect(passedReport.scope.urls).toHaveLength(1)

            const failure = await execute([...args, '--route', '/missing'])
            expect(failure.code, failure.output).toBe(1)
            const failedReport = JSON.parse(readFileSync(outputPath, 'utf8'))
            expect(failedReport.status).toBe('automated-checks-failed')
            expect(failedReport.pages).toHaveLength(2)
            expect(failedReport.errors).toHaveLength(2)
            expect(failedReport.errors[0].message).toContain('HTTP 404')

            const missingBrowser = await execute(args, {
                PLAYWRIGHT_BROWSERS_PATH: resolve(directory, 'no-browsers'),
            })
            expect(missingBrowser.code, missingBrowser.output).toBe(2)
            const incompleteReport = JSON.parse(
                readFileSync(outputPath, 'utf8'),
            )
            expect(incompleteReport.status).toBe('audit-incomplete')
            expect(incompleteReport.errors[0].scope).toBe('infrastructure')
        } finally {
            await new Promise<void>((resolve, reject) =>
                server.close((error) => (error ? reject(error) : resolve())),
            )
            rmSync(directory, { recursive: true })
        }
    })
})
