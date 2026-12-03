import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'quality-nonconformance-report-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  reference: 'ncr-reference',
  reportDate: 'ncr-report-date',
  reporter: 'ncr-reporter',
  source: 'ncr-source',
  item: 'ncr-item',
  lot: 'ncr-lot',
  requirement: 'ncr-requirement',
  deviation: 'ncr-deviation',
  scope: 'ncr-affected-scope',
  certainty: 'ncr-scope-certainty',
  containment: 'ncr-containment',
  containmentDetail: 'ncr-containment-detail',
  reviewer: 'ncr-reviewer',
  status: 'ncr-review-status',
  followUpDate: 'ncr-follow-up-date',
  linkedReport: 'ncr-linked-report',
  evidence: 'ncr-evidence',
  notes: 'ncr-notes',
}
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
// to go through the picker.
async function pickDate(page: Page, id: string, day: number) {
  const trigger = page.locator(`button[id="${id}"]`)
  await trigger.click()
  await page.locator('.vc-day:not(.is-not-in-month) .vc-day-content')
    .filter({ hasText: new RegExp(`^${day}$`) }).first().click()
  await expect(trigger).toContainText(new RegExp(`\\b0?${day}\\b`))
}

type Report = {
  reference: string, item: string, source: string, requirement: string,
  deviation: string, scope: string, certainty: string, containment: string,
  status: string, lot?: string, detail?: string, linked?: string,
}

async function fillReport(page: Page, report: Report) {
  await ready(page)
  await page.locator(`input[id="${ids.reference}"]`).fill(report.reference)
  await pickDate(page, ids.reportDate, 15)
  await page.locator(`input[id="${ids.reporter}"]`).fill('בדיקת בקר איכות')
  await page.locator(`input[id="${ids.item}"]`).fill(report.item)
  if (report.lot) await page.locator(`input[id="${ids.lot}"]`).fill(report.lot)
  await page.locator(`textarea[id="${ids.requirement}"]`).fill(report.requirement)
  await page.locator(`textarea[id="${ids.deviation}"]`).fill(report.deviation)
  await page.locator(`input[id="${ids.scope}"]`).fill(report.scope)
  await page.locator(`input[id="${ids.reviewer}"]`).fill('בדיקת מנהל איכות')
  if (report.detail) await page.locator(`textarea[id="${ids.containmentDetail}"]`).fill(report.detail)
  if (report.linked) await page.locator(`input[id="${ids.linkedReport}"]`).fill(report.linked)
  for (const label of [report.source, report.certainty, report.containment, report.status]) {
    await page.getByText(label, { exact: true }).click()
  }
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(18)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(18)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.reference, ids.reportDate, ids.reporter, ids.source, ids.item,
    ids.requirement, ids.deviation, ids.scope, ids.certainty, ids.containment,
    ids.reviewer, ids.status,
  ])
  // The requirement, the deviation, the containment and the review status are
  // four separate stored fields, so none can be inferred from another.
  for (const id of [ids.requirement, ids.deviation, ids.containment, ids.status]) {
    expect(form.properties.some(field => field.id === id)).toBe(true)
  }
  // Describing what was contained or proposed is optional and non-deciding.
  expect(form.properties.find(field => field.id === ids.containmentDetail).required).toBe(false)
  expect(form.properties.find(field => field.id === ids.status).select.options.map(option => option.name))
    .toEqual([
      'ממתין לבדיקת הגורם האחראי',
      'בבדיקה, ההיקף עדיין נבחן',
      'הוחלט על טיפול, האימות טרם בוצע',
      'נבדק ואומת על ידי הגורם האחראי',
      'נבדק ונמצא שאין אי התאמה',
    ])
  expect(form.properties.find(field => field.id === ids.certainty).select.options.map(option => option.name))
    .toEqual(['היקף ידוע ותחום', 'היקף משוער, נדרשת בדיקה נוספת', 'היקף לא ידוע בשלב הזה'])
  // No signature keeps the free path intact; the one upload stays optional.
  expect(form.properties.some(field => field.type === 'signature')).toBe(false)
  expect(form.properties.filter(field => field.type === 'files').map(field => field.required)).toEqual([false])
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a contained lot and an open recurring deviation with real export', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(12)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('הדרישה או המפרט שלא התקיים')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/דוח אי התאמה/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /האימות נרשם כרשומה נפרדת/)

  await fillReport(page, {
    reference: 'NCR-DEMO-000', item: 'בדיקת תצוגה מקדימה',
    source: 'בדיקה עצמית או ביקורת פנים',
    requirement: 'לפי הוראת עבודה DEMO-1, הבדיקה מתועדת לפני שחרור',
    deviation: 'בדיקת תצוגה מקדימה של רשומת אי התאמה',
    scope: 'יחידה אחת', certainty: 'היקף ידוע ותחום',
    containment: 'הופרד וסומן כלא מאושר לשימוש',
    status: 'ממתין לבדיקת הגורם האחראי',
  })
  await page.getByRole('button', { name: 'שמירת דוח אי ההתאמה', exact: true }).click()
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
    [ids.reference]: 'NCR-DEMO-900', [ids.reportDate]: '2026-09-15',
    [ids.reporter]: 'בדיקת אימות', [ids.source]: 'ייצור או תהליך פנימי',
    [ids.item]: 'פריט לבדיקה',
    [ids.requirement]: 'לפי מפרט DEMO-1', [ids.deviation]: 'חריגה לבדיקה',
    [ids.scope]: 'יחידה אחת', [ids.certainty]: 'היקף ידוע ותחום',
    [ids.containment]: 'נעצרו השימוש או הייצור',
    [ids.reviewer]: 'בדיקת מנהל איכות', [ids.status]: 'ממתין לבדיקת הגורם האחראי',
  }
  for (const [override, invalidId] of [
    // A report without its requirement is just a complaint about a symptom.
    [{ [ids.requirement]: undefined }, ids.requirement],
    [{ [ids.deviation]: undefined }, ids.deviation],
    [{ [ids.containment]: undefined }, ids.containment],
    [{ [ids.status]: undefined }, ids.status],
    [{ [ids.certainty]: undefined }, ids.certainty],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.status]: 'ncr-status-verified' }, ids.status],
    [{ [ids.containment]: 'ncr-containment-quarantine' }, ids.containment],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    expect(errors).toHaveProperty(invalidId)
    for (const optional of [ids.lot, ids.containmentDetail, ids.followUpDate, ids.linkedReport, ids.evidence, ids.notes]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two independent cases, submitted from two viewports: a single
  // damaged incoming lot contained before use, and a recurring process
  // deviation whose scope is uncertain.
  const reports: Array<Report & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      reference: 'NCR-DEMO-118', item: 'מסב פלדה DEMO-77', lot: 'LOT-DEMO-2291',
      source: 'קבלת סחורה או חומר גלם',
      requirement: 'לפי שרטוט DEMO-4471 סעיף 3, קוטר פנימי 12.0 מ"מ בסבולת 0.05 מ"מ',
      deviation: 'בשלוש יחידות שנמדדו נמצא קוטר פנימי 12.4 מ"מ, מעבר לסבולת',
      scope: 'אצווה שלמה, כ-240 יחידות, מתוכן 3 נמדדו',
      certainty: 'היקף ידוע ותחום',
      containment: 'הופרד וסומן כלא מאושר לשימוש',
      detail: 'האצווה סומנה והועברה לאזור מוסגר לפני שימוש',
      status: 'ממתין לבדיקת הגורם האחראי',
    },
    {
      viewport: { width: 1280, height: 900 },
      reference: 'NCR-DEMO-119', item: 'תהליך הדבקה, קו הרכבה ב',
      source: 'ייצור או תהליך פנימי',
      requirement: 'לפי הוראת עבודה DEMO-88, זמן הייבוש הוא 90 שניות לפחות',
      deviation: 'חזרה שנייה החודש של ייבוש קצר מהנדרש בתחנה השלישית',
      scope: 'לא ידוע, הפריטים כבר עברו לתחנה הבאה',
      certainty: 'היקף לא ידוע בשלב הזה',
      containment: 'נעצרו השימוש או הייצור',
      status: 'בבדיקה, ההיקף עדיין נבחן',
    },
  ]
  for (const [index, report] of reports.entries()) {
    const context = await browser.newContext({ viewport: report.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: 'שמירת דוח אי ההתאמה', exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.requirement}"]`)).toHaveAttribute('aria-invalid', 'true')
    }
    await fillReport(respondent, report)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('nonconformance-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: 'שמירת דוח אי ההתאמה', exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to imply closure.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('אין בשמירה קביעה שאי ההתאמה טופלה')
    await expect(success).toContainText('אין אישור תקינות או התאמה לתקן')
    await expect(success).not.toContainText('נסגר')
    await context.close()
  }

  // The follow-up on the recurring deviation: a treatment was decided and
  // described, and verification has still not happened.
  const followUp = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.reference]: 'NCR-DEMO-120',
      [ids.reportDate]: '2026-09-22', [ids.reporter]: 'בדיקת מהנדס תהליך',
      [ids.source]: 'ייצור או תהליך פנימי', [ids.item]: 'תהליך הדבקה, קו הרכבה ב',
      [ids.requirement]: 'לפי הוראת עבודה DEMO-88, זמן הייבוש הוא 90 שניות לפחות',
      [ids.deviation]: 'המשך בחינת ההיקף של החריגה מהדוח הקודם',
      [ids.scope]: 'משוער, כ-60 יחידות בין שתי המשמרות',
      [ids.certainty]: 'היקף משוער, נדרשת בדיקה נוספת',
      [ids.containment]: 'הוכל חלקית, יתרת ההיקף עדיין בבירור',
      [ids.containmentDetail]: 'הטיימר כויל מחדש והוגדרה בדיקת ביניים במשמרת',
      [ids.status]: 'הוחלט על טיפול, האימות טרם בוצע',
      [ids.linkedReport]: 'NCR-DEMO-119',
    },
  })
  expect(followUp.ok()).toBe(true)

  const records = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.meta.total).toBe(3)
  expect(new Set(records.data.map(record => record.id)).size).toBe(3)
  const byReference = Object.fromEntries(records.data.map(record => [record.data[ids.reference], record]))
  expect(Object.keys(byReference).sort()).toEqual(['NCR-DEMO-118', 'NCR-DEMO-119', 'NCR-DEMO-120'])

  // Case one: a known, contained incoming lot. Requirement, deviation,
  // containment and status are four distinct stored values.
  const lot = byReference['NCR-DEMO-118']
  expect(lot.data[ids.lot]).toBe('LOT-DEMO-2291')
  expect(lot.data[ids.requirement]).toContain('12.0')
  expect(lot.data[ids.deviation]).toContain('12.4')
  expect(lot.data[ids.requirement]).not.toBe(lot.data[ids.deviation])
  expect(lot.data[ids.containment]).toBe('הופרד וסומן כלא מאושר לשימוש')
  expect(lot.data[ids.status]).toBe('ממתין לבדיקת הגורם האחראי')

  // Case two: a recurring deviation whose scope is genuinely unknown, and which
  // is not forced into a number that would read as a final count.
  const recurring = byReference['NCR-DEMO-119']
  expect(recurring.data[ids.certainty]).toBe('היקף לא ידוע בשלב הזה')
  expect(recurring.data[ids.lot] ?? null).toBeNull()
  expect(recurring.data[ids.status]).toBe('בבדיקה, ההיקף עדיין נבחן')

  // The core exit criterion: a described treatment is not a verified
  // correction, and the earlier record is untouched by the later one.
  const decided = byReference['NCR-DEMO-120']
  expect(decided.data[ids.linkedReport]).toBe('NCR-DEMO-119')
  expect(decided.data[ids.containmentDetail]).toContain('כויל מחדש')
  expect(decided.data[ids.status]).toBe('הוחלט על טיפול, האימות טרם בוצע')
  expect(decided.data[ids.status]).not.toContain('אומת')
  expect(recurring.data[ids.containmentDetail] ?? null).toBeNull()
  expect(recurring.id).not.toBe(decided.id)
  expect(records.data.some(record => record.data[ids.status] === 'נבדק ואומת על ידי הגורם האחראי')).toBe(false)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of ['NCR-DEMO-118', 'NCR-DEMO-119', 'NCR-DEMO-120', 'LOT-DEMO-2291', 'היקף לא ידוע בשלב הזה']) {
    expect(csv).toContain(text)
  }
  // Nothing in the export reads as a verified correction.
  expect(csv).not.toContain('נבדק ואומת על ידי הגורם האחראי')
  await test.info().attach('nonconformance-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains nonconformance intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`ncr-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מנהל איכות חדש')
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
