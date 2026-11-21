import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'restaurant-table-request-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'rt-intro',
  guestName: 'rt-guest-name',
  contactPhone: 'rt-contact-phone',
  contactEmail: 'rt-contact-email',
  preferredContact: 'rt-preferred-contact',
  requestedDate: 'rt-requested-date',
  service: 'rt-service',
  requestedTime: 'rt-requested-time',
  partySize: 'rt-party-size',
  childrenCount: 'rt-children-count',
  flexibility: 'rt-flexibility',
  alternativeTime: 'rt-alternative-time',
  seatingPreference: 'rt-seating-preference',
  accessibility: 'rt-accessibility',
  dietaryNote: 'rt-dietary-note',
  occasion: 'rt-occasion',
  callbackWindow: 'rt-callback-window',
  notes: 'rt-notes',
  confirmationNote: 'rt-confirmation-note',
  confirmationAck: 'rt-confirmation-ack',
}
const contactPhone = 'שיחת טלפון'
const contactEmailChannel = 'אימייל'
const serviceEvening = 'ערב'
const serviceNoon = 'צהריים'
const flexHalfHour = 'גמיש/ה עד חצי שעה לפני או אחרי'
const flexOnlyRequested = 'רק בשעה שביקשתי'
const flexAnyEvening = 'גמיש/ה בכל שעה באותו ערב'
const flexOtherDate = 'גמיש/ה גם בתאריך אחר'
const flexSuggest = 'מעדיף/ה שתציעו לי מה שפנוי'
const seatNoPreference = 'אין העדפה'
const seatInside = 'בפנים'
const seatQuiet = 'שולחן שקט יחסית, אם אפשר'
const needHighChair = 'כיסא תינוק'
const needStroller = 'מקום לעגלה'
const needWheelchair = 'גישה לכיסא גלגלים'
const needNothing = 'לא נדרש דבר מיוחד'
const occasionUnstated = 'מעדיף/ה לא לציין'
const occasionBirthday = 'יום הולדת'
const callbackAny = 'בכל שעה סבירה'
const submit = 'שליחת הבקשה'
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
// so a multi-line note stays part of the row it belongs to.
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

// The requested date is a popover calendar, not a typed input.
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

// The multi-select keeps its list open between picks, so every value is chosen
// before the dropdown is dismissed.
async function chooseMany(page: Page, id: string, values: string[]) {
  const field = page.locator(`[id="${id}"]`)
  await field.scrollIntoViewIfNeeded()
  await field.click()
  for (const value of values) {
    await page.getByRole('option', { name: value, exact: true }).first().click()
  }
  await page.keyboard.press('Escape')
}

type Request = {
  guestName: string, contactPhone: string, preferredContact: string,
  requestedDay: number, service: string, requestedTime: string,
  partySize: string, flexibility: string, seatingPreference: string,
  contactEmail?: string, childrenCount?: string, alternativeTime?: string,
  accessibility?: string[], dietaryNote?: string, occasion?: string,
  callbackWindow?: string, notes?: string,
}

async function fillRequest(page: Page, record: Request) {
  await ready(page)
  await page.locator(`input[id="${ids.guestName}"]`).fill(record.guestName)
  await page.locator(`input[id="${ids.contactPhone}"]`).fill(record.contactPhone)
  if (record.contactEmail) await page.locator(`input[id="${ids.contactEmail}"]`).fill(record.contactEmail)
  await page.locator(`input[id="${ids.requestedTime}"]`).fill(record.requestedTime)
  await page.locator(`input[id="${ids.partySize}"]`).fill(record.partySize)
  if (record.childrenCount) await page.locator(`input[id="${ids.childrenCount}"]`).fill(record.childrenCount)
  if (record.alternativeTime) await page.locator(`input[id="${ids.alternativeTime}"]`).fill(record.alternativeTime)
  if (record.dietaryNote) await page.locator(`textarea[id="${ids.dietaryNote}"]`).fill(record.dietaryNote)
  if (record.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(record.notes)
  await pickDate(page, ids.requestedDate, record.requestedDay)
  if (record.accessibility) await chooseMany(page, ids.accessibility, record.accessibility)
  for (const [id, value] of ([
    [ids.preferredContact, record.preferredContact],
    [ids.service, record.service],
    [ids.flexibility, record.flexibility],
    [ids.seatingPreference, record.seatingPreference],
    ...(record.occasion ? [[ids.occasion, record.occasion]] : []),
    ...(record.callbackWindow ? [[ids.callbackWindow, record.callbackWindow]] : []),
  ] as Array<[string, string]>)) await choose(page, id, value)
  await page.locator(`input[type="checkbox"][id="${ids.confirmationAck}"]`).check()
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(20)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(20)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.guestName, ids.contactPhone, ids.preferredContact, ids.requestedDate,
    ids.service, ids.requestedTime, ids.partySize, ids.flexibility,
    ids.seatingPreference, ids.confirmationAck,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // Flexibility is what lets staff offer an alternative instead of refusing, so
  // it is a required first-class field with an explicit "no" option.
  expect(byId[ids.flexibility].select.options.map(option => option.name)).toEqual([
    flexOnlyRequested, flexHalfHour, flexAnyEvening, flexOtherDate, flexSuggest,
  ])
  expect(byId[ids.partySize].type).toBe('number')
  expect(byId[ids.requestedDate].type).toBe('date')
  expect(byId[ids.requestedDate].with_time).toBe(false)
  // Occasion and health-adjacent detail are never required.
  expect(byId[ids.occasion]).toMatchObject({ type: 'select', required: false })
  expect(byId[ids.occasion].select.options.map(option => option.name)[0]).toBe(occasionUnstated)
  expect(byId[ids.dietaryNote]).toMatchObject({ type: 'text', required: false, multi_lines: true })
  expect(byId[ids.dietaryNote].help).toContain('אינו מבטיח מזון נטול אלרגן')
  expect(byId[ids.accessibility]).toMatchObject({ type: 'multi_select', required: false })
  expect(byId[ids.accessibility].help).toContain('אין צורך להסביר למה')
  expect(byId[ids.seatingPreference].help).toContain('אינו מבטיח אזור מסוים או שולחן מסוים')
  expect(byId[ids.confirmationAck]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.intro].type).toBe('nf-text')
  expect(byId[ids.intro].content).toContain('אינה הזמנת שולחן והשעה המבוקשת אינה מאושרת')
  expect(byId[ids.confirmationNote].content).toContain('עד לשיחה הזו אין שולחן שמור')
  expect(form.properties.filter(field => field.type === 'signature')).toHaveLength(0)
  expect(form.properties.filter(field => field.type === 'files')).toHaveLength(0)
  // Nothing here is a charge, a deposit or a no-show penalty.
  expect(form.properties.filter(field =>
    /price|cost|payment|deposit|card|charge|cancel|noshow/i.test(field.id),
  )).toHaveLength(0)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a flexible party offered another time and a full evening that stays an unconfirmed request', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(10)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain(flexOnlyRequested)
  expect(html).toContain(occasionUnstated)
  expect(html).toContain('application/ld+json')
  // The public page never sells a live table inventory, an automatic booking or
  // dietary safety. (SSR escapes "/", so asserted substrings are slash-free.)
  expect(html).not.toContain('בדיקת זמינות בזמן אמת')
  expect(html).not.toContain('ההזמנה אושרה אוטומטית')
  expect(html).not.toContain('השולחן נשמר עבורכם')
  expect(html).not.toContain('מובטח מזון נטול אלרגנים')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/בקשת שולחן/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillRequest(page, {
    guestName: 'מיכל דוגמה', contactPhone: '0501234567',
    preferredContact: contactPhone, requestedDay: 12, service: serviceEvening,
    requestedTime: '20:00', partySize: '4', flexibility: flexHalfHour,
    seatingPreference: seatInside,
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
    [ids.guestName]: 'מיכל דוגמה', [ids.contactPhone]: '+972501234567',
    [ids.preferredContact]: contactPhone, [ids.requestedDate]: '2026-10-12',
    [ids.service]: serviceEvening, [ids.requestedTime]: '20:00',
    [ids.partySize]: 4, [ids.flexibility]: flexHalfHour,
    [ids.seatingPreference]: seatInside, [ids.confirmationAck]: true,
  }
  for (const [override, invalidId] of [
    [{ [ids.guestName]: undefined }, ids.guestName],
    [{ [ids.contactPhone]: undefined }, ids.contactPhone],
    [{ [ids.preferredContact]: undefined }, ids.preferredContact],
    [{ [ids.requestedDate]: undefined }, ids.requestedDate],
    [{ [ids.service]: undefined }, ids.service],
    [{ [ids.requestedTime]: undefined }, ids.requestedTime],
    // The headcount decides which table can be offered at all.
    [{ [ids.partySize]: undefined }, ids.partySize],
    // Flexibility is never answered by omission, because "only that time" is
    // an operationally different answer from "no answer".
    [{ [ids.flexibility]: undefined }, ids.flexibility],
    [{ [ids.seatingPreference]: undefined }, ids.seatingPreference],
    // The acknowledgement that this is not a confirmed booking cannot be skipped.
    [{ [ids.confirmationAck]: undefined }, ids.confirmationAck],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.flexibility]: 'rt-flexibility-2' }, ids.flexibility],
    [{ [ids.seatingPreference]: 'rt-seating-preference-1' }, ids.seatingPreference],
    [{ [ids.service]: 'rt-service-5' }, ids.service],
    [{ [ids.partySize]: 'ארבעה' }, ids.partySize],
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
    // request with no occasion, no dietary note and no accessibility need is
    // valid on its own.
    for (const optional of [
      ids.contactEmail, ids.childrenCount, ids.alternativeTime,
      ids.accessibility, ids.dietaryNote, ids.occasion, ids.callbackWindow,
      ids.notes,
    ]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two synthetic cases, submitted from two viewports: a flexible
  // party that can be offered another time, and a party whose requested slot is
  // full and whose record therefore stays an unconfirmed request.
  const requests: Array<Request & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      guestName: 'מיכל דוגמה', contactPhone: '0501234567',
      contactEmail: 'guest-demo@example.test', preferredContact: contactPhone,
      requestedDay: 12, service: serviceEvening, requestedTime: '20:00',
      partySize: '4', childrenCount: '1',
      // The flexible case: staff may move this booking half an hour.
      flexibility: flexHalfHour, alternativeTime: 'גם 20:30 או 21:00 באותו ערב',
      seatingPreference: seatInside,
      accessibility: [needHighChair, needStroller],
      occasion: occasionUnstated, callbackWindow: callbackAny,
      notes: 'מגיעים ברכב, נשמח לדעת אם יש חניה בקרבת מקום',
    },
    {
      viewport: { width: 1280, height: 900 },
      guestName: 'אורי דוגמה', contactPhone: '0507654321',
      preferredContact: contactEmailChannel, requestedDay: 18,
      service: serviceEvening, requestedTime: '21:00', partySize: '6',
      // The full-evening case: no flexibility at all, so nothing can be offered
      // and the record simply stays a request that was not approved.
      flexibility: flexOnlyRequested, seatingPreference: seatQuiet,
      accessibility: [needWheelchair],
      dietaryNote: 'שתי מנות צמחוניות, נא לאשר מול המטבח',
      occasion: occasionBirthday,
      notes: 'אם אין מקום בשעה הזו נוותר',
    },
  ]
  for (const [index, record] of requests.entries()) {
    const context = await browser.newContext({ viewport: record.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // The "not a booking" notice is on screen before anything is filled in, on
    // the narrow viewport as well as the wide one.
    await expect(respondent.locator('.open-complete-form')).toContainText('אינה הזמנת שולחן והשעה המבוקשת אינה מאושרת')
    await expect(respondent.locator(`input[id="${ids.guestName}"]`)).toHaveValue('')
    // Nothing is pre-selected on the guest's behalf, including the checkbox.
    await expect(respondent.locator(`input[type="checkbox"][id="${ids.confirmationAck}"]`)).not.toBeChecked()
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.guestName}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.requestedTime}"]`)).toHaveAttribute('aria-invalid', 'true')
      // A reload clears the alert and returns an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.guestName}"]`)).toHaveValue('')
    }
    await fillRequest(respondent, record)
    if (index) {
      // The inflexible case really did leave the alternative times empty.
      await expect(respondent.locator(`input[id="${ids.alternativeTime}"]`)).toHaveValue('')
    }
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('restaurant-table-request-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to claim a
    // confirmed time, a held table, a checked inventory or a payment.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('הבקשה התקבלה ונשמרה')
    await expect(success).toContainText('השעה המבוקשת אינה מאושרת')
    await expect(success).toContainText('לא נבדקה תפוסה')
    await expect(success).toContainText('לא נשמר שולחן')
    await expect(success).toContainText('לא בוצע תשלום')
    await expect(success).toContainText('אינה מאושרת אוטומטית')
    await expect(success).toContainText('שליחה נוספת אינה תופסת שולחן נוסף')
    await expect(success).not.toContainText('ההזמנה אושרה')
    await expect(success).not.toContainText('השולחן נשמר עבורכם')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  const flexible = stored.data.find(record => record.data[ids.guestName] === 'מיכל דוגמה')
  const full = stored.data.find(record => record.data[ids.guestName] === 'אורי דוגמה')
  expect(flexible).toBeTruthy()
  expect(full).toBeTruthy()

  // Case one: a flexible party, stored with the alternatives that let staff
  // offer a different time.
  expect(flexible.data[ids.flexibility]).toBe(flexHalfHour)
  expect(flexible.data[ids.flexibility]).not.toBe(flexOnlyRequested)
  expect(flexible.data[ids.alternativeTime]).toContain('20:30')
  expect(flexible.data[ids.requestedTime]).toBe('20:00')
  expect(flexible.data[ids.seatingPreference]).toBe(seatInside)
  // The number widget submits its value as a string platform-wide, so the party
  // size is compared numerically rather than by its serialized form.
  expect(Number(flexible.data[ids.partySize])).toBe(4)
  expect(Number(flexible.data[ids.childrenCount])).toBe(1)
  expect(flexible.data[ids.contactPhone]).toContain('501234567')
  // Practical needs are stored as discrete selections, not as one sentence.
  expect(flexible.data[ids.accessibility]).toEqual(expect.arrayContaining([needHighChair, needStroller]))
  expect(flexible.data[ids.accessibility]).not.toContain(needWheelchair)
  // Declining to state an occasion is stored as that explicit choice, and no
  // dietary detail was invented for a guest who gave none.
  expect(flexible.data[ids.occasion]).toBe(occasionUnstated)
  expect(flexible.data[ids.dietaryNote] ?? null).toBeNull()

  // Case two: the requested slot is full, and the record carries no approval,
  // no held table and no alternative — it is simply an unapproved request.
  expect(full.data[ids.flexibility]).toBe(flexOnlyRequested)
  expect(full.data[ids.requestedTime]).toBe('21:00')
  expect(Number(full.data[ids.partySize])).toBe(6)
  expect(full.data[ids.alternativeTime] ?? null).toBeNull()
  expect(full.data[ids.childrenCount] ?? null).toBeNull()
  expect(full.data[ids.seatingPreference]).toBe(seatQuiet)
  expect(full.data[ids.seatingPreference]).not.toBe(seatNoPreference)
  expect(full.data[ids.dietaryNote]).toContain('נא לאשר מול המטבח')
  expect(full.data[ids.occasion]).toBe(occasionBirthday)
  expect(full.data[ids.accessibility]).toEqual([needWheelchair])
  expect(full.data[ids.accessibility]).not.toContain(needNothing)
  // Nothing stored is a confirmation status, a charge or a no-show penalty; the
  // platform's own submission `status` key is not an answer.
  const answered = Object.keys(full.data).filter(key => key.startsWith('rt-'))
  expect(answered.filter(key => /price|payment|deposit|charge|cancel|confirmed|approved|noshow/i.test(key))).toHaveLength(0)
  expect(answered).toContain(ids.flexibility)
  expect(answered).toContain(ids.confirmationAck)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [flexHalfHour, flexOnlyRequested, seatInside, seatQuiet, occasionUnstated]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const flexibleRow = rows.find(row => row.includes('מיכל דוגמה'))
  const fullRow = rows.find(row => row.includes('אורי דוגמה'))
  expect(flexibleRow).toBeTruthy()
  expect(fullRow).toBeTruthy()
  // The flexible request never picks up the other record's inflexibility,
  // dietary note, birthday or wheelchair access.
  expect(flexibleRow).toContain(flexHalfHour)
  expect(flexibleRow).toContain('20:30')
  expect(flexibleRow).not.toContain('נא לאשר מול המטבח')
  expect(flexibleRow).not.toContain(occasionBirthday)
  expect(flexibleRow).not.toContain(needWheelchair)
  // The full-evening request exports its refusal to move and its own details.
  expect(fullRow).toContain(flexOnlyRequested)
  expect(fullRow).toContain('נא לאשר מול המטבח')
  expect(fullRow).toContain(needWheelchair)
  expect(fullRow).not.toContain('20:30')
  expect(fullRow).not.toContain(needHighChair)
  // No exported column claims a confirmed booking, a held table or a charge.
  // The acknowledgement column names confirmation only inside its own denial,
  // so it is asserted positively and the affirmative claims are forbidden
  // specifically rather than by a bare word.
  const header = rows[0]
  expect(header).toContain('הבנתי שהשעה המבוקשת אינה מאושרת עד שהצוות יחזור אליי')
  expect(header).not.toMatch(/סטטוס ההזמנה|ההזמנה אושרה|שולחן שמור|מספר שולחן|דמי ביטול|קנס אי הגעה|תשלום מקדמה/)
  expect(header).toContain('גמישות לשעה חלופית')
  expect(header).toContain('צרכים מעשיים בשולחן')
  await test.info().attach('restaurant-table-request-export.csv', { body: csv, contentType: 'text/csv' })
  // A third request that asks the restaurant to propose whatever is open is
  // accepted as-is, so a guest with no fixed time is not forced to invent one.
  const openToAnything = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.guestName]: 'דנה דוגמה',
      [ids.service]: serviceNoon, [ids.requestedTime]: 'כל שעה בצהריים',
      [ids.flexibility]: flexSuggest, [ids.seatingPreference]: seatNoPreference,
    },
  })
  expect(openToAnything.ok()).toBe(true)
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains restaurant table request intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`table-request-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת בקשת שולחן')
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
