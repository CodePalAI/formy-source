import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'supplier-rfp-response-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'rfp-intro',
  reference: 'rfp-reference',
  version: 'rfp-version',
  responseType: 'rfp-response-type',
  supplierName: 'rfp-supplier-name',
  supplierId: 'rfp-supplier-id',
  contactName: 'rfp-contact-name',
  contactEmail: 'rfp-contact-email',
  contactPhone: 'rfp-contact-phone',
  scopeResponse: 'rfp-scope-response',
  deliverables: 'rfp-deliverables',
  exclusions: 'rfp-exclusions',
  assumptions: 'rfp-assumptions',
  deviations: 'rfp-deviations',
  deviationsDetail: 'rfp-deviations-detail',
  schedule: 'rfp-schedule',
  startAvailability: 'rfp-start-availability',
  pricingBasis: 'rfp-pricing-basis',
  currency: 'rfp-currency',
  vatBasis: 'rfp-vat-basis',
  totalAmount: 'rfp-total-amount',
  priceNotes: 'rfp-price-notes',
  paymentTerms: 'rfp-payment-terms',
  validityDate: 'rfp-validity-date',
  capabilityExamples: 'rfp-capability-examples',
  referencesContact: 'rfp-references-contact',
  questions: 'rfp-questions',
  supportingFile: 'rfp-supporting-file',
  submissionAck: 'rfp-submission-ack',
  awardAck: 'rfp-award-ack',
  notes: 'rfp-notes',
}
const requiredIds = [
  ids.reference, ids.version, ids.responseType, ids.supplierName, ids.contactName,
  ids.contactEmail, ids.scopeResponse, ids.deliverables, ids.exclusions, ids.assumptions,
  ids.deviations, ids.schedule, ids.startAvailability, ids.pricingBasis, ids.currency,
  ids.vatBasis, ids.validityDate, ids.capabilityExamples, ids.submissionAck, ids.awardAck,
]
const optionalIds = [
  ids.supplierId, ids.contactPhone, ids.deviationsDetail, ids.totalAmount, ids.priceNotes,
  ids.paymentTerms, ids.referencesContact, ids.questions, ids.supportingFile, ids.notes,
]
const fullResponse = 'מענה מלא לכל הדרישות'
const alternative = 'הצעה חלופית לדרך המבוקשת'
const noDeviations = 'אין סטיות, ההצעה עונה על הדרישות כפי שנוסחו'
const majorDeviations = 'סטיות מהותיות, מפורטות בשדה הבא'
const fixedPrice = 'מחיר קבוע לכלל העבודה'
const hourly = 'לפי שעות או ימי עבודה בפועל'
const shekel = 'שקל חדש'
const exVat = 'הסכום אינו כולל מע"מ'
const rfpId = 'RFP-DEMO-2026-14'
const submit = 'שליחת ההצעה'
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

type Offer = {
  reference: string, version: string, responseType: string, supplierName: string,
  contactName: string, contactEmail: string, scopeResponse: string, deliverables: string,
  exclusions: string, assumptions: string, deviations: string, schedule: string,
  startAvailability: string, pricingBasis: string, currency: string, vatBasis: string,
  validityDate: string, capabilityExamples: string,
  supplierId?: string, contactPhone?: string, deviationsDetail?: string,
  totalAmount?: string, priceNotes?: string, paymentTerms?: string,
  referencesContact?: string, questions?: string, notes?: string,
}

// The date field is a popover calendar, not a text input: its trigger carries
// the field id and each day cell carries an id-YYYY-MM-DD class.
async function pickDate(page: Page, id: string, iso: string) {
  await page.locator(`[id="${id}"]`).scrollIntoViewIfNeeded()
  await page.locator(`[id="${id}"]`).click()
  await page.locator(`.vc-day.id-${iso} .vc-day-content`).first().click()
  await page.keyboard.press('Escape')
  await expect(page.locator(`[id="${id}"]`)).toContainText(iso.split('-').reverse().join('/'))
}

async function fillOffer(page: Page, offer: Offer) {
  await ready(page)
  await page.locator(`input[id="${ids.reference}"]`).fill(offer.reference)
  await page.locator(`input[id="${ids.version}"]`).fill(offer.version)
  await choose(page, ids.responseType, offer.responseType)
  await page.locator(`input[id="${ids.supplierName}"]`).fill(offer.supplierName)
  if (offer.supplierId) await page.locator(`input[id="${ids.supplierId}"]`).fill(offer.supplierId)
  await page.locator(`input[id="${ids.contactName}"]`).fill(offer.contactName)
  await page.locator(`input[id="${ids.contactEmail}"]`).fill(offer.contactEmail)
  if (offer.contactPhone) await page.locator(`input[id="${ids.contactPhone}"]`).fill(offer.contactPhone)
  await page.locator(`textarea[id="${ids.scopeResponse}"]`).fill(offer.scopeResponse)
  await page.locator(`textarea[id="${ids.deliverables}"]`).fill(offer.deliverables)
  await page.locator(`textarea[id="${ids.exclusions}"]`).fill(offer.exclusions)
  await page.locator(`textarea[id="${ids.assumptions}"]`).fill(offer.assumptions)
  await choose(page, ids.deviations, offer.deviations)
  if (offer.deviationsDetail) await page.locator(`textarea[id="${ids.deviationsDetail}"]`).fill(offer.deviationsDetail)
  await page.locator(`textarea[id="${ids.schedule}"]`).fill(offer.schedule)
  await choose(page, ids.startAvailability, offer.startAvailability)
  await choose(page, ids.pricingBasis, offer.pricingBasis)
  await choose(page, ids.currency, offer.currency)
  await choose(page, ids.vatBasis, offer.vatBasis)
  if (offer.totalAmount) await page.locator(`input[id="${ids.totalAmount}"]`).fill(offer.totalAmount)
  if (offer.priceNotes) await page.locator(`textarea[id="${ids.priceNotes}"]`).fill(offer.priceNotes)
  if (offer.paymentTerms) await page.locator(`input[id="${ids.paymentTerms}"]`).fill(offer.paymentTerms)
  await pickDate(page, ids.validityDate, offer.validityDate)
  await page.locator(`textarea[id="${ids.capabilityExamples}"]`).fill(offer.capabilityExamples)
  if (offer.referencesContact) await page.locator(`textarea[id="${ids.referencesContact}"]`).fill(offer.referencesContact)
  if (offer.questions) await page.locator(`textarea[id="${ids.questions}"]`).fill(offer.questions)
  await page.locator(`input[type="checkbox"][id="${ids.submissionAck}"]`).check()
  await page.locator(`input[type="checkbox"][id="${ids.awardAck}"]`).check()
  if (offer.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(offer.notes)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(31)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(31)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual(requiredIds)
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion lives here: an offer is bound to one RFP reference and
  // one document version, and it must state what it excludes and assumes.
  expect(byId[ids.reference]).toMatchObject({ type: 'text', required: true })
  expect(byId[ids.version]).toMatchObject({ type: 'text', required: true })
  expect(byId[ids.exclusions]).toMatchObject({ type: 'text', required: true, multi_lines: true })
  expect(byId[ids.assumptions]).toMatchObject({ type: 'text', required: true, multi_lines: true })
  // A declared deviation is a required answer, but its detail cannot be forced:
  // "no deviations" is a legitimate answer that leaves the detail empty.
  expect(byId[ids.deviations]).toMatchObject({ type: 'select', required: true })
  expect(byId[ids.deviations].select.options.map(option => option.name)).toContain(noDeviations)
  expect(byId[ids.deviations].select.options.map(option => option.name)).toContain(majorDeviations)
  expect(byId[ids.deviationsDetail].required ?? false).toBe(false)
  // Pricing is stated, never calculated, and the amount stays optional because
  // some procurements take price through a separate channel.
  expect(byId[ids.pricingBasis]).toMatchObject({ type: 'select', required: true })
  expect(byId[ids.currency]).toMatchObject({ type: 'select', required: true })
  expect(byId[ids.vatBasis]).toMatchObject({ type: 'select', required: true })
  expect(byId[ids.totalAmount]).toMatchObject({ type: 'number' })
  expect(byId[ids.totalAmount].required ?? false).toBe(false)
  expect(byId[ids.validityDate]).toMatchObject({ type: 'date', required: true })
  expect(byId[ids.submissionAck]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.awardAck]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.supportingFile]).toMatchObject({ type: 'files' })
  expect(byId[ids.supportingFile].required ?? false).toBe(false)
  for (const field of form.properties) {
    expect(field.prefill ?? null).toBeNull()
    expect(field.prefill_today ?? false).toBe(false)
  }
  // No signature, no payment, and nothing that records an award or a score.
  expect(form.properties.some(field => field.type === 'signature')).toBe(false)
  expect(form.properties.some(field => field.type === 'payment')).toBe(false)
  expect(form.properties.some(field => /זוכה|ניקוד|דירוג/.test(field.name))).toBe(false)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a full priced offer and an alternative offer with declared deviations', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(20)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('לא זכייה')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/טופס מענה ספק לבקשת הצעות/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /אינו כספת מכרזים ואינו קובע זוכה/)

  await fillOffer(page, {
    reference: 'בדיקת תצוגה מקדימה', version: '1.0', responseType: fullResponse,
    supplierName: 'בדיקת ספק', contactName: 'בדיקת איש קשר', contactEmail: 'preview@example.test',
    scopeResponse: 'מענה בדיקה לדרישות', deliverables: 'תוצר בדיקה אחד',
    exclusions: 'אין החרגות בבדיקה זו', assumptions: 'הנחת בדיקה אחת',
    deviations: noDeviations, schedule: 'שבועיים מיום ההזמנה',
    startAvailability: 'בתוך שבועיים', pricingBasis: fixedPrice, currency: shekel,
    vatBasis: exVat, validityDate: '2026-09-30', capabilityExamples: 'עבודת בדיקה קודמת',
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
    [ids.reference]: rfpId, [ids.version]: '2.1', [ids.responseType]: fullResponse,
    [ids.supplierName]: 'בדיקת ספק בע"מ', [ids.contactName]: 'בדיקת מנהלת הצעות',
    [ids.contactEmail]: 'offers@example.test',
    [ids.scopeResponse]: 'מענה בדיקה מלא לדרישות שפורסמו',
    [ids.deliverables]: 'שני תוצרי בדיקה', [ids.exclusions]: 'תחזוקה שוטפת אינה כלולה',
    [ids.assumptions]: 'הרוכש מספק גישה לסביבת בדיקה', [ids.deviations]: noDeviations,
    [ids.schedule]: 'שישה שבועות מיום ההזמנה', [ids.startAvailability]: 'בתוך שבועיים',
    [ids.pricingBasis]: fixedPrice, [ids.currency]: shekel, [ids.vatBasis]: exVat,
    [ids.validityDate]: '2026-09-30', [ids.capabilityExamples]: 'שתי עבודות בדיקה קודמות',
    [ids.submissionAck]: true, [ids.awardAck]: true,
  }
  for (const [override, invalidId] of [
    [{ [ids.reference]: undefined }, ids.reference],
    // Version is required even when a buyer published only one document: a
    // missing version is exactly what destroys comparability later.
    [{ [ids.version]: undefined }, ids.version],
    [{ [ids.responseType]: undefined }, ids.responseType],
    // Silence about exclusions and assumptions must not be storable, because a
    // blank would be read as "nothing excluded" and "no conditions".
    [{ [ids.exclusions]: undefined }, ids.exclusions],
    [{ [ids.assumptions]: undefined }, ids.assumptions],
    [{ [ids.deviations]: undefined }, ids.deviations],
    [{ [ids.pricingBasis]: undefined }, ids.pricingBasis],
    [{ [ids.currency]: undefined }, ids.currency],
    [{ [ids.vatBasis]: undefined }, ids.vatBasis],
    [{ [ids.validityDate]: undefined }, ids.validityDate],
    // The acknowledgements are the supplier's word; an unticked box is not a
    // silent default, so no offer is filed without them.
    [{ [ids.submissionAck]: false }, ids.submissionAck],
    [{ [ids.awardAck]: false }, ids.awardAck],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than quietly stored as a new value.
    [{ [ids.pricingBasis]: 'rfp-pricing-fixed' }, ids.pricingBasis],
    [{ [ids.deviations]: 'rfp-deviation-none' }, ids.deviations],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = Object.keys((await response.json()).errors)
    expect(errors.some(key => key === invalidId || key.startsWith(`${invalidId}.`))).toBe(true)
    // The amount, the deviation detail, the payment terms and the upload are
    // genuinely optional and must never be the reason an offer is refused.
    for (const optional of optionalIds) {
      expect(errors.some(key => key === optional || key.startsWith(`${optional}.`))).toBe(false)
    }
  }

  // The ticket's two synthetic cases: a supplier offering exactly the requested
  // scope with explicit assumptions and a stated price, and an alternative
  // offer that declares major deviations and leaves the amount empty because
  // its price is handled in a separate channel.
  const offers: Array<Offer & { viewport: { width: number, height: number }, keyboard: boolean }> = [
    {
      viewport: { width: 1280, height: 900 }, keyboard: false,
      reference: rfpId, version: '2.1', responseType: fullResponse,
      supplierName: 'בדיקת ספק שירותי תפעול בע"מ', supplierId: '000000000',
      contactName: 'בדיקת מנהלת הצעות', contactEmail: 'offers@example.test',
      contactPhone: '050-0000000',
      scopeResponse: 'ההצעה עונה על כל סעיפי הדרישות כפי שפורסמו בגרסה 2.1, ומספקת את השירות בהיקף שנדרש בלוח הזמנים שנקבע.',
      deliverables: 'הקמת התהליך, הדרכת צוות של עד עשרה משתמשים ותמיכה בת שלושה חודשים',
      exclusions: 'רכש חומרה אינו כלול, וגם לא הסבת נתונים היסטוריים מלפני 2024',
      assumptions: 'ההצעה מניחה שהרוכש מספק גישה לסביבת בדיקה בתוך חמישה ימי עבודה, ושאיש קשר אחד מטעמו זמין לאישורים',
      deviations: noDeviations,
      schedule: 'שישה שבועות מיום ההזמנה: שבועיים הקמה, שבועיים הרצה, שבועיים ליווי',
      startAvailability: 'בתוך שבועיים',
      pricingBasis: fixedPrice, currency: shekel, vatBasis: exVat,
      totalAmount: '48000',
      priceNotes: 'המחיר כולל את כל התוצרים שפורטו, ואינו כולל נסיעות מחוץ למרכז',
      paymentTerms: 'שוטף + 30',
      validityDate: '2026-09-30',
      capabilityExamples: 'שני פרויקטים בדיוניים דומים בהיקף ובלוח זמנים',
      referencesContact: 'בדיקת ממליץ, מנהל תפעול, בהסכמתו',
      notes: 'הצעה בדיונית לצורכי בדיקה',
    },
    {
      viewport: { width: 390, height: 844 }, keyboard: true,
      reference: rfpId, version: '2.1', responseType: alternative,
      supplierName: 'בדיקת ספק חלופי', contactName: 'בדיקת שותף', contactEmail: 'alt@example.test',
      scopeResponse: 'אנחנו מציעים דרך אחרת להשגת אותה תוצאה: שירות מנוהל במקום הקמה חד-פעמית, כדי להוריד את עומס התחזוקה מהרוכש.',
      deliverables: 'שירות מנוהל חודשי הכולל תפעול, ניטור ועדכונים',
      exclusions: 'פיתוח ייעודי אינו כלול, וגם לא אחריות לזמינות של מערכות צד שלישי',
      assumptions: 'ההצעה מניחה התקשרות של שנים עשר חודשים לפחות, ושהרוכש נשאר בעל הנתונים',
      deviations: majorDeviations,
      deviationsDetail: 'הדרישה לתשלום חד-פעמי הוחלפה בתשלום חודשי, ולוח הזמנים לסיום מלא ארוך בשבועיים מהנדרש',
      schedule: 'שמונה שבועות להעברה מלאה, ולאחריהן שירות שוטף',
      startAvailability: 'תלוי בתנאים שפורטו בהנחות',
      pricingBasis: hourly, currency: shekel, vatBasis: exVat,
      priceNotes: 'התמחור נמסר בנפרד לפי בקשת הרוכש, ולכן שדה הסכום נותר ריק',
      validityDate: '2026-09-24',
      capabilityExamples: 'שירות מנוהל בדיוני לשני לקוחות בדיקה',
      questions: 'האם הרוכש שוקל התקשרות רב-שנתית, ומי נושא בעלות רישוי צד שלישי',
    },
  ]
  for (const [index, offer] of offers.entries()) {
    const context = await browser.newContext({ viewport: offer.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    await expect(respondent.locator(`input[id="${ids.totalAmount}"]`)).toHaveValue('')
    await expect(respondent.locator(`[id="${ids.validityDate}"]`)).not.toContainText('/')
    await expect(respondent.locator(`input[type="checkbox"][id="${ids.awardAck}"]`)).not.toBeChecked()
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.version}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.exclusions}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.assumptions}"]`)).toHaveAttribute('aria-invalid', 'true')
      // The amount and the deviation detail are optional on purpose, so a
      // supplier is not flagged for leaving either blank.
      await expect(respondent.locator(`input[id="${ids.totalAmount}"]`)).not.toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.deviationsDetail}"]`)).not.toHaveAttribute('aria-invalid', 'true')
    }
    await fillOffer(respondent, offer)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await test.info().attach(index ? 'supplier-rfp-mobile-rtl.png' : 'supplier-rfp-desktop-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    const button = respondent.getByRole('button', { name: submit, exact: true })
    if (offer.keyboard) {
      await button.focus()
      await respondent.keyboard.press('Enter')
    } else {
      await button.click()
    }
    expect((await submitted).ok()).toBe(true)
    // The success screen must deny the award and the purchase commitment a
    // reader would otherwise assume from a saved offer.
    await expect(respondent.getByText('לא נבחרה ולא נדחתה', { exact: false })).toBeVisible()
    await expect(respondent.getByText('לא נשלחה הודעת זכייה', { exact: false })).toBeVisible()
    await expect(respondent.getByText('אינה הזמנת רכש ואינה חוזה', { exact: false })).toBeVisible()
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)
  const rows = stored.data.map(record => record.data)
  const priced = rows.find(row => row[ids.responseType] === fullResponse)
  const alternate = rows.find(row => row[ids.responseType] === alternative)

  // Case one: the requested scope, an explicit exclusion, explicit assumptions
  // and a stated fixed price, all recorded as written.
  expect(priced[ids.reference]).toBe(rfpId)
  expect(priced[ids.version]).toBe('2.1')
  expect(priced[ids.deviations]).toBe(noDeviations)
  expect(priced[ids.deviationsDetail] ?? null).toBeNull()
  expect(priced[ids.exclusions]).toContain('רכש חומרה אינו כלול')
  expect(priced[ids.assumptions]).toContain('גישה לסביבת בדיקה')
  expect(priced[ids.pricingBasis]).toBe(fixedPrice)
  expect(Number(priced[ids.totalAmount])).toBe(48000)
  expect(priced[ids.vatBasis]).toBe(exVat)
  expect(priced[ids.validityDate]).toContain('2026-09-30')

  // Case two: an alternative offer with declared major deviations is stored in
  // full and is not rejected, and its empty amount is stored as empty rather
  // than as a zero the buyer could misread as a free offer.
  expect(alternate[ids.reference]).toBe(rfpId)
  expect(alternate[ids.deviations]).toBe(majorDeviations)
  expect(alternate[ids.deviationsDetail]).toContain('לוח הזמנים לסיום מלא ארוך בשבועיים')
  expect(alternate[ids.pricingBasis]).toBe(hourly)
  expect(alternate[ids.totalAmount] ?? null).toBeNull()
  expect(alternate[ids.totalAmount]).not.toBe(0)
  expect(alternate[ids.questions]).toContain('רישוי צד שלישי')
  expect(alternate[ids.paymentTerms] ?? null).toBeNull()
  // Each offer carries its own validity date, and the form neither enforces nor
  // expires either of them.
  expect(alternate[ids.validityDate]).toContain('2026-09-24')

  // Both offers answer the same reference and the same version, which is what
  // makes them comparable at all, and neither record carries a decision.
  expect(priced[ids.reference]).toBe(alternate[ids.reference])
  expect(priced[ids.version]).toBe(alternate[ids.version])
  for (const row of [priced, alternate]) {
    expect(row[ids.submissionAck]).toBeTruthy()
    expect(row[ids.awardAck]).toBeTruthy()
    // The award acknowledgement is the supplier denying a win, not a field that
    // records one; nothing else in the record names a decision at all.
    expect(Object.keys(row).filter(key => key !== ids.awardAck)
      .some(key => /award|winner|decision|score|rank/.test(key))).toBe(false)
    expect(JSON.stringify(row)).not.toContain('זכתה')
  }
  // Two suppliers answering one RFP are two independent records; the second did
  // not overwrite or amend the first.
  expect(rows).toHaveLength(2)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [rfpId, 'רכש חומרה אינו כלול', 'לוח הזמנים לסיום מלא ארוך בשבועיים']) {
    expect(csv).toContain(text)
  }
  // A buyer reading the export can tell the fixed price from the hourly basis,
  // and can see which offer declared deviations, without opening the form.
  expect(csv).toContain(fixedPrice)
  expect(csv).toContain(hourly)
  expect(csv).toContain(majorDeviations)
  await test.info().attach('supplier-rfp-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains the supplier response intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`buyer-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מנהל רכש')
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
