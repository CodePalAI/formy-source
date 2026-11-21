import { expect, test, type Page } from '@playwright/test'

// Use an isolated Codex stack with the original public lead schema seeded.
const slug = 'sales-lead-capture-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  name: 'b16bde93-d993-4fc7-977c-8d6efba46cf9',
  company: '3dd42153-7e96-443e-96bf-893c7d28187c',
  email: '78ca3628-1929-4a62-b36e-46846b2ee179',
  phone: 'f9be30e7-78ba-481e-b245-09d18c47e474',
  budget: '4c369010-cde9-464d-8ba6-cbf377d6f128',
  source: 'f6957373-16f9-43cf-a0d7-ad8a9d01c253',
  enquiry: '381dacc5-e63e-4247-ae39-a5e4660e589f',
}
const owned: Array<{ id: number, token: string }> = []
test.setTimeout(180_000)
test.use({ actionTimeout: 30_000, navigationTimeout: 60_000 })

test.beforeEach(({ baseURL }) => {
  expect(['localhost', '127.0.0.1']).toContain(new URL(baseURL!).hostname)
  expect(['localhost', '127.0.0.1']).toContain(new URL(apiBase).hostname)
})

test.afterEach(async ({ request }) => {
  for (const form of owned.splice(0)) {
    const response = await request.delete(`${apiBase}/open/forms/${form.id}`, {
      headers: { Authorization: `Bearer ${form.token}`, Accept: 'application/json' },
    })
    expect(response.ok()).toBe(true)
  }
})

async function ready(page: Page) {
  // The assertion is unchanged — the page must still reach a fully hydrated
  // state. Only the patience matches the 30s this file already allows for
  // actions, because the dev server compiles a route on first request and the
  // 5s default expect timeout races that compile rather than the app.
  await expect.poll(() => page.locator('#__nuxt').evaluate(root =>
    Reflect.get(root, '__vue_app__')?.config.globalProperties.$nuxt?.isHydrating,
  ), { timeout: 30_000 }).toBe(false)
  for (const name of ['דילוג על הסיור', 'הכרחיות בלבד']) {
    const button = page.getByRole('button', { name, exact: true })
    if (await button.isVisible()) await button.click()
  }
}

async function fillEnquiry(page: Page, name: string, email: string, enquiry: string) {
  await ready(page)
  await page.locator(`input[id="${ids.name}"]`).fill(name)
  await page.keyboard.press('Tab')
  await expect(page.locator(`input[id="${ids.company}"]`)).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.locator(`input[id="${ids.email}"]`)).toBeFocused()
  await page.keyboard.type(email)
  await page.locator(`textarea[id="${ids.enquiry}"]`).fill(enquiry)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(8)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(8)
  expect(form.properties.filter(field => field.required).map(field => field.id))
    .toEqual([ids.name, ids.email, ids.enquiry])
  expect(form.properties.find(field => field.id === ids.budget)).toMatchObject({ type: 'number', required: false })
  expect(form.properties.find(field => field.id === ids.source).select.options.map(option => option.value))
    .toEqual(['website', 'referral', 'advertisement', 'other'])
  expect(form.properties.some(field => ['signature', 'checkbox'].includes(field.type))).toBe(false)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, unknown-budget and qualified enquiries with real export', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(6)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('שלוש שאלות חובה בלבד')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/טופס לידים למכירות בעברית/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /חברה, טלפון, תקציב ומקור פנייה הם רשות/)
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /טופס לידים למכירות/)
  await fillEnquiry(page, 'בדיקת תצוגה', 'preview@example.test', 'בירור ראשוני ללא תקציב מגובש')
  await page.getByRole('button', { name: 'שליחת הפנייה', exact: true }).click()
  await expect(page.locator('.template-demo-success')).toBeVisible()
  await page.locator('.template-demo-success a').click()
  await expect(page).toHaveURL(new RegExp(`/register\\?.*template=${slug}`))
  await page.locator(`a[href*="/login?"][href*="template=${slug}"]`).first().click()
  await expect(page.getByRole('heading', { name: 'התחברות ל-Formy', exact: true })).toBeVisible()
  await ready(page)
  await page.locator('input[name="email"]').fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const login = page.waitForResponse(response => response.url() === `${apiBase}/login` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const token = (await (await login).json()).token
  await expect(page).toHaveURL(new RegExp(`/forms/create\\?.*template=${slug}`))
  await expect(page.getByTestId('save-form-button')).toBeVisible()
  await ready(page)
  const created = page.waitForResponse(response => response.url() === `${apiBase}/open/forms` && response.request().method() === 'POST')
  await page.getByTestId('save-form-button').click()
  const createdResponse = await created
  expect(createdResponse.ok()).toBe(true)
  const { form } = await createdResponse.json()
  owned.push({ id: form.id, token })
  expectDefaults(form)
  expect(form.visibility).toBe('public')
  expect(createdResponse.request().postDataJSON().template_source.slug).toBe(slug)
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  expectDefaults(await (await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })).json())

  for (const [answers, invalidId] of [
    [{ [ids.name]: 'בדיקת אימות', [ids.email]: 'invalid-email', [ids.enquiry]: 'בירור עסקי' }, ids.email],
    [{ [ids.name]: 'בדיקת אימות', [ids.email]: 'valid@example.test' }, ids.enquiry],
    [{ [ids.name]: 'בדיקת אימות', [ids.email]: 'valid@example.test', [ids.enquiry]: 'בירור עסקי', [ids.budget]: 'unknown' }, ids.budget],
    // The catalog `value` key is inert metadata, not the wire format. The
    // allowlist the server judges an answer against is built from the option
    // *names* (AnswerFormRequest::getSelectPropertyOptions), and the renderer
    // emits the same name (mapSelectOptionsForRenderer). Asserting the raw
    // English key is refused is what pins that contract down, so a future
    // change cannot quietly switch the stored identity of an existing answer.
    [{ [ids.name]: 'בדיקת אימות', [ids.email]: 'valid@example.test', [ids.enquiry]: 'בירור עסקי', [ids.source]: 'referral' }, ids.source],
  ] as const) {
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data: answers, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    expect(errors).toHaveProperty(invalidId)
    for (const optional of [ids.company, ids.phone, ids.source].filter(id => id !== invalidId)) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await expect(page).toHaveURL(new RegExp(`/forms/create\\?.*template=${slug}`))
  await expect(page.locator(`input[id="${ids.email}"]`).first()).toHaveAttribute('type', 'email')

  for (const index of [0, 1]) {
    const context = await browser.newContext({ viewport: index ? { width: 1280, height: 900 } : { width: 390, height: 844 } })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.email}"]`)).toHaveValue('')
    await expect(respondent.locator(`input[id="${ids.budget}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: 'שליחת הפנייה', exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.email}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.enquiry}"]`)).toHaveAttribute('aria-invalid', 'true')
    }
    await fillEnquiry(respondent, index ? 'בדיקת רוכש מוכן' : 'בדיקת אדם פרטי', `lead-${index}@example.test`,
      index ? 'מעוניינים באתר תדמית של חמישה עמודים בחודש הבא' : 'מחפש ייעוץ לעסק עתידי, עדיין ללא תקציב')
    if (index) {
      await respondent.locator(`input[id="${ids.company}"]`).fill('חברת דוגמה סינתטית')
      await respondent.locator(`input[id="${ids.phone}"]`).fill('0501234567')
      await respondent.locator(`input[id="${ids.budget}"]`).fill('5000')
      await respondent.getByText('המלצה', { exact: true }).click()
    }
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('lead-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: 'שליחת הפנייה', exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    await expect(respondent.getByText('תודה, הפנייה נשלחה לבדיקת העסק.', { exact: false })).toBeVisible()
    await context.close()
  }
  const records = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.meta.total).toBe(2)
  const first = records.data.find(record => record.data[ids.email] === 'lead-0@example.test')
  const second = records.data.find(record => record.data[ids.email] === 'lead-1@example.test')
  expect(first.id).not.toBe(second.id)
  for (const id of [ids.company, ids.phone, ids.budget, ids.source]) expect(first.data[id] ?? null).toBeNull()
  expect(Number(second.data[ids.budget])).toBe(5000)
  // Read the expected answer off the saved structure rather than hardcoding it,
  // which ties three things together in one assertion: the option the respondent
  // clicked, the stable `referral` key the catalog records for it, and the
  // identity actually stored on the submission.
  const referral = form.properties.find(field => field.id === ids.source)
    .select.options.find(option => option.value === 'referral')
  expect(referral.name).toBe('המלצה')
  expect(second.data[ids.source]).toBe(referral.name)
  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of ['lead-0@example.test', 'lead-1@example.test', 'חברת דוגמה סינתטית', '5000']) expect(csv).toContain(text)
  // The export carries the same stored identity, once — the unqualified record
  // left the optional source blank and must not acquire one on the way out.
  expect(csv.split(referral.name)).toHaveLength(2)
  await test.info().attach('lead-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains lead intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`lead-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת עסק חדש')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const registered = page.waitForResponse(response => response.url() === `${apiBase}/register` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const response = await registered
  expect(response.ok()).toBe(true)
  const token = (await response.json()).token
  await expect(page).toHaveURL(new RegExp(`/welcome\\?.*template=${slug}`))
  await page.getByTestId('welcome-start-selected-template').click()
  await expect(page.getByTestId('save-form-button')).toBeVisible()
  await ready(page)
  const created = page.waitForResponse(result => result.url() === `${apiBase}/open/forms` && result.request().method() === 'POST')
  const saveKey = await page.evaluate(() => /Macintosh;/.test(navigator.userAgent) ? 'Meta+s' : 'Control+s')
  await page.keyboard.press(saveKey)
  const saved = await created
  expect(saved.ok()).toBe(true)
  const { form } = await saved.json()
  owned.push({ id: form.id, token })
  expectDefaults(form)
  expect(form.visibility).toBe('draft')
  expect(saved.request().postDataJSON().template_source.slug).toBe(slug)
})
