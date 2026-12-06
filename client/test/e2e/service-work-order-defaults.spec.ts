import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'service-work-order-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  reference: 'wo-reference',
  source: 'wo-source',
  sourceReference: 'wo-source-reference',
  authorization: 'wo-authorization',
  customer: 'wo-customer',
  contact: 'wo-contact',
  site: 'wo-site',
  scope: 'wo-scope',
  exclusions: 'wo-exclusions',
  priority: 'wo-priority',
  scheduleState: 'wo-schedule-state',
  plannedDate: 'wo-planned-date',
  assignment: 'wo-assignment',
  assignee: 'wo-assignee',
  readiness: 'wo-readiness',
  access: 'wo-access',
  materials: 'wo-materials',
  estimatedHours: 'wo-estimated-hours',
  instructions: 'wo-instructions',
  attachments: 'wo-attachments',
  signature: 'wo-signature',
  notes: 'wo-notes',
}
const sourceQuote = 'הצעת מחיר שאושרה'
const authWritten = 'הלקוח אישר בכתב'
const authVerbal = 'הלקוח אישר בעל פה, טרם התקבל אישור בכתב'
const scheduleNone = 'טרם נקבע מועד'
const scheduleConfirmed = 'מועד תואם מול הלקוח'
const assignNone = 'טרם שויך לאיש צוות'
const assignTeam = 'שויך לצוות'
const readyGo = 'מוכן לביצוע'
const readyBlockedAccess = 'ממתין לאישור גישה או להרשאת כניסה'
const priorityNormal = 'רגילה'
const submit = 'שמירת הזמנת העבודה'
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

// Splits a CSV into records on the newlines that are not inside a quoted cell,
// so a multi-line answer stays part of the row it belongs to.
function csvRows(csv: string) {
  const rows: string[] = []
  let current = ''
  let quoted = false
  for (const char of csv) {
    if (char === '"') quoted = !quoted
    if (char === '\n' && !quoted) {
      rows.push(current)
      current = ''
      continue
    }
    current += char
  }
  if (current) rows.push(current)
  return rows
}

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

// The planned date is a popover calendar, not a typed input. Re-clicking an
// already selected day clears it, so a trigger already showing the day is left
// alone.
async function pickDate(page: Page, id: string, day: number) {
  const trigger = page.locator(`button[id="${id}"]`)
  const dayShown = new RegExp(`\\b0?${day}\\b`)
  await expect(async () => {
    if (dayShown.test(await trigger.innerText())) return
    if (await trigger.getAttribute('aria-expanded') !== 'true') {
      // On a narrow viewport the popover opens against the fold, so the trigger
      // has to be in view before the calendar is positioned.
      await trigger.scrollIntoViewIfNeeded()
      await trigger.click()
    }
    const popover = page.locator(`[id="${await trigger.getAttribute('aria-controls')}"]`)
    await popover.locator('.vc-day:not(.is-not-in-month) .vc-day-content')
      .filter({ hasText: new RegExp(`^${day}$`) }).first().click({ force: true })
    await expect(trigger).toContainText(dayShown, { timeout: 8_000 })
  }).toPass({ timeout: 45_000 }).catch(async (error) => {
    await test.info().attach(`pickdate-${id}.png`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })
    throw new Error(`pickDate(${id}, day ${day}) failed at ${page.url()}, trigger "${await trigger.innerText().catch(() => '?')}"\n${error.message}`)
  })
  await page.keyboard.press('Escape')
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
}

async function choose(page: Page, id: string, value: string) {
  const field = page.locator(`[id="${id}"]`)
  // Radio-style fields render the options inline; dropdown fields put the id on
  // the trigger button and reveal role="option" items once opened.
  if (await field.getAttribute('role') === 'radiogroup') {
    await field.getByText(value, { exact: true }).first().click()
    return
  }
  await field.scrollIntoViewIfNeeded()
  await field.click()
  await page.getByRole('option', { name: value, exact: true }).first().click()
}

type WorkOrder = {
  reference: string, source: string, authorization: string, customer: string,
  site: string, scope: string, priority: string, scheduleState: string,
  assignment: string, readiness: string, sourceReference?: string,
  contact?: string, exclusions?: string, plannedDay?: number, assignee?: string,
  access?: string, materials?: string, estimatedHours?: string,
  instructions?: string, notes?: string,
}

async function fillOrder(page: Page, order: WorkOrder) {
  await ready(page)
  await page.locator(`input[id="${ids.reference}"]`).fill(order.reference)
  if (order.sourceReference) await page.locator(`input[id="${ids.sourceReference}"]`).fill(order.sourceReference)
  await page.locator(`input[id="${ids.customer}"]`).fill(order.customer)
  if (order.contact) await page.locator(`input[id="${ids.contact}"]`).fill(order.contact)
  await page.locator(`input[id="${ids.site}"]`).fill(order.site)
  await page.locator(`textarea[id="${ids.scope}"]`).fill(order.scope)
  if (order.exclusions) await page.locator(`textarea[id="${ids.exclusions}"]`).fill(order.exclusions)
  if (order.plannedDay) await pickDate(page, ids.plannedDate, order.plannedDay)
  if (order.assignee) await page.locator(`input[id="${ids.assignee}"]`).fill(order.assignee)
  if (order.access) await page.locator(`textarea[id="${ids.access}"]`).fill(order.access)
  if (order.materials) await page.locator(`textarea[id="${ids.materials}"]`).fill(order.materials)
  if (order.estimatedHours) await page.locator(`input[id="${ids.estimatedHours}"]`).fill(order.estimatedHours)
  if (order.instructions) await page.locator(`textarea[id="${ids.instructions}"]`).fill(order.instructions)
  if (order.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(order.notes)
  for (const [id, value] of [
    [ids.source, order.source], [ids.authorization, order.authorization],
    [ids.priority, order.priority], [ids.scheduleState, order.scheduleState],
    [ids.assignment, order.assignment], [ids.readiness, order.readiness],
  ] as const) await choose(page, id, value)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(22)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(22)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.reference, ids.source, ids.authorization, ids.customer, ids.site,
    ids.scope, ids.priority, ids.scheduleState, ids.assignment, ids.readiness,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion starts in the schema: scope, schedule, assignment and
  // prior authorisation are four separate stated answers.
  expect(byId[ids.scheduleState].select.options.map(option => option.name)[0]).toBe(scheduleNone)
  expect(byId[ids.assignment].select.options.map(option => option.name)[0]).toBe(assignNone)
  expect(byId[ids.readiness].select.options.map(option => option.name)).toContain(readyBlockedAccess)
  // A planned date is optional, so an unscheduled order is a complete record.
  expect(byId[ids.plannedDate]).toMatchObject({ type: 'date', required: false })
  expect(byId[ids.assignee].required).toBe(false)
  expect(byId[ids.exclusions]).toMatchObject({ type: 'text', required: false, multi_lines: true })
  expect(byId[ids.signature]).toMatchObject({ type: 'signature', required: false })
  expect(byId[ids.attachments]).toMatchObject({ type: 'files', required: false })
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a planned repair from an accepted quote and a job waiting for access', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(10)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('מצב המוכנות לביצוע')
  expect(html).toContain(scheduleNone)
  expect(html).toContain(assignNone)
  expect(html).toContain('application/ld+json')
  // The public page never sells the form as dispatch or a live technician app.
  expect(html).not.toContain('שיבוץ אוטומטי')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/הזמנת עבודה/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillOrder(page, {
    reference: 'WO-DEMO-1042', source: sourceQuote, authorization: authWritten,
    customer: 'לקוח דוגמה בע״מ', site: 'רחוב דוגמה 1, חדר מכונות',
    scope: 'החלפת משאבה דוגמה ובדיקת אטימות אחרי ההחלפה',
    priority: priorityNormal, scheduleState: scheduleNone,
    assignment: assignNone, readiness: readyBlockedAccess,
  })
  await page.getByRole('button', { name: submit, exact: true }).click()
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
    [ids.reference]: 'WO-DEMO-1042', [ids.source]: sourceQuote,
    [ids.authorization]: authWritten, [ids.customer]: 'לקוח דוגמה בע״מ',
    [ids.site]: 'רחוב דוגמה 1, חדר מכונות',
    [ids.scope]: 'החלפת משאבה דוגמה ובדיקת אטימות אחרי ההחלפה',
    [ids.priority]: priorityNormal, [ids.scheduleState]: scheduleNone,
    [ids.assignment]: assignNone, [ids.readiness]: readyBlockedAccess,
  }
  for (const [override, invalidId] of [
    [{ [ids.reference]: undefined }, ids.reference],
    // The approved source is what makes this an instruction rather than a
    // request, so it cannot be omitted.
    [{ [ids.source]: undefined }, ids.source],
    [{ [ids.authorization]: undefined }, ids.authorization],
    [{ [ids.customer]: undefined }, ids.customer],
    [{ [ids.site]: undefined }, ids.site],
    [{ [ids.scope]: undefined }, ids.scope],
    [{ [ids.priority]: undefined }, ids.priority],
    // Schedule, assignment and readiness are stated, never inferred from a save.
    [{ [ids.scheduleState]: undefined }, ids.scheduleState],
    [{ [ids.assignment]: undefined }, ids.assignment],
    [{ [ids.readiness]: undefined }, ids.readiness],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.readiness]: 'wo-ready-go' }, ids.readiness],
    [{ [ids.assignment]: 'wo-assign-team' }, ids.assignment],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    expect(errors).toHaveProperty(invalidId)
    // The deliberately optional fields never become collateral blockers, so an
    // unscheduled, unassigned order is still a complete record.
    for (const optional of [
      ids.sourceReference, ids.contact, ids.exclusions, ids.plannedDate,
      ids.assignee, ids.access, ids.materials, ids.estimatedHours,
      ids.instructions, ids.attachments, ids.signature, ids.notes,
    ]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two synthetic cases, submitted from two viewports: a planned
  // repair linked to an accepted quote, and a job waiting for access
  // permission that stays unassigned and not ready.
  const orders: Array<WorkOrder & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      reference: 'WO-DEMO-1043', source: sourceQuote, sourceReference: 'QUOTE-DEMO-77',
      authorization: authWritten, customer: 'לקוח דוגמה בע״מ',
      contact: 'אחראי אתר דוגמה, 000-0000000', site: 'רחוב דוגמה 1, חדר מכונות',
      scope: 'החלפת משאבה דוגמה בחדר המכונות ובדיקת אטימות אחרי ההחלפה',
      exclusions: 'אינו כולל תיקון הקיר, צביעה או החלפת צנרת ראשית',
      priority: priorityNormal, scheduleState: scheduleConfirmed, plannedDay: 16,
      assignment: assignTeam, assignee: 'צוות דוגמה', readiness: readyGo,
      materials: 'משאבה דוגמה, אטמים', estimatedHours: '4',
      instructions: 'לתאם עם אחראי האתר לפני סגירת המים',
    },
    {
      viewport: { width: 1280, height: 900 },
      reference: 'WO-DEMO-1044', source: 'פנייה או קריאת שירות שאושרה',
      authorization: authVerbal, customer: 'לקוח דוגמה בע״מ',
      site: 'רחוב דוגמה 9, אזור מאובטח',
      scope: 'בדיקת מערכת מיזוג דוגמה באזור המאובטח',
      priority: priorityNormal, scheduleState: scheduleNone,
      assignment: assignNone, readiness: readyBlockedAccess,
      access: 'נדרשת הרשאת כניסה לאזור המאובטח וליווי של אחראי דוגמה',
      notes: 'ההזמנה אינה יוצאת לדרך עד שתתקבל ההרשאה',
    },
  ]
  for (const [index, order] of orders.entries()) {
    const context = await browser.newContext({ viewport: order.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.customer}"]`)).toHaveAttribute('aria-invalid', 'true')
      // The validation alert stays on screen and covers the middle of a narrow
      // viewport, including the calendar popover; a reload clears it and
      // returns the respondent to an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    }
    await fillOrder(respondent, order)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('service-work-order-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to imply a
    // reserved slot, an assignment, a purchase order or performed work.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('אינה משריינת מועד')
    await expect(success).toContainText('אינה משייכת עובד אוטומטית')
    await expect(success).toContainText('אינה תיעוד של עבודה שבוצעה')
    await expect(success).not.toContainText('העבודה בוצעה')
    await expect(success).not.toContainText('המועד נשמר ביומן')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  // Case one: the planned repair. It refers to the accepted quote, and the
  // reference is stored as a plain identifier with no cross-form linkage.
  const planned = stored.data.find(record => record.data[ids.reference] === 'WO-DEMO-1043')
  expect(planned.data[ids.source]).toBe(sourceQuote)
  expect(planned.data[ids.sourceReference]).toBe('QUOTE-DEMO-77')
  expect(planned.data[ids.authorization]).toBe(authWritten)
  expect(planned.data[ids.exclusions]).toContain('אינו כולל')
  expect(planned.data[ids.scheduleState]).toBe(scheduleConfirmed)
  expect(planned.data[ids.plannedDate]).toBeTruthy()
  expect(planned.data[ids.assignment]).toBe(assignTeam)
  expect(planned.data[ids.assignee]).toBe('צוות דוגמה')
  expect(planned.data[ids.readiness]).toBe(readyGo)
  expect(Number(planned.data[ids.estimatedHours])).toBe(4)
  expect(planned.data[ids.signature] ?? null).toBeNull()

  // Case two: the job waiting for access. It is neither scheduled, nor
  // assigned, nor ready, and saving it changed none of those.
  const blocked = stored.data.find(record => record.data[ids.reference] === 'WO-DEMO-1044')
  expect(blocked.data[ids.authorization]).toBe(authVerbal)
  expect(blocked.data[ids.scheduleState]).toBe(scheduleNone)
  expect(blocked.data[ids.plannedDate] ?? null).toBeNull()
  expect(blocked.data[ids.assignment]).toBe(assignNone)
  expect(blocked.data[ids.assignment]).not.toBe(assignTeam)
  expect(blocked.data[ids.assignee] ?? null).toBeNull()
  expect(blocked.data[ids.readiness]).toBe(readyBlockedAccess)
  expect(blocked.data[ids.readiness]).not.toBe(readyGo)
  expect(blocked.data[ids.access]).toContain('הרשאת כניסה')
  // The two orders stay independently readable and do not affect each other.
  expect(planned.data[ids.readiness]).toBe(readyGo)
  expect(blocked.data[ids.reference]).not.toBe(planned.data[ids.reference])
  // Nothing the template stores is performed work, an invoice or a payment.
  // (The platform's own submission `status` key is not a template answer.)
  const answered = Object.keys(blocked.data).filter(key => key.startsWith('wo-'))
  expect(answered.filter(key => /invoice|payment|paid|completed|actual_hours|signature_customer/i.test(key))).toHaveLength(0)
  expect(answered).toContain(ids.readiness)
  expect(answered).toContain(ids.scheduleState)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of ['WO-DEMO-1043', 'WO-DEMO-1044', readyGo, readyBlockedAccess, scheduleNone, assignNone]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const plannedRow = rows.find(row => row.includes('WO-DEMO-1043'))
  const blockedRow = rows.find(row => row.includes('WO-DEMO-1044'))
  expect(plannedRow).toBeTruthy()
  expect(blockedRow).toBeTruthy()
  // The blocked job is exported as unscheduled, unassigned and not ready, and
  // is never upgraded by the ready record next to it.
  expect(blockedRow).toContain(scheduleNone)
  expect(blockedRow).toContain(assignNone)
  expect(blockedRow).toContain(readyBlockedAccess)
  expect(blockedRow).not.toContain(readyGo)
  expect(blockedRow).not.toContain(assignTeam)
  expect(blockedRow).not.toContain('QUOTE-DEMO-77')
  // The planned repair keeps its own confirmed schedule and assignment.
  expect(plannedRow).toContain(scheduleConfirmed)
  expect(plannedRow).toContain(assignTeam)
  expect(plannedRow).toContain(readyGo)
  expect(plannedRow).not.toContain(readyBlockedAccess)
  // No exported column claims performed work, an invoice or an acceptance.
  const header = rows[0]
  expect(header).not.toMatch(/חשבונית|סכום לתשלום|אישור מסירה|שעות שבוצעו/)
  expect(header).toContain('מצב המוכנות לביצוע')
  expect(header).toContain('מה אינו כלול בעבודה')
  await test.info().attach('service-work-order-export.csv', { body: csv, contentType: 'text/csv' })
  // A third order with no planned date at all is accepted, so an unscheduled
  // brief is a first-class record rather than an incomplete one.
  const unscheduled = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: { ...valid, [ids.reference]: 'WO-DEMO-1045' },
  })
  expect(unscheduled.ok()).toBe(true)
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains work order intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`work-order-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מנהל שירות')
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
