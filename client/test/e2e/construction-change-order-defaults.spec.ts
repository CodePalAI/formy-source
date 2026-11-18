import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'construction-change-order-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  project: 'change-order-project-reference',
  site: 'change-order-site-location',
  reference: 'change-order-reference',
  date: 'change-order-date',
  requester: 'change-order-requester-name',
  email: 'change-order-requester-email',
  originalScope: 'change-order-original-scope',
  description: 'change-order-description',
  trade: 'change-order-trade',
  costEffect: 'change-order-cost-effect',
  amount: 'change-order-amount',
  currency: 'change-order-currency',
  scheduleEffect: 'change-order-schedule-effect',
  scheduleDays: 'change-order-schedule-days',
  attachment: 'change-order-attachment',
  decisionMaker: 'change-order-decision-maker',
  decisionRole: 'change-order-decision-role',
  decision: 'change-order-decision',
  decisionDate: 'change-order-decision-date',
  previousReference: 'change-order-previous-reference',
  notes: 'change-order-notes',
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

type Change = {
  reference: string, scope: string, proposal: string, cost: string, schedule: string,
  decision: string, amount?: string, days?: string, previous?: string,
}

// The date field is a popover calendar, not a typed input, so the respondent
// path has to go through the picker the way a real submitter would.
async function pickDate(page: Page, id: string, day: number) {
  const trigger = page.locator(`button[id="${id}"]`)
  await trigger.click()
  await page.locator('.vc-day:not(.is-not-in-month) .vc-day-content')
    .filter({ hasText: new RegExp(`^${day}$`) }).first().click()
  await expect(trigger).toContainText(new RegExp(`\\b0?${day}\\b`))
}

async function fillChange(page: Page, change: Change) {
  await ready(page)
  await page.locator(`input[id="${ids.project}"]`).fill('PRJ-DEMO-42')
  await page.locator(`input[id="${ids.reference}"]`).fill(change.reference)
  await pickDate(page, ids.date, 15)
  await page.locator(`input[id="${ids.requester}"]`).fill('בדיקת מנהל עבודה')
  await page.locator(`input[id="${ids.email}"]`).fill('change@example.test')
  await page.locator(`textarea[id="${ids.originalScope}"]`).fill(change.scope)
  await page.locator(`textarea[id="${ids.description}"]`).fill(change.proposal)
  for (const label of [change.cost, change.schedule, change.decision]) {
    await page.getByText(label, { exact: true }).click()
  }
  if (change.amount) await page.locator(`input[id="${ids.amount}"]`).fill(change.amount)
  if (change.days) await page.locator(`input[id="${ids.scheduleDays}"]`).fill(change.days)
  if (change.previous) await page.locator(`input[id="${ids.previousReference}"]`).fill(change.previous)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(21)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(21)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.project, ids.reference, ids.date, ids.requester, ids.email,
    ids.originalScope, ids.description, ids.costEffect, ids.scheduleEffect, ids.decision,
  ])
  // A magnitude that cannot go negative, with direction held in its own choice.
  expect(form.properties.find(field => field.id === ids.amount)).toMatchObject({ type: 'number', min_value: 0 })
  expect(form.properties.find(field => field.id === ids.scheduleDays)).toMatchObject({ type: 'number', min_value: 0 })
  expect(form.properties.find(field => field.id === ids.decision).select.options.map(option => option.name)).toEqual([
    'ממתין להחלטת הלקוח', 'אושר על ידי הלקוח', 'נדחה על ידי הלקוח', 'נדרשת הצעה מתוקנת',
  ])
  // The base form stays unsigned so the free path works; the single upload is optional.
  expect(form.properties.some(field => field.type === 'signature')).toBe(false)
  expect(form.properties.filter(field => field.type === 'files').map(field => field.required)).toEqual([false])
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, accepted and rejected changes with real export', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(10)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('הסיכום המקורי שממנו חורגים')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/הוראת שינוי לפרויקט בנייה/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /כל שינוי נשמר כרשומה נפרדת/)

  await fillChange(page, {
    reference: 'CO-DEMO-01', scope: 'ריצוף גרניט פורצלן 60 על 60 בסלון',
    proposal: 'בדיקת תצוגה מקדימה של הוראת שינוי', cost: 'ללא שינוי בעלות',
    schedule: 'ללא שינוי בלוח הזמנים', decision: 'ממתין להחלטת הלקוח',
  })
  await page.getByRole('button', { name: 'שמירת הוראת השינוי', exact: true }).click()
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
    [ids.project]: 'PRJ-DEMO-42', [ids.reference]: 'CO-DEMO-99', [ids.date]: '2026-09-02',
    [ids.requester]: 'בדיקת אימות', [ids.email]: 'change@example.test',
    [ids.originalScope]: 'סעיף מקורי', [ids.description]: 'שינוי מוצע',
    [ids.costEffect]: 'ללא שינוי בעלות', [ids.scheduleEffect]: 'ללא שינוי בלוח הזמנים',
    [ids.decision]: 'ממתין להחלטת הלקוח',
  }
  for (const [override, invalidId] of [
    [{ [ids.originalScope]: undefined }, ids.originalScope],
    [{ [ids.decision]: undefined }, ids.decision],
    [{ [ids.email]: 'not-an-email' }, ids.email],
    // A negative magnitude would make the direction field meaningless.
    [{ [ids.amount]: -100 }, ids.amount],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than quietly stored as a new value.
    [{ [ids.decision]: 'decision-approved' }, ids.decision],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    expect(errors).toHaveProperty(invalidId)
    for (const optional of [ids.site, ids.trade, ids.attachment, ids.notes]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two independent cases: an accepted material substitution that
  // costs more, and a schedule-only variation the customer rejected.
  const cases: Array<Change & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 }, reference: 'CO-DEMO-07',
      scope: 'ריצוף גרניט פורצלן 60 על 60 בסלון, לפי סעיף 4 בהסכם',
      proposal: 'החלפה לדגם 80 על 80 לבקשת הלקוח, כולל התאמת חיתוכים בפתחים',
      cost: 'תוספת עלות', amount: '4800', schedule: 'ללא שינוי בלוח הזמנים',
      decision: 'אושר על ידי הלקוח',
    },
    {
      viewport: { width: 1280, height: 900 }, reference: 'CO-DEMO-08',
      scope: 'מועד סיום מוסכם 20 בספטמבר, לפי סעיף 9 בהסכם',
      proposal: 'דחיית מועד הסיום בשל אספקה מאוחרת של הריצוף, ללא שינוי בהיקף',
      cost: 'ללא שינוי בעלות', schedule: 'דחיית מועד הסיום', days: '8',
      decision: 'נדחה על ידי הלקוח',
    },
  ]
  for (const [index, change] of cases.entries()) {
    const context = await browser.newContext({ viewport: change.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.amount}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: 'שמירת הוראת השינוי', exact: true }).click()
      await expect(respondent.locator(`textarea[id="${ids.originalScope}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.description}"]`)).toHaveAttribute('aria-invalid', 'true')
    }
    await fillChange(respondent, change)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('change-order-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: 'שמירת הוראת השינוי', exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    await expect(respondent.getByText('הוראת השינוי נשמרה כרשומה נפרדת', { exact: false })).toBeVisible()
    await context.close()
  }

  // The rejected schedule change is resubmitted under its own new reference,
  // which must not overwrite or re-decide the record it replaces.
  const revision = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.reference]: 'CO-DEMO-09', [ids.previousReference]: 'CO-DEMO-08',
      [ids.originalScope]: 'מועד סיום מוסכם 20 בספטמבר, לפי סעיף 9 בהסכם',
      [ids.description]: 'לוח זמנים חלופי: השלמת הריצוף בשלבים ללא דחיית המסירה',
      [ids.scheduleEffect]: 'ללא שינוי בלוח הזמנים', [ids.decision]: 'אושר על ידי הלקוח',
    },
  })
  expect(revision.ok()).toBe(true)

  const records = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.meta.total).toBe(3)
  const byReference = Object.fromEntries(records.data.map(record => [record.data[ids.reference], record]))
  expect(Object.keys(byReference).sort()).toEqual(['CO-DEMO-07', 'CO-DEMO-08', 'CO-DEMO-09'])
  expect(new Set(records.data.map(record => record.id)).size).toBe(3)

  const accepted = byReference['CO-DEMO-07']
  expect(accepted.data[ids.decision]).toBe('אושר על ידי הלקוח')
  expect(accepted.data[ids.costEffect]).toBe('תוספת עלות')
  expect(Number(accepted.data[ids.amount])).toBe(4800)
  expect(accepted.data[ids.scheduleEffect]).toBe('ללא שינוי בלוח הזמנים')
  expect(accepted.data[ids.scheduleDays] ?? null).toBeNull()

  // The core exit criterion: a rejected change stays rejected, keeps its own
  // original-scope text, and is not altered by the later approved revision.
  const rejected = byReference['CO-DEMO-08']
  expect(rejected.data[ids.decision]).toBe('נדחה על ידי הלקוח')
  expect(rejected.data[ids.decision]).not.toBe(accepted.data[ids.decision])
  expect(rejected.data[ids.costEffect]).toBe('ללא שינוי בעלות')
  expect(rejected.data[ids.amount] ?? null).toBeNull()
  expect(Number(rejected.data[ids.scheduleDays])).toBe(8)
  expect(rejected.data[ids.previousReference] ?? null).toBeNull()
  expect(byReference['CO-DEMO-09'].data[ids.previousReference]).toBe('CO-DEMO-08')
  expect(rejected.id).not.toBe(byReference['CO-DEMO-09'].id)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of ['CO-DEMO-07', 'CO-DEMO-08', 'CO-DEMO-09', '4800']) expect(csv).toContain(text)
  // The decision survives the export intact: approved appears once per approved
  // record and the rejection is still readable as a rejection.
  expect(csv.split('נדחה על ידי הלקוח')).toHaveLength(2)
  expect(csv.split('אושר על ידי הלקוח')).toHaveLength(3)
  await test.info().attach('change-order-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains change-order intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`change-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת קבלן חדש')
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
