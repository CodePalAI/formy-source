import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

// Runs against a disposable local worktree stack seeded from the checked-in local catalog.
const slug = 'personal-data-deletion-request-form-template'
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
  await expect(predefined).toContainText('טופס בקשה לעיון, תיקון או מחיקה של מידע אישי')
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
 * Three independent synthetic requests covering the states an intake genuinely
 * has to keep apart: a former customer who holds no account reference at all,
 * an agent request that stays explicitly unverified and must not trigger
 * anything, and a marketing opt-out that is not a deletion request. If any of
 * them ever reads back as data that was deleted, the template has failed the
 * only guarantee that matters.
 */
const records = [
  {
    key: 'former-customer-no-reference',
    name: 'דנה בדיונית',
    email: 'dana.synthetic@example.test',
    phone: '',
    channel: 'דואר אלקטרוני',
    relationship: 'לקוח/ה בעבר',
    accountReference: '',
    service: 'החנות המקוונת',
    requestType: 'מחיקת כל המידע האישי שמוחזק עליי',
    scope: 'הזמנתי פעם אחת לפני כמה שנים ומאז אני מקבלת דיוור. אבקש למחוק את הפרטים שנשמרו מאותה הזמנה ומההרשמה לדיוור.',
    locations: 'רשימת דיוור',
    period: 'בערך בין 2022 ל-2023',
    reason: '',
    submittingAs: 'בשמי',
    agentName: '',
    agentRelationship: '',
    subjectReference: '',
    details: 'ייתכן שהפרטים נשמרו בשם משפחה קודם.',
    day: '7',
  },
  {
    key: 'agent-request-unverified',
    name: 'אבנר בדיוני',
    email: 'avner.synthetic@example.test',
    phone: '050-0000000',
    channel: 'שיחת טלפון',
    relationship: 'לא ידוע לי כיצד המידע הגיע אליכם',
    accountReference: '',
    service: '',
    requestType: 'מחיקת מידע מסוים בלבד',
    scope: 'הבקשה מוגשת עבור מרשי. מבוקש למחוק את פרטי ההתקשרות בלבד ולהותיר רשומות חשבונאיות אם אתם נדרשים להחזיק אותן.',
    locations: 'מערכת ניהול לקוחות אחרי פנייה או שיחה',
    period: '',
    reason: '',
    submittingAs: 'כמייצג/ת משפטי/ת',
    agentName: 'אבנר בדיוני, עורך דין',
    agentRelationship: 'מייצג משפטי של מבקש הבקשה',
    subjectReference: 'client.synthetic@example.test',
    details: '',
    day: '9',
  },
  {
    key: 'marketing-opt-out-only',
    name: 'יעל בדיונית',
    email: 'yael.synthetic@example.test',
    phone: '',
    channel: '',
    relationship: 'נרשמתי לדיוור בלבד',
    accountReference: '',
    service: '',
    requestType: 'הפסקת דיוור ופניות שיווקיות בלבד',
    scope: 'אני מבקשת רק להפסיק לקבל דיוור. אינני מבקשת למחוק היסטוריית רכישות אם קיימת כזו.',
    locations: 'אינני יודע/ת',
    period: '',
    reason: 'הדיוור אינו רלוונטי לי יותר.',
    submittingAs: 'בשמי',
    agentName: '',
    agentRelationship: '',
    subjectReference: '',
    details: '',
    day: '11',
  },
]

async function fillRequest(page: Page, index: number) {
  const record = records[index]
  await input(page, 'pd-requester-name').fill(record.name)
  await input(page, 'pd-contact-email').fill(record.email)
  if (record.phone) await input(page, 'pd-contact-phone').fill(record.phone)
  if (record.channel) await chooseFromDropdown(page, 'pd-preferred-channel', record.channel)
  await chooseFromDropdown(page, 'pd-relationship', record.relationship)
  if (record.accountReference) await input(page, 'pd-account-reference').fill(record.accountReference)
  if (record.service) await input(page, 'pd-service-concerned').fill(record.service)
  await chooseFromDropdown(page, 'pd-request-type', record.requestType)
  await input(page, 'pd-scope-description').fill(record.scope)
  if (record.locations) await chooseFromDropdown(page, 'pd-known-locations', record.locations)
  if (record.period) await input(page, 'pd-time-period').fill(record.period)
  if (record.reason) await input(page, 'pd-request-reason').fill(record.reason)
  await chooseFromDropdown(page, 'pd-submitting-as', record.submittingAs)
  if (record.agentName) await input(page, 'pd-agent-name').fill(record.agentName)
  if (record.agentRelationship) await input(page, 'pd-agent-relationship').fill(record.agentRelationship)
  if (record.subjectReference) await input(page, 'pd-subject-reference').fill(record.subjectReference)
  await page.locator('input[type="checkbox"][id="pd-followup-ack"]').check()
  if (record.details) await input(page, 'pd-additional-details').fill(record.details)
  await pickDate(page, 'pd-request-date', record.day)
}

const requiredIds = [
  'pd-requester-name',
  'pd-contact-email',
  'pd-relationship',
  'pd-request-type',
  'pd-scope-description',
  'pd-submitting-as',
  'pd-followup-ack',
  'pd-request-date',
]

const optionalIds = [
  'pd-contact-phone', 'pd-preferred-channel', 'pd-account-reference',
  'pd-service-concerned', 'pd-known-locations', 'pd-time-period',
  'pd-request-reason', 'pd-agent-name', 'pd-agent-relationship',
  'pd-subject-reference', 'pd-additional-details',
  'pd-conversation-channel', 'pd-conversation-when',
]

function expectDefaults(form) {
  const properties = form.properties ?? form.structure?.properties
  expect(properties).toHaveLength(27)
  const byId = Object.fromEntries(properties.map(field => [field.id, field]))
  expect(properties.filter(field => field.required).map(field => field.id)).toEqual(requiredIds)
  for (const id of optionalIds) expect(byId[id].required).toBe(false)

  // No upload and no signature, so a privacy request never invites the very
  // identity documents it exists to reduce, and the free plan path works.
  for (const type of ['files', 'signature', 'payment', 'number', 'rating', 'scale']) {
    expect(properties.some(field => field.type === type)).toBe(false)
  }
  // The ban applies to fields that collect an answer. `pd-identity-note` is an
  // nf-text block whose entire purpose is to forbid identity documents, so
  // matching its id would fail on the very copy that enforces the rule.
  const collecting = properties.filter(field => field.type !== 'nf-text')
  expect(collecting.some(field => /identity|passport|password|national-id|ssn/.test(field.id))).toBe(false)
  for (const field of properties) {
    expect(field.name).not.toMatch(/תעודת זהות|דרכון|סיסמה|צילום מסמך/)
  }

  // Request type is a required select whose options cannot be confused:
  // inspection, a conversation copy, correction, partial or full deletion and a
  // marketing opt-out are different stored values, not one "delete me" checkbox.
  expect(byId['pd-request-type'].select.options.map(option => option.name)).toEqual([
    'עיון במידע שמוחזק עליי',
    'עותק של שיחה שלי עם הארגון (צ\'אט, וואטסאפ או שיחה מוקלטת)',
    'תיקון מידע שאינו נכון, שלם, ברור או מעודכן',
    'מחיקת מידע מסוים בלבד',
    'מחיקת כל המידע האישי שמוחזק עליי',
    'הפסקת דיוור ופניות שיווקיות בלבד',
    'לא בטוח/ה, אשמח להסבר על האפשרויות',
  ])
  // A person who does not know how the organisation holds their data can still
  // file, and an account reference is never the price of admission.
  expect(byId['pd-relationship'].select.options.map(option => option.name))
    .toContain('לא ידוע לי כיצד המידע הגיע אליכם')
  expect(byId['pd-account-reference'].required).toBe(false)
  // The declared date is not what the regulations count from; receipt is.
  expect(byId['pd-request-date'].type).toBe('date')
  expect(byId['pd-request-date'].prefill_today).toBe(false)

  const structure = form.structure ?? form
  expect(structure.layout_rtl).toBe(true)
  expect(structure.presentation_style).toBe('classic')
  expect(structure.submit_button_text).toBe('שליחת הבקשה')
  expect(structure.submitted_text).toContain('<strong>שליחת הטופס לא מחקה, לא תיקנה ולא מסרה שום מידע.</strong>')
  expect(structure.submitted_text).toMatch(/הבקשה התקבלה ונרשמה/)
  expect(structure.submitted_text).toMatch(/התשובה תגיע מאיש הקשר לפרטיות שמופיע בראש הטופס/)
}

test('publishes the personal data deletion request intake and keeps a received request, an unverified agent request and a marketing opt-out distinct from deleted data', async ({ page, browser, request, baseURL }) => {
  const catalog = await request.get(`${apiBase}/templates?summary=true`)
  expect(catalog.ok()).toBe(true)
  const catalogSlugs = (await catalog.json()).map(template => template.slug)
  expect(catalogSlugs).toContain(slug)
  const detail = await request.get(`${apiBase}/templates/${slug}`)
  expect(detail.ok()).toBe(true)
  const source = await detail.json()
  expect(source.structure.properties).toHaveLength(27)
  expect(source.types).toEqual(['request_forms', 'legal_forms'])
  expect(source.industries).toEqual(['it_forms'])

  const ssr = await request.get(`${baseURL}/templates/${slug}`)
  expect(ssr.ok()).toBe(true)
  const html = await ssr.text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html.match(/<title>(.*?)<\/title>/)?.[1]).toBe('טופס בקשה לעיון, תיקון או מחיקה של מידע אישי | Formy')
  expect(html.match(/<link[^>]*rel="canonical"[^>]*>/)?.[0]).toContain(`href="${baseURL}/templates/${slug}"`)
  expect(html).not.toMatch(/name="robots" content="[^"]*noindex/)
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1]!
  expect(description).toContain('לבקשה לעיין במידע אישי, לתקן אותו, למחוק אותו')
  expect(description.length).toBeLessThanOrEqual(160)
  expect(html.match(/<meta property="og:url"[^>]*>/)?.[0]).toContain(`${baseURL}/templates/${slug}`)
  expect(JSON.parse(html.match(/<script[^>]*data-hid="template-faq-jsonld"[^>]*>(.*?)<\/script>/)?.[1]!).mainEntity).toHaveLength(8)
  expect(html).toContain('href="/templates/types/request_forms"')
  expect(html).toContain('href="/templates/types/legal_forms"')
  expect(html).toContain('href="/templates/industries/it_forms"')

  // The public copy states the limits affirmatively, so the promise is on the
  // page and not only in the fixtures. SSR escapes "/", so every probe below is
  // a slash-free substring, verified against this exact rendered HTML.
  expect(html).toContain('הטופס הזה רושם בקשה. הוא אינו מוחק, מתקן או מוסר מידע')
  expect(html).toContain('הטופס רושם בקשה בלבד')
  expect(html).toContain('בקשה שנקלטה אינה מידע שנמחק')
  expect(html).toContain('אין להעלות לכאן צילומי תעודות או סיסמאות')
  expect(html).toContain('אין בטופס שדה העלאת קבצים')
  expect(html).toContain('מזהה החשבון, ההזמנה או הלקוח אינו חובה')
  expect(html).toContain('אין חובה למלא את השדה הזה')
  expect(html).toContain('סימון בטופס אינו הרשאה')
  expect(html).toContain('אינו מציג תג עמידה ברגולציה')
  expect(html).toContain('בחוק הגנת הפרטיות אין זכות כללית לדרוש מחיקה של כל מידע')
  expect(html).toContain('אינה חוות דעת משפטית')
  expect(html).toContain('לכן היא נשארת בטופס נפרד')
  expect(html).toContain('שולח את הפונה לכתובת שאינה קיימת')
  expect(html).toContain('הגבילו את הגישה לתשובות למעגל מצומצם ומוגדר')

  // The claim that would be dangerous if made never appears at all, and the
  // backup/vendor claim appears only inside a denial. The denial verb sits
  // between the negation and the phrase ("ואינה מצהירה על"), so the preceding
  // clause is checked rather than the adjacent word.
  expect(html).not.toContain('המידע נמחק')
  expect(html).not.toMatch(/נמחק בהצלחה|המחיקה בוצעה|המידע הוסר לצמיתות/)
  const backupClaim = /מחיקה מגיבויים/g
  let backupHits = 0
  let backupMatch = backupClaim.exec(html)
  while (backupMatch) {
    backupHits += 1
    expect(html.slice(Math.max(0, backupMatch.index - 60), backupMatch.index))
      .toMatch(/(אינה|אינו|אין|ללא|לא)\s/)
    backupMatch = backupClaim.exec(html)
  }
  expect(backupHits).toBeGreaterThan(0)
  // "עומד בדרישות הדין" is deliberately excluded from that check: it appears
  // un-negated in the FAQ question itself, which asks whether the template
  // makes an organisation compliant. The denial in its answer is asserted
  // directly instead, which is what actually has to be true.
  expect(html).toContain('האם התבנית הופכת את הארגון לעומד בדרישות הדין')
  expect(html).toContain('ואינה הופכת ארגון לעומד בדרישות הדין')
  expect(html).toContain('application/ld+json')

  // The neighbours this template was screened against and links to are real
  // catalog entries, not invented slugs. Both are served upstream and
  // 404 on this disposable stack, so they are proved against the checked-in
  // catalog status rather than by fetching pages it cannot serve.
  const catalogStatus = readFileSync(new URL('../../../api/resources/data/forms/templates/catalog-status.csv', import.meta.url), 'utf8')
  for (const neighbour of [
    'subscription-cancellation-request-form-template',
    'customer-information-update-form-template',
  ]) {
    expect(catalogStatus).toContain(`,${neighbour},`)
    expect(catalogStatus).not.toContain(`,${neighbour},,`)
    expect(html).toContain(neighbour)
  }
  const sitemap = await request.get(`${baseURL}/sitemap.xml`)
  if (sitemap.ok()) expect(await sitemap.text()).toContain(`/templates/${slug}`)

  await page.goto(`/templates/${slug}`)
  await expect(page).toHaveTitle(/טופס בקשה לעיון, תיקון או מחיקה של מידע אישי/)
  await dismissOverlays(page)
  await expect(page.locator('#pd-request-type')).toBeVisible({ timeout: 60_000 })
  await fillRequest(page, 0)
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

  // Three requests are three different people, so each gets its own browser
  // context. Formy deliberately restores an unfinished submission to the
  // browser that started it; sharing one context between requesters would test
  // that feature instead of the template, and would make the blank-start check
  // below a race against it.
  for (const index of [0, 1, 2]) {
    const context = await browser.newContext({ viewport: index === 0 ? { width: 390, height: 844 } : { width: 1280, height: 900 } })
    const client = await context.newPage()
    await client.goto(`${baseURL}/forms/${form.slug}`)
    await hydrated(client)
    await expect(client.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // Every request starts blank. Nothing carries over from the previous
    // requester, and the acknowledgement is never pre-ticked.
    for (const id of [
      'pd-requester-name', 'pd-contact-email', 'pd-account-reference',
      'pd-scope-description', 'pd-agent-name', 'pd-subject-reference',
      'pd-additional-details',
    ]) {
      await expect(input(client, id)).toHaveValue('')
    }
    await expect(client.locator('input[type="checkbox"][id="pd-followup-ack"]')).not.toBeChecked()
    // Keyboard access: the acknowledgement can be reached and set without a
    // pointer, which is the control a requester must not be able to skip.
    if (index === 0) {
      await client.locator('input[type="checkbox"][id="pd-followup-ack"]').focus()
      await client.keyboard.press('Space')
      await expect(client.locator('input[type="checkbox"][id="pd-followup-ack"]')).toBeChecked()
      await client.keyboard.press('Space')
      await expect(client.locator('input[type="checkbox"][id="pd-followup-ack"]')).not.toBeChecked()
    }
    await fillRequest(client, index)
    expect(await client.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (index === 0) {
      await test.info().attach('personal-data-deletion-request-mobile-rtl.png', {
        body: await client.screenshot({ fullPage: true }), contentType: 'image/png',
      })
    }
    const submitted = client.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await client.getByRole('button', { name: 'שליחת הבקשה', exact: true }).click()
    const result = await submitted
    expect(result.ok(), await result.text()).toBe(true)
    // The success screen says the request was received, denies deletion and
    // names where the real answer will come from. The reply lands before the
    // page swaps, so the confirmation container is awaited rather than its
    // copy being demanded within one action timeout.
    await expect(client.locator('.form-success-page')).toBeVisible({ timeout: 30_000 })
    await expect(client.getByText('הבקשה התקבלה ונרשמה', { exact: false })).toBeVisible()
    await expect(client.getByText('שליחת הטופס לא מחקה, לא תיקנה ולא מסרה שום מידע', { exact: false })).toBeVisible()
    await expect(client.getByText('התשובה תגיע מאיש הקשר לפרטיות שמופיע בראש הטופס', { exact: false })).toBeVisible()
    await expect(client.getByText('ייתכן שתידרש פנייה נוספת אליכם לבירור זהות או היקף', { exact: false })).toBeVisible()

    if (!index) {
      const validPayload = result.request().postDataJSON()
      // Requiredness is proved against the running API, not read off the file.
      const missing = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' }, data: { 'pd-requester-name': '' },
      })
      expect(missing.status()).toBe(422)
      const errors = Object.fromEntries(
        Object.entries((await missing.json()).errors).map(([key, value]) => [key.split('.')[0], value]),
      )
      for (const id of requiredIds) expect(errors).toHaveProperty(id)
      // Nothing beyond the answerable minimum is demanded, so asking for
      // privacy help never costs more data than answering the request needs.
      for (const id of optionalIds) expect(errors).not.toHaveProperty(id)

      // A former customer holding nothing but a contact address files a
      // complete request: no account reference, no service, no location guess,
      // no period, no reason, no agent fields and no notes.
      const minimal = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: {
          ...Object.fromEntries(optionalIds.map(id => [id, null])),
          'pd-requester-name': 'מיכל בדיונית',
          'pd-contact-email': 'michal.synthetic@example.test',
          // The API accepts either an option id or its name, and the name is
          // what the export has to show, so each choice is sent as it reads.
          'pd-relationship': 'השארתי פרטים בטופס או בפנייה',
          'pd-request-type': 'עיון במידע שמוחזק עליי',
          'pd-scope-description': 'השארתי פרטים בטופס יצירת קשר ואיני יודעת מה נשמר. אבקש לדעת לפני שאחליט מה לבקש.',
          'pd-submitting-as': 'בשמי',
          'pd-followup-ack': true,
          'pd-request-date': validPayload['pd-request-date'],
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
  const nameColumn = header.indexOf('שם מלא')
  expect(nameColumn).toBeGreaterThanOrEqual(0)
  const rowFor = (name: string) => {
    const matches = table.slice(1).filter(row => row[nameColumn] === name)
    expect(matches).toHaveLength(1)
    return matches[0]
  }
  const formerCustomer = rowFor('דנה בדיונית')
  const agentRequest = rowFor('אבנר בדיוני')
  const marketingOptOut = rowFor('יעל בדיונית')
  const minimalRow = rowFor('מיכל בדיונית')

  const typeColumn = header.indexOf('סוג הבקשה')
  const scopeColumn = header.indexOf('תיאור הבקשה במילים שלכם')
  const referenceColumn = header.indexOf('מזהה חשבון, הזמנה או לקוח')
  const relationshipColumn = header.indexOf('מה הקשר שלכם לארגון')
  const submittingAsColumn = header.indexOf('בשם מי מוגשת הבקשה')
  const agentNameColumn = header.indexOf('שם המגיש/ה, אם אינו/ה בעל/ת המידע')
  const agentRelationshipColumn = header.indexOf('מהות הקשר לאדם שהמידע נוגע אליו')
  const subjectColumn = header.indexOf('כיצד מזוהה האדם שהמידע נוגע אליו')
  const reasonColumn = header.indexOf('סיבת הבקשה')
  const locationsColumn = header.indexOf('היכן לדעתכם נמצא המידע')
  const ackColumn = header.indexOf('אישור שהבנתי שהטופס רושם בקשה בלבד')
  const emailColumn = header.indexOf('כתובת דואר אלקטרוני לתשובה')
  const columns = [
    typeColumn, scopeColumn, referenceColumn, relationshipColumn, submittingAsColumn,
    agentNameColumn, agentRelationshipColumn, subjectColumn, reasonColumn,
    locationsColumn, ackColumn, emailColumn,
  ]
  for (const column of columns) expect(column).toBeGreaterThanOrEqual(0)
  expect(new Set(columns).size).toBe(columns.length)

  // There is no column that could carry an identity document, a password or a
  // payment detail out of the system.
  for (const banned of ['תעודת זהות', 'דרכון', 'סיסמה', 'צילום מסמך', 'אמצעי תשלום']) {
    expect(header).not.toContain(banned)
  }
  // No column claims an outcome. Nothing in this export can say "deleted".
  for (const banned of ['סטטוס מחיקה', 'המידע נמחק', 'תאריך מחיקה', 'אומת']) {
    expect(header).not.toContain(banned)
  }

  // A former customer with only a contact address exports as a complete
  // request whose account reference is genuinely empty, not invented.
  expect(formerCustomer[typeColumn]).toBe('מחיקת כל המידע האישי שמוחזק עליי')
  expect(formerCustomer[referenceColumn]).toBe('')
  expect(formerCustomer[relationshipColumn]).toBe('לקוח/ה בעבר')
  expect(formerCustomer[submittingAsColumn]).toBe('בשמי')
  expect(formerCustomer[agentNameColumn]).toBe('')
  expect(formerCustomer[reasonColumn]).toBe('')
  expect(formerCustomer[emailColumn]).toBe('dana.synthetic@example.test')
  expect(formerCustomer[ackColumn]).not.toBe('')

  // The decisive assertion: the agent request exports as an agent request that
  // was recorded, with the relationship stated and nothing approving it. There
  // is no verification column and no outcome column, so the row cannot read as
  // a request that triggered deletion.
  expect(agentRequest[submittingAsColumn]).toBe('כמייצג/ת משפטי/ת')
  expect(agentRequest[agentNameColumn]).toContain('עורך דין')
  expect(agentRequest[agentRelationshipColumn]).toBe('מייצג משפטי של מבקש הבקשה')
  expect(agentRequest[subjectColumn]).toBe('client.synthetic@example.test')
  expect(agentRequest[typeColumn]).toBe('מחיקת מידע מסוים בלבד')
  expect(agentRequest[relationshipColumn]).toBe('לא ידוע לי כיצד המידע הגיע אליכם')
  // Nothing from the first request leaked into it: its own scope, its own
  // reference state and its own contact address are stored separately.
  expect(agentRequest[scopeColumn]).not.toBe(formerCustomer[scopeColumn])
  expect(agentRequest[emailColumn]).toBe('avner.synthetic@example.test')
  expect(agentRequest[scopeColumn]).toContain('להותיר רשומות חשבונאיות')

  // A marketing opt-out is stored as a marketing opt-out and never as deletion.
  expect(marketingOptOut[typeColumn]).toBe('הפסקת דיוור ופניות שיווקיות בלבד')
  expect(marketingOptOut[typeColumn]).not.toContain('מחיקת')
  expect(marketingOptOut[relationshipColumn]).toBe('נרשמתי לדיוור בלבד')
  expect(marketingOptOut[locationsColumn]).toBe('אינני יודע/ת')
  expect(marketingOptOut[agentNameColumn]).toBe('')

  // The API-only record proves the same without a browser: a request filed with
  // nothing but a name, a reply address and a description still stores as a
  // complete, answerable request.
  expect(minimalRow[typeColumn]).toBe('עיון במידע שמוחזק עליי')
  expect(minimalRow[referenceColumn]).toBe('')
  expect(minimalRow[locationsColumn]).toBe('')
  expect(minimalRow[reasonColumn]).toBe('')
  expect(minimalRow[agentNameColumn]).toBe('')
  expect(minimalRow[subjectColumn]).toBe('')
  expect(minimalRow[scopeColumn]).toContain('אבקש לדעת לפני שאחליט מה לבקש')

  // Three of the four rows are not a full-deletion request, and none of the
  // four is a record of data that was deleted.
  const requestTypes = [formerCustomer, agentRequest, marketingOptOut, minimalRow].map(row => row[typeColumn])
  expect(new Set(requestTypes).size).toBe(4)
  expect(requestTypes.filter(value => value === 'מחיקת כל המידע האישי שמוחזק עליי')).toHaveLength(1)
  expect(csv).not.toContain('המידע נמחק')
  expect(csv).not.toMatch(/נמחק בהצלחה|המחיקה בוצעה/)

  await test.info().attach('personal-data-deletion-request-export.csv', {
    body: Buffer.from(csv, 'utf8'), contentType: 'text/csv',
  })
})
