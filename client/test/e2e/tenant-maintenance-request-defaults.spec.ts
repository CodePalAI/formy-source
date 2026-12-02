import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'tenant-maintenance-request-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  emergencyNotice: 'tm-emergency-notice',
  propertyReference: 'tm-property-reference',
  unit: 'tm-unit',
  propertyAddress: 'tm-property-address',
  tenantName: 'tm-tenant-name',
  tenantPhone: 'tm-tenant-phone',
  tenantEmail: 'tm-tenant-email',
  contactMethod: 'tm-contact-method',
  contactWindow: 'tm-contact-window',
  area: 'tm-area',
  system: 'tm-system',
  issueDescription: 'tm-issue-description',
  noticedDate: 'tm-noticed-date',
  pattern: 'tm-pattern',
  urgency: 'tm-urgency',
  emergencyAck: 'tm-emergency-ack',
  photos: 'tm-photos',
  entryPermission: 'tm-entry-permission',
  entryConditions: 'tm-entry-conditions',
  visitWindow1: 'tm-visit-window-1',
  visitWindow2: 'tm-visit-window-2',
  unavailable: 'tm-unavailable',
  priorRequest: 'tm-prior-request',
  repeat: 'tm-repeat',
  notes: 'tm-notes',
}
const entryPresentOnly = 'רק בנוכחותי, ללא כניסה כשאיני בבית'
const entryCallFirst = 'רק אחרי תיאום טלפוני מראש איתי'
const entryUnattended = 'מותרת כניסה גם ללא נוכחותי, בתנאים שכתבתי'
const urgencyLow = 'אפשר להמשיך להשתמש בדירה כרגיל'
const urgencyMedium = 'מפריע לשימוש יומיומי אך אפשרי'
const urgencyHigh = 'מונע שימוש בשירות חיוני בדירה'
const ackNotUrgent = 'אין סכנה מיידית, וקראתי שהטופס אינו ערוץ חירום'
const ackContacted = 'יש סכנה, וכבר פניתי בדרך החירום הנפרדת; זה תיעוד בלבד'
const areaKitchen = 'מטבח'
const areaBathroom = 'שירותים או מקלחת'
const systemPlumbing = 'אינסטלציה, נזילה או סתימה'
const systemWaterHeat = 'דוד או מים חמים'
const contactCall = 'שיחת טלפון'
const contactMessage = 'הודעת טקסט או ווטסאפ'
const windowMorning = 'בוקר, 08:00 עד 12:00'
const windowEvening = 'ערב, 16:00 עד 20:00'
const visitWeekdayMorning = 'ימי חול, בוקר'
const visitWeekdayAfternoon = 'ימי חול, אחר הצהריים'
const visitNoAlternative = 'אין חלופה, רק החלון המועדף'
const submit = 'שליחת בקשת התיקון'
const property = 'BLD-DEMO-7'
const unit = '12'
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
// so a multi-line issue description stays part of the row it belongs to.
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

// The date is a popover calendar, not a typed input. Re-clicking an already
// selected day clears it, so a trigger already showing the day is left alone.
async function pickDate(page: Page, id: string, day: number) {
  const trigger = page.locator(`button[id="${id}"]`)
  const dayShown = new RegExp(`\\b0?${day}\\b`)
  await expect(async () => {
    if (dayShown.test(await trigger.innerText())) return
    if (await trigger.getAttribute('aria-expanded') !== 'true') {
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

type Request = {
  propertyReference: string, unit: string, tenantName: string, tenantPhone: string,
  contactMethod: string, contactWindow: string, area: string, system: string,
  issueDescription: string, noticedDay: number, urgency: string, emergencyAck: string,
  entryPermission: string, visitWindow1: string, propertyAddress?: string,
  tenantEmail?: string, pattern?: string, entryConditions?: string,
  visitWindow2?: string, unavailable?: string, priorRequest?: string,
  repeat?: string, notes?: string,
}

async function fillRequest(page: Page, record: Request) {
  await ready(page)
  await page.locator(`input[id="${ids.propertyReference}"]`).fill(record.propertyReference)
  await page.locator(`input[id="${ids.unit}"]`).fill(record.unit)
  if (record.propertyAddress) await page.locator(`input[id="${ids.propertyAddress}"]`).fill(record.propertyAddress)
  await page.locator(`input[id="${ids.tenantName}"]`).fill(record.tenantName)
  await page.locator(`input[id="${ids.tenantPhone}"]`).fill(record.tenantPhone)
  if (record.tenantEmail) await page.locator(`input[id="${ids.tenantEmail}"]`).fill(record.tenantEmail)
  await page.locator(`textarea[id="${ids.issueDescription}"]`).fill(record.issueDescription)
  await pickDate(page, ids.noticedDate, record.noticedDay)
  if (record.entryConditions) await page.locator(`textarea[id="${ids.entryConditions}"]`).fill(record.entryConditions)
  if (record.unavailable) await page.locator(`input[id="${ids.unavailable}"]`).fill(record.unavailable)
  if (record.priorRequest) await page.locator(`input[id="${ids.priorRequest}"]`).fill(record.priorRequest)
  if (record.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(record.notes)
  const selects: Array<[string, string]> = [
    [ids.contactMethod, record.contactMethod],
    [ids.contactWindow, record.contactWindow],
    [ids.area, record.area],
    [ids.system, record.system],
    [ids.urgency, record.urgency],
    [ids.emergencyAck, record.emergencyAck],
    [ids.entryPermission, record.entryPermission],
    [ids.visitWindow1, record.visitWindow1],
  ]
  if (record.pattern) selects.push([ids.pattern, record.pattern])
  if (record.visitWindow2) selects.push([ids.visitWindow2, record.visitWindow2])
  if (record.repeat) selects.push([ids.repeat, record.repeat])
  for (const [id, value] of selects) await choose(page, id, value)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(25)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(25)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.propertyReference, ids.unit, ids.tenantName, ids.tenantPhone,
    ids.contactMethod, ids.contactWindow, ids.area, ids.system,
    ids.issueDescription, ids.noticedDate, ids.urgency, ids.emergencyAck,
    ids.entryPermission, ids.visitWindow1,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criteria start in the copied schema: entry permission is required
  // and its first, unconsidered option is the restrictive one.
  expect(byId[ids.entryPermission].select.options.map(option => option.name)).toEqual([
    entryPresentOnly, entryCallFirst, 'מותרת כניסה בליווי נציג/ת הבניין בלבד',
    entryUnattended, 'טרם החלטתי, נא לתאם איתי לפני כל כניסה',
  ])
  expect(byId[ids.urgency].select.options.map(option => option.name)).toEqual([
    urgencyLow, urgencyMedium, urgencyHigh,
  ])
  // No urgency category names a response time, which would read as an SLA.
  for (const option of byId[ids.urgency].select.options) {
    expect(option.name).not.toMatch(/שעות|ימים|מיידי|תוך/)
  }
  expect(byId[ids.emergencyAck]).toMatchObject({ type: 'select', required: true })
  expect(byId[ids.emergencyNotice].type).toBe('nf-text')
  expect(byId[ids.emergencyNotice].content).toContain('אינו ערוץ חירום')
  // A tenant can finish without uploading anything, and there is no signature
  // gate anywhere in the copied form.
  expect(byId[ids.photos]).toMatchObject({ type: 'files', required: false })
  expect(form.properties.filter(field => field.type === 'signature')).toHaveLength(0)
  expect(form.properties.filter(field =>
    /price|cost|payment|deposit|compensation/i.test(field.id),
  )).toHaveLength(0)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a nonurgent leak with no entry consent and an urgent request routed to the emergency path', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(14)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain(entryPresentOnly)
  expect(html).toContain('אינו ערוץ חירום')
  expect(html).toContain('application/ld+json')
  // The public page never sells a response time, a dispatch or an entry right.
  // (SSR escapes "/", so the asserted substrings are slash-free on purpose.)
  expect(html).not.toContain('תיקון תוך 24 שעות')
  expect(html).not.toContain('טכנאי יגיע')
  expect(html).not.toContain('מענה מיידי')
  expect(html).not.toContain('כניסה מאושרת מראש')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/בקשת תיקון/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillRequest(page, {
    propertyReference: property, unit, tenantName: 'דנה דוגמה',
    tenantPhone: '0501234567', contactMethod: contactCall,
    contactWindow: windowMorning, area: areaKitchen, system: systemPlumbing,
    issueDescription: 'נזילה איטית מתחת לכיור במטבח', noticedDay: 14,
    urgency: urgencyMedium, emergencyAck: ackNotUrgent,
    entryPermission: entryPresentOnly, visitWindow1: visitWeekdayMorning,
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
    [ids.propertyReference]: property, [ids.unit]: unit,
    [ids.tenantName]: 'דנה דוגמה', [ids.tenantPhone]: '+972501234567',
    [ids.contactMethod]: contactCall, [ids.contactWindow]: windowMorning,
    [ids.area]: areaKitchen, [ids.system]: systemPlumbing,
    [ids.issueDescription]: 'נזילה איטית מתחת לכיור במטבח',
    [ids.noticedDate]: '2026-10-14', [ids.urgency]: urgencyMedium,
    [ids.emergencyAck]: ackNotUrgent, [ids.entryPermission]: entryPresentOnly,
    [ids.visitWindow1]: visitWeekdayMorning,
  }
  for (const [override, invalidId] of [
    [{ [ids.propertyReference]: undefined }, ids.propertyReference],
    // Without the unit a request from a multi-unit building is unactionable.
    [{ [ids.unit]: undefined }, ids.unit],
    [{ [ids.tenantName]: undefined }, ids.tenantName],
    [{ [ids.tenantPhone]: undefined }, ids.tenantPhone],
    [{ [ids.contactMethod]: undefined }, ids.contactMethod],
    [{ [ids.contactWindow]: undefined }, ids.contactWindow],
    [{ [ids.area]: undefined }, ids.area],
    [{ [ids.system]: undefined }, ids.system],
    [{ [ids.issueDescription]: undefined }, ids.issueDescription],
    [{ [ids.noticedDate]: undefined }, ids.noticedDate],
    [{ [ids.urgency]: undefined }, ids.urgency],
    // The emergency acknowledgement is never implied by silence.
    [{ [ids.emergencyAck]: undefined }, ids.emergencyAck],
    // Entry permission has no permissive default, so an omitted answer is
    // rejected rather than being read as consent.
    [{ [ids.entryPermission]: undefined }, ids.entryPermission],
    [{ [ids.visitWindow1]: undefined }, ids.visitWindow1],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.entryPermission]: 'tm-entry-unattended-conditions' }, ids.entryPermission],
    [{ [ids.urgency]: 'tm-urgency-high' }, ids.urgency],
    [{ [ids.emergencyAck]: 'tm-emergency-ack-not-urgent' }, ids.emergencyAck],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    expect(errors).toHaveProperty(invalidId)
    // Only the field under test fails, so no case passes for the wrong reason.
    expect(Object.keys(errors)).toEqual([invalidId])
    // The deliberately optional fields never become collateral blockers: a
    // tenant with no photo, no email and no prior request is complete.
    for (const optional of [
      ids.propertyAddress, ids.tenantEmail, ids.pattern, ids.photos,
      ids.entryConditions, ids.visitWindow2, ids.unavailable,
      ids.priorRequest, ids.repeat, ids.notes,
    ]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two synthetic cases, submitted from two viewports: a nonurgent
  // leak with a preferred contact window and no entry consent, and an urgent
  // issue where the tenant already used the owner's separate emergency path.
  const requests: Array<Request & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      propertyReference: property, unit, propertyAddress: 'רחוב דוגמה 12, עיר דוגמה',
      tenantName: 'דנה דוגמה', tenantPhone: '0501234567',
      tenantEmail: 'tenant-demo@example.test',
      contactMethod: contactCall, contactWindow: windowMorning,
      area: areaKitchen, system: systemPlumbing,
      issueDescription: 'נזילה איטית מתחת לכיור במטבח, מתגברת כשפותחים מים חמים',
      noticedDay: 14, pattern: 'הולכת ומחמירה', urgency: urgencyMedium,
      emergencyAck: ackNotUrgent,
      // The withheld consent: no unattended entry, and the reason is recorded.
      entryPermission: entryPresentOnly,
      entryConditions: 'יש כלב בבית, צריך להודיע חצי שעה מראש',
      visitWindow1: visitWeekdayMorning, visitWindow2: visitWeekdayAfternoon,
      unavailable: '14 עד 18 בחודש איני בארץ', repeat: 'תקלה חדשה, לא דווחה קודם',
    },
    {
      viewport: { width: 1280, height: 900 },
      propertyReference: property, unit: '9', tenantName: 'יואב דוגמה',
      tenantPhone: '0507654321', contactMethod: contactMessage,
      contactWindow: windowEvening, area: areaBathroom, system: systemWaterHeat,
      issueDescription: 'אין מים חמים בכלל, הדוד מפסיק לפעול ויש ריח שרוף',
      noticedDay: 24, pattern: 'קיימת כל הזמן', urgency: urgencyHigh,
      // The urgent case is documentation only: the separate emergency route
      // was already used, and this record says so.
      emergencyAck: ackContacted, entryPermission: entryCallFirst,
      visitWindow1: visitWeekdayAfternoon, visitWindow2: visitNoAlternative,
      priorRequest: 'REQ-DEMO-118', repeat: 'דווחה בעבר ועדיין לא טופלה',
      notes: 'פניתי כבר בטלפון החירום שמסרתם, זה תיעוד בכתב',
    },
  ]
  for (const [index, record] of requests.entries()) {
    const context = await browser.newContext({ viewport: record.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // The emergency notice is on screen before anything is filled in, on the
    // narrow viewport as well as the wide one.
    await expect(respondent.locator('.open-complete-form')).toContainText('אם יש סכנה מיידית אל תמלאו את הטופס')
    await expect(respondent.locator(`input[id="${ids.propertyReference}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.propertyReference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.issueDescription}"]`)).toHaveAttribute('aria-invalid', 'true')
      // The validation alert stays on screen and covers the middle of a narrow
      // viewport, including the calendar popover; a reload clears it and
      // returns the respondent to an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.propertyReference}"]`)).toHaveValue('')
    }
    await fillRequest(respondent, record)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('tenant-maintenance-request-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to claim an
    // appointment, a repair time, a dispatch or any entry right.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('הרשאת הכניסה בדיוק כפי שנבחרה')
    await expect(success).toContainText('השמירה היא קבלה של הבקשה בלבד')
    await expect(success).toContainText('אינה זמן תיקון מובטח')
    await expect(success).toContainText('אינה הרשאת כניסה מעבר למה שסימנתם')
    await expect(success).toContainText('הטופס אינו מוקד חירום מנוטר')
    await expect(success).not.toContainText('הבקשה אושרה')
    await expect(success).not.toContainText('נקבע תור')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  const leak = stored.data.find(record => record.data[ids.unit] === unit)
  const urgent = stored.data.find(record => record.data[ids.unit] === '9')
  expect(leak).toBeTruthy()
  expect(urgent).toBeTruthy()
  // The two requests come from the same building but different units, and the
  // unit is a field of its own rather than a phrase inside the description.
  expect(leak.data[ids.propertyReference]).toBe(property)
  expect(urgent.data[ids.propertyReference]).toBe(property)
  expect(leak.data[ids.unit]).not.toBe(urgent.data[ids.unit])

  // Case one: the nonurgent leak. The tenant granted no entry, and the record
  // preserves that restriction next to the preferred contact window.
  expect(leak.data[ids.urgency]).toBe(urgencyMedium)
  expect(leak.data[ids.entryPermission]).toBe(entryPresentOnly)
  expect(leak.data[ids.entryPermission]).not.toBe(entryUnattended)
  expect(leak.data[ids.entryConditions]).toContain('כלב')
  expect(leak.data[ids.contactWindow]).toBe(windowMorning)
  expect(leak.data[ids.visitWindow1]).toBe(visitWeekdayMorning)
  expect(leak.data[ids.emergencyAck]).toBe(ackNotUrgent)
  expect(leak.data[ids.tenantPhone]).toContain('501234567')
  // The photo stayed empty and the submission is still complete.
  expect(leak.data[ids.photos] ?? null).toBeNull()
  expect(leak.data[ids.priorRequest] ?? null).toBeNull()

  // Case two: the urgent issue. The record marks the highest impact category
  // and states that the separate emergency route was already used; it never
  // becomes an appointment or a wider entry consent.
  expect(urgent.data[ids.urgency]).toBe(urgencyHigh)
  expect(urgent.data[ids.emergencyAck]).toBe(ackContacted)
  expect(urgent.data[ids.entryPermission]).toBe(entryCallFirst)
  expect(urgent.data[ids.entryPermission]).not.toBe(entryUnattended)
  expect(urgent.data[ids.priorRequest]).toBe('REQ-DEMO-118')
  expect(urgent.data[ids.repeat]).toBe('דווחה בעבר ועדיין לא טופלה')
  expect(urgent.data[ids.entryConditions] ?? null).toBeNull()
  // Nothing stored is a cost, a compensation claim or an appointment.
  // (The platform's own submission `status` key is not an answer.)
  const answered = Object.keys(urgent.data).filter(key => key.startsWith('tm-'))
  expect(answered.filter(key => /price|cost|payment|deposit|compensation|appointment/i.test(key))).toHaveLength(0)
  expect(answered).toContain(ids.entryPermission)
  expect(answered).toContain(ids.urgency)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [property, entryPresentOnly, entryCallFirst, urgencyHigh, ackContacted]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const leakRow = rows.find(row => row.includes(systemPlumbing))
  const urgentRow = rows.find(row => row.includes(systemWaterHeat))
  expect(leakRow).toBeTruthy()
  expect(urgentRow).toBeTruthy()
  // The nonurgent leak never picks up the urgent request's impact category,
  // emergency acknowledgement or prior-request reference.
  expect(leakRow).toContain(entryPresentOnly)
  expect(leakRow).toContain(urgencyMedium)
  expect(leakRow).not.toContain(urgencyHigh)
  expect(leakRow).not.toContain(ackContacted)
  expect(leakRow).not.toContain('REQ-DEMO-118')
  // The urgent record exports with its restriction intact and never as an
  // unattended-entry consent.
  expect(urgentRow).toContain(entryCallFirst)
  expect(urgentRow).toContain(urgencyHigh)
  expect(urgentRow).not.toContain(entryUnattended)
  expect(urgentRow).not.toContain(urgencyLow)
  // No exported column claims an appointment, a dispatch or a repair cost.
  const header = rows[0]
  expect(header).not.toMatch(/מועד התיקון שנקבע|עלות התיקון|טכנאי שהוקצה|זמן תגובה מובטח/)
  expect(header).toContain('הרשאת כניסה ליחידה')
  expect(header).toContain('רמת ההשפעה על השימוש בדירה')
  await test.info().attach('tenant-maintenance-request-export.csv', { body: csv, contentType: 'text/csv' })
  // A third record from a tenant who has not decided about entry is accepted
  // as-is, so an undecided answer stays undecided instead of being pushed into
  // a permission the tenant never gave.
  const undecided = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.unit]: '3', [ids.urgency]: urgencyLow,
      [ids.entryPermission]: 'טרם החלטתי, נא לתאם איתי לפני כל כניסה',
      [ids.issueDescription]: 'תריס בחדר שינה נתקע, אפשר לחיות עם זה',
    },
  })
  expect(undecided.ok()).toBe(true)
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains tenant maintenance intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`tenant-maintenance-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת ניהול נכסים')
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
