import { expect, test, type Page } from '@playwright/test'

// Runs against a disposable local worktree stack seeded from the checked-in local catalog.
const slug = 'event-exhibitor-application-form-template'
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
 * The two independent synthetic cases the ticket requires. They are opposites on
 * purpose: a standard small stand that needs nothing from the organizer and can
 * be judged on fit alone, and an exhibitor whose raised power draw has to go to
 * technical review before any location can be assigned. An application form that
 * cannot tell these apart hands the organizer a surprise on build-up day.
 */
const applications = [
  {
    reference: 'EXH-DEMO-401',
    eventName: 'יריד יוצרים בדיוני',
    edition: 'מהדורת סתיו 2026',
    day: '18' as string | null,
    businessName: 'ריבות הבית הבדיוני',
    businessType: 'עוסק מורשה או עוסק פטור',
    businessNumber: '000000000',
    website: 'https://example.test/jam',
    contactName: 'נעמי בדיונית',
    contactEmail: 'exhibitor-401@example.test',
    contactPhone: '0501234567',
    participation: 'זו הפעם הראשונה שלנו באירוע הזה',
    categories: ['מזון ומשקאות', 'חקלאות ותוצרת מקומית'],
    offering: 'ריבות ביתיות בצנצנות סגורות, שלושה טעמים, כולל מארזי מתנה.',
    activities: ['מכירה ישירה במקום'],
    food: 'מזון ארוז וסגור בלבד',
    foodNote: null as string | null,
    restricted: 'אין פריטים הדורשים טיפול מיוחד',
    restrictedNote: null as string | null,
    boothSize: 'עד 4 מטר רבוע',
    boothArea: '4',
    boothType: 'שולחן בלבד ללא מבנה',
    locations: ['אין לנו העדפת מיקום'],
    flexibility: 'גמישים לחלוטין לגבי המיקום',
    adjacency: null as string | null,
    power: 'לא נדרש חשמל בדוכן',
    watts: null as string | null,
    powerEquipment: null as string | null,
    internet: 'לא נדרש אינטרנט',
    water: 'לא נדרשים מים או ניקוז',
    equipment: ['שולחן', 'כיסאות'],
    ownEquipment: 'מפה, מתלה תצוגה קטן.',
    setup: 'הקמה בשעות ההקמה הרגילות',
    setupHours: '1',
    vehicle: 'רכב פרטי לפריקה ויציאה',
    teardown: 'פירוק מיד בתום האירוע',
    onsiteName: 'נעמי בדיונית',
    onsitePhone: '0501234567',
    staff: '2',
    special: null as string | null,
    insurance: 'יש פוליסת צד שלישי בתוקף',
    permits: 'כל האישורים הנדרשים בידינו',
    terms: 'קראנו את גרסת תנאי ההשתתפות שפורסמה לאירוע',
    notes: null as string | null,
  },
  {
    reference: 'EXH-DEMO-402',
    eventName: 'יריד יוצרים בדיוני',
    edition: null as string | null,
    day: null as string | null,
    businessName: 'ציוד קפה בדיוני בעמ',
    businessType: 'חברה בע"מ',
    businessNumber: null as string | null,
    website: null as string | null,
    contactName: 'איתי בדיוני',
    contactEmail: 'exhibitor-402@example.test',
    contactPhone: '0537654321',
    participation: 'לא ידוע לנו אם העסק השתתף בעבר',
    categories: ['טכנולוגיה ומוצרי חשמל', 'מזון ומשקאות'],
    offering: 'מכונות אספרסו מקצועיות ומטחנות, כולל הדגמה חיה וטחינה במקום.',
    activities: ['הדגמת מוצר או שירות', 'טעימות או חלוקת דוגמיות', 'קבלת הזמנות לאספקה מאוחרת'],
    food: 'הכנה, חימום או טעימות במקום',
    foodNote: 'טחינה וחליטה במקום, כוסות טעימה חד פעמיות בלבד.',
    restricted: 'ציוד כבד, מכונות או מתקן גבוה',
    restrictedNote: 'מכונת אספרסו דו ראשית, כ-70 קילוגרם, על שולחן מוגבר.',
    boothSize: 'כ-12 מטר רבוע',
    boothArea: '12',
    boothType: 'מבנה עצמאי שאנחנו מביאים',
    locations: ['קרוב לנקודת חשמל', 'קרוב לפריקה ולחניה'],
    flexibility: 'המיקום קריטי לאופי הפעילות',
    adjacency: 'עדיף להתרחק מאזור עם רעש גבוה כדי שאפשר יהיה לדבר עם מבקרים.',
    power: 'הספק מוגבר - נדרשת בדיקה טכנית',
    watts: '4500',
    powerEquipment: 'מכונת אספרסו, מטחנה, שני גופי תאורה.',
    internet: 'רשת אלחוטית לסליקת תשלומים',
    water: 'נדרשים מים וניקוז',
    equipment: ['מפצל חשמל או כבל מאריך', 'תאורה נקודתית'],
    ownEquipment: 'שולחן מוגבר, מסך תצוגה, מכשיר סליקה.',
    setup: 'הקמה בערב שלפני האירוע',
    setupHours: '3',
    vehicle: 'רכב מסחרי לפריקה ויציאה',
    teardown: 'פירוק למחרת בבוקר',
    onsiteName: 'רות בדיונית',
    onsitePhone: '0549876543',
    staff: '3',
    special: 'נדרשת גישה נוחה לעגלת ציוד מהפריקה עד הדוכן.',
    insurance: 'הפוליסה בתהליך הפקה',
    permits: 'לא ידוע לנו אילו אישורים נדרשים',
    terms: 'טרם קיבלנו את תנאי ההשתתפות',
    notes: 'נשמח לדעת מה ההספק המרבי שניתן להקצות לפני שנסגור את רשימת הציוד.',
  },
]

async function fillApplication(page: Page, index: number) {
  const data = applications[index]
  await input(page, 'exhibitor-application-reference').fill(data.reference)
  await input(page, 'exhibitor-event-name').fill(data.eventName)
  if (data.edition) await input(page, 'exhibitor-event-edition').fill(data.edition)
  if (data.day) await pickDate(page, 'exhibitor-event-date', data.day)
  await input(page, 'exhibitor-business-name').fill(data.businessName)
  await choose(page, data.businessType)
  if (data.businessNumber) await input(page, 'exhibitor-business-number').fill(data.businessNumber)
  if (data.website) await input(page, 'exhibitor-website').fill(data.website)
  await input(page, 'exhibitor-contact-name').fill(data.contactName)
  await input(page, 'exhibitor-contact-email').fill(data.contactEmail)
  await input(page, 'exhibitor-contact-phone').fill(data.contactPhone)
  await choose(page, data.participation)
  await chooseMany(page, 'exhibitor-offering-categories', data.categories)
  await input(page, 'exhibitor-offering-description').fill(data.offering)
  await chooseMany(page, 'exhibitor-activity-type', data.activities)
  await choose(page, data.food)
  if (data.foodNote) await input(page, 'exhibitor-food-note').fill(data.foodNote)
  await choose(page, data.restricted)
  if (data.restrictedNote) await input(page, 'exhibitor-restricted-note').fill(data.restrictedNote)
  // Everything below is a request. Nothing here allocates or reserves anything.
  await choose(page, data.boothSize)
  if (data.boothArea) await input(page, 'exhibitor-booth-area-sqm').fill(data.boothArea)
  await choose(page, data.boothType)
  await chooseMany(page, 'exhibitor-location-preference', data.locations)
  await choose(page, data.flexibility)
  if (data.adjacency) await input(page, 'exhibitor-adjacency-request').fill(data.adjacency)
  await choose(page, data.power)
  if (data.watts) await input(page, 'exhibitor-power-load-watts').fill(data.watts)
  if (data.powerEquipment) await input(page, 'exhibitor-power-equipment').fill(data.powerEquipment)
  await choose(page, data.internet)
  await choose(page, data.water)
  await chooseMany(page, 'exhibitor-equipment-requested', data.equipment)
  if (data.ownEquipment) await input(page, 'exhibitor-equipment-own').fill(data.ownEquipment)
  await choose(page, data.setup)
  if (data.setupHours) await input(page, 'exhibitor-setup-duration-hours').fill(data.setupHours)
  await choose(page, data.vehicle)
  await choose(page, data.teardown)
  await input(page, 'exhibitor-onsite-contact-name').fill(data.onsiteName)
  await input(page, 'exhibitor-onsite-contact-phone').fill(data.onsitePhone)
  if (data.staff) await input(page, 'exhibitor-staff-count').fill(data.staff)
  if (data.special) await input(page, 'exhibitor-special-requirements').fill(data.special)
  await choose(page, data.insurance)
  await choose(page, data.permits)
  await choose(page, data.terms)
  await page.locator('input[type="checkbox"][id="exhibitor-pending-acknowledgement"]').check()
  if (data.notes) await input(page, 'exhibitor-notes').fill(data.notes)
}

function expectApplicationDefaults(form) {
  expect(form.properties).toHaveLength(52)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(52)
  expect(form.properties.every(field => field.id.startsWith('exhibitor-'))).toBe(true)
  expect(form.properties.filter(field => field.required)).toHaveLength(28)
  const byId = id => form.properties.find(field => field.id === id)
  // What an organizer cannot judge fit, capacity or build-up day without.
  for (const id of [
    'exhibitor-offering-description', 'exhibitor-booth-size-preference', 'exhibitor-booth-type',
    'exhibitor-power-needed', 'exhibitor-setup-window', 'exhibitor-teardown-timing',
    'exhibitor-onsite-contact-name', 'exhibitor-onsite-contact-phone',
  ]) {
    expect(byId(id).required).toBe(true)
  }
  // Raised power is a review trigger, and its detail fields stay optional so an
  // exhibitor who does not know the load is never forced to invent one.
  expect(byId('exhibitor-power-needed').select.options.map(option => option.id)).toEqual([
    'power-none', 'power-standard', 'power-high', 'power-unknown',
  ])
  for (const id of ['exhibitor-power-load-watts', 'exhibitor-power-equipment', 'exhibitor-booth-area-sqm']) {
    expect(byId(id).required).toBe(false)
  }
  // Unknown stays recordable across the declaration fields.
  expect(byId('exhibitor-insurance-declaration').select.options.map(option => option.id)).toContain('insurance-unknown')
  expect(byId('exhibitor-permits-declaration').select.options.map(option => option.id)).toContain('permits-unknown')
  expect(byId('exhibitor-terms-version').select.options.map(option => option.id)).toContain('terms-not-received')
  // The applicant must actively confirm the pending state.
  expect(byId('exhibitor-pending-acknowledgement')).toMatchObject({ type: 'checkbox', required: true })
  // The unsigned, upload-free path stays usable on a plan without file upload.
  expect(byId('exhibitor-signature')).toMatchObject({ type: 'signature', required: false })
  expect(form.properties.filter(field => field.type === 'files').every(field => field.required === false)).toBe(true)
  for (const id of ['exhibitor-booth-area-sqm', 'exhibitor-staff-count', 'exhibitor-power-load-watts']) {
    expect(byId(id).min_value).toBe(0)
  }
  expect(form.layout_rtl).toBe(true)
  expect(form.auto_save).toBe(false)
  expect(form.enable_partial_submissions).toBe(false)
}

test('publishes the exhibitor application and captures a standard stand and a raised-power request that stays pending', async ({ page, browser, request, baseURL }) => {
  const catalog = await request.get(`${apiBase}/templates?summary=true`)
  expect(catalog.ok()).toBe(true)
  expect((await catalog.json()).map(template => template.slug)).toContain(slug)
  const detail = await request.get(`${apiBase}/templates/${slug}`)
  expect(detail.ok()).toBe(true)
  const source = await detail.json()
  expect(source.structure.properties).toHaveLength(52)
  expect(source.types).toEqual(['application_forms', 'registration_forms'])
  expect(source.industries).toEqual(['event_forms', 'event_planning_forms'])

  const ssr = await request.get(`${baseURL}/templates/${slug}`)
  expect(ssr.ok()).toBe(true)
  const html = await ssr.text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('הבקשה אינה הקצאת דוכן ואינה אישור חשמל, מיקום או שירות')
  expect(html.match(/<title>(.*?)<\/title>/)?.[1]).toBe('טופס בקשת דוכן למציגים | תבנית הרשמת מציגים ליריד - Formy')
  expect(html.match(/<link[^>]*rel="canonical"[^>]*>/)?.[0]).toContain(`href="${baseURL}/templates/${slug}"`)
  expect(html).not.toMatch(/name="robots" content="[^"]*noindex/)
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1]!
  expect(description).toContain('דוכן')
  // Served meta must stay inside the desktop SERP snippet budget Google truncates at.
  expect(description.length).toBeLessThanOrEqual(160)
  expect(html.match(/<meta property="og:url"[^>]*>/)?.[0]).toContain(`${baseURL}/templates/${slug}`)
  expect(JSON.parse(html.match(/<script[^>]*data-hid="template-faq-jsonld"[^>]*>(.*?)<\/script>/)?.[1]!).mainEntity).toHaveLength(5)
  expect(html).toContain('href="/templates/types/application_forms"')
  // The distinct neighbours are linked and actually reachable, not invented.
  for (const related of [
    'vendor-registration-form-template',
    'business-event-registration-form-template',
    'event-sponsorship-proposal-form-template',
    'venue-rental-request-form-template',
  ]) {
    expect(html).toContain(`/templates/${related}`)
    expect((await request.get(`${baseURL}/templates/${related}`)).ok()).toBe(true)
  }
  const sitemap = await request.get(`${baseURL}/sitemap.xml`)
  if (sitemap.ok()) expect(await sitemap.text()).toContain(`/templates/${slug}`)

  await page.goto(`/templates/${slug}`)
  await expect(page).toHaveTitle(/טופס בקשת דוכן למציגים/)
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /מציגים/)
  await dismissOverlays(page)
  await expect(page.locator('#exhibitor-offering-description')).toBeVisible({ timeout: 60_000 })
  await input(page, 'exhibitor-event-name').focus()
  await page.keyboard.press('Tab')
  await expect(input(page, 'exhibitor-event-edition')).toBeFocused()
  await fillApplication(page, 0)
  await page.getByRole('button', { name: 'שליחת בקשת הדוכן', exact: true }).click()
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
  expectApplicationDefaults(form)
  expect(form.visibility).toBe('public')
  expect(createdResponse.request().postDataJSON().template_source.slug).toBe(slug)
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  expectApplicationDefaults(await (await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })).json())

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
    // Every application starts blank: a second exhibitor is a new record, and
    // the pending acknowledgement is never pre-ticked for the applicant.
    for (const id of ['exhibitor-application-reference', 'exhibitor-offering-description', 'exhibitor-power-load-watts']) {
      await expect(input(client, id)).toHaveValue('')
    }
    await expect(client.locator('input[type="checkbox"][id="exhibitor-pending-acknowledgement"]')).not.toBeChecked()
    await fillApplication(client, index)
    expect(await client.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (index === 1) {
      await test.info().attach('exhibitor-application-mobile-rtl.png', {
        body: await client.screenshot({ fullPage: true }), contentType: 'image/png',
      })
    }
    const submitted = client.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await client.getByRole('button', { name: 'שליחת בקשת הדוכן', exact: true }).click()
    const result = await submitted
    expect(result.ok()).toBe(true)
    // The completion text must describe a pending application, never a booth.
    await expect(client.getByText('ממתינה לבדיקת המפיק ואינה מאושרת', { exact: false })).toBeVisible()
    await expect(client.getByText('אינה הקצאת דוכן', { exact: false })).toBeVisible()
    await expect(client.getByText('אינה שריון מיקום או שטח', { exact: false })).toBeVisible()
    await expect(client.getByText('אינה אישור חשמל או תשתית', { exact: false })).toBeVisible()

    if (!index) {
      const validPayload = result.request().postDataJSON()
      // A negative wattage is rejected by the actual API, not just the UI.
      const negative = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: { ...validPayload, 'exhibitor-power-load-watts': -1 },
      })
      expect(negative.status()).toBe(422)
      expect((await negative.json()).errors).toHaveProperty('exhibitor-power-load-watts')
      // Zero staff on site is a legitimate answer for a self-service stand.
      // Give it its own reference so it cannot be confused with a UI submission.
      expect((await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: { ...validPayload, 'exhibitor-application-reference': 'EXH-DEMO-000', 'exhibitor-staff-count': 0 },
      })).ok()).toBe(true)
      const missing = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' }, data: { 'exhibitor-contact-email': 'not-an-email' },
      })
      expect(missing.status()).toBe(422)
      const errors = (await missing.json()).errors
      for (const field of form.properties.filter(field => field.required)) expect(errors).toHaveProperty(field.id)
      // Optional fields, including the upload, the signature and every detail
      // field that depends on an unresolved answer, are never forced.
      for (const id of [
        'exhibitor-documents', 'exhibitor-signature', 'exhibitor-event-date',
        'exhibitor-power-load-watts', 'exhibitor-power-equipment', 'exhibitor-booth-area-sqm',
        'exhibitor-food-note', 'exhibitor-restricted-note', 'exhibitor-adjacency-request',
        'exhibitor-location-preference', 'exhibitor-special-requirements',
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
  // Values legitimately contain commas (offerings and equipment are free text)
  // and headers are quoted, so the export is parsed properly rather than split.
  const table = parseCsv(csv)
  const header = table[0].map(cell => cell.replace(/^\ufeff/, ''))
  // Match on the reference column itself rather than anywhere in the row, so a
  // reference quoted inside free-text notes can never select the wrong record.
  const referenceColumn = header.indexOf('מזהה הבקשה')
  expect(referenceColumn).toBeGreaterThanOrEqual(0)
  const rowsFor = (reference: string) => table.slice(1).filter(row => row[referenceColumn] === reference)
  for (const reference of ['EXH-DEMO-401', 'EXH-DEMO-402', 'EXH-DEMO-000']) {
    expect(rowsFor(reference)).toHaveLength(1)
  }
  const standardRow = rowsFor('EXH-DEMO-401')[0]
  const raisedPowerRow = rowsFor('EXH-DEMO-402')[0]
  const standard = standardRow.join(' | ')
  const raisedPower = raisedPowerRow.join(' | ')

  // The standard stand exports as self-sufficient: no power, no water, prepacked
  // food only, fully flexible on location, everything declared complete.
  expect(standard).toContain('לא נדרש חשמל בדוכן')
  expect(standard).toContain('מזון ארוז וסגור בלבד')
  expect(standard).toContain('גמישים לחלוטין לגבי המיקום')
  expect(standard).toContain('כל האישורים הנדרשים בידינו')
  expect(standard).not.toContain('הספק מוגבר - נדרשת בדיקה טכנית')

  // The raised-power request exports its unresolved state as unresolved. Nothing
  // invented an approved supply, a licence or a set of received terms.
  expect(raisedPower).toContain('הספק מוגבר - נדרשת בדיקה טכנית')
  expect(raisedPower).toContain('הכנה, חימום או טעימות במקום')
  expect(raisedPower).toContain('המיקום קריטי לאופי הפעילות')
  expect(raisedPower).toContain('לא ידוע לנו אילו אישורים נדרשים')
  expect(raisedPower).toContain('טרם קיבלנו את תנאי ההשתתפות')
  expect(raisedPower).not.toContain('כל האישורים הנדרשים בידינו')

  // The requested footprint, the requested utility and the declarations are
  // separate columns, so a request is never read back as an allocation.
  const powerColumn = header.indexOf('צריכת חשמל בדוכן')
  const sizeColumn = header.indexOf('גודל דוכן מבוקש')
  const areaColumn = header.indexOf('שטח מבוקש במטר רבוע')
  const insuranceColumn = header.indexOf('ביטוח צד שלישי')
  for (const column of [powerColumn, sizeColumn, areaColumn, insuranceColumn]) {
    expect(column).toBeGreaterThanOrEqual(0)
  }
  expect(new Set([powerColumn, sizeColumn, areaColumn, insuranceColumn]).size).toBe(4)
  expect(standardRow[powerColumn]).toBe('לא נדרש חשמל בדוכן')
  expect(standardRow[sizeColumn]).toBe('עד 4 מטר רבוע')
  expect(standardRow[insuranceColumn]).toBe('יש פוליסת צד שלישי בתוקף')
  expect(raisedPowerRow[powerColumn]).toBe('הספק מוגבר - נדרשת בדיקה טכנית')
  expect(raisedPowerRow[sizeColumn]).toBe('כ-12 מטר רבוע')
  expect(raisedPowerRow[insuranceColumn]).toBe('הפוליסה בתהליך הפקה')
  // The requested area is exported as the number the applicant asked for, in its
  // own column, and never merged into the size band it sits beside.
  expect(raisedPowerRow[areaColumn]).toBe('12')
  expect(raisedPowerRow[areaColumn]).not.toBe(raisedPowerRow[sizeColumn])
  // Optional detail left blank stays blank rather than being filled in for us.
  expect(standardRow[header.indexOf('פירוט הטיפול במזון')]).toBe('')
  expect(standardRow[header.indexOf('הספק מוערך בוואט')]).toBe('')
  expect(standardRow[header.indexOf('בקשת שכנות או הפרדה')]).toBe('')
  await test.info().attach('exhibitor-application-export.csv', { body: csv, contentType: 'text/csv' })

  // The published template itself is unchanged by any of the above.
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(source.structure)
})

test('registration and welcome preserve the selected exhibitor application through first draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`)
  await dismissOverlays(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await hydrated(page)
  await page.locator('input[name="email"]').fill(`exhibitor-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('מפיקת יריד בדיונית')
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
  expectApplicationDefaults(form)
  expect(form.visibility).toBe('draft')
  expect(saved.request().postDataJSON().template_source.slug).toBe(slug)
})
