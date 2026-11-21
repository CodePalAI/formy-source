import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'facility-cleaning-checklist-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'fc-intro',
  site: 'fc-site',
  space: 'fc-space',
  checklistVersion: 'fc-checklist-version',
  visitDatetime: 'fc-visit-datetime',
  cleaner: 'fc-cleaner',
  shift: 'fc-shift',
  tasksNote: 'fc-tasks-note',
  taskFloors: 'fc-task-floors',
  taskSurfaces: 'fc-task-surfaces',
  taskSanitary: 'fc-task-sanitary',
  taskWaste: 'fc-task-waste',
  taskGlass: 'fc-task-glass',
  taskRestock: 'fc-task-restock',
  skippedReason: 'fc-skipped-reason',
  notApplicableReason: 'fc-not-applicable-reason',
  consumables: 'fc-consumables',
  consumablesNote: 'fc-consumables-note',
  issueFlag: 'fc-issue-flag',
  issueDescription: 'fc-issue-description',
  issueUrgency: 'fc-issue-urgency',
  issueEscalation: 'fc-issue-escalation',
  photo: 'fc-photo',
  supervisorReference: 'fc-supervisor-reference',
  recordNote: 'fc-record-note',
  recordAck: 'fc-record-ack',
}
const taskIds = [
  ids.taskFloors, ids.taskSurfaces, ids.taskSanitary,
  ids.taskWaste, ids.taskGlass, ids.taskRestock,
]
const DONE = 'בוצע'
const PARTIAL = 'בוצע חלקית, נדרש המשך'
const NOT_DONE = 'לא בוצע'
const NOT_APPLICABLE = 'לא רלוונטי במקום הזה'
const shiftMorning = 'בוקר'
const shiftEvening = 'ערב'
const stockFine = 'המלאי תקין, לא נדרש חידוש'
const stockPaper = 'נייר טואלט'
const stockSoap = 'סבון ידיים'
const issueNone = 'לא, לא נמצא ליקוי בביקור הזה'
const issueFound = 'כן, נמצא ליקוי והוא מתואר בהמשך'
const urgencyBlocking = 'מפריע לשימוש במקום כבר עכשיו'
const escalationPending = 'טרם הועבר, ממתין לבדיקת הרשומה'
const escalationSpoken = 'נמסר בעל פה לאחראי המשמרת'
const submit = 'שמירת תיעוד הניקיון'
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
// so a multi-line skip reason stays part of the row it belongs to.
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

// The visit moment is a popover calendar in dateTime mode, not a typed input.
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

type Visit = {
  site: string, space: string, checklistVersion: string, visitDay: number,
  cleaner: string, shift: string, tasks: Record<string, string>,
  consumables: string[], issueFlag: string,
  skippedReason?: string, notApplicableReason?: string,
  consumablesNote?: string, issueDescription?: string, issueUrgency?: string,
  issueEscalation?: string, supervisorReference?: string,
}

async function fillVisit(page: Page, record: Visit) {
  await ready(page)
  await page.locator(`input[id="${ids.site}"]`).fill(record.site)
  await page.locator(`input[id="${ids.space}"]`).fill(record.space)
  await page.locator(`input[id="${ids.checklistVersion}"]`).fill(record.checklistVersion)
  await page.locator(`input[id="${ids.cleaner}"]`).fill(record.cleaner)
  if (record.skippedReason) await page.locator(`textarea[id="${ids.skippedReason}"]`).fill(record.skippedReason)
  if (record.notApplicableReason) await page.locator(`textarea[id="${ids.notApplicableReason}"]`).fill(record.notApplicableReason)
  if (record.consumablesNote) await page.locator(`input[id="${ids.consumablesNote}"]`).fill(record.consumablesNote)
  if (record.issueDescription) await page.locator(`textarea[id="${ids.issueDescription}"]`).fill(record.issueDescription)
  if (record.supervisorReference) await page.locator(`input[id="${ids.supervisorReference}"]`).fill(record.supervisorReference)
  await pickDate(page, ids.visitDatetime, record.visitDay)
  await chooseMany(page, ids.consumables, record.consumables)
  await choose(page, ids.shift, record.shift)
  for (const id of taskIds) await choose(page, id, record.tasks[id])
  await choose(page, ids.issueFlag, record.issueFlag)
  if (record.issueUrgency) await choose(page, ids.issueUrgency, record.issueUrgency)
  if (record.issueEscalation) await choose(page, ids.issueEscalation, record.issueEscalation)
  await page.locator(`input[type="checkbox"][id="${ids.recordAck}"]`).check()
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(26)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(26)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.site, ids.space, ids.checklistVersion, ids.visitDatetime,
    ids.cleaner, ids.shift, ...taskIds, ids.consumables, ids.issueFlag,
    ids.recordAck,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // Every task keeps four distinct answers, so "not done" can never be read as
  // "does not apply here" and neither can be read as completed work.
  for (const id of taskIds) {
    expect(byId[id]).toMatchObject({ type: 'select', required: true })
    expect(byId[id].select.options.map(option => option.name)).toEqual([DONE, PARTIAL, NOT_DONE, NOT_APPLICABLE])
    // Nothing is pre-selected, so a task status is always a deliberate answer.
    expect(byId[id].value).toBeUndefined()
  }
  expect(byId[ids.consumables]).toMatchObject({ type: 'multi_select', required: true })
  expect(byId[ids.consumables].multi_select.options.map(option => option.name)[0]).toBe(stockFine)
  expect(byId[ids.visitDatetime]).toMatchObject({ type: 'date', required: true, with_time: true })
  expect(byId[ids.recordAck]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.recordAck].value).toBeUndefined()
  expect(byId[ids.intro].type).toBe('nf-text')
  expect(byId[ids.intro].content).toContain('אינה תעודת ניקיון, אינה אישור חיטוי')
  expect(byId[ids.tasksNote].content).toContain('ואף אחת מהן אינה מסומנת מראש')
  // The optional upload is labelled by what the plan allows, and no signature
  // or payment field turns the free path into a paid one.
  expect(byId[ids.photo]).toMatchObject({ type: 'files', required: false })
  expect(byId[ids.photo].help).toContain('זמינות העלאת קבצים תלויה בתוכנית החשבון')
  expect(form.properties.filter(field => field.type === 'signature')).toHaveLength(0)
  expect(form.properties.filter(field => /payment|price|invoice|dosage|dilut/i.test(field.id))).toHaveLength(0)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a routine visit with one task that does not apply and an evening visit with a skipped task and a broken fixture escalated by hand', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(15)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain(NOT_APPLICABLE)
  expect(html).toContain(NOT_DONE)
  expect(html).toContain('application/ld+json')
  // The public page never sells a certified clean, an automatic reminder or an
  // automatic escalation. Each denial is stated in words, so it is asserted
  // positively and only the affirmative claim is forbidden.
  expect(html).toContain('אינו תעודת ניקיון ואינו אישור חיטוי')
  expect(html).toContain('אינו שולח התראה')
  expect(html).not.toContain('תעודת חיטוי מאושרת')
  expect(html).not.toContain('המקום נקי ומאושר')
  expect(html).not.toContain('תזכורת אוטומטית לביקור הבא נשלחת')
  expect(html).not.toContain('עומד בתקן מזון')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/ניקיון/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillVisit(page, {
    site: 'משרדי דוגמה, בניין ב', space: 'חדר ישיבות 2',
    checklistVersion: 'ניקיון משרדים גרסה 3', visitDay: 12,
    cleaner: 'דנה דוגמה', shift: shiftMorning,
    tasks: {
      [ids.taskFloors]: DONE, [ids.taskSurfaces]: DONE,
      [ids.taskSanitary]: NOT_APPLICABLE, [ids.taskWaste]: DONE,
      [ids.taskGlass]: DONE, [ids.taskRestock]: DONE,
    },
    consumables: [stockFine], issueFlag: issueNone,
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
    [ids.site]: 'משרדי דוגמה, בניין ב', [ids.space]: 'חדר ישיבות 2',
    [ids.checklistVersion]: 'ניקיון משרדים גרסה 3',
    [ids.visitDatetime]: '2026-10-12', [ids.cleaner]: 'דנה דוגמה',
    [ids.shift]: shiftMorning,
    [ids.taskFloors]: DONE, [ids.taskSurfaces]: DONE,
    [ids.taskSanitary]: NOT_APPLICABLE, [ids.taskWaste]: DONE,
    [ids.taskGlass]: DONE, [ids.taskRestock]: DONE,
    [ids.consumables]: [stockFine], [ids.issueFlag]: issueNone,
    [ids.recordAck]: true,
  }
  for (const [override, invalidId] of [
    [{ [ids.site]: undefined }, ids.site],
    [{ [ids.space]: undefined }, ids.space],
    [{ [ids.checklistVersion]: undefined }, ids.checklistVersion],
    [{ [ids.visitDatetime]: undefined }, ids.visitDatetime],
    [{ [ids.cleaner]: undefined }, ids.cleaner],
    [{ [ids.shift]: undefined }, ids.shift],
    // Every task needs an explicit status; silence is never "done".
    [{ [ids.taskFloors]: undefined }, ids.taskFloors],
    [{ [ids.taskSurfaces]: undefined }, ids.taskSurfaces],
    [{ [ids.taskSanitary]: undefined }, ids.taskSanitary],
    [{ [ids.taskWaste]: undefined }, ids.taskWaste],
    [{ [ids.taskGlass]: undefined }, ids.taskGlass],
    [{ [ids.taskRestock]: undefined }, ids.taskRestock],
    [{ [ids.consumables]: undefined }, ids.consumables],
    [{ [ids.issueFlag]: undefined }, ids.issueFlag],
    [{ [ids.recordAck]: undefined }, ids.recordAck],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new status.
    [{ [ids.taskSanitary]: 'fc-task-sanitary-4' }, ids.taskSanitary],
    [{ [ids.issueFlag]: 'fc-issue-flag-2' }, ids.issueFlag],
    [{ [ids.consumables]: ['fc-consumables-1'] }, ids.consumables],
    // A status that is not one of the four defined answers is refused too.
    [{ [ids.taskFloors]: 'בוצע חלקית מאוד' }, ids.taskFloors],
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
    // clean visit with no skipped task, no issue and no photo is complete.
    for (const optional of [
      ids.skippedReason, ids.notApplicableReason, ids.consumablesNote,
      ids.issueDescription, ids.issueUrgency, ids.issueEscalation,
      ids.photo, ids.supervisorReference,
    ]) expect(failed).not.toContain(optional)
  }

  const visits = [
    {
      viewport: { width: 390, height: 844 },
      site: 'משרדי דוגמה, בניין ב', space: 'חדר ישיבות 2',
      checklistVersion: 'ניקיון משרדים גרסה 3', visitDay: 12,
      cleaner: 'דנה דוגמה', shift: shiftMorning,
      // The routine visit: one task genuinely does not apply to this room.
      tasks: {
        [ids.taskFloors]: DONE, [ids.taskSurfaces]: DONE,
        [ids.taskSanitary]: NOT_APPLICABLE, [ids.taskWaste]: DONE,
        [ids.taskGlass]: DONE, [ids.taskRestock]: DONE,
      },
      notApplicableReason: 'באזור הזה אין כלים סניטריים, מדובר בחדר ישיבות בלבד',
      consumables: [stockFine], issueFlag: issueNone,
    },
    {
      viewport: { width: 1280, height: 900 },
      site: 'משרדי דוגמה, בניין ב', space: 'שירותי קומה 2, אגף מזרחי',
      checklistVersion: 'ניקיון שירותים גרסה 5', visitDay: 18,
      cleaner: 'צוות ניקיון ערב', shift: shiftEvening,
      // The escalation visit: a required task was genuinely not done, and a
      // broken fixture had to be passed on by a person.
      tasks: {
        [ids.taskFloors]: DONE, [ids.taskSurfaces]: PARTIAL,
        [ids.taskSanitary]: NOT_DONE, [ids.taskWaste]: DONE,
        [ids.taskGlass]: NOT_DONE, [ids.taskRestock]: DONE,
      },
      skippedReason: 'החדר היה בשימוש רצוף לאורך כל המשמרת ולא ניתן היה לסגור אותו לניקוי',
      consumables: [stockPaper, stockSoap],
      consumablesNote: 'נותר גליל אחד בעמדה הימנית',
      issueFlag: issueFound,
      issueDescription: 'ברז בכיור השני דולף ברציפות ונוצרת שלולית מתחת לכיור',
      issueUrgency: urgencyBlocking,
      issueEscalation: escalationSpoken,
      supervisorReference: 'קריאה 2026-114',
    },
  ]
  for (const [index, record] of visits.entries()) {
    const context = await browser.newContext({ viewport: record.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // The "this is a report, not a certificate" and "nothing is pre-ticked"
    // notices are both on screen before anything is filled in, on the narrow
    // viewport as well as the wide one.
    await expect(respondent.locator('.open-complete-form')).toContainText('אינה תעודת ניקיון, אינה אישור חיטוי')
    await expect(respondent.locator('.open-complete-form')).toContainText('ואף אחת מהן אינה מסומנת מראש')
    await expect(respondent.locator(`input[id="${ids.site}"]`)).toHaveValue('')
    await expect(respondent.locator(`input[type="checkbox"][id="${ids.recordAck}"]`)).not.toBeChecked()
    // No task arrives pre-marked as done.
    for (const id of taskIds) {
      await expect(respondent.locator(`[id="${id}"]`)).not.toContainText(DONE)
    }
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.site}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.checklistVersion}"]`)).toHaveAttribute('aria-invalid', 'true')
      // A reload clears the alert and returns an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.site}"]`)).toHaveValue('')
    }
    await fillVisit(respondent, record)
    if (!index) {
      // The routine visit really did leave the escalation fields empty.
      await expect(respondent.locator(`textarea[id="${ids.issueDescription}"]`)).toHaveValue('')
      await expect(respondent.locator(`input[id="${ids.supervisorReference}"]`)).toHaveValue('')
    }
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('facility-cleaning-checklist-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen says what was recorded and refuses to claim a clean
    // place, an automatic reminder, an automatic escalation or attendance.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('נשמרה רשומת ביקור אחת')
    await expect(success).toContainText('ולא אישור שהמקום נקי, מחוטא או עומד בתקן כלשהו')
    await expect(success).toContainText('אינו שולח תזכורת אוטומטית לביקור הבא')
    await expect(success).toContainText('אינו מוכיח נוכחות פיזית במקום')
    await expect(success).toContainText('ולא הומרו לביצוע')
    await expect(success).not.toContainText('המקום נקי ומאושר')
    await expect(success).not.toContainText('הליקוי הועבר אוטומטית')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  const routine = stored.data.find(record => record.data[ids.space] === 'חדר ישיבות 2')
  const escalated = stored.data.find(record => record.data[ids.space]?.includes('שירותי קומה 2'))
  expect(routine).toBeTruthy()
  expect(escalated).toBeTruthy()

  // Case one: "not applicable" is stored as its own answer and is not the same
  // stored value as "not done", nor is it stored as completed work.
  expect(routine.data[ids.taskSanitary]).toBe(NOT_APPLICABLE)
  expect(routine.data[ids.taskSanitary]).not.toBe(NOT_DONE)
  expect(routine.data[ids.taskSanitary]).not.toBe(DONE)
  expect(routine.data[ids.taskFloors]).toBe(DONE)
  expect(routine.data[ids.notApplicableReason]).toContain('אין כלים סניטריים')
  expect(routine.data[ids.consumables]).toEqual([stockFine])
  expect(routine.data[ids.issueFlag]).toBe(issueNone)
  expect(routine.data[ids.issueDescription] ?? null).toBeNull()
  expect(routine.data[ids.issueUrgency] ?? null).toBeNull()
  expect(routine.data[ids.supervisorReference] ?? null).toBeNull()
  expect(routine.data[ids.skippedReason] ?? null).toBeNull()

  // Case two: the missed task stays missed, the partial task stays partial, and
  // the broken fixture is recorded together with the manual escalation.
  expect(escalated.data[ids.taskSanitary]).toBe(NOT_DONE)
  expect(escalated.data[ids.taskSanitary]).not.toBe(NOT_APPLICABLE)
  expect(escalated.data[ids.taskGlass]).toBe(NOT_DONE)
  expect(escalated.data[ids.taskSurfaces]).toBe(PARTIAL)
  expect(escalated.data[ids.skippedReason]).toContain('היה בשימוש רצוף')
  expect(escalated.data[ids.notApplicableReason] ?? null).toBeNull()
  expect(escalated.data[ids.issueFlag]).toBe(issueFound)
  expect(escalated.data[ids.issueDescription]).toContain('דולף ברציפות')
  expect(escalated.data[ids.issueUrgency]).toBe(urgencyBlocking)
  expect(escalated.data[ids.issueEscalation]).toBe(escalationSpoken)
  expect(escalated.data[ids.issueEscalation]).not.toBe(escalationPending)
  expect(escalated.data[ids.supervisorReference]).toBe('קריאה 2026-114')
  expect(escalated.data[ids.consumables]).toEqual([stockPaper, stockSoap])
  expect(escalated.data[ids.consumables]).not.toContain(stockFine)
  // Nothing stored is a chemical instruction, a certification or a price.
  const answered = Object.keys(escalated.data).filter(key => key.startsWith('fc-'))
  expect(answered.filter(key => /dosage|dilut|chemical|certif|payment|price|invoice/i.test(key))).toHaveLength(0)
  expect(answered).toContain(ids.taskSanitary)
  expect(answered).toContain(ids.issueEscalation)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [DONE, NOT_DONE, NOT_APPLICABLE, PARTIAL, stockFine, issueFound]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const routineRow = rows.find(row => row.includes('חדר ישיבות 2'))
  const escalatedRow = rows.find(row => row.includes('שירותי קומה 2'))
  expect(routineRow).toBeTruthy()
  expect(escalatedRow).toBeTruthy()
  // Neither record inherits the other's statuses, reasons, stock or issue.
  expect(routineRow).toContain(NOT_APPLICABLE)
  expect(routineRow).toContain(stockFine)
  expect(routineRow).toContain(issueNone)
  expect(routineRow).not.toContain('דולף ברציפות')
  expect(routineRow).not.toContain('קריאה 2026-114')
  expect(routineRow).not.toContain('היה בשימוש רצוף')
  expect(escalatedRow).toContain(NOT_DONE)
  expect(escalatedRow).toContain(PARTIAL)
  expect(escalatedRow).toContain(escalationSpoken)
  expect(escalatedRow).not.toContain('אין כלים סניטריים')
  expect(escalatedRow).not.toContain(stockFine)
  // The export keeps a column per task, so a reader can tell which task was
  // skipped rather than reading a single summary verdict.
  const header = rows[0]
  expect(header).toContain('ניקוי כלים סניטריים')
  expect(header).toContain('ניקוי זכוכית, מראות ומחיצות')
  expect(header).toContain('סיבה למשימה שלא בוצעה')
  expect(header).toContain('למה משימה סומנה כלא רלוונטית')
  // No exported column claims a certification, a chemical instruction or an
  // automatic escalation.
  expect(header).not.toMatch(/תעודת ניקיון|אישור חיטוי|מינון|מיהול|עומד בתקן|נשלחה התראה/)
  await test.info().attach('facility-cleaning-checklist-export.csv', { body: csv, contentType: 'text/csv' })
  // A third visit in which every single task was skipped is still accepted, so
  // a genuinely failed visit can be recorded truthfully instead of hidden.
  const allSkipped = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.space]: 'מטבחון קומה 3',
      [ids.taskFloors]: NOT_DONE, [ids.taskSurfaces]: NOT_DONE,
      [ids.taskSanitary]: NOT_DONE, [ids.taskWaste]: NOT_DONE,
      [ids.taskGlass]: NOT_DONE, [ids.taskRestock]: NOT_DONE,
      [ids.skippedReason]: 'לא הייתה גישה לקומה בגלל עבודות חשמל',
      [ids.issueFlag]: issueFound,
      [ids.issueDescription]: 'הקומה נסגרה לעבודות ולא ניתן היה להיכנס',
      [ids.issueEscalation]: escalationPending,
    },
  })
  expect(allSkipped.ok()).toBe(true)
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains cleaning checklist intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`cleaning-checklist-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת צק ליסט ניקיון')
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
  const created = page.waitForResponse(response => response.url() === `${apiBase}/open/forms` && response.request().method() === 'POST')
  await page.getByTestId('save-form-button').click()
  const createdResponse = await created
  expect(createdResponse.ok()).toBe(true)
  const { form } = await createdResponse.json()
  owned.push({ id: form.id, token })
  expectDefaults(form)
  expect(createdResponse.request().postDataJSON().template_source.slug).toBe(slug)
})
