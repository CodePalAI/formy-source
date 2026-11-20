import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

// Runs against a disposable local worktree stack seeded from the checked-in local catalog.
const slug = 'sports-camp-registration-form-template'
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

// Since the launchpad was retired, `/forms/create?template=…` opens the creation
// wizard rather than the editor. The method defaults to AI, so the template the
// visit arrived with has to be chosen explicitly — and the row that offers it
// must name this template, not a generic starter.
async function openEditorFromTemplateIntent(page: Page) {
  const predefined = page.getByTestId('create-method-predefined')
  await expect(predefined).toBeVisible({ timeout: 90_000 })
  await expect(predefined).toContainText('טופס בקשת הרשמה למחנה ספורט')
  await predefined.click()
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

// A multi_select stays open between picks, so the list is closed explicitly
// rather than by hoping the next field's click lands past the open panel.
async function chooseSeveral(page: Page, id: string, values: string[]) {
  const field = await openDropdown(page, id)
  for (const value of values) {
    await page.getByRole('option', { name: value, exact: true }).first().click()
  }
  await page.keyboard.press('Escape')
  await expect(field).toHaveAttribute('aria-expanded', 'false')
}

/**
 * Three independent synthetic records that exercise the three states the camp
 * operator actually has to tell apart: a returning participant asking for one
 * session, a request that expects its session to be full and says what to do
 * instead, and a guardian who is not registering at all. If any of the three
 * reads back as an enrolment, the template has failed its whole purpose.
 */
const records = [
  {
    key: 'returning',
    participant: 'יובל בדיוני',
    program: 'כדורסל',
    sessions: ['מחזור שני'],
    alternative: 'להמתין למקום שיתפנה באותו מחזור',
    ageBand: '9-11',
    experience: 'מתאמן/ת באופן קבוע',
    groupPreference: 'לשבץ יחד עם איתי בדיוני מאותה כיתה',
    attendance: 'יום מלא',
    attendanceDays: '',
    arrival: 'בהסעה מאורגנת של המחנה',
    pickup: 'נאסף/ת בידי הורה או אפוטרופוס',
    guardian: 'דנה בדיונית',
    relationship: 'הורה',
    relationshipOther: '',
    phone: '050-1234567',
    email: 'dana.camp@example.test',
    contactPref: 'בטלפון',
    emergencyName: 'יוסי בדיוני',
    emergencyPhone: '052-7654321',
    emergencyRelationship: 'סבא',
    supportInstruction: 'מתקשה בחום, צריך תזכורת לשתות ולשבת בצל',
    policyVersion: 'נוהל משתתפים 2026, גרסה 2',
    decision: 'מבקשים מקום במחזורים שסימנתי, בכפוף לאישור מפעיל המחנה',
    declineReason: '',
    day: '7',
    notes: 'נגיע באיחור ביום הראשון בגלל טקס בבית הספר',
  },
  {
    key: 'pending-alternative',
    participant: 'שיר בדיונית',
    program: 'שחייה ופעילות מים',
    sessions: ['מחזור שני', 'מחזור שלישי'],
    alternative: 'לעבור למחזור חלופי רק אחרי אישור טלפוני שלנו',
    ageBand: '12-14',
    experience: 'ניסיון בסיסי מחוג או משיעורי ספורט',
    groupPreference: '',
    attendance: 'ימים מסוימים בלבד',
    attendanceDays: 'ראשון, שלישי וחמישי',
    arrival: 'בליווי הורה או אפוטרופוס',
    pickup: 'משתנה בין הימים',
    guardian: 'אבי בדיוני',
    relationship: 'אפוטרופוס/ית',
    relationshipOther: '',
    phone: '+972 53 1112233',
    email: 'avi.camp@example.test',
    contactPref: 'בדואר אלקטרוני',
    emergencyName: 'מיכל בדיונית',
    emergencyPhone: '054-9876543',
    emergencyRelationship: 'דודה',
    supportInstruction: '',
    policyVersion: 'נוהל משתתפים 2026, גרסה 2',
    decision: 'מבקשים מקום רק אם יתאפשר מחזור חלופי מתאים',
    declineReason: '',
    day: '9',
    notes: 'המחזור השני כנראה מלא, אנחנו יודעים',
  },
  {
    key: 'declined',
    participant: 'נועם בדיוני',
    program: 'כדורגל',
    sessions: [] as string[],
    alternative: '',
    ageBand: '15-17',
    experience: '',
    groupPreference: '',
    attendance: '',
    attendanceDays: '',
    arrival: '',
    pickup: '',
    guardian: 'רונית בדיונית',
    relationship: 'הורה',
    relationshipOther: '',
    phone: '050-5556677',
    email: 'ronit.camp@example.test',
    contactPref: '',
    emergencyName: '',
    emergencyPhone: '',
    emergencyRelationship: '',
    supportInstruction: '',
    policyVersion: 'נוהל משתתפים 2026, גרסה 2',
    decision: 'איננו נרשמים בשלב זה',
    declineReason: 'נסיעה משפחתית באותם שבועות',
    day: '11',
    notes: '',
  },
]

async function fillRecord(page: Page, index: number) {
  const record = records[index]
  await chooseFromDropdown(page, 'sc-program', record.program)
  if (record.sessions.length) await chooseSeveral(page, 'sc-sessions', record.sessions)
  if (record.alternative) await chooseFromDropdown(page, 'sc-session-alternative', record.alternative)
  await input(page, 'sc-participant-name').fill(record.participant)
  await chooseFromDropdown(page, 'sc-age-band', record.ageBand)
  if (record.experience) await chooseFromDropdown(page, 'sc-experience', record.experience)
  if (record.groupPreference) await input(page, 'sc-group-preference').fill(record.groupPreference)
  if (record.attendance) await chooseFromDropdown(page, 'sc-attendance', record.attendance)
  if (record.attendanceDays) await input(page, 'sc-attendance-days').fill(record.attendanceDays)
  if (record.arrival) await chooseFromDropdown(page, 'sc-arrival-mode', record.arrival)
  if (record.pickup) await chooseFromDropdown(page, 'sc-pickup-mode', record.pickup)
  await input(page, 'sc-guardian-name').fill(record.guardian)
  await chooseFromDropdown(page, 'sc-guardian-relationship', record.relationship)
  if (record.relationshipOther) await input(page, 'sc-guardian-relationship-other').fill(record.relationshipOther)
  await input(page, 'sc-guardian-phone').fill(record.phone)
  await input(page, 'sc-guardian-email').fill(record.email)
  if (record.contactPref) await chooseFromDropdown(page, 'sc-contact-pref', record.contactPref)
  if (record.emergencyName) await input(page, 'sc-emergency-name').fill(record.emergencyName)
  if (record.emergencyPhone) await input(page, 'sc-emergency-phone').fill(record.emergencyPhone)
  if (record.emergencyRelationship) await input(page, 'sc-emergency-relationship').fill(record.emergencyRelationship)
  if (record.supportInstruction) await input(page, 'sc-support-instruction').fill(record.supportInstruction)
  await input(page, 'sc-policy-version').fill(record.policyVersion)
  await page.locator('input[type="checkbox"][id="sc-policy-read"]').check()
  await chooseFromDropdown(page, 'sc-participation-decision', record.decision)
  if (record.declineReason) await input(page, 'sc-decline-reason').fill(record.declineReason)
  await pickDate(page, 'sc-request-date', record.day)
  if (record.notes) await input(page, 'sc-notes').fill(record.notes)
}

const requiredIds = [
  'sc-program',
  'sc-participant-name',
  'sc-age-band',
  'sc-guardian-name',
  'sc-guardian-relationship',
  'sc-guardian-phone',
  'sc-guardian-email',
  'sc-policy-version',
  'sc-policy-read',
  'sc-participation-decision',
  'sc-request-date',
]

const optionalIds = [
  'sc-sessions', 'sc-session-alternative', 'sc-experience', 'sc-group-preference',
  'sc-attendance', 'sc-attendance-days', 'sc-arrival-mode', 'sc-pickup-mode',
  'sc-contact-pref', 'sc-emergency-name', 'sc-emergency-phone', 'sc-emergency-relationship',
  'sc-support-instruction', 'sc-decline-reason', 'sc-notes',
  'sc-guardian-relationship-other',
]

function expectDefaults(form) {
  const properties = form.properties ?? form.structure?.properties
  expect(properties).toHaveLength(31)
  const byId = Object.fromEntries(properties.map(field => [field.id, field]))
  expect(properties.filter(field => field.required).map(field => field.id)).toEqual(requiredIds)
  for (const id of optionalIds) expect(byId[id].required).toBe(false)

  // No upload, no signature, no payment and — decisively — no number anywhere.
  // A numeric field on a camp form turns into a score or a price the moment two
  // requests sit next to each other in an export.
  for (const type of ['files', 'signature', 'payment', 'number', 'rating', 'scale']) {
    expect(properties.some(field => field.type === type)).toBe(false)
  }
  // Age is a band, and nothing in the published form asks for a birth date, an
  // identity document or a photograph of a child.
  expect(byId['sc-age-band'].type).toBe('select')
  expect(byId['sc-age-band'].select.options.map(option => option.name)).toEqual([
    '6-8', '9-11', '12-14', '15-17', 'מתחת ל־6', 'לא בטוח/ה — נשמח לבדוק מולכם',
  ])
  expect(properties.some(field => /birth|dob|photo|id-number|passport/.test(field.id))).toBe(false)

  // Declining comes first and no logistics field is ever forced.
  expect(byId['sc-participation-decision'].select.options[0].name).toBe('איננו נרשמים בשלב זה')
  // Both dates a person states are never prefilled from the browser clock.
  expect(byId['sc-request-date'].prefill_today).toBe(false)
  // Phones are plain text so an Israeli number survives being typed normally.
  for (const id of ['sc-guardian-phone', 'sc-emergency-phone']) {
    expect(byId[id].type).toBe('phone_number')
    expect(byId[id].use_simple_text_input).toBe(true)
  }
  expect(byId['sc-guardian-email'].type).toBe('email')
  expect(byId['sc-sessions'].type).toBe('multi_select')

  const structure = form.structure ?? form
  expect(structure.layout_rtl).toBe(true)
  expect(structure.submit_button_text).toBe('שליחת הבקשה')
  expect(structure.submitted_text).toContain('<strong>זו בקשה ולא מקום מאושר.</strong>')
  expect(structure.submitted_text).toMatch(/ולא נרשמה השתתפות/)
}

test('publishes the camp request and keeps a returning request, a request pending an alternative and a declined one distinct', async ({ page, browser, request, baseURL }) => {
  const catalog = await request.get(`${apiBase}/templates?summary=true`)
  expect(catalog.ok()).toBe(true)
  expect((await catalog.json()).map(template => template.slug)).toContain(slug)
  const detail = await request.get(`${apiBase}/templates/${slug}`)
  expect(detail.ok()).toBe(true)
  const source = await detail.json()
  expect(source.structure.properties).toHaveLength(31)
  expect(source.types).toEqual(['registration_forms', 'consent_forms'])
  expect(source.industries).toEqual(['summer_camps_forms', 'sports_forms'])

  const ssr = await request.get(`${baseURL}/templates/${slug}`)
  expect(ssr.ok()).toBe(true)
  const html = await ssr.text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html.match(/<title>(.*?)<\/title>/)?.[1]).toBe('טופס בקשת הרשמה למחנה ספורט | Formy')
  expect(html.match(/<link[^>]*rel="canonical"[^>]*>/)?.[0]).toContain(`href="${baseURL}/templates/${slug}"`)
  expect(html).not.toMatch(/name="robots" content="[^"]*noindex/)
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1]!
  expect(description).toContain('מחנה ספורט')
  expect(description.length).toBeLessThanOrEqual(160)
  expect(html.match(/<meta property="og:url"[^>]*>/)?.[0]).toContain(`${baseURL}/templates/${slug}`)
  expect(JSON.parse(html.match(/<script[^>]*data-hid="template-faq-jsonld"[^>]*>(.*?)<\/script>/)?.[1]!).mainEntity).toHaveLength(9)
  expect(html).toContain('href="/templates/types/registration_forms"')
  expect(html).toContain('href="/templates/types/consent_forms"')
  expect(html).toContain('href="/templates/industries/summer_camps_forms"')
  expect(html).toContain('href="/templates/industries/sports_forms"')

  // The public copy states the limits affirmatively, so the promise is on the
  // page and not only in the fixtures.
  // SSR escapes "/", so every probe below is a slash-free substring.
  expect(html).toContain('הבקשה אינה מקום מאושר')
  expect(html).toContain('טווח גיל מספיק לשיבוץ לקבוצה')
  expect(html).toContain('לא יאשר מקום בלי איש קשר לחירום')
  expect(html).toContain('הפלטפורמה אינה תומכת בשדה חובה מותנה')
  expect(html).toContain('היא רשומה נפרדת')
  expect(html).toContain('איננו נרשמים בשלב זה')
  expect(html).toContain('כל המחזורים שיתאפשרו')
  // The affirmative claims never appear un-negated anywhere on the page. The
  // lookbehind set was verified against this exact rendered HTML first, so it
  // excludes the real denials rather than being guessed.
  for (const phrase of ['מקום מאושר', 'שריון מקום']) {
    expect(html).not.toMatch(new RegExp(`(?<!אינה |אינו |ואינה |ואינו |אין |ללא |ולא |לא )${phrase}`))
  }
  expect(html).toContain('application/ld+json')

  // The neighbours this template was written to stay distinct from are real
  // published catalog entries, not invented slugs. They are served upstream and
  // are absent from this worktree's seeded local catalog, so the check is made
  // against the checked-in catalog status rather than by fetching pages this
  // disposable stack genuinely cannot serve.
  const catalogStatus = readFileSync(new URL('../../../api/resources/data/forms/templates/catalog-status.csv', import.meta.url), 'utf8')
  for (const neighbour of [
    'student-enrollment-application-form-template',
    'field-trip-permission-slip-form-template',
    'gaming-tournament-registration-form-template',
  ]) {
    expect(catalogStatus).toContain(`,${neighbour},`)
    expect(catalogStatus).not.toContain(`,${neighbour},,`)
  }
  const sitemap = await request.get(`${baseURL}/sitemap.xml`)
  if (sitemap.ok()) expect(await sitemap.text()).toContain(`/templates/${slug}`)

  await page.goto(`/templates/${slug}`)
  await expect(page).toHaveTitle(/טופס בקשת הרשמה למחנה ספורט/)
  await dismissOverlays(page)
  await expect(page.locator('#sc-participation-decision')).toBeVisible({ timeout: 60_000 })
  await fillRecord(page, 0)
  await page.getByRole('button', { name: 'שליחת הבקשה', exact: true }).click()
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
  expect(loginResponse.ok()).toBe(true)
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
  expect(form.visibility).toBe('public')
  expect(createdResponse.request().postDataJSON().template_source.slug).toBe(slug)
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  expectDefaults(await (await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })).json())

  // Three guardians are three people on three devices, so each record gets its
  // own browser context. Formy deliberately restores an unfinished submission to
  // the browser that started it; sharing one context between records would test
  // that feature instead of the template, and would make the blank-start check
  // below a race against it.
  for (const index of [0, 1, 2]) {
    const context = await browser.newContext({ viewport: index === 0 ? { width: 390, height: 844 } : { width: 1280, height: 900 } })
    const client = await context.newPage()
    await client.goto(`${baseURL}/forms/${form.slug}`)
    await hydrated(client)
    await expect(client.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // Every request starts blank. Nothing carries over from the previous
    // guardian, and the policy acknowledgement is never pre-ticked.
    for (const id of [
      'sc-participant-name', 'sc-guardian-name', 'sc-guardian-phone',
      'sc-guardian-email', 'sc-emergency-name', 'sc-notes',
    ]) {
      await expect(input(client, id)).toHaveValue('')
    }
    await expect(client.locator('input[type="checkbox"][id="sc-policy-read"]')).not.toBeChecked()
    await fillRecord(client, index)
    expect(await client.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (index === 0) {
      await test.info().attach('sports-camp-registration-mobile-rtl.png', {
        body: await client.screenshot({ fullPage: true }), contentType: 'image/png',
      })
    }
    const submitted = client.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await client.getByRole('button', { name: 'שליחת הבקשה', exact: true }).click()
    const result = await submitted
    expect(result.ok()).toBe(true)
    // The success screen describes a saved request, never a confirmed place.
    // The reply lands before the page swaps, so the confirmation container is
    // awaited rather than its copy being demanded within one action timeout.
    await expect(client.locator('.form-success-page')).toBeVisible({ timeout: 30_000 })
    await expect(client.getByText('זו בקשה ולא מקום מאושר', { exact: false })).toBeVisible()
    await expect(client.getByText('לא בדק תפוסה, לא שריין מקום, לא אישר גיל, לא גבה תשלום', { exact: false })).toBeVisible()
    await expect(client.getByText('ישלים איתכם איש קשר לחירום', { exact: false })).toBeVisible()
    await expect(client.getByText('ולא נרשמה השתתפות', { exact: false })).toBeVisible()

    if (!index) {
      const validPayload = result.request().postDataJSON()
      // Requiredness is proved against the running API, not read off the file.
      const missing = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' }, data: { 'sc-participant-name': '' },
      })
      expect(missing.status()).toBe(422)
      // A multi_select reports per index (`<id>.0`), so keys are normalised
      // before being compared against field ids.
      const errors = Object.fromEntries(
        Object.entries((await missing.json()).errors).map(([key, value]) => [key.split('.')[0], value]),
      )
      for (const id of requiredIds) expect(errors).toHaveProperty(id)
      // Every logistics field stays optional so a decline is sendable.
      for (const id of optionalIds) expect(errors).not.toHaveProperty(id)

      // A guardian who is not registering can send a valid record with no
      // sessions, no schedule, no transport and no emergency contact at all.
      const declineOnly = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: {
          ...Object.fromEntries(optionalIds.map(id => [id, null])),
          'sc-program': validPayload['sc-program'],
          'sc-participant-name': 'ליאור בדיוני',
          'sc-age-band': validPayload['sc-age-band'],
          'sc-guardian-name': 'שרה בדיונית',
          'sc-guardian-relationship': validPayload['sc-guardian-relationship'],
          'sc-guardian-phone': '050-1010101',
          'sc-guardian-email': 'sara.camp@example.test',
          'sc-policy-version': 'נוהל משתתפים 2026, גרסה 2',
          'sc-policy-read': true,
          // The API accepts either an option id or its name, and the name is what
          // the export has to show, so the decline is sent exactly as it reads.
          'sc-participation-decision': 'איננו נרשמים בשלב זה',
          'sc-request-date': validPayload['sc-request-date'],
        },
      })
      expect(declineOnly.ok(), await declineOnly.text()).toBe(true)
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
  const participantColumn = header.indexOf('שם המשתתף/ת')
  expect(participantColumn).toBeGreaterThanOrEqual(0)
  const rowFor = (participant: string) => {
    const matches = table.slice(1).filter(row => row[participantColumn] === participant)
    expect(matches).toHaveLength(1)
    return matches[0]
  }
  const returning = rowFor('יובל בדיוני')
  const pending = rowFor('שיר בדיונית')
  const declined = rowFor('נועם בדיוני')
  const declineOnlyRow = rowFor('ליאור בדיוני')

  const decisionColumn = header.indexOf('החלטת ההשתתפות שלכם')
  const sessionsColumn = header.indexOf('המחזורים המבוקשים')
  const alternativeColumn = header.indexOf('מה לעשות אם המחזור המבוקש מלא')
  const ageColumn = header.indexOf('טווח הגיל של המשתתף/ת במועד המחנה')
  const emergencyColumn = header.indexOf('איש קשר לשעת חירום')
  const pickupColumn = header.indexOf('אופן החזרה בסוף היום')
  const programColumn = header.indexOf('התוכנית או ענף הספורט המבוקש')
  const columns = [decisionColumn, sessionsColumn, alternativeColumn, ageColumn, emergencyColumn, pickupColumn, programColumn]
  for (const column of columns) expect(column).toBeGreaterThanOrEqual(0)
  expect(new Set(columns).size).toBe(columns.length)

  // No birth date, identity document or photo column exists to be exported.
  for (const banned of ['תאריך לידה', 'תעודת זהות', 'צילום המשתתף/ת']) {
    expect(header).not.toContain(banned)
  }

  expect(returning[decisionColumn]).toBe('מבקשים מקום במחזורים שסימנתי, בכפוף לאישור מפעיל המחנה')
  expect(returning[sessionsColumn]).toBe('מחזור שני')
  expect(returning[alternativeColumn]).toBe('להמתין למקום שיתפנה באותו מחזור')
  expect(returning[ageColumn]).toBe('9-11')
  expect(returning[emergencyColumn]).toBe('יוסי בדיוני')
  expect(returning[programColumn]).toBe('כדורסל')

  // The pending request keeps both requested sessions and its own instruction.
  expect(pending[sessionsColumn]).toContain('מחזור שני')
  expect(pending[sessionsColumn]).toContain('מחזור שלישי')
  expect(pending[alternativeColumn]).toBe('לעבור למחזור חלופי רק אחרי אישור טלפוני שלנו')
  expect(pending[decisionColumn]).toBe('מבקשים מקום רק אם יתאפשר מחזור חלופי מתאים')
  expect(pending[pickupColumn]).toBe('משתנה בין הימים')

  // The decline exports as a decline. Nothing about the two requests above
  // filled it in, and it carries no sessions, no schedule and no transport.
  expect(declined[decisionColumn]).toBe('איננו נרשמים בשלב זה')
  expect(declined[sessionsColumn]).toBe('')
  expect(declined[alternativeColumn]).toBe('')
  expect(declined[emergencyColumn]).toBe('')
  expect(declined[pickupColumn]).toBe('')
  expect(declined[header.indexOf('הערה על ההחלטה')]).toBe('נסיעה משפחתית באותם שבועות')
  expect(declined[programColumn]).toBe('כדורגל')

  // The API-only decline proves the same thing without a browser: no logistics
  // at all, and it still stored as a complete record.
  expect(declineOnlyRow[decisionColumn]).toBe('איננו נרשמים בשלב זה')
  expect(declineOnlyRow[sessionsColumn]).toBe('')
  expect(declineOnlyRow[emergencyColumn]).toBe('')

  // Four guardians, four rows, no roll-up and no derived summary row.
  expect(table.slice(1).filter(row => row.some(cell => cell !== ''))).toHaveLength(4)
  // Optional detail left blank stays blank rather than being filled in for us.
  expect(pending[header.indexOf('הוראה מעשית לצוות')]).toBe('')
  expect(returning[header.indexOf('אילו ימים, אם ביקשתם ימים מסוימים')]).toBe('')
  await test.info().attach('sports-camp-registration-export.csv', { body: csv, contentType: 'text/csv' })

  // The published template itself is unchanged by any of the above.
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(source.structure)
})
