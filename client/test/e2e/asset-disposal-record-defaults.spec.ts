import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'asset-disposal-record-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  stage: 'disp-stage',
  reference: 'disp-reference',
  assetTag: 'disp-asset-tag',
  assetDescription: 'disp-asset-description',
  custodian: 'disp-custodian',
  location: 'disp-location',
  requestDate: 'disp-request-date',
  reason: 'disp-reason',
  disposition: 'disp-proposed-disposition',
  estimatedValue: 'disp-estimated-value',
  dataBearing: 'disp-data-bearing',
  sanitization: 'disp-sanitization-state',
  sanitizationEvidence: 'disp-sanitization-evidence',
  approval: 'disp-approval',
  approver: 'disp-approver',
  completion: 'disp-completion-status',
  actualDate: 'disp-actual-date',
  actualMethod: 'disp-actual-method',
  evidenceReference: 'disp-evidence-reference',
  documents: 'disp-documents',
  signature: 'disp-signature',
  notes: 'disp-notes',
}
const stageRequest = 'בקשת גריעה'
const stageCompletion = 'רישום ביצוע בפועל'
const approved = 'אושר בידי מורשה'
const approvalPending = 'טרם נבדק, הבקשה ממתינה לאישור'
const completionDone = 'בוצע במלואו'
const completionPending = 'טרם בוצע, זו בקשה בלבד'
const sanNotApplicable = 'לא רלוונטי, הנכס אינו נושא מידע'
const sanPending = 'טרם בוצעה מחיקה או השמדה'
const sanEvidenced = 'בוצעה ויש אסמכתה חיצונית מתועדת'
const dataNo = 'לא, הנכס אינו נושא מידע'
const dataYes = 'כן, הנכס נושא מידע'
const submit = 'שמירת רשומת הגריעה'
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
// selected day clears it, so a trigger that already shows the day is left be.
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

type DisposalRecord = {
  stage: string, reference: string, assetTag: string, assetDescription: string,
  custodian: string, day: number, reason: string, disposition: string,
  dataBearing: string, sanitization: string, approval: string, completion: string,
  location?: string, estimatedValue?: string, sanitizationEvidence?: string,
  approver?: string, actualDay?: number, actualMethod?: string,
  evidenceReference?: string, notes?: string,
}

async function fillRecord(page: Page, record: DisposalRecord) {
  await ready(page)
  await page.locator(`input[id="${ids.reference}"]`).fill(record.reference)
  await page.locator(`input[id="${ids.assetTag}"]`).fill(record.assetTag)
  await page.locator(`input[id="${ids.assetDescription}"]`).fill(record.assetDescription)
  await page.locator(`input[id="${ids.custodian}"]`).fill(record.custodian)
  if (record.location) await page.locator(`input[id="${ids.location}"]`).fill(record.location)
  await pickDate(page, ids.requestDate, record.day)
  if (record.estimatedValue) await page.locator(`input[id="${ids.estimatedValue}"]`).fill(record.estimatedValue)
  if (record.sanitizationEvidence) await page.locator(`input[id="${ids.sanitizationEvidence}"]`).fill(record.sanitizationEvidence)
  if (record.approver) await page.locator(`input[id="${ids.approver}"]`).fill(record.approver)
  if (record.actualDay) await pickDate(page, ids.actualDate, record.actualDay)
  if (record.actualMethod) await page.locator(`textarea[id="${ids.actualMethod}"]`).fill(record.actualMethod)
  if (record.evidenceReference) await page.locator(`input[id="${ids.evidenceReference}"]`).fill(record.evidenceReference)
  if (record.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(record.notes)
  for (const [id, value] of [
    [ids.stage, record.stage], [ids.reason, record.reason],
    [ids.disposition, record.disposition], [ids.dataBearing, record.dataBearing],
    [ids.sanitization, record.sanitization], [ids.approval, record.approval],
    [ids.completion, record.completion],
  ] as const) await choose(page, id, value)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(22)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(22)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.stage, ids.reference, ids.assetTag, ids.assetDescription, ids.custodian,
    ids.requestDate, ids.reason, ids.disposition, ids.dataBearing,
    ids.sanitization, ids.approval, ids.completion,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion starts in the schema: the proposal, the authorisation
  // and the actual completion are three separate required answers.
  expect(byId[ids.stage].select.options.map(option => option.name)).toEqual([stageRequest, stageCompletion])
  expect(byId[ids.approval].select.options.map(option => option.name)[0]).toBe(approvalPending)
  expect(byId[ids.completion].select.options.map(option => option.name)[0]).toBe(completionPending)
  // Sanitization done without evidence is a distinct stored answer from
  // sanitization done with evidence.
  expect(byId[ids.sanitization].select.options.map(option => option.name)).toEqual([
    sanNotApplicable, sanPending, 'בוצעה, אך אין עדיין ראיה מתועדת', sanEvidenced,
  ])
  expect(byId[ids.sanitizationEvidence].required).toBe(false)
  expect(byId[ids.signature]).toMatchObject({ type: 'signature', required: false })
  expect(byId[ids.documents]).toMatchObject({ type: 'files', required: false })
  expect(byId[ids.estimatedValue]).toMatchObject({ type: 'number', required: false })
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a donated non-data-bearing tool and a laptop held pending erasure evidence', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(12)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('מצב מחיקת המידע')
  expect(html).toContain(sanPending)
  expect(html).toContain(completionPending)
  expect(html).toContain('application/ld+json')
  // The public page never sells the form as an erasure tool or a write-off.
  expect(html).not.toContain('מחיקה מאובטחת אוטומטית')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/גריעת/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillRecord(page, {
    stage: stageRequest, reference: 'DISP-DEMO-310', assetTag: 'IT-DEMO-2290',
    assetDescription: 'מחשב נייד דוגמה, דגם DEMO-13', custodian: 'אחראי דוגמה',
    day: 10, reason: 'הוחלף בציוד חדש', disposition: 'מיחזור או פינוי לגריטה',
    dataBearing: dataYes, sanitization: sanPending,
    approval: approvalPending, completion: completionPending,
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
    [ids.stage]: stageRequest, [ids.reference]: 'DISP-DEMO-310',
    [ids.assetTag]: 'IT-DEMO-2290', [ids.assetDescription]: 'מחשב נייד דוגמה, דגם DEMO-13',
    [ids.custodian]: 'אחראי דוגמה', [ids.requestDate]: '2026-09-10',
    [ids.reason]: 'הוחלף בציוד חדש', [ids.disposition]: 'מיחזור או פינוי לגריטה',
    [ids.dataBearing]: dataYes, [ids.sanitization]: sanPending,
    [ids.approval]: approvalPending, [ids.completion]: completionPending,
  }
  for (const [override, invalidId] of [
    // Without the stage the record cannot say whether anything happened.
    [{ [ids.stage]: undefined }, ids.stage],
    [{ [ids.reference]: undefined }, ids.reference],
    [{ [ids.assetTag]: undefined }, ids.assetTag],
    [{ [ids.assetDescription]: undefined }, ids.assetDescription],
    [{ [ids.custodian]: undefined }, ids.custodian],
    [{ [ids.requestDate]: undefined }, ids.requestDate],
    [{ [ids.reason]: undefined }, ids.reason],
    [{ [ids.disposition]: undefined }, ids.disposition],
    // The data state and its sanitization state are never inferred.
    [{ [ids.dataBearing]: undefined }, ids.dataBearing],
    [{ [ids.sanitization]: undefined }, ids.sanitization],
    // Authorisation and completion are stated, never a consequence of saving.
    [{ [ids.approval]: undefined }, ids.approval],
    [{ [ids.completion]: undefined }, ids.completion],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.completion]: 'disp-completion-done' }, ids.completion],
    [{ [ids.sanitization]: 'disp-san-done-evidenced' }, ids.sanitization],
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
    // pending request with no evidence and no signature can still be recorded.
    for (const optional of [
      ids.location, ids.estimatedValue, ids.sanitizationEvidence, ids.approver,
      ids.actualDate, ids.actualMethod, ids.evidenceReference, ids.documents,
      ids.signature, ids.notes,
    ]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two synthetic cases, submitted from two viewports: a
  // non-data-bearing tool donated after review, and a laptop that is held
  // until its erasure is independently evidenced.
  const records: Array<DisposalRecord & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      stage: stageCompletion, reference: 'DISP-DEMO-311', assetTag: 'TOOL-DEMO-77',
      assetDescription: 'מקדחה דוגמה, דגם DEMO-4', custodian: 'אחראי מחסן דוגמה',
      location: 'מחסן דוגמה, אתר צפון', day: 14, reason: 'אינו נדרש עוד לפעילות',
      disposition: 'תרומה', estimatedValue: '120', dataBearing: dataNo,
      sanitization: sanNotApplicable, approval: approved, approver: 'מורשה דוגמה',
      completion: completionDone, actualDay: 16,
      actualMethod: 'נמסר לעמותת דוגמה מול נציג דוגמה',
      evidenceReference: 'תעודת מסירה DEMO-DON-45',
    },
    {
      viewport: { width: 1280, height: 900 },
      stage: stageRequest, reference: 'DISP-DEMO-312', assetTag: 'IT-DEMO-2290',
      assetDescription: 'מחשב נייד דוגמה, דגם DEMO-13', custodian: 'אחראית IT דוגמה',
      location: 'ארון נעול, משרדי דוגמה', day: 14, reason: 'הוחלף בציוד חדש',
      disposition: 'מיחזור או פינוי לגריטה', dataBearing: dataYes,
      sanitization: sanPending, approval: approved, approver: 'מורשה דוגמה',
      completion: completionPending,
      notes: 'הפריט ממתין במקום נעול עד שתופק אסמכתת מחיקה מגורם חיצוני',
    },
  ]
  for (const [index, record] of records.entries()) {
    const context = await browser.newContext({ viewport: record.viewport })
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
    await fillRecord(respondent, record)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('asset-disposal-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to imply an
    // erasure, an inventory write-off or a disposal permit.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('אינה מוחקת או משמידה מידע')
    await expect(success).toContainText('אינה מעדכנת מלאי')
    await expect(success).toContainText('אינה מנפיקה תעודת פינוי או היתר להשמדה')
    await expect(success).not.toContainText('המידע נמחק')
    await expect(success).not.toContainText('הנכס נגרע מהמלאי')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  // Case one: the donated tool. It carries no data, so its sanitization state
  // is explicitly "not applicable" rather than silently empty.
  const donated = stored.data.find(record => record.data[ids.reference] === 'DISP-DEMO-311')
  expect(donated.data[ids.stage]).toBe(stageCompletion)
  expect(donated.data[ids.disposition]).toBe('תרומה')
  expect(donated.data[ids.dataBearing]).toBe(dataNo)
  expect(donated.data[ids.sanitization]).toBe(sanNotApplicable)
  expect(donated.data[ids.approval]).toBe(approved)
  expect(donated.data[ids.completion]).toBe(completionDone)
  expect(donated.data[ids.evidenceReference]).toContain('DEMO-DON-45')
  expect(Number(donated.data[ids.estimatedValue])).toBe(120)
  expect(donated.data[ids.actualDate]).toBeTruthy()
  expect(donated.data[ids.signature] ?? null).toBeNull()

  // Case two: the laptop held pending evidenced sanitization. It is approved
  // and still not disposed of, and its erasure has no evidence.
  const held = stored.data.find(record => record.data[ids.reference] === 'DISP-DEMO-312')
  expect(held.data[ids.stage]).toBe(stageRequest)
  expect(held.data[ids.dataBearing]).toBe(dataYes)
  expect(held.data[ids.sanitization]).toBe(sanPending)
  expect(held.data[ids.sanitization]).not.toBe(sanEvidenced)
  expect(held.data[ids.sanitizationEvidence] ?? null).toBeNull()
  // Approval is not completion: the authorisation exists and the disposal
  // has not happened.
  expect(held.data[ids.approval]).toBe(approved)
  expect(held.data[ids.completion]).toBe(completionPending)
  expect(held.data[ids.completion]).not.toBe(completionDone)
  expect(held.data[ids.actualDate] ?? null).toBeNull()
  expect(held.data[ids.evidenceReference] ?? null).toBeNull()
  expect(held.data[ids.notes]).toContain('ממתין במקום נעול')
  // The two records stay independently readable and do not affect each other.
  expect(held.data[ids.reference]).not.toBe(donated.data[ids.reference])
  expect(donated.data[ids.completion]).toBe(completionDone)
  // Nothing the template stores is a credential or device content. (The
  // platform's own submission `status` key is not a template answer.)
  const answered = Object.keys(held.data).filter(key => key.startsWith('disp-'))
  expect(answered.filter(key => /password|secret|credential|pin|passphrase|imei|content/i.test(key))).toHaveLength(0)
  expect(answered).toContain(ids.sanitization)
  expect(answered).toContain(ids.completion)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of ['DISP-DEMO-311', 'DISP-DEMO-312', completionDone, completionPending, sanPending, sanNotApplicable]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const donatedRow = rows.find(row => row.includes('DISP-DEMO-311'))
  const heldRow = rows.find(row => row.includes('DISP-DEMO-312'))
  expect(donatedRow).toBeTruthy()
  expect(heldRow).toBeTruthy()
  // The held laptop is exported as a pending request whose erasure has no
  // evidence, and it is never upgraded by the completed record next to it.
  expect(heldRow).toContain(completionPending)
  expect(heldRow).toContain(sanPending)
  expect(heldRow).not.toContain(completionDone)
  expect(heldRow).not.toContain(sanEvidenced)
  expect(heldRow).not.toContain('DEMO-DON-45')
  // The donated tool is exported as completed, and is not dragged back to
  // pending by the record next to it.
  expect(donatedRow).toContain(completionDone)
  expect(donatedRow).toContain(sanNotApplicable)
  expect(donatedRow).not.toContain(completionPending)
  expect(donatedRow).not.toContain(sanPending)
  // No exported column claims an erasure, a write-off or a permit.
  const header = rows[0]
  expect(header).not.toMatch(/סיסמ|קוד גישה|היתר השמדה|גריעה חשבונאית/)
  expect(header).toContain('מצב מחיקת המידע')
  expect(header).toContain('מצב הביצוע בפועל')
  await test.info().attach('asset-disposal-export.csv', { body: csv, contentType: 'text/csv' })
  // A request whose erasure is done but unevidenced is a distinct stored
  // answer, and still not a completed secure disposal.
  const unevidenced = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.reference]: 'DISP-DEMO-313',
      [ids.sanitization]: 'בוצעה, אך אין עדיין ראיה מתועדת',
    },
  })
  expect(unevidenced.ok()).toBe(true)
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains asset disposal intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`asset-disposal-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת אחראי נכסים')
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
