import AxeBuilder from '@axe-core/playwright'
import { isDocumentLink } from './source-audit.mjs'

export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
export const VIEWPORTS = [
    { name: 'desktop', width: 1280, height: 900 },
    { name: 'reflow', width: 320, height: 900 },
]

export async function auditPage(
    page,
    { url, lang = 'he', direction = 'rtl', readySelector = 'main' },
) {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded' })
    if (!response?.ok())
        throw new Error(
            `Navigation failed: HTTP ${response?.status() ?? 'no response'}`,
        )
    function assertRequestedPage() {
        const requested = new URL(url)
        const actual = new URL(page.url())
        if (
            requested.origin !== actual.origin ||
            requested.pathname !== actual.pathname ||
            requested.search !== actual.search
        ) {
            throw new Error(
                `Unexpected redirect to ${actual.origin}${actual.pathname}; authenticate or audit the intended URL explicitly.`,
            )
        }
    }
    assertRequestedPage()
    // A mounted Vue root can still contain Nuxt's temporary Suspense fallback.
    await page.waitForFunction(() => {
        const root = document.getElementById('__nuxt')
        return !root || root.__vue_app__?.$nuxt?.isHydrating === false
    })
    await page.locator(readySelector).first().waitFor({ state: 'visible' })
    await page.waitForFunction(() => document.fonts.status === 'loaded')
    assertRequestedPage()

    const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    assertRequestedPage()
    const dom = await page.evaluate(() => {
        const visible = (element) =>
            element.getClientRects().length > 0 &&
            !element.closest('[hidden], [inert], [aria-hidden="true"]')
        const counts = new Map()
        for (const node of document.querySelectorAll('[id]')) {
            if (node.id) counts.set(node.id, (counts.get(node.id) || 0) + 1)
        }
        return {
            language: document.documentElement.lang,
            direction: document.documentElement.dir,
            computedDirection: getComputedStyle(document.documentElement)
                .direction,
            colorScheme: {
                prefersDark: matchMedia('(prefers-color-scheme: dark)').matches,
                computed: getComputedStyle(document.documentElement).colorScheme,
                themeClasses: [...document.documentElement.classList].filter(name => ['light', 'dark'].includes(name)),
            },
            duplicateIds: [...counts]
                .filter(([, count]) => count > 1)
                .map(([id, count]) => ({ id, count })),
            mainLandmarks: [
                ...document.querySelectorAll('main, [role="main"]'),
            ].filter(visible).length,
            navigationVisible:
                !!document.getElementById('primary-navigation') &&
                visible(document.getElementById('primary-navigation')),
            horizontalOverflow:
                document.documentElement.scrollWidth > innerWidth + 1,
            links: [...document.querySelectorAll('a[href]')].map((link) => ({
                href: link.href,
                download: link.getAttribute('download') || '',
                text: link.textContent.trim(),
            })),
            media: [...document.querySelectorAll('video, audio')].map(
                (element) => ({
                    type: element.tagName.toLowerCase(),
                    captionTracks: element.querySelectorAll(
                        'track[kind="captions"]',
                    ).length,
                    status: 'manual-review-required',
                }),
            ),
        }
    })
    const checks = []
    function check(id, passed, detail) {
        checks.push({ id, passed, detail })
    }
    check(
        'document-language',
        dom.language.toLowerCase() === lang.toLowerCase() ||
            dom.language.toLowerCase().startsWith(`${lang.toLowerCase()}-`),
        dom.language,
    )
    check(
        'document-direction',
        dom.direction === direction && dom.computedDirection === direction,
        dom.direction,
    )
    check('unique-dom-ids', dom.duplicateIds.length === 0, dom.duplicateIds)
    check('single-main-landmark', dom.mainLandmarks === 1, dom.mainLandmarks)

    for (const kind of ['main', 'navigation']) {
        const skip = page.locator(`a[data-a11y-skip="${kind}"]`)
        const count = await skip.count()
        const required = kind === 'main' || dom.navigationVisible
        check(
            `${kind}-skip-link`,
            count === (required ? 1 : 0),
            required
                ? 'One bypass link must be available.'
                : 'No bypass link to hidden or missing navigation.',
        )
        if (count !== 1) continue
        check(
            `${kind}-skip-link-in-tab-order`,
            await skip.evaluate(
                (element) =>
                    element.tabIndex >= 0 &&
                    !element.closest('[inert], [aria-hidden="true"]'),
            ),
            'Bypass must be available to keyboard and assistive technology.',
        )
        await skip.focus()
        const targetId = (await skip.getAttribute('href'))?.slice(1)
        const visible = await skip.evaluate((element) => {
            const bounds = element.getBoundingClientRect()
            const style = getComputedStyle(element)
            return (
                bounds.width > 1 &&
                bounds.height > 1 &&
                bounds.top >= 0 &&
                bounds.bottom <= innerHeight &&
                bounds.left >= 0 &&
                bounds.right <= innerWidth &&
                style.visibility === 'visible' &&
                Number(style.opacity) > 0 &&
                style.clipPath === 'none'
            )
        })
        check(
            `${kind}-skip-link-visible-on-focus`,
            visible,
            'The focused skip link must be visible inside the viewport.',
        )
        await skip.press('Enter')
        check(
            `${kind}-skip-link-moves-focus`,
            await page.evaluate((id) => {
                const target = document.getElementById(id)
                return !!target && target === document.activeElement
            }, targetId),
            targetId,
        )
    }
    assertRequestedPage()

    return {
        url,
        actualUrl: page.url(),
        title: await page.title(),
        engine: axe.testEngine,
        tags: WCAG_TAGS,
        checks,
        violations: axe.violations,
        incomplete: axe.incomplete,
        passedRules: axe.passes.length,
        inapplicableRules: axe.inapplicable.length,
        observations: {
            colorScheme: dom.colorScheme,
            horizontalOverflow: dom.horizontalOverflow,
            media: dom.media,
            documents: dom.links
                .filter((link) => isDocumentLink(link.href, link.download))
                .map((link) => ({
                    ...link,
                    status: 'manual-review-required',
                    accessibleHtmlEquivalent: 'not-verified',
                })),
        },
    }
}
