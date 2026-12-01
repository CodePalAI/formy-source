import { expect, test, type APIRequestContext, type Page, type Response } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { cardDataKinds, showsCardNumberExample } from '../../lib/forms/card-data-fields.js'

/**
 * Formy: the bill payment authorization, "use this template" end to end.
 *
 * It was an upstream record that asked for card data. Since 2026-10-23 it is a Formy-owned file
 * (docs/deployment/template-card-data-2026-10-23.md), and no `templates` row has its slug, so
 * the API gives it no id. The journey checks, on a Codex stack, that nothing on the way needs one:
 * - the API lists and serves it from its file, once, with id null and no card-data field;
 * - "use this template" opens the editor on the file's fields, and saving creates the form with
 *   exactly those fields, attributed to the template's slug;
 * - no page error and no failed API call on the way.
 *
 * The ATM card activation, owned the same way, retired on 2026-11-05
 * (docs/seo/decision-log/2026-11-05-helpful-content-template-noindex-retire.md). The API tests
 * (CardDataTemplatesTest) check it is no longer served, and the answer check that refused a card
 * number in its notes has its own tests (NoPaymentCardNumberRuleTest, PaymentCardBlockTest).
 */

test.setTimeout(300_000)

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || 'http://127.0.0.1:8089'
const seededUser = { email: 'e2e@example.test', password: 'Abcd@1234' }
const SLUGS = ['bill-payment-authorization-form-template'] as const

const templateOf = (slug: string) =>
  JSON.parse(readFileSync(new URL(`../../data/templates/content/${slug}.json`, import.meta.url), 'utf8')).template

type Field = { id: string, type: string, name?: string, placeholder?: string }
const cardDataFields = (properties: Field[]) => properties
  .filter(field => !field.type.startsWith('nf-'))
  .filter(field => cardDataKinds(field.name).length || cardDataKinds(field.placeholder).length || showsCardNumberExample(field.placeholder))
  .map(field => field.name)

const owned: Array<{ id: number, revision: number, token: string }> = []

test.beforeEach(({ baseURL }) => {
  expect(['127.0.0.1', 'localhost']).toContain(new URL(baseURL!).hostname)
  expect(['127.0.0.1', 'localhost']).toContain(new URL(API_BASE_URL).hostname)
})

test.afterEach(async ({ request }) => {
  for (const form of owned.splice(0)) {
    const headers = { Accept: 'application/json', Authorization: `Bearer ${form.token}` }
    const deleted = await request.delete(`${API_BASE_URL}/open/forms/${form.id}`, { headers, data: { expected_revision: form.revision } })
    expect(deleted.ok(), await deleted.text()).toBe(true)
  }
})

async function apiLogin(request: APIRequestContext) {
  const response = await request.post(`${API_BASE_URL}/login`, {
    data: { email: seededUser.email, password: seededUser.password, remember: false },
    headers: { Accept: 'application/json' },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  return (await response.json()).token as string
}

/** A click before Vue hydrates the page lands on markup without handlers. */
async function untilHydrated(page: Page) {
  await page.waitForFunction(() => {
    type NuxtRoot = Element & { __vue_app__?: { $nuxt?: { isHydrating?: boolean } } }
    return (document.querySelector('#__nuxt') as NuxtRoot | null)?.__vue_app__?.$nuxt?.isHydrating === false
  }, undefined, { timeout: 120_000 })
  const cookies = page.getByRole('button', { name: 'הכרחיות בלבד', exact: true })
  if (await cookies.isVisible()) await cookies.click()
}

async function uiLogin(page: Page) {
  // The worktree auto-login plugin bails under automation, so sign in for real.
  await page.goto('/login')
  await page.locator('input[type="email"]').first().fill(seededUser.email)
  await page.locator('input[type="password"]').first().fill(seededUser.password)
  await page.locator('button[type="submit"]').first().click()
  await page.waitForURL(url => !url.pathname.startsWith('/login'), { timeout: 60_000 })
}

test('the API serves the template from its file, without an id or a card-data field', async ({ request }) => {
  for (const summary of [false, true]) {
    const listed = await (await request.get(`${API_BASE_URL}/templates${summary ? '?summary=1' : ''}`, { headers: { Accept: 'application/json' } })).json()
    for (const slug of SLUGS) {
      const entries = listed.filter((template: { slug: string }) => template.slug === slug)
      expect(entries, `${slug} listed once (summary=${summary})`).toHaveLength(1)
      expect(entries[0].id).toBeNull()
      expect(entries[0].provenance).toMatchObject({ origin: 'formy', replaced: 'upstream_proxy' })
      if (!summary) expect(cardDataFields(entries[0].structure.properties)).toEqual([])
    }
  }

  for (const slug of SLUGS) {
    const response = await request.get(`${API_BASE_URL}/templates/${slug}`, { headers: { Accept: 'application/json' } })
    expect(response.ok()).toBeTruthy()
    const record = await response.json()
    expect(record.id).toBeNull()
    expect(record.provenance).toMatchObject({ origin: 'formy', replaced: 'upstream_proxy' })
    expect(record.structure.properties.map((field: Field) => field.id)).toEqual(templateOf(slug).structure.properties.map((field: Field) => field.id))
    expect(cardDataFields(record.structure.properties)).toEqual([])
    expect(JSON.stringify(record)).not.toContain('4580')
  }
})

for (const slug of SLUGS) {
  test(`"use this template" creates the ${slug.split('-form-template')[0]} form with the file's fields`, async ({ page, request }) => {
    const token = await apiLogin(request)
    const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` }
    const template = templateOf(slug)
    const errors: string[] = []
    page.on('pageerror', error => errors.push(`pageerror: ${error.message}`))
    page.on('response', (response: Response) => {
      if (response.url().startsWith(API_BASE_URL) && response.status() >= 400 && !response.url().includes('/login')) {
        errors.push(`${response.status()} ${response.request().method()} ${response.url()}`)
      }
    })

    await uiLogin(page)
    await page.goto(`/templates/${slug}`)
    await expect(page.locator('h1')).toHaveText(template.name)
    // The CTA renders before the client knows who is signed in; wait for the authenticated target.
    const cta = page.locator('a[href*="/forms/create"]').filter({ visible: true }).first()
    await expect(cta).toHaveAttribute('href', new RegExp(`template=${slug}`), { timeout: 60_000 })
    await cta.scrollIntoViewIfNeeded()
    await cta.click()
    await page.waitForURL(/\/forms\/create/, { timeout: 60_000 })
    await untilHydrated(page)
    // `?template=` opens the method screen with this template on the predefined row.
    const predefined = page.getByTestId('create-method-predefined')
    await expect(predefined).toContainText(template.name, { timeout: 120_000 })
    const saveButton = page.getByTestId('save-form-button')
    await expect(async () => {
      if (await predefined.isVisible()) await predefined.click()
      await expect(saveButton).toBeVisible({ timeout: 30_000 })
    }).toPass({ timeout: 240_000 })
    const tourOverlay = page.locator('.driver-overlay')
    if (await tourOverlay.count()) {
      await page.keyboard.press('Escape')
      await expect(tourOverlay.first()).toBeHidden({ timeout: 30_000 })
    }

    const createRequest = page.waitForRequest(req => req.url() === `${API_BASE_URL}/open/forms` && req.method() === 'POST', { timeout: 120_000 })
    await saveButton.click()
    expect((await createRequest).postDataJSON().template_source).toMatchObject({ slug })
    await page.waitForURL(/\/forms\/[^/]+\/(show|share)/, { timeout: 120_000 })
    const createdSlug = page.url().match(/\/forms\/([^/]+)\/(?:show|share)/)![1]
    const created = await (await request.get(`${API_BASE_URL}/open/forms/${createdSlug}`, { headers })).json()
    owned.push({ id: created.id, revision: created.definition_revision, token })

    expect(created.properties.map((field: Field) => field.id)).toEqual(template.structure.properties.map((field: Field) => field.id))
    expect(created.properties.map((field: Field) => field.name)).toEqual(template.structure.properties.map((field: Field) => field.name))
    expect(cardDataFields(created.properties)).toEqual([])
    // The API keeps a mask only where input masks are on (production); the length cap holds either way.
    const flags = await (await request.get(`${API_BASE_URL}/content/feature-flags`, { headers: { Accept: 'application/json' } })).json()
    const lastFour = created.properties.find((field: Field) => field.id.endsWith('card-last4'))
    expect(lastFour).toMatchObject({ max_char_limit: 4, ...(flags.upstream_v2?.input_masks ? { input_mask: '9999' } : {}) })
    expect(errors).toEqual([])
  })
}
