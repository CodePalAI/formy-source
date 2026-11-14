import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'pet-adoption-application-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'pa-intro',
  animalReference: 'pa-animal-reference',
  animalSpecies: 'pa-animal-species',
  applicantName: 'pa-applicant-name',
  phone: 'pa-phone',
  email: 'pa-email',
  city: 'pa-city',
  household: 'pa-household',
  householdNotes: 'pa-household-notes',
  homeType: 'pa-home-type',
  tenure: 'pa-tenure',
  petPermission: 'pa-pet-permission',
  currentPets: 'pa-current-pets',
  currentPetsDetails: 'pa-current-pets-details',
  experience: 'pa-experience',
  experienceDetails: 'pa-experience-details',
  hoursAlone: 'pa-hours-alone',
  careArrangement: 'pa-care-arrangement',
  vetPlan: 'pa-vet-plan',
  vetName: 'pa-vet-name',
  costAwareness: 'pa-cost-awareness',
  timing: 'pa-timing',
  contactAvailability: 'pa-contact-availability',
  contactMethod: 'pa-contact-method',
  decisionNote: 'pa-decision-note',
  constraints: 'pa-constraints',
  questionsForShelter: 'pa-questions-for-shelter',
  consent: 'pa-consent',
  recordNote: 'pa-record-note',
}
const speciesDog = 'כלב'
const speciesUndecided = 'עדיין לא בחרנו'
const householdFamily = 'משפחה עם ילדים'
const householdAlone = 'גר או גרה לבד'
const homeFencedYard = 'בית עם חצר מגודרת'
const homeNoBalcony = 'דירה ללא מרפסת או חצר'
const tenureOwned = 'בבעלותנו'
const tenureRented = 'בשכירות'
const permissionNotNeeded = 'לא נדרש אישור — הבית בבעלותנו'
const permissionNotAsked = 'עוד לא שאלתי את בעל הדירה'
const petsNone = 'אין כרגע בעלי חיים בבית'
const petsDog = 'כלב'
const petsCat = 'חתול'
const experienceFirst = 'זו הפעם הראשונה'
const experienceOwnNow = 'יש לי חיה משלי כרגע'
const hoursUpToFour = 'עד 4 שעות'
const hoursOverEight = 'יותר מ-8 שעות'
const vetRegular = 'יש לנו וטרינר קבוע'
const vetRecommendation = 'נשמח להמלצה מהעמותה'
const costReady = 'מכירים את ההוצאות ונערכנו אליהן'
const costCurious = 'נשמח לדעת למה לצפות'
const timingFlexible = 'גמישים, מחכים להתאמה הנכונה'
const timingSoon = 'בהקדם האפשרי'
const availabilityEvening = 'ערב בימי חול'
const availabilityFriday = 'ימי שישי'
const contactPhone = 'שיחת טלפון'
const contactEmail = 'אימייל'
const submit = 'שליחת הבקשה לעמותה'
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
// so a multi-line care arrangement stays part of its own row.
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

type Application = {
  animalReference: string, animalSpecies: string, applicantName: string,
  phone: string, email: string, city: string, household: string,
  homeType: string, tenure: string, petPermission: string,
  currentPets: string[], experience: string, hoursAlone: string,
  careArrangement: string, vetPlan: string, costAwareness: string,
  timing: string, contactAvailability: string[], contactMethod: string,
  householdNotes?: string, currentPetsDetails?: string,
  experienceDetails?: string, vetName?: string,
  constraints?: string, questionsForShelter?: string,
}

async function fillApplication(page: Page, record: Application) {
  await ready(page)
  await page.locator(`input[id="${ids.animalReference}"]`).fill(record.animalReference)
  await page.locator(`input[id="${ids.applicantName}"]`).fill(record.applicantName)
  await page.locator(`input[id="${ids.phone}"]`).fill(record.phone)
  await page.locator(`input[id="${ids.email}"]`).fill(record.email)
  await page.locator(`input[id="${ids.city}"]`).fill(record.city)
  await page.locator(`textarea[id="${ids.careArrangement}"]`).fill(record.careArrangement)
  if (record.householdNotes) await page.locator(`textarea[id="${ids.householdNotes}"]`).fill(record.householdNotes)
  if (record.currentPetsDetails) await page.locator(`textarea[id="${ids.currentPetsDetails}"]`).fill(record.currentPetsDetails)
  if (record.experienceDetails) await page.locator(`textarea[id="${ids.experienceDetails}"]`).fill(record.experienceDetails)
  if (record.vetName) await page.locator(`input[id="${ids.vetName}"]`).fill(record.vetName)
  if (record.constraints) await page.locator(`textarea[id="${ids.constraints}"]`).fill(record.constraints)
  if (record.questionsForShelter) await page.locator(`textarea[id="${ids.questionsForShelter}"]`).fill(record.questionsForShelter)
  await chooseMany(page, ids.currentPets, record.currentPets)
  await chooseMany(page, ids.contactAvailability, record.contactAvailability)
  await choose(page, ids.animalSpecies, record.animalSpecies)
  await choose(page, ids.household, record.household)
  await choose(page, ids.homeType, record.homeType)
  await choose(page, ids.tenure, record.tenure)
  await choose(page, ids.petPermission, record.petPermission)
  await choose(page, ids.experience, record.experience)
  await choose(page, ids.hoursAlone, record.hoursAlone)
  await choose(page, ids.vetPlan, record.vetPlan)
  await choose(page, ids.costAwareness, record.costAwareness)
  await choose(page, ids.timing, record.timing)
  await choose(page, ids.contactMethod, record.contactMethod)
  await page.locator(`input[type="checkbox"][id="${ids.consent}"]`).check()
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(29)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(29)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.animalReference, ids.animalSpecies, ids.applicantName, ids.phone,
    ids.email, ids.city, ids.household, ids.homeType, ids.tenure,
    ids.petPermission, ids.currentPets, ids.experience, ids.hoursAlone,
    ids.careArrangement, ids.vetPlan, ids.costAwareness, ids.timing,
    ids.contactAvailability, ids.contactMethod, ids.consent,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // Nothing in the published form scores, weights or ranks an applicant, so no
  // answer can silently disqualify anyone after the copy is taken.
  for (const field of form.properties) {
    expect(field.formula).toBeUndefined()
    expect(field.score).toBeUndefined()
  }
  expect(form.properties.filter(field => field.type === 'computed')).toHaveLength(0)
  // The three answers most likely to read as disqualifying survive the publish
  // path as ordinary selectable options.
  expect(byId[ids.homeType].select.options.map(option => option.name)).toContain(homeNoBalcony)
  expect(byId[ids.experience].select.options.map(option => option.name)[0]).toBe(experienceFirst)
  expect(byId[ids.hoursAlone].select.options.map(option => option.name)).toContain(hoursOverEight)
  // "I have not asked the landlord yet" and "I do not know" stay answerable.
  expect(byId[ids.petPermission].select.options.map(option => option.name)).toEqual(expect.arrayContaining([
    permissionNotAsked, 'לא ידוע לי מה המצב',
  ]))
  // A stated "no animals at all" is an option rather than an empty field.
  expect(byId[ids.currentPets]).toMatchObject({ type: 'multi_select', required: true })
  expect(byId[ids.currentPets].multi_select.options.map(option => option.name)[0]).toBe(petsNone)
  expect(byId[ids.contactAvailability]).toMatchObject({ type: 'multi_select', required: true })
  expect(byId[ids.consent]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.consent].value).toBeUndefined()
  expect(byId[ids.constraints]).toMatchObject({ type: 'text', required: false, multi_lines: true })
  expect(byId[ids.intro].content).toContain('אין להעלות או להקליד תעודת זהות')
  expect(byId[ids.decisionNote].content).toContain('אין ניקוד, אין סף עובר')
  // No upload, signature or payment field reaches the published form, and no
  // field id invites an identity or financial document.
  expect(form.properties.filter(field => ['files', 'file', 'signature', 'payment'].includes(field.type))).toHaveLength(0)
  expect(form.properties.filter(field => /passport|id_?number|salary|income|iban|account|payment|price|card/i.test(field.id))).toHaveLength(0)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, an experienced adopter applying on a phone and a first-time adopter who is not filtered out, both stored and exported with their stated constraints intact', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(20)

  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain(permissionNotAsked)
  expect(html).toContain(experienceFirst)
  expect(html).toContain('application/ld+json')
  // The public page never sells an automatic decision, a reserved animal or a
  // signed agreement. Each denial is stated in words, so it is asserted
  // positively and a lookbehind bans only the affirmative claim.
  expect(html).toContain('אין בטופס חישוב, אין סף עובר')
  expect(html).toContain('אינו מאשר אימוץ')
  expect(html).not.toMatch(/(?<!אינו |אינה |אין |ללא )מאשר אימוץ אוטומטית/)
  expect(html).not.toContain('בעל החיים שמור עבורכם')
  expect(html).toContain('אין בשליחה חתימה')
  expect(html).not.toContain('הסכם אימוץ מוכן לחתימה')
  expect(html).not.toContain('ניקוד התאמה')

  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/אימוץ/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillApplication(page, {
    animalReference: 'לונה, מודעה 214', animalSpecies: speciesDog,
    applicantName: 'דנה דוגמה', phone: '050-123 4567',
    email: 'dana@example.test', city: 'חיפה',
    household: householdFamily, homeType: homeFencedYard, tenure: tenureOwned,
    petPermission: permissionNotNeeded, currentPets: [petsDog],
    experience: experienceOwnNow, hoursAlone: hoursUpToFour,
    careArrangement: 'אני מטפלת ביום-יום, בן הזוג מחליף בערבים',
    vetPlan: vetRegular, costAwareness: costReady, timing: timingFlexible,
    contactAvailability: [availabilityEvening], contactMethod: contactPhone,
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
  // The editor route compiles on first request in the dev server, so the
  // redirect after login can outlast the 5s default expect timeout.
  await expect(page).toHaveURL(new RegExp(`/forms/create\\?.*template=${slug}`), { timeout: 60_000 })
  await expect(page.getByTestId('save-form-button')).toBeVisible({ timeout: 60_000 })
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
    [ids.animalReference]: 'לונה, מודעה 214', [ids.animalSpecies]: speciesDog,
    [ids.applicantName]: 'דנה דוגמה', [ids.phone]: '050-123 4567',
    [ids.email]: 'dana@example.test', [ids.city]: 'חיפה',
    [ids.household]: householdFamily, [ids.homeType]: homeFencedYard,
    [ids.tenure]: tenureOwned, [ids.petPermission]: permissionNotNeeded,
    [ids.currentPets]: [petsDog], [ids.experience]: experienceOwnNow,
    [ids.hoursAlone]: hoursUpToFour,
    [ids.careArrangement]: 'אני מטפלת ביום-יום, בן הזוג מחליף בערבים',
    [ids.vetPlan]: vetRegular, [ids.costAwareness]: costReady,
    [ids.timing]: timingFlexible, [ids.contactAvailability]: [availabilityEvening],
    [ids.contactMethod]: contactPhone, [ids.consent]: true,
  }
  for (const [override, invalidId] of [
    [{ [ids.animalReference]: undefined }, ids.animalReference],
    [{ [ids.animalSpecies]: undefined }, ids.animalSpecies],
    [{ [ids.applicantName]: undefined }, ids.applicantName],
    [{ [ids.phone]: undefined }, ids.phone],
    [{ [ids.email]: undefined }, ids.email],
    [{ [ids.city]: undefined }, ids.city],
    [{ [ids.household]: undefined }, ids.household],
    [{ [ids.homeType]: undefined }, ids.homeType],
    [{ [ids.tenure]: undefined }, ids.tenure],
    [{ [ids.petPermission]: undefined }, ids.petPermission],
    // "No animals at all" must be stated: an empty field is not that answer.
    [{ [ids.currentPets]: undefined }, ids.currentPets],
    [{ [ids.experience]: undefined }, ids.experience],
    [{ [ids.hoursAlone]: undefined }, ids.hoursAlone],
    [{ [ids.careArrangement]: undefined }, ids.careArrangement],
    [{ [ids.vetPlan]: undefined }, ids.vetPlan],
    [{ [ids.costAwareness]: undefined }, ids.costAwareness],
    [{ [ids.timing]: undefined }, ids.timing],
    [{ [ids.contactAvailability]: undefined }, ids.contactAvailability],
    [{ [ids.contactMethod]: undefined }, ids.contactMethod],
    // The data-handling consent is never assumed from a submission.
    [{ [ids.consent]: undefined }, ids.consent],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new answer.
    [{ [ids.petPermission]: 'pa-pet-permission-3' }, ids.petPermission],
    [{ [ids.experience]: 'pa-experience-1' }, ids.experience],
    [{ [ids.currentPets]: ['pa-current-pets-1'] }, ids.currentPets],
    // An answer outside the defined options is refused too.
    [{ [ids.hoursAlone]: 'תלוי במזג האוויר' }, ids.hoursAlone],
    [{ [ids.email]: 'dana-at-example' }, ids.email],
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
    // The fields that exist so an applicant can explain themselves never become
    // collateral blockers: a short, honest application is complete.
    for (const optional of [
      ids.householdNotes, ids.currentPetsDetails, ids.experienceDetails,
      ids.vetName, ids.constraints, ids.questionsForShelter,
    ]) expect(failed).not.toContain(optional)
  }

  const applications = [
    {
      viewport: { width: 390, height: 844 },
      // The experienced adopter: another dog already at home, so compatibility
      // is the thing to discuss rather than a reason to stop.
      animalReference: 'לונה, מודעה 214', animalSpecies: speciesDog,
      applicantName: 'דנה דוגמה', phone: '050-123 4567',
      email: 'dana@example.test', city: 'חיפה',
      household: householdFamily,
      householdNotes: 'ילדים בני 6 ו-9, שניהם גדלו עם כלבה בבית',
      homeType: homeFencedYard, tenure: tenureOwned,
      petPermission: permissionNotNeeded,
      currentPets: [petsDog],
      currentPetsDetails: 'כלבה בת 7, מעוקרת ומחוסנת, רגועה עם כלבים ולא מכירה חתולים',
      experience: experienceOwnNow,
      experienceDetails: 'גידלנו כלבה מגור ועד גיל 7',
      hoursAlone: hoursUpToFour,
      careArrangement: 'אני מטפלת ביום-יום, בן הזוג מחליף בערבים, ובחופשות שכנה שמכירה את הכלבה',
      vetPlan: vetRegular, vetName: 'מרפאת דוגמה, קריית ים',
      costAwareness: costReady, timing: timingFlexible,
      contactAvailability: [availabilityEvening], contactMethod: contactPhone,
      questionsForShelter: 'איך היא מגיבה לרעש, והאם היא מכירה חתולים?',
      constraints: 'נבקש מפגש בין שתי הכלבות לפני החלטה',
    },
    {
      viewport: { width: 1280, height: 900 },
      // The first-time adopter: rented flat with no balcony, permission not yet
      // asked, over eight hours alone and no prior experience. Every one of
      // those is stored as stated and none of them rejects the application.
      animalReference: 'טרם נבחר', animalSpecies: speciesUndecided,
      applicantName: 'יובל דוגמה', phone: '052-987 6543',
      email: 'yuval@example.test', city: 'באר שבע',
      household: householdAlone, homeType: homeNoBalcony, tenure: tenureRented,
      petPermission: permissionNotAsked,
      currentPets: [petsNone],
      experience: experienceFirst,
      hoursAlone: hoursOverEight,
      careArrangement: 'אני לבד בבית, שכן מוציא בצהריים בימים ארוכים',
      vetPlan: vetRecommendation, costAwareness: costCurious,
      timing: timingSoon,
      contactAvailability: [availabilityEvening, availabilityFriday],
      contactMethod: contactEmail,
      constraints: 'אני עוברת דירה בעוד חודשיים, לדירה שבה מותר להחזיק חיות',
    },
  ]
  for (const [index, record] of applications.entries()) {
    const context = await browser.newContext({ viewport: record.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // The document warning and the "no score decides this" notice are both on
    // screen before anything is typed, on the phone as well as the desk.
    await expect(respondent.locator('.open-complete-form')).toContainText('אין להעלות או להקליד תעודת זהות')
    await expect(respondent.locator('.open-complete-form')).toContainText('אין ניקוד, אין סף עובר')
    await expect(respondent.locator(`input[id="${ids.animalReference}"]`)).toHaveValue('')
    await expect(respondent.locator(`input[type="checkbox"][id="${ids.consent}"]`)).not.toBeChecked()
    // The free-text constraint field is present and empty for every applicant,
    // not revealed only after a "wrong" answer.
    const constraints = respondent.locator(`textarea[id="${ids.constraints}"]`)
    await expect(constraints).toHaveValue('')
    await expect(constraints).toBeEditable()
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.animalReference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.applicantName}"]`)).toHaveAttribute('aria-invalid', 'true')
      // A reload clears the alert and returns an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.animalReference}"]`)).toHaveValue('')
    }
    await fillApplication(respondent, record)
    if (record.constraints) await expect(constraints).toHaveValue(record.constraints)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('pet-adoption-application-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen says what was recorded and refuses to claim an
    // approval, a reserved animal or a scheduled handover.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('הבקשה נשמרה והועברה לעמותה')
    await expect(success).toContainText('שמירת הבקשה אינה אישור אימוץ')
    await expect(success).toContainText('ביקור בית, הסכם אימוץ והעברה בפועל נעשים בנפרד')
    await expect(success).not.toContainText('הבקשה אושרה')
    await expect(success).not.toContainText('בעל החיים שמור עבורכם')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  const experienced = stored.data.find(record => record.data[ids.applicantName] === 'דנה דוגמה')
  const firstTime = stored.data.find(record => record.data[ids.applicantName] === 'יובל דוגמה')
  expect(experienced).toBeTruthy()
  expect(firstTime).toBeTruthy()

  // Case one: the experienced adopter. The identified animal, the resident dog
  // and the compatibility request are all stored so the shelter can match the
  // application and open the conversation it asks for.
  expect(experienced.data[ids.animalReference]).toBe('לונה, מודעה 214')
  expect(experienced.data[ids.animalSpecies]).toBe(speciesDog)
  expect(experienced.data[ids.currentPets]).toEqual([petsDog])
  expect(experienced.data[ids.currentPets]).not.toContain(petsNone)
  expect(experienced.data[ids.currentPetsDetails]).toContain('לא מכירה חתולים')
  expect(experienced.data[ids.constraints]).toContain('מפגש בין שתי הכלבות')
  expect(experienced.data[ids.questionsForShelter]).toContain('מכירה חתולים')
  expect(experienced.data[ids.contactAvailability]).toEqual([availabilityEvening])
  expect(experienced.data[ids.contactMethod]).toBe(contactPhone)
  expect(experienced.data[ids.consent]).toBeTruthy()

  // Case two: the first-time adopter. Every answer that a scoring form would
  // have used to reject them is stored exactly as stated, and the record is
  // indistinguishable in status from the experienced one.
  expect(firstTime.data[ids.experience]).toBe(experienceFirst)
  expect(firstTime.data[ids.hoursAlone]).toBe(hoursOverEight)
  expect(firstTime.data[ids.homeType]).toBe(homeNoBalcony)
  expect(firstTime.data[ids.tenure]).toBe(tenureRented)
  expect(firstTime.data[ids.petPermission]).toBe(permissionNotAsked)
  // "No animals at all" is stored as the stated option, not as an empty cell.
  expect(firstTime.data[ids.currentPets]).toEqual([petsNone])
  expect(firstTime.data[ids.currentPets] ?? null).not.toBeNull()
  expect(firstTime.data[ids.constraints]).toContain('עוברת דירה')
  expect(firstTime.data[ids.animalReference]).toBe('טרם נבחר')
  expect(firstTime.data[ids.animalSpecies]).toBe(speciesUndecided)
  expect(firstTime.data[ids.vetPlan]).toBe(vetRecommendation)
  expect(firstTime.data[ids.costAwareness]).toBe(costCurious)
  // Neither record carries a status, a score or a decision: the platform stored
  // an application, and the decision stays with a person outside the form.
  for (const record of [experienced, firstTime]) {
    const answered = Object.keys(record.data).filter(key => key.startsWith('pa-'))
    expect(answered.filter(key => /score|rating|approved|rejected|decision/i.test(key))).toHaveLength(0)
    expect(answered.filter(key => /passport|id_?number|salary|income|iban|account|card/i.test(key))).toHaveLength(0)
    expect(record.data[ids.careArrangement]).toBeTruthy()
  }
  // The optional fields the first-time applicant skipped stayed empty rather
  // than being filled in with a default on their behalf.
  expect(firstTime.data[ids.currentPetsDetails] ?? null).toBeNull()
  expect(firstTime.data[ids.experienceDetails] ?? null).toBeNull()
  expect(firstTime.data[ids.vetName] ?? null).toBeNull()

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [speciesDog, permissionNotAsked, petsNone, experienceFirst, hoursOverEight]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const experiencedRow = rows.find(row => row.includes('דנה דוגמה'))
  const firstTimeRow = rows.find(row => row.includes('יובל דוגמה'))
  expect(experiencedRow).toBeTruthy()
  expect(firstTimeRow).toBeTruthy()
  // Neither record inherits the other's animal, home, experience or notes.
  expect(experiencedRow).toContain('לונה, מודעה 214')
  expect(experiencedRow).toContain(experienceOwnNow)
  expect(experiencedRow).not.toContain('טרם נבחר')
  expect(experiencedRow).not.toContain(permissionNotAsked)
  expect(experiencedRow).not.toContain('עוברת דירה')
  expect(firstTimeRow).toContain(permissionNotAsked)
  expect(firstTimeRow).toContain(hoursOverEight)
  expect(firstTimeRow).toContain('עוברת דירה')
  expect(firstTimeRow).not.toContain('לונה, מודעה 214')
  expect(firstTimeRow).not.toContain('מפגש בין שתי הכלבות')
  // The export carries the constraint the applicant wrote, so the explanation
  // survives to the person who reads the spreadsheet.
  const header = rows[0]
  expect(header).toContain('אילוץ או הסתייגות שחשוב שנדע עליהם מראש')
  expect(header).toContain('בעלי חיים שכבר גרים אצלכם')
  expect(header).toContain('אישור להחזקת בעלי חיים במקום המגורים')
  expect(header).toContain('מי מטפל ביום-יום, ומה קורה בחופשה או במחלה')
  // No exported column is a score, a decision or an identity document.
  expect(header).not.toMatch(/ניקוד|ציון|החלטה|אושר|נדחה|תעודת זהות|תלוש|חשבון בנק/)
  await test.info().attach('pet-adoption-application-export.csv', { body: csv, contentType: 'text/csv' })

  // A second application from the same person for a different animal is a new
  // record: there is no repeating section, and the first application is not
  // overwritten by the second.
  const second = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.animalReference]: 'מיצי, מודעה 260',
      [ids.animalSpecies]: 'חתול', [ids.currentPets]: [petsDog, petsCat],
      [ids.constraints]: 'מבקשים לשמוע גם על חתול, אחרי המפגש עם הכלבה',
    },
  })
  expect(second.ok()).toBe(true)
  const after = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(after.meta.total).toBe(3)
  const secondRecord = after.data.find(record => record.data[ids.animalReference] === 'מיצי, מודעה 260')
  expect(secondRecord).toBeTruthy()
  expect(secondRecord.data[ids.currentPets]).toEqual([petsDog, petsCat])
  // The first application still says exactly what it said before.
  const experiencedAfter = after.data.find(record => record.id === experienced.id)
  expect(experiencedAfter.data[ids.animalReference]).toBe('לונה, מודעה 214')
  expect(experiencedAfter.data[ids.currentPets]).toEqual([petsDog])

  // A third applicant states the least flattering combination available and is
  // still accepted, stored and left without any decision attached.
  const unpolished = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.applicantName]: 'רון דוגמה', [ids.email]: 'ron@example.test',
      [ids.animalReference]: 'טרם נבחר', [ids.animalSpecies]: speciesUndecided,
      [ids.household]: householdAlone, [ids.homeType]: homeNoBalcony,
      [ids.tenure]: tenureRented, [ids.petPermission]: 'לא ידוע לי מה המצב',
      [ids.currentPets]: [petsNone], [ids.experience]: experienceFirst,
      [ids.hoursAlone]: hoursOverEight, [ids.vetPlan]: 'עוד לא חשבנו על זה',
      [ids.costAwareness]: costCurious, [ids.timing]: timingSoon,
      [ids.careArrangement]: 'אני לבד, עוד לא סידרתי מענה לימים ארוכים',
    },
  })
  expect(unpolished.ok()).toBe(true)
  const final = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(final.meta.total).toBe(4)
  const unpolishedRecord = final.data.find(record => record.data[ids.applicantName] === 'רון דוגמה').data
  expect(unpolishedRecord[ids.petPermission]).toBe('לא ידוע לי מה המצב')
  expect(unpolishedRecord[ids.vetPlan]).toBe('עוד לא חשבנו על זה')
  expect(unpolishedRecord[ids.experience]).toBe(experienceFirst)
  expect(unpolishedRecord[ids.hoursAlone]).toBe(hoursOverEight)
  expect(unpolishedRecord[ids.careArrangement]).toContain('עוד לא סידרתי')
})
