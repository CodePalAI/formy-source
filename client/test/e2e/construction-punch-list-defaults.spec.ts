import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'construction-punch-list-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  project: 'punch-list-project',
  location: 'punch-list-location',
  reference: 'punch-list-item-reference',
  recordType: 'punch-list-record-type',
  inspectionDate: 'punch-list-inspection-date',
  inspector: 'punch-list-inspector',
  issue: 'punch-list-issue',
  severity: 'punch-list-severity',
  trade: 'punch-list-trade',
  contact: 'punch-list-responsible-contact',
  targetDate: 'punch-list-target-date',
  photo: 'punch-list-photo',
  proposedFix: 'punch-list-proposed-fix',
  outcome: 'punch-list-outcome',
  verificationDate: 'punch-list-verification-date',
  notes: 'punch-list-notes',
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
  // The dev server compiles a route on first request, which the 5s default
  // expect timeout races; the page must still reach a fully hydrated state.
  await expect.poll(() => page.locator('#__nuxt').evaluate(root =>
    Reflect.get(root, '__vue_app__')?.config.globalProperties.$nuxt?.isHydrating,
  ), { timeout: 30_000 }).toBe(false)
  for (const name of ['דילוג על הסיור', 'הכרחיות בלבד']) {
    const button = page.getByRole('button', { name, exact: true })
    if (await button.isVisible()) await button.click()
  }
}

// The date fields are popover calendars, not typed inputs, so a respondent has
// to go through the picker.
async function pickDate(page: Page, id: string, day: number) {
  const trigger = page.locator(`button[id="${id}"]`)
  await trigger.click()
  await page.locator('.vc-day:not(.is-not-in-month) .vc-day-content')
    .filter({ hasText: new RegExp(`^${day}$`) }).first().click()
  await expect(trigger).toContainText(new RegExp(`\\b0?${day}\\b`))
}

type Defect = {
  location: string, reference: string, recordType: string, issue: string,
  severity: string, outcome: string, trade?: string, fix?: string,
}

async function fillDefect(page: Page, defect: Defect) {
  await ready(page)
  await page.locator(`input[id="${ids.project}"]`).fill('PRJ-DEMO-42')
  await page.locator(`input[id="${ids.location}"]`).fill(defect.location)
  await page.locator(`input[id="${ids.reference}"]`).fill(defect.reference)
  await pickDate(page, ids.inspectionDate, 15)
  await page.locator(`input[id="${ids.inspector}"]`).fill('בדיקת מנהל עבודה')
  await page.locator(`textarea[id="${ids.issue}"]`).fill(defect.issue)
  for (const label of [defect.recordType, defect.severity, defect.outcome]) {
    await page.getByText(label, { exact: true }).click()
  }
  if (defect.trade) await page.locator(`input[id="${ids.trade}"]`).fill(defect.trade)
  if (defect.fix) await page.locator(`textarea[id="${ids.proposedFix}"]`).fill(defect.fix)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(16)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(16)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.project, ids.location, ids.reference, ids.recordType,
    ids.inspectionDate, ids.inspector, ids.issue, ids.severity, ids.outcome,
  ])
  // Whether a defect is closed is decided in the outcome field, never inferred
  // from the repair text, so the repair field must stay optional.
  expect(form.properties.find(field => field.id === ids.proposedFix).required).toBe(false)
  expect(form.properties.find(field => field.id === ids.outcome).select.options.map(option => option.name))
    .toEqual(['פתוח', 'נדרשת בדיקה חוזרת', 'תוקן ואומת', 'לא ניתן היה לבדוק בביקור הזה'])
  expect(form.properties.find(field => field.id === ids.recordType).select.options.map(option => option.name))
    .toEqual(['בדיקה ראשונה', 'בדיקה חוזרת'])
  // No signature keeps the free path intact; the one upload stays optional.
  expect(form.properties.some(field => field.type === 'signature')).toBe(false)
  expect(form.properties.filter(field => field.type === 'files').map(field => field.required)).toEqual([false])
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, two located defects and a failed recheck with real export', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(9)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('חדר או מיקום מדויק')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/רשימת ליקויים לפני מסירה/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /בדיקה חוזרת נרשמת כרשומה נפרדת/)

  await fillDefect(page, {
    location: 'קומה 3, דירה 12, חדר רחצה הורים', reference: 'PL-DEMO-001',
    recordType: 'בדיקה ראשונה', issue: 'בדיקת תצוגה מקדימה של רשומת ליקוי',
    severity: 'גמר ואסתטיקה', outcome: 'פתוח',
  })
  await page.getByRole('button', { name: 'שמירת רשומת הליקוי', exact: true }).click()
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
  expect(createdResponse.request().postDataJSON().template_source.slug).toBe(slug)
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  expectDefaults(await (await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })).json())

  const valid = {
    [ids.project]: 'PRJ-DEMO-42', [ids.location]: 'קומה 1, דירה 4, מטבח',
    [ids.reference]: 'PL-DEMO-999', [ids.recordType]: 'בדיקה ראשונה',
    [ids.inspectionDate]: '2026-09-15', [ids.inspector]: 'בדיקת אימות',
    [ids.issue]: 'ליקוי לבדיקה', [ids.severity]: 'גמר ואסתטיקה', [ids.outcome]: 'פתוח',
  }
  for (const [override, invalidId] of [
    // Location and reference are what keep two similar defects apart.
    [{ [ids.location]: undefined }, ids.location],
    [{ [ids.reference]: undefined }, ids.reference],
    [{ [ids.outcome]: undefined }, ids.outcome],
    [{ [ids.recordType]: undefined }, ids.recordType],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.outcome]: 'outcome-verified' }, ids.outcome],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    expect(errors).toHaveProperty(invalidId)
    for (const optional of [ids.trade, ids.contact, ids.photo, ids.proposedFix, ids.notes]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two independent cases: an open finish defect, and a second
  // defect at a different location, submitted from two different viewports.
  const defects: Array<Defect & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      location: 'קומה 3, דירה 12, חדר רחצה הורים', reference: 'PL-DEMO-014',
      recordType: 'בדיקה ראשונה',
      issue: 'כתם וגלים בגמר הצבע על הקיר המערבי, בשטח של כחצי מטר',
      severity: 'גמר ואסתטיקה', outcome: 'פתוח', trade: 'צבע',
    },
    {
      viewport: { width: 1280, height: 900 },
      location: 'קומה 1, דירה 4, מטבח', reference: 'PL-DEMO-015',
      recordType: 'בדיקה ראשונה', issue: 'ברז המטבח מטפטף בחיבור לקיר',
      severity: 'משפיע על שימוש', outcome: 'פתוח', trade: 'אינסטלציה',
    },
  ]
  for (const [index, defect] of defects.entries()) {
    const context = await browser.newContext({ viewport: defect.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.location}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: 'שמירת רשומת הליקוי', exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.location}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.issue}"]`)).toHaveAttribute('aria-invalid', 'true')
    }
    await fillDefect(respondent, defect)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('punch-list-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: 'שמירת רשומת הליקוי', exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    await expect(respondent.getByText('רשומת הליקוי נשמרה', { exact: false })).toBeVisible()
    await context.close()
  }

  // The recheck: the contractor did repair the wall, and the inspector still
  // found the shade wrong. Describing a repair must not close the defect.
  const recheck = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.location]: 'קומה 3, דירה 12, חדר רחצה הורים',
      [ids.reference]: 'PL-DEMO-014', [ids.recordType]: 'בדיקה חוזרת',
      [ids.inspectionDate]: '2026-09-22', [ids.inspector]: 'בדיקת מפקח',
      [ids.issue]: 'הגוון החדש אינו תואם את שאר הקיר',
      [ids.proposedFix]: 'הקיר שויף, נצבע ביסוד ונצבע מחדש במלואו',
      [ids.outcome]: 'נדרשת בדיקה חוזרת',
    },
  })
  expect(recheck.ok()).toBe(true)

  const records = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.meta.total).toBe(3)
  expect(new Set(records.data.map(record => record.id)).size).toBe(3)

  // Two defects at different locations stay distinguishable.
  const wall = records.data.filter(record => record.data[ids.reference] === 'PL-DEMO-014')
  const tap = records.data.find(record => record.data[ids.reference] === 'PL-DEMO-015')
  expect(wall).toHaveLength(2)
  expect(tap.data[ids.location]).toBe('קומה 1, דירה 4, מטבח')
  expect(tap.data[ids.severity]).toBe('משפיע על שימוש')
  expect(new Set(records.data.map(record => record.data[ids.location])).size).toBe(2)

  const initial = wall.find(record => record.data[ids.recordType] === 'בדיקה ראשונה')
  const followUp = wall.find(record => record.data[ids.recordType] === 'בדיקה חוזרת')
  expect(initial.id).not.toBe(followUp.id)
  // The first inspection is untouched by the later one.
  expect(initial.data[ids.outcome]).toBe('פתוח')
  expect(initial.data[ids.proposedFix] ?? null).toBeNull()
  // The core exit criterion: a described repair is not a verification.
  expect(followUp.data[ids.proposedFix]).toContain('נצבע מחדש')
  expect(followUp.data[ids.outcome]).toBe('נדרשת בדיקה חוזרת')
  expect(followUp.data[ids.outcome]).not.toBe('תוקן ואומת')
  expect(followUp.data[ids.verificationDate] ?? null).toBeNull()
  expect(records.data.some(record => record.data[ids.outcome] === 'תוקן ואומת')).toBe(false)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of ['PL-DEMO-014', 'PL-DEMO-015', 'קומה 1, דירה 4, מטבח', 'בדיקה חוזרת']) {
    expect(csv).toContain(text)
  }
  // Nothing in the export reads as a closed defect, and both open records
  // survive the round trip as open.
  expect(csv).not.toContain('תוקן ואומת')
  expect(csv.split('פתוח')).toHaveLength(3)
  await test.info().attach('punch-list-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains punch-list intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`punch-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מפקח חדש')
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
