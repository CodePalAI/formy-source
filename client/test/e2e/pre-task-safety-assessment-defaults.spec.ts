import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'pre-task-safety-assessment-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'ps-intro',
  reference: 'ps-task-reference',
  site: 'ps-site',
  date: 'ps-date',
  supervisorName: 'ps-supervisor-name',
  supervisorRole: 'ps-supervisor-role',
  team: 'ps-team',
  workDescription: 'ps-work-description',
  taskSteps: 'ps-task-steps',
  workType: 'ps-work-type',
  hazardNote: 'ps-hazard-note',
  hazard1: 'ps-hazard-1',
  control1: 'ps-control-1',
  responsible1: 'ps-responsible-1',
  hazard2: 'ps-hazard-2',
  control2: 'ps-control-2',
  responsible2: 'ps-responsible-2',
  hazard3: 'ps-hazard-3',
  control3: 'ps-control-3',
  responsible3: 'ps-responsible-3',
  procedureReference: 'ps-procedure-reference',
  ppe: 'ps-ppe',
  unresolved: 'ps-unresolved',
  unresolvedDetail: 'ps-unresolved-detail',
  decisionNote: 'ps-decision-note',
  decision: 'ps-decision',
  decisionConditions: 'ps-decision-conditions',
  escalation: 'ps-escalation',
  reviewTrigger: 'ps-review-trigger',
  ack: 'ps-ack',
  recordNote: 'ps-record-note',
}
const workMachine = 'תחזוקה או פירוק של מכונה בקו ייצור'
const workHeight = 'עבודה בגובה'
const hazardNone = 'אין מפגע שנותר ללא אמצעי'
const hazardOpen = 'נותר מפגע ללא אמצעי מספק'
const decisionStop = 'לא ניתן להתחיל את המשימה במצב הנוכחי'
const decisionConditional = 'ניתן להתחיל בתנאים שנרשמו להלן'
const ppeHelmet = 'קסדה'
const ppeBoots = 'נעלי בטיחות'
const ppeHarness = 'רתמה ואמצעי עיגון'
const ppeHearing = 'מיגון שמיעה'
const ppeNone = 'לא נדרש ציוד ייעודי מעבר לציוד הבסיסי באתר'
const triggerWeather = 'שינוי בתנאי מזג האוויר'
const triggerTeam = 'שינוי בהרכב הצוות או בקבלן המבצע'
const triggerEquipment = 'תקלה או החלפה של ציוד'
const triggerIncident = 'כל אירוע או כמעט-אירוע שיקרה במהלך המשימה'
const submit = 'שמירת ההערכה'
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
// so a multi-line hazard description stays part of its own row.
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

// The assessment date is a popover calendar, not a typed input.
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

type Assessment = {
  reference: string, site: string, day: number, supervisorName: string,
  supervisorRole: string, team: string, workDescription: string,
  taskSteps: string, workType: string, hazard1: string, control1: string,
  responsible1: string, procedureReference: string, ppe: string[],
  unresolved: string, decision: string, reviewTrigger: string[],
  hazard2?: string, control2?: string, responsible2?: string,
  hazard3?: string, control3?: string, responsible3?: string,
  unresolvedDetail?: string, decisionConditions?: string, escalation?: string,
}

async function fillAssessment(page: Page, record: Assessment) {
  await ready(page)
  await page.locator(`input[id="${ids.reference}"]`).fill(record.reference)
  await page.locator(`input[id="${ids.site}"]`).fill(record.site)
  await page.locator(`input[id="${ids.supervisorName}"]`).fill(record.supervisorName)
  await page.locator(`input[id="${ids.supervisorRole}"]`).fill(record.supervisorRole)
  await page.locator(`textarea[id="${ids.team}"]`).fill(record.team)
  await page.locator(`textarea[id="${ids.workDescription}"]`).fill(record.workDescription)
  await page.locator(`textarea[id="${ids.taskSteps}"]`).fill(record.taskSteps)
  await page.locator(`textarea[id="${ids.hazard1}"]`).fill(record.hazard1)
  await page.locator(`textarea[id="${ids.control1}"]`).fill(record.control1)
  await page.locator(`input[id="${ids.responsible1}"]`).fill(record.responsible1)
  await page.locator(`input[id="${ids.procedureReference}"]`).fill(record.procedureReference)
  if (record.hazard2) await page.locator(`textarea[id="${ids.hazard2}"]`).fill(record.hazard2)
  if (record.control2) await page.locator(`textarea[id="${ids.control2}"]`).fill(record.control2)
  if (record.responsible2) await page.locator(`input[id="${ids.responsible2}"]`).fill(record.responsible2)
  if (record.hazard3) await page.locator(`textarea[id="${ids.hazard3}"]`).fill(record.hazard3)
  if (record.control3) await page.locator(`textarea[id="${ids.control3}"]`).fill(record.control3)
  if (record.responsible3) await page.locator(`input[id="${ids.responsible3}"]`).fill(record.responsible3)
  if (record.unresolvedDetail) await page.locator(`textarea[id="${ids.unresolvedDetail}"]`).fill(record.unresolvedDetail)
  if (record.decisionConditions) await page.locator(`textarea[id="${ids.decisionConditions}"]`).fill(record.decisionConditions)
  if (record.escalation) await page.locator(`input[id="${ids.escalation}"]`).fill(record.escalation)
  await chooseMany(page, ids.ppe, record.ppe)
  await chooseMany(page, ids.reviewTrigger, record.reviewTrigger)
  await choose(page, ids.workType, record.workType)
  await choose(page, ids.unresolved, record.unresolved)
  await choose(page, ids.decision, record.decision)
  await pickDate(page, ids.date, record.day)
  await page.locator(`input[type="checkbox"][id="${ids.ack}"]`).check()
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(31)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(31)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.reference, ids.site, ids.date, ids.supervisorName, ids.supervisorRole,
    ids.team, ids.workDescription, ids.taskSteps, ids.workType,
    ids.hazard1, ids.control1, ids.responsible1, ids.procedureReference,
    ids.ppe, ids.unresolved, ids.decision, ids.reviewTrigger, ids.ack,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // Stopping the job survives the publish path as the first decision offered,
  // and "a hazard is still open" stays a first-class stored answer.
  expect(byId[ids.decision].select.options.map(option => option.name)[0]).toBe(decisionStop)
  expect(byId[ids.unresolved].select.options.map(option => option.name)).toContain(hazardOpen)
  // Nothing scores, rates or computes a safe-to-work verdict after the copy.
  for (const field of form.properties) {
    expect(field.formula).toBeUndefined()
    expect(field.score).toBeUndefined()
  }
  expect(form.properties.filter(field => field.type === 'computed')).toHaveLength(0)
  expect(form.properties.filter(field => /score|rating|risk_?level|safe|permit|approved/i.test(field.id))).toHaveLength(0)
  // Hazard and control stay free text: the form never offers a control menu.
  expect(byId[ids.hazard1]).toMatchObject({ type: 'text', required: true })
  expect(byId[ids.control1]).toMatchObject({ type: 'text', required: true })
  expect(byId[ids.hazard1].select).toBeUndefined()
  expect(byId[ids.control1].select).toBeUndefined()
  // The assessment date is required and never prefilled, so no record claims a
  // date nobody affirmed.
  expect(byId[ids.date]).toMatchObject({ type: 'date', required: true, prefill_today: false })
  // Extra hazard slots stay optional rather than forcing invented content.
  for (const id of [ids.hazard2, ids.control2, ids.hazard3, ids.control3]) {
    expect(byId[id].required).toBeFalsy()
  }
  expect(byId[ids.ppe].multi_select.options.map(option => option.name)).toContain(ppeNone)
  expect(byId[ids.ack]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.ack].value).toBeUndefined()
  expect(byId[ids.intro].content).toContain('אין להזין כאן פרטים רפואיים של עובדים, מספרי זהות או פרטי גישה למערכות')
  expect(byId[ids.hazardNote].content).toContain('הטופס אינו מציע אמצעי לפי סוג המפגע')
  // Free plan disables file_upload, so no upload, signature or payment field
  // reaches the published form.
  expect(form.properties.filter(field => ['files', 'file', 'signature', 'payment'].includes(field.type))).toHaveLength(0)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a routine machine-maintenance assessment filed on a phone and a height task stopped on an unresolved hazard filed on desktop, both stored and exported as records that never read as a permit', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(18)

  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain(decisionStop)
  expect(html).toContain(hazardOpen)
  expect(html).toContain('application/ld+json')
  // The public page never sells a permit, a safety approval, a generated
  // control or a computed verdict. Each denial is stated in words, so it is
  // asserted positively and a lookbehind bans only the affirmative claim.
  expect(html).toContain('שמירת הרשומה אינה מנפיקה היתר עבודה ואינה מהווה אישור בטיחות')
  expect(html).toContain('<strong>הטופס אינו מייצר המלצות בטיחות.</strong>')
  expect(html).toMatch(/רשומה שנשמרה עם מפגע לא פתור נשארת רשומה לא מאושרת/)
  expect(html).toMatch(/ואינו קובע אם מותר להתחיל/)
  expect(html).toContain('אין כאן דירוג סיכון אוטומטי')
  // Two of the denials live inside their own FAQ question, which is asserted
  // positively so its prefix can be excluded from the ban below.
  expect(html).toContain('האם שמירת הטופס מהווה היתר עבודה או אישור בטיחות')
  expect(html).not.toMatch(/(?<!אינה |אינו |מנפיק |מנפיקה |ולא |לא |מהווה )היתר עבודה/)
  expect(html).not.toMatch(/(?<!אינה |אינו |ולא |לא |או |מהווה )אישור בטיחות/)
  expect(html).not.toMatch(/(?<!ש)העבודה בטוחה/)
  expect(html).not.toContain('ניקוד בטיחות אוטומטי')
  expect(html).not.toContain('עומד בדרישות החוק')
  expect(html).not.toContain('הטופס מאשר את תחילת העבודה')

  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/בטיחות/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillAssessment(page, {
    reference: 'החלפת מסבים במסוע האריזה',
    site: 'מפעל דרום, קו אריזה 2',
    day: 12,
    supervisorName: 'דני דוגמה',
    supervisorRole: 'מנהל תחזוקה, בעל הסמכת בטיחות במכונות',
    team: 'אבי דוגמה, רונית דוגמה',
    workDescription: 'החלפת שני מסבים בגליל ההנעה של מסוע האריזה בזמן עצירת הקו',
    taskSteps: '1) עצירת הקו 2) ניתוק ונעילת מקור האנרגיה 3) פירוק המגן 4) החלפת המסבים 5) הרכבת המגן 6) הרצה מבוקרת',
    workType: workMachine,
    hazard1: 'הפעלה לא מכוונת של המסוע בזמן שהידיים בתוך אזור ההנעה',
    control1: 'ניתוק מקור האנרגיה, נעילה וסימון של המפסק, ובדיקת עצירה בפועל לפני תחילת הפירוק',
    responsible1: 'דני דוגמה, מנהל התחזוקה',
    procedureReference: 'נוהל נעילה וסימון של החברה, גרסה 4',
    ppe: [ppeHelmet, ppeBoots, ppeHearing],
    unresolved: hazardNone,
    decision: decisionConditional,
    decisionConditions: 'מתחילים רק אחרי שהקו נעצר במלואו ובנוכחות מנהל התחזוקה',
    reviewTrigger: [triggerEquipment, triggerIncident],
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
    [ids.reference]: 'החלפת מסבים במסוע האריזה',
    [ids.site]: 'מפעל דרום, קו אריזה 2',
    [ids.date]: '2026-09-12',
    [ids.supervisorName]: 'דני דוגמה',
    [ids.supervisorRole]: 'מנהל תחזוקה, בעל הסמכת בטיחות במכונות',
    [ids.team]: 'אבי דוגמה, רונית דוגמה',
    [ids.workDescription]: 'החלפת שני מסבים בגליל ההנעה של מסוע האריזה',
    [ids.taskSteps]: '1) עצירת הקו 2) ניתוק ונעילה 3) פירוק המגן 4) החלפה 5) הרכבה 6) הרצה',
    [ids.workType]: workMachine,
    [ids.hazard1]: 'הפעלה לא מכוונת של המסוע בזמן שהידיים בתוך אזור ההנעה',
    [ids.control1]: 'ניתוק מקור האנרגיה, נעילה וסימון של המפסק',
    [ids.responsible1]: 'דני דוגמה, מנהל התחזוקה',
    [ids.procedureReference]: 'נוהל נעילה וסימון של החברה, גרסה 4',
    [ids.ppe]: [ppeHelmet, ppeBoots],
    [ids.unresolved]: hazardNone,
    [ids.decision]: decisionConditional,
    [ids.reviewTrigger]: [triggerEquipment],
    [ids.ack]: true,
  }
  for (const [override, invalidId] of [
    [{ [ids.reference]: undefined }, ids.reference],
    [{ [ids.site]: undefined }, ids.site],
    // The assessment date is required: an undated safety record is not one.
    [{ [ids.date]: undefined }, ids.date],
    [{ [ids.supervisorName]: undefined }, ids.supervisorName],
    // A record has value only when it says who assessed and on what authority.
    [{ [ids.supervisorRole]: undefined }, ids.supervisorRole],
    [{ [ids.team]: undefined }, ids.team],
    [{ [ids.workDescription]: undefined }, ids.workDescription],
    // Steps are what expose hazards the general description hides.
    [{ [ids.taskSteps]: undefined }, ids.taskSteps],
    [{ [ids.workType]: undefined }, ids.workType],
    // At least one hazard, its chosen control and an owner are mandatory.
    [{ [ids.hazard1]: undefined }, ids.hazard1],
    [{ [ids.control1]: undefined }, ids.control1],
    [{ [ids.responsible1]: undefined }, ids.responsible1],
    [{ [ids.procedureReference]: undefined }, ids.procedureReference],
    [{ [ids.ppe]: undefined }, ids.ppe],
    // "No hazard is left open" must be stated, not inferred from a blank.
    [{ [ids.unresolved]: undefined }, ids.unresolved],
    [{ [ids.decision]: undefined }, ids.decision],
    [{ [ids.reviewTrigger]: undefined }, ids.reviewTrigger],
    [{ [ids.ack]: undefined }, ids.ack],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new answer.
    [{ [ids.decision]: 'ps-decision-1' }, ids.decision],
    [{ [ids.unresolved]: 'ps-unresolved-2' }, ids.unresolved],
    [{ [ids.ppe]: ['ps-ppe-1'] }, ids.ppe],
    [{ [ids.reviewTrigger]: ['ps-review-trigger-1'] }, ids.reviewTrigger],
    // An answer outside the defined options is refused.
    [{ [ids.decision]: 'מאושר לעבודה' }, ids.decision],
    [{ [ids.workType]: 'עבודה מנהלתית במשרד' }, ids.workType],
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
    // A routine task with one hazard and no escalation is still a complete
    // assessment: the extra slots never become blockers.
    for (const optional of [
      ids.hazard2, ids.control2, ids.responsible2, ids.hazard3, ids.control3,
      ids.responsible3, ids.unresolvedDetail, ids.decisionConditions, ids.escalation,
    ]) expect(failed).not.toContain(optional)
  }

  const assessments = [
    {
      viewport: { width: 390, height: 844 },
      // Case one: a routine maintenance task where every hazard has an
      // owner-approved control. Filed on a phone.
      reference: 'החלפת מסבים במסוע האריזה',
      site: 'מפעל דרום, קו אריזה 2',
      day: 12,
      supervisorName: 'דני דוגמה',
      supervisorRole: 'מנהל תחזוקה, בעל הסמכת בטיחות במכונות',
      team: 'אבי דוגמה, רונית דוגמה',
      workDescription: 'החלפת שני מסבים בגליל ההנעה של מסוע האריזה בזמן עצירת הקו',
      taskSteps: '1) עצירת הקו 2) ניתוק ונעילת מקור האנרגיה 3) פירוק המגן 4) החלפת המסבים 5) הרכבת המגן 6) הרצה מבוקרת',
      workType: workMachine,
      hazard1: 'הפעלה לא מכוונת של המסוע בזמן שהידיים בתוך אזור ההנעה',
      control1: 'ניתוק מקור האנרגיה, נעילה וסימון של המפסק, ובדיקת עצירה בפועל לפני תחילת הפירוק',
      responsible1: 'דני דוגמה, מנהל התחזוקה',
      hazard2: 'רעש מתמשך מהקו הסמוך שממשיך לעבוד',
      control2: 'מיגון שמיעה לכל המשתתפים לאורך כל המשימה',
      responsible2: 'רונית דוגמה, אחראית משמרת',
      procedureReference: 'נוהל נעילה וסימון של החברה, גרסה 4',
      ppe: [ppeHelmet, ppeBoots, ppeHearing],
      unresolved: hazardNone,
      decision: decisionConditional,
      decisionConditions: 'מתחילים רק אחרי שהקו נעצר במלואו ובנוכחות מנהל התחזוקה',
      reviewTrigger: [triggerEquipment, triggerIncident],
    },
    {
      viewport: { width: 1280, height: 900 },
      // Case two: a height task with no compliant anchor point. The hazard is
      // stored as unresolved and the decision is to stop, exactly as stated.
      reference: 'החלפת תאורה במחסן הצפוני',
      site: 'מחסן צפוני, מפלס 2, ליד עמדת האריזה',
      day: 15,
      supervisorName: 'דני דוגמה',
      supervisorRole: 'מנהל עבודה באתר, בעל הסמכת עבודה בגובה',
      team: 'אבי דוגמה, רונית דוגמה, וצוות החשמל של הקבלן',
      workDescription: 'החלפת שש יחידות תאורה בגובה כארבעה מטרים בעזרת במת הרמה',
      taskSteps: '1) גידור וסימון האזור 2) מיקום במת ההרמה 3) ניתוק המתח וסימון הלוח 4) החלפת היחידות 5) בדיקה והחזרת מתח 6) פינוי',
      workType: workHeight,
      hazard1: 'נפילה מגובה בזמן העבודה מהבמה, ופגיעה מכלי שנופל אל מתחת לאזור העבודה',
      control1: 'גידור האזור מתחת וסימונו, וכלים קשורים לחגורה',
      responsible1: 'דני דוגמה, מנהל העבודה',
      hazard2: 'מגע במוליך חי בזמן פירוק היחידה',
      control2: 'ניתוק המתח בלוח, נעילה וסימון, ובדיקת היעדר מתח לפני נגיעה',
      responsible2: 'אבי דוגמה, חשמלאי מוסמך',
      hazard3: 'תנועת מלגזות בשביל הסמוך בזמן העבודה',
      control3: 'סגירת השביל לתנועה בשעות העבודה ותיאום מראש עם אחראי המשמרת',
      responsible3: 'רונית דוגמה, אחראית משמרת',
      procedureReference: 'נוהל עבודה בגובה, גרסה 3, ותיק היצרן של במת ההרמה',
      ppe: [ppeHelmet, ppeBoots, ppeHarness],
      unresolved: hazardOpen,
      unresolvedDetail: 'אין נקודת עיגון תקנית מעל אזור העבודה, ונדרשת בדיקת מהנדס לפני שמתחילים',
      decision: decisionStop,
      escalation: 'הועבר לממונה הבטיחות, ממתין לבדיקת נקודת העיגון',
      reviewTrigger: [triggerWeather, triggerTeam, triggerIncident],
    },
  ]
  for (const [index, record] of assessments.entries()) {
    const context = await browser.newContext({ viewport: record.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // The "this is not a permit" notice and the "we generate no controls"
    // notice are both on screen before anything is typed, on phone and desk.
    await expect(respondent.locator('.open-complete-form')).toContainText('אינה היתר עבודה, אינה אישור בטיחות')
    await expect(respondent.locator('.open-complete-form')).toContainText('הטופס אינו מציע אמצעי לפי סוג המפגע')
    await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    await expect(respondent.locator(`input[type="checkbox"][id="${ids.ack}"]`)).not.toBeChecked()
    // The unresolved-hazard detail field is present and empty for everyone, not
    // revealed only once an uncomfortable answer is chosen.
    const unresolvedDetail = respondent.locator(`textarea[id="${ids.unresolvedDetail}"]`)
    await expect(unresolvedDetail).toHaveValue('')
    await expect(unresolvedDetail).toBeEditable()
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.hazard1}"]`)).toHaveAttribute('aria-invalid', 'true')
      // A reload clears the alert and returns an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    }
    await fillAssessment(respondent, record)
    if (record.unresolvedDetail) await expect(unresolvedDetail).toHaveValue(record.unresolvedDetail)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('pre-task-safety-assessment-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen says what was recorded and refuses to claim a permit,
    // an approval or that the work is safe — including for the stopped job.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('נשמרה רשומת הערכה אחת')
    await expect(success).toContainText('ולא היתר עבודה, לא אישור בטיחות')
    await expect(success).toContainText('פועלים לפי נוהלי החירום')
    await expect(success).not.toContainText('העבודה אושרה')
    await expect(success).not.toContainText('ניתן להתחיל בבטחה')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  const routine = stored.data.find(record => record.data[ids.workType] === workMachine)
  const stopped = stored.data.find(record => record.data[ids.workType] === workHeight)
  expect(routine).toBeTruthy()
  expect(stopped).toBeTruthy()

  // Case one: the routine task. Every hazard has a control and an owner, the
  // absence of an open hazard is a stated answer, and the conditions attached
  // to the decision are stored verbatim.
  expect(routine.data[ids.hazard1]).toContain('הפעלה לא מכוונת של המסוע')
  expect(routine.data[ids.control1]).toContain('נעילה וסימון של המפסק')
  expect(routine.data[ids.hazard1]).not.toBe(routine.data[ids.control1])
  expect(routine.data[ids.responsible1]).toContain('מנהל התחזוקה')
  expect(routine.data[ids.responsible2]).toContain('אחראית משמרת')
  expect(routine.data[ids.unresolved]).toBe(hazardNone)
  expect(routine.data[ids.decision]).toBe(decisionConditional)
  expect(routine.data[ids.decisionConditions]).toContain('רק אחרי שהקו נעצר במלואו')
  expect(routine.data[ids.ppe]).toEqual([ppeHelmet, ppeBoots, ppeHearing])
  expect(routine.data[ids.procedureReference]).toContain('נוהל נעילה וסימון')
  expect(routine.data[ids.ack]).toBeTruthy()
  // The third hazard slot the supervisor skipped stayed empty rather than being
  // filled in on their behalf.
  expect(routine.data[ids.hazard3] ?? null).toBeNull()
  expect(routine.data[ids.control3] ?? null).toBeNull()
  expect(routine.data[ids.unresolvedDetail] ?? null).toBeNull()
  expect(routine.data[ids.escalation] ?? null).toBeNull()

  // Case two: the stopped height task. The uncomfortable answers are stored
  // exactly as stated instead of being smoothed into an approval.
  expect(stopped.data[ids.unresolved]).toBe(hazardOpen)
  expect(stopped.data[ids.unresolved]).not.toBe(hazardNone)
  expect(stopped.data[ids.unresolvedDetail]).toContain('אין נקודת עיגון תקנית')
  expect(stopped.data[ids.decision]).toBe(decisionStop)
  expect(stopped.data[ids.escalation]).toContain('ממונה הבטיחות')
  expect(stopped.data[ids.hazard3]).toContain('תנועת מלגזות')
  expect(stopped.data[ids.ppe]).toContain(ppeHarness)
  expect(stopped.data[ids.reviewTrigger]).toEqual([triggerWeather, triggerTeam, triggerIncident])
  // The stopped assessment did not inherit the routine one's clean hazard
  // state, its conditions or its review triggers.
  expect(stopped.data[ids.decisionConditions] ?? null).toBeNull()
  expect(stopped.data[ids.ppe]).not.toContain(ppeHearing)
  expect(stopped.data[ids.reviewTrigger]).not.toContain(triggerEquipment)
  expect(routine.data[ids.reviewTrigger]).not.toContain(triggerWeather)
  expect(stopped.data[ids.date]).not.toBe(routine.data[ids.date])
  // Neither record carries a permit, an approval or a computed verdict: the
  // platform stored two assessments and nothing more.
  for (const record of [routine, stopped]) {
    const answered = Object.keys(record.data).filter(key => key.startsWith('ps-'))
    expect(answered.filter(key => /permit|approved|score|rating|safe/i.test(key))).toHaveLength(0)
    expect(record.data[ids.procedureReference]).toBeTruthy()
    expect(record.data[ids.supervisorRole]).toBeTruthy()
  }

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [workMachine, workHeight, hazardNone, hazardOpen, decisionStop]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const routineRow = rows.find(row => row.includes('החלפת מסבים במסוע האריזה'))
  const stoppedRow = rows.find(row => row.includes('החלפת תאורה במחסן הצפוני'))
  expect(routineRow).toBeTruthy()
  expect(stoppedRow).toBeTruthy()
  // Neither assessment inherits the other's hazard state, decision or controls
  // in the spreadsheet the safety officer actually reads.
  expect(routineRow).toContain(hazardNone)
  expect(routineRow).toContain(decisionConditional)
  expect(routineRow).not.toContain(hazardOpen)
  expect(routineRow).not.toContain(decisionStop)
  expect(routineRow).not.toContain('אין נקודת עיגון תקנית')
  expect(stoppedRow).toContain(hazardOpen)
  expect(stoppedRow).toContain(decisionStop)
  expect(stoppedRow).toContain('ממונה הבטיחות')
  expect(stoppedRow).not.toContain(hazardNone)
  expect(stoppedRow).not.toContain('נוהל נעילה וסימון')
  const header = rows[0]
  expect(header).toContain('האם נותר מפגע שלא נפתר')
  expect(header).toContain('החלטת עורך ההערכה')
  expect(header).toContain('מפגע ראשון שזוהה')
  expect(header).toContain('האמצעי שנבחר מול המפגע הראשון')
  expect(header).toContain('האחראי לביצוע האמצעי הראשון')
  expect(header).toContain('תפקיד וכשירות של עורך ההערכה')
  expect(header).toContain('מה יחייב הערכה חדשה')
  // No exported column claims a permit, an approval or a safety verdict.
  expect(header).not.toMatch(/היתר|אושר|מאושר|ציון|דירוג סיכון|בטוח לעבודה/)
  await test.info().attach('pre-task-safety-assessment-export.csv', { body: csv, contentType: 'text/csv' })

  // Conditions changed and the anchor point was approved, so a NEW assessment
  // is recorded under the same task reference. The stopped record is not
  // edited, amended or superseded — it stays exactly as it was saved.
  const reassessment = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid,
      [ids.reference]: 'החלפת תאורה במחסן הצפוני',
      [ids.site]: 'מחסן צפוני, מפלס 2, ליד עמדת האריזה',
      [ids.date]: '2026-09-17',
      [ids.workType]: workHeight,
      [ids.supervisorRole]: 'מנהל עבודה באתר, בעל הסמכת עבודה בגובה',
      [ids.hazard1]: 'נפילה מגובה בזמן העבודה מהבמה',
      [ids.control1]: 'רתמה מעוגנת לנקודת העיגון שאישר המהנדס ביום שישי',
      [ids.responsible1]: 'דני דוגמה, מנהל העבודה',
      [ids.procedureReference]: 'נוהל עבודה בגובה, גרסה 3, ואישור המהנדס לנקודת העיגון',
      [ids.ppe]: [ppeHelmet, ppeHarness],
      [ids.unresolved]: hazardNone,
      [ids.decision]: decisionConditional,
      [ids.reviewTrigger]: [triggerWeather, triggerIncident],
    },
  })
  expect(reassessment.ok()).toBe(true)
  const after = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(after.meta.total).toBe(3)
  // Three separate records, not two records and an amendment.
  expect(new Set(after.data.map(record => record.id)).size).toBe(3)
  const reassessed = after.data.find(record => record.id !== routine.id && record.id !== stopped.id)
  expect(reassessed).toBeTruthy()
  expect(reassessed.data[ids.reference]).toBe('החלפת תאורה במחסן הצפוני')
  expect(reassessed.data[ids.unresolved]).toBe(hazardNone)
  expect(reassessed.data[ids.decision]).toBe(decisionConditional)
  expect(reassessed.data[ids.control1]).toContain('נקודת העיגון שאישר המהנדס')
  // The earlier stopped assessment still says exactly what it said before: the
  // hazard was open and the work was not to start.
  const stoppedAfter = after.data.find(record => record.id === stopped.id)
  expect(stoppedAfter.data[ids.unresolved]).toBe(hazardOpen)
  expect(stoppedAfter.data[ids.decision]).toBe(decisionStop)
  expect(stoppedAfter.data[ids.unresolvedDetail]).toContain('אין נקודת עיגון תקנית')
  const routineAfter = after.data.find(record => record.id === routine.id)
  expect(routineAfter.data[ids.unresolved]).toBe(hazardNone)
  expect(routineAfter.data[ids.workType]).toBe(workMachine)
})
