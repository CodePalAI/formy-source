import { expect, test, type Page } from '@playwright/test'

// The user-facing contract this file exists to protect:
//   a brand-new account lands on /welcome, a returning account lands on /home,
//   and a dashboard tab someone merely glanced at while logged out never
//   becomes the destination of a later sign-in.
//
// `middleware/auth.js` and `lib/auth/post-auth-destination.js` share one gate,
// `isPostAuthLandingUrl()`, so the guard that writes `intended_url` and the
// resolver that reads it cannot disagree. The cookie has no expiry, so a
// destination stored for one session outlives it — which is how a stale
// /contacts visit hijacked the next Google sign-in in production.

function localOrigin(value: string | undefined, name: string) {
  if (!value) throw new Error(`${name} must identify the assigned isolated stack`)
  const url = new URL(value)
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error(`${name} must be a loopback HTTP URL`)
  }
  return url.origin
}

const ui = localOrigin(process.env.PLAYWRIGHT_BASE_URL, 'PLAYWRIGHT_BASE_URL')

test.setTimeout(120_000)
test.use({ navigationTimeout: 60_000, reducedMotion: 'reduce' })

async function signInAsReturningUser(page: Page) {
  await page.locator('input[name="email"]').waitFor({ timeout: 60_000 })
  await page.locator('input[name="email"]').fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  await page.locator('form button[type="submit"]').first().click()
}

test('a dashboard tab visited while logged out never hijacks the next sign-in', async ({ page, context }) => {
  await page.goto(`${ui}/contacts`)
  await expect(page).toHaveURL(/\/login/, { timeout: 60_000 })

  // The guard and the resolver share one gate, so a destination that would
  // never be honoured is not stored in the first place.
  const intent = (await context.cookies()).find(cookie => cookie.name === 'intended_url')
  expect(intent?.value ?? '').toBe('')

  await signInAsReturningUser(page)
  await page.waitForURL(/\/(home|welcome|contacts)/, { timeout: 60_000 })
  await expect(page).toHaveURL(`${ui}/home`)
})

test('a deep link into a form is still resumed after signing in', async ({ page }) => {
  await page.goto(`${ui}/forms/does-not-exist/show`)
  await expect(page).toHaveURL(/\/login/, { timeout: 60_000 })

  await signInAsReturningUser(page)
  await page.waitForURL(/\/(forms|home)/, { timeout: 60_000 })
  expect(new URL(page.url()).pathname).toContain('/forms/does-not-exist/show')
})
