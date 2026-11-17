import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'rental-enquiry-application-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'rent-intro',
  listing: 'rent-listing-reference',
  area: 'rent-property-area',
  name: 'rent-applicant-name',
  email: 'rent-email',
  phone: 'rent-phone',
  contactPreference: 'rent-contact-preference',
  moveInDate: 'rent-move-in-date',
  flexibility: 'rent-move-in-flexibility',
  tenancyLength: 'rent-tenancy-length',
  occupants: 'rent-occupants',
  availability: 'rent-viewing-availability',
  requirements: 'rent-practical-requirements',
  pets: 'rent-pets',
  budget: 'rent-budget-range',
  questions: 'rent-questions',
  source: 'rent-source',
  privacyNote: 'rent-privacy-note',
  attachment: 'rent-optional-attachment',
  notes: 'rent-notes',
  statusAck: 'rent-status-ack',
}
const requiredIds = [
  ids.listing, ids.area, ids.name, ids.email, ids.contactPreference,
  ids.moveInDate, ids.flexibility, ids.tenancyLength, ids.occupants,
  ids.availability, ids.statusAck,
]
const optionalIds = [
  ids.phone, ids.requirements, ids.pets, ids.budget, ids.questions,
  ids.source, ids.attachment, ids.notes,
]
const byEmail = 'בדוא"ל'
const byMessage = 'בהודעת טקסט'
const flexMonth = 'גמיש עד חודש'
const flexExact = 'תאריך מדויק, אין גמישות'
const twoYears = 'שנתיים'
const oneYear = 'שנה'
const eveningView = 'ימים א-ה בערב'
const fridayView = 'יום שישי'
const parking = 'חניה'
const elevator = 'מעלית'
const listingShared = 'HRZL-DEMO-12'
const listingSolo = 'ARLZ-DEMO-04'
const submit = 'שליחת הפנייה'
const owned: Array<{ id: number, token: string }> = []
test.setTimeout(300_000)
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

// A multi-select keeps its list open between picks, so every value is chosen
// before the popover is dismissed.
async function chooseMany(page: Page, id: string, values: string[]) {
  const field = page.locator(`[id="${id}"]`)
  await field.scrollIntoViewIfNeeded()
  await field.click()
  for (const value of values) {
    await page.getByRole('option', { name: value, exact: true }).first().click()
  }
  await page.keyboard.press('Escape')
}

// The date field is a popover calendar, not a text input: its trigger carries
// the field id and each day cell carries an id-YYYY-MM-DD class.
async function pickDate(page: Page, id: string, iso: string) {
  await page.locator(`[id="${id}"]`).scrollIntoViewIfNeeded()
  await page.locator(`[id="${id}"]`).click()
  await page.locator(`.vc-day.id-${iso} .vc-day-content`).first().click()
  await page.keyboard.press('Escape')
  await expect(page.locator(`[id="${id}"]`)).toContainText(iso.split('-').reverse().join('/'))
}

type Enquiry = {
  listing: string, area: string, name: string, email: string,
  contactPreference: string, moveInDate: string, flexibility: string,
  tenancyLength: string, occupants: string, availability: string[],
  requirements?: string[], pets?: string, budget?: string, questions?: string,
  source?: string, notes?: string,
}

async function fillEnquiry(page: Page, enquiry: Enquiry) {
  await ready(page)
  await page.locator(`input[id="${ids.listing}"]`).fill(enquiry.listing)
  await page.locator(`input[id="${ids.area}"]`).fill(enquiry.area)
  await page.locator(`input[id="${ids.name}"]`).fill(enquiry.name)
  await page.locator(`input[id="${ids.email}"]`).fill(enquiry.email)
  await choose(page, ids.contactPreference, enquiry.contactPreference)
  await pickDate(page, ids.moveInDate, enquiry.moveInDate)
  await choose(page, ids.flexibility, enquiry.flexibility)
  await choose(page, ids.tenancyLength, enquiry.tenancyLength)
  await page.locator(`input[id="${ids.occupants}"]`).fill(enquiry.occupants)
  await chooseMany(page, ids.availability, enquiry.availability)
  if (enquiry.requirements) await chooseMany(page, ids.requirements, enquiry.requirements)
  if (enquiry.pets) await choose(page, ids.pets, enquiry.pets)
  if (enquiry.budget) await page.locator(`input[id="${ids.budget}"]`).fill(enquiry.budget)
  if (enquiry.questions) await page.locator(`textarea[id="${ids.questions}"]`).fill(enquiry.questions)
  if (enquiry.source) await choose(page, ids.source, enquiry.source)
  if (enquiry.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(enquiry.notes)
  await page.locator(`input[type="checkbox"][id="${ids.statusAck}"]`).check()
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(21)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(21)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual(requiredIds)
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion lives here: a concrete interest can be expressed with no
  // sensitive document, and nothing in the saved structure asks for one.
  expect(byId[ids.attachment]).toMatchObject({ type: 'files' })
  expect(byId[ids.attachment].required ?? false).toBe(false)
  expect(form.properties.filter(field => field.type === 'files')).toHaveLength(1)
  expect(form.properties.some(field => field.type === 'signature')).toBe(false)
  expect(form.properties.some(field => field.type === 'payment')).toBe(false)
  const identityOrFinance = /(^|\s)(תעודת זהות|ת\.ז|תלוש|תלושי|משכורת|הכנסה|חשבון בנק|דף חשבון|ערבות|ערב|מצב משפחתי|נשוי|רווק|היריון|הריון|דת|מוצא|גיל|שירות צבאי|מצב בריאות)(\s|$)/
  for (const field of form.properties) {
    expect(identityOrFinance.test(field.name)).toBe(false)
    for (const option of field[field.type]?.options ?? []) {
      expect(identityOrFinance.test(option.name)).toBe(false)
    }
    expect(field.prefill ?? null).toBeNull()
    expect(field.prefill_today ?? false).toBe(false)
  }
  // An approximate move-in date must be expressible as approximate.
  expect(byId[ids.moveInDate]).toMatchObject({ type: 'date', required: true })
  expect(byId[ids.flexibility]).toMatchObject({ type: 'select', required: true })
  expect(byId[ids.flexibility].select.options.map(option => option.name))
    .toEqual([flexExact, 'גמיש עד שבועיים', flexMonth, 'התאריך עדיין לא ידוע'])
  // The occupant count is a capacity number, never a household roster.
  expect(byId[ids.occupants]).toMatchObject({ type: 'number', required: true })
  // Availability is availability, so several windows can be offered at once.
  expect(byId[ids.availability]).toMatchObject({ type: 'multi_select', required: true })
  // The renderer reads options from field[field.type]; parking them under
  // `select` on a multi_select renders an empty, unusable list.
  expect(byId[ids.availability].multi_select.options).toHaveLength(5)
  expect(byId[ids.availability].select).toBeUndefined()
  expect(byId[ids.statusAck]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.phone]).toMatchObject({ type: 'phone_number' })
  expect(byId[ids.phone].required ?? false).toBe(false)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, an approximate move-in with no documents and two applicants pending on one property', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(11)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('לא חוזה ולא אישור')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/טופס פנייה לשכירת דירה/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /בלי תעודות זהות, תלושי שכר או דפי חשבון/)

  await fillEnquiry(page, {
    listing: 'בדיקת מודעה', area: 'בדיקת רחוב, בדיקת עיר',
    name: 'בדיקת פונה', email: 'preview@example.test',
    contactPreference: byEmail, moveInDate: '2026-09-20', flexibility: flexMonth,
    tenancyLength: oneYear, occupants: '2', availability: [eveningView],
  })
  await page.getByRole('button', { name: submit, exact: true }).click()
  await expect(page.locator('.template-demo-success')).toBeVisible()
  await page.locator('.template-demo-success a').click()
  await page.waitForURL(new RegExp(`/register\\?.*template=${slug}`), { timeout: 30_000 })
  await page.locator(`a[href*="/login?"][href*="template=${slug}"]`).first().click()
  await expect(page.getByRole('heading', { name: 'התחברות ל-Formy', exact: true })).toBeVisible()
  await ready(page)
  await page.locator('input[name="email"]').fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const login = page.waitForResponse(response => response.url() === `${apiBase}/login` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const token = (await (await login).json()).token
  // The template CTA navigates client-side, which can outrun the default
  // 5s expect timeout on a cold dev build.
  await page.waitForURL(new RegExp(`/forms/create\\?.*template=${slug}`), { timeout: 30_000 })
  // Creation is a two-step wizard: a template arrives on the method step as one
  // of the ways to start, and choosing that row is what opens the editor.
  await page.getByTestId('create-method-predefined').click()
  await expect(page.getByTestId('save-form-button')).toBeVisible({ timeout: 30_000 })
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
    [ids.listing]: listingSolo, [ids.area]: 'בדיקת רחוב, בדיקת עיר',
    [ids.name]: 'בדיקת פונה', [ids.email]: 'applicant@example.test',
    [ids.contactPreference]: byEmail, [ids.moveInDate]: '2026-09-20',
    [ids.flexibility]: flexMonth, [ids.tenancyLength]: oneYear,
    [ids.occupants]: 2, [ids.availability]: [eveningView], [ids.statusAck]: true,
  }
  for (const [override, invalidId] of [
    // Without the listing reference an enquiry cannot be attached to a property,
    // which is the only thing that groups several applicants together.
    [{ [ids.listing]: undefined }, ids.listing],
    [{ [ids.area]: undefined }, ids.area],
    [{ [ids.name]: undefined }, ids.name],
    [{ [ids.email]: undefined }, ids.email],
    [{ [ids.email]: 'not-an-email' }, ids.email],
    [{ [ids.contactPreference]: undefined }, ids.contactPreference],
    [{ [ids.moveInDate]: undefined }, ids.moveInDate],
    // An approximate date is fine, but how approximate it is may not be guessed.
    [{ [ids.flexibility]: undefined }, ids.flexibility],
    [{ [ids.tenancyLength]: undefined }, ids.tenancyLength],
    [{ [ids.occupants]: undefined }, ids.occupants],
    [{ [ids.availability]: undefined }, ids.availability],
    // The acknowledgement is the applicant's word that this is not an approval,
    // not a reservation and not a contract; an unticked box is not a default.
    [{ [ids.statusAck]: false }, ids.statusAck],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than quietly stored as a new value.
    [{ [ids.flexibility]: 'rent-flex-month' }, ids.flexibility],
    [{ [ids.availability]: ['rent-view-weekday-evening'] }, ids.availability],
    [{ [ids.contactPreference]: 'rent-contact-email' }, ids.contactPreference],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = Object.keys((await response.json()).errors)
    expect(errors.some(key => key === invalidId || key.startsWith(`${invalidId}.`))).toBe(true)
    // Nothing sensitive is ever demanded: the phone, the upload, the budget and
    // every other optional field must stay genuinely optional.
    for (const optional of optionalIds) {
      if (Object.prototype.hasOwnProperty.call(override, optional)) continue
      expect(errors.some(key => key === optional || key.startsWith(`${optional}.`))).toBe(false)
    }
  }

  // The ticket's two synthetic cases:
  //   case 1, desktop and mouse - one applicant with an approximate move date
  //   and no uploaded document at all;
  //   case 2, mobile and keyboard - two applicants enquiring about the same
  //   property, both of whom stay pending human review.
  const cases: Array<{ viewport: { width: number, height: number }, keyboard: boolean, records: Enquiry[] }> = [
    {
      viewport: { width: 1280, height: 900 }, keyboard: false,
      records: [
        {
          listing: listingSolo, area: 'רחוב בדיקה 4, שכונת בדיקה',
          name: 'בדיקת פונה ראשונה', email: 'applicant-a@example.test',
          contactPreference: byEmail, moveInDate: '2026-09-20', flexibility: flexMonth,
          tenancyLength: twoYears, occupants: '2',
          availability: [eveningView, fridayView],
          requirements: [parking, elevator], pets: 'לא',
          budget: '5,000-5,800',
          questions: 'האם יש ועד בית ומה מועד הפינוי של הדייר הנוכחי?',
          source: 'אתר מודעות',
          notes: 'פנייה בדיונית לצורכי בדיקה. לא צורף שום מסמך.',
        },
      ],
    },
    {
      viewport: { width: 390, height: 844 }, keyboard: true,
      records: [
        {
          listing: listingShared, area: 'רחוב בדיקה 12, שכונת בדיקה',
          name: 'בדיקת פונה שנייה', email: 'applicant-b@example.test',
          contactPreference: byMessage, moveInDate: '2026-09-25', flexibility: flexExact,
          tenancyLength: oneYear, occupants: '3',
          availability: [eveningView],
          requirements: [elevator],
          notes: 'פנייה בדיונית ראשונה לאותו נכס.',
        },
        {
          listing: listingShared, area: 'רחוב בדיקה 12, שכונת בדיקה',
          name: 'בדיקת פונה שלישית', email: 'applicant-c@example.test',
          contactPreference: byEmail, moveInDate: '2026-09-28', flexibility: flexMonth,
          tenancyLength: twoYears, occupants: '2',
          availability: [fridayView],
          requirements: [parking],
          notes: 'פנייה בדיונית שנייה לאותו נכס.',
        },
      ],
    },
  ]
  for (const [index, testCase] of cases.entries()) {
    const context = await browser.newContext({ viewport: testCase.viewport })
    const respondent = await context.newPage()
    for (const [position, record] of testCase.records.entries()) {
      await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
      await expect(respondent.locator(`input[id="${ids.listing}"]`)).toHaveValue('')
      await expect(respondent.locator(`input[id="${ids.budget}"]`)).toHaveValue('')
      await expect(respondent.locator(`input[type="checkbox"][id="${ids.statusAck}"]`)).not.toBeChecked()
      if (!index && !position) {
        await respondent.getByRole('button', { name: submit, exact: true }).click()
        await expect(respondent.locator(`input[id="${ids.listing}"]`)).toHaveAttribute('aria-invalid', 'true')
        await expect(respondent.locator(`input[id="${ids.occupants}"]`)).toHaveAttribute('aria-invalid', 'true')
        // No optional field may be flagged: an enquiry with no phone, no budget
        // and no attachment is a complete enquiry.
        await expect(respondent.locator(`input[id="${ids.budget}"]`)).not.toHaveAttribute('aria-invalid', 'true')
        await expect(respondent.locator(`[id="${ids.attachment}"]`)).not.toHaveAttribute('aria-invalid', 'true')
      }
      await fillEnquiry(respondent, record)
      expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      if (!position) {
        await test.info().attach(index ? 'rental-enquiry-mobile-rtl.png' : 'rental-enquiry-desktop-rtl.png', {
          body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
        })
      }
      const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
      const button = respondent.getByRole('button', { name: submit, exact: true })
      if (testCase.keyboard) {
        await button.focus()
        await respondent.keyboard.press('Enter')
      } else {
        await button.click()
      }
      expect((await submitted).ok()).toBe(true)
      // The success screen describes what was recorded and denies the approval,
      // the hold, the contract and the booked viewing.
      await expect(respondent.getByText('הפנייה ממתינה לבדיקה אנושית', { exact: false })).toBeVisible()
      await expect(respondent.getByText('אינה אישור, אינה קבלה כשוכר, אינה שמירת הנכס ואינה חוזה', { exact: false })).toBeVisible()
      await expect(respondent.getByText('הנכס נשאר זמין למתעניינים נוספים', { exact: false })).toBeVisible()
      await expect(respondent.getByText('ולא נקבעה צפייה', { exact: false })).toBeVisible()
    }
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(3)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(3)
  const rows = stored.data.map(record => record.data)
  const at = email => rows.find(row => row[ids.email] === email)
  const soloApplicant = at('applicant-a@example.test')
  const firstShared = at('applicant-b@example.test')
  const secondShared = at('applicant-c@example.test')
  for (const row of [soloApplicant, firstShared, secondShared]) expect(row).toBeTruthy()

  // Case one: a concrete interest, an explicitly approximate date, and not one
  // document. Nothing was uploaded and nothing was demanded.
  expect(soloApplicant[ids.listing]).toBe(listingSolo)
  expect(soloApplicant[ids.flexibility]).toBe(flexMonth)
  expect(soloApplicant[ids.moveInDate]).toContain('2026-09-20')
  expect(soloApplicant[ids.attachment] ?? null).toBeNull()
  expect(soloApplicant[ids.phone] ?? null).toBeNull()
  expect(Number(soloApplicant[ids.occupants])).toBe(2)
  expect(soloApplicant[ids.availability]).toEqual([eveningView, fridayView])
  expect(soloApplicant[ids.requirements]).toEqual([parking, elevator])
  expect(soloApplicant[ids.statusAck]).toBeTruthy()

  // Case two: two different applicants for one property. Both records exist
  // independently, both carry the same listing reference, and nothing in either
  // record marks one as chosen, ranked or approved.
  expect(firstShared[ids.listing]).toBe(listingShared)
  expect(secondShared[ids.listing]).toBe(listingShared)
  expect(firstShared[ids.name]).not.toBe(secondShared[ids.name])
  expect(firstShared[ids.flexibility]).toBe(flexExact)
  expect(secondShared[ids.flexibility]).toBe(flexMonth)
  expect(rows.filter(row => row[ids.listing] === listingShared)).toHaveLength(2)
  // The platform adds its own submission metadata to every row on every form.
  // "status" there is the submission lifecycle ("completed"), not a tenancy
  // decision, so it is separated out instead of being read as an answer.
  const platformKeys = ['status', 'created_at', 'id', 'submission_id']
  for (const row of [soloApplicant, firstShared, secondShared]) {
    // It is the same lifecycle value for all three, so it cannot be carrying a
    // per-applicant outcome.
    expect(row.status).toBe('completed')
    // Nothing the template itself stores is a decision, a score, a rank or a
    // hold: the form records an enquiry and stops there. "rent-status-ack" is
    // excluded because it is the applicant's acknowledgement that no status was
    // granted.
    const answerKeys = Object.keys(row).filter(key => key !== ids.statusAck && !platformKeys.includes(key))
    expect(answerKeys.length).toBeGreaterThan(10)
    expect(answerKeys.some(key => /status|decision|approv|rank|score|shortlist|reserve/.test(key))).toBe(false)
    // And no identity or financial document was ever collected.
    expect(answerKeys.some(key => /identity|passport|payslip|salary|bank|credit/.test(key))).toBe(false)
  }
  // Three records, not one merged property file.
  expect(rows).toHaveLength(3)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [listingSolo, listingShared, flexMonth, flexExact, eveningView]) {
    expect(csv).toContain(text)
  }
  // A reader of the export sees both applicants for the shared listing.
  expect(csv).toContain('applicant-b@example.test')
  expect(csv).toContain('applicant-c@example.test')
  await test.info().attach('rental-enquiry-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains the rental enquiry intent through the creation wizard and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`landlord-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מנהלת נכסים')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const registered = page.waitForResponse(response => response.url() === `${apiBase}/register` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const response = await registered
  expect(response.ok()).toBe(true)
  const token = (await response.json()).token
  // /welcome is a retired route that now redirects to creation, carrying the
  // chosen template with it, so a registration started from a template link
  // still arrives holding that template.
  await page.waitForURL(new RegExp(`/forms/create\\?.*template=${slug}`), { timeout: 30_000 })
  await expect(page).not.toHaveURL(/\/welcome/)
  await page.getByTestId('create-method-predefined').click()
  await expect(page.getByTestId('save-form-button')).toBeVisible({ timeout: 30_000 })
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
