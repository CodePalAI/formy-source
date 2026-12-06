import { expect, test, type Page } from '@playwright/test'

// Runs against a disposable local worktree stack seeded from the checked-in local catalog.
const slug = 'wedding-planning-brief-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const owned: Array<{ id: number, token: string }> = []

test.setTimeout(180_000)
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

async function dismissOverlays(page: Page) {
  const tour = page.getByRole('button', { name: 'דילוג על הסיור', exact: true })
  if (await tour.isVisible()) await tour.click()
  const consent = page.getByRole('button', { name: 'הכרחיות בלבד', exact: true })
  if (await consent.isVisible()) await consent.click()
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

async function choose(page: Page, name: string) {
  const option = page.getByRole('radio', { name, exact: true })
  await option.focus()
  await page.keyboard.press('Space')
  await expect(option).toHaveAttribute('aria-checked', 'true')
}

async function chooseFromDropdown(page: Page, id: string, value: string) {
  const field = page.locator(`[id="${id}"]`)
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

/**
 * The two independent synthetic cases the ticket requires. They are opposites
 * on purpose: one couple has decided nothing and has booked nobody, the other
 * has a signed venue plus three contracted suppliers and wants day-of
 * coordination only. A brief that cannot tell these apart is useless.
 */
const briefs = [
  {
    reference: 'WED-DEMO-201',
    dateStatus: 'התאריך עדיין לא הוחלט',
    day: null as string | null,
    windowNotes: 'גמישים בין אפריל ליוני, מעדיפים אמצע שבוע.',
    venueStatus: 'עדיין מחפשים מקום',
    venueName: null as string | null,
    area: 'אזור המרכז, עדיין פתוח',
    guests: '180',
    guestCertainty: 'הערכת עבודה שעשויה להשתנות',
    budgetStatus: 'התקציב עדיין לא הוחלט',
    budgetRange: 'טרם נקבע',
    booked: [] as string[],
    open: ['מקום האירוע', 'קייטרינג או מטבח המקום', 'צילום סטילס', 'תקליטן/ית או הגברה', 'עיצוב ופרחים'],
    services: ['הפקה מלאה מהתחלה ועד סוף'],
    engagement: 'לא סוכם דבר - זו פנייה ראשונה',
    priorities: 'אווירה אינטימית, אוכל טוב, ולא לחרוג מהתקציב שייקבע.',
  },
  {
    reference: 'WED-DEMO-202',
    dateStatus: 'תאריך נקבע וסגור מול המקום',
    day: '14',
    windowNotes: null,
    venueStatus: 'מקום נסגר ונחתם',
    venueName: 'אולם בדיוני בע"מ',
    area: 'השרון',
    guests: '220',
    guestCertainty: 'הרשימה כמעט סופית',
    budgetStatus: 'יש טווח תקציב מוסכם',
    budgetRange: '150,000 עד 250,000 ש"ח',
    booked: ['מקום האירוע', 'קייטרינג או מטבח המקום', 'צילום סטילס', 'תקליטן/ית או הגברה'],
    open: ['עיצוב ופרחים', 'הסעות'],
    services: ['ניהול יום האירוע בלבד'],
    engagement: 'התקבלה הצעה שטרם נחתמה',
    priorities: 'שהערב יתנהל בזמן, שהאורחים המבוגרים יגיעו בנוחות, ושלא נצטרך לנהל ספקים בעצמנו.',
  },
]

async function fillBrief(page: Page, index: number) {
  const data = briefs[index]
  await hydrated(page)
  await input(page, 'wedding-brief-reference').fill(data.reference)
  await input(page, 'wedding-partner-a-name').fill('בן זוג בדיוני')
  await input(page, 'wedding-contact-email').fill(`couple-${data.reference.toLowerCase()}@example.test`)
  await input(page, 'wedding-contact-phone').fill('0500000000')
  await choose(page, 'הודעות בוואטסאפ')
  await choose(page, data.dateStatus)
  if (data.day) await pickDate(page, 'wedding-target-date', data.day)
  if (data.windowNotes) await input(page, 'wedding-date-window-notes').fill(data.windowNotes)
  await choose(page, data.venueStatus)
  if (data.venueName) await input(page, 'wedding-venue-name').fill(data.venueName)
  await input(page, 'wedding-event-area').fill(data.area)
  await input(page, 'wedding-guest-count-estimate').fill(data.guests)
  await choose(page, data.guestCertainty)
  await choose(page, data.budgetStatus)
  await chooseFromDropdown(page, 'wedding-budget-range', data.budgetRange)
  await input(page, 'wedding-priorities').fill(data.priorities)
  // Booked suppliers and still-open categories are entered into two separate
  // fields, which is what lets the planner read a contract apart from a wish.
  if (data.booked.length) await chooseMany(page, 'wedding-booked-vendor-categories', data.booked)
  await chooseMany(page, 'wedding-open-vendor-categories', data.open)
  await chooseMany(page, 'wedding-requested-planner-services', data.services)
  await choose(page, data.engagement)
}

function expectBriefDefaults(form) {
  expect(form.properties).toHaveLength(35)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(35)
  expect(form.properties.every(field => field.id.startsWith('wedding-'))).toBe(true)
  expect(form.properties.filter(field => field.required)).toHaveLength(14)
  const byId = id => form.properties.find(field => field.id === id)
  // Booked versus open vendors stay two separate fields on one vocabulary.
  expect(byId('wedding-booked-vendor-categories')).toMatchObject({ type: 'multi_select', required: false })
  expect(byId('wedding-open-vendor-categories')).toMatchObject({ type: 'multi_select', required: false })
  expect(byId('wedding-booked-vendor-categories').multi_select.options.map(option => option.id))
    .toEqual(byId('wedding-open-vendor-categories').multi_select.options.map(option => option.id))
  // A request and an agreed scope are separate required decisions.
  expect(byId('wedding-requested-planner-services')).toMatchObject({ type: 'multi_select', required: true })
  expect(byId('wedding-engagement-status').select.options.map(option => option.id)).toEqual([
    'engagement-none', 'engagement-intro-call', 'engagement-proposal-received',
    'engagement-partial-signed', 'engagement-signed',
  ])
  // Undecided stays recordable, so the dependent detail fields are optional.
  expect(byId('wedding-date-status').select.options.map(option => option.id)).toContain('date-undecided')
  expect(byId('wedding-target-date')).toMatchObject({ type: 'date', required: false })
  expect(byId('wedding-venue-name').required).toBe(false)
  expect(byId('wedding-budget-range').required).toBe(false)
  expect(byId('wedding-guest-count-estimate')).toMatchObject({ type: 'number', min_value: 0 })
  // The unsigned, upload-free path stays usable on a plan without file upload.
  expect(byId('wedding-brief-confirmation')).toMatchObject({ type: 'signature', required: false })
  expect(form.properties.filter(field => field.type === 'files').every(field => field.required === false)).toBe(true)
  expect(form.layout_rtl).toBe(true)
  expect(form.auto_save).toBe(false)
  expect(form.enable_partial_submissions).toBe(false)
}

test('publishes the planning brief and captures an undecided couple and a mostly-booked event', async ({ page, browser, request, baseURL }) => {
  const catalog = await request.get(`${apiBase}/templates?summary=true`)
  expect(catalog.ok()).toBe(true)
  expect((await catalog.json()).map(template => template.slug)).toContain(slug)
  const detail = await request.get(`${apiBase}/templates/${slug}`)
  expect(detail.ok()).toBe(true)
  const source = await detail.json()
  expect(source.structure.properties).toHaveLength(35)
  expect(source.types).toEqual(['questionnaire_templates', 'proposal_forms'])
  expect(source.industries).toEqual(['event_planning_forms'])

  const ssr = await request.get(`${baseURL}/templates/${slug}`)
  expect(ssr.ok()).toBe(true)
  const html = await ssr.text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('בריף תכנון, לא הזמנת ספק')
  expect(html.match(/<title>(.*?)<\/title>/)?.[1]).toBe('שאלון תכנון חתונה | תבנית בריף לזוג ולמפיק - Formy')
  expect(html.match(/<link[^>]*rel="canonical"[^>]*>/)?.[0]).toContain(`href="${baseURL}/templates/${slug}"`)
  expect(html).not.toMatch(/name="robots" content="[^"]*noindex/)
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1]!
  expect(description).toContain('ספקים')
  // Served meta must stay inside the desktop SERP snippet budget Google truncates at.
  expect(description.length).toBeLessThanOrEqual(160)
  expect(html.match(/<meta property="og:url"[^>]*>/)?.[0]).toContain(`${baseURL}/templates/${slug}`)
  expect(JSON.parse(html.match(/<script[^>]*data-hid="template-faq-jsonld"[^>]*>(.*?)<\/script>/)?.[1]!).mainEntity).toHaveLength(4)
  expect(html).toContain('href="/templates/types/questionnaire_templates"')
  // The distinct neighbours are linked and actually reachable, not invented.
  for (const related of [
    'venue-rental-request-form-template',
    'artist-booking-inquiry-form-template',
    'client-inquiry-service-request-form-template',
    'event-sponsorship-proposal-form-template',
  ]) {
    expect(html).toContain(`/templates/${related}`)
    expect((await request.get(`${baseURL}/templates/${related}`)).ok()).toBe(true)
  }
  const sitemap = await request.get(`${baseURL}/sitemap.xml`)
  if (sitemap.ok()) expect(await sitemap.text()).toContain(`/templates/${slug}`)

  await page.goto(`/templates/${slug}`)
  await expect(page).toHaveTitle(/שאלון תכנון חתונה/)
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /תכנון חתונה/)
  await dismissOverlays(page)
  await expect(page.locator('#wedding-priorities')).toBeVisible({ timeout: 60_000 })
  await input(page, 'wedding-partner-a-name').focus()
  await page.keyboard.press('Tab')
  await expect(input(page, 'wedding-partner-b-name')).toBeFocused()
  await fillBrief(page, 0)
  await page.getByRole('button', { name: 'שליחת הבריף', exact: true }).click()
  await expect(page.locator('.template-demo-success')).toBeVisible()

  await page.locator('.template-demo-success a').click()
  await expect(page).toHaveURL(new RegExp(`/register\\?.*template=${slug}`))
  await page.locator(`a[href*="/login?"][href*="template=${slug}"]`).first().click()
  await expect(page.getByRole('heading', { name: 'התחברות ל-Formy', exact: true })).toBeVisible()
  await dismissOverlays(page)
  await page.locator('input[name="email"]').fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const login = page.waitForResponse(response => response.url() === `${apiBase}/login` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const token = (await (await login).json()).token
  await expect(page).toHaveURL(new RegExp(`/forms/create\\?.*template=${slug}`))
  await expect(page.getByTestId('save-form-button')).toBeVisible({ timeout: 90_000 })
  await dismissOverlays(page)
  const created = page.waitForResponse(response => response.url() === `${apiBase}/open/forms` && response.request().method() === 'POST')
  await page.getByTestId('save-form-button').click()
  const createdResponse = await created
  expect(createdResponse.ok()).toBe(true)
  const { form } = await createdResponse.json()
  owned.push({ id: form.id, token })
  expectBriefDefaults(form)
  expect(form.visibility).toBe('public')
  expect(createdResponse.request().postDataJSON().template_source.slug).toBe(slug)
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  expectBriefDefaults(await (await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })).json())

  await page.goto(`/templates/${slug}`)
  await hydrated(page)
  await expect(page.locator(`a[href*="/forms/create?"][href*="template=${slug}"]`).first()).toBeVisible({ timeout: 30_000 })

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const client = await context.newPage()
  for (const index of [0, 1]) {
    if (index === 1) await client.setViewportSize({ width: 390, height: 844 })
    await client.goto(`${baseURL}/forms/${form.slug}`)
    await hydrated(client)
    await expect(client.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // Every brief starts blank: a second event is a new record, never an edit.
    for (const id of ['wedding-brief-reference', 'wedding-priorities', 'wedding-guest-count-estimate']) {
      await expect(input(client, id)).toHaveValue('')
    }
    await fillBrief(client, index)
    expect(await client.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (index === 1) {
      await test.info().attach('wedding-brief-mobile-rtl.png', {
        body: await client.screenshot({ fullPage: true }), contentType: 'image/png',
      })
    }
    const submitted = client.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await client.getByRole('button', { name: 'שליחת הבריף', exact: true }).click()
    const result = await submitted
    expect(result.ok()).toBe(true)
    // The completion text must describe a stored brief, never a booking.
    await expect(client.getByText('הבריף נשמר', { exact: false })).toBeVisible()
    await expect(client.getByText('אינה שריון תאריך', { exact: false })).toBeVisible()

    if (!index) {
      const validPayload = result.request().postDataJSON()
      // A negative guest count is rejected by the actual API, not just the UI.
      const negative = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: { ...validPayload, 'wedding-guest-count-estimate': -1 },
      })
      expect(negative.status()).toBe(422)
      expect((await negative.json()).errors).toHaveProperty('wedding-guest-count-estimate')
      // Zero guests is a legitimate early brief when nothing has been decided.
      // Give it its own reference so it cannot be confused with a UI submission.
      expect((await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: { ...validPayload, 'wedding-brief-reference': 'WED-DEMO-000', 'wedding-guest-count-estimate': 0 },
      })).ok()).toBe(true)
      const missing = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' }, data: { 'wedding-contact-email': 'not-an-email' },
      })
      expect(missing.status()).toBe(422)
      const errors = (await missing.json()).errors
      for (const field of form.properties.filter(field => field.required)) expect(errors).toHaveProperty(field.id)
      // Optional fields, including the upload, the signature and every
      // "not decided yet" detail field, are never forced.
      for (const id of [
        'wedding-brief-confirmation', 'wedding-inspiration-files', 'wedding-target-date',
        'wedding-venue-name', 'wedding-budget-range', 'wedding-booked-vendor-categories',
        'wedding-open-vendor-categories', 'wedding-guest-access-needs',
      ]) {
        expect(errors).not.toHaveProperty(id)
      }
    }
  }
  await context.close()

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(3)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(3)
  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers,
    data: { format: 'csv', columns: Object.fromEntries(form.properties.filter(field => field.type !== 'nf-text').map(field => [field.id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  // Values legitimately contain commas (priorities are free text) and headers
  // are quoted, so the export is parsed properly rather than split on commas.
  const table = parseCsv(csv)
  const header = table[0].map(cell => cell.replace(/^\ufeff/, ''))
  // Match on the reference column itself rather than anywhere in the row, so a
  // reference quoted inside free-text notes can never select the wrong record.
  const referenceColumn = header.indexOf('מזהה הבריף')
  expect(referenceColumn).toBeGreaterThanOrEqual(0)
  const rowsFor = (reference: string) => table.slice(1).filter(row => row[referenceColumn] === reference)
  for (const reference of ['WED-DEMO-201', 'WED-DEMO-202', 'WED-DEMO-000']) {
    expect(rowsFor(reference)).toHaveLength(1)
  }
  const undecided = rowsFor('WED-DEMO-201')[0].join(' | ')
  const booked = rowsFor('WED-DEMO-202')[0].join(' | ')

  // The undecided couple is exported as undecided. Nothing invented a date, a
  // venue or a budget for them, and no supplier is recorded as contracted.
  expect(undecided).toContain('התאריך עדיין לא הוחלט')
  expect(undecided).toContain('עדיין מחפשים מקום')
  expect(undecided).toContain('התקציב עדיין לא הוחלט')
  expect(undecided).toContain('לא סוכם דבר - זו פנייה ראשונה')
  expect(undecided).toContain('הפקה מלאה מהתחלה ועד סוף')
  expect(undecided).not.toContain('אולם בדיוני')
  expect(undecided).not.toContain('התקבלה הצעה שטרם נחתמה')

  // The mostly-booked event exports its signed venue and contracted suppliers,
  // asks for coordination only, and still reports an unsigned proposal.
  expect(booked).toContain('מקום נסגר ונחתם')
  expect(booked).toContain('אולם בדיוני')
  expect(booked).toContain('ניהול יום האירוע בלבד')
  expect(booked).toContain('התקבלה הצעה שטרם נחתמה')
  expect(booked).not.toContain('הפקה מלאה מהתחלה ועד סוף')

  // The two vendor lists are exported as distinct columns, so a booked
  // supplier is never read as an open category or the other way round.
  const bookedColumn = header.indexOf('ספקים שכבר נסגרו')
  const openColumn = header.indexOf('תחומים שעדיין פתוחים')
  expect(bookedColumn).toBeGreaterThanOrEqual(0)
  expect(openColumn).toBeGreaterThanOrEqual(0)
  expect(bookedColumn).not.toBe(openColumn)
  // The mostly-booked event has photography under contract and design still
  // open; the two must not bleed into each other's column.
  const bookedRow = rowsFor('WED-DEMO-202')[0]
  expect(bookedRow[bookedColumn]).toContain('צילום סטילס')
  expect(bookedRow[openColumn]).not.toContain('צילום סטילס')
  expect(bookedRow[openColumn]).toContain('עיצוב ופרחים')
  expect(bookedRow[bookedColumn]).not.toContain('עיצוב ופרחים')
  // The undecided couple has contracted nobody at all.
  expect(rowsFor('WED-DEMO-201')[0][bookedColumn]).toBe('')
  await test.info().attach('wedding-brief-export.csv', { body: csv, contentType: 'text/csv' })

  // The published template itself is unchanged by any of the above.
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(source.structure)
})

test('registration and welcome preserve the selected brief through first draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`)
  await dismissOverlays(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await hydrated(page)
  await page.locator('input[name="email"]').fill(`wedding-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('מפיקת אירועים בדיונית')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const registered = page.waitForResponse(response => response.url() === `${apiBase}/register` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const response = await registered
  expect(response.ok()).toBe(true)
  const token = (await response.json()).token
  await expect(page).toHaveURL(new RegExp(`/welcome\\?.*template=${slug}`))
  await page.getByTestId('welcome-start-selected-template').click()
  await expect(page.getByTestId('save-form-button')).toBeVisible({ timeout: 90_000 })
  await dismissOverlays(page)
  const created = page.waitForResponse(result => result.url() === `${apiBase}/open/forms` && result.request().method() === 'POST')
  await page.keyboard.press(await page.evaluate(() => /Macintosh;/.test(navigator.userAgent) ? 'Meta+s' : 'Control+s'))
  const saved = await created
  expect(saved.ok()).toBe(true)
  const { form } = await saved.json()
  owned.push({ id: form.id, token })
  expectBriefDefaults(form)
  expect(form.visibility).toBe('draft')
  expect(saved.request().postDataJSON().template_source.slug).toBe(slug)
})
