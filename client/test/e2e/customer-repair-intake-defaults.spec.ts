import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'customer-repair-intake-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'rp-intro',
  intakeReference: 'rp-intake-reference',
  customerName: 'rp-customer-name',
  customerPhone: 'rp-customer-phone',
  customerEmail: 'rp-customer-email',
  contactPreference: 'rp-contact-preference',
  itemCategory: 'rp-item-category',
  itemModel: 'rp-item-model',
  itemSerial: 'rp-item-serial',
  receivedDate: 'rp-received-date',
  accessories: 'rp-accessories',
  visibleCondition: 'rp-visible-condition',
  conditionNotes: 'rp-condition-notes',
  reportedFault: 'rp-reported-fault',
  reproductionNotes: 'rp-reproduction-notes',
  priorWork: 'rp-prior-work',
  warrantyReference: 'rp-warranty-reference',
  diagnosticScope: 'rp-diagnostic-scope',
  diagnosticFee: 'rp-diagnostic-fee',
  feeAmount: 'rp-fee-amount',
  authorization: 'rp-authorization',
  authorizationNote: 'rp-authorization-note',
  collectionPreference: 'rp-collection-preference',
  notes: 'rp-notes',
  intakeAck: 'rp-intake-ack',
}
const contactPhoneChannel = 'שיחת טלפון'
const contactEmailChannel = 'אימייל'
const categoryPhone = 'טלפון נייד'
const categoryLaptop = 'מחשב נייד או נייח'
const accessoriesNone = 'לא נמסרו אביזרים, הפריט בלבד'
const accessoryCharger = 'מטען'
const accessoryCase = 'נרתיק או כיסוי'
const conditionNone = 'ללא נזק חיצוני נראה לעין'
const conditionCracked = 'סדק או שבר בזכוכית או במסך'
const priorNone = 'לא בוצע טיפול קודם, למיטב ידיעת הלקוח/ה'
const priorSelf = 'בוצע ניסיון תיקון עצמי'
const scopeExternal = 'בדיקה חיצונית בלבד, בלי פתיחת המוצר'
const scopeOpen = 'בדיקה ואבחון כולל פתיחת המוצר'
const scopeExtended = 'בדיקה מורחבת הכוללת פירוק רכיבים'
const feeFree = 'הבדיקה ללא עלות'
const feeFixed = 'עלות בדיקה קבועה שהוצגה ללקוח/ה'
const authApproveScope = 'מאשר/ת בדיקה בהיקף שסומן, ואת עלות הבדיקה שהוצגה'
const authQuoteFirst = 'מבקש/ת הצעת מחיר לפני כל עבודה, כולל הבדיקה עצמה'
const authDeclinePaid = 'אינו/ה מאשר/ת בדיקה בתשלום בשלב זה'
const collectStore = 'איסוף עצמי בחנות'
const collectCall = 'איסוף עצמי בתיאום טלפוני מראש'
const submit = 'שמירת טופס הקבלה'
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
// so a multi-line fault description stays part of the row it belongs to.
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

// The received date is a popover calendar, not a typed input.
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

type Intake = {
  intakeReference: string, customerName: string, customerPhone: string,
  contactPreference: string, itemCategory: string, itemModel: string,
  receivedDay: number, accessories: string[], visibleCondition: string,
  reportedFault: string, priorWork: string, diagnosticScope: string,
  diagnosticFee: string, authorization: string, collectionPreference: string,
  customerEmail?: string, itemSerial?: string, conditionNotes?: string,
  reproductionNotes?: string, warrantyReference?: string, feeAmount?: string,
  notes?: string,
}

async function fillIntake(page: Page, record: Intake) {
  await ready(page)
  await page.locator(`input[id="${ids.intakeReference}"]`).fill(record.intakeReference)
  await page.locator(`input[id="${ids.customerName}"]`).fill(record.customerName)
  await page.locator(`input[id="${ids.customerPhone}"]`).fill(record.customerPhone)
  if (record.customerEmail) await page.locator(`input[id="${ids.customerEmail}"]`).fill(record.customerEmail)
  await page.locator(`input[id="${ids.itemModel}"]`).fill(record.itemModel)
  if (record.itemSerial) await page.locator(`input[id="${ids.itemSerial}"]`).fill(record.itemSerial)
  if (record.conditionNotes) await page.locator(`textarea[id="${ids.conditionNotes}"]`).fill(record.conditionNotes)
  await page.locator(`textarea[id="${ids.reportedFault}"]`).fill(record.reportedFault)
  if (record.reproductionNotes) await page.locator(`textarea[id="${ids.reproductionNotes}"]`).fill(record.reproductionNotes)
  if (record.warrantyReference) await page.locator(`input[id="${ids.warrantyReference}"]`).fill(record.warrantyReference)
  if (record.feeAmount) await page.locator(`input[id="${ids.feeAmount}"]`).fill(record.feeAmount)
  if (record.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(record.notes)
  await pickDate(page, ids.receivedDate, record.receivedDay)
  await chooseMany(page, ids.accessories, record.accessories)
  for (const [id, value] of [
    [ids.contactPreference, record.contactPreference],
    [ids.itemCategory, record.itemCategory],
    [ids.visibleCondition, record.visibleCondition],
    [ids.priorWork, record.priorWork],
    [ids.diagnosticScope, record.diagnosticScope],
    [ids.diagnosticFee, record.diagnosticFee],
    [ids.authorization, record.authorization],
    [ids.collectionPreference, record.collectionPreference],
  ] as Array<[string, string]>) await choose(page, id, value)
  await page.locator(`input[type="checkbox"][id="${ids.intakeAck}"]`).check()
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(25)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(25)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.intakeReference, ids.customerName, ids.customerPhone,
    ids.contactPreference, ids.itemCategory, ids.itemModel, ids.receivedDate,
    ids.accessories, ids.visibleCondition, ids.reportedFault, ids.priorWork,
    ids.diagnosticScope, ids.diagnosticFee, ids.authorization,
    ids.collectionPreference, ids.intakeAck,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The authorization is the only binding decision, and it is bounded to the
  // diagnosis, including an explicit option to decline paid work entirely.
  expect(byId[ids.authorization].select.options.map(option => option.name)).toEqual([
    authApproveScope,
    'מאשר/ת בדיקה ללא עלות בלבד, ורוצה הצעת מחיר לפני כל בדיקה בתשלום',
    authQuoteFirst,
    authDeclinePaid,
  ])
  expect(byId[ids.authorizationNote].content).toContain('אינו אישור לתיקון, אינו הסכמה למחיר תיקון ואינו חיוב')
  // Accessories and pre-existing damage are what make custody provable.
  expect(byId[ids.accessories]).toMatchObject({ type: 'multi_select', required: true })
  expect(byId[ids.accessories].multi_select.options.map(option => option.name)[0]).toBe(accessoriesNone)
  expect(byId[ids.visibleCondition].select.options.map(option => option.name)[0]).toBe(conditionNone)
  expect(byId[ids.itemSerial]).toMatchObject({ type: 'text', required: false })
  expect(byId[ids.feeAmount]).toMatchObject({ type: 'text', required: false })
  expect(byId[ids.receivedDate].type).toBe('date')
  expect(byId[ids.intakeAck]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.intro].type).toBe('nf-text')
  expect(byId[ids.intro].content).toContain('הוא אינו אישור תיקון ואינו הצעת מחיר')
  // No field can collect a password, an unlock code or a data dump.
  expect(form.properties.filter(field =>
    /password|passcode|pin|unlock|credential|secret|dump/i.test(field.id),
  )).toHaveLength(0)
  for (const field of form.properties) {
    expect(field.name).not.toMatch(/סיסמ|קוד נעילה|קוד אבטחה/)
  }
  expect(form.properties.filter(field => field.type === 'signature')).toHaveLength(0)
  expect(form.properties.filter(field => field.type === 'files')).toHaveLength(0)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a damaged device with one accessory and a customer who wants a quote first and declines the extended repair', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(16)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  // SSR escapes "/", so a slash-free portion of the decline option is asserted.
  expect(html).toContain('בדיקה בתשלום בשלב זה')
  expect(html).toContain(accessoriesNone)
  expect(html).toContain('application/ld+json')
  // The public page never sells an automatic estimate, a guaranteed repair,
  // warranty entitlement or data safety. (SSR escapes "/", so the asserted
  // substrings are slash-free on purpose.)
  // The page states these denials in words, so each is asserted positively and
  // only the affirmative claim is forbidden, rather than the bare phrase.
  expect(html).toContain('אין הצעת מחיר אוטומטית')
  expect(html).not.toMatch(/(?<!אין |ללא |אינו מפיק )הצעת מחיר אוטומטית/)
  expect(html).not.toContain('התיקון מאושר אוטומטית')
  expect(html).not.toContain('מובטחת שמירת המידע')
  expect(html).not.toContain('אחריות היצרן מאושרת')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/קבלת מוצר לתיקון/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillIntake(page, {
    intakeReference: '2026-0142', customerName: 'רונית דוגמה',
    customerPhone: '0501234567', contactPreference: contactPhoneChannel,
    itemCategory: categoryPhone, itemModel: 'יצרן דוגמה, דגם X12',
    receivedDay: 12, accessories: [accessoryCharger],
    visibleCondition: conditionCracked,
    reportedFault: 'המכשיר נכבה מעצמו אחרי כעשר דקות שימוש',
    priorWork: priorNone, diagnosticScope: scopeOpen, diagnosticFee: feeFixed,
    authorization: authApproveScope, collectionPreference: collectStore,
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
    [ids.intakeReference]: '2026-0142', [ids.customerName]: 'רונית דוגמה',
    [ids.customerPhone]: '+972501234567',
    [ids.contactPreference]: contactPhoneChannel,
    [ids.itemCategory]: categoryPhone, [ids.itemModel]: 'יצרן דוגמה, דגם X12',
    [ids.receivedDate]: '2026-10-12', [ids.accessories]: [accessoryCharger],
    [ids.visibleCondition]: conditionCracked,
    [ids.reportedFault]: 'המכשיר נכבה מעצמו אחרי כעשר דקות שימוש',
    [ids.priorWork]: priorNone, [ids.diagnosticScope]: scopeOpen,
    [ids.diagnosticFee]: feeFixed, [ids.authorization]: authApproveScope,
    [ids.collectionPreference]: collectStore, [ids.intakeAck]: true,
  }
  for (const [override, invalidId] of [
    [{ [ids.intakeReference]: undefined }, ids.intakeReference],
    [{ [ids.customerName]: undefined }, ids.customerName],
    [{ [ids.customerPhone]: undefined }, ids.customerPhone],
    [{ [ids.contactPreference]: undefined }, ids.contactPreference],
    [{ [ids.itemCategory]: undefined }, ids.itemCategory],
    [{ [ids.itemModel]: undefined }, ids.itemModel],
    [{ [ids.receivedDate]: undefined }, ids.receivedDate],
    // Custody proof: what came in with the item is never left implicit.
    [{ [ids.accessories]: undefined }, ids.accessories],
    // Pre-existing damage is recorded before anything is opened.
    [{ [ids.visibleCondition]: undefined }, ids.visibleCondition],
    [{ [ids.reportedFault]: undefined }, ids.reportedFault],
    [{ [ids.priorWork]: undefined }, ids.priorWork],
    // The scope, the stated fee and the customer's decision about them are
    // three separate required answers, so consent can never be inferred.
    [{ [ids.diagnosticScope]: undefined }, ids.diagnosticScope],
    [{ [ids.diagnosticFee]: undefined }, ids.diagnosticFee],
    [{ [ids.authorization]: undefined }, ids.authorization],
    [{ [ids.collectionPreference]: undefined }, ids.collectionPreference],
    [{ [ids.intakeAck]: undefined }, ids.intakeAck],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.authorization]: 'rp-authorization-4' }, ids.authorization],
    [{ [ids.diagnosticScope]: 'rp-diagnostic-scope-1' }, ids.diagnosticScope],
    [{ [ids.visibleCondition]: 'rp-visible-condition-3' }, ids.visibleCondition],
    [{ [ids.accessories]: ['rp-accessories-2'] }, ids.accessories],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    // A rejected member of a multi_select is reported per index ("<id>.0"), so
    // the key is matched against the field it belongs to.
    const failed = Object.keys(errors)
    expect(failed.length).toBeGreaterThan(0)
    // Only the field under test fails, so no case passes for the wrong reason.
    expect([...new Set(failed.map(k => k.split('.')[0]))]).toEqual([invalidId])
    // The deliberately optional fields never become collateral blockers: an
    // intake with no serial, no warranty reference and no stated amount is
    // still a complete record.
    for (const optional of [
      ids.customerEmail, ids.itemSerial, ids.conditionNotes,
      ids.reproductionNotes, ids.warrantyReference, ids.feeAmount, ids.notes,
    ]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two synthetic cases, submitted from two viewports: a device
  // received with visible damage and one accessory, and a customer who wants a
  // quote before any paid work and declines the extended, dismantling scope.
  const intakes: Array<Intake & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      intakeReference: '2026-0142', customerName: 'רונית דוגמה',
      customerPhone: '0501234567', customerEmail: 'repair-demo@example.test',
      contactPreference: contactPhoneChannel, itemCategory: categoryPhone,
      itemModel: 'יצרן דוגמה, דגם X12', itemSerial: 'SN-DEMO-88421',
      receivedDay: 12,
      // The damaged-device case: one accessory, damage documented on intake.
      accessories: [accessoryCharger], visibleCondition: conditionCracked,
      conditionNotes: 'סדק בפינה השמאלית התחתונה של המסך, ללא חדירת נוזל נראית',
      reportedFault: 'המכשיר נכבה מעצמו אחרי כעשר דקות שימוש',
      reproductionNotes: 'קורה בעיקר בטעינה, כמעט בכל פעם, אחרי כ-10 דקות',
      priorWork: priorNone, warrantyReference: 'חשבונית 10322 מיום 03-2025',
      diagnosticScope: scopeOpen, diagnosticFee: feeFixed,
      feeAmount: '120 ש"ח לבדיקה', authorization: authApproveScope,
      collectionPreference: collectStore,
      notes: 'הפריט נמסר על ידי בן משפחה, ליצור קשר רק עם הלקוחה',
    },
    {
      viewport: { width: 1280, height: 900 },
      intakeReference: '2026-0143', customerName: 'אבי דוגמה',
      customerPhone: '0507654321', contactPreference: contactEmailChannel,
      itemCategory: categoryLaptop, itemModel: 'יצרן דוגמה, דגם L5',
      receivedDay: 18,
      // The quote-first case: nothing was handed over, no paid work approved,
      // and the extended dismantling scope was explicitly refused.
      accessories: [accessoriesNone], visibleCondition: conditionNone,
      reportedFault: 'המאוורר רועש והמחשב מאט אחרי כשעה',
      priorWork: priorSelf, diagnosticScope: scopeExternal,
      diagnosticFee: feeFree, authorization: authQuoteFirst,
      collectionPreference: collectCall,
      notes: 'לא לפרק את המכשיר לפני שיחה, מבקש הצעת מחיר בכתב',
    },
  ]
  for (const [index, record] of intakes.entries()) {
    const context = await browser.newContext({ viewport: record.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // The "intake only" and "no passwords" notices are both on screen before
    // anything is filled in, on the narrow viewport as well as the wide one.
    await expect(respondent.locator('.open-complete-form')).toContainText('הוא אינו אישור תיקון ואינו הצעת מחיר')
    await expect(respondent.locator('.open-complete-form')).toContainText('אין למסור כאן סיסמאות, קודי נעילה או צילומי מסך של קודים')
    await expect(respondent.locator(`input[id="${ids.customerName}"]`)).toHaveValue('')
    await expect(respondent.locator(`input[type="checkbox"][id="${ids.intakeAck}"]`)).not.toBeChecked()
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.intakeReference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.reportedFault}"]`)).toHaveAttribute('aria-invalid', 'true')
      // A reload clears the alert and returns an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.intakeReference}"]`)).toHaveValue('')
    }
    await fillIntake(respondent, record)
    if (index) {
      // The quote-first intake really did leave the fee amount empty.
      await expect(respondent.locator(`input[id="${ids.feeAmount}"]`)).toHaveValue('')
      await expect(respondent.locator(`input[id="${ids.itemSerial}"]`)).toHaveValue('')
    }
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('customer-repair-intake-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to claim an
    // approved repair, a price, a charge, a delivery date or warranty cover.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('נשמרה רשומת קבלה אחת')
    await expect(success).toContainText('לא אושר תיקון')
    await expect(success).toContainText('לא נקבע מחיר תיקון')
    await expect(success).toContainText('לא בוצע חיוב')
    await expect(success).toContainText('לא נקבע מועד מסירה')
    await expect(success).toContainText('לא נבדקה זכאות לאחריות')
    await expect(success).toContainText('אינו מבטיח שמירת מידע במכשיר')
    await expect(success).not.toContainText('התיקון אושר')
    await expect(success).not.toContainText('התשלום התקבל')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  const damaged = stored.data.find(record => record.data[ids.intakeReference] === '2026-0142')
  const quoteFirst = stored.data.find(record => record.data[ids.intakeReference] === '2026-0143')
  expect(damaged).toBeTruthy()
  expect(quoteFirst).toBeTruthy()

  // Case one: the damaged device is identifiable and the single accessory that
  // came with it is stored as a discrete selection, not as prose.
  expect(damaged.data[ids.itemModel]).toContain('דגם X12')
  expect(damaged.data[ids.itemSerial]).toBe('SN-DEMO-88421')
  expect(damaged.data[ids.accessories]).toEqual([accessoryCharger])
  expect(damaged.data[ids.accessories]).not.toContain(accessoriesNone)
  expect(damaged.data[ids.accessories]).not.toContain(accessoryCase)
  expect(damaged.data[ids.visibleCondition]).toBe(conditionCracked)
  expect(damaged.data[ids.visibleCondition]).not.toBe(conditionNone)
  expect(damaged.data[ids.conditionNotes]).toContain('סדק בפינה השמאלית התחתונה')
  expect(damaged.data[ids.authorization]).toBe(authApproveScope)
  expect(damaged.data[ids.diagnosticFee]).toBe(feeFixed)
  expect(damaged.data[ids.feeAmount]).toContain('120')
  expect(damaged.data[ids.customerPhone]).toContain('501234567')

  // Case two: declining paid work is stored as that decision, and nothing in
  // the record implies approval for a repair, a price or a payment.
  expect(quoteFirst.data[ids.authorization]).toBe(authQuoteFirst)
  expect(quoteFirst.data[ids.authorization]).not.toBe(authApproveScope)
  expect(quoteFirst.data[ids.diagnosticScope]).toBe(scopeExternal)
  expect(quoteFirst.data[ids.diagnosticScope]).not.toBe(scopeExtended)
  expect(quoteFirst.data[ids.diagnosticFee]).toBe(feeFree)
  expect(quoteFirst.data[ids.feeAmount] ?? null).toBeNull()
  expect(quoteFirst.data[ids.accessories]).toEqual([accessoriesNone])
  expect(quoteFirst.data[ids.visibleCondition]).toBe(conditionNone)
  expect(quoteFirst.data[ids.priorWork]).toBe(priorSelf)
  expect(quoteFirst.data[ids.warrantyReference] ?? null).toBeNull()
  // Nothing stored is a password, a repair approval, a price or a charge; the
  // platform's own submission `status` key is not an answer.
  const answered = Object.keys(quoteFirst.data).filter(key => key.startsWith('rp-'))
  expect(answered.filter(key => /password|passcode|unlock|secret|payment|charge|invoice|repairprice/i.test(key))).toHaveLength(0)
  expect(answered).toContain(ids.authorization)
  expect(answered).toContain(ids.accessories)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [authApproveScope, authQuoteFirst, accessoriesNone, conditionCracked, feeFree]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const damagedRow = rows.find(row => row.includes('2026-0142'))
  const quoteRow = rows.find(row => row.includes('2026-0143'))
  expect(damagedRow).toBeTruthy()
  expect(quoteRow).toBeTruthy()
  // Neither record inherits the other's accessories, damage, scope or decision.
  expect(damagedRow).toContain(accessoryCharger)
  expect(damagedRow).toContain(conditionCracked)
  expect(damagedRow).toContain(authApproveScope)
  expect(damagedRow).not.toContain(accessoriesNone)
  expect(damagedRow).not.toContain(authQuoteFirst)
  expect(quoteRow).toContain(accessoriesNone)
  expect(quoteRow).toContain(authQuoteFirst)
  expect(quoteRow).toContain(feeFree)
  expect(quoteRow).not.toContain('SN-DEMO-88421')
  expect(quoteRow).not.toContain('120')
  // No exported column claims a repair approval, a repair price or a charge.
  // The acknowledgement column names those words only inside its own denial, so
  // it is asserted positively and the affirmative claims are forbidden
  // specifically rather than by a bare word.
  const header = rows[0]
  expect(header).toContain('אני מאשר/ת שזו רשומת קבלה בלבד ושלא אושר תיקון, מחיר או חיוב')
  expect(header).not.toMatch(/מחיר התיקון|סה"כ לתשלום|התיקון אושר|סטטוס תיקון|זכאות אחריות מאושרת|סיסמת מכשיר|קוד נעילה/)
  expect(header).toContain('היקף הבדיקה שהוצג ללקוח/ה')
  expect(header).toContain('אביזרים שנמסרו יחד עם הפריט')
  await test.info().attach('customer-repair-intake-export.csv', { body: csv, contentType: 'text/csv' })
  // A third intake that declines paid diagnosis outright is accepted as-is, so
  // a customer who says no is not forced into a paid check to be recorded.
  const declined = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.intakeReference]: '2026-0144',
      [ids.customerName]: 'דנה דוגמה',
      [ids.accessories]: [accessoriesNone],
      [ids.visibleCondition]: conditionNone,
      [ids.diagnosticScope]: scopeExternal,
      [ids.diagnosticFee]: 'עלות בדיקה שתיקבע לאחר בדיקה ראשונית ותימסר לאישור',
      [ids.authorization]: authDeclinePaid,
    },
  })
  expect(declined.ok()).toBe(true)
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains repair intake intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`repair-intake-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת קבלת מוצר לתיקון')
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
