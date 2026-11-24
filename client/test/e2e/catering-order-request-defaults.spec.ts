import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'catering-order-request-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'ct-intro',
  contactName: 'ct-contact-name',
  contactPhone: 'ct-contact-phone',
  contactEmail: 'ct-contact-email',
  preferredContact: 'ct-preferred-contact',
  customerType: 'ct-customer-type',
  eventDate: 'ct-event-date',
  eventType: 'ct-event-type',
  guestCount: 'ct-guest-count',
  menuPackage: 'ct-menu-package',
  menuItems: 'ct-menu-items',
  quantityBasis: 'ct-quantity-basis',
  servingStyle: 'ct-serving-style',
  dietaryNeeds: 'ct-dietary-needs',
  dietaryCount: 'ct-dietary-count',
  allergyInstruction: 'ct-allergy-instruction',
  kosherRequest: 'ct-kosher-request',
  fulfilment: 'ct-fulfilment',
  readyByTime: 'ct-ready-by-time',
  deliveryAddress: 'ct-delivery-address',
  deliveryAccess: 'ct-delivery-access',
  servingNeeds: 'ct-serving-needs',
  servingNotes: 'ct-serving-notes',
  notes: 'ct-notes',
  confirmationAck: 'ct-confirmation-ack',
}
const contactPhone = 'שיחת טלפון'
const contactEmailChannel = 'אימייל'
const customerBusiness = 'עסק או חברה'
const customerPrivate = 'לקוח/ה פרטי/ת'
const eventConference = 'כנס, ישיבה או יום עיון'
const eventFamily = 'אירוע משפחתי פרטי'
const packageCold = 'מגשי אירוח קרים'
const packageFull = 'ארוחה מלאה: מנה עיקרית ותוספות'
const packageUnknown = 'עדיין לא ידוע, מבקש/ת המלצה'
const basisUnits = 'הכמויות שציינתי הן ליחידות או למגשים'
const basisPerPerson = 'הכמויות שציינתי הן מנות לאדם'
const basisAskForQuantities = 'ציינתי רק מספר סועדים, אשמח להצעת כמויות'
const styleBuffet = 'בופה להגשה עצמית'
const styleTrays = 'מגשים לחלוקה בשולחנות'
const styleUndecided = 'עדיין לא הוחלט'
const kosherNone = 'אין דרישת כשרות'
const kosherSeparation = 'מבוקש הפרדה בין בשרי לחלבי'
const kosherUnknown = 'עדיין לא ידוע'
const fulfilCollection = 'איסוף עצמי מהמטבח'
const fulfilDelivery = 'מסירה לכתובת שאציין'
const dietVegan = 'טבעוני'
const dietGluten = 'ללא גלוטן'
const dietNone = 'אין אילוצים מיוחדים'
const needsDisposable = 'כלים חד פעמיים'
const needsNapkins = 'מפיות ומפות'
const needsWarmers = 'פלטות חימום או מיחמים'
const needsStaff = 'צוות מלצרות במקום'
const needsNothingElse = 'לא נדרש דבר מעבר לאוכל'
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
// so a multi-line item list stays part of the row it belongs to.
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

// The event date is a popover calendar, not a typed input.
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

type Order = {
  contactName: string, contactPhone: string, preferredContact: string,
  customerType: string, eventDay: number, eventType: string, guestCount: string,
  menuPackage: string, menuItems: string, quantityBasis: string,
  servingStyle: string, kosherRequest: string, fulfilment: string,
  readyByTime: string, servingNeeds: string[], contactEmail?: string,
  dietaryNeeds?: string[], dietaryCount?: string, allergyInstruction?: string,
  deliveryAddress?: string, deliveryAccess?: string, servingNotes?: string,
  notes?: string,
}

async function fillOrder(page: Page, record: Order) {
  await ready(page)
  await page.locator(`input[id="${ids.contactName}"]`).fill(record.contactName)
  await page.locator(`input[id="${ids.contactPhone}"]`).fill(record.contactPhone)
  if (record.contactEmail) await page.locator(`input[id="${ids.contactEmail}"]`).fill(record.contactEmail)
  await page.locator(`input[id="${ids.guestCount}"]`).fill(record.guestCount)
  await page.locator(`textarea[id="${ids.menuItems}"]`).fill(record.menuItems)
  if (record.dietaryCount) await page.locator(`input[id="${ids.dietaryCount}"]`).fill(record.dietaryCount)
  if (record.allergyInstruction) await page.locator(`textarea[id="${ids.allergyInstruction}"]`).fill(record.allergyInstruction)
  await page.locator(`input[id="${ids.readyByTime}"]`).fill(record.readyByTime)
  if (record.deliveryAddress) await page.locator(`input[id="${ids.deliveryAddress}"]`).fill(record.deliveryAddress)
  if (record.deliveryAccess) await page.locator(`textarea[id="${ids.deliveryAccess}"]`).fill(record.deliveryAccess)
  if (record.servingNotes) await page.locator(`textarea[id="${ids.servingNotes}"]`).fill(record.servingNotes)
  if (record.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(record.notes)
  await pickDate(page, ids.eventDate, record.eventDay)
  if (record.dietaryNeeds) await chooseMany(page, ids.dietaryNeeds, record.dietaryNeeds)
  await chooseMany(page, ids.servingNeeds, record.servingNeeds)
  for (const [id, value] of [
    [ids.preferredContact, record.preferredContact],
    [ids.customerType, record.customerType],
    [ids.eventType, record.eventType],
    [ids.menuPackage, record.menuPackage],
    [ids.quantityBasis, record.quantityBasis],
    [ids.servingStyle, record.servingStyle],
    [ids.kosherRequest, record.kosherRequest],
    [ids.fulfilment, record.fulfilment],
  ] as Array<[string, string]>) await choose(page, id, value)
  await page.locator(`input[type="checkbox"][id="${ids.confirmationAck}"]`).check()
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(25)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(25)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.contactName, ids.contactPhone, ids.preferredContact, ids.customerType,
    ids.eventDate, ids.eventType, ids.guestCount, ids.menuPackage,
    ids.menuItems, ids.quantityBasis, ids.servingStyle, ids.kosherRequest,
    ids.fulfilment, ids.readyByTime, ids.servingNeeds, ids.confirmationAck,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The quantity basis is what makes the numbers interpretable, so it is a
  // first-class required field and not an afterthought in the notes.
  expect(byId[ids.quantityBasis].select.options.map(option => option.name)).toEqual([
    basisUnits, basisPerPerson, basisAskForQuantities,
  ])
  expect(byId[ids.menuItems]).toMatchObject({ type: 'text', required: true, multi_lines: true })
  expect(byId[ids.guestCount].type).toBe('number')
  expect(byId[ids.servingNeeds]).toMatchObject({ type: 'multi_select', required: true })
  // Dietary and allergy input stays optional and purpose-limited.
  expect(byId[ids.dietaryNeeds]).toMatchObject({ type: 'multi_select', required: false })
  expect(byId[ids.allergyInstruction]).toMatchObject({ type: 'text', required: false })
  expect(byId[ids.allergyInstruction].help).toContain('אינו מתחייב למזון נטול אלרגן')
  // The address is optional precisely so a collection order stays complete.
  expect(byId[ids.deliveryAddress]).toMatchObject({ type: 'text', required: false })
  expect(byId[ids.fulfilment].select.options.map(option => option.name)).toEqual([
    fulfilCollection, fulfilDelivery,
  ])
  expect(byId[ids.kosherRequest].select.options.map(option => option.name)[0]).toBe(kosherNone)
  expect(byId[ids.confirmationAck]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.intro].type).toBe('nf-text')
  expect(byId[ids.intro].content).toContain('אינה הזמנה מאושרת, אינה הצעת מחיר ואינה שמירת זמינות')
  expect(form.properties.filter(field => field.type === 'signature')).toHaveLength(0)
  expect(form.properties.filter(field => field.type === 'files')).toHaveLength(0)
  // Nothing here is a price line, so a request can never look like an invoice.
  expect(form.properties.filter(field =>
    /price|cost|payment|invoice|total|vat|deposit/i.test(field.id),
  )).toHaveLength(0)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a collection order without an address and a delivered order with an allergy instruction', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(16)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain(basisAskForQuantities)
  expect(html).toContain(fulfilCollection)
  expect(html).toContain('application/ld+json')
  // The public page never sells a price, a confirmed booking or allergy safety.
  // (SSR escapes "/", so the asserted substrings are slash-free on purpose.)
  expect(html).not.toContain('מחשבון מחיר לקייטרינג')
  expect(html).not.toContain('ההזמנה אושרה אוטומטית')
  expect(html).not.toContain('מובטח אוכל נטול אלרגנים')
  expect(html).not.toContain('תעודת כשרות מאושרת')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/קייטרינג/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillOrder(page, {
    contactName: 'נועה דוגמה', contactPhone: '0501234567',
    preferredContact: contactPhone, customerType: customerBusiness,
    eventDay: 12, eventType: eventConference, guestCount: '30',
    menuPackage: packageCold, menuItems: '2 מגשי סלטים גדולים',
    quantityBasis: basisUnits, servingStyle: styleBuffet,
    kosherRequest: kosherNone, fulfilment: fulfilCollection,
    readyByTime: '08:45', servingNeeds: [needsDisposable],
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
    [ids.contactName]: 'נועה דוגמה', [ids.contactPhone]: '+972501234567',
    [ids.preferredContact]: contactPhone, [ids.customerType]: customerBusiness,
    [ids.eventDate]: '2026-10-12', [ids.eventType]: eventConference,
    [ids.guestCount]: 30, [ids.menuPackage]: packageCold,
    [ids.menuItems]: '2 מגשי סלטים גדולים', [ids.quantityBasis]: basisUnits,
    [ids.servingStyle]: styleBuffet, [ids.kosherRequest]: kosherNone,
    [ids.fulfilment]: fulfilCollection, [ids.readyByTime]: '08:45',
    [ids.servingNeeds]: [needsDisposable], [ids.confirmationAck]: true,
  }
  for (const [override, invalidId] of [
    [{ [ids.contactName]: undefined }, ids.contactName],
    [{ [ids.contactPhone]: undefined }, ids.contactPhone],
    [{ [ids.preferredContact]: undefined }, ids.preferredContact],
    [{ [ids.customerType]: undefined }, ids.customerType],
    [{ [ids.eventDate]: undefined }, ids.eventDate],
    [{ [ids.eventType]: undefined }, ids.eventType],
    // A headcount is what the kitchen sizes everything against.
    [{ [ids.guestCount]: undefined }, ids.guestCount],
    [{ [ids.menuPackage]: undefined }, ids.menuPackage],
    [{ [ids.menuItems]: undefined }, ids.menuItems],
    // Quantities without their basis are not interpretable, so the basis is
    // never answered by omission.
    [{ [ids.quantityBasis]: undefined }, ids.quantityBasis],
    [{ [ids.servingStyle]: undefined }, ids.servingStyle],
    // The kosher request is reported explicitly, including "not known".
    [{ [ids.kosherRequest]: undefined }, ids.kosherRequest],
    [{ [ids.fulfilment]: undefined }, ids.fulfilment],
    [{ [ids.readyByTime]: undefined }, ids.readyByTime],
    [{ [ids.servingNeeds]: undefined }, ids.servingNeeds],
    // The acknowledgement that this is a request only cannot be skipped.
    [{ [ids.confirmationAck]: undefined }, ids.confirmationAck],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.quantityBasis]: 'ct-quantity-basis-2' }, ids.quantityBasis],
    [{ [ids.fulfilment]: 'ct-fulfilment-1' }, ids.fulfilment],
    [{ [ids.kosherRequest]: 'ct-kosher-request-5' }, ids.kosherRequest],
    [{ [ids.guestCount]: 'ארבעים' }, ids.guestCount],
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
    // collection order with no address, no email and no dietary note is valid.
    for (const optional of [
      ids.contactEmail, ids.dietaryNeeds, ids.dietaryCount, ids.allergyInstruction,
      ids.deliveryAddress, ids.deliveryAccess, ids.servingNotes, ids.notes,
    ]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two synthetic cases, submitted from two viewports: a
  // collection order with no address at all, and a delivered order carrying an
  // allergy instruction that requires explicit human confirmation.
  const orders: Array<Order & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      contactName: 'נועה דוגמה', contactPhone: '0501234567',
      contactEmail: 'office-demo@example.test', preferredContact: contactPhone,
      customerType: customerBusiness, eventDay: 12, eventType: eventConference,
      guestCount: '30', menuPackage: packageCold,
      menuItems: '2 מגשי סלטים גדולים\n30 מארזי קינוח אישיים',
      quantityBasis: basisUnits, servingStyle: styleBuffet,
      dietaryNeeds: [dietNone], kosherRequest: kosherNone,
      // The collection case: no address is entered anywhere.
      fulfilment: fulfilCollection, readyByTime: '08:45',
      servingNeeds: [needsDisposable, needsNapkins],
      servingNotes: 'האיסוף בדלפק הקדמי',
      notes: 'מספר הסועדים עשוי לרדת ל-28',
    },
    {
      viewport: { width: 1280, height: 900 },
      contactName: 'יואב דוגמה', contactPhone: '0507654321',
      preferredContact: contactEmailChannel, customerType: customerPrivate,
      eventDay: 18, eventType: eventFamily, guestCount: '40',
      menuPackage: packageFull,
      menuItems: '40 מנות עוף\n3 קילו אורז\n2 מגשי ירקות',
      quantityBasis: basisPerPerson, servingStyle: styleTrays,
      dietaryNeeds: [dietVegan, dietGluten], dietaryCount: '4 מנות טבעוניות מתוך 40',
      // The allergy case: an operational instruction that must be confirmed.
      allergyInstruction: 'מארז אחד לארוז בנפרד ללא אגוזים, נא לאשר בטלפון',
      kosherRequest: kosherSeparation, fulfilment: fulfilDelivery,
      readyByTime: '13:00', deliveryAddress: 'רחוב דוגמה 12, קומה 3, עיר דוגמה',
      deliveryAccess: 'אין מעלית, שתי קומות, חניית פריקה עד 15 דקות',
      servingNeeds: [needsWarmers, needsStaff],
      notes: 'ניתן להתקשר אחרי 17:00',
    },
  ]
  for (const [index, record] of orders.entries()) {
    const context = await browser.newContext({ viewport: record.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // The "request only" notice is on screen before anything is filled in, on
    // the narrow viewport as well as the wide one.
    await expect(respondent.locator('.open-complete-form')).toContainText('אינה הזמנה מאושרת, אינה הצעת מחיר ואינה שמירת זמינות')
    await expect(respondent.locator(`input[id="${ids.contactName}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.contactName}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.menuItems}"]`)).toHaveAttribute('aria-invalid', 'true')
      // A reload clears the alert and returns an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.contactName}"]`)).toHaveValue('')
    }
    await fillOrder(respondent, record)
    if (!index) {
      // The collection order really did leave the address empty.
      await expect(respondent.locator(`input[id="${ids.deliveryAddress}"]`)).toHaveValue('')
    }
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('catering-order-request-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to claim an
    // accepted order, a price, a payment or allergy safety.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('הבקשה התקבלה ונשמרה')
    await expect(success).toContainText('לא אושרה זמינות')
    await expect(success).toContainText('לא נקבע מחיר')
    await expect(success).toContainText('לא בוצע תשלום')
    await expect(success).toContainText('לא הובטח מועד מסירה')
    await expect(success).toContainText('טעונות אישור אנושי מפורש')
    await expect(success).not.toContainText('ההזמנה אושרה')
    await expect(success).not.toContainText('התשלום התקבל')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  const collection = stored.data.find(record => record.data[ids.contactName] === 'נועה דוגמה')
  const delivery = stored.data.find(record => record.data[ids.contactName] === 'יואב דוגמה')
  expect(collection).toBeTruthy()
  expect(delivery).toBeTruthy()

  // Case one: a collection order stored complete without any address.
  expect(collection.data[ids.fulfilment]).toBe(fulfilCollection)
  expect(collection.data[ids.fulfilment]).not.toBe(fulfilDelivery)
  expect(collection.data[ids.deliveryAddress] ?? null).toBeNull()
  expect(collection.data[ids.deliveryAccess] ?? null).toBeNull()
  expect(collection.data[ids.readyByTime]).toBe('08:45')
  expect(collection.data[ids.quantityBasis]).toBe(basisUnits)
  expect(collection.data[ids.quantityBasis]).not.toBe(basisPerPerson)
  expect(collection.data[ids.menuItems]).toContain('30 מארזי קינוח אישיים')
  // The number widget submits its value as a string platform-wide, so the
  // headcount is compared numerically rather than by its serialized form.
  expect(Number(collection.data[ids.guestCount])).toBe(30)
  expect(Number(delivery.data[ids.guestCount])).toBe(40)
  expect(collection.data[ids.contactPhone]).toContain('501234567')
  // Serving needs are stored as discrete selections, not as one sentence.
  expect(collection.data[ids.servingNeeds]).toEqual(expect.arrayContaining([needsDisposable, needsNapkins]))
  expect(collection.data[ids.servingNeeds]).not.toContain(needsStaff)
  expect(collection.data[ids.allergyInstruction] ?? null).toBeNull()

  // Case two: a delivered order whose allergy instruction is stored verbatim as
  // an instruction awaiting confirmation, never as an accepted guarantee.
  expect(delivery.data[ids.fulfilment]).toBe(fulfilDelivery)
  expect(delivery.data[ids.deliveryAddress]).toContain('קומה 3')
  expect(delivery.data[ids.deliveryAccess]).toContain('אין מעלית')
  expect(delivery.data[ids.allergyInstruction]).toContain('ללא אגוזים')
  expect(delivery.data[ids.allergyInstruction]).toContain('נא לאשר בטלפון')
  expect(delivery.data[ids.dietaryNeeds]).toEqual(expect.arrayContaining([dietVegan, dietGluten]))
  expect(delivery.data[ids.dietaryNeeds]).not.toContain(dietNone)
  expect(delivery.data[ids.dietaryCount]).toContain('4 מנות טבעוניות')
  expect(delivery.data[ids.quantityBasis]).toBe(basisPerPerson)
  expect(delivery.data[ids.kosherRequest]).toBe(kosherSeparation)
  expect(delivery.data[ids.kosherRequest]).not.toBe(kosherNone)
  expect(delivery.data[ids.servingStyle]).not.toBe(styleUndecided)
  // Nothing stored is a price, a payment or a computed total.
  // (The platform's own submission `status` key is not an answer.)
  const answered = Object.keys(delivery.data).filter(key => key.startsWith('ct-'))
  expect(answered.filter(key => /price|cost|payment|invoice|total|vat|deposit/i.test(key))).toHaveLength(0)
  expect(answered).toContain(ids.allergyInstruction)
  expect(answered).toContain(ids.quantityBasis)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [basisUnits, basisPerPerson, fulfilCollection, fulfilDelivery, kosherSeparation]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const collectionRow = rows.find(row => row.includes('נועה דוגמה'))
  const deliveryRow = rows.find(row => row.includes('יואב דוגמה'))
  expect(collectionRow).toBeTruthy()
  expect(deliveryRow).toBeTruthy()
  // The collection order never picks up the other record's address, allergy
  // instruction, per-person basis or kosher separation request.
  expect(collectionRow).toContain(fulfilCollection)
  expect(collectionRow).toContain(basisUnits)
  expect(collectionRow).not.toContain('קומה 3')
  expect(collectionRow).not.toContain('ללא אגוזים')
  expect(collectionRow).not.toContain(basisPerPerson)
  expect(collectionRow).not.toContain(kosherSeparation)
  // The delivered order exports its logistics and its allergy instruction.
  expect(deliveryRow).toContain(fulfilDelivery)
  expect(deliveryRow).toContain('קומה 3')
  expect(deliveryRow).toContain('נא לאשר בטלפון')
  expect(deliveryRow).toContain(basisPerPerson)
  expect(deliveryRow).not.toContain(basisUnits)
  // No exported column claims a price, an accepted order or allergy safety.
  // The acknowledgement column names "price" only inside its own denial that a
  // price was set here, so it is asserted positively and the affirmative
  // pricing headers are forbidden specifically rather than by a bare word.
  const header = rows[0]
  expect(header).toContain('הבנתי שזו בקשה בלבד ושזמינות ומחיר ייקבעו באישור נפרד')
  expect(header).not.toMatch(/מחיר למנה|מחיר כולל|מחיר סופי|סה"כ לתשלום|אושר לתשלום|אישור אלרגנים|תעודת כשרות/)
  expect(header).toContain('בסיס החישוב של הכמויות')
  expect(header).toContain('הוראה תפעולית בנוגע לאלרגיה')
  await test.info().attach('catering-order-request-export.csv', { body: csv, contentType: 'text/csv' })
  // A third request where the menu is not decided at all is accepted as-is, so
  // a customer who wants a recommendation is not forced to invent quantities.
  const undecided = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.contactName]: 'דנה דוגמה',
      [ids.menuPackage]: packageUnknown,
      [ids.menuItems]: 'עדיין לא ידוע, מבקשת המלצה ל-25 איש',
      [ids.quantityBasis]: basisAskForQuantities,
      [ids.servingStyle]: styleUndecided, [ids.kosherRequest]: kosherUnknown,
      [ids.servingNeeds]: [needsNothingElse],
    },
  })
  expect(undecided.ok()).toBe(true)
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains catering order intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`catering-order-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת הזמנת קייטרינג')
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
