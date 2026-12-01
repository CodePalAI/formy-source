import { randomUUID } from 'node:crypto'
import { expect as playwrightExpect, test, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'

const slug = 'work-log-form-template'
const expect = playwrightExpect.configure({ timeout: 30_000 })
const api = process.env.PLAYWRIGHT_API_BASE_URL!
const ui = process.env.PLAYWRIGHT_BASE_URL!

async function hydrated(page: Page) {
  await expect.poll(() => page.evaluate(() => {
    const root = document.getElementById('__nuxt')
    const app = root ? Reflect.get(root, '__vue_app__') : undefined
    return app?.$nuxt?.isHydrating === false
  }).catch(error => {
    if (error.message.includes('Execution context was destroyed')) return false
    throw error
  })).toBe(true)
}

async function prepare(page: Page) {
  page.setDefaultTimeout(30_000)
  page.setDefaultNavigationTimeout(60_000)
  await page.addLocatorHandler(page.getByRole('button', { name: 'הכרחיות בלבד', exact: true }), button => button.click())
  await page.addLocatorHandler(page.locator('.formy-tour-skip').first(), button => button.click())
}

test('blank download and real Free daily-log registration, copy, publication and independent records', async ({ page, browser, request }, testInfo) => {
  test.setTimeout(360_000)
  for (const origin of [api, ui]) {
    expect(['127.0.0.1', 'localhost']).toContain(new URL(origin).hostname)
    expect(new URL(origin).port).not.toBe('')
  }
  expect(process.env.PLAYWRIGHT_NO_WEB_SERVER).toBe('1')
  const id = randomUUID()
  const email = `worklog-${id}@business.test`
  const password = 'Synthetic-Worklog-002!'
  const title = `Synthetic work log ${id}`
  await prepare(page)
  await page.goto(`/templates/${slug}`)
  await hydrated(page)
  await expect(page.locator('h1')).toHaveCount(1)
  await expect(page.locator('h1')).toHaveText('יומן עבודה יומי להדפסה ולדיווח דיגיטלי')
  const download = page.getByRole('link', { name: 'הורדת יומן ריק להדפסה - חינם, ללא הרשמה', exact: true }).first()
  await expect(download).toHaveAttribute('href', '/files/work-log-blank.pdf')
  await download.focus()
  await expect(download).toBeFocused()
  const pdfResponse = await request.get(`${ui}${await download.getAttribute('href')}`)
  expect(pdfResponse.ok()).toBe(true)
  expect(pdfResponse.headers()['content-type']).toContain('application/pdf')
  expect((await PDFDocument.load(await pdfResponse.body())).getPageCount()).toBe(1)
  const ssr = await request.get(`${ui}/templates/${slug}`)
  const html = await ssr.text()
  expect(html).toContain('בתבנית הזו שדות השעות והחומרים הם טקסט')
  expect(html).not.toContain('סיכום שעות וחומרים לפי לקוח אוטומטית')
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', `${ui}/templates/${slug}`)

  // The preview is an actual form, not an image of one.
  await page.locator('#work-log-worker-name').fill('צוות הדגמה')
  await page.locator('#work-log-site-client').fill('אתר הדגמה')
  await page.locator('#work-log-tasks').fill('בדיקת תצוגה ללא שמירת דיווח')
  await page.locator('#work-log-date').click()
  await page.locator('.vc-day.is-today .vc-day-content').click()
  await page.getByRole('button', { name: 'שליחת היומן', exact: true }).click()
  await expect(page.locator('.template-demo-success')).toContainText('כלום לא נשלח')

  await page.getByRole('link', { name: 'יצירת יומן דיגיטלי לשימוש חוזר', exact: true }).first().click()
  await expect(page).toHaveURL(new RegExp(`/register\\?.*template=${slug}`))
  await hydrated(page)
  await page.locator('input[name=email]').fill(email)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type=submit]').click()
  await page.locator('input[name=name]').fill('עסק בדיקה ליומן עבודה')
  await page.locator('input[name=password]').fill(password)
  const registered = page.waitForResponse(response => response.url() === `${api}/register` && response.request().method() === 'POST')
  await page.locator('form button[type=submit]').click()
  const registration = await registered
  expect(registration.ok()).toBe(true)
  const { user } = await registration.json()
  expect(user.email).toBe(email)
  expect(Boolean(user.admin || user.moderator || user.template_editor)).toBe(false)
  await expect(page.getByTestId('welcome-start-selected-template')).toBeVisible()
  await page.getByTestId('welcome-start-selected-template').click()
  await expect(page.locator('#form-editor')).toBeVisible()
  await expect(page.locator('.form-editor-preview')).toContainText('חתימת עובד אינה אישור לקוח')

  // Verification is a local fixture, not a bypass of production email delivery.
  const adminLogin = await request.post(`${api}/login`, { data: { email: 'e2e@example.test', password: 'Abcd@1234' } })
  expect(adminLogin.ok()).toBe(true)
  const verified = await request.patch(`${api}/admin/users/${user.id}/email-verification`, {
    headers: { Authorization: `Bearer ${(await adminLogin.json()).token}`, Accept: 'application/json' },
  })
  expect(verified.ok()).toBe(true)
  await page.close()
  const authorContext = await browser.newContext()
  page = await authorContext.newPage()
  await prepare(page)
  await page.goto(`/register?template=${slug}`, { waitUntil: 'domcontentloaded' })
  await hydrated(page)
  await page.locator('header a[href^="/login"]').click()
  await expect(page).toHaveURL(new RegExp(`/login\\?.*template=${slug}`))
  await expect(page.getByTestId('login-page')).toBeVisible()
  await expect(page.getByTestId('register-page')).toHaveCount(0)
  await hydrated(page)
  await page.locator('input[name=email]').fill(email)
  await page.locator('input[name=password]').fill(password)
  await expect(page.locator('input[name=email]')).toHaveValue(email)
  await expect(page.locator('input[name=password]')).toHaveValue(password)
  const loggedIn = page.waitForResponse(response => response.url() === `${api}/login` && response.request().method() === 'POST')
  await page.locator('form button[type=submit]').click()
  const login = await loggedIn
  expect(login.ok()).toBe(true)
  const headers = { Authorization: `Bearer ${(await login.json()).token}`, Accept: 'application/json' }
  await expect(page).toHaveURL(`${ui}/forms/create?template=${slug}`)
  await expect(page.locator('#form-editor')).toBeVisible()
  await expect(page.locator('.form-editor-preview')).toContainText('חתימת עובד אינה אישור לקוח')
  await page.goto(`/templates/${slug}`)
  await hydrated(page)
  const create = page.getByRole('link', { name: 'יצירת יומן דיגיטלי לשימוש חוזר', exact: true }).first()
  await expect(create).toHaveAttribute('href', `/forms/create?template=${slug}`)
  await create.click()
  await expect(page.locator('#form-editor')).toBeVisible()
  const workspaces = await (await request.get(`${api}/open/workspaces`, { headers })).json()
  expect(workspaces).toHaveLength(1)
  expect(workspaces[0].plan_tier).toBe('free')

  await page.locator('#form-editor-title').fill(title)
  const uploadRow = page.locator('[role=listitem]').filter({ hasText: 'צירוף תמונות מהשטח' }).first()
  await uploadRow.locator('.field-settings-button').click()
  await page.getByRole('button', { name: 'פעולות נוספות', exact: true }).click()
  await page.getByRole('menuitem', { name: /^הסרה/ }).click()
  await expect(page.locator('[role=listitem]').filter({ hasText: 'צירוף תמונות מהשטח' })).toHaveCount(0)
  const published = page.waitForResponse(async response => {
    if (!response.url().startsWith(`${api}/open/forms`) || !['POST', 'PUT'].includes(response.request().method()) || !response.ok()) return false
    return (await response.json()).form?.visibility === 'public'
  })
  await page.getByTestId('save-form-button').click()
  const form = (await (await published).json()).form
  expect(form.title).toBe(title)
  expect(form.published_at).toBeTruthy()
  expect(form.properties.filter(field => field.type === 'files')).toEqual([])
  expect(form.properties.map(field => field.id)).toEqual([
    'work-log-header', 'work-log-date', 'work-log-worker-name', 'work-log-site-client',
    'work-log-start-time', 'work-log-end-time', 'work-log-tasks', 'work-log-materials',
    'work-log-issues', 'work-log-signature',
  ])
  expect(form.properties.find(field => field.id === 'work-log-signature')).toMatchObject({ required: false, type: 'signature' })
  await expect(page).toHaveURL(`${ui}/forms/${form.slug}/show/share`)

  for (const day of [0, 1]) {
    const context = await browser.newContext(day ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {})
    const respondent = await context.newPage()
    await prepare(respondent)
    await respondent.goto(`${ui}/forms/${form.slug}`)
    await hydrated(respondent)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    for (const field of ['worker-name', 'site-client', 'tasks', 'issues']) await expect(respondent.locator(`#work-log-${field}`)).toHaveValue('')
    await respondent.locator('#work-log-date').focus()
    await respondent.keyboard.press('Enter')
    await respondent.locator('.vc-day.in-month .vc-day-content').nth(5 + day).click()
    await respondent.locator('#work-log-worker-name').fill(`צוות בדיקה ${day}`)
    await respondent.locator('#work-log-site-client').fill(`אתר סינתטי ${day}`)
    await respondent.locator('#work-log-start-time').fill('08:00')
    await respondent.locator('#work-log-end-time').fill(day ? '14:30' : '16:00')
    await respondent.locator('#work-log-tasks').fill(`עבודה עצמאית ליום ${day}`)
    await respondent.locator('#work-log-materials').fill(`${day + 1} מטר כבל`)
    await respondent.locator('#work-log-issues').fill(day ? 'נדרשת חזרה לתיקון. זהו דיווח עובד ולא אישור לקוח.' : 'הפסקה של 30 דקות')
    if (day) {
      const signature = respondent.locator('#work-log-signature')
      await signature.locator('input[type=checkbox]').tap()
      const canvas = signature.locator('canvas')
      await canvas.scrollIntoViewIfNeeded()
      const box = await canvas.boundingBox()
      expect(box).not.toBeNull()
      const touch = await context.newCDPSession(respondent)
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box!.x + 15, y: box!.y + 40 }] })
      for (let step = 1; step <= 12; step++) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box!.x + 15 + step * 8, y: box!.y + 40 + Math.sin(step) * 20 }] })
      }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await touch.detach()
    }
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: 'שליחת היומן', exact: true }).click()
    expect((await submitted).ok()).toBe(true)
    await expect(respondent.getByText('הדיווח נשלח בהצלחה.', { exact: false })).toBeVisible()
    await respondent.screenshot({ path: testInfo.outputPath(`day-${day}-success.png`), fullPage: true })
    await context.close()
  }
  const records = await (await request.get(`${api}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.data).toHaveLength(2)
  expect(new Set(records.data.map(row => row.data['work-log-date'])).size).toBe(2)
  expect(new Set(records.data.map(row => row.data['work-log-worker-name'])).size).toBe(2)
  await page.removeLocatorHandler(page.locator('.formy-tour-skip').first())
  await page.goto(`${ui}/forms/${form.slug}/show/submissions`)
  await hydrated(page)
  const tourFinished = page.waitForResponse(response => response.url() === `${api}/user/tours/submissions/complete` && response.request().method() === 'POST')
  await page.locator('.formy-tour-skip').first().click()
  expect((await tourFinished).ok()).toBe(true)
  await expect(page.locator('.formy-tour-skip')).toBeHidden()
  for (const row of records.data) {
    expect(row.form_id).toBe(form.id)
    const signed = row.data['work-log-worker-name'] === 'צוות בדיקה 1'
    if (signed) {
      expect(row.data['work-log-signature']).toHaveLength(1)
      expect(row.data['work-log-issues']).toContain('לא אישור לקוח')
    }
    else expect(row.data['work-log-signature'] || null).toBeNull()
    await page.goto(`${ui}/forms/${form.slug}/show/submissions`)
    await hydrated(page)
    await page.locator(`[data-testid="submission-overview-row"][data-submission-id="${row.id}"]`).getByTestId('submission-view-button').click()
    const detail = page.getByTestId('submission-detail-dialog')
    await expect(detail).toContainText(row.data['work-log-worker-name'])
    await detail.getByTestId('submission-export-trigger').click()
    const dialog = page.getByTestId('submission-export-modal')
    await dialog.getByRole('radio', { name: /PDF/ }).check()
    await dialog.getByTestId('submission-export-submit').click()
    const iframe = page.locator('iframe[aria-hidden=true]')
    await expect(iframe).toHaveCount(1)
    const frame = await iframe.elementHandle().then(element => element!.contentFrame())
    expect(frame).not.toBeNull()
    await expect.poll(() => frame!.locator('html').getAttribute('data-pdf-paginated')).toBe('ready')
    await expect(frame!.locator('body')).toContainText(row.data['work-log-worker-name'])
    await expect(frame!.locator('body')).not.toContainText(`צוות בדיקה ${signed ? 0 : 1}`)
    const printable = await page.context().newPage()
    await printable.setContent(await frame!.content())
    await printable.evaluate(() => document.fonts.ready)
    const bytes = await printable.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true })
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1)
    await testInfo.attach(`day-${row.id}-actual-print.pdf`, { body: bytes, contentType: 'application/pdf' })
    await printable.screenshot({ path: testInfo.outputPath(`day-${signed ? 1 : 0}-actual-print.png`), fullPage: true })
    await printable.close()
  }
  await testInfo.attach('owned-fixture', { body: JSON.stringify({ userId: user.id, email, title, formId: form.id, formSlug: form.slug }), contentType: 'application/json' })
  const finalWorkspace = await (await request.get(`${api}/open/workspaces`, { headers })).json()
  expect(finalWorkspace[0].signed_submissions_used).toBe(1)
  await authorContext.close()
})
