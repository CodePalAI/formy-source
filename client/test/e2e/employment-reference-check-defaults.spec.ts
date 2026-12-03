import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'employment-reference-check-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'rf-intro',
  candidateName: 'rf-candidate-name',
  position: 'rf-position',
  requestingOrg: 'rf-requesting-org',
  recruiterName: 'rf-recruiter-name',
  recruiterEmail: 'rf-recruiter-email',
  purpose: 'rf-purpose',
  consentNote: 'rf-consent-note',
  authorized: 'rf-candidate-authorized',
  refereeName: 'rf-referee-name',
  refereeEmail: 'rf-referee-email',
  refereePhone: 'rf-referee-phone',
  refereeRole: 'rf-referee-role',
  refereeOrg: 'rf-referee-org',
  relationship: 'rf-relationship',
  workedFrom: 'rf-worked-from',
  workedTo: 'rf-worked-to',
  frequency: 'rf-contact-frequency',
  scopeNote: 'rf-scope-note',
  responseChoice: 'rf-response-choice',
  limitedReason: 'rf-limited-reason',
  responsibilities: 'rf-responsibilities',
  exampleStrength: 'rf-example-strength',
  exampleDifficulty: 'rf-example-difficulty',
  collaboration: 'rf-collaboration',
  notKnown: 'rf-not-known',
  workAgain: 'rf-would-work-again',
  furtherContact: 'rf-further-contact',
  responseDate: 'rf-response-date',
  declaration: 'rf-declaration',
  limitsNote: 'rf-limits-note',
}
const declineFull = 'בוחר/ת שלא להשיב לגופו של עניין'
const declineFacts = 'משיב/ה רק על נתוני ההעסקה שאני יודע/ת בוודאות'
const answerFull = 'משיב/ה על השאלון במלואו, בגבולות ידיעתי'
const relationManager = 'הייתי המנהל/ת הישיר/ה שלו/ה'
const relationPeer = 'עבדנו יחד באותו צוות'
const consentDirect = 'כן, המועמד/ת פנה/תה אליי מראש ומסר/ה שאתן פרטיו/ה'
const consentRelayed = 'כן, נמסר לי בפנייה שהמועמד/ת אישר/ה זאת'
const purposeActive = 'הליך גיוס פעיל לתפקיד מסוים'
const againRole = 'כן, בהתאם לאופי התפקיד'
const againDecline = 'מעדיף/ה שלא להשיב על כך'
const contactEmail = 'כן, בדואר אלקטרוני'
const contactNo = 'לא, מעדיף/ה לא להמשיך את ההתכתבות'
const submit = 'שליחת חוות הדעת'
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
// so a multi-line free-text answer stays part of its own row.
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

// Both date fields are popover calendars, not typed inputs.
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
}

type Reference = {
  candidateName: string, position: string, requestingOrg: string,
  recruiterName: string, recruiterEmail: string, purpose: string,
  authorized: string, refereeName: string, refereeEmail: string,
  refereeRole: string, refereeOrg: string, relationship: string,
  workedFromDay: number, responseDay: number, responseChoice: string,
  notKnown: string, workedToDay?: number, frequency?: string,
  limitedReason?: string, responsibilities?: string, exampleStrength?: string,
  exampleDifficulty?: string, collaboration?: string, workAgain?: string,
  furtherContact?: string,
}

async function fillReference(page: Page, record: Reference) {
  await ready(page)
  await page.locator(`input[id="${ids.candidateName}"]`).fill(record.candidateName)
  await page.locator(`input[id="${ids.position}"]`).fill(record.position)
  await page.locator(`input[id="${ids.requestingOrg}"]`).fill(record.requestingOrg)
  await page.locator(`input[id="${ids.recruiterName}"]`).fill(record.recruiterName)
  await page.locator(`input[id="${ids.recruiterEmail}"]`).fill(record.recruiterEmail)
  await page.locator(`input[id="${ids.refereeName}"]`).fill(record.refereeName)
  await page.locator(`input[id="${ids.refereeEmail}"]`).fill(record.refereeEmail)
  await page.locator(`input[id="${ids.refereeRole}"]`).fill(record.refereeRole)
  await page.locator(`input[id="${ids.refereeOrg}"]`).fill(record.refereeOrg)
  await page.locator(`textarea[id="${ids.notKnown}"]`).fill(record.notKnown)
  if (record.limitedReason) await page.locator(`textarea[id="${ids.limitedReason}"]`).fill(record.limitedReason)
  if (record.responsibilities) await page.locator(`textarea[id="${ids.responsibilities}"]`).fill(record.responsibilities)
  if (record.exampleStrength) await page.locator(`textarea[id="${ids.exampleStrength}"]`).fill(record.exampleStrength)
  if (record.exampleDifficulty) await page.locator(`textarea[id="${ids.exampleDifficulty}"]`).fill(record.exampleDifficulty)
  if (record.collaboration) await page.locator(`textarea[id="${ids.collaboration}"]`).fill(record.collaboration)
  await choose(page, ids.purpose, record.purpose)
  await choose(page, ids.authorized, record.authorized)
  await choose(page, ids.relationship, record.relationship)
  await choose(page, ids.responseChoice, record.responseChoice)
  if (record.frequency) await choose(page, ids.frequency, record.frequency)
  if (record.workAgain) await choose(page, ids.workAgain, record.workAgain)
  if (record.furtherContact) await choose(page, ids.furtherContact, record.furtherContact)
  await pickDate(page, ids.workedFrom, record.workedFromDay)
  if (record.workedToDay) await pickDate(page, ids.workedTo, record.workedToDay)
  await pickDate(page, ids.responseDate, record.responseDay)
  await page.locator(`input[type="checkbox"][id="${ids.declaration}"]`).check()
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(32)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(32)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.candidateName, ids.position, ids.requestingOrg, ids.recruiterName,
    ids.recruiterEmail, ids.purpose, ids.authorized, ids.refereeName,
    ids.refereeEmail, ids.refereeRole, ids.refereeOrg, ids.relationship,
    ids.workedFrom, ids.responseChoice, ids.notKnown, ids.responseDate,
    ids.declaration,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // Declining survives the publish path as the first option offered, so the
  // referee never has to scroll past three cooperative answers to refuse.
  expect(byId[ids.responseChoice].select.options.map(option => option.name)).toEqual([
    declineFull, declineFacts, answerFull,
  ])
  // "I do not know whether consent was given" stays a first-class answer.
  expect(byId[ids.authorized].select.options.map(option => option.name)).toContain('לא ידוע לי אם ניתן אישור')
  // Nothing scores, ranks or computes a hiring verdict after the copy.
  for (const field of form.properties) {
    expect(field.formula).toBeUndefined()
    expect(field.score).toBeUndefined()
  }
  expect(form.properties.filter(field => field.type === 'computed')).toHaveLength(0)
  expect(form.properties.filter(field => field.type === 'number')).toHaveLength(0)
  expect(form.properties.filter(field => /score|rating|rank|verified|background|fit/i.test(field.id))).toHaveLength(0)
  // The knowledge limit is a required free-text answer, never a select that
  // would let the form guess the shape of what someone does not know.
  expect(byId[ids.notKnown]).toMatchObject({ type: 'text', required: true, multi_lines: true })
  expect(byId[ids.notKnown].select).toBeUndefined()
  // Every substantive answer stays optional, which is what makes the decline
  // path a real path rather than a label.
  for (const id of [
    ids.limitedReason, ids.responsibilities, ids.exampleStrength,
    ids.exampleDifficulty, ids.collaboration, ids.workAgain,
    ids.furtherContact, ids.workedTo, ids.refereePhone, ids.frequency,
  ]) expect(byId[id].required).toBeFalsy()
  // Neither date is prefilled, so no record claims a date nobody stated.
  expect(byId[ids.workedFrom]).toMatchObject({ type: 'date', required: true, prefill_today: false })
  expect(byId[ids.responseDate]).toMatchObject({ type: 'date', required: true, prefill_today: false })
  expect(form.properties.filter(field => field.type === 'date' && field.prefill_today === true)).toHaveLength(0)
  expect(byId[ids.declaration]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.declaration].value).toBeUndefined()
  expect(byId[ids.intro].content).toContain('אין להזין כאן מידע רפואי, מספרי זהות, פרטי שכר')
  expect(byId[ids.consentNote].content).toContain('הטופס אינו מאמת שהאישור ניתן')
  // No protected-trait, criminal or credit question survives publication.
  const published = JSON.stringify(form.properties)
  for (const banned of ['גיל המועמד', 'מצב משפחתי', 'הריון', 'מצב בריאותי', 'שירות צבאי', 'עבר פלילי', 'דירוג אשראי']) {
    expect(published).not.toContain(banned)
  }
  // Free plan disables file_upload, so no upload, signature or payment field
  // reaches the published form.
  expect(form.properties.filter(field => ['files', 'file', 'signature', 'payment'].includes(field.type))).toHaveLength(0)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a former manager answering in full on a phone and a colleague declining substantive answers on desktop, both stored and exported as bounded personal accounts that never read as a verified background report', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(17)

  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  // SSR escapes "/" in the payload, so the option copy is asserted through
  // slash-free substrings of the same two labels.
  expect(html).toContain('שלא להשיב לגופו של עניין')
  expect(html).toContain('על השאלון במלואו, בגבולות ידיעתי')
  expect(html).toContain('application/ld+json')
  // The public page never sells a background check, an identity guarantee, a
  // score or an automatic rejection. Each denial is stated in words, so it is
  // asserted positively and a lookbehind bans only the affirmative claim.
  expect(html).toContain('השאלון אינו בדיקת רקע')
  expect(html).toContain('<strong>נשמרת חוות דעת אישית של אדם אחד, ולא דוח מאומת.</strong>')
  expect(html).toContain('<strong>הטופס אינו מחשב ציון, אינו מדרג ממליצים או מועמדים ואינו מסנן אף אחד.</strong>')
  expect(html).toMatch(/הוא אינו מאמת את זהות הממליץ/)
  expect(html).toMatch(/כל אדם עם הקישור יכול למלא אותו, וכתובת דואר אלקטרוני שהוזנה אינה הוכחת זהות/)
  // Two denials live inside their own FAQ question, which is asserted
  // positively so its prefix can be excluded from the ban below.
  expect(html).toContain('האם השאלון מהווה בדיקת רקע או אימות עובדות')
  const denied = '(?<!אינו |אינה |ואינו |ואינה |אין |ללא |ולא |לא |מהווה |או )'
  expect(html).not.toMatch(new RegExp(`${denied}בדיקת רקע`))
  expect(html).not.toMatch(new RegExp(`${denied}אימות עובדות`))
  expect(html).not.toMatch(new RegExp(`${denied}דוח מאומת`))
  expect(html).not.toContain('ציון התאמה')
  expect(html).not.toContain('מאושר לגיוס')
  expect(html).not.toContain('הטופס מאמת את זהות הממליץ')
  // The refusal path is advertised on the public page, not hidden in the form.
  expect(html).toContain('<strong>שאלון שנשלח בלי תשובות תוכן הוא הגשה תקינה ולא טיוטה חסרה.</strong>')
  // The protected-trait ban is stated where a copier will read it.
  expect(html).toMatch(/אין בשאלון שאלות על גיל, מצב משפחתי, הריון, מצב בריאותי, דת, לאום, מוצא/)

  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/ממליצים/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillReference(page, {
    candidateName: 'נועה דוגמה',
    position: 'מפתחת תוכנה בכירה',
    requestingOrg: 'חברת דוגמה טכנולוגיות',
    recruiterName: 'שירה דוגמה',
    recruiterEmail: 'recruiter@example.test',
    purpose: purposeActive,
    authorized: consentDirect,
    refereeName: 'אורי דוגמה',
    refereeEmail: 'referee@example.test',
    refereeRole: 'ראש צוות פיתוח',
    refereeOrg: 'ארגון דוגמה קודם',
    relationship: relationManager,
    workedFromDay: 3,
    responseDay: 18,
    responseChoice: answerFull,
    notKnown: 'לא עבדנו יחד מאז אמצע 2024 ואין לי ידיעה על תפקידה הנוכחי או על ניהול אנשים',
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
  const loginResponse = await login
  // A failed login must report itself rather than surfacing as a URL timeout
  // further down, which is a different defect with a different fix.
  expect(loginResponse.ok()).toBe(true)
  const token = (await loginResponse.json()).token
  expect(token).toBeTruthy()
  // The editor route compiles on first request in the dev server, so the
  // redirect after login can outlast the 5s default expect timeout.
  await expect(page).toHaveURL(new RegExp(`/forms/create\\?.*template=${slug}`), { timeout: 60_000 })
  // Since the launchpad was retired, /forms/create?template=… opens the
  // two-step creation wizard rather than the editor, and the method defaults to
  // AI. The template the visit arrived with has to be chosen explicitly, and
  // the row offering it must name this template rather than a generic starter.
  const predefined = page.getByTestId('create-method-predefined')
  await expect(predefined).toBeVisible({ timeout: 90_000 })
  await expect(predefined).toContainText('שאלון ממליצים למועמד לעבודה')
  await predefined.click()
  await expect(page.getByTestId('save-form-button')).toBeVisible({ timeout: 90_000 })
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
    [ids.candidateName]: 'נועה דוגמה',
    [ids.position]: 'מפתחת תוכנה בכירה',
    [ids.requestingOrg]: 'חברת דוגמה טכנולוגיות',
    [ids.recruiterName]: 'שירה דוגמה',
    [ids.recruiterEmail]: 'recruiter@example.test',
    [ids.purpose]: purposeActive,
    [ids.authorized]: consentDirect,
    [ids.refereeName]: 'אורי דוגמה',
    [ids.refereeEmail]: 'referee@example.test',
    [ids.refereeRole]: 'ראש צוות פיתוח',
    [ids.refereeOrg]: 'ארגון דוגמה קודם',
    [ids.relationship]: relationManager,
    [ids.workedFrom]: '2022-03-01',
    [ids.responseChoice]: answerFull,
    [ids.notKnown]: 'לא עבדנו יחד מאז אמצע 2024',
    [ids.responseDate]: '2026-09-18',
    [ids.declaration]: true,
  }
  for (const [override, invalidId] of [
    [{ [ids.candidateName]: undefined }, ids.candidateName],
    [{ [ids.position]: undefined }, ids.position],
    [{ [ids.requestingOrg]: undefined }, ids.requestingOrg],
    [{ [ids.recruiterName]: undefined }, ids.recruiterName],
    [{ [ids.recruiterEmail]: undefined }, ids.recruiterEmail],
    // A referee is entitled to know why they were asked.
    [{ [ids.purpose]: undefined }, ids.purpose],
    // Consent status is stated, never inferred from a blank.
    [{ [ids.authorized]: undefined }, ids.authorized],
    [{ [ids.refereeName]: undefined }, ids.refereeName],
    [{ [ids.refereeEmail]: undefined }, ids.refereeEmail],
    // The role held at the time is what bounds the account.
    [{ [ids.refereeRole]: undefined }, ids.refereeRole],
    [{ [ids.refereeOrg]: undefined }, ids.refereeOrg],
    [{ [ids.relationship]: undefined }, ids.relationship],
    [{ [ids.workedFrom]: undefined }, ids.workedFrom],
    // The scope of the answer is declared so a reader knows what they got.
    [{ [ids.responseChoice]: undefined }, ids.responseChoice],
    // The limits of knowledge are mandatory: this is the point of the form.
    [{ [ids.notKnown]: undefined }, ids.notKnown],
    [{ [ids.responseDate]: undefined }, ids.responseDate],
    [{ [ids.declaration]: undefined }, ids.declaration],
    // An email field refuses a non-address rather than storing a note.
    [{ [ids.recruiterEmail]: 'לא רלוונטי' }, ids.recruiterEmail],
    [{ [ids.refereeEmail]: 'אין לי' }, ids.refereeEmail],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new answer.
    [{ [ids.responseChoice]: 'rf-response-choice-1' }, ids.responseChoice],
    [{ [ids.relationship]: 'rf-relationship-1' }, ids.relationship],
    [{ [ids.authorized]: 'rf-candidate-authorized-3' }, ids.authorized],
    // An answer outside the defined options is refused.
    [{ [ids.responseChoice]: 'משיב חלקית' }, ids.responseChoice],
    [{ [ids.relationship]: 'בן משפחה' }, ids.relationship],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    const failed = Object.keys(errors)
    expect(failed.length).toBeGreaterThan(0)
    // Only the field under test fails, so no case passes for the wrong reason.
    expect([...new Set(failed.map(key => key.split('.')[0]))]).toEqual([invalidId])
    // A referee who answers nothing substantive is still submitting a complete
    // form: none of the optional fields ever becomes a blocker.
    for (const optional of [
      ids.limitedReason, ids.responsibilities, ids.exampleStrength,
      ids.exampleDifficulty, ids.collaboration, ids.workAgain,
      ids.furtherContact, ids.workedTo, ids.refereePhone, ids.frequency,
    ]) expect(failed).not.toContain(optional)
  }

  const references = [
    {
      viewport: { width: 390, height: 844 },
      // Case one: the former direct manager, answering in full within the
      // limits of what he saw. Filed on a phone.
      candidateName: 'נועה דוגמה',
      position: 'מפתחת תוכנה בכירה',
      requestingOrg: 'חברת דוגמה טכנולוגיות',
      recruiterName: 'שירה דוגמה',
      recruiterEmail: 'recruiter@example.test',
      purpose: purposeActive,
      authorized: consentDirect,
      refereeName: 'אורי דוגמה',
      refereeEmail: 'uri@example.test',
      refereeRole: 'ראש צוות פיתוח',
      refereeOrg: 'ארגון דוגמה קודם',
      relationship: relationManager,
      workedFromDay: 3,
      workedToDay: 9,
      responseDay: 18,
      frequency: 'יומיומית',
      responseChoice: answerFull,
      responsibilities: 'אחריות על שירות התשלומים ועל המעבר שלו לתשתית חדשה',
      exampleStrength: 'הובילה מעבר של שירות התשלומים לתשתית חדשה במשך ארבעה חודשים, כולל תכנון ההגירה והליווי של שני מפתחים',
      exampleDifficulty: 'כשההגירה נתקעה בגלל תלות שלא נצפתה מראש, היא פירקה אותה לשלבים והציעה מסלול חלופי במקום לדחות את כל הפרויקט',
      collaboration: 'עבדה מול צוות התשתיות ומול מנהלת המוצר בקצב קבוע',
      notKnown: 'לא עבדנו יחד מאז אמצע 2024 ואין לי ידיעה על תפקידה הנוכחי או על ניהול אנשים',
      workAgain: againRole,
      furtherContact: contactEmail,
    },
    {
      viewport: { width: 1280, height: 900 },
      // Case two: the former colleague whose employer forbids substantive
      // references. She declines and states the boundary; the record is
      // complete exactly as it stands.
      candidateName: 'נועה דוגמה',
      position: 'מפתחת תוכנה בכירה',
      requestingOrg: 'חברת דוגמה טכנולוגיות',
      recruiterName: 'שירה דוגמה',
      recruiterEmail: 'recruiter@example.test',
      purpose: purposeActive,
      authorized: consentRelayed,
      refereeName: 'תמר דוגמה',
      refereeEmail: 'tamar@example.test',
      refereeRole: 'מפתחת בצוות התשתיות',
      refereeOrg: 'ארגון דוגמה קודם',
      relationship: relationPeer,
      workedFromDay: 5,
      responseDay: 19,
      responseChoice: declineFull,
      limitedReason: 'מדיניות המעסיק שלי אוסרת על מסירת חוות דעת בשם הארגון',
      notKnown: 'בחרתי שלא להשיב לגופו של עניין, ולכן אין ברשומה הזו התרשמות מקצועית ממני',
      workAgain: againDecline,
      furtherContact: contactNo,
    },
  ]
  for (const [index, record] of references.entries()) {
    const context = await browser.newContext({ viewport: record.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // The "this is an impression, not a verified report" notice and the "you
    // decide what to answer" notice are both on screen before anything is
    // typed, on phone and on desktop alike.
    await expect(respondent.locator('.open-complete-form')).toContainText('הרשומה היא התרשמות אישית ולא דוח עובדתי מאומת')
    await expect(respondent.locator('.open-complete-form')).toContainText('אינם שדות חובה, ואפשר לשלוח את השאלון גם בלי אף אחד מהם')
    await expect(respondent.locator(`input[id="${ids.candidateName}"]`)).toHaveValue('')
    await expect(respondent.locator(`input[type="checkbox"][id="${ids.declaration}"]`)).not.toBeChecked()
    // The reason-for-declining field is present and empty for everyone, not
    // revealed only once the uncomfortable answer is chosen.
    const limitedReason = respondent.locator(`textarea[id="${ids.limitedReason}"]`)
    await expect(limitedReason).toHaveValue('')
    await expect(limitedReason).toBeEditable()
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.candidateName}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.notKnown}"]`)).toHaveAttribute('aria-invalid', 'true')
      // A reload clears the alert and returns an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.candidateName}"]`)).toHaveValue('')
    }
    await fillReference(respondent, record)
    if (record.limitedReason) await expect(limitedReason).toHaveValue(record.limitedReason)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('employment-reference-check-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen says what was recorded and refuses to claim a check,
    // a verification or a hiring verdict — including for the declined one.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('נשמרה חוות דעת אחת')
    await expect(success).toContainText('ולא בדיקת רקע, לא אימות עובדות')
    await expect(success).toContainText('הרשומה נשמרת במלואה בדיוק כך ואינה נחשבת חסרה')
    await expect(success).not.toContainText('המועמד/ת אומת')
    await expect(success).not.toContainText('מומלץ לגיוס')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  const manager = stored.data.find(record => record.data[ids.relationship] === relationManager)
  const declined = stored.data.find(record => record.data[ids.relationship] === relationPeer)
  expect(manager).toBeTruthy()
  expect(declined).toBeTruthy()

  // Case one: the manager's account. Role-specific examples are stored as
  // written, and the limit of his knowledge is stored beside them rather than
  // being quietly dropped once he gave a good answer.
  expect(manager.data[ids.exampleStrength]).toContain('הובילה מעבר של שירות התשלומים')
  expect(manager.data[ids.exampleDifficulty]).toContain('פירקה אותה לשלבים')
  expect(manager.data[ids.exampleStrength]).not.toBe(manager.data[ids.exampleDifficulty])
  expect(manager.data[ids.responsibilities]).toContain('שירות התשלומים')
  expect(manager.data[ids.notKnown]).toContain('אין לי ידיעה על תפקידה הנוכחי')
  expect(manager.data[ids.responseChoice]).toBe(answerFull)
  expect(manager.data[ids.authorized]).toBe(consentDirect)
  expect(manager.data[ids.workAgain]).toBe(againRole)
  expect(manager.data[ids.furtherContact]).toBe(contactEmail)
  expect(manager.data[ids.frequency]).toBe('יומיומית')
  expect(manager.data[ids.declaration]).toBeTruthy()
  // He had no reason to decline, so that field stayed empty rather than being
  // filled in on his behalf.
  expect(manager.data[ids.limitedReason] ?? null).toBeNull()
  expect(manager.data[ids.refereePhone] ?? null).toBeNull()

  // Case two: the declining colleague. The refusal is stored as the answer it
  // is, not smoothed into a lukewarm endorsement or a missing record.
  expect(declined.data[ids.responseChoice]).toBe(declineFull)
  expect(declined.data[ids.responseChoice]).not.toBe(answerFull)
  expect(declined.data[ids.limitedReason]).toContain('מדיניות המעסיק')
  expect(declined.data[ids.notKnown]).toContain('בחרתי שלא להשיב לגופו של עניין')
  expect(declined.data[ids.workAgain]).toBe(againDecline)
  expect(declined.data[ids.furtherContact]).toBe(contactNo)
  expect(declined.data[ids.authorized]).toBe(consentRelayed)
  // No substantive answer was invented for the record that declined to give
  // one, and it did not inherit the manager's answers.
  for (const id of [ids.responsibilities, ids.exampleStrength, ids.exampleDifficulty, ids.collaboration, ids.workedTo, ids.frequency]) {
    expect(declined.data[id] ?? null).toBeNull()
  }
  expect(declined.data[ids.refereeName]).not.toBe(manager.data[ids.refereeName])
  expect(declined.data[ids.refereeRole]).not.toBe(manager.data[ids.refereeRole])
  expect(declined.data[ids.responseDate]).not.toBe(manager.data[ids.responseDate])
  // Both records are about the same candidate and neither carries a verdict,
  // a score or a verification flag: the platform stored two accounts.
  for (const record of [manager, declined]) {
    expect(record.data[ids.candidateName]).toBe('נועה דוגמה')
    const answered = Object.keys(record.data).filter(key => key.startsWith('rf-'))
    expect(answered.filter(key => /score|rating|rank|verified|background/i.test(key))).toHaveLength(0)
    expect(record.data[ids.notKnown]).toBeTruthy()
    expect(record.data[ids.responseChoice]).toBeTruthy()
  }

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [relationManager, relationPeer, declineFull, answerFull, consentRelayed]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const managerRow = rows.find(row => row.includes('הובילה מעבר של שירות התשלומים'))
  const declinedRow = rows.find(row => row.includes('מדיניות המעסיק'))
  expect(managerRow).toBeTruthy()
  expect(declinedRow).toBeTruthy()
  // Neither account inherits the other's scope, relationship or examples in
  // the spreadsheet the recruiter actually reads.
  expect(managerRow).toContain(answerFull)
  expect(managerRow).toContain(relationManager)
  expect(managerRow).not.toContain(declineFull)
  expect(managerRow).not.toContain('מדיניות המעסיק')
  expect(declinedRow).toContain(declineFull)
  expect(declinedRow).toContain(relationPeer)
  expect(declinedRow).toContain('בחרתי שלא להשיב לגופו של עניין')
  expect(declinedRow).not.toContain('הובילה מעבר של שירות התשלומים')
  const header = rows[0]
  expect(header).toContain('היקף המענה שבחרתם')
  expect(header).toContain('מה נמצא מחוץ לידיעתכם')
  expect(header).toContain('תפקידכם בתקופה שבה עבדתם יחד')
  expect(header).toContain('דוגמה קונקרטית אחת לעבודה שראיתם')
  // No exported column claims a check, a verification, a score or a verdict.
  expect(header).not.toMatch(/בדיקת רקע|אימות|מאומת|ציון|דירוג|התאמה לתפקיד|המלצה סופית/)
  await test.info().attach('employment-reference-check-export.csv', { body: csv, contentType: 'text/csv' })

  // A second referee for the same candidate is a SEPARATE record. Nothing is
  // merged, averaged or rolled up, and the earlier declined account is not
  // amended or superseded by a more cooperative one arriving later.
  const secondReferee = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid,
      [ids.refereeName]: 'יעל דוגמה',
      [ids.refereeEmail]: 'yael@example.test',
      [ids.refereeRole]: 'מנהלת מוצר',
      [ids.relationship]: 'עבדנו יחד ממחלקות שונות',
      [ids.responseChoice]: declineFacts,
      [ids.workedFrom]: '2023-01-01',
      [ids.responseDate]: '2026-09-20',
      [ids.notKnown]: 'אני יכולה לאשר את התקופה ואת התפקיד בלבד, ולא ראיתי את העבודה המקצועית עצמה',
    },
  })
  expect(secondReferee.ok()).toBe(true)
  const after = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(after.meta.total).toBe(3)
  // Three separate accounts, not one merged reference profile.
  expect(new Set(after.data.map(record => record.id)).size).toBe(3)
  const third = after.data.find(record => record.id !== manager.id && record.id !== declined.id)
  expect(third).toBeTruthy()
  expect(third.data[ids.refereeName]).toBe('יעל דוגמה')
  expect(third.data[ids.responseChoice]).toBe(declineFacts)
  expect(third.data[ids.notKnown]).toContain('לא ראיתי את העבודה המקצועית עצמה')
  // The declined account still says exactly what it said before.
  const declinedAfter = after.data.find(record => record.id === declined.id)
  expect(declinedAfter.data[ids.responseChoice]).toBe(declineFull)
  expect(declinedAfter.data[ids.limitedReason]).toContain('מדיניות המעסיק')
  expect(declinedAfter.data[ids.exampleStrength] ?? null).toBeNull()
  const managerAfter = after.data.find(record => record.id === manager.id)
  expect(managerAfter.data[ids.responseChoice]).toBe(answerFull)
  expect(managerAfter.data[ids.relationship]).toBe(relationManager)
})
