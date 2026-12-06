import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'delivery-receipt-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  reference: 'del-reference',
  sender: 'del-sender',
  carrier: 'del-carrier',
  destination: 'del-destination',
  deliveredAt: 'del-delivered-at',
  item: 'del-item',
  expected: 'del-expected-quantity',
  unit: 'del-unit',
  received: 'del-received-quantity',
  completeness: 'del-completeness',
  condition: 'del-condition',
  exceptionNotes: 'del-exception-notes',
  outstanding: 'del-outstanding-quantity',
  recipientName: 'del-recipient-name',
  recipientRole: 'del-recipient-role',
  recipientContact: 'del-recipient-contact',
  acknowledgment: 'del-acknowledgment',
  acknowledgmentNotes: 'del-acknowledgment-notes',
  courierName: 'del-courier-name',
  courierNotes: 'del-courier-notes',
  followup: 'del-followup',
  evidence: 'del-evidence',
  signature: 'del-recipient-signature',
  notes: 'del-notes',
}
const partial = 'התקבל חלקית וגם יש פריטים פגומים'
const courierOnly = 'המקבל/ת לא נכח/ה, המסירה תועדה בידי השליח בלבד'
const submit = 'שמירת אישור המסירה'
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

// The delivery moment is a popover calendar with a time picker, not a typed
// input. The day cell toggles, and in dateTime mode the calendar re-renders
// around the time picker, so the date has to be confirmed on the trigger before
// the hour is touched: setting the time mid-update drops the date entirely.
async function pickDateTime(page: Page, id: string, day: number, hour: number) {
  const trigger = page.locator(`button[id="${id}"]`)
  const dayShown = new RegExp(`\\b0?${day}\\b`)
  await expect(async () => {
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
    throw new Error(`pickDateTime(${id}, day ${day}) failed at ${page.url()}, trigger "${await trigger.innerText().catch(() => '?')}"\n${error.message}`)
  })
  const selects = page.locator(`[id="${await trigger.getAttribute('aria-controls')}"] .vc-time-picker select`)
  await selects.first().selectOption(String(hour))
  await selects.nth(1).selectOption('0')
  await expect(trigger).toContainText(`${String(hour).padStart(2, '0')}:00`)
  await expect(trigger).toContainText(dayShown)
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

type Delivery = {
  reference: string, sender: string, destination: string, item: string,
  expected: string, unit: string, received: string, completeness: string,
  condition: string, recipientName: string, recipientRole: string,
  acknowledgment: string, followup: string, day: number, hour: number,
  carrier?: string, exceptionNotes?: string, outstanding?: string,
  recipientContact?: string, acknowledgmentNotes?: string,
  courierName?: string, courierNotes?: string, notes?: string,
}

async function fillDelivery(page: Page, delivery: Delivery) {
  await ready(page)
  await page.locator(`input[id="${ids.reference}"]`).fill(delivery.reference)
  await page.locator(`input[id="${ids.sender}"]`).fill(delivery.sender)
  if (delivery.carrier) await page.locator(`input[id="${ids.carrier}"]`).fill(delivery.carrier)
  await page.locator(`input[id="${ids.destination}"]`).fill(delivery.destination)
  await pickDateTime(page, ids.deliveredAt, delivery.day, delivery.hour)
  await page.locator(`input[id="${ids.item}"]`).fill(delivery.item)
  await page.locator(`input[id="${ids.expected}"]`).fill(delivery.expected)
  await page.locator(`input[id="${ids.received}"]`).fill(delivery.received)
  if (delivery.outstanding) await page.locator(`input[id="${ids.outstanding}"]`).fill(delivery.outstanding)
  if (delivery.exceptionNotes) await page.locator(`textarea[id="${ids.exceptionNotes}"]`).fill(delivery.exceptionNotes)
  await page.locator(`input[id="${ids.recipientName}"]`).fill(delivery.recipientName)
  if (delivery.recipientContact) await page.locator(`input[id="${ids.recipientContact}"]`).fill(delivery.recipientContact)
  if (delivery.acknowledgmentNotes) await page.locator(`textarea[id="${ids.acknowledgmentNotes}"]`).fill(delivery.acknowledgmentNotes)
  if (delivery.courierName) await page.locator(`input[id="${ids.courierName}"]`).fill(delivery.courierName)
  if (delivery.courierNotes) await page.locator(`textarea[id="${ids.courierNotes}"]`).fill(delivery.courierNotes)
  if (delivery.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(delivery.notes)
  for (const [id, value] of [
    [ids.unit, delivery.unit], [ids.completeness, delivery.completeness],
    [ids.condition, delivery.condition], [ids.recipientRole, delivery.recipientRole],
    [ids.acknowledgment, delivery.acknowledgment], [ids.followup, delivery.followup],
  ] as const) {
    await choose(page, id, value)
  }
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(24)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(24)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.reference, ids.sender, ids.destination, ids.deliveredAt, ids.item,
    ids.expected, ids.unit, ids.received, ids.completeness, ids.condition,
    ids.recipientName, ids.recipientRole, ids.acknowledgment, ids.followup,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion starts in the schema: ordered and received quantities
  // are two separate stored answers, so a shortage cannot be flattened away.
  expect(byId[ids.expected].type).toBe('number')
  expect(byId[ids.received].type).toBe('number')
  expect(byId[ids.outstanding]).toMatchObject({ type: 'number', required: false })
  expect(byId[ids.completeness].select.options.map(option => option.name)).toEqual([
    'התקבל במלואו וללא פגמים', 'התקבל חלקית, חסרים פריטים',
    'התקבל במלואו אך יש פריטים פגומים', partial,
    'המשלוח לא התקבל או הוחזר לשליח',
  ])
  // The recipient's acknowledgment is its own required field and can state
  // that the recipient was never there.
  expect(byId[ids.acknowledgment].select.options.map(option => option.name)).toContain(courierOnly)
  expect(byId[ids.courierNotes].required).toBe(false)
  expect(byId[ids.deliveredAt].with_time).toBe(true)
  // The unsigned, upload-free path stays available on every plan.
  expect(byId[ids.signature]).toMatchObject({ type: 'signature', required: false })
  expect(byId[ids.evidence]).toMatchObject({ type: 'files', required: false })
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a complete delivery and a short damaged delivery that stays partial', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(14)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('אסמכתת המשלוח או ההזמנה')
  // The payload escapes "/" as \u002F, so the option is matched on the part of
  // its label that carries the meaning: a courier-only record.
  expect(html).toContain('המסירה תועדה בידי השליח בלבד')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/מסירה|משלוח/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillDelivery(page, {
    reference: 'DEMO-ORD-0000', sender: 'עסק דוגמה לבדיקת תצוגה',
    destination: 'רחוב דוגמה 1, עיר דוגמה', day: 10, hour: 9,
    item: 'פריט בדיקה', expected: '2', unit: 'יחידות', received: '2',
    completeness: 'התקבל במלואו וללא פגמים',
    condition: 'אריזות שלמות, ללא נזק נראה לעין',
    recipientName: 'בדיקת מקבל', recipientRole: 'הלקוח או בעל העסק עצמו',
    acknowledgment: 'המקבל/ת אישר/ה את מה שנרשם כאן',
    followup: 'אין צורך בפעולה',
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
    [ids.reference]: 'DEMO-ORD-9000', [ids.sender]: 'עסק דוגמה אספקה',
    [ids.destination]: 'רחוב דוגמה 5, עיר דוגמה',
    [ids.deliveredAt]: '2026-09-10 09:00', [ids.item]: 'ארגזי אריזה DEMO-12',
    [ids.expected]: 10, [ids.unit]: 'ארגזים', [ids.received]: 10,
    [ids.completeness]: 'התקבל במלואו וללא פגמים',
    [ids.condition]: 'אריזות שלמות, ללא נזק נראה לעין',
    [ids.recipientName]: 'בדיקת מקבלת',
    [ids.recipientRole]: 'עובד או נציג מטעם הלקוח',
    [ids.acknowledgment]: 'המקבל/ת אישר/ה את מה שנרשם כאן',
    [ids.followup]: 'אין צורך בפעולה',
  }
  for (const [override, invalidId] of [
    // Without the reference the record cannot be tied to the order it settles.
    [{ [ids.reference]: undefined }, ids.reference],
    [{ [ids.deliveredAt]: undefined }, ids.deliveredAt],
    // Both quantities are required: one of them alone hides the shortage.
    [{ [ids.expected]: undefined }, ids.expected],
    [{ [ids.received]: undefined }, ids.received],
    // A quantity with no declared unit cannot be read at all.
    [{ [ids.unit]: undefined }, ids.unit],
    // Completeness and visible condition have to be stated, never inferred.
    [{ [ids.completeness]: undefined }, ids.completeness],
    [{ [ids.condition]: undefined }, ids.condition],
    // The person who actually received the goods must be identified, and the
    // acknowledgment must say how they acknowledged.
    [{ [ids.recipientName]: undefined }, ids.recipientName],
    [{ [ids.recipientRole]: undefined }, ids.recipientRole],
    [{ [ids.acknowledgment]: undefined }, ids.acknowledgment],
    [{ [ids.followup]: undefined }, ids.followup],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.completeness]: 'del-completeness-partial-damaged' }, ids.completeness],
    [{ [ids.acknowledgment]: 'del-ack-absent' }, ids.acknowledgment],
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
      ids.carrier, ids.exceptionNotes, ids.outstanding, ids.recipientContact,
      ids.acknowledgmentNotes, ids.courierName, ids.courierNotes, ids.evidence,
      ids.signature, ids.notes,
    ]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two independent cases, submitted from two viewports: a
  // complete delivery acknowledged by the receiver, and a short delivery with
  // visible damage and an outstanding quantity.
  const deliveries: Array<Delivery & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      reference: 'DEMO-ORD-4472', sender: 'חברת דוגמה אספקה בע"מ',
      carrier: 'שירותי הובלה דוגמה', destination: 'רחוב דוגמה 12, עיר דוגמה, מחסן אחורי',
      day: 14, hour: 11, item: 'משטחי אריזה, דגם DEMO-88',
      expected: '10', unit: 'משטחים', received: '8', outstanding: '2',
      completeness: partial,
      condition: 'נמצאו פריטים פגומים',
      exceptionNotes: 'התקבלו 8 משטחים מתוך 10; באחד מהם האריזה נקרעה ושתי יחידות מעוכות',
      recipientName: 'בדיקת אחראית מחסן', recipientRole: 'עובד או נציג מטעם הלקוח',
      acknowledgment: 'המקבל/ת אישר/ה בהסתייגות שנרשמה',
      acknowledgmentNotes: 'המקבלת ציינה שהחוסר יבורר מול מחלקת ההזמנות לפני תשלום',
      courierName: 'בדיקת שליח', courierNotes: 'שני משטחים לא נטענו במחסן היוצא',
      followup: 'נפתח בירור מול העסק השולח',
      notes: 'צולמו האריזות הפגומות בטלפון של המחסן',
    },
    {
      viewport: { width: 1280, height: 900 },
      reference: 'DEMO-ORD-4471', sender: 'חברת דוגמה אספקה בע"מ',
      destination: 'רחוב דוגמה 3, עיר דוגמה', day: 12, hour: 15,
      item: 'ארגזי אריזה 40x30, דגם DEMO-12',
      expected: '12', unit: 'ארגזים', received: '12',
      completeness: 'התקבל במלואו וללא פגמים',
      condition: 'אריזות שלמות, ללא נזק נראה לעין',
      recipientName: 'בדיקת נציגת קבלה', recipientRole: 'עובד או נציג מטעם הלקוח',
      acknowledgment: 'המקבל/ת אישר/ה את מה שנרשם כאן',
      followup: 'אין צורך בפעולה',
    },
  ]
  for (const [index, delivery] of deliveries.entries()) {
    const context = await browser.newContext({ viewport: delivery.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.expected}"]`)).toHaveAttribute('aria-invalid', 'true')
      // The validation alert stays on screen and covers the middle of a narrow
      // viewport, including the calendar popover; a reload clears it and
      // returns the respondent to an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    }
    await fillDelivery(respondent, delivery)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('delivery-receipt-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to imply a tax
    // document, a payment or a stock update.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('השמירה מתעדת מסירה בלבד')
    await expect(success).toContainText('אין עדכון מלאי')
    await expect(success).not.toContainText('תעודת משלוח הופקה')
    await expect(success).not.toContainText('התשלום אושר')
    await context.close()
  }

  // A courier-only record: the sender documents the drop, and the schema keeps
  // that visibly different from the recipient accepting the goods.
  const courierRecord = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.reference]: 'DEMO-ORD-4473',
      [ids.item]: 'ארגזי אריזה 40x30, דגם DEMO-12',
      [ids.expected]: 6, [ids.received]: 6,
      [ids.completeness]: 'התקבל במלואו וללא פגמים',
      [ids.condition]: 'לא נבדק במעמד המסירה',
      [ids.recipientName]: 'בדיקת שומר בכניסה',
      [ids.recipientRole]: 'אדם אחר שנכח במקום',
      [ids.acknowledgment]: courierOnly,
      [ids.courierName]: 'בדיקת שליח',
      [ids.courierNotes]: 'המשלוח הושאר בעמדת הקבלה, איש הקשר לא נכח',
      [ids.followup]: 'אין צורך בפעולה',
    },
  })
  expect(courierRecord.ok()).toBe(true)

  const records = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.meta.total).toBe(3)
  expect(new Set(records.data.map(record => record.id)).size).toBe(3)

  // Case one: a complete delivery acknowledged by the receiver.
  const complete = records.data.find(record => record.data[ids.reference] === 'DEMO-ORD-4471')
  // A browser submission stores the number as the digits the respondent typed,
  // so the quantities are compared as numbers rather than as a literal type.
  expect(String(complete.data[ids.expected])).toMatch(/^\d+$/)
  expect(Number(complete.data[ids.expected])).toBe(12)
  expect(Number(complete.data[ids.received])).toBe(12)
  expect(complete.data[ids.completeness]).toBe('התקבל במלואו וללא פגמים')
  expect(complete.data[ids.acknowledgment]).toBe('המקבל/ת אישר/ה את מה שנרשם כאן')
  expect(complete.data[ids.deliveredAt]).toBeTruthy()

  // Case two: the short, damaged delivery. Both quantities survive, the
  // shortage is stored as a number, and the record still says it was partial —
  // it is not upgraded by the follow-up that was recorded next to it.
  const short = records.data.find(record => record.data[ids.reference] === 'DEMO-ORD-4472')
  expect(Number(short.data[ids.expected])).toBe(10)
  expect(Number(short.data[ids.received])).toBe(8)
  expect(Number(short.data[ids.received])).toBeLessThan(Number(short.data[ids.expected]))
  expect(Number(short.data[ids.outstanding])).toBe(2)
  expect(short.data[ids.completeness]).toBe(partial)
  expect(short.data[ids.condition]).toBe('נמצאו פריטים פגומים')
  expect(short.data[ids.exceptionNotes]).toContain('8 משטחים מתוך 10')
  expect(short.data[ids.followup]).toBe('נפתח בירור מול העסק השולח')
  expect(short.data[ids.acknowledgment]).toBe('המקבל/ת אישר/ה בהסתייגות שנרשמה')
  // Nothing the template stores is a computed difference, an order status or a
  // document: the form records, it does not settle. (The platform's own
  // submission `status` key is not a template answer and is excluded.)
  const answered = Object.keys(short.data).filter(key => key.startsWith('del-'))
  expect(answered.filter(key => /status|invoice|delivery_note|paid|stock|diff/i.test(key))).toHaveLength(0)
  expect(answered).toContain(ids.expected)
  expect(answered).toContain(ids.received)

  // The exit criterion, on stored data: the courier's own record is not the
  // recipient accepting the goods, and it says so in its own field.
  const courier = records.data.find(record => record.data[ids.reference] === 'DEMO-ORD-4473')
  expect(courier.data[ids.acknowledgment]).toBe(courierOnly)
  expect(courier.data[ids.courierNotes]).toContain('לא נכח')
  expect(courier.data[ids.acknowledgment]).not.toBe(complete.data[ids.acknowledgment])
  expect(courier.data[ids.condition]).toBe('לא נבדק במעמד המסירה')
  expect(courier.data[ids.signature] ?? null).toBeNull()

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [
    'DEMO-ORD-4471', 'DEMO-ORD-4472', 'DEMO-ORD-4473', partial, courierOnly,
    'נמצאו פריטים פגומים', '8 משטחים מתוך 10',
  ]) {
    expect(csv).toContain(text)
  }
  // The short delivery exports as short: the ordered and received quantities
  // are two distinct columns, and the record still reads as partial.
  const shortLine = csv.split('\n').find(line => line.includes('DEMO-ORD-4472'))
  expect(shortLine).toBeTruthy()
  expect(shortLine).toContain(partial)
  expect(shortLine).not.toContain('התקבל במלואו וללא פגמים')
  // No exported column claims a settled status, a document or a payment.
  const header = csv.split('\n')[0]
  expect(header).not.toMatch(/תעודת משלוח|חשבונית|סטטוס הזמנה|שולם/)
  await test.info().attach('delivery-receipt-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains delivery receipt intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`delivery-receipt-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מנהל משלוחים')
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
