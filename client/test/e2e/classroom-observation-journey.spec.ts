import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'classroom-observation-feedback-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  lessonReference: 'co-lesson-reference',
  observerName: 'co-observer-name',
  observerRole: 'co-observer-role',
  observationDate: 'co-observation-date',
  subject: 'co-subject',
  gradeBand: 'co-grade-band',
  classReference: 'co-class-reference',
  lessonFocus: 'co-lesson-focus',
  interval: 'co-observation-interval',
  intervalNotes: 'co-interval-notes',
  evidenceClarity: 'co-evidence-clarity',
  ratingClarity: 'co-rating-clarity',
  evidenceEngagement: 'co-evidence-engagement',
  ratingEngagement: 'co-rating-engagement',
  evidenceChecking: 'co-evidence-checking',
  ratingChecking: 'co-rating-checking',
  strengths: 'co-strengths',
  discussionQuestions: 'co-discussion-questions',
  conversationStatus: 'co-conversation-status',
  proposedFollowup: 'co-proposed-followup',
  agreedFollowup: 'co-agreed-followup',
  followupOwner: 'co-followup-owner',
  reviewDate: 'co-review-date',
  teacherComment: 'co-teacher-comment',
  notes: 'co-notes',
}
const requiredIds = [
  ids.lessonReference, ids.observerName, ids.observerRole, ids.observationDate,
  ids.subject, ids.gradeBand, ids.lessonFocus, ids.interval, ids.ratingClarity,
  ids.ratingEngagement, ids.ratingChecking, ids.strengths, ids.discussionQuestions,
  ids.conversationStatus, ids.proposedFollowup,
]
const optionalIds = [
  ids.classReference, ids.intervalNotes, ids.evidenceClarity, ids.evidenceEngagement,
  ids.evidenceChecking, ids.agreedFollowup, ids.followupOwner, ids.reviewDate,
  ids.teacherComment, ids.notes,
]
const consistent = 'ניכר באופן עקבי'
const partial = 'ניכר חלקית'
const notEvident = 'לא ניכר בקטע שנצפה'
const notObserved = 'לא נצפה, לא היה חלק מהקטע שנצפה'
const conversationPending = 'טרם נקבעה'
const conversationHeld = 'התקיימה שיחת משוב'
const clarityEvidence = 'המורה כתב את מטרת השיעור על הלוח וחזר אליה פעמיים במהלך הקטע שנצפה'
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

type Observation = {
  lessonReference: string, observerName: string, observerRole: string, dateDay: number,
  subject: string, gradeBand: string, lessonFocus: string, interval: string,
  ratingClarity: string, ratingEngagement: string, ratingChecking: string,
  strengths: string, discussionQuestions: string, conversationStatus: string,
  proposedFollowup: string,
  classReference?: string, intervalNotes?: string, evidenceClarity?: string,
  evidenceEngagement?: string, evidenceChecking?: string, agreedFollowup?: string,
  followupOwner?: string, reviewDay?: number, teacherComment?: string, notes?: string,
}

async function fillObservation(page: Page, record: Observation) {
  await ready(page)
  await page.locator(`input[id="${ids.lessonReference}"]`).fill(record.lessonReference)
  await page.locator(`input[id="${ids.observerName}"]`).fill(record.observerName)
  await choose(page, ids.observerRole, record.observerRole)
  await pickDate(page, ids.observationDate, record.dateDay)
  await page.locator(`input[id="${ids.subject}"]`).fill(record.subject)
  await choose(page, ids.gradeBand, record.gradeBand)
  if (record.classReference) await page.locator(`input[id="${ids.classReference}"]`).fill(record.classReference)
  await page.locator(`input[id="${ids.lessonFocus}"]`).fill(record.lessonFocus)
  await choose(page, ids.interval, record.interval)
  if (record.intervalNotes) await page.locator(`input[id="${ids.intervalNotes}"]`).fill(record.intervalNotes)
  if (record.evidenceClarity) await page.locator(`input[id="${ids.evidenceClarity}"]`).fill(record.evidenceClarity)
  await choose(page, ids.ratingClarity, record.ratingClarity)
  if (record.evidenceEngagement) await page.locator(`input[id="${ids.evidenceEngagement}"]`).fill(record.evidenceEngagement)
  await choose(page, ids.ratingEngagement, record.ratingEngagement)
  if (record.evidenceChecking) await page.locator(`input[id="${ids.evidenceChecking}"]`).fill(record.evidenceChecking)
  await choose(page, ids.ratingChecking, record.ratingChecking)
  await page.locator(`input[id="${ids.strengths}"]`).fill(record.strengths)
  await page.locator(`input[id="${ids.discussionQuestions}"]`).fill(record.discussionQuestions)
  await choose(page, ids.conversationStatus, record.conversationStatus)
  await page.locator(`input[id="${ids.proposedFollowup}"]`).fill(record.proposedFollowup)
  if (record.agreedFollowup) await page.locator(`input[id="${ids.agreedFollowup}"]`).fill(record.agreedFollowup)
  if (record.followupOwner) await choose(page, ids.followupOwner, record.followupOwner)
  if (record.reviewDay) await pickDate(page, ids.reviewDate, record.reviewDay)
  if (record.teacherComment) await page.locator(`input[id="${ids.teacherComment}"]`).fill(record.teacherComment)
  if (record.notes) await page.locator(`input[id="${ids.notes}"]`).fill(record.notes)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(26)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(26)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual(requiredIds)
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion lives here: judgment is required, evidence is a separate
  // optional field, and every scale keeps "not observed" apart from "not evident".
  for (const criterion of ['clarity', 'engagement', 'checking']) {
    expect(byId[`co-evidence-${criterion}`]).toMatchObject({ type: 'text', required: false })
    expect(byId[`co-rating-${criterion}`]).toMatchObject({ type: 'select', required: true })
    expect(byId[`co-rating-${criterion}`].select.options.map(option => option.name))
      .toEqual([consistent, partial, notEvident, notObserved])
  }
  expect(byId[ids.proposedFollowup].required).toBe(true)
  expect(byId[ids.agreedFollowup].required ?? false).toBe(false)
  for (const field of form.properties) {
    expect(field.prefill ?? null).toBeNull()
    expect(field.prefill_today ?? false).toBe(false)
  }
  expect(form.properties.some(field => field.type === 'files')).toBe(false)
  expect(form.properties.some(field => field.type === 'signature')).toBe(false)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, an unobserved criterion and a conversation that changes the follow-up', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(15)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('היעדר מידע')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/טופס תצפית בשיעור/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /אינו דירוג מורים ואינו הערכה רשמית/)

  await fillObservation(page, {
    lessonReference: 'בדיקת תצוגה מקדימה', observerName: 'בדיקת צופה',
    observerRole: 'רכז מקצוע או שכבה', dateDay: 10, subject: 'מתמטיקה',
    gradeBand: 'חטיבת ביניים, כיתות ז-ט', lessonFocus: 'פתרון משוואות עם נעלם אחד',
    interval: 'הפתיחה בלבד', ratingClarity: consistent, ratingEngagement: partial,
    ratingChecking: notObserved, strengths: 'המטרה נכתבה על הלוח וחזרה בסיכום הקטע',
    discussionQuestions: 'כיצד בחרת את סדר הדוגמאות?',
    conversationStatus: conversationPending, proposedFollowup: 'התנסות בשאלות מכוונות',
  })
  await page.getByRole('button', { name: 'שמירת התצפית', exact: true }).click()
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
    [ids.lessonReference]: 'MATH-7-DEMO', [ids.observerName]: 'בדיקת רכזת',
    [ids.observerRole]: 'רכז מקצוע או שכבה', [ids.observationDate]: '2026-09-10',
    [ids.subject]: 'מתמטיקה', [ids.gradeBand]: 'חטיבת ביניים, כיתות ז-ט',
    [ids.lessonFocus]: 'פתרון משוואות עם נעלם אחד', [ids.interval]: 'הפתיחה בלבד',
    [ids.ratingClarity]: consistent, [ids.ratingEngagement]: partial,
    [ids.ratingChecking]: notObserved, [ids.strengths]: 'המטרה נכתבה וחזרה',
    [ids.discussionQuestions]: 'כיצד בחרת את סדר הדוגמאות?',
    [ids.conversationStatus]: conversationPending,
    [ids.proposedFollowup]: 'התנסות בשאלות מכוונות',
  }
  for (const [override, invalidId] of [
    [{ [ids.lessonReference]: undefined }, ids.lessonReference],
    [{ [ids.interval]: undefined }, ids.interval],
    // A judgment may not be silently skipped; "not observed" is an explicit
    // answer and an empty rating is not the same thing.
    [{ [ids.ratingClarity]: undefined }, ids.ratingClarity],
    [{ [ids.ratingChecking]: undefined }, ids.ratingChecking],
    [{ [ids.conversationStatus]: undefined }, ids.conversationStatus],
    [{ [ids.proposedFollowup]: undefined }, ids.proposedFollowup],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than quietly stored as a new value.
    [{ [ids.ratingChecking]: 'co-checking-not-observed' }, ids.ratingChecking],
    [{ [ids.gradeBand]: 'co-grade-middle' }, ids.gradeBand],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = Object.keys((await response.json()).errors)
    expect(errors).toContain(invalidId)
    // Evidence, agreed follow-up and the review date are genuinely optional and
    // must never be the reason a record is rejected.
    for (const optional of optionalIds) expect(errors).not.toContain(optional)
  }

  // The ticket's two synthetic cases: an observation where one criterion was
  // never observed, and a later record where the coaching conversation changed
  // the follow-up while the original observation stays exactly as filed.
  const records: Array<Observation & { viewport: { width: number, height: number }, keyboard: boolean }> = [
    {
      viewport: { width: 1280, height: 900 }, keyboard: false,
      lessonReference: 'MATH-7-DEMO', observerName: 'בדיקת רכזת', observerRole: 'רכז מקצוע או שכבה',
      dateDay: 10, subject: 'מתמטיקה', gradeBand: 'חטיבת ביניים, כיתות ז-ט',
      classReference: 'ז3', lessonFocus: 'פתרון משוואות עם נעלם אחד',
      interval: 'הפתיחה בלבד', intervalNotes: '20 הדקות הראשונות',
      evidenceClarity: clarityEvidence, ratingClarity: consistent,
      evidenceEngagement: 'שמונה תלמידים ענו בעל פה, השאר עבדו במחברת', ratingEngagement: partial,
      evidenceChecking: 'הקטע שנצפה הסתיים לפני שלב התרגול, ולכן לא היה שלב בדיקת הבנה',
      ratingChecking: notObserved,
      strengths: 'המטרה נכתבה על הלוח וחזרה בסיכום הקטע שנצפה',
      discussionQuestions: 'כיצד בחרת את סדר הדוגמאות, ומה תכננת לשלב התרגול?',
      conversationStatus: conversationPending,
      proposedFollowup: 'התנסות בשאלות מכוונות בשלב הפתיחה',
      notes: 'תצפית בדיונית לצורכי בדיקה',
    },
    {
      viewport: { width: 390, height: 844 }, keyboard: true,
      lessonReference: 'MATH-7-DEMO-2', observerName: 'בדיקת רכזת', observerRole: 'רכז מקצוע או שכבה',
      dateDay: 10, subject: 'מתמטיקה', gradeBand: 'חטיבת ביניים, כיתות ז-ט',
      classReference: 'ז3', lessonFocus: 'פתרון משוואות עם נעלם אחד',
      interval: 'הפתיחה בלבד', intervalNotes: '20 הדקות הראשונות',
      evidenceClarity: clarityEvidence, ratingClarity: consistent,
      evidenceEngagement: 'שמונה תלמידים ענו בעל פה, השאר עבדו במחברת', ratingEngagement: partial,
      evidenceChecking: 'הקטע שנצפה הסתיים לפני שלב התרגול, ולכן לא היה שלב בדיקת הבנה',
      ratingChecking: notObserved,
      strengths: 'המטרה נכתבה על הלוח וחזרה בסיכום הקטע שנצפה',
      discussionQuestions: 'כיצד בחרת את סדר הדוגמאות, ומה תכננת לשלב התרגול?',
      conversationStatus: conversationHeld,
      proposedFollowup: 'התנסות בשאלות מכוונות בשלב הפתיחה',
      agreedFollowup: 'התמקדות במעברים בין פעילויות, לפי בקשת המורה',
      followupOwner: 'שניהם יחד', reviewDay: 24,
      teacherComment: 'כבר מתנסה בשאלות מכוונות, מבקש להתמקד במעברים',
    },
  ]
  for (const [index, record] of records.entries()) {
    const context = await browser.newContext({ viewport: record.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.lessonReference}"]`)).toHaveValue('')
    await expect(respondent.locator(`input[id="${ids.agreedFollowup}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: 'שמירת התצפית', exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.lessonReference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.strengths}"]`)).toHaveAttribute('aria-invalid', 'true')
      // Evidence is optional, so it must not be flagged alongside the required fields.
      await expect(respondent.locator(`input[id="${ids.evidenceChecking}"]`)).not.toHaveAttribute('aria-invalid', 'true')
    }
    await fillObservation(respondent, record)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await test.info().attach(index ? 'classroom-observation-mobile-rtl.png' : 'classroom-observation-desktop-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    const submit = respondent.getByRole('button', { name: 'שמירת התצפית', exact: true })
    if (record.keyboard) {
      await submit.focus()
      await respondent.keyboard.press('Enter')
    } else {
      await submit.click()
    }
    expect((await submitted).ok()).toBe(true)
    // The success screen has to deny the score and the authority a reader would assume.
    await expect(respondent.getByText('לא חושב ציון, לא נוצר דירוג', { exact: false })).toBeVisible()
    await expect(respondent.getByText('אינה הערכה רשמית', { exact: false })).toBeVisible()
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)
  const rows = stored.data.map(record => record.data)
  const observation = rows.find(row => row[ids.lessonReference] === 'MATH-7-DEMO')
  const afterTalk = rows.find(row => row[ids.lessonReference] === 'MATH-7-DEMO-2')

  // Case one: one criterion was never observed, and that is stored as its own
  // answer - not as a low rating and not as a blank.
  expect(observation[ids.ratingChecking]).toBe(notObserved)
  expect(observation[ids.ratingChecking]).not.toBe(notEvident)
  expect(observation[ids.ratingClarity]).toBe(consistent)
  expect(observation[ids.evidenceChecking]).toContain('הסתיים לפני שלב התרגול')
  expect(observation[ids.conversationStatus]).toBe(conversationPending)
  // No conversation yet, so nothing was agreed - and the observer's proposal
  // was not copied into the agreed field on anyone's behalf.
  expect(observation[ids.agreedFollowup] ?? null).toBeNull()
  expect(observation[ids.followupOwner] ?? null).toBeNull()
  expect(observation[ids.reviewDate] ?? null).toBeNull()

  // Case two: the conversation changed the follow-up. The agreed value differs
  // from the proposal, while the evidence recorded during the lesson is
  // identical to the original observation.
  expect(afterTalk[ids.conversationStatus]).toBe(conversationHeld)
  expect(afterTalk[ids.agreedFollowup]).toBe('התמקדות במעברים בין פעילויות, לפי בקשת המורה')
  expect(afterTalk[ids.agreedFollowup]).not.toBe(afterTalk[ids.proposedFollowup])
  expect(afterTalk[ids.proposedFollowup]).toBe(observation[ids.proposedFollowup])
  expect(afterTalk[ids.evidenceClarity]).toBe(observation[ids.evidenceClarity])
  expect(afterTalk[ids.evidenceChecking]).toBe(observation[ids.evidenceChecking])
  expect(afterTalk[ids.ratingChecking]).toBe(observation[ids.ratingChecking])
  expect(afterTalk[ids.teacherComment]).toContain('מבקש להתמקד במעברים')
  // Neither record carries a student identity field, because none exists.
  for (const row of [observation, afterTalk]) {
    expect(Object.keys(row).some(key => key.includes('student'))).toBe(false)
  }

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of ['MATH-7-DEMO', 'התמקדות במעברים בין פעילויות, לפי בקשת המורה', clarityEvidence]) {
    expect(csv).toContain(text)
  }
  // Both records carry the unobserved criterion, so a reader of the export can
  // see it was never watched rather than judged poorly.
  expect(csv.split(notObserved)).toHaveLength(3)
  expect(csv).not.toContain(notEvident)
  await test.info().attach('classroom-observation-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains the observation intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`observer-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מלווה פדגוגי')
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
