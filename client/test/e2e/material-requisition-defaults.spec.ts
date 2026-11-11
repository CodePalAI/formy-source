import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'material-requisition-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  reference: 'req-reference',
  date: 'req-date',
  requester: 'req-requester',
  team: 'req-team',
  project: 'req-project',
  material: 'req-material',
  partNumber: 'req-part-number',
  quantity: 'req-quantity',
  unit: 'req-unit',
  neededBy: 'req-needed-by',
  urgency: 'req-urgency',
  collectionMode: 'req-collection-mode',
  location: 'req-location',
  purpose: 'req-purpose',
  substitute: 'req-substitute',
  substituteNotes: 'req-substitute-notes',
  reviewer: 'req-reviewer',
  decision: 'req-decision',
  decisionNotes: 'req-decision-notes',
  fulfillmentStatus: 'req-fulfillment-status',
  fulfillmentReference: 'req-fulfillment-reference',
  specFile: 'req-spec-file',
  notes: 'req-notes',
}
const submit = 'שליחת דרישת החומרים'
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
// to go through the picker. Neither date here carries a time picker.
async function pickDate(page: Page, id: string, day: number) {
  const trigger = page.locator(`button[id="${id}"]`)
  const dayShown = new RegExp(`\\b0?${day}\\b`)
  // Selecting a day closes the popover, and clicking an already-selected day
  // clears it, so a retry that re-clicks blindly oscillates and never recovers:
  // every attempt starts by accepting a value that is already on the trigger.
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
    throw new Error(`pickDate(${id}, day ${day}) failed at ${page.url()}, trigger "${await trigger.innerText().catch(() => '?')}"\n${error.message}`)
  })
  await page.keyboard.press('Escape')
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
}

type Request = {
  reference: string, project: string, material: string, quantity: string,
  unit: string, collectionMode: string, location: string, purpose: string,
  substitute: string, decision: string, fulfillmentStatus: string,
  team?: string, partNumber?: string, urgency?: string,
  substituteNotes?: string, reviewer?: string, decisionNotes?: string,
  fulfillmentReference?: string, notes?: string,
}

async function fillRequest(page: Page, entry: Request) {
  await ready(page)
  await page.locator(`input[id="${ids.reference}"]`).fill(entry.reference)
  await pickDate(page, ids.date, 15)
  await page.locator(`input[id="${ids.requester}"]`).fill('בדיקת מנהל עבודה')
  if (entry.team) await page.locator(`input[id="${ids.team}"]`).fill(entry.team)
  await page.locator(`input[id="${ids.project}"]`).fill(entry.project)
  await page.locator(`input[id="${ids.material}"]`).fill(entry.material)
  if (entry.partNumber) await page.locator(`input[id="${ids.partNumber}"]`).fill(entry.partNumber)
  await page.locator(`input[id="${ids.quantity}"]`).fill(entry.quantity)
  await pickDate(page, ids.neededBy, 22)
  await page.locator(`input[id="${ids.location}"]`).fill(entry.location)
  await page.locator(`textarea[id="${ids.purpose}"]`).fill(entry.purpose)
  if (entry.substituteNotes) await page.locator(`textarea[id="${ids.substituteNotes}"]`).fill(entry.substituteNotes)
  if (entry.reviewer) await page.locator(`input[id="${ids.reviewer}"]`).fill(entry.reviewer)
  if (entry.decisionNotes) await page.locator(`textarea[id="${ids.decisionNotes}"]`).fill(entry.decisionNotes)
  if (entry.fulfillmentReference) await page.locator(`input[id="${ids.fulfillmentReference}"]`).fill(entry.fulfillmentReference)
  if (entry.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(entry.notes)
  const choices = [entry.unit, entry.collectionMode, entry.substitute, entry.decision, entry.fulfillmentStatus]
  if (entry.urgency) choices.push(entry.urgency)
  for (const label of choices) await page.getByText(label, { exact: true }).click()
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(23)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(23)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.reference, ids.date, ids.requester, ids.project, ids.material,
    ids.quantity, ids.unit, ids.neededBy, ids.collectionMode, ids.location,
    ids.purpose, ids.substitute, ids.decision, ids.fulfillmentStatus,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion: an actionable request states the item, how much, in
  // which unit, by when and where it has to arrive.
  expect(byId[ids.quantity].type).toBe('number')
  expect(byId[ids.unit].required).toBe(true)
  expect(byId[ids.unit].select.options.map(option => option.name))
    .toEqual(['יחידות', 'מטרים', 'מטרים רבועים', 'קילוגרם', 'ליטר', 'שקים', 'אריזות'])
  expect(byId[ids.neededBy].type).toBe('date')
  expect(byId[ids.neededBy].prefill_today ?? false).toBe(false)
  // The approval decision and the actual issue are two separate required
  // fields, so an approved request can never read as material that moved.
  expect(byId[ids.decision].select.options.map(option => option.name)).toEqual([
    'ממתינה להחלטה', 'אושרה לניפוק מהמלאי', 'אושרה לרכש מספק',
    'אושרה בשינוי כמות או מועד', 'נדחתה',
  ])
  expect(byId[ids.fulfillmentStatus].select.options.map(option => option.name))
    .toEqual(['טרם נופק', 'נופק חלקית', 'נופק במלואו מהמלאי', 'הוזמן מספק, טרם התקבל'])
  expect(byId[ids.decision].id).not.toBe(byId[ids.fulfillmentStatus].id)
  // The fulfilment reference documents an event elsewhere and never causes one.
  expect(byId[ids.fulfillmentReference].required).toBe(false)
  // Substitution policy is decided by the requester up front, and free text
  // beside it decides nothing.
  expect(byId[ids.substitute].required).toBe(true)
  expect(byId[ids.substitute].select.options.map(option => option.name))
    .toEqual(['תחליף שווה ערך מאושר', 'רק הפריט המדויק שצוין', 'תחליף רק לאחר אישור המבקש'])
  expect(byId[ids.substituteNotes].required).toBe(false)
  // No signature keeps the free path intact; the one upload stays optional.
  expect(form.properties.some(field => field.type === 'signature')).toBe(false)
  expect(form.properties.filter(field => field.type === 'files').map(field => field.required)).toEqual([false])
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, an approved substitute request and a revised-quantity request with real export', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(14)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('אסמכתת הדרישה')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/דריש|חומרים/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillRequest(page, {
    reference: 'MR-DEMO-000', project: 'בדיקת תצוגה מקדימה',
    material: 'פריט לבדיקה', quantity: '5', unit: 'יחידות',
    collectionMode: 'איסוף עצמי מהמחסן', location: 'מחסן בדיקה',
    purpose: 'בדיקת תצוגה מקדימה בלבד', substitute: 'רק הפריט המדויק שצוין',
    decision: 'ממתינה להחלטה', fulfillmentStatus: 'טרם נופק',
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
    [ids.reference]: 'MR-DEMO-900', [ids.date]: '2026-09-15',
    [ids.requester]: 'בדיקת מנהל עבודה', [ids.project]: 'אתר בדיקה',
    [ids.material]: 'פריט לבדיקה', [ids.quantity]: 5, [ids.unit]: 'יחידות',
    [ids.neededBy]: '2026-09-22', [ids.collectionMode]: 'איסוף עצמי מהמחסן',
    [ids.location]: 'מחסן בדיקה', [ids.purpose]: 'בדיקה בלבד',
    [ids.substitute]: 'רק הפריט המדויק שצוין',
    [ids.decision]: 'ממתינה להחלטה', [ids.fulfillmentStatus]: 'טרם נופק',
  }
  for (const [override, invalidId] of [
    // A quantity without its unit cannot be read, so the unit is not droppable.
    [{ [ids.unit]: undefined }, ids.unit],
    // Without a decision a request would read as approved by omission.
    [{ [ids.decision]: undefined }, ids.decision],
    // Without a fulfilment status an approval would read as issued material.
    [{ [ids.fulfillmentStatus]: undefined }, ids.fulfillmentStatus],
    [{ [ids.location]: undefined }, ids.location],
    [{ [ids.quantity]: undefined }, ids.quantity],
    [{ [ids.substitute]: undefined }, ids.substitute],
    [{ [ids.neededBy]: undefined }, ids.neededBy],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.decision]: 'req-decision-pending' }, ids.decision],
    [{ [ids.fulfillmentStatus]: 'req-fulfillment-none' }, ids.fulfillmentStatus],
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
    for (const optional of [
      ids.team, ids.partNumber, ids.urgency, ids.substituteNotes, ids.reviewer,
      ids.decisionNotes, ids.fulfillmentReference, ids.specFile, ids.notes,
    ]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two independent cases, submitted from two viewports: a request
  // approved for issue with an equivalent substitute, and a request for an
  // unavailable material approved with a revised quantity and date.
  const entries: Array<Request & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      reference: 'MR-DEMO-4410', team: 'צוות גמר', project: 'אתר הדגמה, בניין ב',
      material: 'לוח גבס עמיד רטיבות 12.5 מ"מ', partNumber: 'GB-125-WR',
      quantity: '40', unit: 'יחידות', urgency: 'רגילה, לפי מועד הצורך',
      collectionMode: 'אספקה לאתר או לעמדה', location: 'שער צפוני, קומה 2',
      purpose: 'השלמת חיפוי בחדרים רטובים לפי תוכנית הגמר',
      substitute: 'תחליף שווה ערך מאושר',
      substituteNotes: 'תחליף בעובי זהה ובעמידות רטיבות זהה מתקבל',
      reviewer: 'בדיקת מנהל רכש', decision: 'אושרה לניפוק מהמלאי',
      decisionNotes: 'נופק תחליף שווה ערך של יצרן אחר, מלאי זמין',
      fulfillmentStatus: 'נופק במלואו מהמלאי',
      fulfillmentReference: 'תעודת ניפוק בדיקה 5581',
    },
    {
      viewport: { width: 1280, height: 900 },
      reference: 'MR-DEMO-4411', team: 'צוות גמר', project: 'אתר הדגמה, בניין ב',
      material: 'פרופיל מגולוון C-75', partNumber: 'PR-C75',
      quantity: '120', unit: 'מטרים', urgency: 'דחופה, העבודה מעוכבת',
      collectionMode: 'אספקה לאתר או לעמדה', location: 'שער צפוני, קומה 2',
      purpose: 'שלד למחיצות גבס באגף המזרחי',
      substitute: 'רק הפריט המדויק שצוין',
      reviewer: 'בדיקת מנהל רכש', decision: 'אושרה בשינוי כמות או מועד',
      decisionNotes: 'במלאי 60 מטר בלבד, אושרו 60 מטר כעת והיתרה למועד מאוחר יותר',
      fulfillmentStatus: 'נופק חלקית',
    },
  ]
  for (const [index, entry] of entries.entries()) {
    const context = await browser.newContext({ viewport: entry.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.material}"]`)).toHaveAttribute('aria-invalid', 'true')
    }
    await fillRequest(respondent, entry)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('requisition-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to imply that an
    // order was placed, that stock was reserved or that a budget was approved.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('השמירה מתעדת בקשה בלבד')
    await expect(success).toContainText('אין בה הזמנה מספק')
    await expect(success).not.toContainText('ההזמנה בוצעה')
    await expect(success).not.toContainText('המלאי עודכן')
    await context.close()
  }

  // The follow-up on the partially issued request: the balance was ordered from
  // a supplier the next day. It is a new record carrying the same reference and
  // it leaves the original exactly as it was submitted.
  const followUp = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.reference]: 'MR-DEMO-4411', [ids.date]: '2026-09-16',
      [ids.project]: 'אתר הדגמה, בניין ב', [ids.material]: 'פרופיל מגולוון C-75',
      [ids.quantity]: 60, [ids.unit]: 'מטרים', [ids.neededBy]: '2026-09-29',
      [ids.collectionMode]: 'אספקה לאתר או לעמדה',
      [ids.location]: 'שער צפוני, קומה 2',
      [ids.purpose]: 'יתרת השלד למחיצות הגבס באגף המזרחי',
      [ids.substitute]: 'רק הפריט המדויק שצוין',
      [ids.reviewer]: 'בדיקת מנהל רכש', [ids.decision]: 'אושרה לרכש מספק',
      [ids.decisionNotes]: 'היתרה הוזמנה מספק, ההזמנה עצמה נעשית מחוץ לטופס',
      [ids.fulfillmentStatus]: 'הוזמן מספק, טרם התקבל',
      [ids.fulfillmentReference]: 'הזמנת רכש בדיקה 7742',
    },
  })
  expect(followUp.ok()).toBe(true)

  const records = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.meta.total).toBe(3)
  expect(new Set(records.data.map(record => record.id)).size).toBe(3)
  expect(records.data.filter(record => record.data[ids.reference].startsWith('MR-DEMO-44'))).toHaveLength(3)

  // Case one: an approved substitute that was actually issued. The stored
  // quantity and its unit are read together, and both the decision and the
  // issue are recorded explicitly rather than inferred from one another.
  const issued = records.data.find(record => record.data[ids.reference] === 'MR-DEMO-4410')
  expect(Number(issued.data[ids.quantity])).toBe(40)
  expect(issued.data[ids.unit]).toBe('יחידות')
  expect(issued.data[ids.substitute]).toBe('תחליף שווה ערך מאושר')
  expect(issued.data[ids.decision]).toBe('אושרה לניפוק מהמלאי')
  expect(issued.data[ids.fulfillmentStatus]).toBe('נופק במלואו מהמלאי')
  expect(issued.data[ids.fulfillmentReference]).toContain('5581')

  // Case two: an unavailable material approved with a revised quantity. The
  // original requested quantity is stored unchanged, the change lives in the
  // decision note, nothing reads as fully issued, and no fulfilment reference
  // was invented for material that never moved in full.
  const revised = records.data.find(record => record.data[ids.reference] === 'MR-DEMO-4411'
    && record.data[ids.decision] === 'אושרה בשינוי כמות או מועד')
  expect(Number(revised.data[ids.quantity])).toBe(120)
  expect(revised.data[ids.unit]).toBe('מטרים')
  expect(revised.data[ids.decisionNotes]).toContain('60')
  expect(revised.data[ids.fulfillmentStatus]).toBe('נופק חלקית')
  expect(revised.data[ids.fulfillmentStatus]).not.toBe('נופק במלואו מהמלאי')
  expect(revised.data[ids.fulfillmentReference] ?? null).toBeNull()

  // The supplier follow-up is a separate record; the revised one is untouched.
  const ordered = records.data.find(record => record.data[ids.decision] === 'אושרה לרכש מספק')
  expect(ordered.id).not.toBe(revised.id)
  expect(ordered.data[ids.reference]).toBe(revised.data[ids.reference])
  expect(Number(ordered.data[ids.quantity])).toBe(60)
  expect(ordered.data[ids.fulfillmentStatus]).toBe('הוזמן מספק, טרם התקבל')
  expect(ordered.data[ids.fulfillmentStatus]).not.toBe('נופק במלואו מהמלאי')
  expect(Number(revised.data[ids.quantity])).toBe(120)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [
    'MR-DEMO-4410', 'MR-DEMO-4411', 'GB-125-WR', 'PR-C75', 'מטרים',
    'נופק חלקית', 'הוזמן מספק, טרם התקבל', 'אושרה בשינוי כמות או מועד', '120',
  ]) {
    expect(csv).toContain(text)
  }
  // A request that was only partly issued and one that is merely on order do
  // not read anywhere in the export as issued in full or as received material.
  for (const marker of ['נופק חלקית', 'הוזמן מספק, טרם התקבל']) {
    const line = csv.split('\n').find(row => row.includes(marker))
    expect(line).toBeTruthy()
    expect(line).not.toContain('נופק במלואו מהמלאי')
    expect(line).not.toContain('אושרה לניפוק מהמלאי')
  }
  await test.info().attach('requisition-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains material requisition intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`requisition-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מנהל רכש חדש')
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
