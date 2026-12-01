import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'esbuild'

/**
 * A form owner can attach their own Meta Pixel, Google Analytics or Tag Manager
 * to a public form. Until recently those loaded on render: the pixel reported a
 * PageView before the respondent had read the first question, and nothing in
 * the suite objected.
 *
 * The component tests in `test/nuxt/form-analytics-consent.spec.ts` assert that
 * the gate returns false and that no script tag is rendered. That is the right
 * assertion at that level, and it is not the promise. The promise made to a
 * respondent is that *nothing was sent* — and a rendered-tag assertion cannot
 * tell a tag that never loaded from one the browser fetched anyway. Only a
 * browser can answer whether a request left.
 *
 * So these tests run the real decision module against real `localStorage` in
 * Chromium, inject using the real provider URLs read out of the component, and
 * assert on Chromium's own network activity. Requests to the tracker domains
 * are intercepted, so the assertion is about what the browser attempted and
 * nothing reaches Meta or Google.
 */

const clientRoot = resolve(__dirname, '../..')

/** A real origin, so `localStorage` behaves as it does on a form page. */
const ORIGIN = 'https://form.test'

let browser: Browser
let consentBundle: string
let providerUrls: { metaPixel: string, googleAnalytics: string }

/**
 * The URLs are read out of `FormAnalyticsScript.vue` rather than copied here.
 * A test that hard-codes `connect.facebook.net` keeps passing after someone
 * points the component at a different host, which is the one change that would
 * make it matter.
 */
function readProviderUrls() {
  const source = readFileSync(
    resolve(clientRoot, 'components/open/forms/FormAnalyticsScript.vue'),
    'utf8',
  )

  const metaPixel = source.match(/https:\/\/connect\.facebook\.net\/[^\s'"`]+/)?.[0]
  const googleAnalytics = source.match(/https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=\$\{id\}/)?.[0]

  if (!metaPixel || !googleAnalytics) {
    throw new Error(
      'Could not find the Meta Pixel or Google Analytics URL in FormAnalyticsScript.vue. '
      + 'If the providers moved, update this test to assert against the new hosts — '
      + 'do not delete the assertion.',
    )
  }

  return { metaPixel, googleAnalytics: googleAnalytics.replace('${id}', 'G-TEST123') }
}

beforeAll(async () => {
  providerUrls = readProviderUrls()

  const bundled = await build({
    entryPoints: [resolve(clientRoot, 'lib/privacy/form-tracking-consent.js')],
    bundle: true,
    format: 'iife',
    globalName: 'FormTrackingConsent',
    write: false,
    platform: 'browser',
  })
  consentBundle = bundled.outputFiles[0].text

  browser = await chromium.launch()
}, 120_000)

afterAll(async () => {
  await browser?.close()
})

type Scenario = {
  /** What is already in localStorage when the page loads. */
  stored?: { formId: string, granted: boolean }
  embedded?: boolean
  provider?: string
}

/**
 * Loads a page that does what the component does — asks the real gate, and
 * injects the real provider URL only if it says yes — and reports every
 * tracker request Chromium attempted.
 */
async function trackerRequestsFor(scenario: Scenario) {
  const { stored, embedded = false, provider = 'meta_pixel' } = scenario
  const page: Page = await browser.newPage()
  const attempted: string[] = []

  // Intercept rather than allow: the assertion is about what the browser tried
  // to fetch, and no test should be sending anything to Meta or Google.
  for (const pattern of ['https://connect.facebook.net/**', 'https://www.googletagmanager.com/**']) {
    await page.route(pattern, async (route) => {
      attempted.push(route.request().url())
      await route.fulfill({ status: 200, contentType: 'application/javascript', body: '' })
    })
  }

  await page.route(`${ORIGIN}/**`, async route => route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>',
  }))

  await page.goto(`${ORIGIN}/forms/example`)
  await page.addScriptTag({ content: consentBundle })

  await page.evaluate(
    ({ stored, embedded, provider, urls }) => {
      const lib = (window as unknown as { FormTrackingConsent: Record<string, Function> }).FormTrackingConsent

      // Written through the real writer, so the stored shape is the shipped one
      // rather than a hand-rolled object that happens to satisfy the reader.
      if (stored) lib.writeTrackingConsent(window.localStorage, stored.formId, stored.granted)

      const consent = lib.readTrackingConsent(window.localStorage, 'form-1')

      if (lib.shouldRunOwnerTracking({ provider, consent, embedded })) {
        const tag = document.createElement('script')
        tag.src = provider === 'meta_pixel' ? urls.metaPixel : urls.googleAnalytics
        tag.async = true
        document.head.appendChild(tag)
      }
    },
    { stored, embedded, provider, urls: providerUrls },
  )

  // Give an injected tag time to actually be fetched. Without this an assertion
  // of "no requests" would pass simply by being asked too early, which is the
  // failure mode that makes a network test worthless.
  await page.waitForTimeout(400)
  await page.close()

  return attempted
}

describe('owner tracking scripts in a real browser', () => {
  it('sends nothing before the respondent has decided', async () => {
    expect(await trackerRequestsFor({})).toEqual([])
  }, 60_000)

  it('sends nothing when the respondent declined', async () => {
    expect(await trackerRequestsFor({ stored: { formId: 'form-1', granted: false } })).toEqual([])
  }, 60_000)

  it('loads the pixel only once the respondent has agreed', async () => {
    const requests = await trackerRequestsFor({ stored: { formId: 'form-1', granted: true } })

    expect(requests).toHaveLength(1)
    expect(requests[0]).toBe(providerUrls.metaPixel)
  }, 60_000)

  it('loads Google Analytics only once the respondent has agreed', async () => {
    const denied = await trackerRequestsFor({ provider: 'google_analytics' })
    expect(denied).toEqual([])

    const granted = await trackerRequestsFor({
      provider: 'google_analytics',
      stored: { formId: 'form-1', granted: true },
    })
    expect(granted).toEqual([providerUrls.googleAnalytics])
  }, 60_000)

  it('sends nothing from an embed even when consent was granted', async () => {
    // The surrounding page belongs to the form owner and may have asked for
    // consent in a way we cannot inspect, so an embed refuses regardless.
    const requests = await trackerRequestsFor({
      stored: { formId: 'form-1', granted: true },
      embedded: true,
    })

    expect(requests).toEqual([])
  }, 60_000)

  it('ignores a decision recorded against a different form', async () => {
    const requests = await trackerRequestsFor({ stored: { formId: 'another-form', granted: true } })

    expect(requests).toEqual([])
  }, 60_000)
})
