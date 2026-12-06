import { expect, test, type Page } from '@playwright/test'

// Runs against a disposable local worktree stack seeded from the checked-in local catalog.
const slug = 'instrument-calibration-log-form-template'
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
// must name the template itself, not a generic starter.
async function openEditorFromTemplateIntent(page: Page) {
  const predefined = page.getByTestId('create-method-predefined')
  await expect(predefined).toBeVisible({ timeout: 90_000 })
  await expect(predefined).toContainText('טופס רישום כיול מכשירים')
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

// Every radio label in this template is unique across the whole form, so the
// accessible name alone identifies one option.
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

/**
 * Three independent synthetic records. They are deliberately a chain rather than
 * three unrelated rows: a clean periodic check, a check that fails against the
 * tolerance the process owner defined, and a separate later retest that points
 * back at the failure. A calibration log that cannot keep those three apart
 * either loses the failure or lets a retest quietly overwrite it.
 */
const records = [
  {
    recordId: 'CAL-DEMO-701',
    recordType: 'כיול תקופתי לפי תוכנית הארגון',
    previousRecordId: null as string | null,
    day: '12',
    time: '09:30',
    technician: 'דנה בדיונית',
    role: 'טכנאית מדידה',
    body: 'ספק חיצוני או מעבדת כיול',
    instrument: 'מד עובי אולטרסוני בדיוני',
    model: 'UT-100',
    manufacturer: 'יצרן מכשירים בדיוני',
    assetId: 'ASSET-UT-0001',
    location: 'מעבדת בקרת איכות בדיונית',
    status: 'בשימוש שוטף בקו או במעבדה',
    procedure: 'PROC-CAL-014',
    revision: '3',
    procedureOwner: 'נוהל פנימי של הארגון שלנו',
    point: 'נקודת חמישה מילימטר',
    ambient: '21 מעלות, לחות 45 אחוז',
    referenceStandard: 'סט תקני עובי מוסמך בדיוני',
    referenceAssetId: 'REF-STD-77',
    traceability: 'תעודה חיצונית שנמסרה לנו',
    certificateId: 'CERT-EXT-2026-11',
    validUntilDay: '20' as string | null,
    unit: 'מילימטר',
    unitOther: null as string | null,
    expected: '5',
    observed: '5.02',
    toleranceDefined: 'כן, בעל התהליך הגדיר סטייה מותרת',
    toleranceValue: '0.1' as string | null,
    toleranceNote: 'הסטייה המותרת נקבעה על ידי בעל התהליך בנוהל.',
    deviation: '0.02' as string | null,
    additionalReadings: null as string | null,
    uncertainty: 'הוערכה אצלנו כמאית מילימטר.',
    result: 'בתוך הסטייה המותרת שהוגדרה',
    resultBasis: 'ההפרש שחושב ידנית קטן מהסטייה שהוגדרה בנוהל.',
    adjustment: 'לא בוצע כוונון',
    postAdjustment: null as string | null,
    disposition: 'מוחזר לשימוש שוטף',
    affectedWork: null as string | null,
    followup: 'לא נדרש המשך טיפול',
    followupReference: null as string | null,
    nextReviewBasis: 'נגזר מהנוהל או מהוראת היצרן',
    nextReviewDay: '25' as string | null,
    attachmentsNote: null as string | null,
    notes: null as string | null,
  },
  {
    recordId: 'CAL-DEMO-702',
    recordType: 'כיול תקופתי לפי תוכנית הארגון',
    previousRecordId: null as string | null,
    day: '13',
    time: null as string | null,
    technician: 'עידו בדיוני',
    role: null as string | null,
    body: 'צוות פנימי בארגון שלנו',
    instrument: 'מד לחץ בדיוני',
    model: 'PG-40',
    manufacturer: null as string | null,
    assetId: 'ASSET-PG-0042',
    location: 'קו ייצור בדיוני',
    status: 'בשימוש שוטף בקו או במעבדה',
    procedure: 'PROC-CAL-021',
    revision: null as string | null,
    procedureOwner: 'הוראת היצרן של המכשיר',
    point: null as string | null,
    ambient: null as string | null,
    referenceStandard: 'מד לחץ ייחוס בדיוני',
    referenceAssetId: null as string | null,
    traceability: 'רשומת כיול פנימית מתועדת',
    certificateId: null as string | null,
    validUntilDay: null as string | null,
    unit: 'בר',
    unitOther: null as string | null,
    expected: '6',
    observed: '6.9',
    toleranceDefined: 'כן, בעל התהליך הגדיר סטייה מותרת',
    toleranceValue: '0.2' as string | null,
    toleranceNote: null as string | null,
    deviation: '0.9' as string | null,
    additionalReadings: null as string | null,
    uncertainty: null as string | null,
    result: 'חורג מהסטייה המותרת שהוגדרה',
    resultBasis: 'ההפרש שנמדד גדול מהסטייה שהגדיר בעל התהליך.',
    adjustment: 'לא ניתן היה לכוון את המכשיר',
    postAdjustment: null as string | null,
    disposition: 'מושהה עד להחלטת בעל התהליך',
    affectedWork: 'כל המדידות שבוצעו עם המכשיר מאז הבדיקה הקודמת מועברות לבחינה.',
    followup: 'נדרשת בדיקה חוזרת ברשומה נפרדת',
    followupReference: 'WO-DEMO-9001',
    nextReviewBasis: 'טרם נקבע מועד לבדיקה הבאה',
    nextReviewDay: null as string | null,
    attachmentsNote: null as string | null,
    notes: null as string | null,
  },
  {
    recordId: 'CAL-DEMO-703',
    recordType: 'בדיקה חוזרת בעקבות חריגה קודמת',
    previousRecordId: 'CAL-DEMO-702',
    day: '14',
    time: null as string | null,
    technician: 'עידו בדיוני',
    role: null as string | null,
    body: 'ספק חיצוני או מעבדת כיול',
    instrument: 'מד לחץ בדיוני',
    model: 'PG-40',
    manufacturer: null as string | null,
    assetId: 'ASSET-PG-0042',
    location: 'מעבדת ספק בדיונית',
    status: 'חדש או חוזר מתיקון',
    procedure: 'PROC-CAL-021',
    revision: null as string | null,
    procedureOwner: 'הוראת היצרן של המכשיר',
    point: null as string | null,
    ambient: null as string | null,
    referenceStandard: 'מד לחץ ייחוס בדיוני',
    referenceAssetId: null as string | null,
    traceability: 'תעודה חיצונית שנמסרה לנו',
    certificateId: 'CERT-EXT-2026-19',
    validUntilDay: null as string | null,
    unit: 'בר',
    unitOther: null as string | null,
    expected: '6',
    observed: '6.05',
    toleranceDefined: 'כן, בעל התהליך הגדיר סטייה מותרת',
    toleranceValue: '0.2' as string | null,
    toleranceNote: null as string | null,
    deviation: '0.05' as string | null,
    additionalReadings: null as string | null,
    uncertainty: null as string | null,
    result: 'בתוך הסטייה המותרת שהוגדרה',
    resultBasis: 'לאחר כוונון אצל הספק ההפרש קטן מהסטייה שהוגדרה.',
    adjustment: 'בוצע כוונון והמכשיר נמדד שוב',
    postAdjustment: '6.05' as string | null,
    disposition: 'מוחזר לשימוש שוטף',
    affectedWork: null as string | null,
    followup: 'לא נדרש המשך טיפול',
    followupReference: null as string | null,
    nextReviewBasis: 'נקבע על ידי בעל התהליך בארגון',
    nextReviewDay: null as string | null,
    attachmentsNote: null as string | null,
    notes: 'הרשומה הזו אינה משנה את הרשומה החורגת שקדמה לה.',
  },
]

async function fillRecord(page: Page, index: number) {
  const data = records[index]
  await input(page, 'calibration-record-id').fill(data.recordId)
  await choose(page, data.recordType)
  if (data.previousRecordId) await input(page, 'calibration-previous-record-id').fill(data.previousRecordId)
  await pickDate(page, 'calibration-date', data.day)
  if (data.time) await input(page, 'calibration-time').fill(data.time)
  await input(page, 'calibration-technician-name').fill(data.technician)
  if (data.role) await input(page, 'calibration-technician-role').fill(data.role)
  await choose(page, data.body)

  await input(page, 'calibration-instrument-name').fill(data.instrument)
  if (data.model) await input(page, 'calibration-instrument-model').fill(data.model)
  if (data.manufacturer) await input(page, 'calibration-instrument-manufacturer').fill(data.manufacturer)
  await input(page, 'calibration-asset-id').fill(data.assetId)
  await input(page, 'calibration-location').fill(data.location)
  await choose(page, data.status)

  await input(page, 'calibration-procedure-reference').fill(data.procedure)
  if (data.revision) await input(page, 'calibration-procedure-revision').fill(data.revision)
  await choose(page, data.procedureOwner)
  if (data.point) await input(page, 'calibration-measurement-point').fill(data.point)
  if (data.ambient) await input(page, 'calibration-ambient-conditions').fill(data.ambient)

  await input(page, 'calibration-reference-standard').fill(data.referenceStandard)
  if (data.referenceAssetId) await input(page, 'calibration-reference-asset-id').fill(data.referenceAssetId)
  await choose(page, data.traceability)
  if (data.certificateId) await input(page, 'calibration-reference-certificate-id').fill(data.certificateId)
  if (data.validUntilDay) await pickDate(page, 'calibration-reference-valid-until', data.validUntilDay)

  await chooseFromDropdown(page, 'calibration-measurement-unit', data.unit)
  if (data.unitOther) await input(page, 'calibration-unit-other').fill(data.unitOther)
  await input(page, 'calibration-expected-value').fill(data.expected)
  await input(page, 'calibration-observed-value').fill(data.observed)
  await choose(page, data.toleranceDefined)
  if (data.toleranceValue) await input(page, 'calibration-tolerance-value').fill(data.toleranceValue)
  if (data.toleranceNote) await input(page, 'calibration-tolerance-note').fill(data.toleranceNote)
  if (data.deviation) await input(page, 'calibration-deviation-value').fill(data.deviation)
  if (data.additionalReadings) await input(page, 'calibration-additional-readings').fill(data.additionalReadings)
  if (data.uncertainty) await input(page, 'calibration-uncertainty-note').fill(data.uncertainty)

  await choose(page, data.result)
  await input(page, 'calibration-result-basis').fill(data.resultBasis)
  await choose(page, data.adjustment)
  if (data.postAdjustment) await input(page, 'calibration-post-adjustment-value').fill(data.postAdjustment)
  await choose(page, data.disposition)
  if (data.affectedWork) await input(page, 'calibration-affected-work-note').fill(data.affectedWork)

  await choose(page, data.followup)
  if (data.followupReference) await input(page, 'calibration-followup-reference').fill(data.followupReference)
  await choose(page, data.nextReviewBasis)
  if (data.nextReviewDay) await pickDate(page, 'calibration-next-review-date', data.nextReviewDay)
  if (data.attachmentsNote) await input(page, 'calibration-attachments-note').fill(data.attachmentsNote)
  await page.locator('input[type="checkbox"][id="calibration-record-acknowledgement"]').check()
  if (data.notes) await input(page, 'calibration-notes').fill(data.notes)
}

function expectCalibrationDefaults(form) {
  expect(form.properties).toHaveLength(55)
  const ids = form.properties.map(field => field.id)
  expect(new Set(ids).size).toBe(55)
  expect(ids.every(id => id.startsWith('calibration-'))).toBe(true)
  const byId = id => form.properties.find(field => field.id === id)

  // Twenty-four answers are what makes a row a usable record rather than a note.
  expect(form.properties.filter(field => field.required)).toHaveLength(24)
  for (const id of [
    'calibration-record-id', 'calibration-record-type', 'calibration-date',
    'calibration-technician-name', 'calibration-performing-body', 'calibration-instrument-name',
    'calibration-asset-id', 'calibration-location', 'calibration-instrument-status',
    'calibration-procedure-reference', 'calibration-procedure-owner', 'calibration-reference-standard',
    'calibration-reference-traceability', 'calibration-measurement-unit', 'calibration-expected-value',
    'calibration-observed-value', 'calibration-tolerance-defined', 'calibration-result',
    'calibration-result-basis', 'calibration-adjustment-made', 'calibration-instrument-disposition',
    'calibration-followup-required', 'calibration-next-review-basis', 'calibration-record-acknowledgement',
  ]) {
    expect(byId(id).required).toBe(true)
  }

  // One unit governs the expected value, the observed value and the tolerance,
  // so a record can never compare a number in one unit against another.
  expect(byId('calibration-measurement-unit')).toMatchObject({ type: 'select', required: true })
  expect(byId('calibration-measurement-unit').select.options.length).toBe(15)

  // The verdict is a human judgment with its own mandatory basis. The tolerance
  // may legitimately be absent or unknown, and the deviation is never demanded.
  expect(byId('calibration-result').select.options.map(option => option.id)).toEqual([
    'result-within-tolerance', 'result-out-of-tolerance', 'result-undetermined', 'result-aborted',
  ])
  expect(byId('calibration-tolerance-defined').select.options.map(option => option.id)).toEqual([
    'tolerance-defined-yes', 'tolerance-defined-no', 'tolerance-defined-unknown',
  ])
  for (const id of [
    'calibration-tolerance-value', 'calibration-deviation-value', 'calibration-post-adjustment-value',
    'calibration-previous-record-id', 'calibration-followup-reference', 'calibration-next-review-date',
  ]) {
    expect(byId(id).required).toBe(false)
  }

  // "Not known" stays recordable on every mandatory decision field, so nobody has
  // to invent an answer to save the record.
  for (const [id, option] of [
    ['calibration-instrument-status', 'status-unknown'],
    ['calibration-procedure-owner', 'procedure-owner-unknown'],
    ['calibration-reference-traceability', 'traceability-unknown'],
    ['calibration-tolerance-defined', 'tolerance-defined-unknown'],
    ['calibration-followup-required', 'followup-unknown'],
  ]) {
    expect(byId(id).select.options.map(entry => entry.id)).toContain(option)
  }
  // Having no traceability at all is a different fact from not knowing it.
  expect(byId('calibration-reference-traceability').select.options.map(option => option.id)).toContain('traceability-none')

  // Only the tolerance is clamped: it is a magnitude. Readings and deviations are
  // legitimately negative, and clamping them would corrupt a real measurement.
  expect(byId('calibration-tolerance-value').min_value).toBe(0)
  for (const id of [
    'calibration-expected-value', 'calibration-observed-value',
    'calibration-deviation-value', 'calibration-post-adjustment-value',
  ]) {
    expect(byId(id).min_value).toBeUndefined()
  }

  // The recorder must actively confirm what the record is not.
  expect(byId('calibration-record-acknowledgement')).toMatchObject({ type: 'checkbox', required: true })
  // The unsigned, upload-free path stays usable on a plan without file upload.
  expect(byId('calibration-technician-signature')).toMatchObject({ type: 'signature', required: false })
  expect(form.properties.filter(field => field.type === 'files').every(field => field.required === false)).toBe(true)
  expect(form.layout_rtl).toBe(true)
  expect(form.auto_save).toBe(false)
  expect(form.enable_partial_submissions).toBe(false)
}

test('publishes the calibration log and keeps a passing check, a failure and its separate retest distinct', async ({ page, browser, request, baseURL }) => {
  const catalog = await request.get(`${apiBase}/templates?summary=true`)
  expect(catalog.ok()).toBe(true)
  expect((await catalog.json()).map(template => template.slug)).toContain(slug)
  const detail = await request.get(`${apiBase}/templates/${slug}`)
  expect(detail.ok()).toBe(true)
  const source = await detail.json()
  expect(source.structure.properties).toHaveLength(55)
  expect(source.types).toEqual(['tracking_forms', 'inspection_forms'])
  expect(source.industries).toEqual(['manufacturing_forms'])

  const ssr = await request.get(`${baseURL}/templates/${slug}`)
  expect(ssr.ok()).toBe(true)
  const html = await ssr.text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('הרשומה אינה תעודת כיול ואינה קובעת תקינות')
  expect(html.match(/<title>(.*?)<\/title>/)?.[1]).toBe('טופס רישום כיול מכשירים | תבנית יומן כיול - Formy')
  expect(html.match(/<link[^>]*rel="canonical"[^>]*>/)?.[0]).toContain(`href="${baseURL}/templates/${slug}"`)
  expect(html).not.toMatch(/name="robots" content="[^"]*noindex/)
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1]!
  expect(description).toContain('כיול')
  // Served meta must stay inside the desktop SERP snippet budget Google truncates at.
  expect(description.length).toBeLessThanOrEqual(160)
  expect(html.match(/<meta property="og:url"[^>]*>/)?.[0]).toContain(`${baseURL}/templates/${slug}`)
  expect(JSON.parse(html.match(/<script[^>]*data-hid="template-faq-jsonld"[^>]*>(.*?)<\/script>/)?.[1]!).mainEntity).toHaveLength(5)
  expect(html).toContain('href="/templates/types/tracking_forms"')
  expect(html).toContain('href="/templates/types/inspection_forms"')
  expect(html).toContain('href="/templates/industries/manufacturing_forms"')
  // The distinct neighbours are linked and actually reachable, not invented.
  for (const related of [
    'equipment-maintenance-request-form-template',
    'warehouse-inventory-check-in-form-template',
  ]) {
    expect(html).toContain(`/templates/${related}`)
    expect((await request.get(`${baseURL}/templates/${related}`)).ok()).toBe(true)
  }
  const sitemap = await request.get(`${baseURL}/sitemap.xml`)
  if (sitemap.ok()) expect(await sitemap.text()).toContain(`/templates/${slug}`)

  await page.goto(`/templates/${slug}`)
  await expect(page).toHaveTitle(/טופס רישום כיול מכשירים/)
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /כיול/)
  await dismissOverlays(page)
  await expect(page.locator('#calibration-result-basis')).toBeVisible({ timeout: 60_000 })
  await input(page, 'calibration-instrument-model').focus()
  await page.keyboard.press('Tab')
  await expect(input(page, 'calibration-instrument-manufacturer')).toBeFocused()
  await fillRecord(page, 0)
  await page.getByRole('button', { name: 'שמירת רשומת הכיול', exact: true }).click()
  await expect(page.locator('.template-demo-success')).toBeVisible()

  // The primary CTA on the demo success block must be the register link for this
  // exact template, so an anonymous visitor is never dropped somewhere generic.
  const registerCta = page.locator('.template-demo-success a[href*="/register"]').first()
  await expect(registerCta).toBeVisible({ timeout: 30_000 })
  await expect(registerCta).toHaveAttribute('href', new RegExp(`template=${slug}`))
  await registerCta.click()
  await page.waitForURL(new RegExp(`/register\\?.*template=${slug}`), { timeout: 30_000 })
  await page.locator(`a[href*="/login?"][href*="template=${slug}"]`).first().click()
  await expect(page.getByRole('heading', { name: 'התחברות ל-Formy', exact: true })).toBeVisible()
  await dismissOverlays(page)
  await page.locator('input[name="email"]').fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const login = page.waitForResponse(response => response.url() === `${apiBase}/login` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const token = (await (await login).json()).token
  await expect(page).toHaveURL(new RegExp(`/forms/create\\?.*template=${slug}`))
  await dismissOverlays(page)
  await openEditorFromTemplateIntent(page)
  await dismissOverlays(page)
  const created = page.waitForResponse(response => response.url() === `${apiBase}/open/forms` && response.request().method() === 'POST')
  await page.getByTestId('save-form-button').click()
  const createdResponse = await created
  expect(createdResponse.ok()).toBe(true)
  const { form } = await createdResponse.json()
  owned.push({ id: form.id, token })
  expectCalibrationDefaults(form)
  expect(form.visibility).toBe('public')
  expect(createdResponse.request().postDataJSON().template_source.slug).toBe(slug)
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  expectCalibrationDefaults(await (await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })).json())

  await page.goto(`/templates/${slug}`)
  await hydrated(page)
  await expect(page.locator(`a[href*="/forms/create?"][href*="template=${slug}"]`).first()).toBeVisible({ timeout: 30_000 })

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const client = await context.newPage()
  for (const index of [0, 1, 2]) {
    await client.setViewportSize(index === 1 ? { width: 390, height: 844 } : { width: 1280, height: 900 })
    await client.goto(`${baseURL}/forms/${form.slug}`)
    await hydrated(client)
    await expect(client.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // Every calibration starts blank: a retest is a new record, never an edit of
    // the one before it, and the acknowledgement is never pre-ticked.
    for (const id of [
      'calibration-record-id', 'calibration-previous-record-id',
      'calibration-observed-value', 'calibration-tolerance-value',
    ]) {
      await expect(input(client, id)).toHaveValue('')
    }
    await expect(client.locator('input[type="checkbox"][id="calibration-record-acknowledgement"]')).not.toBeChecked()
    await fillRecord(client, index)
    expect(await client.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (index === 1) {
      await test.info().attach('instrument-calibration-log-mobile-rtl.png', {
        body: await client.screenshot({ fullPage: true }), contentType: 'image/png',
      })
    }
    const submitted = client.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await client.getByRole('button', { name: 'שמירת רשומת הכיול', exact: true }).click()
    const result = await submitted
    expect(result.ok()).toBe(true)
    // The completion text must describe documentation, never a certificate.
    await expect(client.getByText('הרשומה נשמרה בדיוק כפי שמילאתם אותה', { exact: false })).toBeVisible()
    await expect(client.getByText('השמירה אינה תעודת כיול', { exact: false })).toBeVisible()
    await expect(client.getByText('אינה הסמכה או אקרדיטציה של מעבדה', { exact: false })).toBeVisible()
    await expect(client.getByText('אינה חישוב תקין או חורג', { exact: false })).toBeVisible()
    await expect(client.getByText('Formy אינה מודדת, אינה משווה ערכים ואינה מזכירה מועדים', { exact: false })).toBeVisible()

    if (!index) {
      const validPayload = result.request().postDataJSON()
      // A negative tolerance is rejected by the actual API, not just the UI: a
      // tolerance is a magnitude and a negative one describes nothing.
      const negativeTolerance = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: { ...validPayload, 'calibration-tolerance-value': -1 },
      })
      expect(negativeTolerance.status()).toBe(422)
      expect((await negativeTolerance.json()).errors).toHaveProperty('calibration-tolerance-value')
      // A negative reading is a real measurement, not an error. This is the exact
      // case a blanket min_value would have destroyed, so it is asserted against
      // the running API rather than assumed from the template file.
      expect((await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: {
          ...validPayload,
          'calibration-record-id': 'CAL-DEMO-000',
          'calibration-expected-value': -18,
          'calibration-observed-value': -18.4,
          'calibration-deviation-value': -0.4,
        },
      })).ok()).toBe(true)
      const missing = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' }, data: { 'calibration-record-id': '' },
      })
      expect(missing.status()).toBe(422)
      const errors = (await missing.json()).errors
      for (const field of form.properties.filter(field => field.required)) expect(errors).toHaveProperty(field.id)
      // Optional fields, including the upload, the signature and every detail
      // field that only applies to some records, are never forced.
      for (const id of [
        'calibration-external-certificate', 'calibration-technician-signature',
        'calibration-previous-record-id', 'calibration-time', 'calibration-technician-role',
        'calibration-tolerance-value', 'calibration-deviation-value', 'calibration-unit-other',
        'calibration-post-adjustment-value', 'calibration-affected-work-note',
        'calibration-followup-reference', 'calibration-next-review-date',
        'calibration-reference-valid-until', 'calibration-uncertainty-note',
      ]) {
        expect(errors).not.toHaveProperty(id)
      }
    }
  }
  await context.close()

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(4)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(4)
  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers,
    data: { format: 'csv', columns: Object.fromEntries(form.properties.filter(field => field.type !== 'nf-text').map(field => [field.id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  // Values legitimately contain commas (bases and notes are free text) and every
  // header is quoted, so the export is parsed properly rather than split.
  const table = parseCsv(csv)
  const header = table[0].map(cell => cell.replace(/^\ufeff/, ''))
  // Match on the record-id column itself rather than anywhere in the row, so an
  // id quoted inside a free-text note can never select the wrong record.
  const recordColumn = header.indexOf('מזהה רשומת הכיול')
  expect(recordColumn).toBeGreaterThanOrEqual(0)
  const rowFor = (recordId: string) => {
    const matches = table.slice(1).filter(row => row[recordColumn] === recordId)
    expect(matches).toHaveLength(1)
    return matches[0]
  }
  const passing = rowFor('CAL-DEMO-701')
  const failing = rowFor('CAL-DEMO-702')
  const retest = rowFor('CAL-DEMO-703')
  const negative = rowFor('CAL-DEMO-000')

  // The measured numbers, their shared unit and the human verdict are separate
  // columns, so a reading can never be read back as a verdict or vice versa.
  const expectedColumn = header.indexOf('הערך הצפוי לפי הנוהל')
  const observedColumn = header.indexOf('הערך שנמדד בפועל')
  const toleranceColumn = header.indexOf('הסטייה המותרת שנקבעה')
  const unitColumn = header.indexOf('יחידת המדידה')
  const resultColumn = header.indexOf('התוצאה כפי שנקבעה על ידי המבצע')
  const dispositionColumn = header.indexOf('ההחלטה לגבי המכשיר')
  const previousColumn = header.indexOf('מזהה הרשומה הקודמת')
  const typeColumn = header.indexOf('סוג הרשומה')
  const columns = [expectedColumn, observedColumn, toleranceColumn, unitColumn, resultColumn, dispositionColumn, previousColumn, typeColumn]
  for (const column of columns) expect(column).toBeGreaterThanOrEqual(0)
  expect(new Set(columns).size).toBe(columns.length)

  expect(passing[expectedColumn]).toBe('5')
  expect(passing[observedColumn]).toBe('5.02')
  expect(passing[toleranceColumn]).toBe('0.1')
  expect(passing[unitColumn]).toBe('מילימטר')
  expect(passing[resultColumn]).toBe('בתוך הסטייה המותרת שהוגדרה')
  expect(passing[dispositionColumn]).toBe('מוחזר לשימוש שוטף')
  expect(passing[previousColumn]).toBe('')

  // The failure exports as a failure. Nothing about the later retest softened it,
  // resolved it or turned its quarantine into a return to service.
  expect(failing[expectedColumn]).toBe('6')
  expect(failing[observedColumn]).toBe('6.9')
  expect(failing[toleranceColumn]).toBe('0.2')
  expect(failing[resultColumn]).toBe('חורג מהסטייה המותרת שהוגדרה')
  expect(failing[dispositionColumn]).toBe('מושהה עד להחלטת בעל התהליך')
  expect(failing[header.indexOf('האם נדרש המשך טיפול')]).toBe('נדרשת בדיקה חוזרת ברשומה נפרדת')
  expect(failing[previousColumn]).toBe('')
  expect(failing.join(' | ')).toContain('כל המדידות שבוצעו עם המכשיר מאז הבדיקה הקודמת מועברות לבחינה.')

  // The retest is its own dated record that names the failure it followed.
  expect(retest[typeColumn]).toBe('בדיקה חוזרת בעקבות חריגה קודמת')
  expect(retest[previousColumn]).toBe('CAL-DEMO-702')
  expect(retest[observedColumn]).toBe('6.05')
  expect(retest[resultColumn]).toBe('בתוך הסטייה המותרת שהוגדרה')
  expect(retest[dispositionColumn]).toBe('מוחזר לשימוש שוטף')
  expect(retest[header.indexOf('הערך שנמדד לאחר הכוונון')]).toBe('6.05')
  // Same instrument, three rows, three different results: the asset id is what
  // ties the history together, and it never merges the rows.
  const assetColumn = header.indexOf('מספר נכס או מספר סידורי')
  expect(failing[assetColumn]).toBe('ASSET-PG-0042')
  expect(retest[assetColumn]).toBe('ASSET-PG-0042')
  expect(passing[assetColumn]).toBe('ASSET-UT-0001')

  // The negative reading survived the round trip exactly as measured.
  expect(negative[expectedColumn]).toBe('-18')
  expect(negative[observedColumn]).toBe('-18.4')

  // Optional detail left blank stays blank rather than being filled in for us.
  expect(passing[header.indexOf('הערך שנמדד לאחר הכוונון')]).toBe('')
  expect(failing[header.indexOf('גרסת הנוהל')]).toBe('')
  expect(failing[header.indexOf('מועד הבדיקה הבאה כפי שנמסר לנו')]).toBe('')
  expect(retest[header.indexOf('עבודה קודמת שעשויה להיות מושפעת')]).toBe('')
  await test.info().attach('instrument-calibration-log-export.csv', { body: csv, contentType: 'text/csv' })

  // The published template itself is unchanged by any of the above.
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(source.structure)
})

test('registration carries the selected calibration log into form creation and first draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`)
  await dismissOverlays(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await hydrated(page)
  await page.locator('input[name="email"]').fill(`calibration-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('מנהלת איכות בדיונית')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const registered = page.waitForResponse(response => response.url() === `${apiBase}/register` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const response = await registered
  expect(response.ok()).toBe(true)
  const token = (await response.json()).token
  // `/welcome` now redirects into form creation, carrying template intent across.
  await expect(page).toHaveURL(new RegExp(`/forms/create\\?.*template=${slug}`), { timeout: 60_000 })
  await dismissOverlays(page)
  await openEditorFromTemplateIntent(page)
  await dismissOverlays(page)
  const created = page.waitForResponse(result => result.url() === `${apiBase}/open/forms` && result.request().method() === 'POST')
  await page.keyboard.press(await page.evaluate(() => /Macintosh;/.test(navigator.userAgent) ? 'Meta+s' : 'Control+s'))
  const saved = await created
  expect(saved.ok()).toBe(true)
  const { form } = await saved.json()
  owned.push({ id: form.id, token })
  expectCalibrationDefaults(form)
  expect(form.visibility).toBe('draft')
  expect(saved.request().postDataJSON().template_source.slug).toBe(slug)
})
