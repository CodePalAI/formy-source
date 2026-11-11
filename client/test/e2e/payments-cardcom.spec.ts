import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { API_BASE_URL, createPublicFormFixture, type OwnedPublicForm } from './helpers/owned-public-form'
import { retryRateLimitedRequest } from './helpers/rate-limited-request'
import he from '../../i18n/lang/he.json' with { type: 'json' }

// Payments in forms from end to end, against the pretend Cardcom
// (scripts/cardcom-fake.mjs). The real CardcomClient, verifier and webhook
// run; only Cardcom's servers are pretend. Run it with:
//
//   CODEX_CARDCOM_FAKE=1 ./scripts/codex-worktree-test-e2e.sh payments-cardcom.spec.ts

const FAKE_URL = process.env.PLAYWRIGHT_CARDCOM_FAKE_URL || ''
// A folder to keep a screenshot of every state in, for design review.
const SHOTS = process.env.PAYMENTS_E2E_SHOTS || ''
// A business's own terminal, as a customer connects one. Terminal 1000, the
// shared test terminal, is for Formy staff and has rules of its own.
const TERMINAL = '7654321'
const API_NAME = 'formy-e2e-api-name'
const WORKSPACE_ID = 1
const PAYMENT = he.forms.payment.cardcom
const FLOW = PAYMENT.flow
const ENDING = 'תודה, נתראה בסדנה'

type Headers = Record<string, string>
type PaymentForm = { form: OwnedPublicForm, nameId: string }

let connectionId: string | null = null

// Tests share the workspace's one terminal but not their forms, so a failure
// leaves the rest to run.
// The dev server compiles each page on its first visit.
test.setTimeout(240_000)

test.skip(!FAKE_URL, 'Runs against the pretend Cardcom: CODEX_CARDCOM_FAKE=1 ./scripts/codex-worktree-test-e2e.sh payments-cardcom.spec.ts')

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function snap(page: Page, name: string) {
  if (!SHOTS) return
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })
}

async function apiHeaders(request: APIRequestContext): Promise<Headers> {
  const login = await retryRateLimitedRequest(() => request.post(`${API_BASE_URL}/login`, {
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
    headers: { Accept: 'application/json' },
  }))
  expect(login.ok(), `Login HTTP ${login.status()}`).toBe(true)
  const { token } = await login.json()
  return { Accept: 'application/json', Authorization: `Bearer ${token}` }
}

async function expectPaymentsOpen(request: APIRequestContext, headers: Headers) {
  const response = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
  expect(response.ok(), `Workspaces HTTP ${response.status()}`).toBe(true)
  const workspace = (await response.json()).find((item: { id: number }) => item.id === WORKSPACE_ID)
  expect(
    workspace?.payments_state,
    'The API runs without the pretend Cardcom. Restart it with CODEX_CARDCOM_FAKE=1 ./scripts/codex-worktree-up.sh',
  ).toBe('available')
  const fake = await request.get(`${FAKE_URL}/health`)
  expect(fake.ok(), `The pretend Cardcom does not answer on ${FAKE_URL}`).toBe(true)
}

/** The workspace's terminal, connected through the API the dialog uses; an earlier test may have connected it already. */
async function ensureConnection(request: APIRequestContext, headers: Headers): Promise<string> {
  if (connectionId) return connectionId
  const response = await retryRateLimitedRequest(() => request.post(`${API_BASE_URL}/open/workspaces/${WORKSPACE_ID}/payment-connections`, {
    headers, data: { terminal_number: TERMINAL, api_name: API_NAME },
  }))
  const body = await response.json()
  if (body.reason === 'already_connected' && body.connection_id) {
    connectionId = body.connection_id as string
    return connectionId
  }
  expect(response.ok(), JSON.stringify(body)).toBe(true)
  connectionId = body.data.id as string
  return connectionId
}

async function createPaymentForm(
  request: APIRequestContext,
  baseURL: string | undefined,
  block: Record<string, unknown> = {},
): Promise<PaymentForm> {
  const headers = await apiHeaders(request)
  await expectPaymentsOpen(request, headers)
  const connection = await ensureConnection(request, headers)
  const nameId = randomUUID()
  const form = await createPublicFormFixture(request, baseURL, {
    title: `סדנת קרמיקה ${randomUUID().slice(0, 8)}`,
    theme: 'default',
    dark_mode: 'light',
    language: 'he',
    layout_rtl: true,
    submitted_text: ENDING,
    properties: [
      { id: nameId, name: 'שם מלא', type: 'text', required: true, hidden: false },
      {
        id: randomUUID(),
        name: 'תשלום',
        type: 'payment',
        provider: 'cardcom',
        connection_id: connection,
        amount_source: 'fixed',
        amount: '180',
        max_installments: 3,
        product_name: 'סדנת קרמיקה',
        document: { mode: 'none' },
        ...block,
      },
    ],
  }, () => {})
  return { form, nameId }
}

async function submissions(request: APIRequestContext, form: OwnedPublicForm) {
  const response = await retryRateLimitedRequest(() => request.get(`${API_BASE_URL}/open/forms/${form.id}/submissions`, {
    headers: form.headers,
  }))
  expect(response.ok(), `Submissions HTTP ${response.status()}`).toBe(true)
  return (await response.json()).data as Array<{ payment?: Record<string, any> }>
}

async function dismissConsent(page: Page) {
  const consent = page.getByRole('button', { name: /הכרחיות בלבד|אישור הכול/ }).first()
  if (await consent.isVisible().catch(() => false)) {
    await consent.click()
    await expect(consent).toBeHidden({ timeout: 10_000 })
  }
}

async function dismissGuidedTour(page: Page) {
  const skip = page.locator('.formy-tour-skip').first()
  const appeared = await skip.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true).catch(() => false)
  if (!appeared) return
  await skip.click()
  await expect(page.locator('.driver-overlay')).toBeHidden({ timeout: 10_000 })
  // Skipping is recorded by a request; leaving before it lands brings the
  // same tour back on the next page.
  await page.waitForLoadState('networkidle').catch(() => {})
}

// A tour that opens over the settings dialog closes it when skipped (the
// click lands outside the dialog), so the dialog is opened again until it
// stays open.
async function openPaymentSettings(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'תשלומים' })
  const terminal = dialog.getByRole('textbox', { name: 'מספר מסוף' })
  await expect(async () => {
    await page.goto(`/home?workspace_id=${WORKSPACE_ID}&workspace-settings=payments`)
    await dismissGuidedTour(page)
    await expect(terminal).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(600)
    await expect(terminal).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 180_000 })
  return { dialog, terminal }
}

// Hydration can land between the keystrokes and the submit and empty the
// fields, so the login retries until it takes (as form-editor-preview.spec.ts).
async function loginUi(page: Page) {
  await page.goto('/login')
  const email = page.locator('input[name="email"]')
  const password = page.locator('input[name="password"]')
  await expect(email).toBeEnabled({ timeout: 60_000 })
  await page.waitForLoadState('networkidle').catch(() => {})
  await dismissConsent(page)

  await expect(async () => {
    if (/\/home$/.test(new URL(page.url()).pathname)) return
    for (const [input, value] of [[email, 'e2e@example.test'], [password, 'Abcd@1234']] as const) {
      await input.click()
      await input.fill('')
      await input.pressSequentially(value)
    }
    await expect(email).toHaveValue('e2e@example.test', { timeout: 2_000 })
    await expect(password).toHaveValue('Abcd@1234', { timeout: 2_000 })
    await dismissConsent(page)
    await page.locator('form button[type="submit"]').first().click()
    await expect(page).toHaveURL(/\/home$/, { timeout: 10_000 })
  }).toPass({ timeout: 90_000 })

  await dismissGuidedTour(page)
}

/** Fill the form and send it: the next page is Cardcom's. */
async function submitAndReachCardcom(page: Page, { form, nameId }: PaymentForm) {
  await page.goto(`/forms/${form.slug}`)
  const name = page.locator(`#block-${nameId} input`)
  await expect(name).toBeVisible({ timeout: 60_000 })
  await dismissConsent(page)
  await name.fill('דנה לוי')
  await snap(page, `form-${page.viewportSize()?.width}`)
  await page.getByRole('button', { name: PAYMENT.submit_and_pay, exact: true }).click()
  await expectCardcomPage(page)
}

async function expectCardcomPage(page: Page) {
  await expect(page).toHaveURL(new RegExp(`^${escapeRegExp(FAKE_URL)}/External/lowProfileClearing/${TERMINAL}\\.aspx`), { timeout: 30_000 })
  await expect(page.getByTestId('fake-cardcom-amount')).toContainText('180.00')
  await expect(page.getByTestId('fake-cardcom-product')).toHaveText('סדנת קרמיקה')
}

async function payOnCardcom(page: Page, installments = 1) {
  if (installments > 1) await page.getByTestId('fake-cardcom-installments').selectOption(String(installments))
  await page.getByTestId('fake-cardcom-pay').click()
}

async function expectState(page: Page, state: string, heading: string) {
  await expect(page.getByTestId('payment-status')).toHaveAttribute('data-state', state, { timeout: 30_000 })
  await expect(page.getByTestId('payment-status-heading')).toHaveText(heading)
}

async function expectPaid(page: Page, { installments = 1 } = {}) {
  await expectState(page, 'paid', FLOW.paid_title)
  const receipt = page.getByTestId('payment-receipt')
  await expect(receipt).toContainText('₪180')
  await expect(receipt).toContainText('0008')
  if (installments > 1) await expect(receipt).toContainText(String(installments))
  await expect(page.getByText(ENDING)).toBeVisible()
  // Cardcom's own parameters never stay in the address.
  const address = new URL(page.url())
  expect(address.searchParams.get('lowprofilecode')).toBeNull()
  expect(address.searchParams.get('ResponeCode')).toBeNull()
}

test.describe('Payments in forms with the pretend Cardcom', () => {
  test('the owner connects a terminal, and a wrong API name is explained', async ({ page, request }) => {
    await expectPaymentsOpen(request, await apiHeaders(request))
    await loginUi(page)
    const { dialog, terminal } = await openPaymentSettings(page)
    await snap(page, 'connect-empty')

    await terminal.fill(TERMINAL)
    const apiName = dialog.getByRole('textbox', { name: 'שם משתמש API (API Name)' })
    await apiName.fill('wrong-api-name')
    await dialog.getByRole('button', { name: 'חיבור קארדקום', exact: true }).click()
    await expect(dialog.getByRole('alert')).toBeVisible({ timeout: 30_000 })
    await snap(page, 'connect-wrong-key')

    await apiName.fill(API_NAME)
    const connected = page.waitForResponse(response =>
      new URL(response.url()).pathname === `/open/workspaces/${WORKSPACE_ID}/payment-connections`
      && response.request().method() === 'POST')
    await dialog.getByRole('button', { name: 'חיבור קארדקום', exact: true }).click()
    const response = await connected
    expect(response.ok(), await response.text()).toBe(true)
    connectionId = (await response.json()).data.id
    await expect(dialog.getByText(TERMINAL, { exact: true })).toBeVisible()
    await snap(page, 'connect-done')
    // The API name never comes back to the browser.
    expect(JSON.stringify(await response.json())).not.toContain(API_NAME)
  })

  test('the owner adds a payment block in the editor and saves it', async ({ page, request, baseURL }) => {
    const headers = await apiHeaders(request)
    await expectPaymentsOpen(request, headers)
    const connection = await ensureConnection(request, headers)
    const form = await createPublicFormFixture(request, baseURL, {
      title: `טופס בלי תשלום ${randomUUID().slice(0, 8)}`,
      theme: 'default', dark_mode: 'light', language: 'he', layout_rtl: true,
      properties: [{ id: randomUUID(), name: 'שם מלא', type: 'text', required: true, hidden: false }],
    }, () => {})

    await loginUi(page)
    await page.goto(`/forms/${form.slug}/edit`)
    await expect(page.locator('#form-editor')).toBeVisible({ timeout: 60_000 })
    await dismissGuidedTour(page)

    await page.locator('.editor-add-button').click()
    await page.locator('button[data-block-type="payment"]').click()
    await expect(page.getByTestId('cardcom-payment-connection')).toContainText(TERMINAL, { timeout: 30_000 })
    await page.getByRole('textbox', { name: 'סכום לתשלום' }).fill('180')
    await page.getByText('לא להפיק מסמך דרך קארדקום', { exact: true }).click()
    await snap(page, 'editor-payment-block')

    const saved = page.waitForResponse(response =>
      new URL(response.url()).pathname === `/open/forms/${form.id}` && response.request().method() === 'PUT')
    const modifier = await page.evaluate(() => /Macintosh;/.test(navigator.userAgent) ? 'Meta' : 'Control')
    await page.keyboard.press(`${modifier}+s`)
    const response = await saved
    expect(response.ok(), await response.text()).toBe(true)
    const block = response.request().postDataJSON().properties.find((field: { type: string }) => field.type === 'payment')
    expect(block).toMatchObject({ provider: 'cardcom', connection_id: connection, amount_source: 'fixed', document: { mode: 'none' } })
    expect(Number(block.amount)).toBe(180)
  })

  test('the respondent fills, pays in installments and lands on the thank-you page; the owner sees it paid', async ({ page, request, baseURL }) => {
    const fixture = await createPaymentForm(request, baseURL)
    await submitAndReachCardcom(page, fixture)
    await snap(page, 'cardcom-page')
    await payOnCardcom(page, 3)
    await expectPaid(page, { installments: 3 })
    await snap(page, 'paid-1280')

    const [submission] = await submissions(request, fixture.form)
    expect(submission.payment).toMatchObject({
      status: 'paid',
      amount_minor: 18000,
      paid: { amount_minor: 18000, installments: 3, card_last4: '0008' },
    })
    expect(await submissions(request, fixture.form)).toHaveLength(1)

    await loginUi(page)
    await page.goto(`/forms/${fixture.form.slug}/show/submissions`)
    await dismissGuidedTour(page)
    // The phone card list carries the same cell, hidden on a wide screen.
    const cell = page.getByTestId('submissions-overview').getByTestId('submission-payment-cell')
    await expect(cell).toBeVisible({ timeout: 60_000 })
    await expect(cell).toContainText(he.payments.owner.status.paid)
    await snap(page, 'owner-submissions')
  })

  test('a declined card can try again, and the second try pays', async ({ page, request, baseURL }) => {
    const fixture = await createPaymentForm(request, baseURL)
    await submitAndReachCardcom(page, fixture)
    await page.getByTestId('fake-cardcom-decline').click()
    await expectState(page, 'declined', FLOW.declined_title)
    await snap(page, 'declined-1280')

    await page.getByTestId('payment-pay').click()
    await expectCardcomPage(page)
    await payOnCardcom(page)
    await expectPaid(page)
    const [submission] = await submissions(request, fixture.form)
    expect(submission.payment).toMatchObject({ status: 'paid', paid: { installments: 1 } })
  })

  test('leaving Cardcom\'s page without paying keeps the response, and the payer can go back to pay', async ({ page, request, baseURL }) => {
    const fixture = await createPaymentForm(request, baseURL)
    await submitAndReachCardcom(page, fixture)
    await page.getByTestId('fake-cardcom-cancel').click()
    await expectState(page, 'cancelled', FLOW.cancelled_title)
    // The new state's heading takes focus, so a screen reader reads it out,
    // and a heading is no control: no focus ring around it.
    const heading = page.getByTestId('payment-status-heading')
    await expect(heading).toBeFocused()
    await expect(heading).toHaveCSS('outline-style', 'none')
    await snap(page, 'cancelled-1280')
    const [waiting] = await submissions(request, fixture.form)
    expect(waiting.payment).toMatchObject({ status: 'awaiting_payment' })

    await page.getByTestId('payment-pay').click()
    await expectCardcomPage(page)
    await payOnCardcom(page)
    await expectPaid(page)
  })

  test('a payer who abandons the payment page is offered it again on the form', async ({ page, request, baseURL }) => {
    const fixture = await createPaymentForm(request, baseURL)
    await submitAndReachCardcom(page, fixture)

    await page.goto(`/forms/${fixture.form.slug}`)
    const banner = page.getByTestId('payment-resume-banner')
    await expect(banner).toBeVisible({ timeout: 60_000 })
    await expect(banner).toContainText('₪180')
    await snap(page, 'resume-banner')
    await page.getByTestId('payment-resume-action').click()
    await expectCardcomPage(page)
    await payOnCardcom(page)
    await expectPaid(page)
    expect(await submissions(request, fixture.form)).toHaveLength(1)
  })

  test('an embedded form opens Cardcom in a new tab and learns the result there', async ({ page, request, baseURL, context }) => {
    const fixture = await createPaymentForm(request, baseURL)
    // A business's own site on another origin, with the form embedded.
    await page.goto(`${FAKE_URL}/__fake/embed?src=${encodeURIComponent(`${baseURL}/forms/${fixture.form.slug}`)}`)
    const frame = page.frameLocator('iframe')
    const name = frame.locator(`#block-${fixture.nameId} input`)
    await expect(name).toBeVisible({ timeout: 60_000 })
    await name.fill('דנה לוי')
    await frame.getByRole('button', { name: PAYMENT.submit_and_pay, exact: true }).click()

    const link = frame.getByTestId('payment-open-link')
    await expect(link).toBeVisible({ timeout: 30_000 })
    await snap(page, 'embedded-link')
    const [cardcom] = await Promise.all([context.waitForEvent('page'), link.click()])
    await expectCardcomPage(cardcom)
    await expect(frame.getByTestId('payment-status')).toHaveAttribute('data-state', 'waiting')
    await snap(page, 'embedded-waiting')

    await payOnCardcom(cardcom)
    await expect(cardcom.getByTestId('payment-status')).toHaveAttribute('data-state', 'paid', { timeout: 30_000 })
    await expect(cardcom.getByTestId('payment-close-tab')).toBeVisible()
    await snap(cardcom, 'new-tab-paid')
    await expect(frame.getByTestId('payment-status')).toHaveAttribute('data-state', 'paid', { timeout: 60_000 })
    await snap(page, 'embedded-paid')
  })

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

    test('the whole way fits a 390px screen', async ({ page, request, baseURL }) => {
      const fixture = await createPaymentForm(request, baseURL)
      await submitAndReachCardcom(page, fixture)
      await page.getByTestId('fake-cardcom-cancel').click()
      await expectState(page, 'cancelled', FLOW.cancelled_title)
      await snap(page, 'cancelled-390')
      const pay = page.getByTestId('payment-pay')
      const box = await pay.boundingBox()
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

      await pay.click()
      await expectCardcomPage(page)
      await payOnCardcom(page, 2)
      await expectPaid(page, { installments: 2 })
      await snap(page, 'paid-390')
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    })
  })
})
