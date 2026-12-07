import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'remote-work-request-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  reference: 'rw-reference',
  employee: 'rw-employee',
  team: 'rw-team',
  manager: 'rw-manager',
  requestType: 'rw-request-type',
  startDate: 'rw-start-date',
  endDate: 'rw-end-date',
  proposedDays: 'rw-proposed-days',
  availability: 'rw-availability',
  workLocation: 'rw-work-location',
  coverage: 'rw-coverage',
  onsiteDays: 'rw-onsite-days',
  equipmentNeed: 'rw-equipment-need',
  equipmentReference: 'rw-equipment-reference',
  policyReference: 'rw-policy-reference',
  reviewDate: 'rw-review-date',
  decision: 'rw-decision',
  decisionOwner: 'rw-decision-owner',
  decisionDate: 'rw-decision-date',
  approvedDays: 'rw-approved-days',
  conditions: 'rw-conditions',
  revisionReference: 'rw-revision-reference',
  attachments: 'rw-attachments',
  signature: 'rw-signature',
  notes: 'rw-notes',
}
const typeSingle = 'יום בודד'
const typeWeekly = 'הסדר שבועי חוזר (היברידי)'
const equipmentUnchecked = 'טרם נבדק'
const equipmentNone = 'לא נדרשים ציוד או גישה נוספים'
const equipmentReady = 'קיים ומאושר'
const decisionPending = 'טרם נבחנה בידי מנהל/ת'
const decisionModified = 'אושרה בשינויים'
const decisionApproved = 'אושרה כפי שהוגשה'
const submit = 'שליחת הבקשה לבחינת מנהל/ת'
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

// The dates are popover calendars, not typed inputs. Re-clicking an already
// selected day clears it, so a trigger already showing the day is left alone.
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

type Arrangement = {
  reference: string, employee: string, manager: string, requestType: string,
  startDay: number, proposedDays: string, availability: string, coverage: string,
  equipmentNeed: string, decision: string, team?: string, endDay?: number,
  workLocation?: string, onsiteDays?: string, equipmentReference?: string,
  policyReference?: string, reviewDay?: number, decisionOwner?: string,
  decisionDay?: number, approvedDays?: string, conditions?: string, notes?: string,
}

async function fillRequest(page: Page, arrangement: Arrangement) {
  await ready(page)
  await page.locator(`input[id="${ids.reference}"]`).fill(arrangement.reference)
  await page.locator(`input[id="${ids.employee}"]`).fill(arrangement.employee)
  if (arrangement.team) await page.locator(`input[id="${ids.team}"]`).fill(arrangement.team)
  await page.locator(`input[id="${ids.manager}"]`).fill(arrangement.manager)
  await pickDate(page, ids.startDate, arrangement.startDay)
  if (arrangement.endDay) await pickDate(page, ids.endDate, arrangement.endDay)
  await page.locator(`textarea[id="${ids.proposedDays}"]`).fill(arrangement.proposedDays)
  await page.locator(`input[id="${ids.availability}"]`).fill(arrangement.availability)
  if (arrangement.workLocation) await page.locator(`input[id="${ids.workLocation}"]`).fill(arrangement.workLocation)
  await page.locator(`textarea[id="${ids.coverage}"]`).fill(arrangement.coverage)
  if (arrangement.onsiteDays) await page.locator(`textarea[id="${ids.onsiteDays}"]`).fill(arrangement.onsiteDays)
  if (arrangement.equipmentReference) await page.locator(`input[id="${ids.equipmentReference}"]`).fill(arrangement.equipmentReference)
  if (arrangement.policyReference) await page.locator(`input[id="${ids.policyReference}"]`).fill(arrangement.policyReference)
  if (arrangement.reviewDay) await pickDate(page, ids.reviewDate, arrangement.reviewDay)
  if (arrangement.decisionOwner) await page.locator(`input[id="${ids.decisionOwner}"]`).fill(arrangement.decisionOwner)
  if (arrangement.decisionDay) await pickDate(page, ids.decisionDate, arrangement.decisionDay)
  if (arrangement.approvedDays) await page.locator(`textarea[id="${ids.approvedDays}"]`).fill(arrangement.approvedDays)
  if (arrangement.conditions) await page.locator(`textarea[id="${ids.conditions}"]`).fill(arrangement.conditions)
  if (arrangement.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(arrangement.notes)
  for (const [id, value] of [
    [ids.requestType, arrangement.requestType],
    [ids.equipmentNeed, arrangement.equipmentNeed],
    [ids.decision, arrangement.decision],
  ] as const) await choose(page, id, value)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(25)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(25)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.reference, ids.employee, ids.manager, ids.requestType, ids.startDate,
    ids.proposedDays, ids.availability, ids.coverage, ids.equipmentNeed, ids.decision,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion starts in the schema: the decision opens unmade, and a
  // one-off request is told apart from a recurring arrangement by a field.
  expect(byId[ids.decision].select.options.map(option => option.name)[0]).toBe(decisionPending)
  expect(byId[ids.decision].select.options.map(option => option.name)).toContain(decisionModified)
  expect(byId[ids.requestType].select.options.map(option => option.name)).toEqual([
    typeSingle, 'תקופה מוגדרת עם תאריך סיום', typeWeekly, 'עבודה מרחוק מלאה לתקופה מוגדרת',
  ])
  // A one-day request carries neither an end date nor a review date.
  expect(byId[ids.endDate]).toMatchObject({ type: 'date', required: false })
  expect(byId[ids.reviewDate]).toMatchObject({ type: 'date', required: false })
  expect(byId[ids.approvedDays]).toMatchObject({ type: 'text', required: false, multi_lines: true })
  expect(byId[ids.signature]).toMatchObject({ type: 'signature', required: false })
  expect(byId[ids.attachments]).toMatchObject({ type: 'files', required: false })
  // There is no reason field of any kind on a copied form.
  expect(form.properties.filter(field => /reason|סיבה/.test(`${field.id} ${field.name}`))).toHaveLength(0)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a one-day request and a weekly hybrid approved with changes', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(10)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('מצב ההחלטה')
  expect(html).toContain(decisionPending)
  expect(html).toContain(typeWeekly)
  expect(html).toContain('application/ld+json')
  // The public page never sells the form as attendance tracking or as an
  // automatic approval.
  expect(html).not.toContain('מעקב שעות')
  expect(html).not.toContain('אישור אוטומטי')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/עבודה מ/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillRequest(page, {
    reference: 'RW-DEMO-114', employee: 'עובד דוגמה, אחראי/ת תמיכה',
    manager: 'מנהל דוגמה', requestType: typeSingle, startDay: 14,
    proposedDays: 'יום שני אחד, מהבית',
    availability: '09:00-17:00, זמין/ה בטלפון ובצ׳אט',
    coverage: 'פניות דחופות עוברות לעמית דוגמה',
    equipmentNeed: equipmentNone, decision: decisionPending,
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
  // The decision state and the request-type distinction survive copying the
  // template into a real form.
  expectDefaults(form)
  expect(createdResponse.request().postDataJSON().template_source.slug).toBe(slug)
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  expectDefaults(await (await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })).json())

  const valid = {
    [ids.reference]: 'RW-DEMO-114', [ids.employee]: 'עובד דוגמה, אחראי/ת תמיכה',
    [ids.manager]: 'מנהל דוגמה', [ids.requestType]: typeSingle,
    [ids.startDate]: '2026-10-14', [ids.proposedDays]: 'יום שני אחד, מהבית',
    [ids.availability]: '09:00-17:00, זמין/ה בטלפון ובצ׳אט',
    [ids.coverage]: 'פניות דחופות עוברות לעמית דוגמה',
    [ids.equipmentNeed]: equipmentNone, [ids.decision]: decisionPending,
  }
  for (const [override, invalidId] of [
    [{ [ids.reference]: undefined }, ids.reference],
    [{ [ids.employee]: undefined }, ids.employee],
    // The authorised decider is part of the request, not an afterthought.
    [{ [ids.manager]: undefined }, ids.manager],
    [{ [ids.requestType]: undefined }, ids.requestType],
    [{ [ids.startDate]: undefined }, ids.startDate],
    [{ [ids.proposedDays]: undefined }, ids.proposedDays],
    [{ [ids.availability]: undefined }, ids.availability],
    // Coverage is the part a manager actually judges.
    [{ [ids.coverage]: undefined }, ids.coverage],
    [{ [ids.equipmentNeed]: undefined }, ids.equipmentNeed],
    // The decision state is always stated, so a saved request can never be
    // silently ambiguous about whether anyone approved it.
    [{ [ids.decision]: undefined }, ids.decision],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.decision]: 'rw-decision-approved' }, ids.decision],
    [{ [ids.requestType]: 'rw-type-weekly' }, ids.requestType],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    expect(errors).toHaveProperty(invalidId)
    // The deliberately optional fields never become collateral blockers, so a
    // one-day request with no end date, no review date and no reason is a
    // complete record.
    for (const optional of [
      ids.team, ids.endDate, ids.workLocation, ids.onsiteDays,
      ids.equipmentReference, ids.policyReference, ids.reviewDate,
      ids.decisionOwner, ids.decisionDate, ids.approvedDays, ids.conditions,
      ids.revisionReference, ids.attachments, ids.signature, ids.notes,
    ]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two synthetic cases, submitted from two viewports: a one-day
  // request with no personal reason supplied, and a weekly hybrid request whose
  // proposed days the reviewer changed.
  const arrangements: Array<Arrangement & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      reference: 'RW-DEMO-115', employee: 'עובד דוגמה, אחראי/ת תמיכה',
      team: 'צוות דוגמה', manager: 'מנהל דוגמה', requestType: typeSingle,
      startDay: 14, endDay: 14, proposedDays: 'יום שני אחד, מהבית',
      availability: '09:00-17:00, זמין/ה בטלפון ובצ׳אט',
      workLocation: 'מהבית בעיר דוגמה, אזור זמן ישראל',
      coverage: 'פניות דחופות עוברות לעמית דוגמה, אין פגישות לקוח באותו יום',
      equipmentNeed: equipmentNone, decision: decisionPending,
    },
    {
      viewport: { width: 1280, height: 900 },
      reference: 'RW-DEMO-116', employee: 'עובד דוגמה, אחראי/ת תמיכה',
      manager: 'מנהל דוגמה', requestType: typeWeekly, startDay: 14,
      proposedDays: 'שני ורביעי בכל שבוע, מהבית',
      availability: '09:00-17:00, זמין/ה בטלפון ובצ׳אט',
      coverage: 'פגישות לקוח נקבעות לימי נוכחות, תורנות דוגמה נשארת במשרד',
      onsiteDays: 'ישיבת צוות דוגמה בימי שלישי',
      equipmentNeed: equipmentReady, equipmentReference: 'LOAN-DEMO-27',
      policyReference: 'נוהל עבודה מרחוק דוגמה, גרסה 3',
      reviewDay: 24, decision: decisionModified,
      decisionOwner: 'מנהל דוגמה', decisionDay: 16,
      approvedDays: 'רק יום שני, במקום שני ורביעי',
      conditions: 'נוכחות מלאה בימי ישיבות צוות',
    },
  ]
  for (const [index, arrangement] of arrangements.entries()) {
    const context = await browser.newContext({ viewport: arrangement.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.employee}"]`)).toHaveAttribute('aria-invalid', 'true')
      // The validation alert stays on screen and covers the middle of a narrow
      // viewport, including the calendar popover; a reload clears it and
      // returns the respondent to an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    }
    await fillRequest(respondent, arrangement)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('remote-work-request-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to confirm
    // permission, a calendar update, provisioning or entitlement.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('השמירה אינה אישור לעבודה מרחוק')
    await expect(success).toContainText('אינו מעדכן יומן עבודה')
    await expect(success).toContainText('אינו עוקב אחרי שעות או פעילות')
    await expect(success).toContainText('בקשה שטרם נבחנה נשמרה כטרם נבחנה')
    await expect(success).not.toContainText('הבקשה אושרה')
    await expect(success).not.toContainText('ההסדר אושר')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  // Case one: the one-day request. It carries no reason of any kind and nobody
  // has decided it, so it is stored as pending with no decision metadata.
  const oneDay = stored.data.find(record => record.data[ids.reference] === 'RW-DEMO-115')
  expect(oneDay.data[ids.requestType]).toBe(typeSingle)
  expect(oneDay.data[ids.decision]).toBe(decisionPending)
  expect(oneDay.data[ids.decision]).not.toBe(decisionApproved)
  expect(oneDay.data[ids.decisionOwner] ?? null).toBeNull()
  expect(oneDay.data[ids.decisionDate] ?? null).toBeNull()
  expect(oneDay.data[ids.approvedDays] ?? null).toBeNull()
  expect(oneDay.data[ids.reviewDate] ?? null).toBeNull()
  expect(oneDay.data[ids.equipmentNeed]).toBe(equipmentNone)
  expect(oneDay.data[ids.signature] ?? null).toBeNull()

  // Case two: the weekly hybrid the reviewer changed. The proposal and the
  // approved days are separately readable, and the approval is not silent.
  const weekly = stored.data.find(record => record.data[ids.reference] === 'RW-DEMO-116')
  expect(weekly.data[ids.requestType]).toBe(typeWeekly)
  expect(weekly.data[ids.requestType]).not.toBe(typeSingle)
  expect(weekly.data[ids.proposedDays]).toContain('שני ורביעי')
  expect(weekly.data[ids.decision]).toBe(decisionModified)
  expect(weekly.data[ids.decision]).not.toBe(decisionApproved)
  expect(weekly.data[ids.approvedDays]).toContain('רק יום שני')
  expect(weekly.data[ids.approvedDays]).not.toBe(weekly.data[ids.proposedDays])
  expect(weekly.data[ids.decisionOwner]).toBe('מנהל דוגמה')
  expect(weekly.data[ids.decisionDate]).toBeTruthy()
  expect(weekly.data[ids.reviewDate]).toBeTruthy()
  expect(weekly.data[ids.equipmentReference]).toBe('LOAN-DEMO-27')
  // The two arrangements stay independently readable and do not affect each other.
  expect(oneDay.data[ids.decision]).toBe(decisionPending)
  expect(weekly.data[ids.reference]).not.toBe(oneDay.data[ids.reference])
  // Nothing the template stores is a tracked hour, a monitored activity or a
  // medical reason. (The platform's own submission `status` key is not an answer.)
  const answered = Object.keys(weekly.data).filter(key => key.startsWith('rw-'))
  expect(answered.filter(key => /tracked|monitor|hours_worked|attendance|medical|reason/i.test(key))).toHaveLength(0)
  expect(answered).toContain(ids.decision)
  expect(answered).toContain(ids.availability)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of ['RW-DEMO-115', 'RW-DEMO-116', decisionPending, decisionModified, typeSingle, typeWeekly]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const oneDayRow = rows.find(row => row.includes('RW-DEMO-115'))
  const weeklyRow = rows.find(row => row.includes('RW-DEMO-116'))
  expect(oneDayRow).toBeTruthy()
  expect(weeklyRow).toBeTruthy()
  // The undecided one-day request never exports as approved and never picks up
  // the other record's decision, approved days or equipment reference.
  expect(oneDayRow).toContain(decisionPending)
  expect(oneDayRow).toContain(typeSingle)
  expect(oneDayRow).not.toContain(decisionModified)
  expect(oneDayRow).not.toContain(decisionApproved)
  expect(oneDayRow).not.toContain('רק יום שני')
  expect(oneDayRow).not.toContain('LOAN-DEMO-27')
  // The changed weekly arrangement keeps both its proposal and its approval.
  expect(weeklyRow).toContain(typeWeekly)
  expect(weeklyRow).toContain(decisionModified)
  expect(weeklyRow).toContain('שני ורביעי')
  expect(weeklyRow).toContain('רק יום שני')
  expect(weeklyRow).not.toContain(decisionPending)
  // No exported column claims tracked hours, attendance or a reason.
  const header = rows[0]
  expect(header).not.toMatch(/סיבת הבקשה|שעות שנרשמו|נוכחות בפועל|מידע רפואי/)
  expect(header).toContain('מצב ההחלטה')
  expect(header).toContain('הימים שאושרו בפועל')
  await test.info().attach('remote-work-request-export.csv', { body: csv, contentType: 'text/csv' })
  // A third request that is still unchecked on equipment is accepted, so an
  // early proposal is a first-class record rather than an invalid one.
  const early = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: { ...valid, [ids.reference]: 'RW-DEMO-117', [ids.equipmentNeed]: equipmentUnchecked },
  })
  expect(early.ok()).toBe(true)
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains remote work request intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`remote-work-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מנהל צוות')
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
