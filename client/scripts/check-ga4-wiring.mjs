#!/usr/bin/env node
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GA4_CONTRACT, GA4_MEASUREMENT_ID } from '../lib/analytics/ga4.js'

const ORIGIN = 'https://formy.co.il'
const CONTAINER = 'GTM-MDCVFD5G'
const PROBE = 'formy-ga4-synthetic-query-must-not-be-collected'
const TIMEOUT = 45000
const labels = {
  customize: '\u05d4\u05ea\u05d0\u05de\u05d4 \u05d0\u05d9\u05e9\u05d9\u05ea',
  analytics: /\u05d0\u05e0\u05dc\u05d9\u05d8\u05d9\u05e7\u05d4/,
  save: '\u05e9\u05de\u05d9\u05e8\u05ea \u05d4\u05d1\u05d7\u05d9\u05e8\u05d4',
  necessary: '\u05d4\u05db\u05e8\u05d7\u05d9\u05d5\u05ea \u05d1\u05dc\u05d1\u05d3',
}

// Default-deny egress: real Google scripts load, but collection (including new
// vendor hosts) and all writes are blocked before reaching the network.
export function smokeRequestPolicy(address, method = 'GET') {
  const url = new URL(address)
  if (/(^|\.)google-analytics\.com$/.test(url.hostname)
    || /(^|\.)analytics\.google\.com$/.test(url.hostname)
    || /\/(?:g\/collect|collect|pagead|ccm)(?:\/|$)/.test(url.pathname)) return 'collection'
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) return 'block'
  if (url.protocol !== 'https:') return 'block'
  if (url.hostname === 'www.googletagmanager.com'
    && ['/gtm.js', '/gtag/js'].includes(url.pathname)) return 'script'
  if (url.origin === ORIGIN || url.origin === 'https://assets.formy.co.il') return 'read'
  return 'block'
}

export function parseGa4Attempts(address, body = '') {
  const url = new URL(address)
  const base = new URLSearchParams(url.search)
  const lines = body.split(/\r?\n/).filter(Boolean)
  return (lines.length ? lines : [''])
    .map(line => {
      const params = new URLSearchParams(base)
      for (const [key, value] of new URLSearchParams(line)) params.set(key, value)
      if (!params.get('tid')?.startsWith('G-')) return null
      return params
    }).filter(Boolean)
}

export function assertSmokeRuntime(runtime, expectedAppVersion) {
  assert.equal(runtime.googleAnalytics?.id, GA4_MEASUREMENT_ID, 'Wrong GA4 runtime destination')
  assert.equal(runtime.gtm?.id, CONTAINER, 'Wrong GTM runtime container')
  assert.equal(runtime.gtm?.enableRouterSync, false, 'GTM router sync must stay disabled')
  assert.equal(runtime.env, 'production', 'Production measurement is disabled by runtime environment')
  if (expectedAppVersion) assert.equal(runtime.appVersion, expectedAppVersion, 'Unexpected deployed application version')
}

export function assertSafeGa4Attempt(params) {
  assert.equal(params.get('tid'), GA4_MEASUREMENT_ID, 'Unexpected GA4 collection destination')
  assert(['page_view', 'user_engagement'].includes(params.get('en')), 'Unexpected automatic/outcome event in the smoke')
  assert([`${ORIGIN}/`, `${ORIGIN}/pricing`].includes(params.get('dl')), 'Unnormalized page location')
  assert(['Formy | index', 'Formy | pricing'].includes(params.get('dt')), 'Unsanitized page title')
  assert(['', 'https://www.google.com/', `${ORIGIN}/`, `${ORIGIN}/pricing`].includes(params.get('dr') || ''), 'Unsanitized referrer')
  if (params.get('en') === 'page_view') {
    assert.equal(params.get('ep.measurement_version'), GA4_CONTRACT, 'Wrong/missing measurement contract')
  }
  for (const [key, value] of params) {
    assert(!value.includes(PROBE), 'Synthetic private query reached collection')
    assert(!['uid', 'cs', 'cm', 'cn', 'dlv'].includes(key), 'Unexpected identity or empty campaign override')
    assert(!/^(?:up[n]?\.|ep[n]?\.(?:user_id|form_id|form_slug|email|signature|search_term|click_text)$)/.test(key), 'Private parameter reached collection')
  }
}

function summarizeAttempt(params) {
  return {
    name: params.get('en'), destination: params.get('tid'),
    location: params.get('dl'), title: params.get('dt'),
    referrer: params.get('dr'), contract: params.get('ep.measurement_version'),
  }
}

async function mounted(page) {
  await page.waitForFunction(() => Boolean(document.getElementById('__nuxt')?.__vue_app__), null, { timeout: TIMEOUT })
}

async function settled(page) {
  await page.waitForTimeout(7500)
}

export async function runGa4WiringSmoke({ expectedAppVersion } = {}) {
  const { chromium } = await import('playwright')
  const report = {
    contract: GA4_CONTRACT, checkedAt: new Date().toISOString(),
    origin: ORIGIN, status: 'running', collectionBlocked: true, scenarios: [],
  }
  const browser = await chromium.launch({ headless: true })
  try {
    // Sequential contexts visit only the homepage and pricing, not a sitemap
    // census. No signup, publication, response or fabricated data-layer outcome.
    for (const [name, analytics, marketing] of [
      ['no-consent', false, false],
      ['analytics-only', true, false],
      ['marketing-only', false, true],
      ['analytics-and-marketing', true, true],
      ['late-analytics-consent', false, false],
    ]) {
      const result = { name, status: 'running', events: [], scripts: [], violations: [], unavailable: [], blockedRequests: 0 }
      report.scenarios.push(result)
      const context = await browser.newContext({ serviceWorkers: 'block' })
      try {
        await context.routeWebSocket('**', socket => socket.close())
        await context.route('**/*', async route => {
          const request = route.request()
          const url = new URL(request.url())
          const policy = smokeRequestPolicy(request.url(), request.method())
          if (policy === 'collection') {
            for (const params of parseGa4Attempts(request.url(), request.postData() || '')) {
              try {
                assertSafeGa4Attempt(params)
                result.events.push(summarizeAttempt(params))
              } catch (error) {
                if (!(error instanceof assert.AssertionError)) throw error
                // Never write a failed payload, browser ID or raw URL to artifacts.
                result.violations.push(error.message.split('\n')[0])
              }
            }
          }
          if (policy === 'script') result.scripts.push({ path: url.pathname, id: url.searchParams.get('id') })
          if (policy === 'script' || policy === 'read') await route.continue()
          else {
            result.blockedRequests++
            // An abort can make Google's SDK retry an identical event through
            // another transport. A local 204 avoids false duplicate-view alarms.
            if (policy === 'collection') await route.fulfill({ status: 204, body: '' })
            else await route.abort('blockedbyclient')
          }
        })
        context.on('response', response => {
          const url = new URL(response.url())
          const policy = smokeRequestPolicy(response.url(), response.request().method())
          if ((policy === 'script' || policy === 'read') && (response.status() >= 500 || response.status() === 429)) {
            result.unavailable.push(`${url.hostname}: HTTP ${response.status()}`)
          }
        })
        context.on('requestfailed', request => {
          if (['script', 'read'].includes(smokeRequestPolicy(request.url(), request.method()))) {
            const message = request.failure()?.errorText
            if (message !== 'net::ERR_ABORTED') result.unavailable.push(`${new URL(request.url()).hostname}: ${message}`)
          }
        })
        if (analytics || marketing) {
          await context.addCookies([{
            name: 'formy_cookie_consent',
            value: encodeURIComponent(JSON.stringify({ version: 1, analytics, marketing, updated_at: new Date().toISOString() })),
            domain: 'formy.co.il', path: '/', secure: true, sameSite: 'Lax',
          }])
        }
        const page = await context.newPage()
        page.setDefaultTimeout(TIMEOUT)
        const response = await page.goto(`${ORIGIN}/?token=${PROBE}`, {
          waitUntil: 'domcontentloaded', timeout: TIMEOUT, referer: 'https://www.google.com/',
        })
        assert.equal(response?.status(), 200, 'Homepage did not return HTTP 200')
        await mounted(page)
        result.runtime = await page.evaluate(() => {
          const config = window.__NUXT__?.config?.public
          return {
            appVersion: config?.appVersion, env: config?.env,
            gtm: { id: config?.gtm?.id, enableRouterSync: config?.gtm?.enableRouterSync },
            googleAnalytics: { id: config?.googleAnalytics?.id },
          }
        })
        result.phase = 'runtime'
        assertSmokeRuntime(result.runtime, expectedAppVersion)
        result.phase = 'collection'
        if (analytics || marketing) {
          await page.waitForFunction(id => Boolean(window.google_tag_manager?.[id]), CONTAINER, { timeout: TIMEOUT })
        }
        await settled(page)
        assert.equal(result.violations.length, 0, result.violations.join('; '))
        const views = () => result.events.filter(event => event.name === 'page_view')
        if (analytics) {
          assert.equal(views().length, 1, 'Expected exactly one consented initial view')
          assert.equal(views()[0].location, `${ORIGIN}/`, 'Wrong initial page')
          assert.equal(views()[0].referrer, 'https://www.google.com/', 'Search referrer was lost')
        } else {
          assert.equal(result.events.length, 0, 'GA4 collected without analytics consent')
          assert(!result.scripts.some(script => script.id?.startsWith('G-')), 'GA4 loaded without analytics consent')
          if (!marketing) assert.equal(result.scripts.length, 0, 'Google scripts loaded before consent')
        }

        if (name === 'late-analytics-consent') {
          const timeOrigin = await page.evaluate(() => performance.timeOrigin)
          await page.getByRole('button', { name: labels.customize, exact: true }).click()
          await page.getByRole('checkbox', { name: labels.analytics }).check()
          await page.getByRole('button', { name: labels.save, exact: true }).click()
          await page.waitForFunction(id => Boolean(window.google_tag_manager?.[id]), CONTAINER, { timeout: TIMEOUT })
          await settled(page)
          assert.equal(await page.evaluate(() => performance.timeOrigin), timeOrigin, 'Initial consent reloaded the page')
          assert.equal(views().length, 1, 'Late consent must emit one initial view')
          assert.equal(views()[0].referrer, 'https://www.google.com/', 'Delayed consent lost search attribution')
        }
        if (name === 'analytics-only') {
          const timeOrigin = await page.evaluate(() => performance.timeOrigin)
          await page.evaluate(async () => {
            const router = document.getElementById('__nuxt')?.__vue_app__?.config.globalProperties.$router
            if (!router) throw new Error('Nuxt router is unavailable')
            await router.push('/pricing')
          })
          await page.waitForURL(`${ORIGIN}/pricing`)
          assert.equal(await page.evaluate(() => performance.timeOrigin), timeOrigin, 'Navigation was not same-document SPA navigation')
          await settled(page)
          assert.equal(views().length, 2, 'SPA navigation must add exactly one view')
          assert.equal(views()[1].location, `${ORIGIN}/pricing`, 'Wrong SPA page')
          assert.equal(views()[1].referrer, `${ORIGIN}/`, 'Wrong SPA referrer')
          await page.evaluate(async probe => {
            await document.getElementById('__nuxt').__vue_app__.config.globalProperties.$router.push(`/pricing?token=${probe}#plans`)
          }, PROBE)
          await settled(page)
          assert.equal(views().length, 2, 'Query/hash navigation emitted a duplicate view')
          const before = result.events.length
          await page.evaluate(() => window.dispatchEvent(new CustomEvent('formy:open-cookie-preferences')))
          await Promise.all([
            page.waitForEvent('domcontentloaded'),
            page.getByRole('button', { name: labels.necessary, exact: true }).click(),
          ])
          await mounted(page)
          await settled(page)
          assert.equal(result.events.length, before, 'Withdrawal allowed collection, including unload/reload pings')
          result.afterWithdrawal = await page.evaluate(id => ({
            disabled: window[`ga-disable-${id}`],
            scriptLoaded: [...document.scripts].some(script => script.src.includes(`id=${id}`)),
            cookiePresent: document.cookie.split(';').some(cookie => /^_ga(?:_|=)/.test(cookie.trim())),
          }), GA4_MEASUREMENT_ID)
          assert.deepEqual(result.afterWithdrawal, { disabled: true, scriptLoaded: false, cookiePresent: false })
        }
        assert.equal(result.violations.length, 0, result.violations.join('; '))
        result.status = 'passed'
      } catch (error) {
        result.status = result.phase === 'runtime' || result.violations.length || !result.unavailable.length ? 'failed' : 'unavailable'
        // Assertion actual/expected values and browser stacks can carry URLs.
        result.failure = String(error.message).split('\n')[0].replaceAll(PROBE, '[redacted]')
        report.status = result.status
        break
      } finally {
        await context.close()
      }
    }
    if (report.status === 'running') report.status = 'passed'
    return report
  } finally {
    await browser.close()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const outputIndex = args.indexOf('--output')
  if (args.length && (outputIndex !== 0 || args.length !== 2 || !args[1])) {
    throw new Error('Usage: node client/scripts/check-ga4-wiring.mjs [--output path.json]')
  }
  const output = resolve(outputIndex === 0 ? args[1] : `${tmpdir()}/formy-ga4-wiring.json`)
  const result = await runGa4WiringSmoke({ expectedAppVersion: process.env.GA4_EXPECTED_APP_VERSION })
    .catch(error => ({
      status: /browserType\.launch|Executable doesn't exist/.test(error.message) ? 'unavailable' : 'failed',
      checkedAt: new Date().toISOString(), collectionBlocked: true,
      failure: String(error.message).split('\n')[0], scenarios: [],
    }))
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 })
  console.log(`[ga4-wiring] ${result.status}; ${result.scenarios.length} scenarios; collection blocked; ${output}`)
  process.exitCode = result.status === 'passed' ? 0 : result.status === 'unavailable' ? 2 : 1
}
