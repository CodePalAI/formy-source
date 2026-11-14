import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'employee-equipment-handover-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  direction: 'eq-direction',
  reference: 'eq-reference',
  employee: 'eq-employee',
  employeeId: 'eq-employee-id',
  department: 'eq-department',
  custodian: 'eq-custodian',
  assetType: 'eq-asset-type',
  assetTag: 'eq-asset-tag',
  serial: 'eq-serial',
  accessories: 'eq-accessories',
  eventDate: 'eq-event-date',
  condition: 'eq-condition',
  knownDamage: 'eq-known-damage',
  policyVersion: 'eq-policy-version',
  expectedReturn: 'eq-expected-return',
  returnState: 'eq-return-state',
  discrepancies: 'eq-discrepancies',
  custodianCheck: 'eq-custodian-check',
  acknowledgment: 'eq-acknowledgment',
  acknowledgmentNotes: 'eq-acknowledgment-notes',
  photos: 'eq-photos',
  signature: 'eq-signature',
  notes: 'eq-notes',
}
const issue = 'מסירת ציוד לעובד/ת'
const returned = 'החזרת ציוד מהעובד/ת'
const pending = 'טרם הוחזר, זו רשומת מסירה'
const missing = 'הוחזר, אך חסר אביזר או חלק'
const checkPending = 'טרם נבדק בידי האחראי/ת'
const submit = 'שמירת רשומת הציוד'
const reference = 'ASSET-DEMO-5510'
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

// Both dates are plain day pickers: the popover closes on selection and
// re-clicking the selected day clears it, so the helper returns early once the
// trigger already shows the day it was asked for.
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

type Event = {
  direction: string, reference: string, employee: string, custodian: string,
  assetType: string, assetTag: string, day: number, condition: string,
  returnState: string, custodianCheck: string, acknowledgment: string,
  employeeId?: string, department?: string, serial?: string,
  accessories?: string, knownDamage?: string, policyVersion?: string,
  expectedReturnDay?: number, discrepancies?: string,
  acknowledgmentNotes?: string, notes?: string,
}

async function fillEvent(page: Page, event: Event) {
  await ready(page)
  await page.locator(`input[id="${ids.reference}"]`).fill(event.reference)
  await page.locator(`input[id="${ids.employee}"]`).fill(event.employee)
  if (event.employeeId) await page.locator(`input[id="${ids.employeeId}"]`).fill(event.employeeId)
  if (event.department) await page.locator(`input[id="${ids.department}"]`).fill(event.department)
  await page.locator(`input[id="${ids.custodian}"]`).fill(event.custodian)
  await page.locator(`input[id="${ids.assetTag}"]`).fill(event.assetTag)
  if (event.serial) await page.locator(`input[id="${ids.serial}"]`).fill(event.serial)
  if (event.accessories) await page.locator(`textarea[id="${ids.accessories}"]`).fill(event.accessories)
  await pickDate(page, ids.eventDate, event.day)
  if (event.knownDamage) await page.locator(`textarea[id="${ids.knownDamage}"]`).fill(event.knownDamage)
  if (event.policyVersion) await page.locator(`input[id="${ids.policyVersion}"]`).fill(event.policyVersion)
  if (event.expectedReturnDay) await pickDate(page, ids.expectedReturn, event.expectedReturnDay)
  if (event.discrepancies) await page.locator(`textarea[id="${ids.discrepancies}"]`).fill(event.discrepancies)
  if (event.acknowledgmentNotes) await page.locator(`textarea[id="${ids.acknowledgmentNotes}"]`).fill(event.acknowledgmentNotes)
  if (event.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(event.notes)
  for (const [id, value] of [
    [ids.direction, event.direction], [ids.assetType, event.assetType],
    [ids.condition, event.condition], [ids.returnState, event.returnState],
    [ids.custodianCheck, event.custodianCheck], [ids.acknowledgment, event.acknowledgment],
  ] as const) {
    await choose(page, id, value)
  }
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(23)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(23)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.direction, ids.reference, ids.employee, ids.custodian, ids.assetType,
    ids.assetTag, ids.eventDate, ids.condition, ids.returnState,
    ids.custodianCheck, ids.acknowledgment,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion starts in the schema: the planned return date is an
  // optional date, while the actual return state is its own required answer.
  expect(byId[ids.expectedReturn]).toMatchObject({ type: 'date', required: false })
  expect(byId[ids.returnState].select.options.map(option => option.name)).toEqual([
    pending, 'הוחזר במלואו, כולל האביזרים', missing, 'הוחזר עם נזק חדש',
    'הוחזר עם חוסר וגם עם נזק', 'לא הוחזר, הפריט אבד או לא אותר',
  ])
  // "Not yet inspected" is the first option, so a saved record never reads as
  // an approved one just because it exists.
  expect(byId[ids.custodianCheck].select.options[0].name).toBe(checkPending)
  // Issue and return are two records of the same reference, chosen explicitly.
  expect(byId[ids.direction].select.options.map(option => option.name)).toEqual([issue, returned])
  expect(byId[ids.condition].select.options.map(option => option.name)).toContain('נזק קוסמטי קיים שתועד')
  // The unsigned, upload-free path stays available on every plan.
  expect(byId[ids.signature]).toMatchObject({ type: 'signature', required: false })
  expect(byId[ids.photos]).toMatchObject({ type: 'files', required: false })
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, an issue record with existing damage and a later short return', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(11)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('אסמכתת הציוד או ההעברה')
  expect(html).toContain(pending)
  // The payload escapes "/" as \u002F, so labels carrying a gendered suffix are
  // matched on the slash-free part that carries the meaning.
  expect(html).toContain('טרם נבדק בידי האחראי')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/ציוד/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillEvent(page, {
    direction: issue, reference: 'ASSET-DEMO-0000', employee: 'עובדת דוגמה',
    custodian: 'בדיקת אחראי IT', assetType: 'מחשב נייד',
    assetTag: 'IT-DEMO-0000', day: 10,
    condition: 'תקין, עם סימני שימוש רגילים',
    returnState: pending, custodianCheck: 'לא נדרשת בדיקה ברשומה זו',
    acknowledgment: 'העובד/ת אישר/ה את מה שנרשם כאן',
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
    [ids.direction]: issue, [ids.reference]: 'ASSET-DEMO-9000',
    [ids.employee]: 'עובד דוגמה', [ids.custodian]: 'בדיקת אחראית ציוד',
    [ids.assetType]: 'מחשב נייד', [ids.assetTag]: 'IT-DEMO-9000',
    [ids.eventDate]: '2026-09-10', [ids.condition]: 'תקין, עם סימני שימוש רגילים',
    [ids.returnState]: pending, [ids.custodianCheck]: 'לא נדרשת בדיקה ברשומה זו',
    [ids.acknowledgment]: 'העובד/ת אישר/ה את מה שנרשם כאן',
  }
  for (const [override, invalidId] of [
    // Without the action type the record does not say whether the item left or
    // came back, and without the reference it cannot be paired with its twin.
    [{ [ids.direction]: undefined }, ids.direction],
    [{ [ids.reference]: undefined }, ids.reference],
    // Both sides of the custody transfer must be named.
    [{ [ids.employee]: undefined }, ids.employee],
    [{ [ids.custodian]: undefined }, ids.custodian],
    // An item with no type or no internal tag cannot be identified later.
    [{ [ids.assetType]: undefined }, ids.assetType],
    [{ [ids.assetTag]: undefined }, ids.assetTag],
    [{ [ids.eventDate]: undefined }, ids.eventDate],
    // Condition at handover is what separates existing damage from new damage.
    [{ [ids.condition]: undefined }, ids.condition],
    // The actual return state and the inspection state are stated, never
    // inferred from the planned return date.
    [{ [ids.returnState]: undefined }, ids.returnState],
    [{ [ids.custodianCheck]: undefined }, ids.custodianCheck],
    [{ [ids.acknowledgment]: undefined }, ids.acknowledgment],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.returnState]: 'eq-return-pending' }, ids.returnState],
    [{ [ids.acknowledgment]: 'eq-ack-absent' }, ids.acknowledgment],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    expect(errors).toHaveProperty(invalidId)
    // The deliberately optional fields never become collateral blockers, so the
    // unsigned, upload-free path really is complete.
    for (const optional of [
      ids.employeeId, ids.department, ids.serial, ids.accessories,
      ids.knownDamage, ids.policyVersion, ids.expectedReturn, ids.discrepancies,
      ids.acknowledgmentNotes, ids.photos, ids.signature, ids.notes,
    ]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two synthetic cases, submitted from two viewports and sharing
  // one reference: the handover of an item that already had cosmetic damage,
  // and its later return with an accessory missing and no inspection yet.
  const events: Array<Event & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      direction: issue, reference, employee: 'עובדת דוגמה לבדיקה',
      employeeId: 'EMP-DEMO-72', department: 'צוות שירות דוגמה',
      custodian: 'בדיקת אחראי IT', assetType: 'מחשב נייד',
      assetTag: 'IT-DEMO-4471', accessories: 'מטען מקורי\nתיק נשיאה\nעכבר אלחוטי',
      day: 8, condition: 'נזק קוסמטי קיים שתועד',
      knownDamage: 'שריטה בפינה השמאלית העליונה של המכסה, קיימת לפני המסירה וצולמה',
      policyVersion: 'נוהל ציוד גרסה 3, מרץ 2026', expectedReturnDay: 24,
      returnState: pending, custodianCheck: 'לא נדרשת בדיקה ברשומה זו',
      acknowledgment: 'העובד/ת אישר/ה את מה שנרשם כאן',
      notes: 'הפריט נמסר עם המערכת מותקנת מראש',
    },
    {
      viewport: { width: 1280, height: 900 },
      direction: returned, reference, employee: 'עובדת דוגמה לבדיקה',
      employeeId: 'EMP-DEMO-72', department: 'צוות שירות דוגמה',
      custodian: 'בדיקת אחראית מחסן', assetType: 'מחשב נייד',
      assetTag: 'IT-DEMO-4471', accessories: 'תיק נשיאה\nעכבר אלחוטי',
      day: 26, condition: 'תקין, עם סימני שימוש רגילים',
      returnState: missing,
      discrepancies: 'המטען המקורי לא הוחזר; העובדת מסרה שהוא נשאר בבית',
      custodianCheck: checkPending,
      acknowledgment: 'העובד/ת אישר/ה בהסתייגות שנרשמה',
      acknowledgmentNotes: 'העובדת ביקשה לציין שתביא את המטען בשבוע הבא',
    },
  ]
  for (const [index, event] of events.entries()) {
    const context = await browser.newContext({ viewport: event.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.assetTag}"]`)).toHaveAttribute('aria-invalid', 'true')
      // The validation alert stays on screen and covers the middle of a narrow
      // viewport, including the calendar popover; a reload clears it and
      // returns the respondent to an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    }
    await fillEvent(respondent, event)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('equipment-handover-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to imply access
    // provisioning, a stock guarantee or a payroll deduction.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('מתעדת אירוע אחד בלבד')
    await expect(success).toContainText('אינה מאשרת ניכוי בשכר')
    await expect(success).not.toContainText('הגישה למערכות נפתחה')
    await expect(success).not.toContainText('החיוב בוצע')
    await context.close()
  }

  const records = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.meta.total).toBe(2)
  expect(new Set(records.data.map(record => record.id)).size).toBe(2)
  // Both records carry the same reference and are still two separate rows.
  expect(records.data.every(record => record.data[ids.reference] === reference)).toBe(true)

  // Case one: the handover. Existing cosmetic damage is stored at handover
  // time, and the planned return date is stored without implying a return.
  const handover = records.data.find(record => record.data[ids.direction] === issue)
  expect(handover.data[ids.condition]).toBe('נזק קוסמטי קיים שתועד')
  expect(handover.data[ids.knownDamage]).toContain('קיימת לפני המסירה')
  expect(handover.data[ids.accessories]).toContain('מטען מקורי')
  expect(handover.data[ids.expectedReturn]).toBeTruthy()
  expect(handover.data[ids.returnState]).toBe(pending)
  expect(handover.data[ids.eventDate]).toBeTruthy()
  // A planned return date never stands in for the actual return state, even
  // once the date itself has passed relative to the return record.
  expect(new Date(handover.data[ids.expectedReturn]).getTime())
    .toBeLessThan(new Date(records.data.find(record => record.data[ids.direction] === returned).data[ids.eventDate]).getTime())
  expect(handover.data[ids.returnState]).not.toBe(missing)

  // Case two: the return, short one accessory and not inspected yet.
  const back = records.data.find(record => record.data[ids.direction] === returned)
  expect(back.data[ids.returnState]).toBe(missing)
  expect(back.data[ids.discrepancies]).toContain('המטען המקורי לא הוחזר')
  expect(back.data[ids.accessories]).not.toContain('מטען מקורי')
  // Saving a record is not an inspection: the custodian check stays pending.
  expect(back.data[ids.custodianCheck]).toBe(checkPending)
  expect(back.data[ids.acknowledgment]).toBe('העובד/ת אישר/ה בהסתייגות שנרשמה')
  expect(back.data[ids.acknowledgmentNotes]).toContain('המטען')
  // The comment does not upgrade the recorded return state.
  expect(back.data[ids.returnState]).not.toBe('הוחזר במלואו, כולל האביזרים')
  // The handover record is unchanged by the return that followed it.
  expect(handover.data[ids.returnState]).toBe(pending)
  expect(handover.data[ids.condition]).toBe('נזק קוסמטי קיים שתועד')
  expect(handover.data[ids.discrepancies] ?? null).toBeNull()
  expect(handover.data[ids.signature] ?? null).toBeNull()
  // Nothing the template stores is a computed custody state, an access grant or
  // a charge: the form records events, it does not settle them. (The platform's
  // own submission `status` key is not a template answer and is excluded.)
  const answered = Object.keys(back.data).filter(key => key.startsWith('eq-'))
  expect(answered.filter(key => /balance|charge|payroll|deduct|permission|granted|inventory|status/i.test(key))).toHaveLength(0)
  expect(answered).toContain(ids.returnState)
  expect(answered).toContain(ids.custodianCheck)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [reference, pending, missing, checkPending, 'נזק קוסמטי קיים שתועד', 'המטען המקורי לא הוחזר']) {
    expect(csv).toContain(text)
  }
  // Both events export as independently visible rows of the same reference.
  // The accessories answer is multi-line, so its newlines live inside a quoted
  // cell and a raw split would tear one record into several "lines".
  const lines = csvRows(csv).filter(row => row.includes(reference))
  expect(lines).toHaveLength(2)
  expect(lines.filter(line => line.includes(pending))).toHaveLength(1)
  expect(lines.filter(line => line.includes(missing))).toHaveLength(1)
  const returnLine = lines.find(line => line.includes(missing))
  expect(returnLine).toContain(checkPending)
  expect(returnLine).not.toContain('הוחזר במלואו, כולל האביזרים')
  // No exported column claims a settled custody balance, a charge or access.
  const header = csvRows(csv)[0]
  expect(header).not.toMatch(/ניכוי|חיוב|יתרת ציוד|הרשאות/)
  await test.info().attach('equipment-handover-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains equipment handover intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`equipment-handover-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת אחראי ציוד')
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
