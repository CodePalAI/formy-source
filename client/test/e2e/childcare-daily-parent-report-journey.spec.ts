import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'childcare-daily-parent-report-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'daily-intro',
  program: 'daily-program',
  group: 'daily-group',
  date: 'daily-date',
  caregiver: 'daily-caregiver',
  child: 'daily-child-name',
  childRef: 'daily-child-ref',
  recipient: 'daily-recipient',
  privacyNote: 'daily-privacy-note',
  attendance: 'daily-attendance',
  attendanceNote: 'daily-attendance-note',
  meals: 'daily-meals',
  mealsNote: 'daily-meals-note',
  rest: 'daily-rest',
  restNote: 'daily-rest-note',
  diapering: 'daily-diapering',
  activities: 'daily-activities',
  positive: 'daily-positive-note',
  supplies: 'daily-supplies',
  suppliesNote: 'daily-supplies-note',
  discussFlag: 'daily-discuss-flag',
  discussNote: 'daily-discuss-note',
  boundariesNote: 'daily-boundaries-note',
  attachment: 'daily-attachment',
  scopeAck: 'daily-scope-ack',
  privacyAck: 'daily-privacy-ack',
}
const requiredIds = [
  ids.program, ids.date, ids.caregiver, ids.child, ids.recipient,
  ids.attendance, ids.meals, ids.rest, ids.positive, ids.supplies,
  ids.discussFlag, ids.scopeAck, ids.privacyAck,
]
const optionalIds = [
  ids.group, ids.childRef, ids.attendanceNote, ids.mealsNote, ids.restNote,
  ids.diapering, ids.activities, ids.suppliesNote, ids.discussNote, ids.attachment,
]
const fullDay = 'יום מלא'
const lateArrival = 'הגיע מאוחר'
const ateBreakfast = 'אכל ארוחת בוקר'
const ateLunch = 'אכל ארוחת צהריים'
const atePartly = 'אכל חלקית'
const slept = 'ישן'
const noRest = 'לא נח'
const nothingNeeded = 'אין צורך בכלום'
const needDiapers = 'חיתולים'
const needClothes = 'בגדים להחלפה'
const noTopic = 'אין נושא לשיחה'
const hasTopic = 'יש נושא שנעדיף לדבר עליו ישירות'
const outdoorPlay = 'משחק בחוץ'
const programName = 'מעון בדיקה "אלון"'
const submit = 'שמירת הדוח היומי'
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
    if (await button.count()) await button.first().click({ timeout: 5_000 }).catch(() => {})
  }
}

// Clicking the trigger can land while the field is still re-rendering (for
// example right after a validation pass repaints every error line), and the
// popover then never opens. Re-click until an option is really on screen
// instead of waiting out the click timeout on a closed list.
async function openOptions(page: Page, field, probe: string) {
  const option = page.getByRole('option', { name: probe, exact: true }).first()
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await field.scrollIntoViewIfNeeded()
    await field.click()
    try {
      await option.waitFor({ state: 'visible', timeout: 5_000 })
      return
    } catch {
      await page.keyboard.press('Escape')
    }
  }
  await option.waitFor({ state: 'visible', timeout: 5_000 })
}

async function choose(page: Page, id: string, value: string) {
  const field = page.locator(`[id="${id}"]`)
  if (await field.getAttribute('role') === 'radiogroup') {
    await field.getByText(value, { exact: true }).first().click()
    return
  }
  await openOptions(page, field, value)
  await page.getByRole('option', { name: value, exact: true }).first().click()
}

// A multi-select keeps its list open between picks, so every value is chosen
// before the popover is dismissed.
async function chooseMany(page: Page, id: string, values: string[]) {
  const field = page.locator(`[id="${id}"]`)
  await openOptions(page, field, values[0])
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

type Report = {
  program: string
  group?: string
  date: string
  caregiver: string
  child: string
  recipient: string
  attendance: string
  attendanceNote?: string
  meals: string[]
  mealsNote?: string
  rest: string
  restNote?: string
  diapering?: string
  activities?: string[]
  positive: string
  supplies: string[]
  suppliesNote?: string
  discussFlag: string
  discussNote?: string
}

async function fillReport(page: Page, report: Report) {
  await page.locator(`input[id="${ids.program}"]`).fill(report.program)
  if (report.group) await page.locator(`input[id="${ids.group}"]`).fill(report.group)
  await pickDate(page, ids.date, report.date)
  await page.locator(`input[id="${ids.caregiver}"]`).fill(report.caregiver)
  await page.locator(`input[id="${ids.child}"]`).fill(report.child)
  await page.locator(`input[id="${ids.recipient}"]`).fill(report.recipient)
  await choose(page, ids.attendance, report.attendance)
  if (report.attendanceNote) await page.locator(`input[id="${ids.attendanceNote}"]`).fill(report.attendanceNote)
  await chooseMany(page, ids.meals, report.meals)
  if (report.mealsNote) await page.locator(`textarea[id="${ids.mealsNote}"]`).fill(report.mealsNote)
  await choose(page, ids.rest, report.rest)
  if (report.restNote) await page.locator(`input[id="${ids.restNote}"]`).fill(report.restNote)
  if (report.diapering) await choose(page, ids.diapering, report.diapering)
  if (report.activities) await chooseMany(page, ids.activities, report.activities)
  await page.locator(`textarea[id="${ids.positive}"]`).fill(report.positive)
  await chooseMany(page, ids.supplies, report.supplies)
  if (report.suppliesNote) await page.locator(`input[id="${ids.suppliesNote}"]`).fill(report.suppliesNote)
  await choose(page, ids.discussFlag, report.discussFlag)
  if (report.discussNote) await page.locator(`textarea[id="${ids.discussNote}"]`).fill(report.discussNote)
  await page.locator(`input[type="checkbox"][id="${ids.scopeAck}"]`).check()
  await page.locator(`input[type="checkbox"][id="${ids.privacyAck}"]`).check()
}

// Every text-bearing control must be empty before a report is written, which is
// what stops one child's observations from leaking into the next child's page.
async function expectBlankForm(page: Page) {
  for (const id of [ids.program, ids.group, ids.caregiver, ids.child, ids.childRef,
    ids.recipient, ids.attendanceNote, ids.restNote, ids.suppliesNote]) {
    await expect(page.locator(`input[id="${id}"]`)).toHaveValue('')
  }
  for (const id of [ids.mealsNote, ids.positive, ids.discussNote]) {
    await expect(page.locator(`textarea[id="${id}"]`)).toHaveValue('')
  }
  for (const id of [ids.scopeAck, ids.privacyAck]) {
    await expect(page.locator(`input[type="checkbox"][id="${id}"]`)).not.toBeChecked()
  }
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(26)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(26)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual(requiredIds)
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // One child, one day, one named caregiver: the record is addressable.
  expect(byId[ids.date]).toMatchObject({ type: 'date', required: true })
  expect(byId[ids.child]).toMatchObject({ type: 'text', required: true })
  expect(byId[ids.caregiver]).toMatchObject({ type: 'text', required: true })
  // The exit criterion lives here: each record names its intended recipient,
  // and the template stores no guardian phone or email at all, so a daily
  // report can never become a second copy of the contact list.
  expect(byId[ids.recipient]).toMatchObject({ type: 'text', required: true })
  expect(form.properties.some(field => field.type === 'email')).toBe(false)
  expect(form.properties.some(field => field.type === 'phone_number')).toBe(false)
  // The renderer reads options from field[field.type]; parking them under
  // `select` on a multi_select renders an empty, unusable list.
  for (const id of [ids.meals, ids.activities, ids.supplies]) {
    expect(byId[id].type).toBe('multi_select')
    expect(byId[id].select).toBeUndefined()
    expect(byId[id].multi_select.options.length).toBeGreaterThan(1)
  }
  // An age-inappropriate observation is answered, not left blank.
  for (const id of [ids.meals, ids.rest, ids.diapering]) {
    expect(byId[id][byId[id].type].options.map(option => option.name)).toContain('לא רלוונטי לגיל הזה')
  }
  expect(byId[ids.supplies].multi_select.options.map(option => option.name)).toContain(nothingNeeded)
  // Both boundary acknowledgements are required, so neither is skippable.
  expect(byId[ids.scopeAck]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.privacyAck]).toMatchObject({ type: 'checkbox', required: true })
  // Nothing rates, scores or diagnoses a child, and no identity document is
  // ever demanded.
  expect(form.properties.some(field => /rating|scale|payment|signature/.test(field.type))).toBe(false)
  expect(form.properties.some(field => /diagnos|score|rating|approv|decision/.test(field.id))).toBe(false)
  const identityOrClinical = /(^|\s)(תעודת זהות|ת\.ז|ספח|דרכון|אבחון|אבחנה|תיק רפואי|טיפול תרופתי|דת|מוצא)(\s|$)/
  for (const field of form.properties) {
    expect(identityOrClinical.test(field.name)).toBe(false)
    for (const option of field[field.type]?.options ?? []) {
      expect(identityOrClinical.test(option.name)).toBe(false)
    }
    expect(field.prefill ?? null).toBeNull()
    expect(field.prefill_today ?? false).toBe(false)
  }
  expect(form.properties.filter(field => field.type === 'files')).toHaveLength(1)
  expect(byId[ids.attachment].required ?? false).toBe(false)
  // Nothing may carry over between two children's reports.
  expect(form.auto_save ?? false).toBe(false)
  expect(form.enable_partial_submissions ?? false).toBe(false)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, and two children reported as separate records that share nothing', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(13)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('לא אבחון ולא יומן כיתה')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/דוח יומי/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /לא אבחון ולא שליחה אוטומטית להורה/)

  await fillReport(page, {
    program: programName, date: '2026-09-22', caregiver: 'בדיקת מטפלת',
    child: 'בדיקת ילדה יעל', recipient: 'בדיקת הורה נועה',
    attendance: fullDay, meals: [ateBreakfast], rest: slept,
    positive: 'בדיקה בלבד: בנתה מגדל גבוה.', supplies: [nothingNeeded],
    discussFlag: noTopic,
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
    [ids.program]: programName, [ids.date]: '2026-09-22',
    [ids.caregiver]: 'בדיקת מטפלת', [ids.child]: 'בדיקת ילדה יעל',
    [ids.recipient]: 'בדיקת הורה נועה', [ids.attendance]: fullDay,
    [ids.meals]: [ateBreakfast], [ids.rest]: slept,
    [ids.positive]: 'בדיקה בלבד.', [ids.supplies]: [nothingNeeded],
    [ids.discussFlag]: noTopic, [ids.scopeAck]: true, [ids.privacyAck]: true,
  }
  for (const [override, invalidId] of [
    // Without a programme, a date, a caregiver and a child there is no record
    // anyone could return to a week later and trust.
    [{ [ids.program]: undefined }, ids.program],
    [{ [ids.date]: undefined }, ids.date],
    [{ [ids.caregiver]: undefined }, ids.caregiver],
    [{ [ids.child]: undefined }, ids.child],
    // The named recipient is what keeps one child's day off another child's
    // parent, so it can never be skipped.
    [{ [ids.recipient]: undefined }, ids.recipient],
    [{ [ids.attendance]: undefined }, ids.attendance],
    // "Not relevant at this age" is an option, so an empty answer is refused
    // rather than read as a silent observation.
    [{ [ids.meals]: undefined }, ids.meals],
    [{ [ids.meals]: [] }, ids.meals],
    [{ [ids.rest]: undefined }, ids.rest],
    // A report that is only a deficit list is not the report this template
    // promises: the positive note is required.
    [{ [ids.positive]: undefined }, ids.positive],
    // "Nothing needed" is an option, so an empty supplies answer is refused.
    [{ [ids.supplies]: undefined }, ids.supplies],
    [{ [ids.supplies]: [] }, ids.supplies],
    [{ [ids.discussFlag]: undefined }, ids.discussFlag],
    // Both acknowledgements are the caregiver's own statement that this record
    // is internal and that privacy was decided by the programme.
    [{ [ids.scopeAck]: false }, ids.scopeAck],
    [{ [ids.privacyAck]: false }, ids.privacyAck],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than quietly stored as a new value.
    [{ [ids.attendance]: 'daily-attendance-full' }, ids.attendance],
    [{ [ids.rest]: 'daily-rest-slept' }, ids.rest],
    [{ [ids.meals]: ['daily-meal-breakfast'] }, ids.meals],
    [{ [ids.supplies]: ['daily-supply-none'] }, ids.supplies],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = Object.keys((await response.json()).errors)
    expect(errors.some(key => key === invalidId || key.startsWith(`${invalidId}.`))).toBe(true)
    // The free path has to stay free: no optional field, and above all no
    // upload, may be demanded as a side effect of another field failing.
    for (const optional of optionalIds) {
      if (Object.prototype.hasOwnProperty.call(override, optional)) continue
      expect(errors.some(key => key === optional || key.startsWith(`${optional}.`))).toBe(false)
    }
  }

  // The ticket's two synthetic cases:
  //   case 1, desktop and mouse - a routine day with only minimal notes, then
  //   a re-fill that must start completely blank;
  //   case 2, mobile and keyboard - a second child's separate report with a
  //   direct-discussion flag, sharing no contact and no observation.
  const cases: Array<{ viewport: { width: number, height: number }, keyboard: boolean, refill: boolean, report: Report }> = [
    {
      viewport: { width: 1280, height: 900 }, keyboard: false, refill: true,
      report: {
        program: programName, group: 'קבוצת בדיקה', date: '2026-09-22',
        caregiver: 'בדיקת מטפלת מיכל', child: 'בדיקת ילדה יעל',
        recipient: 'בדיקת הורה נועה', attendance: fullDay,
        meals: [ateBreakfast, ateLunch], rest: slept,
        supplies: [nothingNeeded],
        positive: 'בדיקה בלבד: שיחקה בחצר ובנתה מגדל.',
        activities: [outdoorPlay], discussFlag: noTopic,
      },
    },
    {
      viewport: { width: 390, height: 844 }, keyboard: true, refill: false,
      report: {
        program: programName, date: '2026-09-23',
        caregiver: 'בדיקת מטפל דור', child: 'בדיקת ילד איתי',
        recipient: 'בדיקת הורה תמר', attendance: lateArrival,
        attendanceNote: 'בדיקה: הגיע ב-9:15.',
        meals: [atePartly], rest: noRest,
        supplies: [needDiapers, needClothes],
        suppliesNote: 'בדיקה: שתי חליפות.',
        positive: 'בדיקה בלבד: הצטרף לשירים בבוקר.',
        discussFlag: hasTopic,
        discussNote: 'בדיקה: הסתגלות למנוחת צהריים.',
      },
    },
  ]
  for (const [index, testCase] of cases.entries()) {
    const context = await browser.newContext({ viewport: testCase.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expectBlankForm(respondent)
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.child}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.recipient}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.positive}"]`)).toHaveAttribute('aria-invalid', 'true')
      // A report with no optional note, no upload and no age-irrelevant care
      // observation is complete: none of those may be flagged.
      await expect(respondent.locator(`input[id="${ids.childRef}"]`)).not.toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`[id="${ids.attachment}"]`)).not.toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`[id="${ids.diapering}"]`)).not.toHaveAttribute('aria-invalid', 'true')
    }
    await fillReport(respondent, testCase.report)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await test.info().attach(index ? 'childcare-daily-mobile-rtl.png' : 'childcare-daily-desktop-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    const button = respondent.getByRole('button', { name: submit, exact: true })
    if (testCase.keyboard) {
      await button.focus()
      await respondent.keyboard.press('Enter')
    } else {
      await button.click()
    }
    expect((await submitted).ok()).toBe(true)
    // The success screen describes what was recorded, denies the delivery to
    // the guardian and the diagnosis, and routes anything urgent to a direct
    // call instead of pretending the record raised an alert.
    await expect(respondent.getByText('נשמרה אצל המסגרת בלבד ולא נשלחה להורה', { exact: false })).toBeVisible()
    await expect(respondent.getByText('אין בטופס הפצה אישית לכל הורה בנפרד', { exact: false })).toBeVisible()
    await expect(respondent.getByText('אינה אבחנה התפתחותית או רפואית', { exact: false })).toBeVisible()
    await expect(respondent.getByText('אירוע דחוף מחייב פנייה ישירה להורה', { exact: false })).toBeVisible()
    await expect(respondent.getByText('הדוח הבא מתחיל ריק ואינו יורש דבר', { exact: false })).toBeVisible()
    if (testCase.refill) {
      // The promise on the success screen is checked, not taken on trust: the
      // next child's report really does start from an empty form.
      await respondent.getByRole('button', { name: 'דיווח על ילד נוסף', exact: true }).click()
      await expectBlankForm(respondent)
    }
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)
  const rows = stored.data.map(record => record.data)
  const forChild = name => rows.find(row => row[ids.child] === name)
  const yael = forChild('בדיקת ילדה יעל')
  const itay = forChild('בדיקת ילד איתי')
  expect(yael).toBeTruthy()
  expect(itay).toBeTruthy()

  // Case one: a routine day, minimal notes, an explicit "nothing needed" and an
  // explicit "no topic" rather than two empty fields.
  expect(yael[ids.date]).toContain('2026-09-22')
  expect(yael[ids.attendance]).toBe(fullDay)
  expect(yael[ids.meals]).toEqual([ateBreakfast, ateLunch])
  expect(yael[ids.rest]).toBe(slept)
  expect(yael[ids.supplies]).toEqual([nothingNeeded])
  expect(yael[ids.discussFlag]).toBe(noTopic)
  expect(yael[ids.discussNote] ?? null).toBeNull()
  expect(yael[ids.attachment] ?? null).toBeNull()

  // Case two: a different child, a different day, a flagged topic, and an
  // entirely separate record.
  expect(itay[ids.date]).toContain('2026-09-23')
  expect(itay[ids.attendance]).toBe(lateArrival)
  expect(itay[ids.discussFlag]).toBe(hasTopic)
  expect(itay[ids.discussNote]).toContain('הסתגלות')
  expect(itay[ids.supplies]).toEqual([needDiapers, needClothes])

  // The exit criterion: two children's records cannot be reused or crossed.
  // Every answered field differs, each names its own intended recipient, and
  // nothing from the first report appears anywhere in the second.
  expect(yael[ids.recipient]).not.toBe(itay[ids.recipient])
  expect(yael[ids.caregiver]).not.toBe(itay[ids.caregiver])
  const carried = [yael[ids.child], yael[ids.recipient], yael[ids.positive], yael[ids.group]]
  const secondRecord = JSON.stringify(itay)
  for (const value of carried) expect(secondRecord).not.toContain(value)
  expect(itay[ids.group] ?? null).toBeNull()

  // The platform adds its own submission metadata to every row on every form.
  // "status" there is the submission lifecycle ("completed"), not a staff
  // decision or a report outcome, so it is separated out rather than read as
  // an answer.
  const platformKeys = ['status', 'created_at', 'id', 'submission_id']
  for (const row of [yael, itay]) {
    expect(row.status).toBe('completed')
    const answerKeys = Object.keys(row)
      .filter(key => ![ids.scopeAck, ids.privacyAck].includes(key) && !platformKeys.includes(key))
    expect(answerKeys.length).toBeGreaterThan(10)
    // Nothing stored is a diagnosis, a score, an approval or a delivery
    // receipt: the record stays a factual internal note by design.
    expect(answerKeys.some(key => /approv|decision|verified|sent|delivered|diagnos|score|rating/.test(key))).toBe(false)
    expect(row[ids.scopeAck]).toBeTruthy()
    expect(row[ids.privacyAck]).toBeTruthy()
  }

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of ['בדיקת ילדה יעל', 'בדיקת ילד איתי', fullDay, lateArrival, nothingNeeded, hasTopic]) {
    expect(csv).toContain(text)
  }
  // A reader of the export sees two separate days, each with its own recipient.
  expect(csv).toContain('בדיקת הורה נועה')
  expect(csv).toContain('בדיקת הורה תמר')
  await test.info().attach('childcare-daily-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains the daily report intent through the creation wizard and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`daily-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מנהלת מעון')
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
})
