import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'rental-property-condition-inspection-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  propertyReference: 'pc-property-reference',
  propertyAddress: 'pc-property-address',
  tenancyReference: 'pc-tenancy-reference',
  direction: 'pc-direction',
  inspectionDate: 'pc-inspection-date',
  recordedBy: 'pc-recorded-by',
  participants: 'pc-participants',
  absentParticipants: 'pc-absent-participants',
  room: 'pc-room',
  walls: 'pc-walls',
  floor: 'pc-floor',
  fixtures: 'pc-fixtures',
  appliance: 'pc-appliance',
  applianceIdentifier: 'pc-appliance-identifier',
  observations: 'pc-observations',
  existingDamage: 'pc-existing-damage',
  disagreement: 'pc-disagreement',
  disagreementNotes: 'pc-disagreement-notes',
  meterType: 'pc-meter-type',
  meterReading: 'pc-meter-reading',
  meterUnits: 'pc-meter-units',
  keysCount: 'pc-keys-count',
  photos: 'pc-photos',
  signature: 'pc-signature',
  notes: 'pc-notes',
}
const notChecked = 'לא נבדק בבדיקה הזו'
const absent = 'אינו קיים בחדר או באזור הזה'
const fine = 'תקין, לא נצפה ליקוי'
const wear = 'בלאי שנצפה, סביר לגיל הנכס'
const defect = 'ליקוי שנצפה, מתואר בהערות'
const disputedCondition = 'שנוי במחלוקת בין הנוכחים'
const moveIn = 'מסירת הנכס לשוכר/ת בכניסה'
const moveOut = 'החזרת הנכס בסיום השכירות'
const disputeNone = 'לא נרשמה מחלוקת בין הנוכחים'
const disputeUnacknowledged = 'משתתף/ת לא אישר/ה את הרישום'
const disputeRecorded = 'נרשמה מחלוקת, מתוארת בהערות'
const meterElectricity = 'מונה חשמל'
const unitsKwh = 'קילוואט שעה'
const submit = 'שמירת רשומת החדר'
const property = 'UNIT-DEMO-4B'
const tenancy = 'LEASE-DEMO-2026-31'
const room = 'סלון דוגמה'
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
// so a multi-line observation stays part of the row it belongs to.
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

type Inspection = {
  propertyReference: string, tenancyReference: string, direction: string,
  inspectionDay: number, recordedBy: string, participants: string, room: string,
  walls: string, floor: string, fixtures: string, observations: string,
  disagreement: string, propertyAddress?: string, absentParticipants?: string,
  appliance?: string, applianceIdentifier?: string, existingDamage?: string,
  disagreementNotes?: string, meterType?: string, meterReading?: string,
  meterUnits?: string, keysCount?: string, notes?: string,
}

async function fillInspection(page: Page, record: Inspection) {
  await ready(page)
  await page.locator(`input[id="${ids.propertyReference}"]`).fill(record.propertyReference)
  if (record.propertyAddress) await page.locator(`input[id="${ids.propertyAddress}"]`).fill(record.propertyAddress)
  await page.locator(`input[id="${ids.tenancyReference}"]`).fill(record.tenancyReference)
  await pickDate(page, ids.inspectionDate, record.inspectionDay)
  await page.locator(`input[id="${ids.recordedBy}"]`).fill(record.recordedBy)
  await page.locator(`textarea[id="${ids.participants}"]`).fill(record.participants)
  if (record.absentParticipants) await page.locator(`input[id="${ids.absentParticipants}"]`).fill(record.absentParticipants)
  await page.locator(`input[id="${ids.room}"]`).fill(record.room)
  if (record.applianceIdentifier) await page.locator(`input[id="${ids.applianceIdentifier}"]`).fill(record.applianceIdentifier)
  await page.locator(`textarea[id="${ids.observations}"]`).fill(record.observations)
  if (record.existingDamage) await page.locator(`textarea[id="${ids.existingDamage}"]`).fill(record.existingDamage)
  if (record.disagreementNotes) await page.locator(`textarea[id="${ids.disagreementNotes}"]`).fill(record.disagreementNotes)
  if (record.meterReading) await page.locator(`input[id="${ids.meterReading}"]`).fill(record.meterReading)
  if (record.keysCount) await page.locator(`input[id="${ids.keysCount}"]`).fill(record.keysCount)
  if (record.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(record.notes)
  const selects: Array<[string, string]> = [
    [ids.direction, record.direction],
    [ids.walls, record.walls],
    [ids.floor, record.floor],
    [ids.fixtures, record.fixtures],
    [ids.disagreement, record.disagreement],
  ]
  if (record.appliance) selects.push([ids.appliance, record.appliance])
  if (record.meterType) selects.push([ids.meterType, record.meterType])
  if (record.meterUnits) selects.push([ids.meterUnits, record.meterUnits])
  for (const [id, value] of selects) await choose(page, id, value)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(25)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(25)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.propertyReference, ids.tenancyReference, ids.direction, ids.inspectionDate,
    ids.recordedBy, ids.participants, ids.room, ids.walls, ids.floor,
    ids.fixtures, ids.observations, ids.disagreement,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criteria start in the copied schema: unknown and disputed stay
  // available on every surface, and "not checked" is not "fine".
  for (const id of [ids.walls, ids.floor, ids.fixtures, ids.appliance]) {
    expect(byId[id].select.options.map(option => option.name)).toEqual([
      notChecked, absent, fine, wear, defect, disputedCondition,
    ])
  }
  expect(byId[ids.direction].select.options.map(option => option.name)).toEqual([
    moveIn, moveOut, 'בדיקת ביניים מוסכמת במהלך השכירות',
  ])
  expect(byId[ids.disagreement].select.options.map(option => option.name)).toEqual([
    disputeNone, disputeRecorded, disputeUnacknowledged, 'לא נבדק ולכן לא הוכרע',
  ])
  // The meter fields stay optional, so a room without a meter is a complete
  // record rather than an invalid one.
  expect(byId[ids.meterType]).toMatchObject({ type: 'select', required: false })
  expect(byId[ids.meterReading]).toMatchObject({ type: 'text', required: false })
  expect(byId[ids.meterUnits]).toMatchObject({ type: 'select', required: false })
  expect(byId[ids.signature]).toMatchObject({ type: 'signature', required: false })
  expect(byId[ids.photos]).toMatchObject({ type: 'files', required: false })
  // No copied form carries a valuation, deduction or deposit field.
  expect(form.properties.filter(field =>
    /deposit|deduction|cost|price|amount|valuation/i.test(field.id),
  )).toHaveLength(0)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a move-in baseline and a disputed move-out on the same room', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(12)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain(notChecked)
  expect(html).toContain(disputedCondition)
  expect(html).toContain('application/ld+json')
  // The public page never sells a deposit outcome, a valuation or an automatic
  // photo comparison. (SSR escapes "/", so the asserted substrings are
  // slash-free on purpose.)
  expect(html).not.toContain('הפיקדון יוחזר')
  expect(html).not.toContain('יקוזז מהפיקדון')
  expect(html).not.toContain('מונע מחלוקות')
  expect(html).not.toContain('הערכת שווי הנזק')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/מצב נכס/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillInspection(page, {
    propertyReference: property, tenancyReference: tenancy, direction: moveIn,
    inspectionDay: 14, recordedBy: 'מנהל נכסים דוגמה',
    participants: 'בעל נכס דוגמה, שוכרת דוגמה', room,
    walls: defect, floor: fine, fixtures: fine,
    observations: 'שריטה באורך 30 סמ בקיר מתחת לחלון',
    disagreement: disputeNone,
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
    [ids.propertyReference]: property, [ids.tenancyReference]: tenancy,
    [ids.direction]: moveIn, [ids.inspectionDate]: '2026-10-14',
    [ids.recordedBy]: 'מנהל נכסים דוגמה',
    [ids.participants]: 'בעל נכס דוגמה, שוכרת דוגמה', [ids.room]: room,
    [ids.walls]: defect, [ids.floor]: fine, [ids.fixtures]: fine,
    [ids.observations]: 'שריטה באורך 30 סמ בקיר מתחת לחלון',
    [ids.disagreement]: disputeNone,
  }
  for (const [override, invalidId] of [
    [{ [ids.propertyReference]: undefined }, ids.propertyReference],
    // Without the tenancy reference a baseline cannot be matched to its return.
    [{ [ids.tenancyReference]: undefined }, ids.tenancyReference],
    [{ [ids.direction]: undefined }, ids.direction],
    [{ [ids.inspectionDate]: undefined }, ids.inspectionDate],
    [{ [ids.recordedBy]: undefined }, ids.recordedBy],
    [{ [ids.participants]: undefined }, ids.participants],
    [{ [ids.room]: undefined }, ids.room],
    [{ [ids.walls]: undefined }, ids.walls],
    [{ [ids.floor]: undefined }, ids.floor],
    [{ [ids.fixtures]: undefined }, ids.fixtures],
    [{ [ids.observations]: undefined }, ids.observations],
    // The disagreement state is always stated, so no saved record is silently
    // ambiguous about whether anyone objected.
    [{ [ids.disagreement]: undefined }, ids.disagreement],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.walls]: 'pc-walls-ok' }, ids.walls],
    [{ [ids.direction]: 'pc-direction-moveout' }, ids.direction],
    [{ [ids.disagreement]: 'pc-dispute-none' }, ids.disagreement],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    expect(errors).toHaveProperty(invalidId)
    // The deliberately optional fields never become collateral blockers: a room
    // with no meter, no appliance and no photo is a complete record.
    for (const optional of [
      ids.propertyAddress, ids.absentParticipants, ids.appliance,
      ids.applianceIdentifier, ids.existingDamage, ids.disagreementNotes,
      ids.meterType, ids.meterReading, ids.meterUnits, ids.keysCount,
      ids.photos, ids.signature, ids.notes,
    ]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two synthetic cases, submitted from two viewports: a move-in
  // baseline documenting existing wall damage, and a move-out on the same room
  // with a disputed appliance that one participant would not acknowledge.
  const inspections: Array<Inspection & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      propertyReference: property, propertyAddress: 'רחוב דוגמה 12, עיר דוגמה',
      tenancyReference: tenancy, direction: moveIn, inspectionDay: 14,
      recordedBy: 'מנהל נכסים דוגמה',
      participants: 'בעל נכס דוגמה, שוכרת דוגמה', room,
      walls: defect, floor: fine, fixtures: wear,
      observations: 'שריטה באורך 30 סמ בקיר מתחת לחלון, קיימת לפני הכניסה',
      disagreement: disputeNone,
      meterType: meterElectricity, meterReading: '41253', meterUnits: unitsKwh,
      keysCount: '2 מפתחות דלת, שלט חניה אחד',
    },
    {
      viewport: { width: 1280, height: 900 },
      propertyReference: property, tenancyReference: tenancy,
      direction: moveOut, inspectionDay: 24,
      recordedBy: 'מנהל נכסים דוגמה',
      participants: 'בעל נכס דוגמה, שוכרת דוגמה', room,
      walls: fine, floor: fine, fixtures: wear,
      appliance: disputedCondition, applianceIdentifier: 'מקרר דוגמה, דגם DEMO-200',
      observations: 'המקרר אינו מקרר כראוי, נבדק בהפעלה בסיסית בלבד',
      existingDamage: 'השריטה בקיר תועדה כבר בבדיקת הכניסה',
      // The withheld acknowledgment: the parties disagree and one of them did
      // not accept the record.
      disagreement: disputeUnacknowledged,
      disagreementNotes: 'השוכרת טוענת שהתקלה הייתה קיימת, בעל הנכס חולק',
      meterType: meterElectricity, meterReading: '48120', meterUnits: unitsKwh,
    },
  ]
  for (const [index, record] of inspections.entries()) {
    const context = await browser.newContext({ viewport: record.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.propertyReference}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.propertyReference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.observations}"]`)).toHaveAttribute('aria-invalid', 'true')
      // The validation alert stays on screen and covers the middle of a narrow
      // viewport, including the calendar popover; a reload clears it and
      // returns the respondent to an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.propertyReference}"]`)).toHaveValue('')
    }
    await fillInspection(respondent, record)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('rental-property-condition-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to claim a
    // valuation, a deduction, an automatic comparison or a bilateral agreement.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('מחלוקת שנרשמה נשמרת כמחלוקת')
    await expect(success).toContainText('אינו מעריך שווי נזק')
    await expect(success).toContainText('אינו משווה תמונות אוטומטית')
    await expect(success).toContainText('אינו ראיה משפטית להסכמה בין הצדדים')
    await expect(success).toContainText('השמירה אינה אישור של הצד השני')
    await expect(success).not.toContainText('שני הצדדים אישרו')
    await expect(success).not.toContainText('הפיקדון יוחזר')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  // The baseline and the return are two separately dated records on the same
  // property, tenancy and room, and neither replaced the other.
  const baseline = stored.data.find(record => record.data[ids.direction] === moveIn)
  const returned = stored.data.find(record => record.data[ids.direction] === moveOut)
  expect(baseline).toBeTruthy()
  expect(returned).toBeTruthy()
  expect(baseline.data[ids.propertyReference]).toBe(property)
  expect(returned.data[ids.propertyReference]).toBe(property)
  expect(baseline.data[ids.tenancyReference]).toBe(returned.data[ids.tenancyReference])
  expect(baseline.data[ids.room]).toBe(returned.data[ids.room])
  expect(baseline.data[ids.inspectionDate]).not.toBe(returned.data[ids.inspectionDate])
  expect(baseline.data[ids.recordedBy]).toBeTruthy()
  expect(returned.data[ids.participants]).toContain('שוכרת דוגמה')

  // Case one: the move-in baseline documents existing wall damage and no
  // disagreement, and it stays that way after the second inspection exists.
  expect(baseline.data[ids.walls]).toBe(defect)
  expect(baseline.data[ids.observations]).toContain('שריטה')
  expect(baseline.data[ids.disagreement]).toBe(disputeNone)
  expect(baseline.data[ids.disagreement]).not.toBe(disputeUnacknowledged)
  expect(baseline.data[ids.meterReading]).toBe('41253')
  expect(baseline.data[ids.meterUnits]).toBe(unitsKwh)
  expect(baseline.data[ids.keysCount]).toContain('2 מפתחות')
  expect(baseline.data[ids.appliance] ?? null).toBeNull()

  // Case two: the disputed move-out. The disagreement is stored as a
  // disagreement and is never converted into mutual acceptance, and the
  // pre-existing damage is not re-counted as new.
  expect(returned.data[ids.appliance]).toBe(disputedCondition)
  expect(returned.data[ids.disagreement]).toBe(disputeUnacknowledged)
  expect(returned.data[ids.disagreement]).not.toBe(disputeNone)
  expect(returned.data[ids.disagreementNotes]).toContain('חולק')
  expect(returned.data[ids.existingDamage]).toContain('תועדה כבר בבדיקת הכניסה')
  expect(returned.data[ids.walls]).toBe(fine)
  expect(returned.data[ids.signature] ?? null).toBeNull()
  // Nothing the template stores is a valuation, a deduction or a deposit
  // outcome. (The platform's own submission `status` key is not an answer.)
  const answered = Object.keys(returned.data).filter(key => key.startsWith('pc-'))
  expect(answered.filter(key => /deposit|deduction|cost|price|amount|valuation/i.test(key))).toHaveLength(0)
  expect(answered).toContain(ids.disagreement)
  expect(answered).toContain(ids.observations)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [property, tenancy, room, moveIn, moveOut, disputeUnacknowledged, disputedCondition]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const baselineRow = rows.find(row => row.includes(moveIn))
  const returnedRow = rows.find(row => row.includes(moveOut))
  expect(baselineRow).toBeTruthy()
  expect(returnedRow).toBeTruthy()
  // The move-in baseline never picks up the move-out's dispute, appliance state
  // or later meter reading.
  expect(baselineRow).toContain(disputeNone)
  expect(baselineRow).toContain('41253')
  expect(baselineRow).not.toContain(disputeUnacknowledged)
  expect(baselineRow).not.toContain(disputedCondition)
  expect(baselineRow).not.toContain('48120')
  // The disputed return exports as disputed and never as agreed.
  expect(returnedRow).toContain(disputeUnacknowledged)
  expect(returnedRow).toContain(disputedCondition)
  expect(returnedRow).not.toContain(disputeNone)
  expect(returnedRow).not.toContain('41253')
  // No exported column claims a deposit outcome, a valuation or an agreement.
  const header = rows[0]
  expect(header).not.toMatch(/פיקדון|קיזוז|שווי הנזק|עלות התיקון|אישור שני הצדדים/)
  expect(header).toContain('מצב המחלוקת ברשומה הזו')
  expect(header).toContain('כיוון הבדיקה')
  await test.info().attach('rental-property-condition-export.csv', { body: csv, contentType: 'text/csv' })
  // A third record for a room nobody could enter is accepted with every surface
  // left "not checked", so an incomplete visit is recorded honestly rather than
  // being forced into a "fine" answer.
  const locked = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.room]: 'מחסן דוגמה', [ids.walls]: notChecked,
      [ids.floor]: notChecked, [ids.fixtures]: notChecked,
      [ids.observations]: 'המחסן היה נעול, לא נכנסנו',
      [ids.disagreement]: 'לא נבדק ולכן לא הוכרע',
    },
  })
  expect(locked.ok()).toBe(true)
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains property condition intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`property-condition-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מנהל נכסים')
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
