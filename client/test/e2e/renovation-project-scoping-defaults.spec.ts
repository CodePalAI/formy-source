import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'renovation-project-scoping-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'rn-intro',
  projectReference: 'rn-project-reference',
  contactName: 'rn-contact-name',
  contactPhone: 'rn-contact-phone',
  contactEmail: 'rn-contact-email',
  role: 'rn-role',
  propertyAddress: 'rn-property-address',
  propertyType: 'rn-property-type',
  propertyAge: 'rn-property-age',
  scopeType: 'rn-scope-type',
  areas: 'rn-areas',
  workKitchen: 'rn-work-kitchen',
  workBathroom: 'rn-work-bathroom',
  workOtherAreas: 'rn-work-other-areas',
  retainedItems: 'rn-retained-items',
  structuralReview: 'rn-structural-review',
  permitStatus: 'rn-permit-status',
  measurements: 'rn-measurements',
  drawings: 'rn-drawings',
  selectionStatus: 'rn-selection-status',
  selectionNotes: 'rn-selection-notes',
  openDecisions: 'rn-open-decisions',
  occupancy: 'rn-occupancy',
  accessHours: 'rn-access-hours',
  accessConstraints: 'rn-access-constraints',
  timing: 'rn-timing',
  budgetRange: 'rn-budget-range',
  photos: 'rn-photos',
  notes: 'rn-notes',
}
const reviewUnknown = 'לא ידוע, נדרשת בדיקה לפני החלטה'
const reviewStructural = 'ייתכן שנדרשת בדיקה קונסטרוקטיבית'
const reviewNone = 'לא נדרשת בדיקה לפי מיטב ידיעתי, עבודה קוסמטית בלבד'
const permitUnknown = 'לא ידוע אם נדרש היתר או אישור'
const permitExists = 'היתר קיים'
const permitNotNeeded = 'לפי מיטב ידיעתי אין צורך בהיתר'
const measureNone = 'אין מדידות ואין תוכניות'
const measureApprox = 'יש מידות משוערות בלבד, לא נמדדו'
const measureSurveyor = 'יש מדידה של מודד או אדריכל/ית'
const selectionNothing = 'טרם נבחר דבר'
const selectionPartial = 'נבחר חלק, השאר פתוח'
const selectionAllBought = 'הכול נבחר ונרכש'
const occupancyLiving = 'הנכס מאוכלס, נשארים לגור בו'
const occupancyEmpty = 'הנכס יהיה ריק לחלוטין'
const accessMorning = 'ימי חול, בוקר בלבד'
const accessBylaw = 'שעות מוגבלות לפי תקנון הבית המשותף'
const accessFull = 'ימי חול, שעות עבודה מלאות'
const scopeCosmetic = 'שיפוץ קוסמטי: צבע, ריצוף, החלפת כלים'
const scopeStructural = 'שיפוץ שעשוי לכלול עבודה קונסטרוקטיבית'
const roleOwner = 'בעל/ת הנכס'
const roleTenantNoConsent = 'שוכר/ת ללא אישור בעלים עדיין'
const typeApartment = 'דירה בבניין משותף'
const typeHouse = 'בית פרטי או דו משפחתי'
const timingSoon = 'מוקדם ככל האפשר'
const timingPermits = 'תלוי בקבלת אישורים או היתר'
const budgetNone = 'עדיין לא נקבע תקציב'
const budgetMid = '50,000 עד 150,000 ש"ח'
const areaLiving = 'סלון ופינת אוכל'
const areaBedrooms = 'חדרי שינה נוספים'
const areaKitchen = 'מטבח'
const submit = 'שליחת האפיון'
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
// so a multi-line scope description stays part of the row it belongs to.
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

type Brief = {
  projectReference: string, contactName: string, contactPhone: string, role: string,
  propertyAddress: string, propertyType: string, scopeType: string, areas: string[],
  workOtherAreas: string, retainedItems: string, structuralReview: string,
  permitStatus: string, measurements: string, selectionStatus: string,
  openDecisions: string, occupancy: string, accessHours: string, timing: string,
  budgetRange: string, contactEmail?: string, propertyAge?: string,
  workKitchen?: string, workBathroom?: string, drawings?: string,
  selectionNotes?: string, accessConstraints?: string, notes?: string,
}

async function fillBrief(page: Page, record: Brief) {
  await ready(page)
  await page.locator(`input[id="${ids.projectReference}"]`).fill(record.projectReference)
  await page.locator(`input[id="${ids.contactName}"]`).fill(record.contactName)
  await page.locator(`input[id="${ids.contactPhone}"]`).fill(record.contactPhone)
  if (record.contactEmail) await page.locator(`input[id="${ids.contactEmail}"]`).fill(record.contactEmail)
  await page.locator(`input[id="${ids.propertyAddress}"]`).fill(record.propertyAddress)
  if (record.propertyAge) await page.locator(`input[id="${ids.propertyAge}"]`).fill(record.propertyAge)
  if (record.workKitchen) await page.locator(`textarea[id="${ids.workKitchen}"]`).fill(record.workKitchen)
  if (record.workBathroom) await page.locator(`textarea[id="${ids.workBathroom}"]`).fill(record.workBathroom)
  await page.locator(`textarea[id="${ids.workOtherAreas}"]`).fill(record.workOtherAreas)
  await page.locator(`textarea[id="${ids.retainedItems}"]`).fill(record.retainedItems)
  if (record.drawings) await page.locator(`input[id="${ids.drawings}"]`).fill(record.drawings)
  if (record.selectionNotes) await page.locator(`textarea[id="${ids.selectionNotes}"]`).fill(record.selectionNotes)
  await page.locator(`textarea[id="${ids.openDecisions}"]`).fill(record.openDecisions)
  if (record.accessConstraints) await page.locator(`textarea[id="${ids.accessConstraints}"]`).fill(record.accessConstraints)
  if (record.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(record.notes)
  await chooseMany(page, ids.areas, record.areas)
  for (const [id, value] of [
    [ids.role, record.role],
    [ids.propertyType, record.propertyType],
    [ids.scopeType, record.scopeType],
    [ids.structuralReview, record.structuralReview],
    [ids.permitStatus, record.permitStatus],
    [ids.measurements, record.measurements],
    [ids.selectionStatus, record.selectionStatus],
    [ids.occupancy, record.occupancy],
    [ids.accessHours, record.accessHours],
    [ids.timing, record.timing],
    [ids.budgetRange, record.budgetRange],
  ] as Array<[string, string]>) await choose(page, id, value)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(29)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(29)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.projectReference, ids.contactName, ids.contactPhone, ids.role,
    ids.propertyAddress, ids.propertyType, ids.scopeType, ids.areas,
    ids.workOtherAreas, ids.retainedItems, ids.structuralReview,
    ids.permitStatus, ids.measurements, ids.selectionStatus,
    ids.openDecisions, ids.occupancy, ids.accessHours, ids.timing,
    ids.budgetRange,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criteria survive the copy: the three "not known yet" fields all
  // open on the unknown option, so nothing is silently upgraded.
  expect(byId[ids.permitStatus].select.options.map(option => option.name)[0]).toBe(permitUnknown)
  expect(byId[ids.structuralReview].select.options.map(option => option.name)[0]).toBe(reviewUnknown)
  expect(byId[ids.measurements].select.options.map(option => option.name)[0]).toBe(measureNone)
  expect(byId[ids.selectionStatus].select.options.map(option => option.name)[0]).toBe(selectionNothing)
  expect(byId[ids.budgetRange].select.options.map(option => option.name)[0]).toBe(budgetNone)
  expect(byId[ids.areas]).toMatchObject({ type: 'multi_select', required: true })
  expect(byId[ids.retainedItems]).toMatchObject({ type: 'text', required: true })
  expect(byId[ids.openDecisions]).toMatchObject({ type: 'text', required: true })
  expect(byId[ids.photos]).toMatchObject({ type: 'files', required: false })
  expect(byId[ids.intro].type).toBe('nf-text')
  expect(byId[ids.intro].content).toContain('אינו הצעת מחיר, אינו אומדן ואינו קובע אם נדרש היתר')
  expect(form.properties.filter(field => field.type === 'signature')).toHaveLength(0)
  // No field is a price line, so the brief can never be mistaken for a quote.
  expect(form.properties.filter(field =>
    /price|rate|estimate|quote|total|vat/i.test(field.id),
  )).toHaveLength(0)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a cosmetic brief in an occupied property and a scope awaiting structural review', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(19)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain(permitUnknown)
  expect(html).toContain(reviewUnknown)
  expect(html).toContain('application/ld+json')
  // The public page never sells an estimate, a permit ruling or a schedule.
  // (SSR escapes "/", so the asserted substrings are slash-free on purpose.)
  expect(html).not.toContain('מחשבון עלות שיפוץ')
  expect(html).not.toContain('נקבע שאין צורך בהיתר')
  expect(html).not.toContain('לוח זמנים אוטומטי לעבודה')
  expect(html).not.toContain('עמידה מובטחת בתקנות')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/שיפוץ/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillBrief(page, {
    projectReference: 'שיפוץ דוגמה 12', contactName: 'רונית דוגמה',
    contactPhone: '0501234567', role: roleOwner,
    propertyAddress: 'רחוב דוגמה 12, עיר דוגמה', propertyType: typeApartment,
    scopeType: scopeCosmetic, areas: [areaLiving], workOtherAreas: 'צבע בלבד',
    retainedItems: 'דלתות פנים נשארות', structuralReview: reviewNone,
    permitStatus: permitNotNeeded, measurements: measureNone,
    selectionStatus: selectionNothing, openDecisions: 'טרם הוחלט על גוון הצבע',
    occupancy: occupancyLiving, accessHours: accessMorning, timing: timingSoon,
    budgetRange: budgetNone,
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
    [ids.projectReference]: 'שיפוץ דוגמה 12', [ids.contactName]: 'רונית דוגמה',
    [ids.contactPhone]: '+972501234567', [ids.role]: roleOwner,
    [ids.propertyAddress]: 'רחוב דוגמה 12, עיר דוגמה', [ids.propertyType]: typeApartment,
    [ids.scopeType]: scopeCosmetic, [ids.areas]: [areaLiving],
    [ids.workOtherAreas]: 'צבע בלבד', [ids.retainedItems]: 'דלתות פנים נשארות',
    [ids.structuralReview]: reviewNone, [ids.permitStatus]: permitNotNeeded,
    [ids.measurements]: measureNone, [ids.selectionStatus]: selectionNothing,
    [ids.openDecisions]: 'טרם הוחלט על גוון הצבע', [ids.occupancy]: occupancyLiving,
    [ids.accessHours]: accessMorning, [ids.timing]: timingSoon,
    [ids.budgetRange]: budgetNone,
  }
  for (const [override, invalidId] of [
    [{ [ids.projectReference]: undefined }, ids.projectReference],
    [{ [ids.contactName]: undefined }, ids.contactName],
    [{ [ids.contactPhone]: undefined }, ids.contactPhone],
    // The declared role is never inferred from the fact that someone filled in
    // the form, so a tenant without owner consent stays visible.
    [{ [ids.role]: undefined }, ids.role],
    [{ [ids.propertyAddress]: undefined }, ids.propertyAddress],
    [{ [ids.propertyType]: undefined }, ids.propertyType],
    [{ [ids.scopeType]: undefined }, ids.scopeType],
    // Without at least one area there is no scope at all.
    [{ [ids.areas]: undefined }, ids.areas],
    [{ [ids.workOtherAreas]: undefined }, ids.workOtherAreas],
    // What stays in place must be stated rather than assumed from silence.
    [{ [ids.retainedItems]: undefined }, ids.retainedItems],
    // The three readiness questions are never answered by omission.
    [{ [ids.structuralReview]: undefined }, ids.structuralReview],
    [{ [ids.permitStatus]: undefined }, ids.permitStatus],
    [{ [ids.measurements]: undefined }, ids.measurements],
    [{ [ids.selectionStatus]: undefined }, ids.selectionStatus],
    [{ [ids.openDecisions]: undefined }, ids.openDecisions],
    [{ [ids.occupancy]: undefined }, ids.occupancy],
    [{ [ids.accessHours]: undefined }, ids.accessHours],
    [{ [ids.timing]: undefined }, ids.timing],
    [{ [ids.budgetRange]: undefined }, ids.budgetRange],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.permitStatus]: 'rn-permit-status-4' }, ids.permitStatus],
    [{ [ids.structuralReview]: 'rn-structural-review-6' }, ids.structuralReview],
    [{ [ids.measurements]: 'rn-measurements-5' }, ids.measurements],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    expect(errors).toHaveProperty(invalidId)
    // Only the field under test fails, so no case passes for the wrong reason.
    expect(Object.keys(errors)).toEqual([invalidId])
    // The deliberately optional fields never become collateral blockers: an
    // owner with no drawings, no photos and no email is still complete.
    for (const optional of [
      ids.contactEmail, ids.propertyAge, ids.workKitchen, ids.workBathroom,
      ids.drawings, ids.selectionNotes, ids.accessConstraints, ids.photos, ids.notes,
    ]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two synthetic cases, submitted from two viewports: a cosmetic
  // renovation in an occupied property with restricted access hours, and a
  // scope that may involve structural work and is explicitly awaiting review.
  const briefs: Array<Brief & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      projectReference: 'שיפוץ דוגמה 12, דירה 3', contactName: 'רונית דוגמה',
      contactPhone: '0501234567', contactEmail: 'owner-demo@example.test',
      role: roleOwner, propertyAddress: 'רחוב דוגמה 12, עיר דוגמה',
      propertyType: typeApartment, propertyAge: 'שנות התשעים',
      scopeType: scopeCosmetic, areas: [areaLiving, areaBedrooms],
      workOtherAreas: 'סלון ושני חדרי שינה: צבע וריצוף בלבד, בלי נגיעה בחשמל',
      retainedItems: 'דלתות פנים נשארות, מזגן מרכזי נשאר, מטבח לא נוגעים בו',
      // Cosmetic work, so no review is expected and no permit is thought to be
      // needed; both are still recorded as declarations, not as findings.
      structuralReview: reviewNone, permitStatus: permitNotNeeded,
      measurements: measureApprox, selectionStatus: selectionPartial,
      selectionNotes: 'ריצוף נבחר, גוון הצבע עדיין פתוח',
      openDecisions: 'טרם הוחלט אם צובעים גם את המסדרון',
      // The occupied property with restricted access hours.
      occupancy: occupancyLiving, accessHours: accessBylaw,
      accessConstraints: 'אין מעלית, קומה שלישית, פריקה רק עד 09:00',
      timing: timingSoon, budgetRange: budgetMid,
      notes: 'המידות נלקחו בסרט מדידה, לא על ידי מודד',
    },
    {
      viewport: { width: 1280, height: 900 },
      projectReference: 'שיפוץ דוגמה 8', contactName: 'יואב דוגמה',
      contactPhone: '0507654321', role: roleTenantNoConsent,
      propertyAddress: 'רחוב אחר 8, עיר דוגמה', propertyType: typeHouse,
      scopeType: scopeStructural, areas: [areaKitchen, areaLiving],
      workKitchen: 'הסרת קיר בין המטבח לסלון, אם יתברר שאפשר',
      workOtherAreas: 'סלון: פתיחת החלל, תלוי בבדיקה',
      retainedItems: 'רצפת הפרקט בסלון נשארת',
      // The structural case: review requested, permit unknown, decision open.
      structuralReview: reviewStructural, permitStatus: permitUnknown,
      measurements: measureSurveyor, drawings: 'תוכנית אדריכלית 2019',
      selectionStatus: selectionNothing,
      openDecisions: 'ההחלטה על הסרת הקיר פתוחה עד בדיקה של מהנדס/ת',
      occupancy: occupancyEmpty, accessHours: accessFull,
      timing: timingPermits, budgetRange: budgetNone,
      notes: 'לא מתחילים דבר לפני בדיקה מקצועית',
    },
  ]
  for (const [index, record] of briefs.entries()) {
    const context = await browser.newContext({ viewport: record.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // The scope notice is on screen before anything is filled in, on the narrow
    // viewport as well as the wide one.
    await expect(respondent.locator('.open-complete-form')).toContainText('אינו הצעת מחיר, אינו אומדן ואינו קובע אם נדרש היתר')
    await expect(respondent.locator(`input[id="${ids.projectReference}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.projectReference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.retainedItems}"]`)).toHaveAttribute('aria-invalid', 'true')
      // The validation alert stays on screen and covers the middle of a narrow
      // viewport; a reload clears it and returns an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.projectReference}"]`)).toHaveValue('')
    }
    await fillBrief(respondent, record)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('renovation-project-scoping-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to claim a quote,
    // a schedule, a permit ruling or regulatory compliance.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('השמירה אינה הצעת מחיר')
    await expect(success).toContainText('לא חושב אומדן')
    await expect(success).toContainText('לא הוזמן ביקור באתר')
    await expect(success).toContainText('אינו מתחייב לעמידה ברגולציה')
    await expect(success).toContainText('מה שסומן כלא ידוע נשאר לא ידוע עד בדיקה מקצועית')
    await expect(success).not.toContainText('ההצעה נשלחה')
    await expect(success).not.toContainText('ההיתר אושר')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  const cosmetic = stored.data.find(record => record.data[ids.contactName] === 'רונית דוגמה')
  const structural = stored.data.find(record => record.data[ids.contactName] === 'יואב דוגמה')
  expect(cosmetic).toBeTruthy()
  expect(structural).toBeTruthy()

  // Case one: the cosmetic brief. The occupied property and the restricted
  // access hours are stored as constraints next to the retained fixtures.
  expect(cosmetic.data[ids.scopeType]).toBe(scopeCosmetic)
  expect(cosmetic.data[ids.occupancy]).toBe(occupancyLiving)
  expect(cosmetic.data[ids.occupancy]).not.toBe(occupancyEmpty)
  expect(cosmetic.data[ids.accessHours]).toBe(accessBylaw)
  expect(cosmetic.data[ids.accessHours]).not.toBe(accessFull)
  expect(cosmetic.data[ids.accessConstraints]).toContain('אין מעלית')
  expect(cosmetic.data[ids.retainedItems]).toContain('מזגן מרכזי נשאר')
  expect(cosmetic.data[ids.measurements]).toBe(measureApprox)
  expect(cosmetic.data[ids.measurements]).not.toBe(measureSurveyor)
  expect(cosmetic.data[ids.contactPhone]).toContain('501234567')
  // Both rooms are stored as discrete selections, not as one prose sentence.
  expect(cosmetic.data[ids.areas]).toEqual(expect.arrayContaining([areaLiving, areaBedrooms]))
  expect(cosmetic.data[ids.areas]).not.toContain(areaKitchen)
  // Nothing was uploaded and the brief is still complete.
  expect(cosmetic.data[ids.photos] ?? null).toBeNull()

  // Case two: possible structural work explicitly awaiting qualified review.
  // The unknown permit is not converted into an approval anywhere.
  expect(structural.data[ids.scopeType]).toBe(scopeStructural)
  expect(structural.data[ids.structuralReview]).toBe(reviewStructural)
  expect(structural.data[ids.structuralReview]).not.toBe(reviewNone)
  expect(structural.data[ids.permitStatus]).toBe(permitUnknown)
  expect(structural.data[ids.permitStatus]).not.toBe(permitExists)
  expect(structural.data[ids.permitStatus]).not.toBe(permitNotNeeded)
  expect(structural.data[ids.openDecisions]).toContain('פתוחה עד בדיקה')
  expect(structural.data[ids.timing]).toBe(timingPermits)
  expect(structural.data[ids.selectionStatus]).toBe(selectionNothing)
  expect(structural.data[ids.selectionStatus]).not.toBe(selectionAllBought)
  // The tenant's missing owner consent stays visible in the record.
  expect(structural.data[ids.role]).toBe(roleTenantNoConsent)
  // Nothing stored is a price, a rate or a computed estimate.
  // (The platform's own submission `status` key is not an answer.)
  const answered = Object.keys(structural.data).filter(key => key.startsWith('rn-'))
  expect(answered.filter(key => /price|rate|estimate|quote|total|vat/i.test(key))).toHaveLength(0)
  expect(answered).toContain(ids.structuralReview)
  expect(answered).toContain(ids.permitStatus)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [reviewStructural, permitUnknown, accessBylaw, measureApprox, occupancyLiving]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const cosmeticRow = rows.find(row => row.includes('רונית דוגמה'))
  const structuralRow = rows.find(row => row.includes('יואב דוגמה'))
  expect(cosmeticRow).toBeTruthy()
  expect(structuralRow).toBeTruthy()
  // The cosmetic brief never picks up the other record's structural review,
  // unknown permit status or surveyor measurement.
  expect(cosmeticRow).toContain(accessBylaw)
  expect(cosmeticRow).toContain(occupancyLiving)
  expect(cosmeticRow).not.toContain(reviewStructural)
  expect(cosmeticRow).not.toContain(permitUnknown)
  expect(cosmeticRow).not.toContain(measureSurveyor)
  // The structural brief exports still awaiting review, never as approved.
  expect(structuralRow).toContain(reviewStructural)
  expect(structuralRow).toContain(permitUnknown)
  expect(structuralRow).not.toContain(permitExists)
  expect(structuralRow).not.toContain(reviewNone)
  expect(structuralRow).not.toContain(accessBylaw)
  // No exported column claims an estimate, an approval or a schedule.
  const header = rows[0]
  expect(header).not.toMatch(/אומדן עלות|מועד תחילת עבודה שנקבע|היתר שאושר|עלות משוערת/)
  expect(header).toContain('מצב היתרים ואישורים')
  expect(header).toContain('האם נדרשת בדיקה של בעל מקצוע מוסמך')
  await test.info().attach('renovation-project-scoping-export.csv', { body: csv, contentType: 'text/csv' })
  // A third brief where absolutely nothing is known yet is accepted as-is, so a
  // wholly unresolved project stays unresolved instead of being pushed into an
  // answer the owner never gave.
  const unresolved = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.projectReference]: 'שיפוץ דוגמה 3',
      [ids.scopeType]: 'טרם ברור, זו מטרת האפיון',
      [ids.structuralReview]: reviewUnknown, [ids.permitStatus]: permitUnknown,
      [ids.measurements]: measureNone, [ids.openDecisions]: 'הכול עדיין פתוח',
    },
  })
  expect(unresolved.ok()).toBe(true)
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains renovation scoping intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`renovation-scoping-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת אפיון שיפוץ')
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
