import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'production-batch-log-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  reference: 'batch-run-reference',
  productionDate: 'batch-production-date',
  product: 'batch-product',
  revision: 'batch-revision',
  outputLot: 'batch-output-lot',
  inputLots: 'batch-input-lots',
  line: 'batch-line',
  operator: 'batch-operator',
  shift: 'batch-shift',
  startTime: 'batch-start-time',
  endTime: 'batch-end-time',
  runStatus: 'batch-run-status',
  unit: 'batch-unit',
  countStatus: 'batch-count-status',
  planned: 'batch-planned-quantity',
  good: 'batch-good-quantity',
  reject: 'batch-reject-quantity',
  interruptions: 'batch-interruptions',
  reviewStatus: 'batch-review-status',
  correctionOf: 'batch-correction-of',
  evidence: 'batch-evidence',
  notes: 'batch-notes',
}
const submit = 'שמירת רשומת ההרצה'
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

// The date fields are popover calendars, not typed inputs, so a respondent has
// to go through the picker. The run window fields also carry a time picker.
async function pickDate(page: Page, id: string, day: number, hour?: number) {
  const trigger = page.locator(`button[id="${id}"]`)
  const dayShown = new RegExp(`\\b0?${day}\\b`)
  // The day cell toggles, and in dateTime mode the calendar re-renders around
  // the time picker, so the date has to be confirmed on the trigger before the
  // hour is touched: setting the time mid-update drops the date entirely.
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
    await expect(trigger).toContainText(dayShown, { timeout: 3_000 })
  }).toPass({ timeout: 45_000 }).catch(async (error) => {
    throw new Error(`pickDate(${id}, day ${day}) failed at ${page.url()}, trigger "${await trigger.innerText().catch(() => '?')}"\n${error.message}`)
  })
  if (hour !== undefined) {
    const selects = page.locator(`[id="${await trigger.getAttribute('aria-controls')}"] .vc-time-picker select`)
    await selects.first().selectOption(String(hour))
    await selects.nth(1).selectOption('0')
    await expect(trigger).toContainText(`${String(hour).padStart(2, '0')}:00`)
    await expect(trigger).toContainText(dayShown)
  }
  await page.keyboard.press('Escape')
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
}

type Run = {
  reference: string, product: string, outputLot: string, line: string,
  runStatus: string, unit: string, countStatus: string, reviewStatus: string,
  inputLots?: string, revision?: string, endHour?: number,
  good?: string, reject?: string, planned?: string, interruptions?: string,
}

async function fillRun(page: Page, run: Run) {
  await ready(page)
  await page.locator(`input[id="${ids.reference}"]`).fill(run.reference)
  await pickDate(page, ids.productionDate, 15)
  await page.locator(`input[id="${ids.product}"]`).fill(run.product)
  if (run.revision) await page.locator(`input[id="${ids.revision}"]`).fill(run.revision)
  await page.locator(`input[id="${ids.outputLot}"]`).fill(run.outputLot)
  if (run.inputLots) await page.locator(`textarea[id="${ids.inputLots}"]`).fill(run.inputLots)
  await page.locator(`input[id="${ids.line}"]`).fill(run.line)
  await page.locator(`input[id="${ids.operator}"]`).fill('בדיקת מפעיל קו')
  await pickDate(page, ids.startTime, 15, 8)
  // Left empty on purpose when the run never finished.
  if (run.endHour !== undefined) await pickDate(page, ids.endTime, 15, run.endHour)
  for (const [id, value] of [[ids.planned, run.planned], [ids.good, run.good], [ids.reject, run.reject]] as const) {
    if (value !== undefined) await page.locator(`input[id="${id}"]`).fill(value)
  }
  if (run.interruptions) await page.locator(`textarea[id="${ids.interruptions}"]`).fill(run.interruptions)
  for (const label of [run.runStatus, run.unit, run.countStatus, run.reviewStatus]) {
    await page.getByText(label, { exact: true }).click()
  }
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(22)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(22)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.reference, ids.productionDate, ids.product, ids.outputLot, ids.line,
    ids.operator, ids.startTime, ids.runStatus, ids.unit, ids.countStatus,
    ids.reviewStatus,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion: consumed lots and the produced lot are two fields.
  expect(byId[ids.outputLot].type).toBe('text')
  expect(byId[ids.inputLots].type).toBe('text')
  expect(byId[ids.outputLot].id).not.toBe(byId[ids.inputLots].id)
  // Quantities are optional numbers; the count status carries the meaning of an
  // empty one, and the unit is what makes any of them interpretable.
  for (const id of [ids.planned, ids.good, ids.reject]) {
    expect(byId[id].type).toBe('number')
    expect(byId[id].required).toBe(false)
  }
  expect(byId[ids.countStatus].select.options.map(option => option.name))
    .toEqual(['נספרה במלואה', 'ספירה חלקית בלבד', 'טרם נספרה'])
  expect(byId[ids.unit].required).toBe(true)
  // An unfinished run stays unfinished.
  expect(byId[ids.endTime].required).toBe(false)
  expect(byId[ids.startTime].with_time).toBe(true)
  expect(byId[ids.endTime].with_time).toBe(true)
  expect(byId[ids.runStatus].select.options.map(option => option.name))
    .toEqual(['הסתיימה', 'ממתינה להמשך במשמרת הבאה', 'נעצרה לפני סיום'])
  // The review status talks about the record, never about the product.
  expect(byId[ids.reviewStatus].select.options.map(option => option.name))
    .toEqual(['טרם נבדק על ידי אחראי', 'הרישום נבדק על ידי אחראי משמרת', 'הרישום נבדק ונדרשת השלמה'])
  // No signature keeps the free path intact; the one upload stays optional.
  expect(form.properties.some(field => field.type === 'signature')).toBe(false)
  expect(form.properties.filter(field => field.type === 'files').map(field => field.required)).toEqual([false])
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a completed batch with rejects and a stopped run with real export', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(11)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('אסמכתת אצוות התוצר')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/הרצת ייצור|אצווה/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillRun(page, {
    reference: 'WO-DEMO-000', product: 'בדיקת תצוגה מקדימה',
    outputLot: 'LOT-OUT-DEMO-000', line: 'עמדת בדיקה',
    endHour: 12, runStatus: 'הסתיימה', unit: 'יחידות',
    countStatus: 'נספרה במלואה', reviewStatus: 'טרם נבדק על ידי אחראי',
    good: '10',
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
    [ids.reference]: 'WO-DEMO-900', [ids.productionDate]: '2026-09-15',
    [ids.product]: 'פריט לבדיקה', [ids.outputLot]: 'LOT-OUT-DEMO-900',
    [ids.line]: 'מכונה 1', [ids.operator]: 'בדיקת מפעיל',
    [ids.startTime]: '2026-09-15 08:00:00', [ids.runStatus]: 'הסתיימה',
    [ids.unit]: 'יחידות', [ids.countStatus]: 'נספרה במלואה',
    [ids.reviewStatus]: 'טרם נבדק על ידי אחראי',
  }
  for (const [override, invalidId] of [
    // A quantity without its unit cannot be read, so the unit is not droppable.
    [{ [ids.unit]: undefined }, ids.unit],
    // An empty quantity must never be silently read as a counted zero.
    [{ [ids.countStatus]: undefined }, ids.countStatus],
    [{ [ids.outputLot]: undefined }, ids.outputLot],
    [{ [ids.startTime]: undefined }, ids.startTime],
    [{ [ids.runStatus]: undefined }, ids.runStatus],
    [{ [ids.reviewStatus]: undefined }, ids.reviewStatus],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.countStatus]: 'batch-count-full' }, ids.countStatus],
    [{ [ids.runStatus]: 'batch-run-finished' }, ids.runStatus],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    expect(errors).toHaveProperty(invalidId)
    // The deliberately optional fields never become collateral blockers.
    for (const optional of [ids.endTime, ids.good, ids.reject, ids.planned, ids.inputLots, ids.evidence, ids.notes, ids.correctionOf]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two independent cases, submitted from two viewports: a batch
  // that finished with partial rejects, and a run that was stopped mid-way and
  // whose output has not been counted at all.
  const runs: Array<Run & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      reference: 'WO-DEMO-3120', product: 'תבנית פלסטיק DEMO-14', revision: 'REV-C',
      outputLot: 'LOT-OUT-DEMO-771',
      inputLots: 'LOT-IN-DEMO-4402 גרנולט, LOT-IN-DEMO-4407 צבען',
      line: 'מכונת הזרקה 2', endHour: 13,
      runStatus: 'הסתיימה', unit: 'יחידות', countStatus: 'נספרה במלואה',
      planned: '500', good: '480', reject: '24',
      interruptions: 'עצירה קצרה להחלפת גליל צבען',
      reviewStatus: 'הרישום נבדק על ידי אחראי משמרת',
    },
    {
      viewport: { width: 1280, height: 900 },
      reference: 'WO-DEMO-3121', product: 'תבנית פלסטיק DEMO-14', revision: 'REV-C',
      outputLot: 'LOT-OUT-DEMO-772', line: 'מכונת הזרקה 2',
      runStatus: 'נעצרה לפני סיום', unit: 'יחידות', countStatus: 'טרם נספרה',
      interruptions: 'תקלת הזנה, ההרצה נעצרה והתוצר לא נספר',
      reviewStatus: 'טרם נבדק על ידי אחראי',
    },
  ]
  for (const [index, run] of runs.entries()) {
    const context = await browser.newContext({ viewport: run.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.outputLot}"]`)).toHaveAttribute('aria-invalid', 'true')
    }
    await fillRun(respondent, run)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('batch-log-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to imply that the
    // stock moved or that the product was released.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('הכמויות הן ספירת המפעיל ולא יתרת מלאי')
    await expect(success).toContainText('שחרור המוצר')
    await expect(success).not.toContainText('המלאי עודכן')
    await context.close()
  }

  // The correction of the stopped run: the count happened the next day, and it
  // is a new record that leaves the original exactly as it was submitted.
  const correction = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.reference]: 'WO-DEMO-3121',
      [ids.productionDate]: '2026-09-15', [ids.product]: 'תבנית פלסטיק DEMO-14',
      [ids.outputLot]: 'LOT-OUT-DEMO-772', [ids.line]: 'מכונת הזרקה 2',
      [ids.operator]: 'בדיקת אחראי משמרת',
      [ids.startTime]: '2026-09-15 08:00:00',
      [ids.runStatus]: 'נעצרה לפני סיום', [ids.unit]: 'יחידות',
      [ids.countStatus]: 'ספירה חלקית בלבד', [ids.good]: 62,
      [ids.reviewStatus]: 'הרישום נבדק ונדרשת השלמה',
      [ids.correctionOf]: 'הרישום המקורי של WO-DEMO-3121, נוספה ספירה חלקית',
    },
  })
  expect(correction.ok()).toBe(true)

  const records = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.meta.total).toBe(3)
  expect(new Set(records.data.map(record => record.id)).size).toBe(3)
  const rows = records.data.filter(record => record.data[ids.reference].startsWith('WO-DEMO-31'))
  expect(rows).toHaveLength(3)

  // Case one: a completed batch with partial rejects. The consumed lots and the
  // produced lot are two distinct stored values, and every quantity is read in
  // the unit that was stored with it.
  const completed = records.data.find(record => record.data[ids.outputLot] === 'LOT-OUT-DEMO-771')
  expect(completed.data[ids.inputLots]).toContain('LOT-IN-DEMO-4402')
  expect(completed.data[ids.inputLots]).not.toContain('LOT-OUT-DEMO-771')
  expect(completed.data[ids.outputLot]).not.toBe(completed.data[ids.inputLots])
  expect(Number(completed.data[ids.good])).toBe(480)
  expect(Number(completed.data[ids.reject])).toBe(24)
  expect(completed.data[ids.unit]).toBe('יחידות')
  expect(completed.data[ids.countStatus]).toBe('נספרה במלואה')
  expect(completed.data[ids.runStatus]).toBe('הסתיימה')
  expect(completed.data[ids.endTime]).toBeTruthy()

  // Case two: a stopped run whose output is genuinely unknown. Nothing about it
  // reads as zero output, as a finished run or as a released product.
  const stopped = records.data.find(record => record.data[ids.outputLot] === 'LOT-OUT-DEMO-772'
    && record.data[ids.countStatus] === 'טרם נספרה')
  expect(stopped.data[ids.runStatus]).toBe('נעצרה לפני סיום')
  expect(stopped.data[ids.endTime] ?? null).toBeNull()
  expect(stopped.data[ids.good] ?? null).toBeNull()
  expect(stopped.data[ids.good]).not.toBe(0)
  expect(stopped.data[ids.reject] ?? null).toBeNull()
  expect(stopped.data[ids.reviewStatus]).toBe('טרם נבדק על ידי אחראי')

  // The correction is a separate record; the original stays untouched.
  const corrected = records.data.find(record => record.data[ids.countStatus] === 'ספירה חלקית בלבד')
  expect(corrected.id).not.toBe(stopped.id)
  expect(corrected.data[ids.reference]).toBe(stopped.data[ids.reference])
  expect(Number(corrected.data[ids.good])).toBe(62)
  expect(corrected.data[ids.correctionOf]).toContain('WO-DEMO-3121')
  expect(stopped.data[ids.correctionOf] ?? null).toBeNull()
  expect(stopped.data[ids.countStatus]).toBe('טרם נספרה')

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of ['WO-DEMO-3120', 'WO-DEMO-3121', 'LOT-OUT-DEMO-771', 'LOT-IN-DEMO-4402', 'טרם נספרה', 'נעצרה לפני סיום', '480', '24']) {
    expect(csv).toContain(text)
  }
  // The unfinished run does not appear anywhere in the export as a zero output
  // or as a reviewed and finished batch.
  const stoppedLine = csv.split('\n').find(line => line.includes('טרם נספרה'))
  expect(stoppedLine).toBeTruthy()
  expect(stoppedLine).not.toMatch(/,0[,"]/)
  expect(stoppedLine).not.toContain('הסתיימה')
  await test.info().attach('batch-log-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains batch log intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`batch-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת אחראי ייצור חדש')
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
