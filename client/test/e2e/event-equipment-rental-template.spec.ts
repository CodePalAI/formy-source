import { expect, test, type Page } from '@playwright/test'

// Runs against a disposable local worktree stack seeded from the checked-in local catalog.
const slug = 'event-equipment-rental-form-template'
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
  await expect(predefined).toContainText('טופס השכרת ציוד לאירועים')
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

// This template asks for four dates, two of them back to back. The calendar
// re-renders when the popup for the next trigger opens, so a cell resolved a
// moment earlier can detach mid-click. Retry the whole open-and-pick cycle; the
// success condition stays the strict one — the trigger itself shows the day.
async function pickDate(page: Page, id: string, day: string) {
  const trigger = page.locator(`button[id="${id}"]`)
  const cell = page.locator('.vc-day.in-month .vc-day-content').filter({ hasText: new RegExp(`^${day}$`) }).first()
  await expect(async () => {
    if (!(await trigger.textContent())?.includes(`${day}/`)) {
      if (!await cell.isVisible()) await trigger.click({ timeout: 5_000 })
      await expect(cell).toBeVisible({ timeout: 2_000 })
      await cell.click({ timeout: 5_000 })
    }
    await expect(trigger).toContainText(`${day}/`, { timeout: 2_000 })
  }).toPass({ timeout: 30_000 })
  await page.keyboard.press('Escape')
}

// Every option label in this template is unique across the whole form, so the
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
 * Three independent synthetic records covering the two cases the ticket names.
 *
 * The first two are one weekend hire: the terms the customer actually accepted,
 * and then a separate dated return record for the same rental reference. The
 * third is a different rental that comes back short and damaged, where the
 * customer disputes responsibility and the collected deposit is deliberately
 * left untouched — a rental form that nets damage off a deposit by itself, or
 * that lets a return quietly overwrite the accepted terms, would fail here.
 */
const records = [
  {
    reference: 'RENT-DEMO-801-A',
    stage: 'אישור תנאים - החלטת הלקוח על התנאים שהוצגו',
    recordDay: '10',
    linked: null as string | null,
    supplier: 'השכרת ציוד בדיונית בעמ',
    supplierId: '515151515',
    supplierContact: 'רון בדיוני, 03-0000000',
    customer: 'נועה בדיונית',
    customerType: 'לקוח פרטי',
    customerId: '000000000',
    phone: null as string | null,
    email: 'noa-demo@example.test' as string | null,
    category: 'כיסאות וספסלים',
    description: 'כיסא מתקפל לבן בדיוני',
    quantity: '80',
    unit: 'יחידות',
    additionalItems: 'עשרה שולחנות עגולים ושתי עגלות הובלה. פירוט חופשי, ללא ספירה בטופס.' as string | null,
    accessories: ['כיסויים ומפות', 'עגלות הובלה'] as string[],
    conditionOut: 'תקין, עם סימני שימוש רגילים',
    conditionNotes: 'שני כיסאות עם שריטה קלה במשענת, תועדו מראש ותוארו ללקוחה.' as string | null,
    startDay: '13',
    endDay: '15',
    startTime: '09:00' as string | null,
    endTime: '18:00' as string | null,
    eventType: 'חתונה',
    address: 'רחוב בדיוני 12, עיר בדיונית',
    logistics: 'הספק מוביל לשני הכיוונים',
    deliveryWindow: 'בין 08:00 ל-10:00' as string | null,
    accessNotes: 'ללא מעלית, פריקה במגרש חניה במרחק 40 מטר.' as string | null,
    currency: 'שקל חדש',
    price: '1200' as string | null,
    priceBasis: 'מחיר לסוף שבוע' as string | null,
    priceVat: 'לפני מע"מ' as string | null,
    deposit: '500' as string | null,
    depositStatus: 'נגבה במלואו',
    paymentStatus: 'שולמה מקדמה' as string | null,
    returnTerms: 'הציוד יוחזר נקי, מקופל ומסודר בארגזים המקוריים, עד השעה 12:00 ביום ההחזרה.',
    damageProcess: 'נזק או חוסר יתועדו בכתב ובתמונה בעת ההחזרה, ויימסרו ללקוח לתגובה תוך שלושה ימי עסקים לפני כל דרישת תשלום.',
    lateTerms: 'איחור של מעל שלוש שעות מחויב ביום השכרה נוסף לפי המחיר שסוכם.' as string | null,
    cancellationTerms: 'ביטול עד שבעה ימים לפני האירוע ללא חיוב; ביטול בתוך 48 שעות מחייב בדמי ביטול שסוכמו מראש.',
    decision: 'הלקוח אישר את התנאים כפי שנוסחו',
    decisionDay: '10' as string | null,
    decisionNotes: 'הלקוחה אישרה את התנאים בשיחה מוקלטת ובכתב, ללא שינויים.' as string | null,
    handoverDay: null as string | null,
    handoverQuantity: null as string | null,
    handoverReceiver: null as string | null,
    handoverNotes: null as string | null,
    returnDay: null as string | null,
    returnedQuantity: null as string | null,
    missingQuantity: null as string | null,
    returnCondition: null as string | null,
    damageDescription: null as string | null,
    dispute: null as string | null,
    claimAmount: null as string | null,
    returnReceiver: null as string | null,
  },
  {
    reference: 'RENT-DEMO-801-B',
    stage: 'החזרה - הציוד חזר או היה אמור לחזור',
    recordDay: '16',
    linked: 'RENT-DEMO-801-A',
    supplier: 'השכרת ציוד בדיונית בעמ',
    supplierId: null as string | null,
    supplierContact: null as string | null,
    customer: 'נועה בדיונית',
    customerType: 'לקוח פרטי',
    customerId: null as string | null,
    phone: null as string | null,
    email: null as string | null,
    category: 'כיסאות וספסלים',
    description: 'כיסא מתקפל לבן בדיוני',
    quantity: '80',
    unit: 'יחידות',
    additionalItems: null as string | null,
    accessories: [] as string[],
    conditionOut: 'תקין, עם סימני שימוש רגילים',
    conditionNotes: null as string | null,
    startDay: '13',
    endDay: '15',
    startTime: null as string | null,
    endTime: null as string | null,
    eventType: 'חתונה',
    address: 'רחוב בדיוני 12, עיר בדיונית',
    logistics: 'הספק מוביל לשני הכיוונים',
    deliveryWindow: null as string | null,
    accessNotes: null as string | null,
    currency: 'שקל חדש',
    price: '1200' as string | null,
    priceBasis: 'מחיר לסוף שבוע' as string | null,
    priceVat: null as string | null,
    deposit: '500' as string | null,
    depositStatus: 'הוחזר במלואו',
    paymentStatus: 'שולם במלואו' as string | null,
    returnTerms: 'הציוד יוחזר נקי, מקופל ומסודר בארגזים המקוריים, עד השעה 12:00 ביום ההחזרה.',
    damageProcess: 'נזק או חוסר יתועדו בכתב ובתמונה בעת ההחזרה, ויימסרו ללקוח לתגובה תוך שלושה ימי עסקים לפני כל דרישת תשלום.',
    lateTerms: null as string | null,
    cancellationTerms: 'ביטול עד שבעה ימים לפני האירוע ללא חיוב; ביטול בתוך 48 שעות מחייב בדמי ביטול שסוכמו מראש.',
    decision: 'הלקוח אישר את התנאים כפי שנוסחו',
    decisionDay: null as string | null,
    decisionNotes: null as string | null,
    handoverDay: '13' as string | null,
    handoverQuantity: '80' as string | null,
    handoverReceiver: 'נועה בדיונית' as string | null,
    handoverNotes: null as string | null,
    returnDay: '16' as string | null,
    returnedQuantity: '80' as string | null,
    missingQuantity: '0' as string | null,
    returnCondition: 'הוחזר במלואו ובמצב תקין' as string | null,
    damageDescription: null as string | null,
    dispute: 'אין מחלוקת' as string | null,
    claimAmount: null as string | null,
    returnReceiver: 'רון בדיוני' as string | null,
  },
  {
    reference: 'RENT-DEMO-802-B',
    stage: 'החזרה - הציוד חזר או היה אמור לחזור',
    recordDay: '19',
    linked: 'RENT-DEMO-802-A',
    supplier: 'השכרת ציוד בדיונית בעמ',
    supplierId: null as string | null,
    supplierContact: null as string | null,
    customer: 'ועד שכונה בדיוני',
    customerType: 'עמותה או ארגון ללא כוונת רווח',
    customerId: null as string | null,
    phone: null as string | null,
    email: null as string | null,
    category: 'שולחנות',
    description: 'שולחן נפתח 180 סנטימטר בדיוני',
    quantity: '20',
    unit: 'יחידות',
    additionalItems: null as string | null,
    accessories: ['ארגזי אחסון ותיקי נשיאה'] as string[],
    conditionOut: 'תקין, ללא פגמים ידועים',
    conditionNotes: 'כל השולחנות נבדקו ותועדו כתקינים לפני היציאה.' as string | null,
    startDay: '17',
    endDay: '18',
    startTime: null as string | null,
    endTime: null as string | null,
    eventType: 'אירוע קהילתי, עירוני או בית ספרי',
    address: 'גינה ציבורית בדיונית, עיר בדיונית',
    logistics: 'הלקוח אוסף ומחזיר בעצמו',
    deliveryWindow: null as string | null,
    accessNotes: null as string | null,
    currency: 'שקל חדש',
    price: '400' as string | null,
    priceBasis: 'מחיר כולל לכל התקופה' as string | null,
    priceVat: 'כולל מע"מ' as string | null,
    deposit: '300' as string | null,
    // The deposit stays exactly where it was. Nothing in the form nets the damage
    // claim below off it, and there is no option that would let it.
    depositStatus: 'נגבה במלואו',
    paymentStatus: 'שולם במלואו' as string | null,
    returnTerms: 'הציוד יוחזר נקי ומקופל, באותה כמות שנמסרה, עד השעה 12:00 ביום ההחזרה.',
    damageProcess: 'נזק או חוסר יתועדו בכתב ובתמונה בעת ההחזרה, ויימסרו ללקוח לתגובה תוך שלושה ימי עסקים לפני כל דרישת תשלום.',
    lateTerms: null as string | null,
    cancellationTerms: 'ביטול עד שלושה ימים לפני האירוע ללא חיוב.',
    decision: 'הלקוח אישר את התנאים כפי שנוסחו',
    decisionDay: null as string | null,
    decisionNotes: null as string | null,
    handoverDay: '17' as string | null,
    handoverQuantity: '20' as string | null,
    handoverReceiver: 'יו״ר הוועד הבדיוני' as string | null,
    handoverNotes: null as string | null,
    returnDay: '19' as string | null,
    returnedQuantity: '18' as string | null,
    missingQuantity: '2' as string | null,
    returnCondition: 'הוחזר עם נזק שנוי במחלוקת' as string | null,
    damageDescription: 'שני שולחנות לא הוחזרו, ובאחד מהשולחנות שחזרו יש רגל מעוקמת. הלקוח טוען שהנזק היה קיים לפני המסירה.' as string | null,
    dispute: 'הלקוח חולק על האחריות לנזק' as string | null,
    claimAmount: '240' as string | null,
    returnReceiver: 'רון בדיוני' as string | null,
  },
]

async function fillRecord(page: Page, index: number) {
  const data = records[index]
  await input(page, 'rental-record-reference').fill(data.reference)
  await choose(page, data.stage)
  await pickDate(page, 'rental-record-date', data.recordDay)
  if (data.linked) await input(page, 'rental-linked-record-reference').fill(data.linked)

  await input(page, 'rental-supplier-name').fill(data.supplier)
  if (data.supplierId) await input(page, 'rental-supplier-business-id').fill(data.supplierId)
  if (data.supplierContact) await input(page, 'rental-supplier-contact').fill(data.supplierContact)
  await input(page, 'rental-customer-name').fill(data.customer)
  await choose(page, data.customerType)
  if (data.customerId) await input(page, 'rental-customer-id').fill(data.customerId)
  if (data.email) await input(page, 'rental-customer-email').fill(data.email)

  await chooseFromDropdown(page, 'rental-item-category', data.category)
  await input(page, 'rental-item-description').fill(data.description)
  await input(page, 'rental-item-quantity').fill(data.quantity)
  await choose(page, data.unit)
  if (data.additionalItems) await input(page, 'rental-additional-items').fill(data.additionalItems)
  for (const accessory of data.accessories) {
    await page.getByRole('option', { name: accessory, exact: true }).first().click()
      .catch(async () => {
        await page.locator('[id="rental-accessories"]').click()
        await page.getByRole('option', { name: accessory, exact: true }).first().click()
      })
  }
  if (data.accessories.length) await page.keyboard.press('Escape')
  await choose(page, data.conditionOut)
  if (data.conditionNotes) await input(page, 'rental-condition-notes').fill(data.conditionNotes)

  await pickDate(page, 'rental-start-date', data.startDay)
  await pickDate(page, 'rental-end-date', data.endDay)
  if (data.startTime) await input(page, 'rental-start-time').fill(data.startTime)
  if (data.endTime) await input(page, 'rental-end-time').fill(data.endTime)
  await choose(page, data.eventType)
  await input(page, 'rental-event-address').fill(data.address)
  await choose(page, data.logistics)
  if (data.deliveryWindow) await input(page, 'rental-delivery-window').fill(data.deliveryWindow)
  if (data.accessNotes) await input(page, 'rental-site-access-notes').fill(data.accessNotes)

  await choose(page, data.currency)
  if (data.price) await input(page, 'rental-price-amount').fill(data.price)
  if (data.priceBasis) await choose(page, data.priceBasis)
  if (data.priceVat) await choose(page, data.priceVat)
  if (data.deposit) await input(page, 'rental-deposit-amount').fill(data.deposit)
  await choose(page, data.depositStatus)
  if (data.paymentStatus) await choose(page, data.paymentStatus)

  await input(page, 'rental-return-terms').fill(data.returnTerms)
  await input(page, 'rental-damage-process').fill(data.damageProcess)
  if (data.lateTerms) await input(page, 'rental-late-return-terms').fill(data.lateTerms)
  await input(page, 'rental-cancellation-terms').fill(data.cancellationTerms)

  await choose(page, data.decision)
  if (data.decisionDay) await pickDate(page, 'rental-customer-decision-date', data.decisionDay)
  if (data.decisionNotes) await input(page, 'rental-customer-decision-notes').fill(data.decisionNotes)

  if (data.handoverDay) await pickDate(page, 'rental-handover-date', data.handoverDay)
  if (data.handoverQuantity) await input(page, 'rental-handover-quantity').fill(data.handoverQuantity)
  if (data.handoverReceiver) await input(page, 'rental-handover-receiver-name').fill(data.handoverReceiver)
  if (data.handoverNotes) await input(page, 'rental-handover-notes').fill(data.handoverNotes)

  if (data.returnDay) await pickDate(page, 'rental-return-date', data.returnDay)
  if (data.returnedQuantity) await input(page, 'rental-returned-quantity').fill(data.returnedQuantity)
  if (data.missingQuantity) await input(page, 'rental-missing-quantity').fill(data.missingQuantity)
  if (data.returnCondition) await choose(page, data.returnCondition)
  if (data.damageDescription) await input(page, 'rental-damage-description').fill(data.damageDescription)
  if (data.dispute) await choose(page, data.dispute)
  if (data.claimAmount) await input(page, 'rental-damage-claim-amount').fill(data.claimAmount)
  if (data.returnReceiver) await input(page, 'rental-return-receiver-name').fill(data.returnReceiver)

  await page.locator('input[type="checkbox"][id="rental-recording-acknowledgement"]').check()
}

function expectRentalDefaults(form) {
  expect(form.properties).toHaveLength(70)
  const ids = form.properties.map(field => field.id)
  expect(new Set(ids).size).toBe(70)
  expect(ids.every(id => id.startsWith('rental-'))).toBe(true)
  const byId = id => form.properties.find(field => field.id === id)

  // Twenty-three answers are what makes a row a usable rental record.
  expect(form.properties.filter(field => field.required)).toHaveLength(23)
  for (const id of [
    'rental-record-reference', 'rental-record-stage', 'rental-record-date',
    'rental-supplier-name', 'rental-customer-name', 'rental-customer-type',
    'rental-item-category', 'rental-item-description', 'rental-item-quantity',
    'rental-item-unit', 'rental-condition-at-handover-out', 'rental-start-date',
    'rental-end-date', 'rental-event-type', 'rental-event-address',
    'rental-logistics-mode', 'rental-currency', 'rental-deposit-status',
    'rental-return-terms', 'rental-damage-process', 'rental-cancellation-terms',
    'rental-customer-decision', 'rental-recording-acknowledgement',
  ]) {
    expect(byId(id).required).toBe(true)
  }

  // The four stages are one field, in order: this is what keeps a request, the
  // terms the customer accepted, an actual handover and a return apart.
  expect(byId('rental-record-stage').select.options.map(option => option.id)).toEqual([
    'stage-request', 'stage-terms', 'stage-handover', 'stage-return',
  ])
  // Unsigned terms never read as a completed agreement.
  expect(byId('rental-customer-decision').select.options.map(option => option.id)).toEqual([
    'decision-not-presented', 'decision-pending', 'decision-accepted',
    'decision-changes-requested', 'decision-declined',
  ])
  // No deposit state describes an automatic deduction, because none happens.
  expect(byId('rental-deposit-status').select.options.map(option => option.id)).toEqual([
    'deposit-none', 'deposit-agreed-not-collected', 'deposit-collected',
    'deposit-collected-partial', 'deposit-returned', 'deposit-returned-partial', 'deposit-unknown',
  ])
  expect(byId('rental-damage-dispute').select.options.map(option => option.id)).toContain('dispute-responsibility')
  expect(byId('rental-return-condition').select.options.map(option => option.id)).toContain('return-damage-disputed')

  // An ordered quantity of zero is not a rental, but a handover, a return and a
  // shortfall of zero are all real facts and must stay recordable.
  expect(byId('rental-item-quantity').min_value).toBe(1)
  for (const id of [
    'rental-handover-quantity', 'rental-returned-quantity', 'rental-missing-quantity',
    'rental-price-amount', 'rental-deposit-amount', 'rental-damage-claim-amount',
  ]) {
    expect(byId(id).min_value).toBe(0)
    expect(byId(id).required).toBe(false)
  }

  // The recorder must actively confirm what the record is not.
  expect(byId('rental-recording-acknowledgement')).toMatchObject({ type: 'checkbox', required: true })
  // The unsigned, upload-free path stays usable on a plan without file upload.
  expect(form.properties.filter(field => field.type === 'signature').every(field => field.required === false)).toBe(true)
  expect(form.properties.filter(field => field.type === 'files').every(field => field.required === false)).toBe(true)
  expect(form.layout_rtl).toBe(true)
  expect(form.auto_save).toBe(false)
  expect(form.enable_partial_submissions).toBe(false)
}

test('publishes the rental template and keeps accepted terms, an actual handover and a disputed return distinct', async ({ page, browser, request, baseURL }) => {
  const catalog = await request.get(`${apiBase}/templates?summary=true`)
  expect(catalog.ok()).toBe(true)
  expect((await catalog.json()).map(template => template.slug)).toContain(slug)
  const detail = await request.get(`${apiBase}/templates/${slug}`)
  expect(detail.ok()).toBe(true)
  const source = await detail.json()
  expect(source.structure.properties).toHaveLength(70)
  expect(source.types).toEqual(['legal_forms', 'order_forms'])
  expect(source.industries).toEqual(['event_planning_forms', 'services_forms'])

  const ssr = await request.get(`${baseURL}/templates/${slug}`)
  expect(ssr.ok()).toBe(true)
  const html = await ssr.text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('אינו גובה כסף ואינו מקזז פיקדון')
  expect(html.match(/<title>(.*?)<\/title>/)?.[1]).toBe('טופס השכרת ציוד לאירועים | תנאים ומסירה - Formy')
  expect(html.match(/<link[^>]*rel="canonical"[^>]*>/)?.[0]).toContain(`href="${baseURL}/templates/${slug}"`)
  expect(html).not.toMatch(/name="robots" content="[^"]*noindex/)
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1]!
  expect(description).toContain('השכרת')
  // Served meta must stay inside the desktop SERP snippet budget Google truncates at.
  expect(description.length).toBeLessThanOrEqual(160)
  expect(html.match(/<meta property="og:url"[^>]*>/)?.[0]).toContain(`${baseURL}/templates/${slug}`)
  expect(JSON.parse(html.match(/<script[^>]*data-hid="template-faq-jsonld"[^>]*>(.*?)<\/script>/)?.[1]!).mainEntity).toHaveLength(8)
  expect(html).toContain('href="/templates/types/legal_forms"')
  expect(html).toContain('href="/templates/types/order_forms"')
  expect(html).toContain('href="/templates/industries/event_planning_forms"')
  expect(html).toContain('href="/templates/industries/services_forms"')
  // The distinct neighbours are linked and actually reachable, not invented.
  for (const related of [
    'rental-agreement-form-template',
    'venue-rental-request-form-template',
    'price-quote-form-template',
    'employee-equipment-handover-form-template',
  ]) {
    expect(html).toContain(`/templates/${related}`)
    expect((await request.get(`${baseURL}/templates/${related}`)).ok()).toBe(true)
  }
  const sitemap = await request.get(`${baseURL}/sitemap.xml`)
  if (sitemap.ok()) expect(await sitemap.text()).toContain(`/templates/${slug}`)

  await page.goto(`/templates/${slug}`)
  await expect(page).toHaveTitle(/טופס השכרת ציוד לאירועים/)
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /השכרת ציוד/)
  await dismissOverlays(page)
  await expect(page.locator('#rental-record-reference')).toBeVisible({ timeout: 60_000 })
  await input(page, 'rental-supplier-business-id').focus()
  await page.keyboard.press('Tab')
  await expect(input(page, 'rental-supplier-contact')).toBeFocused()
  await fillRecord(page, 0)
  await page.getByRole('button', { name: 'שמירת רשומת ההשכרה', exact: true }).click()
  await expect(page.locator('.template-demo-success')).toBeVisible()

  // The primary CTA on the demo success block must be the register link for this
  // exact template, so an anonymous visitor is never dropped somewhere generic.
  const registerCta = page.locator('.template-demo-success a[href*="/register"]').first()
  await expect(registerCta).toBeVisible({ timeout: 30_000 })
  await expect(registerCta).toHaveAttribute('href', new RegExp(`template=${slug}`))
  // The click can land before the client router has taken over the freshly
  // rendered success block, in which case it does nothing at all. Retry the
  // navigation itself; the href assertion above is the strict part and stands
  // on its own.
  await expect(async () => {
    if (!/\/register\?/.test(page.url())) await registerCta.click({ timeout: 5_000 })
    await page.waitForURL(new RegExp(`/register\\?.*template=${slug}`), { timeout: 10_000 })
  }).toPass({ timeout: 60_000 })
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
  expectRentalDefaults(form)
  expect(form.visibility).toBe('public')
  expect(createdResponse.request().postDataJSON().template_source.slug).toBe(slug)
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  expectRentalDefaults(await (await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })).json())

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
    // Every stage starts blank: a return is a new record, never an edit of the
    // terms it followed, and the acknowledgement is never pre-ticked.
    for (const id of [
      'rental-record-reference', 'rental-linked-record-reference',
      'rental-returned-quantity', 'rental-damage-claim-amount',
    ]) {
      await expect(input(client, id)).toHaveValue('')
    }
    await expect(client.locator('input[type="checkbox"][id="rental-recording-acknowledgement"]')).not.toBeChecked()
    await fillRecord(client, index)
    expect(await client.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (index === 1) {
      await test.info().attach('event-equipment-rental-mobile-rtl.png', {
        body: await client.screenshot({ fullPage: true }), contentType: 'image/png',
      })
    }
    const submitted = client.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await client.getByRole('button', { name: 'שמירת רשומת ההשכרה', exact: true }).click()
    const result = await submitted
    expect(result.ok()).toBe(true)
    // The completion text must describe a saved record and deny every booking,
    // stock, money and legal claim the ticket rules out.
    await expect(client.getByText('הרשומה נשמרה בדיוק כפי שמילאתם אותה', { exact: false })).toBeVisible()
    await expect(client.getByText('אינה הזמנה מאושרת, אינה שריון ציוד', { exact: false })).toBeVisible()
    await expect(client.getByText('אינה הסכם השכרה', { exact: false })).toBeVisible()
    await expect(client.getByText('אינה מקזזת נזק ממנו', { exact: false })).toBeVisible()
    await expect(client.getByText('נדרשת בדיקה של עורך דין בישראל', { exact: false })).toBeVisible()

    if (!index) {
      const validPayload = result.request().postDataJSON()
      // A rental of zero items is rejected by the actual API, not just the UI.
      const zeroOrdered = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: { ...validPayload, 'rental-item-quantity': 0 },
      })
      expect(zeroOrdered.status()).toBe(422)
      expect((await zeroOrdered.json()).errors).toHaveProperty('rental-item-quantity')
      // A negative damage claim or deposit is not a real amount either.
      for (const field of ['rental-damage-claim-amount', 'rental-deposit-amount']) {
        const negative = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
          headers: { Accept: 'application/json' },
          data: { ...validPayload, [field]: -1 },
        })
        expect(negative.status()).toBe(422)
        expect((await negative.json()).errors).toHaveProperty(field)
      }
      // Nothing came back and nothing is missing is a real outcome, and zero has
      // to survive the round trip rather than be rejected as empty.
      expect((await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: {
          ...validPayload,
          'rental-record-reference': 'RENT-DEMO-000',
          'rental-handover-quantity': 0,
          'rental-returned-quantity': 0,
          'rental-missing-quantity': 0,
          'rental-damage-claim-amount': 0,
        },
      })).ok()).toBe(true)
      const missing = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' }, data: { 'rental-record-reference': '' },
      })
      expect(missing.status()).toBe(422)
      const errors = (await missing.json()).errors
      for (const field of form.properties.filter(field => field.required)) expect(errors).toHaveProperty(field.id)
      // Optional fields, including the uploads, the signatures and every field
      // that only applies to some stages, are never forced.
      for (const id of [
        'rental-terms-attachment', 'rental-handover-photos', 'rental-return-photos',
        'rental-customer-signature', 'rental-supplier-signature',
        'rental-linked-record-reference', 'rental-price-amount', 'rental-price-basis',
        'rental-price-vat', 'rental-deposit-amount', 'rental-payment-status',
        'rental-customer-decision-date', 'rental-handover-date', 'rental-handover-quantity',
        'rental-return-date', 'rental-returned-quantity', 'rental-missing-quantity',
        'rental-return-condition', 'rental-damage-dispute', 'rental-damage-claim-amount',
        'rental-late-return-terms', 'rental-additional-items', 'rental-accessories',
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
  // Values legitimately contain commas (terms and notes are free text) and every
  // header is quoted, so the export is parsed properly rather than split.
  const table = parseCsv(csv)
  const header = table[0].map(cell => cell.replace(/^\ufeff/, ''))
  // Match on the reference column itself rather than anywhere in the row, so a
  // reference quoted inside a free-text note can never select the wrong record.
  const referenceColumn = header.indexOf('מזהה ההשכרה')
  expect(referenceColumn).toBeGreaterThanOrEqual(0)
  const rowFor = (reference: string) => {
    const matches = table.slice(1).filter(row => row[referenceColumn] === reference)
    expect(matches).toHaveLength(1)
    return matches[0]
  }
  const accepted = rowFor('RENT-DEMO-801-A')
  const returned = rowFor('RENT-DEMO-801-B')
  const disputed = rowFor('RENT-DEMO-802-B')
  const zeroes = rowFor('RENT-DEMO-000')

  const stageColumn = header.indexOf('שלב הרשומה')
  const decisionColumn = header.indexOf('החלטת הלקוח')
  const orderedColumn = header.indexOf('כמות שהוזמנה')
  const handedColumn = header.indexOf('כמות שנמסרה בפועל')
  const returnedColumn = header.indexOf('כמות שהוחזרה בפועל')
  const missingColumn = header.indexOf('כמות חסרה')
  const conditionColumn = header.indexOf('מצב ההחזרה')
  const disputeColumn = header.indexOf('האם יש מחלוקת על הנזק')
  const claimColumn = header.indexOf('סכום שהמשכיר דורש בגין נזק או חוסר')
  const depositAmountColumn = header.indexOf('סכום הפיקדון שסוכם')
  const depositStatusColumn = header.indexOf('סטטוס הפיקדון')
  const currencyColumn = header.indexOf('מטבע')
  const linkedColumn = header.indexOf('מזהה רשומה קודמת באותה השכרה')
  const columns = [
    stageColumn, decisionColumn, orderedColumn, handedColumn, returnedColumn, missingColumn,
    conditionColumn, disputeColumn, claimColumn, depositAmountColumn, depositStatusColumn,
    currencyColumn, linkedColumn,
  ]
  for (const column of columns) expect(column).toBeGreaterThanOrEqual(0)
  expect(new Set(columns).size).toBe(columns.length)

  // The accepted weekend hire exports as accepted terms and nothing more: it has
  // no handover quantity and no return, because neither had happened yet.
  expect(accepted[stageColumn]).toBe('אישור תנאים - החלטת הלקוח על התנאים שהוצגו')
  expect(accepted[decisionColumn]).toBe('הלקוח אישר את התנאים כפי שנוסחו')
  expect(accepted[orderedColumn]).toBe('80')
  expect(accepted[handedColumn]).toBe('')
  expect(accepted[returnedColumn]).toBe('')
  expect(accepted[conditionColumn]).toBe('')
  expect(accepted[currencyColumn]).toBe('שקל חדש')
  expect(accepted[linkedColumn]).toBe('')

  // The return of the same hire is its own dated record that points back at the
  // accepted terms rather than replacing them.
  expect(returned[stageColumn]).toBe('החזרה - הציוד חזר או היה אמור לחזור')
  expect(returned[linkedColumn]).toBe('RENT-DEMO-801-A')
  expect(returned[handedColumn]).toBe('80')
  expect(returned[returnedColumn]).toBe('80')
  expect(returned[missingColumn]).toBe('0')
  expect(returned[conditionColumn]).toBe('הוחזר במלואו ובמצב תקין')
  expect(returned[disputeColumn]).toBe('אין מחלוקת')
  expect(returned[claimColumn]).toBe('')
  // The accepted-terms row above is untouched by this return.
  expect(accepted[depositStatusColumn]).toBe('נגבה במלואו')

  // The partial, disputed return: a shortfall, a damage claim and an explicit
  // disagreement — while the deposit stays exactly as collected. Nothing was
  // netted off it, and nothing recorded the dispute as resolved.
  expect(disputed[stageColumn]).toBe('החזרה - הציוד חזר או היה אמור לחזור')
  expect(disputed[orderedColumn]).toBe('20')
  expect(disputed[handedColumn]).toBe('20')
  expect(disputed[returnedColumn]).toBe('18')
  expect(disputed[missingColumn]).toBe('2')
  expect(disputed[conditionColumn]).toBe('הוחזר עם נזק שנוי במחלוקת')
  expect(disputed[disputeColumn]).toBe('הלקוח חולק על האחריות לנזק')
  expect(disputed[claimColumn]).toBe('240')
  expect(disputed[depositAmountColumn]).toBe('300')
  expect(disputed[depositStatusColumn]).toBe('נגבה במלואו')
  expect(disputed.join(' | ')).toContain('הלקוח טוען שהנזק היה קיים לפני המסירה.')
  // The condition the item left in is the baseline the claim is measured against.
  expect(disputed[header.indexOf('מצב הפריט ביציאה מהמחסן')]).toBe('תקין, ללא פגמים ידועים')

  // Zero survived the round trip as zero rather than being dropped as empty.
  expect(zeroes[handedColumn]).toBe('0')
  expect(zeroes[returnedColumn]).toBe('0')
  expect(zeroes[missingColumn]).toBe('0')
  expect(zeroes[claimColumn]).toBe('0')

  // Optional detail left blank stays blank rather than being filled in for us.
  expect(returned[header.indexOf('חלון זמן למסירה או לאיסוף')]).toBe('')
  expect(disputed[header.indexOf('מה קורה באיחור בהחזרה')]).toBe('')
  expect(accepted[header.indexOf('תאריך ההחזרה בפועל')]).toBe('')
  await test.info().attach('event-equipment-rental-export.csv', { body: csv, contentType: 'text/csv' })

  // The published template itself is unchanged by any of the above.
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(source.structure)
})

test('registration carries the selected rental template into form creation and first draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`)
  await dismissOverlays(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await hydrated(page)
  await page.locator('input[name="email"]').fill(`rental-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('מנהל השכרות בדיוני')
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
  expectRentalDefaults(form)
  expect(form.visibility).toBe('draft')
  expect(saved.request().postDataJSON().template_source.slug).toBe(slug)
})
