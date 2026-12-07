import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'software-change-request-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'cr-intro',
  reference: 'cr-request-reference',
  changeType: 'cr-change-type',
  incidentNote: 'cr-incident-note',
  system: 'cr-system',
  environment: 'cr-environment',
  currentBehavior: 'cr-current-behavior',
  desiredBehavior: 'cr-desired-behavior',
  businessReason: 'cr-business-reason',
  affectedUsers: 'cr-affected-users',
  affectedProcesses: 'cr-affected-processes',
  acceptance: 'cr-acceptance',
  acceptanceNote: 'cr-acceptance-note',
  urgency: 'cr-urgency',
  urgencyReason: 'cr-urgency-reason',
  date: 'cr-date',
  window: 'cr-window',
  scheduleNote: 'cr-schedule-note',
  dependencies: 'cr-dependencies',
  dependencyDetail: 'cr-dependency-detail',
  risks: 'cr-risks',
  rollback: 'cr-rollback',
  rollbackReference: 'cr-rollback-reference',
  requesterName: 'cr-requester-name',
  requesterEmail: 'cr-requester-email',
  businessOwner: 'cr-business-owner',
  ack: 'cr-ack',
  recordNote: 'cr-record-note',
}
const typeBehaviorChange = 'שינוי בהתנהגות של יכולת קיימת'
const typeUpgrade = 'שדרוג גרסה או רכיב'
const typeIncident = 'זו תקלה פעילה עכשיו — יש לפתוח קריאת תמיכה במקום'
const envProduction = 'ייצור בלבד'
const envTestThenProduction = 'בדיקות ואז ייצור'
const usersOneTeam = 'צוות אחד'
const usersExternal = 'גם לקוחות או ספקים חיצוניים'
const processDaily = 'עבודה יומיומית של משתמשים'
const processReporting = 'דיווח, בקרה או הנהלת חשבונות'
const processInterface = 'ממשק או העברת נתונים למערכת אחרת'
const urgencyQuarter = 'רצוי ברבעון הקרוב'
const urgencyBlocking = 'חוסם עבודה שוטפת כבר עכשיו'
const windowNone = 'אין אילוץ, כל חלון מתאים'
const windowOffHours = 'מחוץ לשעות הפעילות בלבד'
const dependencyNone = 'לא ידוע לי על תלות'
const dependencyVendor = 'ספק או שירות חיצוני'
const dependencyInfra = 'שדרוג גרסה או תשתית'
const rollbackDocumented = 'קיים נוהל חזרה לאחור מתועד'
const rollbackNone = 'אין דרך חזרה ידועה'
const submit = 'שליחת בקשת השינוי'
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
// so a multi-line behaviour description stays part of its own row.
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

// The requested target date is a popover calendar, not a typed input.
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

type ChangeRequest = {
  reference: string, changeType: string, system: string, environment: string,
  currentBehavior: string, desiredBehavior: string, businessReason: string,
  affectedUsers: string, affectedProcesses: string[], acceptance: string,
  urgency: string, urgencyReason: string, window: string,
  dependencies: string[], rollback: string, requesterName: string,
  requesterEmail: string, businessOwner: string,
  day?: number, dependencyDetail?: string, risks?: string,
  rollbackReference?: string,
}

async function fillRequest(page: Page, record: ChangeRequest) {
  await ready(page)
  await page.locator(`input[id="${ids.reference}"]`).fill(record.reference)
  await page.locator(`input[id="${ids.system}"]`).fill(record.system)
  await page.locator(`textarea[id="${ids.currentBehavior}"]`).fill(record.currentBehavior)
  await page.locator(`textarea[id="${ids.desiredBehavior}"]`).fill(record.desiredBehavior)
  await page.locator(`textarea[id="${ids.businessReason}"]`).fill(record.businessReason)
  await page.locator(`textarea[id="${ids.acceptance}"]`).fill(record.acceptance)
  await page.locator(`textarea[id="${ids.urgencyReason}"]`).fill(record.urgencyReason)
  await page.locator(`input[id="${ids.requesterName}"]`).fill(record.requesterName)
  await page.locator(`input[id="${ids.requesterEmail}"]`).fill(record.requesterEmail)
  await page.locator(`input[id="${ids.businessOwner}"]`).fill(record.businessOwner)
  if (record.dependencyDetail) await page.locator(`textarea[id="${ids.dependencyDetail}"]`).fill(record.dependencyDetail)
  if (record.risks) await page.locator(`textarea[id="${ids.risks}"]`).fill(record.risks)
  if (record.rollbackReference) await page.locator(`input[id="${ids.rollbackReference}"]`).fill(record.rollbackReference)
  await chooseMany(page, ids.affectedProcesses, record.affectedProcesses)
  await chooseMany(page, ids.dependencies, record.dependencies)
  await choose(page, ids.changeType, record.changeType)
  await choose(page, ids.environment, record.environment)
  await choose(page, ids.affectedUsers, record.affectedUsers)
  await choose(page, ids.urgency, record.urgency)
  await choose(page, ids.window, record.window)
  await choose(page, ids.rollback, record.rollback)
  if (record.day) await pickDate(page, ids.date, record.day)
  await page.locator(`input[type="checkbox"][id="${ids.ack}"]`).check()
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(28)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(28)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.reference, ids.changeType, ids.system, ids.environment,
    ids.currentBehavior, ids.desiredBehavior, ids.businessReason,
    ids.affectedUsers, ids.affectedProcesses, ids.acceptance,
    ids.urgency, ids.urgencyReason, ids.window, ids.dependencies,
    ids.rollback, ids.requesterName, ids.requesterEmail,
    ids.businessOwner, ids.ack,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The incident escape hatch survives the publish path, so an active fault is
  // never silently filed as a planned change.
  expect(byId[ids.changeType].select.options.map(option => option.name)).toContain(typeIncident)
  // Nothing scores, prioritises or estimates a request after the copy is taken.
  for (const field of form.properties) {
    expect(field.formula).toBeUndefined()
    expect(field.score).toBeUndefined()
  }
  expect(form.properties.filter(field => field.type === 'computed')).toHaveLength(0)
  // No decision, status or priority field exists at all: the decision is a
  // separate event, so a stored request can never read as an implemented change.
  expect(form.properties.filter(field => /decision|status|approved|implemented|estimate/i.test(field.id))).toHaveLength(0)
  // The requested date is optional and never defaults to today, so an empty
  // date is distinguishable from a genuinely requested one.
  expect(byId[ids.date]).toMatchObject({ type: 'date', required: false, prefill_today: false })
  expect(byId[ids.window]).toMatchObject({ type: 'select', required: true })
  // "No known dependency" leads its list rather than being an empty answer.
  expect(byId[ids.dependencies].multi_select.options.map(option => option.name)[0]).toBe(dependencyNone)
  // "There is no known way back" stays a selectable, honest answer.
  expect(byId[ids.rollback].select.options.map(option => option.name)).toContain(rollbackNone)
  expect(byId[ids.ack]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.ack].value).toBeUndefined()
  expect(byId[ids.intro].content).toContain('אין להזין כאן סיסמאות, מפתחות, טוקנים')
  expect(byId[ids.scheduleNote].content).toContain('הם בקשה, ולא מועד שחרור מאושר')
  // No upload, signature or payment field reaches the published form, and no
  // field id invites a credential or a production data dump.
  expect(form.properties.filter(field => ['files', 'file', 'signature', 'payment'].includes(field.type))).toHaveLength(0)
  expect(form.properties.filter(field => /password|secret|token|api_?key|credential|dump/i.test(field.id))).toHaveLength(0)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a low-risk enhancement filed on a phone and a cross-system change blocked on a dependency filed on desktop, both stored and exported as pending requests that never read as implemented', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(19)

  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain(typeIncident)
  expect(html).toContain(rollbackNone)
  expect(html).toContain('application/ld+json')
  // The public page never sells an approval, an estimate, a deployment or a
  // guaranteed rollback. Each denial is stated in words, so it is asserted
  // positively and a lookbehind bans only the affirmative claim.
  expect(html).toContain('שליחה אינה אישור, אינה החלטת תעדוף ואינה התחייבות לתאריך')
  expect(html).toContain('אינם מועד עלייה לאוויר')
  expect(html).toMatch(/אינו מבצע גיבוי, אינו יוצר נוהל ואינו מבטיח שאפשר יהיה לחזור אחורה/)
  expect(html).toContain('אינו ועדת שינויים')
  expect(html).not.toMatch(/(?<!אינו |אינה |אין |ללא |לא )מאשר את השינוי/)
  expect(html).not.toContain('מריץ את השינוי אוטומטית')
  expect(html).not.toContain('הערכת שעות אוטומטית')
  expect(html).not.toContain('מועד שחרור מובטח')

  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/שינוי/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillRequest(page, {
    reference: 'הוספת עמודת תאריך יצירה לייצוא ההזמנות',
    changeType: typeBehaviorChange, system: 'מערכת ניהול ההזמנות, מסך הייצוא',
    environment: envProduction,
    currentBehavior: 'בייצוא ההזמנות לאקסל אין עמודה עם תאריך יצירת ההזמנה, רק תאריך אספקה',
    desiredBehavior: 'שתופיע עמודת תאריך יצירה לצד תאריך האספקה, בפורמט יום-חודש-שנה',
    businessReason: 'כל התאמה חודשית מול הספק נעשית ידנית ולוקחת יומיים',
    affectedUsers: usersOneTeam, affectedProcesses: [processReporting],
    acceptance: 'בייצוא מופיעה עמודת תאריך יצירה בפורמט יום-חודש-שנה, גם כשאין ערך',
    urgency: urgencyQuarter,
    urgencyReason: 'הדוח נדרש לרואה החשבון בסגירת הרבעון',
    window: windowNone, dependencies: [dependencyNone],
    rollback: rollbackDocumented, requesterName: 'אורי דוגמה',
    requesterEmail: 'uri@example.test', businessOwner: 'נועה דוגמה, מנהלת תפעול',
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
    [ids.reference]: 'הוספת עמודת תאריך יצירה לייצוא ההזמנות',
    [ids.changeType]: typeBehaviorChange,
    [ids.system]: 'מערכת ניהול ההזמנות, מסך הייצוא',
    [ids.environment]: envProduction,
    [ids.currentBehavior]: 'בייצוא ההזמנות לאקסל אין עמודה עם תאריך יצירת ההזמנה',
    [ids.desiredBehavior]: 'שתופיע עמודת תאריך יצירה לצד תאריך האספקה',
    [ids.businessReason]: 'כל התאמה חודשית מול הספק נעשית ידנית ולוקחת יומיים',
    [ids.affectedUsers]: usersOneTeam,
    [ids.affectedProcesses]: [processReporting],
    [ids.acceptance]: 'בייצוא מופיעה עמודת תאריך יצירה בפורמט יום-חודש-שנה',
    [ids.urgency]: urgencyQuarter,
    [ids.urgencyReason]: 'הדוח נדרש לרואה החשבון בסגירת הרבעון',
    [ids.window]: windowNone, [ids.dependencies]: [dependencyNone],
    [ids.rollback]: rollbackDocumented, [ids.requesterName]: 'אורי דוגמה',
    [ids.requesterEmail]: 'uri@example.test',
    [ids.businessOwner]: 'נועה דוגמה, מנהלת תפעול', [ids.ack]: true,
  }
  for (const [override, invalidId] of [
    [{ [ids.reference]: undefined }, ids.reference],
    // Without the change type a planned change cannot be told from an incident.
    [{ [ids.changeType]: undefined }, ids.changeType],
    [{ [ids.system]: undefined }, ids.system],
    [{ [ids.environment]: undefined }, ids.environment],
    // Both behaviour descriptions are mandatory: one of them alone is the gap
    // this template exists to close.
    [{ [ids.currentBehavior]: undefined }, ids.currentBehavior],
    [{ [ids.desiredBehavior]: undefined }, ids.desiredBehavior],
    [{ [ids.businessReason]: undefined }, ids.businessReason],
    [{ [ids.affectedUsers]: undefined }, ids.affectedUsers],
    [{ [ids.affectedProcesses]: undefined }, ids.affectedProcesses],
    [{ [ids.acceptance]: undefined }, ids.acceptance],
    [{ [ids.urgency]: undefined }, ids.urgency],
    // Urgency without a reason cannot be prioritised against anything else.
    [{ [ids.urgencyReason]: undefined }, ids.urgencyReason],
    [{ [ids.window]: undefined }, ids.window],
    // "No known dependency" must be stated: an empty field is not that answer.
    [{ [ids.dependencies]: undefined }, ids.dependencies],
    [{ [ids.rollback]: undefined }, ids.rollback],
    [{ [ids.requesterName]: undefined }, ids.requesterName],
    [{ [ids.requesterEmail]: undefined }, ids.requesterEmail],
    [{ [ids.businessOwner]: undefined }, ids.businessOwner],
    [{ [ids.ack]: undefined }, ids.ack],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new answer.
    [{ [ids.changeType]: 'cr-change-type-6' }, ids.changeType],
    [{ [ids.rollback]: 'cr-rollback-3' }, ids.rollback],
    [{ [ids.dependencies]: ['cr-dependencies-1'] }, ids.dependencies],
    // An answer outside the defined options is refused.
    [{ [ids.urgency]: 'כשיתאפשר, בלי לחץ' }, ids.urgency],
    [{ [ids.environment]: 'סביבת הדגמה של הספק' }, ids.environment],
    [{ [ids.requesterEmail]: 'uri-at-example' }, ids.requesterEmail],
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
    // A request with no target date, no known risk and no rollback document is
    // still a complete request: the optional fields never become blockers.
    for (const optional of [
      ids.date, ids.dependencyDetail, ids.risks, ids.rollbackReference,
    ]) expect(failed).not.toContain(optional)
  }

  const requests = [
    {
      viewport: { width: 390, height: 844 },
      // Case one: a low-risk enhancement with a testable acceptance criterion,
      // no dependency and a documented rollback. Filed on a phone.
      reference: 'הוספת עמודת תאריך יצירה לייצוא ההזמנות',
      changeType: typeBehaviorChange, system: 'מערכת ניהול ההזמנות, מסך הייצוא',
      environment: envProduction,
      currentBehavior: 'בייצוא ההזמנות לאקסל אין עמודה עם תאריך יצירת ההזמנה, רק תאריך אספקה',
      desiredBehavior: 'שתופיע עמודת תאריך יצירה לצד תאריך האספקה, בפורמט יום-חודש-שנה',
      businessReason: 'כל התאמה חודשית מול הספק נעשית ידנית ולוקחת יומיים',
      affectedUsers: usersOneTeam,
      affectedProcesses: [processReporting, processDaily],
      acceptance: 'בייצוא מופיעה עמודת תאריך יצירה בפורמט יום-חודש-שנה, גם כשאין ערך',
      urgency: urgencyQuarter,
      urgencyReason: 'הדוח נדרש לרואה החשבון בסגירת הרבעון בסוף מרץ',
      day: 20, window: windowNone, dependencies: [dependencyNone],
      rollback: rollbackDocumented,
      rollbackReference: 'נוהל שחזור מערכת ההזמנות, בתיקיית התפעול',
      requesterName: 'אורי דוגמה', requesterEmail: 'uri@example.test',
      businessOwner: 'נועה דוגמה, מנהלת תפעול',
    },
    {
      viewport: { width: 1280, height: 900 },
      // Case two: a cross-system change blocked on an external vendor and an
      // infrastructure upgrade, with no known way back. Every uncomfortable
      // answer is stored exactly as stated.
      reference: 'העברת סנכרון המשלוחים לספק החדש',
      changeType: typeUpgrade, system: 'ממשק המשלוחים, שירות הסנכרון',
      environment: envTestThenProduction,
      currentBehavior: 'הסנכרון עובד מול הספק הישן דרך הגרסה הקודמת של הממשק',
      desiredBehavior: 'שהסנכרון יעבוד מול הספק החדש בגרסה הנוכחית של הממשק',
      businessReason: 'החוזה עם הספק הישן מסתיים והמחיר החדש נמוך יותר',
      affectedUsers: usersExternal,
      affectedProcesses: [processInterface, processDaily],
      acceptance: 'הזמנה חדשה מגיעה לספק החדש תוך חמש דקות, וסטטוס המשלוח חוזר למסך ההזמנה',
      urgency: urgencyBlocking,
      urgencyReason: 'החוזה הקיים מסתיים ואי אפשר להאריך אותו',
      window: windowOffHours,
      dependencies: [dependencyVendor, dependencyInfra],
      dependencyDetail: 'הממשק לספק המשלוחים עדיין בגרסה הישנה, והשינוי דורש את החדשה',
      risks: 'הדוח החודשי מסתמך על סדר השדות הקיים ועלול להישבר',
      rollback: rollbackNone,
      requesterName: 'אורי דוגמה', requesterEmail: 'uri@example.test',
      businessOwner: 'נועה דוגמה, מנהלת תפעול',
    },
  ]
  for (const [index, record] of requests.entries()) {
    const context = await browser.newContext({ viewport: record.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // The credential ban and the "request, not a release date" notice are both
    // on screen before anything is typed, on the phone as well as the desk.
    await expect(respondent.locator('.open-complete-form')).toContainText('אין להזין כאן סיסמאות, מפתחות, טוקנים')
    await expect(respondent.locator('.open-complete-form')).toContainText('הם בקשה, ולא מועד שחרור מאושר')
    await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    await expect(respondent.locator(`input[type="checkbox"][id="${ids.ack}"]`)).not.toBeChecked()
    // The risk field is present and empty for every requester, not revealed
    // only after a "risky" answer is chosen.
    const risks = respondent.locator(`textarea[id="${ids.risks}"]`)
    await expect(risks).toHaveValue('')
    await expect(risks).toBeEditable()
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.currentBehavior}"]`)).toHaveAttribute('aria-invalid', 'true')
      // A reload clears the alert and returns an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    }
    await fillRequest(respondent, record)
    if (record.risks) await expect(risks).toHaveValue(record.risks)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('software-change-request-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen says what was recorded and refuses to claim an
    // approval, a schedule or a deployment.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('נשמרה בקשת שינוי אחת')
    await expect(success).toContainText('אינה אישור, אינה החלטת תעדוף')
    await expect(success).toContainText('ההחלטה נרשמת בנפרד')
    await expect(success).not.toContainText('הבקשה אושרה')
    await expect(success).not.toContainText('השינוי בוצע')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  const enhancement = stored.data.find(record => record.data[ids.changeType] === typeBehaviorChange)
  const blocked = stored.data.find(record => record.data[ids.changeType] === typeUpgrade)
  expect(enhancement).toBeTruthy()
  expect(blocked).toBeTruthy()

  // Case one: the low-risk enhancement. The two behaviour descriptions stay
  // separate, the acceptance criterion is stored verbatim, and the absence of a
  // dependency is a stated answer rather than an empty cell.
  expect(enhancement.data[ids.currentBehavior]).toContain('אין עמודה עם תאריך יצירת ההזמנה')
  expect(enhancement.data[ids.desiredBehavior]).toContain('שתופיע עמודת תאריך יצירה')
  expect(enhancement.data[ids.currentBehavior]).not.toBe(enhancement.data[ids.desiredBehavior])
  expect(enhancement.data[ids.acceptance]).toContain('גם כשאין ערך')
  expect(enhancement.data[ids.dependencies]).toEqual([dependencyNone])
  expect(enhancement.data[ids.dependencies] ?? null).not.toBeNull()
  expect(enhancement.data[ids.rollback]).toBe(rollbackDocumented)
  expect(enhancement.data[ids.rollbackReference]).toContain('נוהל שחזור')
  expect(enhancement.data[ids.urgency]).toBe(urgencyQuarter)
  expect(enhancement.data[ids.ack]).toBeTruthy()
  // The optional fields the first requester skipped stayed empty rather than
  // being filled in on their behalf.
  expect(enhancement.data[ids.dependencyDetail] ?? null).toBeNull()
  expect(enhancement.data[ids.risks] ?? null).toBeNull()

  // Case two: the blocked cross-system change. Every answer a prettier form
  // would have smoothed over is stored exactly as stated.
  expect(blocked.data[ids.dependencies]).toEqual([dependencyVendor, dependencyInfra])
  expect(blocked.data[ids.dependencies]).not.toContain(dependencyNone)
  expect(blocked.data[ids.dependencyDetail]).toContain('עדיין בגרסה הישנה')
  expect(blocked.data[ids.rollback]).toBe(rollbackNone)
  expect(blocked.data[ids.risks]).toContain('עלול להישבר')
  expect(blocked.data[ids.urgency]).toBe(urgencyBlocking)
  expect(blocked.data[ids.affectedUsers]).toBe(usersExternal)
  expect(blocked.data[ids.environment]).toBe(envTestThenProduction)
  expect(blocked.data[ids.window]).toBe(windowOffHours)
  // The blocked request did not inherit the first request's clean rollback,
  // dependency answer or requested date.
  expect(blocked.data[ids.rollbackReference] ?? null).toBeNull()
  expect(blocked.data[ids.date] ?? null).toBeNull()
  expect(enhancement.data[ids.date] ?? null).not.toBeNull()
  // Neither record carries a decision, a status, a priority or an estimate: the
  // platform stored two pending requests and nothing more.
  for (const record of [enhancement, blocked]) {
    const answered = Object.keys(record.data).filter(key => key.startsWith('cr-'))
    expect(answered.filter(key => /decision|status|approved|implemented|estimate|score/i.test(key))).toHaveLength(0)
    expect(answered.filter(key => /password|secret|token|api_?key|credential/i.test(key))).toHaveLength(0)
    expect(record.data[ids.acceptance]).toBeTruthy()
  }

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [typeBehaviorChange, typeUpgrade, dependencyNone, rollbackNone, urgencyBlocking]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const enhancementRow = rows.find(row => row.includes('הוספת עמודת תאריך יצירה'))
  const blockedRow = rows.find(row => row.includes('העברת סנכרון המשלוחים'))
  expect(enhancementRow).toBeTruthy()
  expect(blockedRow).toBeTruthy()
  // Neither request inherits the other's dependency state, rollback answer or
  // urgency in the spreadsheet the reviewer actually reads.
  expect(enhancementRow).toContain(dependencyNone)
  expect(enhancementRow).toContain(rollbackDocumented)
  expect(enhancementRow).not.toContain(rollbackNone)
  expect(enhancementRow).not.toContain(dependencyVendor)
  expect(enhancementRow).not.toContain('עלול להישבר')
  expect(blockedRow).toContain(dependencyVendor)
  expect(blockedRow).toContain(rollbackNone)
  expect(blockedRow).toContain(urgencyBlocking)
  expect(blockedRow).not.toContain(rollbackDocumented)
  expect(blockedRow).not.toContain('נוהל שחזור')
  const header = rows[0]
  expect(header).toContain('קריטריוני קבלה — איך נדע שזה הושלם')
  expect(header).toContain('מה המערכת עושה היום')
  expect(header).toContain('מה צריך שהמערכת תעשה במקום')
  expect(header).toContain('תלויות ידועות')
  expect(header).toContain('מצב החזרה לאחור, כפי שידוע היום')
  // No exported column claims a decision, an estimate or a release date.
  expect(header).not.toMatch(/החלטה|אושר|נדחה|הערכת שעות|עלות|מועד שחרור|בוצע/)
  await test.info().attach('software-change-request-export.csv', { body: csv, contentType: 'text/csv' })

  // A request flagged as an active incident is stored as flagged rather than
  // being converted into a planned change, and it is a third separate record.
  const incident = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.reference]: 'הייצוא נכשל מאתמול בערב',
      [ids.changeType]: typeIncident,
      [ids.urgency]: urgencyBlocking,
      [ids.urgencyReason]: 'אי אפשר להפיק ייצוא בכלל מאתמול',
      [ids.rollback]: rollbackNone,
    },
  })
  expect(incident.ok()).toBe(true)
  const after = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(after.meta.total).toBe(3)
  const incidentRecord = after.data.find(record => record.data[ids.changeType] === typeIncident)
  expect(incidentRecord).toBeTruthy()
  expect(incidentRecord.data[ids.changeType]).toBe(typeIncident)
  expect(incidentRecord.data[ids.changeType]).not.toBe(typeBehaviorChange)
  // The two earlier requests still say exactly what they said before.
  const enhancementAfter = after.data.find(record => record.id === enhancement.id)
  expect(enhancementAfter.data[ids.dependencies]).toEqual([dependencyNone])
  expect(enhancementAfter.data[ids.rollback]).toBe(rollbackDocumented)
  const blockedAfter = after.data.find(record => record.id === blocked.id)
  expect(blockedAfter.data[ids.rollback]).toBe(rollbackNone)
  expect(blockedAfter.data[ids.dependencies]).toEqual([dependencyVendor, dependencyInfra])
})
