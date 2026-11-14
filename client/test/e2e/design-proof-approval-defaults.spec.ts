import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'design-proof-approval-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'dp-intro',
  project: 'dp-project',
  proofName: 'dp-proof-name',
  version: 'dp-version',
  proofDate: 'dp-proof-date',
  artifactReference: 'dp-artifact-reference',
  artifactChannel: 'dp-artifact-channel',
  artifactNote: 'dp-artifact-note',
  deliverables: 'dp-deliverables',
  reviewerName: 'dp-reviewer-name',
  reviewerEmail: 'dp-reviewer-email',
  reviewerRole: 'dp-reviewer-role',
  reviewerAuthority: 'dp-reviewer-authority',
  decision: 'dp-decision',
  decisionNote: 'dp-decision-note',
  elements: 'dp-elements',
  corrections: 'dp-corrections',
  factualCheck: 'dp-factual-check',
  approvalScope: 'dp-approval-scope',
  scopeNote: 'dp-scope-note',
  supersedes: 'dp-supersedes',
  previousVersion: 'dp-previous-version',
  targetDate: 'dp-target-date',
  ack: 'dp-ack',
  recordNote: 'dp-record-note',
}
const channelEmail = 'קובץ PDF שנשלח במייל'
const channelMutableLink = 'קישור לתיקייה או לכלי שיתוף — התוכן עלול להשתנות'
const deliverableAd = 'מודעה או פוסטר'
const deliverablePrint = 'חוברת, קטלוג או עמוד מודפס'
const authorityFull = 'אני מוסמך לאשר בשם הלקוח'
const authorityOpinionOnly = 'אני מעביר חוות דעת בלבד, ההחלטה אצל אדם אחר'
const decisionApproved = 'מאושר כפי שהוא'
const decisionChanges = 'נדרשים שינויים, יש להפיק גרסה חדשה'
const decisionRejected = 'נדחה, יש לחזור לשלב הרעיון'
const elementText = 'טקסט וניסוח'
const elementBleed = 'מידות, שוליים וחיתוך'
const factualChecked = 'נבדקו על ידי והם תקינים'
const factualNotChecked = 'לא נבדקו על ידי'
const scopeReviewOnly = 'עדיין לא לשימוש, בדיקה בלבד'
const scopeDigital = 'פרסום דיגיטלי'
const scopePrint = 'הדפסה בבית דפוס'
const supersedesFirst = 'גרסה ראשונה לפריט הזה'
const supersedesRepeat = 'גרסה חוזרת, מחליפה גרסה קודמת'
const submit = 'שמירת ההחלטה על הגרסה הזו'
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
// so a multi-line correction note stays part of its own row.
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

// The proof date is a popover calendar, not a typed input.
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

type Review = {
  project: string, proofName: string, version: string, proofDay: number,
  artifactReference: string, artifactChannel: string, deliverables: string[],
  reviewerName: string, reviewerEmail: string, reviewerRole: string,
  reviewerAuthority: string, decision: string, factualCheck: string,
  approvalScope: string[], supersedes: string,
  elements?: string[], corrections?: string, scopeNote?: string,
  previousVersion?: string,
}

async function fillReview(page: Page, record: Review) {
  await ready(page)
  await page.locator(`input[id="${ids.project}"]`).fill(record.project)
  await page.locator(`input[id="${ids.proofName}"]`).fill(record.proofName)
  await page.locator(`input[id="${ids.version}"]`).fill(record.version)
  await page.locator(`input[id="${ids.artifactReference}"]`).fill(record.artifactReference)
  await page.locator(`input[id="${ids.reviewerName}"]`).fill(record.reviewerName)
  await page.locator(`input[id="${ids.reviewerEmail}"]`).fill(record.reviewerEmail)
  await page.locator(`input[id="${ids.reviewerRole}"]`).fill(record.reviewerRole)
  if (record.corrections) await page.locator(`textarea[id="${ids.corrections}"]`).fill(record.corrections)
  if (record.scopeNote) await page.locator(`textarea[id="${ids.scopeNote}"]`).fill(record.scopeNote)
  if (record.previousVersion) await page.locator(`input[id="${ids.previousVersion}"]`).fill(record.previousVersion)
  await chooseMany(page, ids.deliverables, record.deliverables)
  await chooseMany(page, ids.approvalScope, record.approvalScope)
  if (record.elements) await chooseMany(page, ids.elements, record.elements)
  await choose(page, ids.artifactChannel, record.artifactChannel)
  await choose(page, ids.reviewerAuthority, record.reviewerAuthority)
  await choose(page, ids.decision, record.decision)
  await choose(page, ids.factualCheck, record.factualCheck)
  await choose(page, ids.supersedes, record.supersedes)
  await pickDate(page, ids.proofDate, record.proofDay)
  await page.locator(`input[type="checkbox"][id="${ids.ack}"]`).check()
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(25)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(25)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.project, ids.proofName, ids.version, ids.proofDate,
    ids.artifactReference, ids.artifactChannel, ids.deliverables,
    ids.reviewerName, ids.reviewerEmail, ids.reviewerRole,
    ids.reviewerAuthority, ids.decision, ids.factualCheck,
    ids.approvalScope, ids.supersedes, ids.ack,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The four decisions survive the publish path as four distinct stored
  // options, so a non-approval can never be collapsed into the approved one.
  expect(byId[ids.decision].select.options.map(option => option.name)).toEqual([
    decisionApproved,
    'מאושר בכפוף לתיקונים הקטנים המפורטים כאן',
    decisionChanges,
    decisionRejected,
  ])
  // Nothing derives, scores or recomputes the decision from another answer.
  for (const field of form.properties) {
    expect(field.formula).toBeUndefined()
    expect(field.score).toBeUndefined()
  }
  expect(form.properties.filter(field => field.type === 'computed')).toHaveLength(0)
  // Admitting the delivery was a mutable link, and that the facts were not
  // checked, are both first-class published options.
  expect(byId[ids.artifactChannel].select.options.map(option => option.name)).toContain(channelMutableLink)
  expect(byId[ids.factualCheck].select.options.map(option => option.name)).toContain(factualNotChecked)
  expect(byId[ids.reviewerAuthority].select.options.map(option => option.name)).toContain(authorityOpinionOnly)
  // Scope of use is its own required field, and "not for use yet" leads it.
  expect(byId[ids.approvalScope]).toMatchObject({ type: 'multi_select', required: true })
  expect(byId[ids.approvalScope].multi_select.options.map(option => option.name)[0]).toBe(scopeReviewOnly)
  expect(byId[ids.supersedes].select.options.map(option => option.name)).toEqual([supersedesFirst, supersedesRepeat])
  expect(byId[ids.ack]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.ack].value).toBeUndefined()
  expect(byId[ids.corrections]).toMatchObject({ type: 'text', required: false, multi_lines: true })
  expect(byId[ids.intro].content).toContain('אינו מקפיא קישור')
  expect(byId[ids.artifactNote].content).toContain('<strong>קישור לתיקייה משותפת אינו אסמכתה קבועה.</strong>')
  expect(byId[ids.decisionNote].content).toContain('<strong>בקשת שינויים אינה אישור, ודחייה אינה אישור.</strong>')
  // No upload, signature or payment field reaches the published form: the free
  // plan has file_upload disabled, and the copy says so rather than implying it.
  expect(form.properties.filter(field => ['files', 'file', 'signature', 'payment'].includes(field.type))).toHaveLength(0)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, an approved first version reviewed on a phone and a changes-requested second version on desktop, both stored and exported without either decision leaking into the other', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(16)

  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain(channelMutableLink)
  expect(html).toContain(authorityOpinionOnly)
  expect(html).toContain('application/ld+json')
  // The public page never sells a frozen file, a version diff, a legal document
  // or a release to production. Each denial is stated in words, so it is
  // asserted positively and a lookbehind bans only the affirmative claim.
  expect(html).toContain('אינו שומר עותק של הסקיצה ואינו הופך קישור לקבוע')
  expect(html).toContain('אין השוואת גרסאות אוטומטית')
  expect(html).toContain('אינו משחרר דבר לייצור')
  expect(html).toMatch(/אין בשליחה חתימה ואין התחייבות משפטית/)
  expect(html).not.toMatch(/(?<!אינו יוצר |אינו |אינה |אין |ללא |לא )מסמך משפטי/)
  // "Does the form freeze the file?" is a question the page answers with "no",
  // so the ban targets the affirmative claim rather than the heading.
  expect(html).toContain('האם הטופס מקפיא את הקובץ')
  expect(html).not.toMatch(/(?<!אינו |אינה |אין |ללא |האם הטופס )מקפיא את הקובץ/)
  expect(html).not.toContain('שחרור אוטומטי לדפוס')
  expect(html).not.toContain('השוואה אוטומטית בין גרסאות')

  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/סקיצה/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillReview(page, {
    project: 'קמפיין פתיחת סניף — חברת דוגמה',
    proofName: 'מודעת עמוד שלם למגזין', version: 'גרסה 1', proofDay: 12,
    artifactReference: 'dugma-ad-v1-2026-10-12.pdf', artifactChannel: channelEmail,
    deliverables: [deliverableAd], reviewerName: 'מיכל דוגמה',
    reviewerEmail: 'michal@example.test', reviewerRole: 'מנהלת שיווק',
    reviewerAuthority: authorityFull, decision: decisionApproved,
    factualCheck: factualChecked, approvalScope: [scopeDigital],
    supersedes: supersedesFirst,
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
    [ids.project]: 'קמפיין פתיחת סניף — חברת דוגמה',
    [ids.proofName]: 'מודעת עמוד שלם למגזין', [ids.version]: 'גרסה 1',
    [ids.proofDate]: '2026-10-12',
    [ids.artifactReference]: 'dugma-ad-v1-2026-10-12.pdf',
    [ids.artifactChannel]: channelEmail, [ids.deliverables]: [deliverableAd],
    [ids.reviewerName]: 'מיכל דוגמה', [ids.reviewerEmail]: 'michal@example.test',
    [ids.reviewerRole]: 'מנהלת שיווק', [ids.reviewerAuthority]: authorityFull,
    [ids.decision]: decisionApproved, [ids.factualCheck]: factualChecked,
    [ids.approvalScope]: [scopeDigital], [ids.supersedes]: supersedesFirst,
    [ids.ack]: true,
  }
  for (const [override, invalidId] of [
    [{ [ids.project]: undefined }, ids.project],
    [{ [ids.proofName]: undefined }, ids.proofName],
    // A decision without a version identifier is the whole failure mode this
    // template exists to prevent, so the version can never be omitted.
    [{ [ids.version]: undefined }, ids.version],
    [{ [ids.proofDate]: undefined }, ids.proofDate],
    [{ [ids.artifactReference]: undefined }, ids.artifactReference],
    [{ [ids.artifactChannel]: undefined }, ids.artifactChannel],
    [{ [ids.deliverables]: undefined }, ids.deliverables],
    [{ [ids.reviewerName]: undefined }, ids.reviewerName],
    [{ [ids.reviewerEmail]: undefined }, ids.reviewerEmail],
    [{ [ids.reviewerRole]: undefined }, ids.reviewerRole],
    [{ [ids.reviewerAuthority]: undefined }, ids.reviewerAuthority],
    [{ [ids.decision]: undefined }, ids.decision],
    [{ [ids.factualCheck]: undefined }, ids.factualCheck],
    // Scope of use is never inferred from the decision.
    [{ [ids.approvalScope]: undefined }, ids.approvalScope],
    [{ [ids.supersedes]: undefined }, ids.supersedes],
    [{ [ids.ack]: undefined }, ids.ack],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new answer.
    [{ [ids.decision]: 'dp-decision-1' }, ids.decision],
    [{ [ids.artifactChannel]: 'dp-artifact-channel-3' }, ids.artifactChannel],
    [{ [ids.approvalScope]: ['dp-approval-scope-4'] }, ids.approvalScope],
    // A decision outside the four defined ones is refused, not stored as a new
    // fifth decision that no screen knows how to read.
    [{ [ids.decision]: 'מאושר חלקית בעל פה' }, ids.decision],
    [{ [ids.factualCheck]: 'לא רלוונטי' }, ids.factualCheck],
    [{ [ids.reviewerEmail]: 'michal-at-example' }, ids.reviewerEmail],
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
    // The explanation fields never become collateral blockers: an approval with
    // nothing to correct is a complete record.
    for (const optional of [
      ids.elements, ids.corrections, ids.scopeNote,
      ids.previousVersion, ids.targetDate,
    ]) expect(failed).not.toContain(optional)
  }

  const reviews = [
    {
      viewport: { width: 390, height: 844 },
      // Version one: approved as-is, digital publication only, reviewed on a
      // phone by the person who is authorised to decide.
      project: 'קמפיין פתיחת סניף — חברת דוגמה',
      proofName: 'מודעת עמוד שלם למגזין', version: 'גרסה 1', proofDay: 12,
      artifactReference: 'dugma-ad-v1-2026-10-12.pdf',
      artifactChannel: channelEmail, deliverables: [deliverableAd],
      reviewerName: 'מיכל דוגמה', reviewerEmail: 'michal@example.test',
      reviewerRole: 'מנהלת שיווק', reviewerAuthority: authorityFull,
      decision: decisionApproved, factualCheck: factualChecked,
      approvalScope: [scopeDigital], scopeNote: 'מאושר לגרסת המגזין בלבד, לא לשילוט חוץ',
      supersedes: supersedesFirst,
    },
    {
      viewport: { width: 1280, height: 900 },
      // Version two: a new record for a new version, delivered through a
      // mutable shared link, requesting changes. It must not inherit anything
      // from the approval above.
      project: 'קמפיין פתיחת סניף — חברת דוגמה',
      proofName: 'מודעת עמוד שלם למגזין', version: 'גרסה 2', proofDay: 19,
      artifactReference: 'תיקייה משותפת, קובץ dugma-ad-v2', artifactChannel: channelMutableLink,
      deliverables: [deliverableAd, deliverablePrint],
      reviewerName: 'מיכל דוגמה', reviewerEmail: 'michal@example.test',
      reviewerRole: 'מנהלת שיווק', reviewerAuthority: authorityFull,
      decision: decisionChanges, elements: [elementText, elementBleed],
      corrections: 'בכותרת להחליף "מבצע" ב"הטבת פתיחה", ולהגדיל את הטלפון בתחתית',
      factualCheck: factualNotChecked, approvalScope: [scopeReviewOnly],
      supersedes: supersedesRepeat, previousVersion: 'גרסה 1',
    },
  ]
  for (const [index, record] of reviews.entries()) {
    const context = await browser.newContext({ viewport: record.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // The mutable-link warning and the "changes requested is not an approval"
    // notice are both on screen before anything is typed, on the phone too.
    await expect(respondent.locator('.open-complete-form')).toContainText('קישור לתיקייה משותפת אינו אסמכתה קבועה')
    await expect(respondent.locator('.open-complete-form')).toContainText('בקשת שינויים אינה אישור, ודחייה אינה אישור')
    // Version two starts from a blank record: nothing from version one is
    // pre-filled, including the decision.
    await expect(respondent.locator(`input[id="${ids.version}"]`)).toHaveValue('')
    await expect(respondent.locator(`input[type="checkbox"][id="${ids.ack}"]`)).not.toBeChecked()
    const corrections = respondent.locator(`textarea[id="${ids.corrections}"]`)
    await expect(corrections).toHaveValue('')
    await expect(corrections).toBeEditable()
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.version}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.artifactReference}"]`)).toHaveAttribute('aria-invalid', 'true')
      // A reload clears the alert and returns an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.version}"]`)).toHaveValue('')
    }
    await fillReview(respondent, record)
    if (record.corrections) await expect(corrections).toHaveValue(record.corrections)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('design-proof-approval-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen says what was recorded and refuses to claim a release,
    // a frozen file or a legal document.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('נשמרה החלטה אחת על גרסה אחת')
    await expect(success).toContainText('אינה מוצגת כאישור')
    await expect(success).toContainText('לגרסה הבאה מלאו רשומה חדשה')
    await expect(success).not.toContainText('הגרסה שוחררה להדפסה')
    await expect(success).not.toContainText('הקובץ נשמר במערכת')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  const first = stored.data.find(record => record.data[ids.version] === 'גרסה 1')
  const second = stored.data.find(record => record.data[ids.version] === 'גרסה 2')
  expect(first).toBeTruthy()
  expect(second).toBeTruthy()

  // Case one: version one is approved, for digital publication only, with the
  // scope caveat the reviewer wrote preserved next to it.
  expect(first.data[ids.decision]).toBe(decisionApproved)
  expect(first.data[ids.artifactChannel]).toBe(channelEmail)
  expect(first.data[ids.artifactReference]).toBe('dugma-ad-v1-2026-10-12.pdf')
  expect(first.data[ids.approvalScope]).toEqual([scopeDigital])
  expect(first.data[ids.approvalScope]).not.toContain(scopePrint)
  expect(first.data[ids.scopeNote]).toContain('לא לשילוט חוץ')
  expect(first.data[ids.factualCheck]).toBe(factualChecked)
  expect(first.data[ids.supersedes]).toBe(supersedesFirst)
  expect(first.data[ids.ack]).toBeTruthy()
  // Nothing about version one was written by the later version two record.
  expect(first.data[ids.previousVersion] ?? null).toBeNull()
  expect(first.data[ids.corrections] ?? null).toBeNull()
  expect(first.data[ids.elements] ?? null).toBeNull()

  // Case two: version two requests changes. The earlier approval does not
  // follow the artwork forward, and the record says so in every field.
  expect(second.data[ids.decision]).toBe(decisionChanges)
  expect(second.data[ids.decision]).not.toBe(decisionApproved)
  expect(second.data[ids.approvalScope]).toEqual([scopeReviewOnly])
  expect(second.data[ids.approvalScope]).not.toContain(scopeDigital)
  // The mutable delivery channel is stored as stated rather than smoothed over.
  expect(second.data[ids.artifactChannel]).toBe(channelMutableLink)
  expect(second.data[ids.artifactReference]).toContain('dugma-ad-v2')
  expect(second.data[ids.factualCheck]).toBe(factualNotChecked)
  expect(second.data[ids.elements]).toEqual([elementText, elementBleed])
  expect(second.data[ids.corrections]).toContain('הטבת פתיחה')
  expect(second.data[ids.supersedes]).toBe(supersedesRepeat)
  expect(second.data[ids.previousVersion]).toBe('גרסה 1')
  expect(second.data[ids.scopeNote] ?? null).toBeNull()
  // Neither record carries a status, a score, a signature or a stored file.
  for (const record of [first, second]) {
    const answered = Object.keys(record.data).filter(key => key.startsWith('dp-'))
    expect(answered.filter(key => /score|rating|signature|attachment|released|printed/i.test(key))).toHaveLength(0)
    expect(record.data[ids.project]).toBeTruthy()
  }

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [decisionApproved, decisionChanges, channelMutableLink, factualNotChecked, scopeReviewOnly]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const firstRow = rows.find(row => row.includes('גרסה 1') && row.includes(decisionApproved))
  const secondRow = rows.find(row => row.includes(decisionChanges))
  expect(firstRow).toBeTruthy()
  expect(secondRow).toBeTruthy()
  // The spreadsheet a print shop or an account manager reads must not show the
  // approval on the row of the version that was sent back for changes.
  expect(secondRow).not.toContain(decisionApproved)
  expect(secondRow).not.toContain(scopeDigital)
  expect(secondRow).not.toContain('לא לשילוט חוץ')
  expect(secondRow).toContain('גרסה 2')
  expect(secondRow).toContain(channelMutableLink)
  expect(firstRow).not.toContain(decisionChanges)
  expect(firstRow).not.toContain('הטבת פתיחה')
  expect(firstRow).not.toContain(elementBleed)
  const header = rows[0]
  expect(header).toContain('ההחלטה על הגרסה הזו')
  expect(header).toContain('מזהה הגרסה')
  expect(header).toContain('למה מותר להשתמש בגרסה הזו')
  expect(header).toContain('איך הגרסה הגיעה לבודק')
  expect(header).toContain('בדיקת הפרטים העובדתיים')
  // No exported column claims a signature, a stored file or a release.
  expect(header).not.toMatch(/חתימה|קובץ מצורף|שוחרר|הודפס|ניקוד/)
  await test.info().attach('design-proof-approval-export.csv', { body: csv, contentType: 'text/csv' })

  // A rejection on a third version is stored as a rejection and still does not
  // disturb either earlier record: three versions, three separate decisions.
  const rejected = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.version]: 'גרסה 3',
      [ids.artifactReference]: 'dugma-ad-v3-2026-10-26.pdf',
      [ids.decision]: decisionRejected,
      [ids.reviewerAuthority]: authorityOpinionOnly,
      [ids.approvalScope]: [scopeReviewOnly],
      [ids.supersedes]: supersedesRepeat,
      [ids.previousVersion]: 'גרסה 2',
    },
  })
  expect(rejected.ok()).toBe(true)
  const after = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(after.meta.total).toBe(3)
  const third = after.data.find(record => record.data[ids.version] === 'גרסה 3')
  expect(third.data[ids.decision]).toBe(decisionRejected)
  expect(third.data[ids.reviewerAuthority]).toBe(authorityOpinionOnly)
  // The first version still says exactly what it said before.
  const firstAfter = after.data.find(record => record.id === first.id)
  expect(firstAfter.data[ids.decision]).toBe(decisionApproved)
  expect(firstAfter.data[ids.approvalScope]).toEqual([scopeDigital])
  const secondAfter = after.data.find(record => record.id === second.id)
  expect(secondAfter.data[ids.decision]).toBe(decisionChanges)
})
