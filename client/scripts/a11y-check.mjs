import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { inventorySources } from './a11y/source-audit.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const HELP = `Israeli accessibility evidence (not a conformance certificate)

  npm run a11y:check -- --source-only
  npm run a11y:check -- --base-url http://127.0.0.1:PORT --route /accessibility-statement

Options:
  --source-only           Inventory source candidates and documents; do not launch a browser
  --base-url URL          Explicit local/test origin (or A11Y_BASE_URL); no production default
  --route /PATH           Repeat for each route; defaults to /, /login, /accessibility-statement
  --browser NAME          chromium (default), firefox or webkit
  --color-scheme NAME     light (default) or dark
  --lang CODE            Expected document language, he by default
  --dir DIRECTION        rtl (default) or ltr
  --ready-selector CSS   Visible, loaded page content; defaults to main
  --storage-state PATH   Local Playwright authentication state; never commit it
  --output PATH          JSON evidence; defaults to .playwright/a11y/report.json at repo root
  --help                 Show usage

Exit 0: selected automated checks passed, or explicit inventory-only run completed.
Exit 1: violations, failed custom checks, or a route could not be audited.
Exit 2: invalid invocation, missing dependencies/browser, or audit infrastructure error.
Manual findings, axe incomplete results and documents always require human review.
Text whose colour axe could not parse is listed under manualContrastChecks.
`

export function parseOptions(args, env = process.env) {
    const { values } = parseArgs({
        args,
        options: {
            'source-only': { type: 'boolean', default: false },
            'base-url': { type: 'string' },
            route: { type: 'string', multiple: true },
            browser: { type: 'string', default: 'chromium' },
            'color-scheme': { type: 'string', default: 'light' },
            lang: { type: 'string', default: 'he' },
            dir: { type: 'string', default: 'rtl' },
            'ready-selector': { type: 'string', default: 'main' },
            'storage-state': { type: 'string' },
            output: {
                type: 'string',
                default: resolve(ROOT, '.playwright/a11y/report.json'),
            },
            help: { type: 'boolean', default: false },
        },
    })
    if (values.help) return values
    if (!['chromium', 'firefox', 'webkit'].includes(values.browser))
        throw new Error('Unsupported --browser.')
    if (!['light', 'dark'].includes(values['color-scheme']))
        throw new Error('Unsupported --color-scheme.')
    if (!['rtl', 'ltr'].includes(values.dir))
        throw new Error('--dir must be rtl or ltr.')
    if (!values.lang.trim() || !values['ready-selector'].trim())
        throw new Error('Language and ready selector cannot be empty.')
    if (values['source-only']) {
        if (values['base-url'] || values.route || values['storage-state']) {
            throw new Error(
                '--source-only cannot be combined with browser targets or authentication.',
            )
        }
        return values
    }
    values['base-url'] ||= env.A11Y_BASE_URL
    if (!values['base-url'])
        throw new Error(
            'Provide --base-url (or A11Y_BASE_URL), or explicitly choose --source-only.',
        )
    const base = new URL(values['base-url'])
    if (
        !['http:', 'https:'].includes(base.protocol) ||
        base.username ||
        base.password ||
        base.pathname !== '/' ||
        base.search ||
        base.hash
    ) {
        throw new Error(
            '--base-url must be an HTTP(S) origin without credentials, path, query or fragment.',
        )
    }
    values.route ||= ['/', '/login', '/accessibility-statement']
    values.urls = values.route.map((route) => {
        if (!route.startsWith('/') || route.startsWith('//'))
            throw new Error('--route must be a same-origin absolute path.')
        const url = new URL(route, base)
        if (url.origin !== base.origin)
            throw new Error('Cross-origin routes are not allowed.')
        return url.href
    })
    return values
}

function saveReport(report, output) {
    mkdirSync(dirname(resolve(output)), { recursive: true })
    writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`)
}

// axe reads colours with colorjs.io, which rejects some a browser renders:
// Tailwind v4's neutral greys compute to `oklch(L 0 none)`. axe cannot rate
// that text's contrast and files it with every other incomplete result, so
// it is listed here once per route, element and colour, as contrast to
// measure by hand.
export function unparsedContrastChecks(pages) {
    const checks = new Map()
    for (const page of pages) {
        for (const rule of page.incomplete || []) {
            if (!rule.id?.startsWith('color-contrast')) continue
            for (const node of rule.nodes || []) {
                for (const result of [
                    ...(node.any || []),
                    ...(node.all || []),
                    ...(node.none || []),
                ]) {
                    if (result.data?.messageKey !== 'colorParse') continue
                    const colour = result.data.colorParse
                    const key = JSON.stringify([page.url, node.target, colour])
                    if (!checks.has(key)) {
                        checks.set(key, {
                            url: page.url,
                            rule: rule.id,
                            target: node.target,
                            html: node.html,
                            colour,
                            viewports: [],
                        })
                    }
                    const { viewports } = checks.get(key)
                    const viewport = page.viewport?.name
                    if (viewport && !viewports.includes(viewport))
                        viewports.push(viewport)
                }
            }
        }
    }
    return [...checks.values()]
}

export async function runAudit(options) {
    const report = {
        generatedAt: new Date().toISOString(),
        standardTarget:
            'WCAG 2.1 A + AA; Israeli applicability and IS 5568 editions require separate review',
        status: options['source-only'] ? 'inventory-only' : 'audit-incomplete',
        certification: false,
        scope: {
            urls: options.urls || [],
            language: options.lang,
            direction: options.dir,
            readySelector: options['ready-selector'],
        },
        source: inventorySources(ROOT),
        pages: [],
        manualContrastChecks: [],
        errors: [],
        manualReview: [
            'Triage source candidates; they are heuristics, not confirmed violations or an exhaustive static audit.',
            'Review every axe incomplete result; automated passes do not cover every success criterion.',
            'Exercise all relevant states: menus, dialogs, errors, success, uploads, CAPTCHA, Classic/Focused forms and editor.',
            'Test keyboard, RTL arrows, focus visibility/contrast/clipping, 200% text resize and 320 CSS-pixel reflow.',
            'Record actual browser/OS/screen-reader versions and results for NVDA, JAWS and VoiceOver.',
            'Review media, meaningful alt text and all downloaded/generated PDF, DOCX and XLSX files or equivalent HTML.',
            'Confirm statement contact routes, coordinator applicability, physical arrangements, exemptions and legal references with the owner.',
        ],
    }
    saveReport(report, options.output)
    let exitCode = 0
    if (!options['source-only']) {
        try {
            const { chromium, firefox, webkit } = await import(
                '@playwright/test'
            )
            const { auditPage, VIEWPORTS } = await import(
                './a11y/browser-audit.mjs'
            )
            report.browser = options.browser
            report.colorScheme = options['color-scheme']
            const browser = await { chromium, firefox, webkit }[
                options.browser
            ].launch()
            report.browserVersion = browser.version()
            try {
                for (const url of options.urls) {
                    for (const viewport of VIEWPORTS) {
                        const context = await browser.newContext({
                            viewport: {
                                width: viewport.width,
                                height: viewport.height,
                            },
                            locale: options.lang,
                            colorScheme: options['color-scheme'],
                            reducedMotion: 'reduce',
                            ...(options['storage-state']
                                ? { storageState: options['storage-state'] }
                                : {}),
                        })
                        try {
                            const page = await context.newPage()
                            page.setDefaultTimeout(30_000)
                            const result = await auditPage(page, {
                                url,
                                lang: options.lang,
                                direction: options.dir,
                                readySelector: options['ready-selector'],
                            })
                            report.pages.push({ ...result, viewport })
                            if (
                                result.violations.length ||
                                result.checks.some((check) => !check.passed)
                            )
                                exitCode = 1
                        } catch (error) {
                            report.errors.push({
                                url,
                                viewport: viewport.name,
                                message: error.message,
                            })
                            exitCode = 1
                        } finally {
                            await context.close()
                        }
                    }
                }
            } finally {
                await browser.close()
            }
            report.manualContrastChecks = unparsedContrastChecks(report.pages)
            if (report.manualContrastChecks.length) {
                report.manualReview.push(
                    `Measure by hand the contrast of the ${report.manualContrastChecks.length} elements in manualContrastChecks: axe could not parse their colour, so it rated none of them.`,
                )
            }
            report.status = exitCode
                ? 'automated-checks-failed'
                : 'automated-checks-passed-manual-review-required'
        } catch (error) {
            report.errors.push({
                scope: 'infrastructure',
                message: error.message,
            })
            saveReport(report, options.output)
            throw error
        }
    }
    saveReport(report, options.output)
    const violations = report.pages.reduce(
        (count, page) => count + page.violations.length,
        0,
    )
    const incomplete = report.pages.reduce(
        (count, page) => count + page.incomplete.length,
        0,
    )
    const failedChecks = report.pages.reduce(
        (count, page) =>
            count + page.checks.filter((check) => !check.passed).length,
        0,
    )
    console.log(
        `${report.status}: ${report.source.files.length} source files, ${report.source.candidates.length} review candidates, ${report.source.documents.length} document references.`,
    )
    console.log(
        options['source-only']
            ? 'No browser checks ran. Source candidates and document accessibility remain unverified.'
            : `${report.pages.length} page/viewport audits, ${violations} axe violations, ${failedChecks} failed custom checks, ${incomplete} incomplete rules, ${report.errors.length} unaudited targets.`,
    )
    const contrast = report.manualContrastChecks
    if (contrast.length) {
        console.log(
            `${contrast.length} elements need a manual contrast check: axe could not parse their colour (manualContrastChecks).`,
        )
        for (const check of contrast.slice(0, 10)) {
            console.log(
                `  ${check.url} ${check.target.join(' ')} ${check.colour} (${check.viewports.join(', ')})`,
            )
        }
        if (contrast.length > 10)
            console.log(`  and ${contrast.length - 10} more in the report.`)
    }
    console.log(
        `Evidence: ${resolve(options.output)}. No legal or full-conformance conclusion.`,
    )
    return exitCode
}

if (
    process.argv[1] &&
    import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
    Promise.resolve()
        .then(() => {
            const options = parseOptions(process.argv.slice(2))
            if (options.help) {
                console.log(HELP)
                return 0
            }
            return runAudit(options)
        })
        .then((code) => {
            process.exitCode = code
        })
        .catch((error) => {
            console.error(
                `Accessibility audit could not complete: ${error.message}`,
            )
            process.exitCode = 2
        })
}
