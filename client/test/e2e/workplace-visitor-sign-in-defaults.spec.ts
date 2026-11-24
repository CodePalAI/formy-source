import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'workplace-visitor-sign-in-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  direction: 'vis-direction',
  site: 'vis-site',
  reference: 'vis-reference',
  visitorName: 'vis-visitor-name',
  company: 'vis-company',
  contact: 'vis-contact',
  host: 'vis-host',
  hostTeam: 'vis-host-team',
  purpose: 'vis-purpose',
  eventTime: 'vis-event-time',
  hostApproval: 'vis-host-approval',
  assistance: 'vis-assistance',
  policyVersion: 'vis-policy-version',
  policyAck: 'vis-policy-ack',
  hostReview: 'vis-host-review',
  signature: 'vis-signature',
  notes: 'vis-notes',
}
const checkIn = 'כניסה לאתר'
const preapproved = 'הביקור תואם מראש מול המארח/ת'
const awaitingHost = 'ממתין לאישור המארח/ת בקבלה'
const reviewPending = 'טרם נבדק בידי המארח/ת'
const noAssistance = 'אין צורך בליווי או בסיוע'
const submit = 'שמירת רישום הביקור'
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

// The visit moment is a popover calendar with a time picker, not a typed input.
// In dateTime mode the calendar re-renders around the time picker, so the day
// has to be confirmed on the trigger before the hour is touched: setting the
// time mid-update drops the date entirely.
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

type Visit = {
  direction: string, site: string, visitorName: string, host: string,
  purpose: string, day: number, hour: number, hostApproval: string,
  assistance: string, reference?: string, company?: string, contact?: string,
  hostTeam?: string, policyVersion?: string, policyAck?: string, notes?: string,
}

async function fillVisit(page: Page, visit: Visit) {
  await ready(page)
  await page.locator(`input[id="${ids.site}"]`).fill(visit.site)
  if (visit.reference) await page.locator(`input[id="${ids.reference}"]`).fill(visit.reference)
  await page.locator(`input[id="${ids.visitorName}"]`).fill(visit.visitorName)
  if (visit.company) await page.locator(`input[id="${ids.company}"]`).fill(visit.company)
  if (visit.contact) await page.locator(`input[id="${ids.contact}"]`).fill(visit.contact)
  await page.locator(`input[id="${ids.host}"]`).fill(visit.host)
  if (visit.hostTeam) await page.locator(`input[id="${ids.hostTeam}"]`).fill(visit.hostTeam)
  await pickDateTime(page, ids.eventTime, visit.day, visit.hour)
  if (visit.policyVersion) await page.locator(`input[id="${ids.policyVersion}"]`).fill(visit.policyVersion)
  if (visit.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(visit.notes)
  const selects: Array<readonly [string, string]> = [
    [ids.direction, visit.direction], [ids.purpose, visit.purpose],
    [ids.hostApproval, visit.hostApproval], [ids.assistance, visit.assistance],
  ]
  if (visit.policyAck) selects.push([ids.policyAck, visit.policyAck])
  for (const [id, value] of selects) await choose(page, id, value)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(17)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(17)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.direction, ids.site, ids.visitorName, ids.host, ids.purpose,
    ids.eventTime, ids.hostApproval, ids.assistance,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion starts in the schema: a responsible host is required,
  // while company and contact details are not.
  expect(byId[ids.host].required).toBe(true)
  expect(byId[ids.company].required).toBe(false)
  expect(byId[ids.contact].required).toBe(false)
  // Approval is an explicit answer, never a consequence of saving the record.
  expect(byId[ids.hostApproval].select.options.map(option => option.name)).toContain(awaitingHost)
  // No file field exists, so no ID scan or photo is collected by default.
  expect(form.properties.filter(field => field.type === 'files')).toHaveLength(0)
  expect(byId[ids.signature]).toMatchObject({ type: 'signature', required: false })
  expect(byId[ids.hostReview]).toMatchObject({ type: 'select', required: false })
  expect(byId[ids.eventTime].with_time).toBe(true)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a routine office visit and a delivery awaiting host approval', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(8)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('אתר או מיקום')
  expect(html).toContain(checkIn)
  // The payload escapes "/" as \u002F, so labels carrying a gendered suffix are
  // matched on the slash-free part that carries the meaning.
  expect(html).toContain('ממתין לאישור המארח')
  expect(html).toContain('application/ld+json')
  // The public page never sells the form as access control or a roll call.
  expect(html).not.toContain('אישור כניסה אוטומטי')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/מבקרים/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillVisit(page, {
    direction: checkIn, site: 'משרדי דוגמה, קומה 3', visitorName: 'אורח דוגמה',
    host: 'מארחת דוגמה', purpose: 'פגישה מתואמת', day: 10, hour: 9,
    hostApproval: preapproved, assistance: noAssistance,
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
    [ids.direction]: checkIn, [ids.site]: 'משרדי דוגמה, קומה 3',
    [ids.visitorName]: 'אורח דוגמה', [ids.host]: 'מארחת דוגמה',
    [ids.purpose]: 'פגישה מתואמת', [ids.eventTime]: '2026-09-10 09:00',
    [ids.hostApproval]: preapproved, [ids.assistance]: noAssistance,
  }
  for (const [override, invalidId] of [
    // A record with no direction cannot say whether it is an arrival.
    [{ [ids.direction]: undefined }, ids.direction],
    [{ [ids.site]: undefined }, ids.site],
    [{ [ids.visitorName]: undefined }, ids.visitorName],
    // The responsible host is the point of the record.
    [{ [ids.host]: undefined }, ids.host],
    [{ [ids.purpose]: undefined }, ids.purpose],
    [{ [ids.eventTime]: undefined }, ids.eventTime],
    // Approval state and access need are stated, never inferred from a save.
    [{ [ids.hostApproval]: undefined }, ids.hostApproval],
    [{ [ids.assistance]: undefined }, ids.assistance],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.hostApproval]: 'vis-approval-pending' }, ids.hostApproval],
    [{ [ids.direction]: 'vis-direction-in' }, ids.direction],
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
    // visitor with no company, contact or signature can still sign in.
    for (const optional of [
      ids.reference, ids.company, ids.contact, ids.hostTeam, ids.policyVersion,
      ids.policyAck, ids.hostReview, ids.signature, ids.notes,
    ]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two synthetic cases, submitted from two viewports: a routine
  // office visitor who gives no company or contact details, and a delivery
  // visitor whose access still needs the host's separate approval.
  const visits: Array<Visit & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      direction: checkIn, site: 'משרדי דוגמה, קומה 3', reference: 'VISIT-DEMO-204',
      visitorName: 'אורח דוגמה', host: 'מארחת דוגמה', hostTeam: 'צוות דוגמה',
      purpose: 'פגישה מתואמת', day: 14, hour: 10,
      hostApproval: preapproved, assistance: noAssistance,
      policyVersion: 'נוהל מבקרים גרסה 2, ינואר 2026',
      policyAck: 'המבקר/ת אישר/ה שקרא/ה את הנוהל',
    },
    {
      viewport: { width: 1280, height: 900 },
      direction: checkIn, site: 'משרדי דוגמה, מחסן אחורי', reference: 'VISIT-DEMO-205',
      visitorName: 'שליח דוגמה', company: 'שירותי שליחויות דוגמה',
      contact: '000-0000000', host: 'אחראי מחסן דוגמה', hostTeam: 'לוגיסטיקה דוגמה',
      purpose: 'משלוח או איסוף', day: 14, hour: 11,
      hostApproval: awaitingHost, assistance: 'נדרש ליווי בשטח האתר',
      notes: 'הכניסה לאזור המחסן דורשת אישור נפרד של האחראי',
    },
  ]
  for (const [index, visit] of visits.entries()) {
    const context = await browser.newContext({ viewport: visit.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.site}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.site}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.host}"]`)).toHaveAttribute('aria-invalid', 'true')
      // The validation alert stays on screen and covers the middle of a narrow
      // viewport, including the calendar popover; a reload clears it and
      // returns the respondent to an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.site}"]`)).toHaveValue('')
    }
    await fillVisit(respondent, visit)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('visitor-sign-in-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to imply an
    // access grant, a badge or a verified presence.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('אינה אישור כניסה')
    await expect(success).toContainText('אינה ראיה שמישהו נמצא בבניין')
    await expect(success).not.toContainText('הכניסה אושרה')
    await expect(success).not.toContainText('התג הונפק')
    await context.close()
  }

  const records = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.meta.total).toBe(2)
  expect(new Set(records.data.map(record => record.id)).size).toBe(2)

  // Case one: the routine office visit. The host and purpose are recorded
  // while no company, contact details or identity document exist at all.
  const routine = records.data.find(record => record.data[ids.reference] === 'VISIT-DEMO-204')
  expect(routine.data[ids.host]).toBe('מארחת דוגמה')
  expect(routine.data[ids.purpose]).toBe('פגישה מתואמת')
  expect(routine.data[ids.direction]).toBe(checkIn)
  expect(routine.data[ids.eventTime]).toBeTruthy()
  expect(routine.data[ids.company] ?? null).toBeNull()
  expect(routine.data[ids.contact] ?? null).toBeNull()
  expect(routine.data[ids.signature] ?? null).toBeNull()
  // Saving is not a verification: the host review stays unanswered.
  expect(routine.data[ids.hostReview] ?? null).toBeNull()

  // Case two: the delivery visit, still waiting for the host's approval. The
  // record exists and the approval does not.
  const delivery = records.data.find(record => record.data[ids.reference] === 'VISIT-DEMO-205')
  expect(delivery.data[ids.purpose]).toBe('משלוח או איסוף')
  expect(delivery.data[ids.hostApproval]).toBe(awaitingHost)
  expect(delivery.data[ids.hostApproval]).not.toBe(preapproved)
  expect(delivery.data[ids.assistance]).toBe('נדרש ליווי בשטח האתר')
  expect(delivery.data[ids.notes]).toContain('אישור נפרד')
  expect(delivery.data[ids.hostReview] ?? null).toBeNull()
  // The two visits stay independently visible and do not affect each other.
  expect(routine.data[ids.hostApproval]).toBe(preapproved)
  expect(delivery.data[ids.reference]).not.toBe(routine.data[ids.reference])
  // Nothing the template stores is an access grant, a badge, an identity
  // document or a presence state. (The platform's own submission `status` key
  // is not a template answer and is excluded.)
  const answered = Object.keys(delivery.data).filter(key => key.startsWith('vis-'))
  expect(answered.filter(key => /badge|access|granted|id_number|passport|present|onsite|status/i.test(key))).toHaveLength(0)
  expect(answered).toContain(ids.hostApproval)
  expect(answered).toContain(ids.host)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of ['VISIT-DEMO-204', 'VISIT-DEMO-205', preapproved, awaitingHost, 'משלוח או איסוף']) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const routineRow = rows.find(row => row.includes('VISIT-DEMO-204'))
  const deliveryRow = rows.find(row => row.includes('VISIT-DEMO-205'))
  expect(routineRow).toBeTruthy()
  expect(deliveryRow).toBeTruthy()
  // The delivery is exported as still awaiting approval, and the routine visit
  // is not upgraded or downgraded by the record next to it.
  expect(deliveryRow).toContain(awaitingHost)
  expect(deliveryRow).not.toContain(preapproved)
  expect(routineRow).toContain(preapproved)
  expect(routineRow).not.toContain(awaitingHost)
  // Neither row was reviewed by a host merely because it was submitted.
  expect(csv).not.toContain('המארח/ת אישר/ה את הרישום')
  // No exported column claims an access grant, an ID document or presence.
  const header = rows[0]
  expect(header).not.toMatch(/תעודת זהות|אישור כניסה|נוכחות בבניין|מספר תג/)
  expect(header).toContain('המארח/ת מטעם הארגון')
  await test.info().attach('visitor-sign-in-export.csv', { body: csv, contentType: 'text/csv' })
  // The optional host review exists for the organisation to fill later, and
  // starts from "not yet reviewed" rather than from an approval.
  const reviewed = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: { ...valid, [ids.reference]: 'VISIT-DEMO-206', [ids.hostReview]: reviewPending },
  })
  expect(reviewed.ok()).toBe(true)
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains visitor sign-in intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`visitor-sign-in-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת אחראי קבלה')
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
