import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'travel-agent-trip-brief-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  contact: 'ta-contact-name',
  email: 'ta-email',
  phone: 'ta-phone',
  departure: 'ta-departure-region',
  destinations: 'ta-destinations',
  alternatives: 'ta-destination-alternatives',
  destinationFlexibility: 'ta-destination-flexibility',
  dateFrom: 'ta-date-from',
  dateTo: 'ta-date-to',
  dateFlexibility: 'ta-date-flexibility',
  partySize: 'ta-party-size',
  ageBands: 'ta-age-bands',
  budgetRange: 'ta-budget-range',
  budgetCurrency: 'ta-budget-currency',
  budgetBasis: 'ta-budget-basis',
  travelStyle: 'ta-travel-style',
  priorities: 'ta-activity-priorities',
  services: 'ta-planning-services',
  accessibility: 'ta-accessibility',
  followup: 'ta-followup-preference',
  previous: 'ta-previous-experience',
  notes: 'ta-notes',
}
const requiredIds = [
  ids.contact, ids.email, ids.departure, ids.destinations, ids.destinationFlexibility,
  ids.dateFrom, ids.dateTo, ids.dateFlexibility, ids.partySize, ids.budgetRange,
  ids.budgetCurrency, ids.budgetBasis, ids.travelStyle, ids.priorities, ids.services,
  ids.followup,
]
const optionalIds = [
  ids.phone, ids.alternatives, ids.ageBands, ids.accessibility, ids.previous, ids.notes,
]
const openToAlternatives = 'נשקול חלופות דומות'
const fixedDestination = 'היעד סגור, לא נשקול אחר'
const flexibleWithinMonth = 'גמישות בתוך החודש'
const exactDates = 'התאריכים קבועים ולא ניתנים לשינוי'
const childBand = 'ילדים, גילי 3 עד 11'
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
  }).toPass({ timeout: 45_000 })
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
  contact: string, departure: string, destinations: string, destinationFlexibility: string,
  fromDay: number, toDay: number, dateFlexibility: string, partySize: string,
  budgetRange: string, budgetCurrency: string, budgetBasis: string, travelStyle: string,
  priorities: string[], services: string[], followup: string,
  alternatives?: string, ageBands?: string[], accessibility?: string,
  previous?: string, notes?: string,
}

async function fillBrief(page: Page, brief: Brief, email: string) {
  await ready(page)
  await page.locator(`input[id="${ids.contact}"]`).fill(brief.contact)
  await page.locator(`input[id="${ids.email}"]`).fill(email)
  await choose(page, ids.departure, brief.departure)
  await page.locator(`input[id="${ids.destinations}"]`).fill(brief.destinations)
  if (brief.alternatives) await page.locator(`input[id="${ids.alternatives}"]`).fill(brief.alternatives)
  await choose(page, ids.destinationFlexibility, brief.destinationFlexibility)
  await pickDate(page, ids.dateFrom, brief.fromDay)
  await pickDate(page, ids.dateTo, brief.toDay)
  await choose(page, ids.dateFlexibility, brief.dateFlexibility)
  await page.locator(`input[id="${ids.partySize}"]`).fill(brief.partySize)
  if (brief.ageBands) await chooseMany(page, ids.ageBands, brief.ageBands)
  await choose(page, ids.budgetRange, brief.budgetRange)
  await choose(page, ids.budgetCurrency, brief.budgetCurrency)
  await choose(page, ids.budgetBasis, brief.budgetBasis)
  await choose(page, ids.travelStyle, brief.travelStyle)
  await chooseMany(page, ids.priorities, brief.priorities)
  await chooseMany(page, ids.services, brief.services)
  if (brief.accessibility) await page.locator(`input[id="${ids.accessibility}"]`).fill(brief.accessibility)
  await choose(page, ids.followup, brief.followup)
  if (brief.previous) await page.locator(`input[id="${ids.previous}"]`).fill(brief.previous)
  if (brief.notes) await page.locator(`input[id="${ids.notes}"]`).fill(brief.notes)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(23)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(23)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual(requiredIds)
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion lives here: a traveller with no locked destination and
  // no locked dates still answers two explicit questions instead of guessing.
  expect(byId[ids.destinationFlexibility].select.options.map(option => option.name)).toEqual([
    fixedDestination, openToAlternatives, 'אין יעד, מבקשים המלצה',
  ])
  expect(byId[ids.dateFlexibility].select.options.map(option => option.name)).toEqual([
    exactDates, 'גמישות של יום-יומיים', flexibleWithinMonth, 'גמישות בתוך העונה',
  ])
  expect(byId[ids.alternatives]).toMatchObject({ type: 'text', required: false })
  // Ages are collected as broad bands only, and the band field is optional.
  expect(byId[ids.ageBands]).toMatchObject({ type: 'multi_select', required: false })
  expect(byId[ids.ageBands].multi_select.options.map(option => option.name)).toContain(childBand)
  expect(byId[ids.accessibility]).toMatchObject({ type: 'text', required: false })
  expect(byId[ids.priorities]).toMatchObject({ type: 'multi_select', required: true })
  expect(byId[ids.services]).toMatchObject({ type: 'multi_select', required: true })
  for (const field of form.properties) {
    expect(field.prefill ?? null).toBeNull()
    expect(field.prefill_today ?? false).toBe(false)
  }
  // No booking documents are requested at brief stage, on any plan.
  expect(form.properties.some(field => field.type === 'files')).toBe(false)
  expect(form.properties.some(field => field.type === 'signature')).toBe(false)
  expect(form.properties.some(field => field.id.includes('passport'))).toBe(false)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a flexible enquiry and a family brief with broad age bands', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(16)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('מידת הגמישות בתאריכים')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/שאלון תכנון טיול/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /בקשה להצעה בלבד, בלי שריון ובלי תשלום/)

  await fillBrief(page, {
    contact: 'בדיקת תצוגה מקדימה', departure: 'נתב"ג, תל אביב',
    destinations: 'יעד חמים באירופה', destinationFlexibility: openToAlternatives,
    fromDay: 12, toDay: 22, dateFlexibility: flexibleWithinMonth, partySize: '2',
    budgetRange: 'בינוני', budgetCurrency: 'שקל', budgetBasis: 'לאדם',
    travelStyle: 'בוטיק ואופי מקומי', priorities: ['ים וחוף'],
    services: ['טיסות'], followup: 'בדוא"ל',
  }, 'preview@example.test')
  await page.getByRole('button', { name: 'שליחת בריף הטיול', exact: true }).click()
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
    [ids.contact]: 'בדיקת לקוח', [ids.email]: 'trip@example.test',
    [ids.departure]: 'נתב"ג, תל אביב', [ids.destinations]: 'יעד חמים באירופה',
    [ids.destinationFlexibility]: openToAlternatives,
    [ids.dateFrom]: '2026-03-08', [ids.dateTo]: '2026-03-15',
    [ids.dateFlexibility]: flexibleWithinMonth, [ids.partySize]: 2,
    [ids.budgetRange]: 'בינוני', [ids.budgetCurrency]: 'שקל', [ids.budgetBasis]: 'לאדם',
    [ids.travelStyle]: 'בוטיק ואופי מקומי', [ids.priorities]: ['ים וחוף'],
    [ids.services]: ['טיסות'], [ids.followup]: 'בדוא"ל',
  }
  for (const [override, invalidId] of [
    // A destination without a stated flexibility is the ambiguity this brief
    // exists to remove, so neither half may be skipped.
    [{ [ids.destinations]: undefined }, ids.destinations],
    [{ [ids.destinationFlexibility]: undefined }, ids.destinationFlexibility],
    [{ [ids.dateFlexibility]: undefined }, ids.dateFlexibility],
    [{ [ids.partySize]: undefined }, ids.partySize],
    // A budget range without a basis is not an answer at all.
    [{ [ids.budgetBasis]: undefined }, ids.budgetBasis],
    [{ [ids.services]: undefined }, ids.services],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than quietly stored as a new value.
    [{ [ids.dateFlexibility]: 'ta-dates-month' }, ids.dateFlexibility],
    [{ [ids.priorities]: ['ta-activity-beach'] }, `${ids.priorities}.0`],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    // A rejected member of a multi_select is reported per index ("<id>.0"), so
    // the key is compared literally rather than as a nested property path.
    const errors = Object.keys((await response.json()).errors)
    expect(errors).toContain(invalidId)
    for (const optional of optionalIds) expect(errors).not.toContain(optional)
  }

  // The ticket's two synthetic cases: a couple with no locked destination and
  // flexible dates, and a family that gives broad age bands and one practical
  // accessibility need - and no passport, birth date or payment detail either way.
  const cases: Array<Brief & { viewport: { width: number, height: number }, keyboard: boolean }> = [
    {
      viewport: { width: 1280, height: 900 }, keyboard: false,
      contact: 'בדיקת זוג גמיש', departure: 'נתב"ג, תל אביב',
      destinations: 'יעד חמים באירופה', alternatives: 'יוון או דרום איטליה',
      destinationFlexibility: openToAlternatives,
      fromDay: 12, toDay: 22, dateFlexibility: flexibleWithinMonth, partySize: '2',
      budgetRange: 'בינוני', budgetCurrency: 'שקל', budgetBasis: 'לאדם',
      travelStyle: 'בוטיק ואופי מקומי', priorities: ['ים וחוף', 'אוכל ויין'],
      services: ['טיסות', 'לינה'], followup: 'בדוא"ל',
      previous: 'חופשה קודמת בפורטוגל, אהבנו ערים קטנות',
      notes: 'אין תאריך סגור, נשמח לשמוע מה משתלם בשבוע כלשהו בחודש',
    },
    {
      viewport: { width: 390, height: 844 }, keyboard: true,
      contact: 'בדיקת משפחה', departure: 'נתב"ג, תל אביב',
      destinations: 'קפריסין', destinationFlexibility: fixedDestination,
      fromDay: 8, toDay: 18, dateFlexibility: exactDates, partySize: '5',
      ageBands: [childBand, 'נוער, גילי 12 עד 17', 'מבוגרים'],
      budgetRange: 'גבוה', budgetCurrency: 'אירו', budgetBasis: 'לכלל הקבוצה',
      travelStyle: 'מלונות רגילים, שלושה עד ארבעה כוכבים',
      priorities: ['אטרקציות למשפחות', 'ים וחוף'],
      services: ['טיסות', 'לינה', 'רכב שכור'], followup: 'בשיחת טלפון',
      accessibility: 'חדר בקומת קרקע או מעלית, מסלולים ללא מדרגות',
      notes: 'חופשת קיץ משפחתית בדיונית',
    },
  ]
  for (const [index, brief] of cases.entries()) {
    const context = await browser.newContext({ viewport: brief.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.destinations}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: 'שליחת בריף הטיול', exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.destinations}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.partySize}"]`)).toHaveAttribute('aria-invalid', 'true')
    }
    await fillBrief(respondent, brief, 'trip@example.test')
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await test.info().attach(index ? 'travel-brief-mobile-rtl.png' : 'travel-brief-desktop-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    const submit = respondent.getByRole('button', { name: 'שליחת בריף הטיול', exact: true })
    if (brief.keyboard) {
      await submit.focus()
      await respondent.keyboard.press('Enter')
    } else {
      await submit.click()
    }
    expect((await submitted).ok()).toBe(true)
    // The success screen has to deny the booking a traveller would assume.
    await expect(respondent.getByText('לא בוצעה הזמנה, לא נשמר מקום', { exact: false })).toBeVisible()
    await expect(respondent.getByText('לא נגבה תשלום', { exact: false })).toBeVisible()
    await context.close()
  }

  const records = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.meta.total).toBe(2)
  expect(new Set(records.data.map(record => record.id)).size).toBe(2)
  const rows = records.data.map(record => record.data)
  const flexible = rows.find(row => row[ids.contact] === 'בדיקת זוג גמיש')
  const family = rows.find(row => row[ids.contact] === 'בדיקת משפחה')

  // Case one: no locked destination and no locked dates, yet the record is
  // usable because both kinds of flexibility are stated answers.
  expect(flexible[ids.destinations]).toBe('יעד חמים באירופה')
  expect(flexible[ids.alternatives]).toBe('יוון או דרום איטליה')
  expect(flexible[ids.destinationFlexibility]).toBe(openToAlternatives)
  expect(flexible[ids.dateFlexibility]).toBe(flexibleWithinMonth)
  expect(flexible[ids.budgetRange]).toBe('בינוני')
  expect(flexible[ids.budgetBasis]).toBe('לאדם')
  expect(flexible[ids.ageBands] ?? null).toBeNull()
  expect(flexible[ids.accessibility] ?? null).toBeNull()

  // Case two: a family, described by broad bands and one practical need. No
  // exact ages, no documents, and a different flexibility answer entirely.
  expect(family[ids.partySize]).not.toBe(flexible[ids.partySize])
  expect(family[ids.ageBands]).toEqual([childBand, 'נוער, גילי 12 עד 17', 'מבוגרים'])
  expect(family[ids.ageBands].every(band => !/\d{4}/.test(band))).toBe(true)
  expect(family[ids.accessibility]).toBe('חדר בקומת קרקע או מעלית, מסלולים ללא מדרגות')
  expect(family[ids.destinationFlexibility]).toBe(fixedDestination)
  expect(family[ids.dateFlexibility]).toBe(exactDates)
  expect(family[ids.dateFlexibility]).not.toBe(flexible[ids.dateFlexibility])
  expect(family[ids.budgetCurrency]).not.toBe(flexible[ids.budgetCurrency])
  expect(family[ids.services]).toContain('רכב שכור')
  // Neither record carries a document, a card number or a precise birth date,
  // because the template never offers a place to put one.
  for (const row of [flexible, family]) {
    expect(Object.keys(row).some(key => key.includes('passport') || key.includes('payment'))).toBe(false)
  }

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of ['בדיקת זוג גמיש', 'בדיקת משפחה', 'יוון או דרום איטליה', childBand]) {
    expect(csv).toContain(text)
  }
  // Exactly one of the two briefs is date-flexible, so an agent reading the
  // export can tell which enquiry can chase a cheaper week.
  expect(csv.split(flexibleWithinMonth)).toHaveLength(2)
  await test.info().attach('travel-brief-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains the trip brief intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`travel-agent-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת סוכן נסיעות')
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
