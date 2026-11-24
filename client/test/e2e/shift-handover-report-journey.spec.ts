import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'shift-handover-report-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  site: 'shift-handover-site-team',
  reference: 'shift-handover-reference',
  date: 'shift-handover-date',
  slot: 'shift-handover-slot',
  outgoing: 'shift-handover-outgoing-supervisor',
  incoming: 'shift-handover-incoming-team',
  completed: 'shift-handover-completed-summary',
  equipmentState: 'shift-handover-equipment-state',
  equipmentDetails: 'shift-handover-equipment-details',
  openTasks: 'shift-handover-open-tasks',
  openTaskDetails: 'shift-handover-open-task-details',
  priority: 'shift-handover-priority',
  nextOwner: 'shift-handover-next-owner',
  incidents: 'shift-handover-incidents',
  constraints: 'shift-handover-constraints',
  acknowledgedBy: 'shift-handover-acknowledged-by',
  notes: 'shift-handover-notes',
}
const requiredIds = [
  ids.site, ids.reference, ids.date, ids.slot, ids.outgoing,
  ids.incoming, ids.completed, ids.equipmentState, ids.openTasks,
]
const owned: Array<{ id: number, token: string }> = []
test.setTimeout(240_000)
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
  ), { timeout: 60_000 }).toBe(false)
  for (const name of ['דילוג על הסיור', 'הכרחיות בלבד']) {
    const button = page.getByRole('button', { name, exact: true })
    if (await button.isVisible()) await button.click()
  }
}

async function pickDate(page: Page, day: number) {
  const trigger = page.locator(`button[id="${ids.date}"]`)
  await trigger.click()
  await page.locator('.vc-day:not(.is-not-in-month) .vc-day-content')
    .filter({ hasText: new RegExp(`^${day}$`) }).first().click()
  await expect(trigger).toContainText(new RegExp(`\\b0?${day}\\b`))
}

type Handover = {
  reference: string, slot: string, completed: string, equipment: string,
  openTasks: string, equipmentDetails?: string, openTaskDetails?: string,
  priority?: string, nextOwner?: string, constraints?: string,
}

async function fillHandover(page: Page, handover: Handover, day: number) {
  await ready(page)
  await page.locator(`input[id="${ids.site}"]`).fill('מפעל הדוגמה, קו אריזה 2')
  await page.locator(`input[id="${ids.reference}"]`).fill(handover.reference)
  await pickDate(page, day)
  await page.getByText(handover.slot, { exact: true }).click()
  await page.locator(`input[id="${ids.outgoing}"]`).fill('בדיקת מנהל יוצא')
  await page.locator(`input[id="${ids.incoming}"]`).fill('משמרת לילה, בדיקת מנהל נכנס')
  await page.locator(`textarea[id="${ids.completed}"]`).fill(handover.completed)
  await page.getByText(handover.equipment, { exact: true }).click()
  await page.getByText(handover.openTasks, { exact: true }).click()
  if (handover.equipmentDetails) await page.locator(`textarea[id="${ids.equipmentDetails}"]`).fill(handover.equipmentDetails)
  if (handover.openTaskDetails) await page.locator(`textarea[id="${ids.openTaskDetails}"]`).fill(handover.openTaskDetails)
  if (handover.priority) await page.getByText(handover.priority, { exact: true }).click()
  if (handover.nextOwner) await page.locator(`input[id="${ids.nextOwner}"]`).fill(handover.nextOwner)
  if (handover.constraints) await page.locator(`textarea[id="${ids.constraints}"]`).fill(handover.constraints)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(18)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(18)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual(requiredIds)
  const state = form.properties.find(field => field.id === ids.equipmentState)
  expect(state.select.options.map(option => option.name)).toEqual([
    'הכול תקין ופועל כרגיל',
    'פועל בהגבלה או בתפוקה חלקית',
    'ציוד או תהליך אינם זמינים',
    'לא נבדק במשמרת הזו',
  ])
  expect(form.properties.find(field => field.id === ids.openTasks).select.options.map(option => option.name))
    .toEqual(['לא, אין משימות פתוחות', 'כן, יש משימות פתוחות'])
  // The carried item and its owner are their own fields, so they can be read
  // without reading the completed-work summary.
  for (const id of [ids.openTaskDetails, ids.priority, ids.nextOwner]) {
    expect(form.properties.find(field => field.id === id).required ?? false).toBe(false)
  }
  for (const field of form.properties) {
    expect(field.prefill ?? null).toBeNull()
    expect(field.prefill_today ?? false).toBe(false)
  }
  // No signature and no upload, so the flow stays inside the free plan.
  expect(form.properties.some(field => field.type === 'signature')).toBe(false)
  expect(form.properties.some(field => field.type === 'files')).toBe(false)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a quiet shift and a carried-over urgent task with real export', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(9)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('מצב הציוד והתהליך בסוף המשמרת')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/דוח העברת משמרת/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /אינה אישור קבלה של המשמרת הנכנסת/)

  await fillHandover(page, {
    reference: 'SH-DEMO-00', slot: 'בוקר', completed: 'בדיקת תצוגה מקדימה',
    equipment: 'הכול תקין ופועל כרגיל', openTasks: 'לא, אין משימות פתוחות',
  }, 15)
  await page.getByRole('button', { name: 'שמירת דוח המשמרת', exact: true }).click()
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
    [ids.site]: 'מפעל הדוגמה', [ids.reference]: 'SH-DEMO-31', [ids.date]: '2026-09-08',
    [ids.slot]: 'בוקר', [ids.outgoing]: 'בדיקת מנהל יוצא', [ids.incoming]: 'משמרת ערב',
    [ids.completed]: 'כל ההזמנות שתוכננו הושלמו', [ids.equipmentState]: 'הכול תקין ופועל כרגיל',
    [ids.openTasks]: 'לא, אין משימות פתוחות',
  }
  for (const [override, invalidId] of [
    [{ [ids.incoming]: undefined }, ids.incoming],
    [{ [ids.completed]: undefined }, ids.completed],
    // A blank equipment state would let an unchecked machine read as a working
    // one, and a blank open-task answer would hide a carried item.
    [{ [ids.equipmentState]: undefined }, ids.equipmentState],
    [{ [ids.openTasks]: undefined }, ids.openTasks],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than quietly stored as a new value.
    [{ [ids.openTasks]: 'open-tasks-none' }, ids.openTasks],
    [{ [ids.equipmentState]: 'equipment-normal' }, ids.equipmentState],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    expect(errors).toHaveProperty(invalidId)
    for (const optional of [
      ids.equipmentDetails, ids.openTaskDetails, ids.priority, ids.nextOwner,
      ids.incidents, ids.constraints, ids.acknowledgedBy, ids.notes,
    ]) expect(errors).not.toHaveProperty(optional)
  }

  // The ticket's two synthetic cases: a normal shift that closes clean, and a
  // shift that ends with equipment down and an urgent task handed to a new owner.
  const cases: Array<Handover & { viewport: { width: number, height: number }, keyboard: boolean }> = [
    {
      viewport: { width: 1280, height: 900 }, keyboard: false,
      reference: 'SH-DEMO-31', slot: 'בוקר',
      completed: 'כל ההזמנות שתוכננו למשמרת הושלמו ונארזו, הקו נוקה בסוף המשמרת',
      equipment: 'הכול תקין ופועל כרגיל', openTasks: 'לא, אין משימות פתוחות',
    },
    {
      viewport: { width: 390, height: 844 }, keyboard: true,
      reference: 'SH-DEMO-32', slot: 'ערב',
      completed: 'הושלמו שתי הזמנות מתוך שלוש; השלישית נעצרה באמצע האריזה',
      equipment: 'ציוד או תהליך אינם זמינים',
      equipmentDetails: 'מכונת האריזה מושבתת מ-19:40 בהמתנה לחלק חילוף, נפתחה קריאת שירות SR-DEMO-88',
      openTasks: 'כן, יש משימות פתוחות',
      openTaskDetails: 'להשלים את אריזת הזמנה ORD-DEMO-4471 מיד עם החלפת החלק, לפי קריאת שירות SR-DEMO-88',
      priority: 'דחוף, לטפל מיד', nextOwner: 'בדיקת אחראי תחזוקה',
      constraints: 'אזור המכונה חסום עד סיום התיקון; לקבלת גישה פנו לאחראי המשמרת',
    },
  ]
  for (const [index, handover] of cases.entries()) {
    const context = await browser.newContext({ viewport: handover.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: 'שמירת דוח המשמרת', exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.completed}"]`)).toHaveAttribute('aria-invalid', 'true')
    }
    await fillHandover(respondent, handover, 8)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await test.info().attach(index ? 'shift-handover-mobile-rtl.png' : 'shift-handover-desktop-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    const submit = respondent.getByRole('button', { name: 'שמירת דוח המשמרת', exact: true })
    if (handover.keyboard) {
      await submit.focus()
      await respondent.keyboard.press('Enter')
    } else {
      await submit.click()
    }
    expect((await submitted).ok()).toBe(true)
    // The success screen has to deny the receipt the reader would assume.
    await expect(respondent.getByText('אין בשמירה הודעה למשמרת הנכנסת', { exact: false })).toBeVisible()
    await expect(respondent.getByText('אין בה אישור שהדוח נקרא או התקבל', { exact: false })).toBeVisible()
    await context.close()
  }

  const records = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.meta.total).toBe(2)
  expect(new Set(records.data.map(record => record.id)).size).toBe(2)
  const rows = records.data.map(record => record.data)
  const quiet = rows.find(row => row[ids.reference] === 'SH-DEMO-31')
  const carried = rows.find(row => row[ids.reference] === 'SH-DEMO-32')

  // A clean shift is an explicit "no open tasks", not an empty field, so it is
  // distinguishable from a report someone failed to complete.
  expect(quiet[ids.openTasks]).toBe('לא, אין משימות פתוחות')
  expect(quiet[ids.equipmentState]).toBe('הכול תקין ופועל כרגיל')
  expect(quiet[ids.openTaskDetails] ?? null).toBeNull()
  expect(quiet[ids.priority] ?? null).toBeNull()
  expect(quiet[ids.nextOwner] ?? null).toBeNull()

  // The exit criterion: the carried item, its urgency and its owner are all
  // readable on their own, without touching the completed-work summary.
  expect(carried[ids.openTasks]).toBe('כן, יש משימות פתוחות')
  expect(carried[ids.openTaskDetails]).toContain('ORD-DEMO-4471')
  expect(carried[ids.priority]).toBe('דחוף, לטפל מיד')
  expect(carried[ids.nextOwner]).toBe('בדיקת אחראי תחזוקה')
  expect(carried[ids.equipmentState]).toBe('ציוד או תהליך אינם זמינים')
  expect(carried[ids.equipmentDetails]).toContain('SR-DEMO-88')
  expect(carried[ids.openTaskDetails]).not.toBe(carried[ids.completed])
  expect(carried[ids.completed]).not.toContain('ORD-DEMO-4471')
  // Nobody confirmed receipt, so the acknowledgment field stays empty on both.
  expect(carried[ids.acknowledgedBy] ?? null).toBeNull()
  expect(quiet[ids.acknowledgedBy] ?? null).toBeNull()
  // Access is described by who to ask, never by a code.
  expect(carried[ids.constraints]).toContain('פנו לאחראי המשמרת')

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of ['SH-DEMO-31', 'SH-DEMO-32', 'ORD-DEMO-4471', 'SR-DEMO-88', 'בדיקת אחראי תחזוקה']) {
    expect(csv).toContain(text)
  }
  // Exactly one shift is urgent and exactly one closed clean, so a reader can
  // tell them apart in the export without opening either record.
  expect(csv.split('דחוף, לטפל מיד')).toHaveLength(2)
  expect(csv.split('לא, אין משימות פתוחות')).toHaveLength(2)
  await test.info().attach('shift-handover-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains handover intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`handover-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מנהל תפעול חדש')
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
