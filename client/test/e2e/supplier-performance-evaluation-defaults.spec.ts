import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'supplier-performance-evaluation-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  reference: 'sup-review-reference',
  supplier: 'sup-supplier',
  supplierId: 'sup-supplier-id',
  category: 'sup-category',
  relationship: 'sup-relationship',
  periodStart: 'sup-period-start',
  periodEnd: 'sup-period-end',
  reviewer: 'sup-reviewer',
  reviewerRole: 'sup-reviewer-role',
  evidence: 'sup-evidence-refs',
  quality: 'sup-quality',
  delivery: 'sup-delivery',
  responsiveness: 'sup-responsiveness',
  commercial: 'sup-commercial',
  examples: 'sup-examples',
  issues: 'sup-issues',
  strengths: 'sup-strengths',
  action: 'sup-action',
  actionOwner: 'sup-action-owner',
  actionNotes: 'sup-action-notes',
  nextReview: 'sup-next-review',
  attachment: 'sup-attachment',
  notes: 'sup-notes',
}
const unassessed = 'טרם ניתן להעריך בתקופה זו'
const submit = 'שמירת הערכת הספק'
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

// The date fields are popover calendars, not typed inputs. Selecting a day
// closes the popover, and clicking an already-selected day clears it, so every
// retry starts by accepting a value that is already on the trigger.
async function pickDate(page: Page, id: string, day: number) {
  const trigger = page.locator(`button[id="${id}"]`)
  const dayShown = new RegExp(`\\b0?${day}\\b`)
  await expect(async () => {
    if (dayShown.test(await trigger.innerText())) return
    if (await trigger.getAttribute('aria-expanded') !== 'true') {
      // On a narrow viewport the popover opens against the fold, so the trigger
      // has to be in view before the calendar is positioned.
      await trigger.scrollIntoViewIfNeeded()
      await trigger.click()
    }
    const popover = page.locator(`[id="${await trigger.getAttribute('aria-controls')}"]`)
    await popover.locator('.vc-day:not(.is-not-in-month) .vc-day-content')
      .filter({ hasText: new RegExp(`^${day}$`) }).first().click({ force: true })
    await expect(trigger).toContainText(dayShown, { timeout: 8_000 })
  }).toPass({ timeout: 45_000 }).catch(async (error) => {
    const popover = page.locator(`[id="${await trigger.getAttribute('aria-controls')}"]`)
    const diagnostic = {
      triggerBox: await trigger.boundingBox(),
      popoverBox: await popover.boundingBox().catch(() => null),
      cells: await popover.locator('.vc-day:not(.is-not-in-month) .vc-day-content').count().catch(() => -1),
      dayBox: await popover.locator('.vc-day:not(.is-not-in-month) .vc-day-content')
        .filter({ hasText: new RegExp(`^${day}$`) }).first().boundingBox().catch(() => null),
      scroll: await page.evaluate(() => ({ y: scrollY, h: innerHeight, w: innerWidth })),
    }
    await test.info().attach(`pickdate-${id}.png`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })
    throw new Error(`pickDate(${id}, day ${day}) failed at ${page.url()}, trigger "${await trigger.innerText().catch(() => '?')}"\n${JSON.stringify(diagnostic)}\n${error.message}`)
  })
  await page.keyboard.press('Escape')
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
}

type Review = {
  reference: string, supplier: string, category: string, relationship: string,
  reviewer: string, evidence: string, quality: string, delivery: string,
  responsiveness: string, commercial: string, examples: string, action: string,
  supplierId?: string, reviewerRole?: string, issues?: string,
  strengths?: string, actionOwner?: string, actionNotes?: string, notes?: string,
}

async function fillReview(page: Page, review: Review) {
  await ready(page)
  await page.locator(`input[id="${ids.reference}"]`).fill(review.reference)
  await page.locator(`input[id="${ids.supplier}"]`).fill(review.supplier)
  if (review.supplierId) await page.locator(`input[id="${ids.supplierId}"]`).fill(review.supplierId)
  await pickDate(page, ids.periodStart, 1)
  await pickDate(page, ids.periodEnd, 20)
  await page.locator(`input[id="${ids.reviewer}"]`).fill(review.reviewer)
  if (review.reviewerRole) await page.locator(`input[id="${ids.reviewerRole}"]`).fill(review.reviewerRole)
  await page.locator(`textarea[id="${ids.evidence}"]`).fill(review.evidence)
  await page.locator(`textarea[id="${ids.examples}"]`).fill(review.examples)
  if (review.issues) await page.locator(`textarea[id="${ids.issues}"]`).fill(review.issues)
  if (review.strengths) await page.locator(`textarea[id="${ids.strengths}"]`).fill(review.strengths)
  if (review.actionOwner) await page.locator(`input[id="${ids.actionOwner}"]`).fill(review.actionOwner)
  if (review.actionNotes) await page.locator(`textarea[id="${ids.actionNotes}"]`).fill(review.actionNotes)
  if (review.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(review.notes)
  await pickDate(page, ids.nextReview, 25)
  // The four scales repeat the same not-assessed label, so each dimension is
  // chosen inside its own field rather than by page-wide text.
  for (const [id, value] of [
    [ids.category, review.category], [ids.relationship, review.relationship],
    [ids.quality, review.quality], [ids.delivery, review.delivery],
    [ids.responsiveness, review.responsiveness], [ids.commercial, review.commercial],
    [ids.action, review.action],
  ] as const) {
    const field = page.locator(`[id="${id}"]`)
    // Radio-style fields render the options inline; dropdown fields put the id
    // on the trigger button and reveal role="option" items once opened.
    if (await field.getAttribute('role') === 'radiogroup') {
      await field.getByText(value, { exact: true }).first().click()
      continue
    }
    await field.scrollIntoViewIfNeeded()
    await field.click()
    await page.getByRole('option', { name: value, exact: true }).first().click()
  }
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(23)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(23)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.reference, ids.supplier, ids.category, ids.relationship,
    ids.periodStart, ids.periodEnd, ids.reviewer, ids.evidence, ids.quality,
    ids.delivery, ids.responsiveness, ids.commercial, ids.examples, ids.action,
    ids.nextReview,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion: a rating is scoped to a period, leans on documented
  // references and is backed by observed examples.
  expect(byId[ids.periodStart].type).toBe('date')
  expect(byId[ids.periodEnd].type).toBe('date')
  expect(byId[ids.evidence].required).toBe(true)
  expect(byId[ids.examples].required).toBe(true)
  // Every scale ends with an explicit not-assessed value, and no scale carries
  // a number that could be summed into an authoritative score.
  for (const id of [ids.quality, ids.delivery, ids.responsiveness, ids.commercial]) {
    const names = byId[id].select.options.map(option => option.name)
    expect(names).toHaveLength(5)
    expect(names.at(-1)).toBe(unassessed)
    for (const name of names) expect(name).not.toMatch(/[0-9]/)
  }
  expect(form.properties.some(field => field.type === 'number')).toBe(false)
  expect(byId[ids.action].select.options.map(option => option.name)).toEqual([
    'אין צורך בפעולה, המשך עבודה רגיל', 'שיחת משוב עם הספק',
    'תוכנית שיפור מוסכמת עם מועד בדיקה', 'הגבלת היקף העבודה עד לשיפור',
    'העברה להחלטת גורם מוסמך אצלנו',
  ])
  // No signature keeps the free path intact; the one upload stays optional.
  expect(form.properties.some(field => field.type === 'signature')).toBe(false)
  expect(form.properties.filter(field => field.type === 'files').map(field => field.required)).toEqual([false])
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, an established supplier with mixed performance and a new supplier with unassessed dimensions', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(15)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('אסמכתת ההערכה')
  expect(html).toContain(unassessed)
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/הערכת ספק|ספקים/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillReview(page, {
    reference: 'SUP-DEMO-000', supplier: 'ספק לבדיקת תצוגה',
    category: 'רכיבים וחלקים', relationship: 'ספק קבוע',
    reviewer: 'בדיקת מנהל רכש',
    evidence: 'הזמנת בדיקה DEMO-0001',
    quality: 'עומדת בדרישות באופן עקבי',
    delivery: 'עומד במועדים באופן עקבי',
    responsiveness: 'מענה מהיר ויזום',
    commercial: 'עומד בתנאים שסוכמו, מסמכים מדויקים',
    examples: 'בדיקת תצוגה מקדימה בלבד',
    action: 'אין צורך בפעולה, המשך עבודה רגיל',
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
    [ids.reference]: 'SUP-DEMO-900', [ids.supplier]: 'ספק לבדיקה',
    [ids.category]: 'רכיבים וחלקים', [ids.relationship]: 'ספק קבוע',
    [ids.periodStart]: '2026-09-01', [ids.periodEnd]: '2026-09-20',
    [ids.reviewer]: 'בדיקת מנהל רכש', [ids.evidence]: 'הזמנת בדיקה DEMO-0002',
    [ids.quality]: 'עומדת בדרישות באופן עקבי',
    [ids.delivery]: 'עומד במועדים באופן עקבי',
    [ids.responsiveness]: 'מענה מהיר ויזום',
    [ids.commercial]: 'עומד בתנאים שסוכמו, מסמכים מדויקים',
    [ids.examples]: 'בדיקה בלבד',
    [ids.action]: 'אין צורך בפעולה, המשך עבודה רגיל',
    [ids.nextReview]: '2026-12-01',
  }
  for (const [override, invalidId] of [
    // A rating with no period cannot be read, so neither bound is droppable.
    [{ [ids.periodStart]: undefined }, ids.periodStart],
    [{ [ids.periodEnd]: undefined }, ids.periodEnd],
    // An evaluation without documented references or observed examples would
    // be an impression, which is exactly what this template refuses to record.
    [{ [ids.evidence]: undefined }, ids.evidence],
    [{ [ids.examples]: undefined }, ids.examples],
    // A silently skipped dimension would later read as an unrated supplier;
    // "not assessed" has to be stated, so every scale stays required.
    [{ [ids.quality]: undefined }, ids.quality],
    [{ [ids.delivery]: undefined }, ids.delivery],
    [{ [ids.responsiveness]: undefined }, ids.responsiveness],
    [{ [ids.commercial]: undefined }, ids.commercial],
    [{ [ids.action]: undefined }, ids.action],
    [{ [ids.nextReview]: undefined }, ids.nextReview],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.quality]: 'sup-quality-unassessed' }, ids.quality],
    [{ [ids.action]: 'sup-action-feedback' }, ids.action],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    expect(errors).toHaveProperty(invalidId)
    // The deliberately optional fields never become collateral blockers.
    for (const optional of [
      ids.supplierId, ids.reviewerRole, ids.issues, ids.strengths,
      ids.actionOwner, ids.actionNotes, ids.attachment, ids.notes,
    ]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two independent cases, submitted from two viewports: an
  // established supplier with mixed delivery and quality performance, and a new
  // supplier whose responsiveness and commercial conduct cannot yet be judged.
  const reviews: Array<Review & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      reference: 'SUP-DEMO-Q3-014', supplier: 'חברת דוגמה רכיבים בע"מ',
      supplierId: 'V-DEMO-1042', category: 'רכיבים וחלקים',
      relationship: 'ספק קבוע', reviewer: 'בדיקת מנהלת רכש',
      reviewerRole: 'רכש ואיכות',
      evidence: 'הזמנות DEMO-4471, DEMO-4488; תעודות משלוח 219, 224; פניית שירות 77',
      quality: 'עומדת בדרישות עם חריגות בודדות',
      delivery: 'איחורים חוזרים שדרשו היערכות מחדש',
      responsiveness: 'מענה סביר עם עיכובים בודדים',
      commercial: 'עומד בתנאים שסוכמו, מסמכים מדויקים',
      examples: 'משלוח DEMO-4488 הגיע באיחור של שלושה ימים והספק עדכן מראש; במשלוח DEMO-4471 נמצאו שני רכיבים מחוץ לסבולת והוחלפו תוך יומיים',
      issues: 'שתי תעודות משלוח הגיעו בלי מספר ההזמנה ותוקנו לבקשתנו',
      strengths: 'עדכון יזום על עיכוב ותגובה מהירה להחלפת רכיבים פגומים',
      action: 'תוכנית שיפור מוסכמת עם מועד בדיקה',
      actionOwner: 'בדיקת מנהל תפעול',
      actionNotes: 'סוכם יעד עמידה במועדים לרבעון הבא, בדיקה חוזרת בהערכה הבאה',
    },
    {
      viewport: { width: 1280, height: 900 },
      reference: 'SUP-DEMO-Q3-015', supplier: 'ספק דוגמה חדש בע"מ',
      category: 'שירותי תחזוקה', relationship: 'ספק חדש, תקופת התנסות',
      reviewer: 'בדיקת מנהלת רכש',
      evidence: 'הזמנה יחידה DEMO-4502; תעודת ביצוע 31',
      quality: 'עומדת בדרישות באופן עקבי',
      delivery: 'עומד במועדים באופן עקבי',
      responsiveness: unassessed,
      commercial: unassessed,
      examples: 'בוצעה קריאת תחזוקה אחת בלבד, במועד ולפי המפרט. לא נפתחו פניות שירות ולא הופקו חשבוניות נוספות בתקופה',
      action: 'אין צורך בפעולה, המשך עבודה רגיל',
      notes: 'הערכה ראשונה, בסיס מצומצם בכוונה',
    },
  ]
  for (const [index, review] of reviews.entries()) {
    const context = await browser.newContext({ viewport: review.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.evidence}"]`)).toHaveAttribute('aria-invalid', 'true')
      // The validation alert stays on screen and covers the middle of a narrow
      // viewport, including the calendar popovers; a reload clears it and
      // returns the respondent to an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    }
    await fillReview(respondent, review)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('supplier-review-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to imply an
    // approved-supplier status or a computed overall score.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('השמירה מתעדת הערכה בלבד')
    await expect(success).toContainText('אין ציון כולל מחושב')
    await expect(success).not.toContainText('הספק אושר')
    await expect(success).not.toContainText('הספק נחסם')
    await context.close()
  }

  // The follow-up review after the improvement plan: a new record with its own
  // reference and period, leaving the earlier evaluation exactly as submitted.
  const followUp = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.reference]: 'SUP-DEMO-Q4-021',
      [ids.supplier]: 'חברת דוגמה רכיבים בע"מ', [ids.supplierId]: 'V-DEMO-1042',
      [ids.periodStart]: '2026-10-01', [ids.periodEnd]: '2026-12-31',
      [ids.evidence]: 'הזמנות DEMO-4610, DEMO-4633; תעודות משלוח 251, 258',
      [ids.delivery]: 'איחורים בודדים ללא פגיעה בעבודה',
      [ids.examples]: 'שני משלוחים ברבעון, אחד באיחור של יום אחד ללא פגיעה בלוח הזמנים',
      [ids.action]: 'שיחת משוב עם הספק',
      [ids.notes]: 'המשך להערכה SUP-DEMO-Q3-014 אחרי תוכנית השיפור',
      [ids.nextReview]: '2027-03-01',
    },
  })
  expect(followUp.ok()).toBe(true)

  const records = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.meta.total).toBe(3)
  expect(new Set(records.data.map(record => record.id)).size).toBe(3)

  // Case one: an established supplier with mixed performance. Each dimension
  // keeps its own stated level, the period is stored on the record, and no
  // aggregate score exists anywhere in the stored answer.
  const mixed = records.data.find(record => record.data[ids.reference] === 'SUP-DEMO-Q3-014')
  expect(mixed.data[ids.quality]).toBe('עומדת בדרישות עם חריגות בודדות')
  expect(mixed.data[ids.delivery]).toBe('איחורים חוזרים שדרשו היערכות מחדש')
  expect(mixed.data[ids.responsiveness]).toBe('מענה סביר עם עיכובים בודדים')
  expect(mixed.data[ids.commercial]).toBe('עומד בתנאים שסוכמו, מסמכים מדויקים')
  expect(mixed.data[ids.periodStart]).toBeTruthy()
  expect(mixed.data[ids.periodEnd]).toBeTruthy()
  expect(mixed.data[ids.evidence]).toContain('DEMO-4488')
  expect(mixed.data[ids.examples]).toContain('DEMO-4471')
  expect(mixed.data[ids.action]).toBe('תוכנית שיפור מוסכמת עם מועד בדיקה')
  expect(Object.keys(mixed.data).filter(key => /score|total|overall|rating_sum/i.test(key))).toHaveLength(0)

  // Case two: a new supplier. Two dimensions are stored as the explicit
  // not-assessed value — not as an empty answer, not as a zero, and not as the
  // lowest step of the scale.
  const fresh = records.data.find(record => record.data[ids.reference] === 'SUP-DEMO-Q3-015')
  expect(fresh.data[ids.relationship]).toBe('ספק חדש, תקופת התנסות')
  for (const id of [ids.responsiveness, ids.commercial]) {
    expect(fresh.data[id]).toBe(unassessed)
    expect(fresh.data[id]).not.toBeNull()
    expect(fresh.data[id]).not.toBe(0)
    expect(fresh.data[id]).not.toBe('מענה שלא התקבל או שלא טיפל בבעיה')
    expect(fresh.data[id]).not.toBe('חריגה מהותית מהתנאים שסוכמו')
  }
  expect(fresh.data[ids.quality]).toBe('עומדת בדרישות באופן עקבי')
  expect(fresh.data[ids.action]).toBe('אין צורך בפעולה, המשך עבודה רגיל')

  // The follow-up is a separate record; the earlier evaluation is untouched.
  const follow = records.data.find(record => record.data[ids.reference] === 'SUP-DEMO-Q4-021')
  expect(follow.id).not.toBe(mixed.id)
  expect(follow.data[ids.supplier]).toBe(mixed.data[ids.supplier])
  expect(follow.data[ids.delivery]).toBe('איחורים בודדים ללא פגיעה בעבודה')
  expect(follow.data[ids.notes]).toContain('SUP-DEMO-Q3-014')
  expect(mixed.data[ids.delivery]).toBe('איחורים חוזרים שדרשו היערכות מחדש')

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [
    'SUP-DEMO-Q3-014', 'SUP-DEMO-Q3-015', 'SUP-DEMO-Q4-021', unassessed,
    'איחורים חוזרים שדרשו היערכות מחדש', 'ספק חדש, תקופת התנסות', 'DEMO-4488',
  ]) {
    expect(csv).toContain(text)
  }
  // The new supplier's unassessed dimensions read as unassessed in the export:
  // not as an empty cell, not as a zero and not as a failing level.
  const freshLine = csv.split('\n').find(line => line.includes('SUP-DEMO-Q3-015'))
  expect(freshLine).toBeTruthy()
  expect(freshLine!.match(new RegExp(unassessed, 'g'))).toHaveLength(2)
  expect(freshLine).not.toMatch(/,0[,"]/)
  expect(freshLine).not.toContain('אינה עומדת בדרישות')
  // No exported column is an aggregate score over the four dimensions.
  const header = csv.split('\n')[0]
  expect(header).not.toMatch(/ציון כולל|ממוצע|סה"כ/)
  await test.info().attach('supplier-review-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains supplier evaluation intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`supplier-review-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מנהל רכש חדש')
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
