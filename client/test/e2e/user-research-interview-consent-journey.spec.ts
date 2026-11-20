import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'user-research-interview-consent-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'consent-intro',
  study: 'consent-study-name',
  version: 'consent-study-version',
  researcher: 'consent-researcher',
  researcherContact: 'consent-researcher-contact',
  purposeNote: 'consent-purpose-note',
  whatHappens: 'consent-what-happens',
  length: 'consent-session-length',
  dataNote: 'consent-data-note',
  adultAck: 'consent-adult-ack',
  participation: 'consent-participation',
  declineReason: 'consent-decline-reason',
  recording: 'consent-recording',
  quotation: 'consent-quotation',
  uses: 'consent-uses',
  participant: 'consent-participant-name',
  participantRef: 'consent-participant-ref',
  participantContact: 'consent-participant-contact',
  summaryRequest: 'consent-summary-request',
  withdrawNote: 'consent-withdraw-note',
  withdrawAck: 'consent-withdraw-ack',
  limitsNote: 'consent-limits-note',
  serviceAck: 'consent-service-ack',
  questions: 'consent-questions',
  attachment: 'consent-attachment',
  date: 'consent-decision-date',
}
const requiredIds = [
  ids.study, ids.version, ids.researcher, ids.researcherContact, ids.length,
  ids.adultAck, ids.participation, ids.recording, ids.quotation, ids.uses,
  ids.participant, ids.withdrawAck, ids.serviceAck, ids.date,
]
const optionalIds = [
  ids.declineReason, ids.participantRef, ids.participantContact,
  ids.summaryRequest, ids.questions, ids.attachment,
]
const agree = 'אני מסכימ/ה להשתתף בראיון'
const decline = 'אינני מסכימ/ה להשתתף בראיון'
const notesOnly = 'רישום בכתב בלבד, בלי הקלטה'
const noQuote = 'אין לצטט אותי כלל'
const internalOnly = 'ניתוח פנימי בלבד ותו לא'
const notApplicable = 'לא רלוונטי - אינני מסכימ/ה להשתתף'
const preferNotToSay = 'מעדיפ/ה לא לומר'
const studyName = 'בדיקה: אשף ההגדרה - ראיונות גילוי'
const studyVersion = 'בדיקה 1.2 מיום 12/05/2026'
const submit = 'שמירת ההחלטה שלי'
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

type Decision = {
  participation: string
  declineReason?: string
  recording: string
  quotation: string
  uses: string[]
  participant: string
  participantRef?: string
  participantContact?: string
  summaryRequest?: string
  questions?: string
  date: string
}

async function fillDecision(page: Page, decision: Decision) {
  await page.locator(`input[id="${ids.study}"]`).fill(studyName)
  await page.locator(`input[id="${ids.version}"]`).fill(studyVersion)
  await page.locator(`input[id="${ids.researcher}"]`).fill('בדיקת חוקרת')
  await page.locator(`input[id="${ids.researcherContact}"]`).fill('research@example.test')
  await page.locator(`input[id="${ids.length}"]`).fill('45 דקות')
  await page.locator(`input[type="checkbox"][id="${ids.adultAck}"]`).check()
  await choose(page, ids.participation, decision.participation)
  if (decision.declineReason) await choose(page, ids.declineReason, decision.declineReason)
  await choose(page, ids.recording, decision.recording)
  await choose(page, ids.quotation, decision.quotation)
  await chooseMany(page, ids.uses, decision.uses)
  await page.locator(`input[id="${ids.participant}"]`).fill(decision.participant)
  if (decision.participantRef) await page.locator(`input[id="${ids.participantRef}"]`).fill(decision.participantRef)
  if (decision.participantContact) await page.locator(`input[id="${ids.participantContact}"]`).fill(decision.participantContact)
  if (decision.summaryRequest) await choose(page, ids.summaryRequest, decision.summaryRequest)
  if (decision.questions) await page.locator(`textarea[id="${ids.questions}"]`).fill(decision.questions)
  await page.locator(`input[type="checkbox"][id="${ids.withdrawAck}"]`).check()
  await page.locator(`input[type="checkbox"][id="${ids.serviceAck}"]`).check()
  await pickDate(page, ids.date, decision.date)
}

async function expectBlankForm(page: Page) {
  for (const id of [ids.study, ids.version, ids.researcher, ids.researcherContact,
    ids.length, ids.participant, ids.participantRef, ids.participantContact]) {
    await expect(page.locator(`input[id="${id}"]`)).toHaveValue('')
  }
  await expect(page.locator(`textarea[id="${ids.questions}"]`)).toHaveValue('')
  for (const id of [ids.adultAck, ids.withdrawAck, ids.serviceAck]) {
    await expect(page.locator(`input[type="checkbox"][id="${id}"]`)).not.toBeChecked()
  }
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(26)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(26)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual(requiredIds)
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  const names = id => byId[id][byId[id].type].options.map(option => option.name)
  // The exit criterion lives here: participation, recording and quotation are
  // three separate required decisions, so agreeing to be interviewed is never
  // the same answer as agreeing to be recorded or quoted.
  for (const id of [ids.participation, ids.recording, ids.quotation]) {
    expect(byId[id].type).toBe('select')
    expect(byId[id].required).toBe(true)
  }
  expect(names(ids.participation)).toEqual([agree, decline])
  expect(names(ids.recording)).toContain(notesOnly)
  expect(names(ids.quotation)).toContain(noQuote)
  // The renderer reads options from field[field.type]; parking them under
  // `select` on a multi_select renders an empty, unusable list.
  expect(byId[ids.uses].type).toBe('multi_select')
  expect(byId[ids.uses].select).toBeUndefined()
  expect(names(ids.uses)).toContain(internalOnly)
  // Someone who declines still has to answer the required permission fields,
  // so each carries an explicit not-applicable option instead of forcing an
  // untrue answer.
  for (const id of [ids.recording, ids.quotation, ids.uses]) expect(names(id)).toContain(notApplicable)
  // Refusal demands neither a reason nor contact details.
  expect(byId[ids.declineReason].required ?? false).toBe(false)
  expect(names(ids.declineReason)).toContain(preferNotToSay)
  expect(byId[ids.participantContact].required ?? false).toBe(false)
  // The study, its version and a real contact route travel on every record.
  for (const id of [ids.study, ids.version, ids.researcher, ids.length]) {
    expect(byId[id]).toMatchObject({ type: 'text', required: true })
  }
  expect(byId[ids.researcherContact]).toMatchObject({ type: 'email', required: true })
  expect(byId[ids.date]).toMatchObject({ type: 'date', required: true })
  // No consent form here collects health data, an identity document or a
  // phone number, and none of the three acknowledgements bundles the
  // permissions together.
  expect(form.properties.some(field => field.type === 'phone_number')).toBe(false)
  expect(form.properties.some(field => /rating|scale|payment|signature/.test(field.type))).toBe(false)
  const outOfScope = /(^|\s)(תעודת זהות|ת\.ז|דרכון|מידע רפואי|אבחנה|שכר|כתובת מגורים)(\s|$)/
  for (const field of form.properties) {
    expect(outOfScope.test(field.name)).toBe(false)
    expect(field.prefill ?? null).toBeNull()
  }
  for (const field of form.properties.filter(field => field.type === 'checkbox')) {
    expect(/(הקלטה|ציטוט)/.test(field.name)).toBe(false)
    expect(field.required).toBe(true)
  }
  expect(form.properties.filter(field => field.type === 'files')).toHaveLength(1)
  expect(byId[ids.attachment].required ?? false).toBe(false)
  expect(form.auto_save ?? false).toBe(false)
  expect(form.enable_partial_submissions ?? false).toBe(false)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, and one agreement without recording beside a recorded refusal', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(14)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('שלוש החלטות נפרדות')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/הסכמה לראיון מחקר משתמשים/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /אינו מחקר קליני/)

  await fillDecision(page, {
    participation: agree, recording: notesOnly, quotation: noQuote,
    uses: [internalOnly], participant: 'בדיקת משתתף', date: '2026-09-22',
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
  // Creation is a two-step wizard: a template arrives preselected on the method
  // step as a proposal, and the editor opens only once that is confirmed.
  await expect(page.getByTestId('create-method-predefined')).toBeVisible()
  await page.getByTestId('wizard-continue').click()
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
    [ids.study]: studyName, [ids.version]: studyVersion,
    [ids.researcher]: 'בדיקת חוקרת', [ids.researcherContact]: 'research@example.test',
    [ids.length]: '45 דקות', [ids.adultAck]: true,
    [ids.participation]: agree, [ids.recording]: notesOnly,
    [ids.quotation]: noQuote, [ids.uses]: [internalOnly],
    [ids.participant]: 'בדיקת משתתף', [ids.withdrawAck]: true,
    [ids.serviceAck]: true, [ids.date]: '2026-09-22',
  }
  for (const [override, invalidId] of [
    // Without the study and the version of the explanation shown, a stored
    // decision cannot be read back later as consent to anything specific.
    [{ [ids.study]: undefined }, ids.study],
    [{ [ids.version]: undefined }, ids.version],
    [{ [ids.researcher]: undefined }, ids.researcher],
    // Withdrawal is only a real path if there is a real address to write to.
    [{ [ids.researcherContact]: undefined }, ids.researcherContact],
    [{ [ids.researcherContact]: 'not-an-address' }, ids.researcherContact],
    [{ [ids.length]: undefined }, ids.length],
    // Adults only, and voluntarily.
    [{ [ids.adultAck]: false }, ids.adultAck],
    // The three decisions are each required on their own.
    [{ [ids.participation]: undefined }, ids.participation],
    [{ [ids.recording]: undefined }, ids.recording],
    [{ [ids.quotation]: undefined }, ids.quotation],
    // A permitted-use answer may be narrowed, but never left empty.
    [{ [ids.uses]: undefined }, ids.uses],
    [{ [ids.uses]: [] }, ids.uses],
    [{ [ids.participant]: undefined }, ids.participant],
    // Both boundary acknowledgements are the participant's own statement.
    [{ [ids.withdrawAck]: false }, ids.withdrawAck],
    [{ [ids.serviceAck]: false }, ids.serviceAck],
    [{ [ids.date]: undefined }, ids.date],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than quietly stored as a new value.
    [{ [ids.participation]: 'consent-participation-yes' }, ids.participation],
    [{ [ids.recording]: 'consent-recording-notes' }, ids.recording],
    [{ [ids.quotation]: 'consent-quote-none' }, ids.quotation],
    [{ [ids.uses]: ['consent-use-internal-only'] }, ids.uses],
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
    // upload and no participant email, may be demanded as a side effect of
    // another field failing.
    for (const optional of optionalIds) {
      if (Object.prototype.hasOwnProperty.call(override, optional)) continue
      expect(errors.some(key => key === optional || key.startsWith(`${optional}.`))).toBe(false)
    }
  }

  // The ticket's two synthetic cases:
  //   case 1, desktop and mouse - an adult who agrees to the interview but
  //   refuses recording and attribution, and gives no contact address;
  //   case 2, mobile and keyboard - a person who declines the study, whose
  //   answer is still recorded in full.
  const cases: Array<{ viewport: { width: number, height: number }, keyboard: boolean, refill: boolean, decision: Decision }> = [
    {
      viewport: { width: 1280, height: 900 }, keyboard: false, refill: true,
      decision: {
        participation: agree, recording: notesOnly, quotation: noQuote,
        uses: [internalOnly], participant: 'בדיקת משתתף אורי',
        participantRef: 'P-07', questions: 'בדיקה: מעדיף לא לדבר על תמחור.',
        date: '2026-09-22',
      },
    },
    {
      viewport: { width: 390, height: 844 }, keyboard: true, refill: false,
      decision: {
        participation: decline, declineReason: preferNotToSay,
        recording: notApplicable, quotation: notApplicable,
        uses: [notApplicable], participant: 'בדיקת משתתפת רותם',
        date: '2026-09-23',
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
      await expect(respondent.locator(`input[id="${ids.study}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.participant}"]`)).toHaveAttribute('aria-invalid', 'true')
      // Declining to give a reason, an internal reference, an email or an
      // upload is not an error: none of those may be flagged.
      await expect(respondent.locator(`input[id="${ids.participantContact}"]`)).not.toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.participantRef}"]`)).not.toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`[id="${ids.declineReason}"]`)).not.toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`[id="${ids.attachment}"]`)).not.toHaveAttribute('aria-invalid', 'true')
    }
    // The study and the version of the explanation are on screen while the
    // decision is being made, not only in the stored row.
    await expect(respondent.getByText('ההשתתפות מרצון בלבד', { exact: false })).toBeVisible()
    await fillDecision(respondent, testCase.decision)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await test.info().attach(index ? 'consent-decline-mobile-rtl.png' : 'consent-agree-no-recording-desktop-rtl.png', {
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
    // The success screen describes the decision that was recorded. It never
    // thanks anyone for a consent that may not have been given, and it repeats
    // the two limits that matter: nothing is deleted automatically, and no
    // ethics approval is implied.
    await expect(respondent.getByText('ההחלטה נשמרה', { exact: false })).toBeVisible()
    await expect(respondent.getByText('זו החלטה תקפה שנרשמה במלואה', { exact: false })).toBeVisible()
    await expect(respondent.getByText('סירוב אינו דורש נימוק', { exact: false })).toBeVisible()
    await expect(respondent.getByText('הטופס אינו מוחק דבר מעצמו', { exact: false })).toBeVisible()
    await expect(respondent.getByText('אינו מהווה אישור של ועדת אתיקה', { exact: false })).toBeVisible()
    expect(await respondent.locator('body').innerText()).not.toContain('תודה על ההסכמה')
    if (testCase.refill) {
      // The next participant's decision starts from an empty form: no answer
      // of the previous person is offered as a default.
      await respondent.getByRole('button', { name: 'מילוי החלטה של משתתף נוסף', exact: true }).click()
      await expectBlankForm(respondent)
    }
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)
  const rows = stored.data.map(record => record.data)
  const agreed = rows.find(row => row[ids.participation] === agree)
  const declined = rows.find(row => row[ids.participation] === decline)
  expect(agreed).toBeTruthy()
  expect(declined).toBeTruthy()

  // Case one: taking part without being recorded and without being quoted is a
  // complete, stored answer - the three permissions really are independent.
  expect(agreed[ids.recording]).toBe(notesOnly)
  expect(agreed[ids.quotation]).toBe(noQuote)
  expect(agreed[ids.uses]).toEqual([internalOnly])
  expect(agreed[ids.participantRef]).toBe('P-07')
  // No contact address was given and none was needed.
  expect(agreed[ids.participantContact] ?? null).toBeNull()
  expect(agreed[ids.attachment] ?? null).toBeNull()

  // Case two: the refusal is stored as a full record, not as a missing one.
  expect(declined[ids.declineReason]).toBe(preferNotToSay)
  expect(declined[ids.recording]).toBe(notApplicable)
  expect(declined[ids.quotation]).toBe(notApplicable)
  expect(declined[ids.uses]).toEqual([notApplicable])
  expect(declined[ids.participant]).toBe('בדיקת משתתפת רותם')
  expect(declined[ids.date]).toContain('2026-09-23')
  expect(declined[ids.withdrawAck]).toBeTruthy()
  expect(declined[ids.serviceAck]).toBeTruthy()

  // Both rows carry the study and the version of the explanation that was on
  // screen, so a decision can be read back for what it actually covered.
  for (const row of [agreed, declined]) {
    expect(row[ids.study]).toBe(studyName)
    expect(row[ids.version]).toBe(studyVersion)
    expect(row[ids.researcher]).toBe('בדיקת חוקרת')
    expect(row[ids.researcherContact]).toBe('research@example.test')
    expect(row[ids.adultAck]).toBeTruthy()
  }

  // The platform adds its own submission metadata to every row on every form.
  // "status" there is the submission lifecycle ("completed"), not the
  // participant's decision, so it is separated out rather than read as an
  // answer - a refusal is a completed submission too.
  const platformKeys = ['status', 'created_at', 'id', 'submission_id']
  for (const row of [agreed, declined]) {
    expect(row.status).toBe('completed')
    const answerKeys = Object.keys(row)
      .filter(key => ![ids.adultAck, ids.withdrawAck, ids.serviceAck].includes(key) && !platformKeys.includes(key))
    expect(answerKeys.length).toBeGreaterThan(8)
    // Nothing stored is an approval, a granted-consent flag or a scheduled
    // interview: the row is the person's own decision and nothing else.
    expect(answerKeys.some(key => /approv|granted|scheduled|booking|verified|signature/.test(key))).toBe(false)
  }

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [agree, decline, notesOnly, noQuote, internalOnly, notApplicable, preferNotToSay, studyVersion]) {
    expect(csv).toContain(text)
  }
  // A reader of the export sees who agreed to what, and who declined.
  expect(csv).toContain('בדיקת משתתף אורי')
  expect(csv).toContain('בדיקת משתתפת רותם')
  await test.info().attach('user-research-consent-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains the research consent intent through the creation wizard and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`research-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת חוקרת מוצר')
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
  await expect(page.getByTestId('create-method-predefined')).toBeVisible()
  await page.getByTestId('wizard-continue').click()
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
