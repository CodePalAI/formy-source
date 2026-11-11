import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'cash-register-reconciliation-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'cr-intro',
  store: 'cr-store',
  till: 'cr-till',
  shiftReference: 'cr-shift-reference',
  closeDatetime: 'cr-close-datetime',
  cashier: 'cr-cashier',
  currency: 'cr-currency',
  openingFloat: 'cr-opening-float',
  expectedSource: 'cr-expected-source',
  expectedReference: 'cr-expected-reference',
  expectedCash: 'cr-expected-cash',
  cashMovements: 'cr-cash-movements',
  movementReference: 'cr-movement-reference',
  countedCash: 'cr-counted-cash',
  difference: 'cr-difference',
  differenceNote: 'cr-difference-note',
  differenceStatus: 'cr-difference-status',
  discrepancyExplanation: 'cr-discrepancy-explanation',
  cardTotal: 'cr-card-total',
  otherTotal: 'cr-other-total',
  depositReference: 'cr-deposit-reference',
  reviewStatus: 'cr-review-status',
  reviewer: 'cr-reviewer',
  revision: 'cr-revision',
  revisionReference: 'cr-revision-reference',
  recordNote: 'cr-record-note',
  recordAck: 'cr-record-ack',
}
const shekel = 'שקל חדש'
const sourceZ = 'דוח סגירה של הקופה הרושמת'
const sourceEstimated = 'לא היה דוח, הסכום הצפוי הוערך'
const movementNone = 'לא היו תנועות מזומן מעבר למכירות'
const movementPettyCash = 'הוצאה קטנה ששולמה מהקופה'
const movementSafe = 'העברת מזומן לכספת'
const diffNone = 'אין הפרש, הספירה תואמת לצפוי'
const diffShortUnknown = 'חוסר בקופה, הסיבה אינה ידועה'
const diffShortKnown = 'חוסר בקופה, הסיבה ידועה ומפורטת'
const reviewPending = 'טרם נבדק על ידי מורשה'
const reviewApproved = 'נבדק ואושר, ללא הפרש'
const reviewOpen = 'נבדק, ההפרש נשאר פתוח לבירור'
const revisionFirst = 'רשומה ראשונה למשמרת הזו'
const revisionCorrecting = 'רשומה מתקנת, מחליפה ספירה קודמת'
const submit = 'שמירת סגירת הקופה'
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
// so a multi-line discrepancy explanation stays part of its own row.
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

// The close moment is a popover calendar in dateTime mode, not a typed input.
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

type Closeout = {
  store: string, till: string, shiftReference: string, closeDay: number,
  cashier: string, currency: string, openingFloat: string,
  expectedSource: string, expectedCash: string, countedCash: string,
  difference: string,
  movements: string[], differenceStatus: string, reviewStatus: string,
  revision: string,
  expectedReference?: string, movementReference?: string,
  discrepancyExplanation?: string, cardTotal?: string, otherTotal?: string,
  depositReference?: string, reviewer?: string, revisionReference?: string,
}

async function fillCloseout(page: Page, record: Closeout) {
  await ready(page)
  await page.locator(`input[id="${ids.store}"]`).fill(record.store)
  await page.locator(`input[id="${ids.till}"]`).fill(record.till)
  await page.locator(`input[id="${ids.shiftReference}"]`).fill(record.shiftReference)
  await page.locator(`input[id="${ids.cashier}"]`).fill(record.cashier)
  await page.locator(`input[id="${ids.openingFloat}"]`).fill(record.openingFloat)
  await page.locator(`input[id="${ids.expectedCash}"]`).fill(record.expectedCash)
  await page.locator(`input[id="${ids.countedCash}"]`).fill(record.countedCash)
  await page.locator(`input[id="${ids.difference}"]`).fill(record.difference)
  if (record.expectedReference) await page.locator(`input[id="${ids.expectedReference}"]`).fill(record.expectedReference)
  if (record.movementReference) await page.locator(`textarea[id="${ids.movementReference}"]`).fill(record.movementReference)
  if (record.discrepancyExplanation) await page.locator(`textarea[id="${ids.discrepancyExplanation}"]`).fill(record.discrepancyExplanation)
  if (record.cardTotal) await page.locator(`input[id="${ids.cardTotal}"]`).fill(record.cardTotal)
  if (record.otherTotal) await page.locator(`input[id="${ids.otherTotal}"]`).fill(record.otherTotal)
  if (record.depositReference) await page.locator(`input[id="${ids.depositReference}"]`).fill(record.depositReference)
  if (record.reviewer) await page.locator(`input[id="${ids.reviewer}"]`).fill(record.reviewer)
  if (record.revisionReference) await page.locator(`input[id="${ids.revisionReference}"]`).fill(record.revisionReference)
  await pickDate(page, ids.closeDatetime, record.closeDay)
  await chooseMany(page, ids.cashMovements, record.movements)
  await choose(page, ids.currency, record.currency)
  await choose(page, ids.expectedSource, record.expectedSource)
  await choose(page, ids.differenceStatus, record.differenceStatus)
  await choose(page, ids.reviewStatus, record.reviewStatus)
  await choose(page, ids.revision, record.revision)
  await page.locator(`input[type="checkbox"][id="${ids.recordAck}"]`).check()
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(27)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(27)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.store, ids.till, ids.shiftReference, ids.closeDatetime, ids.cashier,
    ids.currency, ids.openingFloat, ids.expectedSource, ids.expectedCash,
    ids.cashMovements, ids.countedCash, ids.difference, ids.differenceStatus,
    ids.reviewStatus,
    ids.revision, ids.recordAck,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The three amounts survive the publish path as plain entered numbers, so
  // every one of them is stored and exported. The platform's computed-field
  // engine is gated behind the default-off FORMY_COMPUTED_FIELDS flag, which
  // renders a live value but persists nothing, so the template makes no
  // arithmetic claim at all.
  for (const id of [ids.openingFloat, ids.expectedCash, ids.countedCash, ids.difference]) {
    expect(byId[id]).toMatchObject({ type: 'number', required: true })
    expect(byId[id].formula).toBeUndefined()
  }
  expect(form.properties.filter(field => field.type === 'computed')).toHaveLength(0)
  // Card and other totals are observations and stay optional.
  for (const id of [ids.cardTotal, ids.otherTotal]) {
    expect(byId[id]).toMatchObject({ type: 'number', required: false })
  }
  expect(byId[ids.differenceStatus].select.options.map(option => option.name)).toEqual([
    diffNone,
    'עודף בקופה, הסיבה ידועה ומפורטת',
    'עודף בקופה, הסיבה אינה ידועה',
    diffShortKnown,
    diffShortUnknown,
  ])
  expect(byId[ids.reviewStatus].select.options.map(option => option.name)[0]).toBe(reviewPending)
  expect(byId[ids.cashMovements]).toMatchObject({ type: 'multi_select', required: true })
  expect(byId[ids.cashMovements].multi_select.options.map(option => option.name)[0]).toBe(movementNone)
  expect(byId[ids.closeDatetime]).toMatchObject({ type: 'date', required: true, with_time: true })
  expect(byId[ids.recordAck]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.recordAck].value).toBeUndefined()
  expect(byId[ids.intro].content).toContain('אין להזין כאן מספרי כרטיס אשראי')
  expect(byId[ids.differenceNote].content).toContain('הפרש שאינו אפס אינו הופך לאיזון')
  // Nothing in the published form can hold a card number, an account number or
  // a credential, and no payment or signature field exists either.
  expect(form.properties.filter(field => /card_?number|iban|account|password|cvv|payment|price|invoice/i.test(field.id))).toHaveLength(0)
  expect(form.properties.filter(field => field.type === 'signature')).toHaveLength(0)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a balanced till closed on a phone and a documented shortfall that stays under review, exported with the entered difference beside the two amounts it came from', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(16)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain(diffShortUnknown)
  expect(html).toContain(sourceEstimated)
  expect(html).toContain('application/ld+json')
  // The public page never sells a register import, a bank reconciliation, a
  // receipt or a guaranteed balance. Each denial is stated in words, so it is
  // asserted positively and only the affirmative claim is forbidden.
  expect(html).toContain('אינו מתחבר לקופה רושמת')
  expect(html).toContain('אין ייבוא מקופה רושמת')
  expect(html).not.toContain('מתחבר אוטומטית לקופה הרושמת')
  expect(html).not.toContain('הספרים מאוזנים ומאושרים')
  // The page denies receipt issuing in words ("אינו מפיק קבלה או דוח מס"), so a
  // lookbehind exempts the negated form and bans only the affirmative claim.
  expect(html).toContain('אינו מפיק קבלה או דוח מס')
  expect(html).not.toMatch(/(?<!אינו |אינה |ללא )מפיק קבלה/)
  expect(html).not.toContain('דוח מס מוכן')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/סגירת קופה/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillCloseout(page, {
    store: 'חנות דוגמה, רחוב הדקל', till: 'קופה ראשית',
    shiftReference: '12-10-2026 בוקר', closeDay: 12,
    cashier: 'נועה דוגמה', currency: shekel, openingFloat: '300',
    expectedSource: sourceZ, expectedReference: 'דוח Z מספר 418',
    expectedCash: '2450', countedCash: '2450', difference: '0',
    movements: [movementNone],
    differenceStatus: diffNone, reviewStatus: reviewApproved,
    revision: revisionFirst,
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
  // The editor route compiles on first request in the dev server, so the
  // redirect after login can outlast the 5s default expect timeout.
  await expect(page).toHaveURL(new RegExp(`/forms/create\\?.*template=${slug}`), { timeout: 60_000 })
  await expect(page.getByTestId('save-form-button')).toBeVisible({ timeout: 60_000 })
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
    [ids.store]: 'חנות דוגמה, רחוב הדקל', [ids.till]: 'קופה ראשית',
    [ids.shiftReference]: '12-10-2026 בוקר', [ids.closeDatetime]: '2026-10-12',
    [ids.cashier]: 'נועה דוגמה', [ids.currency]: shekel,
    [ids.openingFloat]: 300, [ids.expectedSource]: sourceZ,
    [ids.expectedCash]: 2450, [ids.cashMovements]: [movementNone],
    [ids.countedCash]: 2450, [ids.difference]: 0, [ids.differenceStatus]: diffNone,
    [ids.reviewStatus]: reviewApproved, [ids.revision]: revisionFirst,
    [ids.recordAck]: true,
  }
  for (const [override, invalidId] of [
    [{ [ids.store]: undefined }, ids.store],
    [{ [ids.till]: undefined }, ids.till],
    [{ [ids.shiftReference]: undefined }, ids.shiftReference],
    [{ [ids.closeDatetime]: undefined }, ids.closeDatetime],
    [{ [ids.cashier]: undefined }, ids.cashier],
    // The currency is never assumed from a locale.
    [{ [ids.currency]: undefined }, ids.currency],
    // An opening float of zero must be typed; silence is not zero.
    [{ [ids.openingFloat]: undefined }, ids.openingFloat],
    [{ [ids.expectedSource]: undefined }, ids.expectedSource],
    [{ [ids.expectedCash]: undefined }, ids.expectedCash],
    [{ [ids.cashMovements]: undefined }, ids.cashMovements],
    [{ [ids.countedCash]: undefined }, ids.countedCash],
    // A zero difference must be typed: an empty difference is not "balanced".
    [{ [ids.difference]: undefined }, ids.difference],
    // A difference status is always an explicit statement, never inferred from
    // the amounts, so an unanswered one is refused rather than read as zero.
    [{ [ids.differenceStatus]: undefined }, ids.differenceStatus],
    [{ [ids.reviewStatus]: undefined }, ids.reviewStatus],
    [{ [ids.revision]: undefined }, ids.revision],
    [{ [ids.recordAck]: undefined }, ids.recordAck],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new status.
    [{ [ids.differenceStatus]: 'cr-difference-status-5' }, ids.differenceStatus],
    [{ [ids.reviewStatus]: 'cr-review-status-1' }, ids.reviewStatus],
    [{ [ids.cashMovements]: ['cr-cash-movements-1'] }, ids.cashMovements],
    // A status outside the five defined answers is refused too.
    [{ [ids.differenceStatus]: 'כמעט מאוזן' }, ids.differenceStatus],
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
    expect([...new Set(failed.map(key => key.split('.')[0]))]).toEqual([invalidId])
    // The deliberately optional fields never become collateral blockers: a
    // balanced till with no explanation and no card total is complete.
    for (const optional of [
      ids.expectedReference, ids.movementReference, ids.discrepancyExplanation,
      ids.cardTotal, ids.otherTotal, ids.depositReference, ids.reviewer,
      ids.revisionReference,
    ]) expect(failed).not.toContain(optional)
  }

  const closeouts = [
    {
      viewport: { width: 390, height: 844 },
      store: 'חנות דוגמה, רחוב הדקל', till: 'קופה ראשית',
      shiftReference: '12-10-2026 בוקר', closeDay: 12,
      cashier: 'נועה דוגמה', currency: shekel, openingFloat: '300',
      expectedSource: sourceZ, expectedReference: 'דוח Z מספר 418',
      expectedCash: '2450', countedCash: '2450', difference: '0',
      // The balanced till: the float is documented and nothing left the drawer.
      movements: [movementNone], differenceStatus: diffNone,
      reviewStatus: reviewApproved, reviewer: 'אורי דוגמה',
      revision: revisionFirst, cardTotal: '1830',
    },
    {
      viewport: { width: 1280, height: 900 },
      store: 'חנות דוגמה, רחוב הדקל', till: 'קופה 2',
      shiftReference: '12-10-2026 ערב', closeDay: 18,
      cashier: 'עומר דוגמה', currency: shekel, openingFloat: '300',
      expectedSource: sourceZ, expectedReference: 'דוח Z מספר 421',
      expectedCash: '2450', countedCash: '2370', difference: '-80',
      // The shortfall: a petty-cash payout has no voucher, so the difference
      // cannot be explained and the record stays under review.
      movements: [movementPettyCash, movementSafe],
      movementReference: 'העברה לכספת שובר 55, להוצאה הקטנה לא נמצא שובר',
      differenceStatus: diffShortUnknown,
      discrepancyExplanation: 'הוצאה של 80 שולמה מהקופה במהלך המשמרת ולא נמצא לה שובר תואם',
      reviewStatus: reviewOpen, revision: revisionFirst,
      otherTotal: '240', depositReference: 'שובר הפקדה 3391',
    },
  ]
  for (const [index, record] of closeouts.entries()) {
    const context = await browser.newContext({ viewport: record.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // The credential warning and the "a difference is not balance" notice are
    // both on screen before anything is typed, on the phone as well as the desk.
    await expect(respondent.locator('.open-complete-form')).toContainText('אין להזין כאן מספרי כרטיס אשראי')
    await expect(respondent.locator('.open-complete-form')).toContainText('הפרש שאינו אפס אינו הופך לאיזון')
    await expect(respondent.locator(`input[id="${ids.store}"]`)).toHaveValue('')
    await expect(respondent.locator(`input[type="checkbox"][id="${ids.recordAck}"]`)).not.toBeChecked()
    // The difference arrives empty rather than pre-filled with a zero, so an
    // untouched form never looks like a balanced till.
    const difference = respondent.locator(`input[id="${ids.difference}"]`)
    await expect(difference).toHaveValue('')
    await expect(difference).toBeEditable()
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.store}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.expectedCash}"]`)).toHaveAttribute('aria-invalid', 'true')
      // A reload clears the alert and returns an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.store}"]`)).toHaveValue('')
    }
    await fillCloseout(respondent, record)
    // The difference on screen is exactly what was typed, and it equals the
    // subtraction of the two amounts entered on this viewport.
    await expect(difference).toHaveValue(record.difference)
    expect(Number(record.countedCash) - Number(record.expectedCash)).toBe(Number(record.difference))
    if (!index) {
      // The balanced till really did leave the explanation fields empty.
      await expect(respondent.locator(`textarea[id="${ids.discrepancyExplanation}"]`)).toHaveValue('')
      await expect(respondent.locator(`input[id="${ids.depositReference}"]`)).toHaveValue('')
    }
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('cash-register-reconciliation-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen says what was recorded and refuses to claim balanced
    // books, a receipt, a bank reconciliation or a payroll deduction.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('נשמרה רשומת סגירה אחת')
    await expect(success).toContainText('רשומה עם הפרש פתוח נשמרת כהפרש פתוח ואינה מוצגת כמאוזנת')
    await expect(success).toContainText('אינו מפיק קבלה או דוח מס')
    await expect(success).toContainText('אינו מבצע ניכוי משכר')
    await expect(success).not.toContainText('הקופה מאוזנת ומאושרת')
    await expect(success).not.toContainText('ההפרש נסגר אוטומטית')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  const balanced = stored.data.find(record => record.data[ids.till] === 'קופה ראשית')
  const shortfall = stored.data.find(record => record.data[ids.till] === 'קופה 2')
  expect(balanced).toBeTruthy()
  expect(shortfall).toBeTruthy()

  // Case one: the balanced till. The stored difference is the number that was
  // typed, and it agrees with the two amounts stored beside it.
  expect(Number(balanced.data[ids.difference])).toBe(0)
  expect(Number(balanced.data[ids.countedCash]) - Number(balanced.data[ids.expectedCash])).toBe(0)
  expect(balanced.data[ids.differenceStatus]).toBe(diffNone)
  expect(balanced.data[ids.reviewStatus]).toBe(reviewApproved)
  expect(balanced.data[ids.currency]).toBe(shekel)
  expect(Number(balanced.data[ids.openingFloat])).toBe(300)
  expect(balanced.data[ids.expectedSource]).toBe(sourceZ)
  expect(balanced.data[ids.cashMovements]).toEqual([movementNone])
  expect(balanced.data[ids.discrepancyExplanation] ?? null).toBeNull()
  expect(balanced.data[ids.depositReference] ?? null).toBeNull()
  // The card total was recorded and still did not enter the difference.
  expect(Number(balanced.data[ids.cardTotal])).toBe(1830)

  // Case two: the shortfall. The stored difference is negative, the cause is
  // recorded as unknown, and the review stays open. Nothing about this record
  // reads as balanced.
  expect(Number(shortfall.data[ids.difference])).toBe(-80)
  expect(Number(shortfall.data[ids.difference])).toBeLessThan(0)
  expect(shortfall.data[ids.differenceStatus]).toBe(diffShortUnknown)
  expect(shortfall.data[ids.differenceStatus]).not.toBe(diffNone)
  expect(shortfall.data[ids.differenceStatus]).not.toBe(diffShortKnown)
  expect(shortfall.data[ids.reviewStatus]).toBe(reviewOpen)
  expect(shortfall.data[ids.reviewStatus]).not.toBe(reviewApproved)
  expect(shortfall.data[ids.cashMovements]).toEqual([movementPettyCash, movementSafe])
  expect(shortfall.data[ids.cashMovements]).not.toContain(movementNone)
  expect(shortfall.data[ids.movementReference]).toContain('לא נמצא שובר')
  expect(shortfall.data[ids.discrepancyExplanation]).toContain('שולמה מהקופה')
  expect(shortfall.data[ids.reviewer] ?? null).toBeNull()
  // The other-payments total is stored and, like the card total, is absent from
  // the arithmetic: the difference still equals counted minus expected.
  expect(Number(shortfall.data[ids.otherTotal])).toBe(240)
  expect(Number(shortfall.data[ids.difference]))
    .toBe(Number(shortfall.data[ids.countedCash]) - Number(shortfall.data[ids.expectedCash]))
  // Nothing stored is a card number, an account number or a credential.
  const answered = Object.keys(shortfall.data).filter(key => key.startsWith('cr-'))
  expect(answered.filter(key => /card_?number|iban|account|password|cvv/i.test(key))).toHaveLength(0)
  expect(answered).toContain(ids.difference)
  expect(answered).toContain(ids.differenceStatus)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [shekel, sourceZ, diffNone, diffShortUnknown, reviewOpen, movementNone]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const balancedRow = rows.find(row => row.includes('דוח Z מספר 418'))
  const shortfallRow = rows.find(row => row.includes('דוח Z מספר 421'))
  expect(balancedRow).toBeTruthy()
  expect(shortfallRow).toBeTruthy()
  // Neither record inherits the other's amounts, status, movements or note.
  expect(balancedRow).toContain(diffNone)
  expect(balancedRow).toContain(reviewApproved)
  expect(balancedRow).not.toContain('לא נמצא שובר')
  expect(balancedRow).not.toContain(diffShortUnknown)
  expect(balancedRow).not.toContain('שובר הפקדה 3391')
  expect(shortfallRow).toContain(diffShortUnknown)
  expect(shortfallRow).toContain(reviewOpen)
  expect(shortfallRow).toContain('-80')
  expect(shortfallRow).not.toContain(reviewApproved)
  expect(shortfallRow).not.toContain('דוח Z מספר 418')
  // The export carries the computed difference as its own column beside the two
  // amounts it came from, so a reader can check the subtraction by hand.
  const header = rows[0]
  expect(header).toContain('הפרש בין הספירה לצפוי')
  expect(header).toContain('מזומן צפוי בסגירה')
  expect(header).toContain('מזומן שנספר בפועל')
  expect(header).toContain('מטבע')
  expect(header).toContain('מקור הסכום הצפוי')
  expect(header).toContain('סטטוס בדיקה')
  // No exported column claims a reconciliation, a receipt or a tax report.
  expect(header).not.toMatch(/התאמה בנקאית|קבלה|חשבונית|דוח מס|מספר כרטיס|חשבון בנק/)
  await test.info().attach('cash-register-reconciliation-export.csv', { body: csv, contentType: 'text/csv' })

  // A corrected recount is a new record that points back at the one it
  // replaces, so both counts survive and the change stays visible.
  const correction = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.till]: 'קופה 2', [ids.shiftReference]: '12-10-2026 ערב',
      [ids.countedCash]: 2450, [ids.expectedCash]: 2450, [ids.difference]: 0,
      [ids.differenceStatus]: diffNone, [ids.reviewStatus]: reviewApproved,
      [ids.revision]: revisionCorrecting,
      [ids.revisionReference]: '12-10-2026 ערב, ספירה ראשונה',
      [ids.discrepancyExplanation]: 'בספירה החוזרת נמצאו 80 שנשמטו מתוך מגירת המטבעות',
    },
  })
  expect(correction.ok()).toBe(true)
  const after = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(after.meta.total).toBe(3)
  const corrected = after.data.find(record => record.data[ids.revision] === revisionCorrecting)
  expect(corrected).toBeTruthy()
  expect(corrected.data[ids.revisionReference]).toContain('ספירה ראשונה')
  expect(Number(corrected.data[ids.difference])).toBe(0)
  // The original shortfall was not rewritten by the correction.
  const originalAfter = after.data.find(record => record.id === shortfall.id)
  expect(Number(originalAfter.data[ids.difference])).toBe(-80)
  expect(originalAfter.data[ids.reviewStatus]).toBe(reviewOpen)

  // Nobody printed a report: the expected amount was estimated, and saying so
  // is a real answer rather than a reason to invent a precise-looking number.
  const estimated = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.store]: 'דוכן דוגמה בשוק', [ids.till]: 'קופה ניידת',
      [ids.shiftReference]: '19-10-2026 יום שישי',
      [ids.openingFloat]: 0, [ids.expectedSource]: sourceEstimated,
      [ids.expectedCash]: 1200, [ids.countedCash]: 1145, [ids.difference]: -55,
      [ids.cashMovements]: [movementPettyCash],
      [ids.differenceStatus]: diffShortUnknown, [ids.reviewStatus]: reviewPending,
    },
  })
  expect(estimated.ok()).toBe(true)
  const final = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(final.meta.total).toBe(4)
  const estimatedRecord = final.data.find(record => record.data[ids.till] === 'קופה ניידת').data
  // A zero opening float is stored as the number zero, not as an empty cell.
  expect(Number(estimatedRecord[ids.openingFloat])).toBe(0)
  expect(estimatedRecord[ids.openingFloat] ?? null).not.toBeNull()
  expect(estimatedRecord[ids.expectedSource]).toBe(sourceEstimated)
  // The estimate is still subtracted honestly, and the record stays unreviewed
  // with an unknown cause: at no point is it presented as balanced.
  expect(Number(estimatedRecord[ids.difference])).toBe(-55)
  expect(estimatedRecord[ids.differenceStatus]).toBe(diffShortUnknown)
  expect(estimatedRecord[ids.reviewStatus]).toBe(reviewPending)
  expect(estimatedRecord[ids.differenceStatus]).not.toBe(diffNone)
  expect(estimatedRecord[ids.reviewStatus]).not.toBe(reviewApproved)
})
