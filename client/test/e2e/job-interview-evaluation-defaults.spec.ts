import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'job-interview-evaluation-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  candidateReference: 'iv-candidate-reference',
  candidateName: 'iv-candidate-name',
  role: 'iv-role',
  round: 'iv-round',
  interviewDate: 'iv-interview-date',
  interviewer: 'iv-interviewer',
  interviewerRole: 'iv-interviewer-role',
  criterion1: 'iv-criterion-1',
  criterion1Evidence: 'iv-criterion-1-evidence',
  criterion2: 'iv-criterion-2',
  criterion2Evidence: 'iv-criterion-2-evidence',
  criterion3: 'iv-criterion-3',
  criterion3Evidence: 'iv-criterion-3-evidence',
  additionalCriterion: 'iv-additional-criterion',
  additionalRating: 'iv-additional-rating',
  additionalEvidence: 'iv-additional-evidence',
  workSampleReference: 'iv-work-sample-reference',
  followupQuestion: 'iv-followup-question',
  recommendation: 'iv-recommendation',
  recommendationReason: 'iv-recommendation-reason',
  concerns: 'iv-concerns',
  attachments: 'iv-attachments',
  signature: 'iv-signature',
  notes: 'iv-notes',
}
const notAssessed = 'לא נבדק בראיון הזה'
const weak = 'עדות חלשה: הדרישה לא הודגמה'
const partial = 'עדות חלקית: הודגמה בהקשר צר או בחלק מהדרישה'
const good = 'עדות טובה: הודגמה בבירור בדוגמה קונקרטית'
const roundProfessional = 'ראיון מקצועי'
const recPending = 'טרם גיבשתי המלצה'
const recReserved = 'להמשיך בהסתייגות שכתובה בנימוק'
const recContinue = 'להמשיך לשלב הבא'
const recNo = 'לא להמשיך בתהליך'
const submit = 'שמירת ההערכה'
const candidate = 'CAND-DEMO-77'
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
// so a multi-line evidence answer stays part of the row it belongs to.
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

// The date is a popover calendar, not a typed input. Re-clicking an already
// selected day clears it, so a trigger already showing the day is left alone.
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
  }).toPass({ timeout: 45_000 }).catch(async (error) => {
    await test.info().attach(`pickdate-${id}.png`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })
    throw new Error(`pickDate(${id}, day ${day}) failed at ${page.url()}, trigger "${await trigger.innerText().catch(() => '?')}"\n${error.message}`)
  })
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

type Scorecard = {
  candidateReference: string, role: string, round: string, interviewDay: number,
  interviewer: string, criterion1: string, criterion1Evidence: string,
  criterion2: string, criterion3: string, recommendation: string,
  recommendationReason: string, candidateName?: string, interviewerRole?: string,
  criterion2Evidence?: string, criterion3Evidence?: string,
  additionalCriterion?: string, additionalRating?: string,
  additionalEvidence?: string, workSampleReference?: string,
  followupQuestion?: string, concerns?: string, notes?: string,
}

async function fillScorecard(page: Page, card: Scorecard) {
  await ready(page)
  await page.locator(`input[id="${ids.candidateReference}"]`).fill(card.candidateReference)
  if (card.candidateName) await page.locator(`input[id="${ids.candidateName}"]`).fill(card.candidateName)
  await page.locator(`input[id="${ids.role}"]`).fill(card.role)
  await pickDate(page, ids.interviewDate, card.interviewDay)
  await page.locator(`input[id="${ids.interviewer}"]`).fill(card.interviewer)
  if (card.interviewerRole) await page.locator(`input[id="${ids.interviewerRole}"]`).fill(card.interviewerRole)
  await page.locator(`textarea[id="${ids.criterion1Evidence}"]`).fill(card.criterion1Evidence)
  if (card.criterion2Evidence) await page.locator(`textarea[id="${ids.criterion2Evidence}"]`).fill(card.criterion2Evidence)
  if (card.criterion3Evidence) await page.locator(`textarea[id="${ids.criterion3Evidence}"]`).fill(card.criterion3Evidence)
  if (card.additionalCriterion) await page.locator(`input[id="${ids.additionalCriterion}"]`).fill(card.additionalCriterion)
  if (card.additionalEvidence) await page.locator(`textarea[id="${ids.additionalEvidence}"]`).fill(card.additionalEvidence)
  if (card.workSampleReference) await page.locator(`input[id="${ids.workSampleReference}"]`).fill(card.workSampleReference)
  if (card.followupQuestion) await page.locator(`textarea[id="${ids.followupQuestion}"]`).fill(card.followupQuestion)
  await page.locator(`textarea[id="${ids.recommendationReason}"]`).fill(card.recommendationReason)
  if (card.concerns) await page.locator(`textarea[id="${ids.concerns}"]`).fill(card.concerns)
  if (card.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(card.notes)
  const selects: Array<[string, string]> = [
    [ids.round, card.round],
    [ids.criterion1, card.criterion1],
    [ids.criterion2, card.criterion2],
    [ids.criterion3, card.criterion3],
    [ids.recommendation, card.recommendation],
  ]
  if (card.additionalRating) selects.push([ids.additionalRating, card.additionalRating])
  for (const [id, value] of selects) await choose(page, id, value)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(24)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(24)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.candidateReference, ids.role, ids.round, ids.interviewDate, ids.interviewer,
    ids.criterion1, ids.criterion1Evidence, ids.criterion2, ids.criterion3,
    ids.recommendation, ids.recommendationReason,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criteria start in the copied schema: every rating carries an
  // anchored meaning, offers "not assessed" first, and no rating is a number.
  for (const id of [ids.criterion1, ids.criterion2, ids.criterion3, ids.additionalRating]) {
    const names = byId[id].select.options.map(option => option.name)
    expect(names).toEqual([notAssessed, weak, partial, good, 'עדות חזקה: הודגמה במשימה מורכבת ובאחריות מלאה'])
    for (const name of names) expect(name).not.toMatch(/^\s*\d/)
  }
  expect(byId[ids.recommendation].select.options.map(option => option.name)[0]).toBe(recPending)
  // Evidence is a required answer of its own; the recommendation is a separate
  // field with its own mandatory justification.
  expect(byId[ids.criterion1Evidence]).toMatchObject({ type: 'text', required: true, multi_lines: true })
  expect(byId[ids.recommendationReason]).toMatchObject({ type: 'text', required: true, multi_lines: true })
  // The candidate's name stays optional, so a panel can work by reference only.
  expect(byId[ids.candidateName]).toMatchObject({ type: 'text', required: false })
  expect(byId[ids.signature]).toMatchObject({ type: 'signature', required: false })
  expect(byId[ids.attachments]).toMatchObject({ type: 'files', required: false })
  // No copied form carries a protected-trait, personality or culture-fit field.
  expect(form.properties.filter(field =>
    /age|gender|marital|personality|culture|fit_score|score|rank/i.test(field.id),
  )).toHaveLength(0)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, two interviewers on one candidate and an unassessed criterion', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(11)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain(notAssessed)
  expect(html).toContain(good)
  expect(html).toContain('application/ld+json')
  // The public page never sells a computed score, an automatic ranking, an ATS
  // sync or a bias-free promise. (SSR escapes "/", so the asserted substrings
  // are slash-free on purpose.)
  expect(html).not.toContain('ציון סופי')
  expect(html).not.toContain('דירוג אוטומטי של מועמדים')
  expect(html).not.toContain('מנטרל הטיות')
  // The page states the denial itself, so the check is that no affirmative sync
  // claim appears next to it.
  expect(html).toContain('אין סנכרון למערכת גיוס')
  // The denial itself contains the words, so the affirmative form is matched
  // only where it is not preceded by a negation.
  expect(html).not.toMatch(/(?<!אינו\s)מסתנכרן עם מערכת גיוס/)
  expect(html).not.toContain('מתחבר למערכת גיוס')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/הערכת ראיון/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillScorecard(page, {
    candidateReference: candidate, role: 'אחראי תמיכה דוגמה',
    round: roundProfessional, interviewDay: 14, interviewer: 'מראיין דוגמה א',
    criterion1: good, criterion1Evidence: 'תיאר תקלה דוגמה שטיפל בה מקצה לקצה',
    criterion2: good, criterion3: partial,
    recommendation: recContinue, recommendationReason: 'עדות מקצועית ברורה בשתי דוגמאות',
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
    [ids.candidateReference]: candidate, [ids.role]: 'אחראי תמיכה דוגמה',
    [ids.round]: roundProfessional, [ids.interviewDate]: '2026-10-14',
    [ids.interviewer]: 'מראיין דוגמה א', [ids.criterion1]: good,
    [ids.criterion1Evidence]: 'תיאר תקלה דוגמה שטיפל בה מקצה לקצה',
    [ids.criterion2]: good, [ids.criterion3]: partial,
    [ids.recommendation]: recContinue,
    [ids.recommendationReason]: 'עדות מקצועית ברורה בשתי דוגמאות',
  }
  for (const [override, invalidId] of [
    [{ [ids.candidateReference]: undefined }, ids.candidateReference],
    [{ [ids.role]: undefined }, ids.role],
    [{ [ids.round]: undefined }, ids.round],
    [{ [ids.interviewDate]: undefined }, ids.interviewDate],
    // The record must say which interviewer wrote it; a merged panel record is
    // exactly what this template refuses to produce.
    [{ [ids.interviewer]: undefined }, ids.interviewer],
    [{ [ids.criterion1]: undefined }, ids.criterion1],
    // Evidence for the first criterion is mandatory even when the rating is
    // "not assessed", so an unassessed criterion still carries a written reason.
    [{ [ids.criterion1Evidence]: undefined }, ids.criterion1Evidence],
    [{ [ids.criterion2]: undefined }, ids.criterion2],
    [{ [ids.criterion3]: undefined }, ids.criterion3],
    [{ [ids.recommendation]: undefined }, ids.recommendation],
    // A recommendation without a reason is the thing this form exists to stop.
    [{ [ids.recommendationReason]: undefined }, ids.recommendationReason],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.criterion1]: 'iv-c1-good' }, ids.criterion1],
    [{ [ids.recommendation]: 'iv-rec-yes' }, ids.recommendation],
    [{ [ids.round]: 'iv-round-professional' }, ids.round],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    expect(errors).toHaveProperty(invalidId)
    // The deliberately optional fields never become collateral blockers: a
    // scorecard with no candidate name, no work sample and no extra criterion
    // is a complete record.
    for (const optional of [
      ids.candidateName, ids.interviewerRole, ids.criterion2Evidence,
      ids.criterion3Evidence, ids.additionalCriterion, ids.additionalRating,
      ids.additionalEvidence, ids.workSampleReference, ids.followupQuestion,
      ids.concerns, ids.attachments, ids.signature, ids.notes,
    ]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two synthetic cases, submitted from two viewports: two
  // interviewers recording different evidence for the same candidate and round,
  // the second of whom did not assess one criterion at all.
  const scorecards: Array<Scorecard & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      candidateReference: candidate, role: 'אחראי תמיכה דוגמה',
      round: roundProfessional, interviewDay: 14,
      interviewer: 'מראיין דוגמה א', interviewerRole: 'עמית מקצועי',
      criterion1: good,
      criterion1Evidence: 'תיאר תקלה דוגמה שטיפל בה מקצה לקצה, כולל מה בדק ומה החליט',
      criterion2: good, criterion2Evidence: 'הציג שני פתרונות חלופיים ובחר אחד עם נימוק',
      criterion3: partial, criterion3Evidence: 'תיאר עדכון ללקוח דוגמה, בלי דוגמה למחלוקת',
      workSampleReference: 'TASK-DEMO-12',
      recommendation: recContinue,
      recommendationReason: 'עדות מקצועית ברורה בשתי דוגמאות עצמאיות',
    },
    {
      viewport: { width: 1280, height: 900 },
      candidateReference: candidate, role: 'אחראי תמיכה דוגמה',
      round: roundProfessional, interviewDay: 14,
      interviewer: 'מראיין דוגמה ב', interviewerRole: 'מנהל מגייס',
      criterion1: partial,
      criterion1Evidence: 'הדוגמה שנשמעה הייתה בהקשר צר של מוצר אחד',
      criterion2: good, criterion2Evidence: 'פירק בעיה דוגמה לשלבים ובדק הנחות',
      // The unassessed criterion: the 30 minute slot never reached it, and the
      // written evidence says exactly that.
      criterion3: notAssessed,
      criterion3Evidence: 'לא הספקנו להגיע לנושא בראיון של 30 דקות',
      followupQuestion: 'לבדוק עבודה מול גורמים אחרים בשלב הבא',
      additionalCriterion: 'עבודה עם כלי דוגמה',
      additionalRating: notAssessed,
      concerns: 'פער בין רוחב הדוגמאות לבין היקף התפקיד',
      recommendation: recReserved,
      recommendationReason: 'להמשיך, בתנאי שהשלב הבא בודק את מה שלא נבדק כאן',
    },
  ]
  for (const [index, card] of scorecards.entries()) {
    const context = await browser.newContext({ viewport: card.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.candidateReference}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.candidateReference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.recommendationReason}"]`)).toHaveAttribute('aria-invalid', 'true')
      // The validation alert stays on screen and covers the middle of a narrow
      // viewport, including the calendar popover; a reload clears it and
      // returns the respondent to an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.candidateReference}"]`)).toHaveValue('')
    }
    await fillScorecard(respondent, card)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('job-interview-evaluation-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to imply a score,
    // a ranking, a hiring decision, an ATS sync or a message to the candidate.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('אינו מחשב ציון')
    await expect(success).toContainText('אינו סוכם דירוגים')
    await expect(success).toContainText('אינו מדרג מועמדים זה מול זה')
    await expect(success).toContainText('ואינו נספר כציון נמוך')
    await expect(success).toContainText('אין סנכרון למערכת גיוס')
    await expect(success).not.toContainText('התקבל לתפקיד')
    await expect(success).not.toContainText('ציון סופי')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  // Case one and case two are two independent records on the same candidate
  // reference and the same round, and neither overwrote the other.
  const first = stored.data.find(record => record.data[ids.interviewer] === 'מראיין דוגמה א')
  const second = stored.data.find(record => record.data[ids.interviewer] === 'מראיין דוגמה ב')
  expect(first).toBeTruthy()
  expect(second).toBeTruthy()
  expect(first.data[ids.candidateReference]).toBe(candidate)
  expect(second.data[ids.candidateReference]).toBe(candidate)
  expect(first.data[ids.round]).toBe(second.data[ids.round])
  // Different evidence for the same candidate is preserved as different, not
  // reconciled into one verdict.
  expect(first.data[ids.criterion1]).toBe(good)
  expect(second.data[ids.criterion1]).toBe(partial)
  expect(first.data[ids.criterion1Evidence]).not.toBe(second.data[ids.criterion1Evidence])
  expect(first.data[ids.recommendation]).toBe(recContinue)
  expect(second.data[ids.recommendation]).toBe(recReserved)

  // The unassessed criterion stays unassessed: it is not stored as the weakest
  // rating, not as a zero, not as a failure and not as a recommendation to stop.
  expect(second.data[ids.criterion3]).toBe(notAssessed)
  expect(second.data[ids.criterion3]).not.toBe(weak)
  expect(second.data[ids.criterion3]).not.toBe(partial)
  expect(String(second.data[ids.criterion3])).not.toMatch(/^\s*0\s*$/)
  expect(second.data[ids.recommendation]).not.toBe(recNo)
  expect(second.data[ids.criterion3Evidence]).toContain('לא הספקנו')
  expect(second.data[ids.followupQuestion]).toContain('בשלב הבא')
  expect(first.data[ids.criterion3]).toBe(partial)
  // Nothing the template stores is a computed score, a rank or a protected
  // trait. (The platform's own submission `status` key is not an answer.)
  const answered = Object.keys(second.data).filter(key => key.startsWith('iv-'))
  expect(answered.filter(key => /score|rank|total|average|age|gender|personality|culture/i.test(key))).toHaveLength(0)
  expect(answered).toContain(ids.criterion3)
  expect(answered).toContain(ids.recommendationReason)
  // Neither record carries a candidate name, because the panel worked by
  // reference only and the field is optional on purpose.
  expect(first.data[ids.candidateName] ?? null).toBeNull()
  expect(second.data[ids.candidateName] ?? null).toBeNull()
  expect(first.data[ids.signature] ?? null).toBeNull()

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of ['מראיין דוגמה א', 'מראיין דוגמה ב', candidate, notAssessed, good, partial]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const firstRow = rows.find(row => row.includes('מראיין דוגמה א'))
  const secondRow = rows.find(row => row.includes('מראיין דוגמה ב'))
  expect(firstRow).toBeTruthy()
  expect(secondRow).toBeTruthy()
  // The first interviewer's record never picks up the other interviewer's
  // unassessed criterion, reservations or follow-up question.
  expect(firstRow).toContain(good)
  expect(firstRow).toContain(recContinue)
  expect(firstRow).not.toContain(notAssessed)
  expect(firstRow).not.toContain(recReserved)
  expect(firstRow).not.toContain('לבדוק עבודה מול גורמים אחרים')
  // The unassessed criterion exports as "not assessed" and never as the weak
  // anchor, a zero or a rejection.
  expect(secondRow).toContain(notAssessed)
  expect(secondRow).toContain(recReserved)
  expect(secondRow).not.toContain(weak)
  expect(secondRow).not.toContain(recNo)
  expect(secondRow).not.toMatch(/,0,/)
  // No exported column claims a computed score, a rank or a protected trait.
  const header = rows[0]
  expect(header).not.toMatch(/ציון כולל|ציון סופי|דירוג מועמדים|ממוצע|גיל המועמד|מצב משפחתי|אישיות/)
  expect(header).toContain('המלצת')
  expect(header).toContain('נימוק ההמלצה')
  await test.info().attach('job-interview-evaluation-export.csv', { body: csv, contentType: 'text/csv' })
  // A third scorecard in which the first criterion itself was not assessed is
  // accepted, so a short screening interview is a first-class record.
  const early = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.interviewer]: 'מראיין דוגמה ג',
      [ids.criterion1]: notAssessed,
      [ids.criterion1Evidence]: 'שיחת סינון קצרה, הנושא לא נבחן',
      [ids.recommendation]: recPending,
      [ids.recommendationReason]: 'טרם יש עדות מספקת כדי להמליץ',
    },
  })
  expect(early.ok()).toBe(true)
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains interview evaluation intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`interview-eval-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מנהל גיוס')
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
