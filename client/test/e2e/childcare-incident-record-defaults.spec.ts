import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

// Runs against a disposable local worktree stack seeded from the checked-in local catalog.
const slug = 'childcare-incident-record-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const owned: Array<{ id: number, token: string }> = []

test.setTimeout(240_000)
test.use({ actionTimeout: 30_000, navigationTimeout: 60_000 })

test.beforeEach(({ baseURL }) => {
  expect(['localhost', '127.0.0.1']).toContain(new URL(baseURL!).hostname)
  expect(['localhost', '127.0.0.1']).toContain(new URL(apiBase).hostname)
})

test.afterEach(async ({ request }) => {
  for (const form of owned.splice(0)) {
    expect((await request.delete(`${apiBase}/open/forms/${form.id}`, {
      headers: { Authorization: `Bearer ${form.token}`, Accept: 'application/json' },
    })).ok()).toBe(true)
  }
})

async function hydrated(page: Page) {
  await expect.poll(() => page.locator('#__nuxt').evaluate(root =>
    Reflect.get(root, '__vue_app__')?.config.globalProperties.$nuxt?.isHydrating,
  ), { timeout: 60_000 }).toBe(false)
}

// The product tour and the consent banner can appear in either order, and the
// tour paints a full-page overlay that swallows clicks aimed at the banner
// underneath it. Retry so the harness never races the product instead of
// testing it.
async function dismissOverlays(page: Page) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const tour = page.getByRole('button', { name: 'דילוג על הסיור', exact: true })
    if (await tour.isVisible().catch(() => false)) {
      await tour.click({ timeout: 5_000 }).catch(() => {})
      await page.locator('.driver-overlay').waitFor({ state: 'detached', timeout: 5_000 }).catch(() => {})
    }
    const consent = page.getByRole('button', { name: 'הכרחיות בלבד', exact: true })
    if (!await consent.isVisible().catch(() => false)) return
    if (await consent.click({ timeout: 5_000 }).then(() => true, () => false)) return
  }
}

// `/forms/create?template=…` opens the creation wizard rather than the editor,
// and the method defaults to AI, so the template the visit arrived with has to
// be chosen explicitly — and the row that offers it must name this template.
async function openEditorFromTemplateIntent(page: Page) {
  const predefined = page.getByTestId('create-method-predefined')
  await expect(predefined).toBeVisible({ timeout: 90_000 })
  await expect(predefined).toContainText('טופס תיעוד אירוע ויידוע הורים במסגרת לגיל הרך')
  await predefined.click()
  await page.getByTestId('wizard-continue').click()
  await expect(page.getByTestId('save-form-button')).toBeVisible({ timeout: 90_000 })
}

const input = (page: Page, id: string) => page.locator(`input[id="${id}"], textarea[id="${id}"]`)

// Minimal RFC 4180 reader. The export quotes every header and value, and real
// answers contain commas, so splitting on "," would silently shift columns and
// make the per-column assertions below read the wrong field.
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (quoted) {
      if (character !== '"') cell += character
      else if (text[index + 1] === '"') { cell += '"'; index += 1 }
      else quoted = false
      continue
    }
    if (character === '"') quoted = true
    else if (character === ',') { row.push(cell); cell = '' }
    else if (character === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else if (character !== '\r') cell += character
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows
}

async function pickDate(page: Page, id: string, day: string) {
  const trigger = page.locator(`button[id="${id}"]`)
  const cell = page.locator('.vc-day.in-month .vc-day-content').filter({ hasText: new RegExp(`^${day}$`) }).first()
  await expect(async () => {
    if (!await cell.isVisible()) await trigger.click()
    await expect(cell).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 15_000 })
  await cell.click()
  await page.keyboard.press('Escape')
  await expect(trigger).toContainText(`${day}/`)
}

// The consent banner mounts after hydration, so it can appear between two
// field interactions and swallow the next click. The open is retried against
// the control's own aria-expanded state rather than assumed to have worked.
async function openDropdown(page: Page, id: string) {
  const field = page.locator(`[id="${id}"]`)
  await field.scrollIntoViewIfNeeded()
  await expect(async () => {
    if (await field.getAttribute('aria-expanded') !== 'true') {
      await dismissOverlays(page)
      await field.click({ timeout: 5_000 })
    }
    expect(await field.getAttribute('aria-expanded')).toBe('true')
  }).toPass({ timeout: 30_000 })
  return field
}

async function chooseFromDropdown(page: Page, id: string, value: string) {
  await openDropdown(page, id)
  await page.getByRole('option', { name: value, exact: true }).first().click()
}

/**
 * Three independent synthetic records covering the three contact states a
 * setting genuinely has to tell apart: a minor event where the guardian
 * conversation actually happened, an event where the attempt failed and the
 * follow-up is explicitly still pending, and a record written before any
 * attempt was made. If the second or third ever reads back as a notified
 * guardian, the template has failed the only guarantee that matters.
 */
const records = [
  {
    key: 'conversation-completed',
    program: 'גן ילדים',
    child: 'מזהה 2841',
    group: 'קבוצת שקד',
    eventDay: '7',
    eventTime: 'בסביבות 10:15',
    location: 'חדר הפעילות, ליד שולחן היצירה',
    staff: 'נועה בדיונית',
    role: 'סייעת',
    source: 'ראיתי במו עיניי מתחילתו',
    reportedBy: '',
    description: 'במהלך פעילות חופשית הילד/ה נתקל/ה בפינת השולחן. נשמע בכי שנרגע תוך פחות מדקה.',
    outcome: 'אדמומיות או שריטה שטחית',
    otherChildren: 'לא',
    actions: 'הרחקתי מהשולחן, בדקתי בעין את המצח, הנחתי קר למשך כשלוש דקות והילד/ה חזר/ה לפעילות בהשגחה.',
    actionsBy: 'נועה בדיונית, סייעת',
    firstAid: 'הנחת קר',
    externalHelp: 'לא נדרשה פנייה',
    witness: '',
    witnessAccount: '',
    contactStatus: 'שוחחנו והמידע נמסר במלואו',
    contactTime: '10:40',
    contactMethod: 'שיחת טלפון',
    contactResponse: 'נמסר תיאור האירוע ומה שנעשה. ההורה ביקש/ה לעדכן אם מופיעה נפיחות עד סוף היום.',
    nextAttempt: '',
    followupOwner: 'נועה בדיונית, סייעת',
    followupStatus: 'אין המשך נדרש',
    recordDay: '7',
    notes: 'פינות השולחן נבדקו בסוף היום ונמצאו תקינות.',
  },
  {
    key: 'attempt-unanswered',
    program: 'צהרון',
    child: 'מזהה 3907',
    group: 'קבוצת רימון',
    eventDay: '9',
    eventTime: 'בין 16:00 ל-16:30',
    location: 'חצר, ליד מתקן הטיפוס',
    staff: 'רוני בדיוני',
    role: 'מדריך/ה',
    source: 'הגעתי מיד אחרי והתרשמתי מהמצב',
    reportedBy: 'סייעת המשמרת',
    description: 'לפי מה שנמסר לי, הילד/ה החליק/ה במדרגת המתקן. כשהגעתי הילד/ה ישב/ה על הריצפה ואחז/ה בברך שמאל.',
    outcome: 'נפיחות או חבורה',
    otherChildren: 'כן, וטרם תועדו ברשומה נפרדת',
    actions: 'סייעתי לקום, הושבתי בצל, שטפתי במים והנחתי קר. הילד/ה נשאר/ה בהשגחה צמודה עד סוף המשמרת.',
    actionsBy: 'רוני בדיוני, מדריך',
    firstAid: 'הנחת קר',
    externalHelp: 'התייעצות טלפונית עם גורם רפואי',
    witness: 'סייעת המשמרת',
    witnessAccount: 'מסרה שהילד/ה עלה/תה שתי מדרגות והחליק/ה, ושלא הייתה מעורבות של ילד/ה נוסף/ת במגע.',
    contactStatus: 'הושארה הודעה וטרם התקבל מענה',
    contactTime: '16:45, ושוב ב-17:20',
    contactMethod: 'שיחת טלפון',
    contactResponse: '',
    nextAttempt: 'ניסיון נוסף ב-18:00 בידי מנהלת המסגרת',
    followupOwner: 'מנהלת המסגרת',
    followupStatus: 'נותרה השלמת יידוע להורה',
    recordDay: '9',
    notes: 'מדרגת המתקן סומנה לבדיקה בידי אחראי הבטיחות.',
  },
  {
    key: 'not-yet-attempted',
    program: 'מעון או משפחתון',
    child: 'מזהה 1150',
    group: '',
    eventDay: '11',
    eventTime: '',
    location: 'מסדרון הכניסה',
    staff: 'מירב בדיונית',
    role: '',
    source: 'דווח לי בידי איש/אשת צוות אחר/ת',
    reportedBy: '',
    description: 'נמסר לי שהילד/ה נפל/ה בזמן מעבר בין החדרים. לא ראיתי את האירוע ואינני יודעת מה קדם לו.',
    outcome: 'לא ניתן היה להעריך',
    otherChildren: '',
    actions: 'לא נדרשה פעולה מעבר להשגחה. הילד/ה המשיך/ה בפעילות רגילה.',
    actionsBy: '',
    firstAid: '',
    externalHelp: '',
    witness: '',
    witnessAccount: '',
    contactStatus: 'טרם ניסינו ליצור קשר',
    contactTime: '',
    contactMethod: '',
    contactResponse: '',
    nextAttempt: '',
    followupOwner: 'מירב בדיונית',
    followupStatus: '',
    recordDay: '11',
    notes: '',
  },
]

async function fillRecord(page: Page, index: number) {
  const record = records[index]
  await chooseFromDropdown(page, 'ci-program', record.program)
  await input(page, 'ci-child-reference').fill(record.child)
  if (record.group) await input(page, 'ci-child-group').fill(record.group)
  await pickDate(page, 'ci-event-date', record.eventDay)
  if (record.eventTime) await input(page, 'ci-event-time').fill(record.eventTime)
  await input(page, 'ci-event-location').fill(record.location)
  await input(page, 'ci-reporting-staff-name').fill(record.staff)
  if (record.role) await chooseFromDropdown(page, 'ci-reporting-staff-role', record.role)
  await chooseFromDropdown(page, 'ci-knowledge-source', record.source)
  if (record.reportedBy) await input(page, 'ci-reported-by').fill(record.reportedBy)
  await input(page, 'ci-description').fill(record.description)
  await chooseFromDropdown(page, 'ci-observed-outcome', record.outcome)
  if (record.otherChildren) await chooseFromDropdown(page, 'ci-other-children', record.otherChildren)
  await input(page, 'ci-actions-taken').fill(record.actions)
  if (record.actionsBy) await input(page, 'ci-actions-by').fill(record.actionsBy)
  if (record.firstAid) await chooseFromDropdown(page, 'ci-first-aid', record.firstAid)
  if (record.externalHelp) await chooseFromDropdown(page, 'ci-external-help', record.externalHelp)
  if (record.witness) await input(page, 'ci-witness-staff').fill(record.witness)
  if (record.witnessAccount) await input(page, 'ci-witness-account').fill(record.witnessAccount)
  await chooseFromDropdown(page, 'ci-guardian-contact-status', record.contactStatus)
  if (record.contactTime) await input(page, 'ci-guardian-contact-time').fill(record.contactTime)
  if (record.contactMethod) await chooseFromDropdown(page, 'ci-guardian-contact-method', record.contactMethod)
  if (record.contactResponse) await input(page, 'ci-guardian-response').fill(record.contactResponse)
  if (record.nextAttempt) await input(page, 'ci-next-attempt').fill(record.nextAttempt)
  await input(page, 'ci-followup-owner').fill(record.followupOwner)
  if (record.followupStatus) await chooseFromDropdown(page, 'ci-followup-status', record.followupStatus)
  await page.locator('input[type="checkbox"][id="ci-procedure-confirm"]').check()
  await pickDate(page, 'ci-record-date', record.recordDay)
  if (record.notes) await input(page, 'ci-notes').fill(record.notes)
}

const requiredIds = [
  'ci-program',
  'ci-child-reference',
  'ci-event-date',
  'ci-event-location',
  'ci-reporting-staff-name',
  'ci-knowledge-source',
  'ci-description',
  'ci-observed-outcome',
  'ci-actions-taken',
  'ci-guardian-contact-status',
  'ci-followup-owner',
  'ci-procedure-confirm',
  'ci-record-date',
]

const optionalIds = [
  'ci-child-group', 'ci-event-time', 'ci-reporting-staff-role', 'ci-reported-by',
  'ci-other-children', 'ci-first-aid', 'ci-external-help', 'ci-witness-staff',
  'ci-witness-account', 'ci-guardian-contact-time', 'ci-guardian-contact-method',
  'ci-guardian-response', 'ci-next-attempt', 'ci-followup-status', 'ci-notes',
]

function expectDefaults(form) {
  const properties = form.properties ?? form.structure?.properties
  expect(properties).toHaveLength(34)
  const byId = Object.fromEntries(properties.map(field => [field.id, field]))
  expect(properties.filter(field => field.required).map(field => field.id)).toEqual(requiredIds)
  for (const id of optionalIds) expect(byId[id].required).toBe(false)

  // No upload field, so the published form never invites a photograph of a
  // child's body, and no number field that would turn an observation into a
  // severity score the moment two records sit next to each other.
  for (const type of ['files', 'signature', 'payment', 'number', 'rating', 'scale']) {
    expect(properties.some(field => field.type === type)).toBe(false)
  }
  // Contact outcome is a required select whose options cannot be confused: an
  // attempt and a completed conversation are different stored values.
  expect(byId['ci-guardian-contact-status'].select.options.map(option => option.name)).toEqual([
    'שוחחנו והמידע נמסר במלואו',
    'ההורה נכח/ה במקום ועודכן/ה פנים אל פנים',
    'הושארה הודעה וטרם התקבל מענה',
    'ניסינו ולא הצלחנו להשיג',
    'טרם ניסינו ליצור קשר',
    'ההורה יעודכן/תעודכן במסירת סוף היום',
  ])
  // Observation, third-party account, action and contact outcome are four
  // separate stored fields rather than one narrative box.
  for (const id of ['ci-description', 'ci-witness-account', 'ci-actions-taken', 'ci-guardian-contact-status']) {
    expect(byId[id]).toBeDefined()
  }
  expect(properties.some(field => /diagnos|severity|injury-grade|photo|birth/.test(field.id))).toBe(false)
  // Neither date is taken from the browser clock.
  for (const id of ['ci-event-date', 'ci-record-date']) {
    expect(byId[id].type).toBe('date')
    expect(byId[id].prefill_today).toBe(false)
  }

  const structure = form.structure ?? form
  expect(structure.layout_rtl).toBe(true)
  expect(structure.presentation_style).toBe('classic')
  expect(structure.submit_button_text).toBe('שמירת הרשומה')
  expect(structure.submitted_text).toContain('<strong>הטופס לא הודיע לאיש.</strong>')
  expect(structure.submitted_text).toMatch(/ניסיון שלא הושלם, ולא הורה שעודכן/)
}

test('publishes the childcare incident record and keeps a completed guardian conversation, an unanswered attempt and an untried contact distinct', async ({ page, browser, request, baseURL }) => {
  const catalog = await request.get(`${apiBase}/templates?summary=true`)
  expect(catalog.ok()).toBe(true)
  const catalogSlugs = (await catalog.json()).map(template => template.slug)
  expect(catalogSlugs).toContain(slug)
  const detail = await request.get(`${apiBase}/templates/${slug}`)
  expect(detail.ok()).toBe(true)
  const source = await detail.json()
  expect(source.structure.properties).toHaveLength(34)
  expect(source.types).toEqual(['incident_report_forms', 'report_forms'])
  expect(source.industries).toEqual(['education_forms'])

  const ssr = await request.get(`${baseURL}/templates/${slug}`)
  expect(ssr.ok()).toBe(true)
  const html = await ssr.text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html.match(/<title>(.*?)<\/title>/)?.[1]).toBe('טופס תיעוד אירוע ויידוע הורים במעון או בגן | Formy')
  expect(html.match(/<link[^>]*rel="canonical"[^>]*>/)?.[0]).toContain(`href="${baseURL}/templates/${slug}"`)
  expect(html).not.toMatch(/name="robots" content="[^"]*noindex/)
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1]!
  expect(description).toContain('תיעוד אירוע')
  expect(description.length).toBeLessThanOrEqual(160)
  expect(html.match(/<meta property="og:url"[^>]*>/)?.[0]).toContain(`${baseURL}/templates/${slug}`)
  expect(JSON.parse(html.match(/<script[^>]*data-hid="template-faq-jsonld"[^>]*>(.*?)<\/script>/)?.[1]!).mainEntity).toHaveLength(9)
  expect(html).toContain('href="/templates/types/incident_report_forms"')
  expect(html).toContain('href="/templates/types/report_forms"')
  expect(html).toContain('href="/templates/industries/education_forms"')

  // The public copy states the limits affirmatively, so the promise is on the
  // page and not only in the fixtures. SSR escapes "/", so every probe below is
  // a slash-free substring, verified against this exact rendered HTML.
  expect(html).toContain('הרשומה אינה מודיעה לאיש')
  expect(html).toContain('קודם הנוהל, אחר כך הטופס')
  expect(html).toContain('ניסיון ליצור קשר אינו הורה שעודכן')
  expect(html).toContain('הושארה הודעה וטרם התקבל מענה')
  expect(html).toContain('טרם ניסינו ליצור קשר')
  expect(html).toContain('אין בתבנית שדה העלאת קבצים')
  expect(html).toContain('התבנית אינה משתמשת בחובה מותנית')
  expect(html).not.toContain('הפלטפורמה אינה תומכת בחובה מותנית')
  expect(html).toContain('בלי לזהות אף ילד')
  // The two claims that would be dangerous if made never appear un-negated.
  for (const phrase of ['הודעה להורה', 'יידוע שבוצע']) {
    expect(html).not.toMatch(new RegExp(`(?<!אינה |אינו |ואינה |ואינו |אין |ללא |ולא |לא )${phrase}`))
  }
  // "דוח רשמי" is deliberately excluded from that set: it appears un-negated in
  // the FAQ question itself, which asks whether the record is one. The answer
  // immediately below it is what must deny it, and that is asserted directly.
  expect(html).toContain('האם הרשומה הזו היא דוח רשמי או מסמך משפטי')
  expect(html).toContain('אינה דוח רשמי')
  expect(html).toContain('application/ld+json')

  // The neighbours this template was screened against and links to are real
  // catalog entries, not invented slugs. They live in two different sources:
  // three are seeded into this worktree's local catalog and are asserted there,
  // while two are served upstream and are proved against the checked-in catalog
  // status rather than by fetching pages this disposable stack cannot serve.
  for (const neighbour of [
    'child-pickup-authorization-form-template',
    'shift-handover-report-form-template',
    'vehicle-damage-report-form-template',
  ]) {
    expect(catalogSlugs).toContain(neighbour)
  }
  const catalogStatus = readFileSync(new URL('../../../api/resources/data/forms/templates/catalog-status.csv', import.meta.url), 'utf8')
  for (const neighbour of [
    'student-absence-reporting-form-template',
    'workplace-incident-report-form-template',
  ]) {
    expect(catalogStatus).toContain(`,${neighbour},`)
    expect(catalogStatus).not.toContain(`,${neighbour},,`)
  }
  const sitemap = await request.get(`${baseURL}/sitemap.xml`)
  if (sitemap.ok()) expect(await sitemap.text()).toContain(`/templates/${slug}`)

  await page.goto(`/templates/${slug}`)
  await expect(page).toHaveTitle(/טופס תיעוד אירוע ויידוע הורים/)
  await dismissOverlays(page)
  await expect(page.locator('#ci-guardian-contact-status')).toBeVisible({ timeout: 60_000 })
  await fillRecord(page, 0)
  await page.getByRole('button', { name: 'שמירת הרשומה', exact: true }).click()
  await expect(page.locator('.template-demo-success')).toBeVisible()

  const registerCta = page.locator('.template-demo-success a[href*="/register"]').first()
  await expect(registerCta).toBeVisible({ timeout: 30_000 })
  await expect(registerCta).toHaveAttribute('href', new RegExp(`template=${slug}`))
  await registerCta.click()
  await expect(page).toHaveURL(new RegExp(`/register\\?.*template=${slug}`), { timeout: 60_000 })
  await page.locator(`a[href*="/login?"][href*="template=${slug}"]`).first().click()
  await expect(page.getByRole('heading', { name: 'התחברות ל-Formy', exact: true })).toBeVisible()
  await dismissOverlays(page)
  await page.locator('input[name="email"]').fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const login = page.waitForResponse(response => response.url() === `${apiBase}/login` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const loginResponse = await login
  // A failed login must report itself rather than surfacing further down as a
  // URL timeout, which is a different defect with a different fix.
  expect(loginResponse.ok(), await loginResponse.text()).toBe(true)
  const token = (await loginResponse.json()).token
  expect(token).toBeTruthy()
  await expect(page).toHaveURL(new RegExp(`/forms/create\\?.*template=${slug}`), { timeout: 60_000 })
  await dismissOverlays(page)
  await openEditorFromTemplateIntent(page)
  await dismissOverlays(page)
  const created = page.waitForResponse(response => response.url() === `${apiBase}/open/forms` && response.request().method() === 'POST')
  await page.getByTestId('save-form-button').click()
  const createdResponse = await created
  expect(createdResponse.ok(), await createdResponse.text()).toBe(true)
  const { form } = await createdResponse.json()
  owned.push({ id: form.id, token })
  expectDefaults(form)
  expect(createdResponse.request().postDataJSON().template_source.slug).toBe(slug)
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  expectDefaults(await (await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })).json())

  // Three records are three shifts written by three people, so each gets its
  // own browser context. Formy deliberately restores an unfinished submission
  // to the browser that started it; sharing one context between records would
  // test that feature instead of the template, and would make the blank-start
  // check below a race against it.
  for (const index of [0, 1, 2]) {
    const context = await browser.newContext({ viewport: index === 0 ? { width: 390, height: 844 } : { width: 1280, height: 900 } })
    const client = await context.newPage()
    await client.goto(`${baseURL}/forms/${form.slug}`)
    await hydrated(client)
    await expect(client.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // Every record starts blank. Nothing carries over from the previous
    // incident, and the procedure acknowledgement is never pre-ticked.
    for (const id of [
      'ci-child-reference', 'ci-event-location', 'ci-reporting-staff-name',
      'ci-description', 'ci-actions-taken', 'ci-guardian-response', 'ci-notes',
    ]) {
      await expect(input(client, id)).toHaveValue('')
    }
    await expect(client.locator('input[type="checkbox"][id="ci-procedure-confirm"]')).not.toBeChecked()
    await fillRecord(client, index)
    expect(await client.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (index === 0) {
      await test.info().attach('childcare-incident-record-mobile-rtl.png', {
        body: await client.screenshot({ fullPage: true }), contentType: 'image/png',
      })
    }
    const submitted = client.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await client.getByRole('button', { name: 'שמירת הרשומה', exact: true }).click()
    const result = await submitted
    expect(result.ok(), await result.text()).toBe(true)
    // The success screen describes a saved record and denies having told
    // anyone. The reply lands before the page swaps, so the confirmation
    // container is awaited rather than its copy being demanded within one
    // action timeout.
    await expect(client.locator('.form-success-page')).toBeVisible({ timeout: 30_000 })
    await expect(client.getByText('הטופס לא הודיע לאיש', { exact: false })).toBeVisible()
    await expect(client.getByText('לא התקשר להורה, לא שלח הודעה, לא הזעיק גורם רפואי ולא דיווח לרשות', { exact: false })).toBeVisible()
    await expect(client.getByText('ניסיון שלא הושלם, ולא הורה שעודכן', { exact: false })).toBeVisible()

    if (!index) {
      const validPayload = result.request().postDataJSON()
      // Requiredness is proved against the running API, not read off the file.
      const missing = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' }, data: { 'ci-child-reference': '' },
      })
      expect(missing.status()).toBe(422)
      const errors = Object.fromEntries(
        Object.entries((await missing.json()).errors).map(([key, value]) => [key.split('.')[0], value]),
      )
      for (const id of requiredIds) expect(errors).toHaveProperty(id)
      // Every escalation detail stays optional so a minor event is recordable.
      for (const id of optionalIds) expect(errors).not.toHaveProperty(id)

      // A minor event with nothing to escalate stores as a complete record with
      // no first aid, no outside referral, no witness and no contact details —
      // and it still has to state a contact outcome and a follow-up owner.
      const minimal = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: {
          ...Object.fromEntries(optionalIds.map(id => [id, null])),
          'ci-program': validPayload['ci-program'],
          'ci-child-reference': 'מזהה 4420',
          'ci-event-date': validPayload['ci-event-date'],
          'ci-event-location': 'חדר האוכל',
          'ci-reporting-staff-name': 'תמר בדיונית',
          // The API accepts either an option id or its name, and the name is
          // what the export has to show, so each choice is sent as it reads.
          'ci-knowledge-source': 'ראיתי חלק מהאירוע',
          'ci-description': 'הילד/ה מעד/ה בזמן הליכה לשולחן. קם/ה מיד והמשיך/ה לאכול.',
          'ci-observed-outcome': 'ללא סימן נראה לעין',
          'ci-actions-taken': 'לא נדרשה פעולה מעבר להשגחה.',
          'ci-guardian-contact-status': 'ניסינו ולא הצלחנו להשיג',
          'ci-followup-owner': 'תמר בדיונית',
          'ci-procedure-confirm': true,
          'ci-record-date': validPayload['ci-record-date'],
        },
      })
      expect(minimal.ok(), await minimal.text()).toBe(true)
    }
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(4)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(4)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers,
    data: { format: 'csv', columns: Object.fromEntries(form.properties.filter(field => field.type !== 'nf-text').map(field => [field.id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  const table = parseCsv(csv)
  const header = table[0].map(cell => cell.replace(/^\ufeff/, ''))
  const childColumn = header.indexOf('מזהה הילד/ה ברשומות המסגרת')
  expect(childColumn).toBeGreaterThanOrEqual(0)
  const rowFor = (child: string) => {
    const matches = table.slice(1).filter(row => row[childColumn] === child)
    expect(matches).toHaveLength(1)
    return matches[0]
  }
  const completed = rowFor('מזהה 2841')
  const unanswered = rowFor('מזהה 3907')
  const untried = rowFor('מזהה 1150')
  const minimalRow = rowFor('מזהה 4420')

  const contactColumn = header.indexOf('תוצאת יצירת הקשר עם ההורה או האפוטרופוס/ית')
  const responseColumn = header.indexOf('מה נמסר ומה נאמר בחזרה')
  const nextAttemptColumn = header.indexOf('ניסיון נוסף מתוכנן')
  const sourceColumn = header.indexOf('מקור הידיעה על האירוע')
  const witnessColumn = header.indexOf('מה מסר/ה איש/אשת הצוות הנוסף/ת')
  const descriptionColumn = header.indexOf('תיאור עובדתי של האירוע')
  const actionsColumn = header.indexOf('הפעולות שבוצעו בפועל')
  const outcomeColumn = header.indexOf('מה נצפה בפועל אחרי האירוע')
  const followupOwnerColumn = header.indexOf('מי אחראי/ת להמשך הטיפול')
  const followupStatusColumn = header.indexOf('מצב ההמשך בזמן מילוי הרשומה')
  const firstAidColumn = header.indexOf('עזרה ראשונה בסיסית שניתנה')
  const columns = [
    contactColumn, responseColumn, nextAttemptColumn, sourceColumn, witnessColumn,
    descriptionColumn, actionsColumn, outcomeColumn, followupOwnerColumn,
    followupStatusColumn, firstAidColumn,
  ]
  for (const column of columns) expect(column).toBeGreaterThanOrEqual(0)
  expect(new Set(columns).size).toBe(columns.length)

  // There is no column that could carry a diagnosis, a photograph or another
  // child's identity out of the system.
  for (const banned of ['אבחנה', 'תמונות הפגיעה', 'שמות ילדים נוספים', 'תאריך לידה']) {
    expect(header).not.toContain(banned)
  }

  // The completed conversation exports as a completed conversation, with the
  // account of what was said stored alongside it.
  expect(completed[contactColumn]).toBe('שוחחנו והמידע נמסר במלואו')
  expect(completed[responseColumn]).toContain('ההורה ביקש/ה לעדכן')
  expect(completed[nextAttemptColumn]).toBe('')
  expect(completed[sourceColumn]).toBe('ראיתי במו עיניי מתחילתו')
  expect(completed[outcomeColumn]).toBe('אדמומיות או שריטה שטחית')
  expect(completed[followupStatusColumn]).toBe('אין המשך נדרש')

  // The decisive assertion: the unanswered attempt exports as an attempt, its
  // conversation field is empty because no conversation happened, and the
  // follow-up is explicitly still owned by a named person.
  expect(unanswered[contactColumn]).toBe('הושארה הודעה וטרם התקבל מענה')
  expect(unanswered[responseColumn]).toBe('')
  expect(unanswered[nextAttemptColumn]).toBe('ניסיון נוסף ב-18:00 בידי מנהלת המסגרת')
  expect(unanswered[followupOwnerColumn]).toBe('מנהלת המסגרת')
  expect(unanswered[followupStatusColumn]).toBe('נותרה השלמת יידוע להורה')
  // Nothing from the first record leaked into it: its own source, its own
  // third-party account and its own action are stored separately.
  expect(unanswered[sourceColumn]).toBe('הגעתי מיד אחרי והתרשמתי מהמצב')
  expect(unanswered[witnessColumn]).toContain('החליק/ה')
  expect(unanswered[descriptionColumn]).not.toBe(completed[descriptionColumn])
  expect(unanswered[actionsColumn]).not.toBe(completed[actionsColumn])

  // A record written before any attempt says exactly that, and carries no
  // contact time, method, response or planned retry to imply otherwise.
  expect(untried[contactColumn]).toBe('טרם ניסינו ליצור קשר')
  expect(untried[responseColumn]).toBe('')
  expect(untried[nextAttemptColumn]).toBe('')
  expect(untried[header.indexOf('שעת ניסיון יצירת הקשר')]).toBe('')
  expect(untried[header.indexOf('אופן יצירת הקשר')]).toBe('')
  expect(untried[witnessColumn]).toBe('')
  expect(untried[outcomeColumn]).toBe('לא ניתן היה להעריך')

  // The API-only minimal record proves the same without a browser: a failed
  // attempt, no escalation detail at all, and still a complete stored record.
  expect(minimalRow[contactColumn]).toBe('ניסינו ולא הצלחנו להשיג')
  expect(minimalRow[responseColumn]).toBe('')
  expect(minimalRow[firstAidColumn]).toBe('')
  expect(minimalRow[followupOwnerColumn]).toBe('תמר בדיונית')

  // Three of the four rows are not a notified guardian, and none of them can be
  // read as one.
  const notNotified = [unanswered, untried, minimalRow].map(row => row[contactColumn])
  expect(new Set(notNotified).size).toBe(3)
  for (const outcome of notNotified) {
    expect(outcome).not.toBe('שוחחנו והמידע נמסר במלואו')
    expect(outcome).not.toBe('ההורה נכח/ה במקום ועודכן/ה פנים אל פנים')
  }

  // Four records, four rows, no roll-up and no derived summary row.
  expect(table.slice(1).filter(row => row.some(cell => cell !== ''))).toHaveLength(4)
  await test.info().attach('childcare-incident-record-export.csv', { body: csv, contentType: 'text/csv' })
})
