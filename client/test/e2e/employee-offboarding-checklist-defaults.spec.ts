import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'employee-offboarding-checklist-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  reference: 'off-reference',
  employee: 'off-employee',
  department: 'off-department',
  recordOwner: 'off-record-owner',
  manager: 'off-manager',
  lastWorkingDate: 'off-last-working-date',
  handoverOwner: 'off-handover-owner',
  handoverStatus: 'off-handover-status',
  equipmentStatus: 'off-equipment-status',
  equipmentReference: 'off-equipment-reference',
  accessOwner: 'off-access-owner',
  accessStatus: 'off-access-status',
  documentsStatus: 'off-documents-status',
  openItems: 'off-open-items',
  targetDate: 'off-target-date',
  completionDate: 'off-completion-date',
  evidenceReference: 'off-evidence-reference',
  reviewStatus: 'off-review-status',
  attachments: 'off-attachments',
  signature: 'off-signature',
  notes: 'off-notes',
}
const handoverNone = 'טרם החלה'
const handoverProgress = 'בתהליך'
const handoverApproved = 'הושלמה ואושרה בידי המנהל/ת'
const equipmentNone = 'טרם הוחזר'
const equipmentEvidenced = 'הוחזר ויש אסמכתת מסירה'
const equipmentUnevidenced = 'הוחזר, אך אין עדיין אסמכתה מתועדת'
const accessNone = 'טרם נבדק'
const accessShared = 'נבדק, נותר חשבון משותף שלא הוסדר'
const accessCleared = 'נבדק והוסרו כל ההרשאות הידועות'
const documentsNone = 'טרם נמסרו'
const documentsAll = 'נמסרו במלואם'
const documentsPartial = 'נמסרו חלקית'
const reviewNone = 'טרם נסקר'
const reviewOpen = 'נסקר, נותרו פריטים פתוחים'
const reviewDone = 'נסקר והושלם'
const submit = 'שמירת מצב העזיבה'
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

type Departure = {
  reference: string, employee: string, recordOwner: string, manager: string,
  lastWorkingDay: number, handoverStatus: string, equipmentStatus: string,
  accessStatus: string, documentsStatus: string, reviewStatus: string,
  department?: string, handoverOwner?: string, equipmentReference?: string,
  accessOwner?: string, openItems?: string, targetDay?: number,
  completionDay?: number, evidenceReference?: string, notes?: string,
}

async function fillDeparture(page: Page, departure: Departure) {
  await ready(page)
  await page.locator(`input[id="${ids.reference}"]`).fill(departure.reference)
  await page.locator(`input[id="${ids.employee}"]`).fill(departure.employee)
  if (departure.department) await page.locator(`input[id="${ids.department}"]`).fill(departure.department)
  await page.locator(`input[id="${ids.recordOwner}"]`).fill(departure.recordOwner)
  await page.locator(`input[id="${ids.manager}"]`).fill(departure.manager)
  await pickDate(page, ids.lastWorkingDate, departure.lastWorkingDay)
  if (departure.handoverOwner) await page.locator(`input[id="${ids.handoverOwner}"]`).fill(departure.handoverOwner)
  if (departure.equipmentReference) await page.locator(`input[id="${ids.equipmentReference}"]`).fill(departure.equipmentReference)
  if (departure.accessOwner) await page.locator(`input[id="${ids.accessOwner}"]`).fill(departure.accessOwner)
  if (departure.openItems) await page.locator(`textarea[id="${ids.openItems}"]`).fill(departure.openItems)
  if (departure.targetDay) await pickDate(page, ids.targetDate, departure.targetDay)
  if (departure.completionDay) await pickDate(page, ids.completionDate, departure.completionDay)
  if (departure.evidenceReference) await page.locator(`input[id="${ids.evidenceReference}"]`).fill(departure.evidenceReference)
  if (departure.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(departure.notes)
  for (const [id, value] of [
    [ids.handoverStatus, departure.handoverStatus],
    [ids.equipmentStatus, departure.equipmentStatus],
    [ids.accessStatus, departure.accessStatus],
    [ids.documentsStatus, departure.documentsStatus],
    [ids.reviewStatus, departure.reviewStatus],
  ] as const) await choose(page, id, value)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(21)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(21)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.reference, ids.employee, ids.recordOwner, ids.manager,
    ids.lastWorkingDate, ids.handoverStatus, ids.equipmentStatus,
    ids.accessStatus, ids.documentsStatus, ids.reviewStatus,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion starts in the schema: every task state opens unresolved
  // and a surviving shared account is its own answer rather than a note.
  for (const [id, first] of [
    [ids.handoverStatus, handoverNone], [ids.equipmentStatus, equipmentNone],
    [ids.accessStatus, accessNone], [ids.documentsStatus, documentsNone],
    [ids.reviewStatus, reviewNone],
  ] as const) {
    expect(byId[id].select.options.map(option => option.name)[0]).toBe(first)
  }
  expect(byId[ids.accessStatus].select.options.map(option => option.name)).toContain(accessShared)
  expect(byId[ids.equipmentStatus].select.options.map(option => option.name)).toContain(equipmentUnevidenced)
  // Completion is documented, never implied by a save, so its date stays
  // optional and unprefilled.
  expect(byId[ids.completionDate]).toMatchObject({ type: 'date', required: false, prefill_today: false })
  expect(byId[ids.targetDate]).toMatchObject({ type: 'date', required: false })
  expect(byId[ids.openItems]).toMatchObject({ type: 'text', required: false, multi_lines: true })
  expect(byId[ids.signature]).toMatchObject({ type: 'signature', required: false })
  expect(byId[ids.attachments]).toMatchObject({ type: 'files', required: false })
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, an evidenced departure and one with an unresolved shared account', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(10)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('מצב בדיקת ההרשאות')
  expect(html).toContain(accessNone)
  expect(html).toContain(equipmentNone)
  expect(html).toContain('application/ld+json')
  // The public page never sells the checklist as revocation or as a clearance
  // certificate.
  expect(html).not.toContain('ביטול הרשאות אוטומטי')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/עזיבת עובד/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillDeparture(page, {
    reference: 'OFF-DEMO-301', employee: 'עובד דוגמה, מספר DEMO-4471',
    recordOwner: 'אחראי דוגמה מטעם HR', manager: 'מנהל דוגמה',
    lastWorkingDay: 12, handoverStatus: handoverNone,
    equipmentStatus: equipmentNone, accessStatus: accessNone,
    documentsStatus: documentsNone, reviewStatus: reviewNone,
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
    [ids.reference]: 'OFF-DEMO-301', [ids.employee]: 'עובד דוגמה, מספר DEMO-4471',
    [ids.recordOwner]: 'אחראי דוגמה מטעם HR', [ids.manager]: 'מנהל דוגמה',
    [ids.lastWorkingDate]: '2026-10-12', [ids.handoverStatus]: handoverNone,
    [ids.equipmentStatus]: equipmentNone, [ids.accessStatus]: accessNone,
    [ids.documentsStatus]: documentsNone, [ids.reviewStatus]: reviewNone,
  }
  for (const [override, invalidId] of [
    [{ [ids.reference]: undefined }, ids.reference],
    [{ [ids.employee]: undefined }, ids.employee],
    // Accountability is the point of the record, so neither owner is optional.
    [{ [ids.recordOwner]: undefined }, ids.recordOwner],
    [{ [ids.manager]: undefined }, ids.manager],
    [{ [ids.lastWorkingDate]: undefined }, ids.lastWorkingDate],
    // Each task state is stated, never inferred from the fact that a record
    // was saved.
    [{ [ids.handoverStatus]: undefined }, ids.handoverStatus],
    [{ [ids.equipmentStatus]: undefined }, ids.equipmentStatus],
    [{ [ids.accessStatus]: undefined }, ids.accessStatus],
    [{ [ids.documentsStatus]: undefined }, ids.documentsStatus],
    [{ [ids.reviewStatus]: undefined }, ids.reviewStatus],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.accessStatus]: 'off-access-closed' }, ids.accessStatus],
    [{ [ids.reviewStatus]: 'off-review-done' }, ids.reviewStatus],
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
    // departure with everything still open is a complete, savable record.
    for (const optional of [
      ids.department, ids.handoverOwner, ids.equipmentReference, ids.accessOwner,
      ids.openItems, ids.targetDate, ids.completionDate, ids.evidenceReference,
      ids.attachments, ids.signature, ids.notes,
    ]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two synthetic cases, submitted from two viewports: an ordinary
  // departure whose equipment return is separately evidenced, and one whose
  // access review ends on an unresolved shared account.
  const departures: Array<Departure & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      reference: 'OFF-DEMO-302', employee: 'עובד דוגמה, מספר DEMO-4472',
      department: 'מחלקת דוגמה', recordOwner: 'אחראי דוגמה מטעם HR',
      manager: 'מנהל דוגמה', lastWorkingDay: 12,
      handoverOwner: 'ממשיך דוגמה', handoverStatus: handoverApproved,
      equipmentStatus: equipmentEvidenced, equipmentReference: 'HANDOVER-DEMO-53',
      accessOwner: 'אחראי מערכות דוגמה', accessStatus: accessCleared,
      documentsStatus: documentsAll, completionDay: 16,
      evidenceReference: 'DOC-DEMO-88', reviewStatus: reviewDone,
    },
    {
      viewport: { width: 1280, height: 900 },
      reference: 'OFF-DEMO-303', employee: 'עובד דוגמה, מספר DEMO-4473',
      recordOwner: 'אחראי דוגמה מטעם HR', manager: 'מנהל דוגמה',
      lastWorkingDay: 12, handoverStatus: handoverProgress,
      equipmentStatus: equipmentUnevidenced, accessOwner: 'אחראי מערכות דוגמה',
      accessStatus: accessShared, documentsStatus: documentsPartial,
      openItems: 'חשבון משותף דוגמה ממתין להחלטת בעל המערכת, אחראי דוגמה',
      targetDay: 24, reviewStatus: reviewOpen,
      notes: 'הרשומה נשארת פתוחה עד שההחלטה על החשבון המשותף תתועד',
    },
  ]
  for (const [index, departure] of departures.entries()) {
    const context = await browser.newContext({ viewport: departure.viewport })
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
    await fillDeparture(respondent, departure)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('employee-offboarding-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to imply that
    // access was removed, that the employment ended or that a clearance was
    // issued.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('אינה מבטלת חשבונות ואינה מסירה הרשאות')
    await expect(success).toContainText('אינה מבצעת גמר חשבון או תשלום')
    await expect(success).toContainText('משימה שנשארה פתוחה נשמרה כפתוחה')
    await expect(success).not.toContainText('הגישה הוסרה')
    await expect(success).not.toContainText('העזיבה הושלמה')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  // Case one: the ordinary departure. The equipment return carries its own
  // external reference, stored as a plain identifier with no cross-form linkage.
  const closed = stored.data.find(record => record.data[ids.reference] === 'OFF-DEMO-302')
  expect(closed.data[ids.handoverStatus]).toBe(handoverApproved)
  expect(closed.data[ids.equipmentStatus]).toBe(equipmentEvidenced)
  expect(closed.data[ids.equipmentReference]).toBe('HANDOVER-DEMO-53')
  expect(closed.data[ids.accessStatus]).toBe(accessCleared)
  expect(closed.data[ids.documentsStatus]).toBe(documentsAll)
  expect(closed.data[ids.completionDate]).toBeTruthy()
  expect(closed.data[ids.evidenceReference]).toBe('DOC-DEMO-88')
  expect(closed.data[ids.reviewStatus]).toBe(reviewDone)
  expect(closed.data[ids.signature] ?? null).toBeNull()

  // Case two: the unresolved shared account. Nothing about it is closed, and
  // saving the record changed none of that.
  const open = stored.data.find(record => record.data[ids.reference] === 'OFF-DEMO-303')
  expect(open.data[ids.accessStatus]).toBe(accessShared)
  expect(open.data[ids.accessStatus]).not.toBe(accessCleared)
  expect(open.data[ids.equipmentStatus]).toBe(equipmentUnevidenced)
  expect(open.data[ids.equipmentReference] ?? null).toBeNull()
  expect(open.data[ids.handoverStatus]).toBe(handoverProgress)
  expect(open.data[ids.openItems]).toContain('חשבון משותף דוגמה')
  expect(open.data[ids.openItems]).toContain('אחראי דוגמה')
  expect(open.data[ids.targetDate]).toBeTruthy()
  expect(open.data[ids.completionDate] ?? null).toBeNull()
  expect(open.data[ids.evidenceReference] ?? null).toBeNull()
  expect(open.data[ids.reviewStatus]).toBe(reviewOpen)
  expect(open.data[ids.reviewStatus]).not.toBe(reviewDone)
  // A target date is planning only and never doubles as documented completion.
  expect(open.data[ids.targetDate]).not.toBe(closed.data[ids.completionDate])
  // The two departures stay independently readable and do not affect each other.
  expect(closed.data[ids.accessStatus]).toBe(accessCleared)
  expect(open.data[ids.reference]).not.toBe(closed.data[ids.reference])
  // Nothing the template stores is a revocation, a payroll settlement or a
  // clearance. (The platform's own submission `status` key is not an answer.)
  const answered = Object.keys(open.data).filter(key => key.startsWith('off-'))
  expect(answered.filter(key => /revoke|disabled|payroll|severance|clearance|password/i.test(key))).toHaveLength(0)
  expect(answered).toContain(ids.accessStatus)
  expect(answered).toContain(ids.reviewStatus)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of ['OFF-DEMO-302', 'OFF-DEMO-303', accessShared, accessCleared, reviewOpen, reviewDone]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const closedRow = rows.find(row => row.includes('OFF-DEMO-302'))
  const openRow = rows.find(row => row.includes('OFF-DEMO-303'))
  expect(closedRow).toBeTruthy()
  expect(openRow).toBeTruthy()
  // The unresolved departure never exports as completed and never picks up the
  // other record's evidence references.
  expect(openRow).toContain(accessShared)
  expect(openRow).toContain(reviewOpen)
  expect(openRow).toContain(equipmentUnevidenced)
  expect(openRow).not.toContain(accessCleared)
  expect(openRow).not.toContain(reviewDone)
  expect(openRow).not.toContain('HANDOVER-DEMO-53')
  expect(openRow).not.toContain('DOC-DEMO-88')
  // The evidenced departure keeps its own closed states and references.
  expect(closedRow).toContain(equipmentEvidenced)
  expect(closedRow).toContain(accessCleared)
  expect(closedRow).toContain(reviewDone)
  expect(closedRow).toContain('HANDOVER-DEMO-53')
  expect(closedRow).not.toContain(accessShared)
  // No exported column claims a revocation, a settlement or a clearance.
  const header = rows[0]
  expect(header).not.toMatch(/סיסמ|גמר חשבון|אישור סגירה|סיבת עזיבה/)
  expect(header).toContain('מצב בדיקת ההרשאות')
  expect(header).toContain('תאריך השלמה מתועד')
  await test.info().attach('employee-offboarding-export.csv', { body: csv, contentType: 'text/csv' })
  // A third departure with every task still open is accepted, so a checklist
  // that has only just started is a first-class record rather than an invalid one.
  const untouched = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: { ...valid, [ids.reference]: 'OFF-DEMO-304' },
  })
  expect(untouched.ok()).toBe(true)
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains offboarding checklist intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`offboarding-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת אחראי משאבי אנוש')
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
