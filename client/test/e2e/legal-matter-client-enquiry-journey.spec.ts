import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'legal-matter-client-enquiry-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'legal-intro',
  contactInstructions: 'legal-contact-instructions',
  name: 'legal-name',
  email: 'legal-email',
  phone: 'legal-phone',
  replyMethod: 'legal-reply-method',
  replyHours: 'legal-reply-hours',
  language: 'legal-language',
  category: 'legal-matter-category',
  summary: 'legal-summary',
  parties: 'legal-parties',
  keyDate: 'legal-key-date',
  keyDateMeaning: 'legal-key-date-meaning',
  urgency: 'legal-urgency',
  representation: 'legal-representation',
  proceeding: 'legal-proceeding-status',
  attachment: 'legal-attachment',
  boundariesNote: 'legal-boundaries-note',
  noRepresentationAck: 'legal-no-representation-ack',
  noDeadlineAck: 'legal-no-deadline-ack',
  noAdviceAck: 'legal-no-advice-ack',
  confidentialityAck: 'legal-confidentiality-ack',
  contactConsent: 'legal-contact-consent',
  additional: 'legal-additional',
}
const requiredIds = [
  ids.name, ids.email, ids.replyMethod, ids.category, ids.summary, ids.parties,
  ids.urgency, ids.representation, ids.noRepresentationAck, ids.noDeadlineAck,
  ids.noAdviceAck, ids.confidentialityAck, ids.contactConsent,
]
const optionalIds = [
  ids.phone, ids.replyHours, ids.language, ids.keyDate, ids.keyDateMeaning,
  ids.proceeding, ids.attachment, ids.additional,
]
const emailOnly = 'דוא"ל בלבד'
const phoneNoMessage = 'טלפון, אך בלי להשאיר הודעה קולית'
const discreetEmail = 'דוא"ל, בלי לציין את שם המשרד בשורת הנושא'
const contracts = 'חוזים והתקשרויות'
const labor = 'דיני עבודה'
const noKnownDate = 'אין תאריך ידוע לי'
const writtenDeadline = 'מועד אחרון שנמסר לי בכתב'
const urgencyNone = 'אין דחיפות מיוחדת'
const urgencyDays = 'יש מועד בימים הקרובים'
const noRepresentation = 'אין לי ייצוג בעניין'
const unsureRepresentation = 'אינני בטוח/ה'
const submit = 'שליחת הפנייה לבדיקה'
const owned: Array<{ id: number, token: string }> = []
test.setTimeout(300_000)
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
    if (await button.count()) await button.first().click({ timeout: 5_000 }).catch(() => {})
  }
}

// Clicking the trigger can land while the field is still re-rendering (for
// example right after a validation pass repaints every error line), and the
// popover then never opens. Re-click until an option is really on screen
// instead of waiting out the click timeout on a closed list.
async function openOptions(page: Page, field, probe: string) {
  const option = page.getByRole('option', { name: probe, exact: true }).first()
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await field.scrollIntoViewIfNeeded()
    await field.click()
    try {
      await option.waitFor({ state: 'visible', timeout: 5_000 })
      return
    } catch {
      await page.keyboard.press('Escape')
    }
  }
  await option.waitFor({ state: 'visible', timeout: 5_000 })
}

async function choose(page: Page, id: string, value: string) {
  const field = page.locator(`[id="${id}"]`)
  if (await field.getAttribute('role') === 'radiogroup') {
    await field.getByText(value, { exact: true }).first().click()
    return
  }
  await openOptions(page, field, value)
  await page.getByRole('option', { name: value, exact: true }).first().click()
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

type Enquiry = {
  name: string
  email: string
  phone?: string
  replyMethod: string
  replyHours?: string
  language?: string
  category: string
  summary: string
  parties: string
  keyDate?: string
  keyDateMeaning?: string
  urgency: string
  representation: string
  proceeding?: string
  additional?: string
}

async function fillEnquiry(page: Page, enquiry: Enquiry) {
  await page.locator(`input[id="${ids.name}"]`).fill(enquiry.name)
  await page.locator(`input[id="${ids.email}"]`).fill(enquiry.email)
  if (enquiry.phone) await page.locator(`input[id="${ids.phone}"]`).fill(enquiry.phone)
  await choose(page, ids.replyMethod, enquiry.replyMethod)
  if (enquiry.replyHours) await choose(page, ids.replyHours, enquiry.replyHours)
  if (enquiry.language) await choose(page, ids.language, enquiry.language)
  await choose(page, ids.category, enquiry.category)
  await page.locator(`textarea[id="${ids.summary}"]`).fill(enquiry.summary)
  await page.locator(`textarea[id="${ids.parties}"]`).fill(enquiry.parties)
  if (enquiry.keyDate) await pickDate(page, ids.keyDate, enquiry.keyDate)
  if (enquiry.keyDateMeaning) await choose(page, ids.keyDateMeaning, enquiry.keyDateMeaning)
  await choose(page, ids.urgency, enquiry.urgency)
  await choose(page, ids.representation, enquiry.representation)
  if (enquiry.proceeding) await choose(page, ids.proceeding, enquiry.proceeding)
  if (enquiry.additional) await page.locator(`textarea[id="${ids.additional}"]`).fill(enquiry.additional)
  for (const id of [ids.noRepresentationAck, ids.noDeadlineAck, ids.noAdviceAck,
    ids.confidentialityAck, ids.contactConsent]) {
    await page.locator(`input[type="checkbox"][id="${id}"]`).check()
  }
}

async function expectBlankForm(page: Page) {
  for (const id of [ids.name, ids.email, ids.phone]) {
    await expect(page.locator(`input[id="${id}"]`)).toHaveValue('')
  }
  for (const id of [ids.summary, ids.parties, ids.additional]) {
    await expect(page.locator(`textarea[id="${id}"]`)).toHaveValue('')
  }
  for (const id of [ids.noRepresentationAck, ids.noDeadlineAck, ids.noAdviceAck,
    ids.confidentialityAck, ids.contactConsent]) {
    await expect(page.locator(`input[type="checkbox"][id="${id}"]`)).not.toBeChecked()
  }
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(24)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(24)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual(requiredIds)
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  const names = id => byId[id][byId[id].type].options.map(option => option.name)
  // The exit criterion lives here: the prospect is told, on the form itself and
  // as required acknowledgements, that sending appoints no lawyer and stops no
  // clock, and the firm's own urgent-contact block sits above every question.
  for (const id of [ids.noRepresentationAck, ids.noDeadlineAck, ids.noAdviceAck,
    ids.confidentialityAck, ids.contactConsent]) {
    expect(byId[id]).toMatchObject({ type: 'checkbox', required: true })
  }
  expect(byId[ids.noRepresentationAck].help).toContain('אינה יוצרת ייצוג')
  expect(byId[ids.noDeadlineAck].help).toContain('אינו עוצר מועדים')
  expect(byId[ids.contactInstructions].type).toBe('nf-text')
  expect(byId[ids.contactInstructions].content).toContain('פנו ישירות בטלפון')
  const order = form.properties.map(field => field.id)
  expect(order.indexOf(ids.contactInstructions)).toBeLessThan(order.indexOf(ids.name))
  // A minimal enquiry: the upload is optional, discouraged and plan-labelled,
  // and it is the only file field on the form.
  expect(byId[ids.attachment].required ?? false).toBe(false)
  expect(byId[ids.attachment].help).toContain('אל תעלו כאן את התיק המלא')
  expect(form.properties.filter(field => field.type === 'files')).toHaveLength(1)
  expect(form.properties.some(field => /payment|signature/.test(field.type))).toBe(false)
  // Party names are required for the firm's own conflict check, and the form
  // says plainly that it runs no such check itself.
  expect(byId[ids.parties]).toMatchObject({ type: 'text', required: true, multi_lines: true })
  expect(byId[ids.parties].help).toContain('אינו מבצע בדיקה אוטומטית')
  // A date is stored with its meaning, and both are optional.
  expect(byId[ids.keyDate]).toMatchObject({ type: 'date' })
  expect(byId[ids.keyDate].required ?? false).toBe(false)
  expect(byId[ids.keyDateMeaning].required ?? false).toBe(false)
  expect(names(ids.keyDateMeaning)).toContain(noKnownDate)
  expect(names(ids.keyDateMeaning)).toContain(writtenDeadline)
  // The reply channel is the prospect's own safety decision.
  expect(byId[ids.replyMethod]).toMatchObject({ type: 'select', required: true })
  expect(names(ids.replyMethod)).toContain(phoneNoMessage)
  expect(names(ids.replyMethod)).toContain(discreetEmail)
  expect(byId[ids.phone].required ?? false).toBe(false)
  // Urgency is declared by the client and never promised by the firm.
  expect(names(ids.urgency)).toContain('אינני יודע/ת')
  expect(byId[ids.urgency].help).toContain('אינה התחייבות שלנו לזמן מענה')
  expect(names(ids.representation)).toContain(unsureRepresentation)
  expect(names(ids.category)).toContain('אחר או אינני בטוח/ה')
  // Nothing sensitive is asked for up front.
  const outOfScope = /(תעודת זהות|ת\.ז|דרכון|מידע רפואי|כרטיס אשראי|חשבון בנק|מספר תיק)/
  for (const field of form.properties) {
    expect(outOfScope.test(field.name)).toBe(false)
    expect(field.prefill ?? null).toBeNull()
  }
  expect(form.auto_save ?? false).toBe(false)
  expect(form.enable_partial_submissions ?? false).toBe(false)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a routine enquiry and an urgent one that is sent to the real contact details', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(13)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('אינה יוצרת ייצוג')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/פנייה ראשונית למשרד עורכי דין/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /אינה יוצרת ייצוג/)

  await fillEnquiry(page, {
    name: 'בדיקת פונה', email: 'prospect@example.test', replyMethod: emailOnly,
    category: contracts, summary: 'בדיקה: ספק הפסיק לספק שירות באמצע התקשרות.',
    parties: 'בדיקה: חברת ספק בע"מ', urgency: urgencyNone, representation: noRepresentation,
  })
  await page.getByRole('button', { name: submit, exact: true }).click()
  await expect(page.locator('.template-demo-success')).toBeVisible()
  await page.locator('.template-demo-success a').click()
  await page.waitForURL(new RegExp(`/register\\?.*template=${slug}`), { timeout: 30_000 })
  await page.locator(`a[href*="/login?"][href*="template=${slug}"]`).first().click()
  await expect(page.getByRole('heading', { name: 'התחברות ל-Formy', exact: true })).toBeVisible()
  await ready(page)
  await page.locator('input[name="email"]').fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const login = page.waitForResponse(response => response.url() === `${apiBase}/login` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const token = (await (await login).json()).token
  await page.waitForURL(new RegExp(`/forms/create\\?.*template=${slug}`), { timeout: 30_000 })
  // Creation is a two-step wizard: a template arrives preselected on the method
  // step as a proposal, and the editor opens only once that is confirmed.
  await expect(page.getByTestId('create-method-predefined')).toBeVisible()
  await page.getByTestId('wizard-continue').click()
  await expect(page.getByTestId('save-form-button')).toBeVisible({ timeout: 30_000 })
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
    [ids.name]: 'בדיקת פונה', [ids.email]: 'prospect@example.test',
    [ids.replyMethod]: emailOnly, [ids.category]: contracts,
    [ids.summary]: 'בדיקה: ספק הפסיק לספק שירות באמצע התקשרות.',
    [ids.parties]: 'בדיקה: חברת ספק בע"מ', [ids.urgency]: urgencyNone,
    [ids.representation]: noRepresentation, [ids.noRepresentationAck]: true,
    [ids.noDeadlineAck]: true, [ids.noAdviceAck]: true,
    [ids.confidentialityAck]: true, [ids.contactConsent]: true,
  }
  for (const [override, invalidId] of [
    [{ [ids.name]: undefined }, ids.name],
    // A reply address that cannot be replied to is not a contact detail.
    [{ [ids.email]: undefined }, ids.email],
    [{ [ids.email]: 'not-an-address' }, ids.email],
    // How to answer safely is the prospect's decision, not an afterthought.
    [{ [ids.replyMethod]: undefined }, ids.replyMethod],
    [{ [ids.category]: undefined }, ids.category],
    [{ [ids.summary]: undefined }, ids.summary],
    // Without party names the firm cannot run a conflict check at all.
    [{ [ids.parties]: undefined }, ids.parties],
    [{ [ids.urgency]: undefined }, ids.urgency],
    [{ [ids.representation]: undefined }, ids.representation],
    // Each boundary is the prospect's own acknowledgement, so none may pass
    // unticked: no representation, no tolled deadline, no advice, no privilege.
    [{ [ids.noRepresentationAck]: false }, ids.noRepresentationAck],
    [{ [ids.noDeadlineAck]: false }, ids.noDeadlineAck],
    [{ [ids.noAdviceAck]: false }, ids.noAdviceAck],
    [{ [ids.confidentialityAck]: false }, ids.confidentialityAck],
    [{ [ids.contactConsent]: false }, ids.contactConsent],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than quietly stored as a new value.
    [{ [ids.replyMethod]: 'legal-reply-email' }, ids.replyMethod],
    [{ [ids.category]: 'legal-cat-contracts' }, ids.category],
    [{ [ids.urgency]: 'legal-urgency-none' }, ids.urgency],
    [{ [ids.representation]: 'legal-rep-none' }, ids.representation],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = Object.keys((await response.json()).errors)
    expect(errors.some(key => key === invalidId || key.startsWith(`${invalidId}.`))).toBe(true)
    // A minimal enquiry stays minimal: no optional field, and above all no
    // upload, phone number or key date, may be demanded as a side effect of
    // another field failing.
    for (const optional of optionalIds) {
      if (Object.prototype.hasOwnProperty.call(override, optional)) continue
      expect(errors.some(key => key === optional || key.startsWith(`${optional}.`))).toBe(false)
    }
  }

  // The ticket's two synthetic cases:
  //   case 1, desktop and mouse - a routine matter with no deadline, answered
  //   by email only because that is the channel the prospect chose;
  //   case 2, mobile and keyboard - an urgent written deadline, where the form
  //   points at the firm's real contact details instead of promising anything.
  const cases: Array<{ viewport: { width: number, height: number }, keyboard: boolean, refill: boolean, enquiry: Enquiry }> = [
    {
      viewport: { width: 1280, height: 900 }, keyboard: false, refill: true,
      enquiry: {
        name: 'בדיקת פונה דנה', email: 'dana@example.test', replyMethod: emailOnly,
        replyHours: 'אחר הצהריים או ערב', language: 'עברית', category: contracts,
        summary: 'בדיקה: ספק הפסיק לספק שירות באמצע התקשרות ואינו משיב לפניות.',
        parties: 'בדיקה: חברת ספק בע"מ; בדיקה: מנהל התפעול',
        keyDateMeaning: noKnownDate, urgency: urgencyNone,
        representation: noRepresentation, proceeding: 'לא נפתח הליך',
        additional: 'בדיקה: מעדיפה לא לקבל שיחות בשעות העבודה.',
      },
    },
    {
      viewport: { width: 390, height: 844 }, keyboard: true, refill: false,
      enquiry: {
        name: 'בדיקת פונה רותם', email: 'rotem@example.test', phone: '0500000000',
        replyMethod: phoneNoMessage, category: labor,
        summary: 'בדיקה: קיבלתי מכתב זימון לשימוע ובו נדרשת תשובה בתוך שבעה ימים.',
        parties: 'בדיקה: מעסיק בע"מ; בדיקה: מנהלת משאבי אנוש',
        keyDate: '2026-09-22', keyDateMeaning: writtenDeadline,
        urgency: urgencyDays, representation: noRepresentation,
      },
    },
  ]
  for (const [index, testCase] of cases.entries()) {
    const context = await browser.newContext({ viewport: testCase.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expectBlankForm(respondent)
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.name}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.parties}"]`)).toHaveAttribute('aria-invalid', 'true')
      // Leaving out a phone number, a key date, an upload or a note is not an
      // error: a minimal enquiry has to be sendable.
      await expect(respondent.locator(`input[id="${ids.phone}"]`)).not.toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`[id="${ids.keyDate}"]`)).not.toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`[id="${ids.attachment}"]`)).not.toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`textarea[id="${ids.additional}"]`)).not.toHaveAttribute('aria-invalid', 'true')
    }
    // Both limits are on screen while the enquiry is being written, not only
    // after it is sent, and so is the urgent-contact route.
    await expect(respondent.getByText('אינה יוצרת ייצוג', { exact: false }).first()).toBeVisible()
    await expect(respondent.getByText('פנו ישירות בטלפון', { exact: false }).first()).toBeVisible()
    await fillEnquiry(respondent, testCase.enquiry)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await test.info().attach(index ? 'legal-urgent-deadline-mobile-rtl.png' : 'legal-routine-enquiry-desktop-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    const button = respondent.getByRole('button', { name: submit, exact: true })
    if (testCase.keyboard) {
      await button.focus()
      await respondent.keyboard.press('Enter')
    } else {
      await button.click()
    }
    expect((await submitted).ok()).toBe(true)
    // The success screen describes the enquiry that was stored. It never says a
    // lawyer was appointed, a case opened or a meeting booked, and it repeats
    // the deadline limit together with the real urgent-contact route.
    await expect(respondent.getByText('הפנייה נשמרה', { exact: false })).toBeVisible()
    await expect(respondent.getByText('אינה יוצרת ייצוג', { exact: false }).first()).toBeVisible()
    await expect(respondent.getByText('אינו עוצר מועדים ואינו מאריך תקופת התיישנות', { exact: false })).toBeVisible()
    await expect(respondent.getByText('פנו ישירות לפי פרטי הקשר', { exact: false })).toBeVisible()
    await expect(respondent.getByText('אינו קובע פגישה', { exact: false })).toBeVisible()
    const body = await respondent.locator('body').innerText()
    expect(body).not.toContain('תודה על פנייתך, נציג יחזור אליך')
    expect(body).not.toContain('נפתח תיק')
    if (testCase.refill) {
      // The next prospect starts from an empty form: no answer of the previous
      // person is offered as a default.
      await respondent.getByRole('button', { name: 'שליחת פנייה נוספת', exact: true }).click()
      await expectBlankForm(respondent)
    }
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)
  const rows = stored.data.map(record => record.data)
  const routine = rows.find(row => row[ids.category] === contracts)
  const urgent = rows.find(row => row[ids.category] === labor)
  expect(routine).toBeTruthy()
  expect(urgent).toBeTruthy()

  // Case one: a complete, useful enquiry that carries no phone number, no date
  // and no attachment - the minimal path really is enough.
  expect(routine[ids.replyMethod]).toBe(emailOnly)
  expect(routine[ids.urgency]).toBe(urgencyNone)
  expect(routine[ids.keyDateMeaning]).toBe(noKnownDate)
  expect(routine[ids.keyDate] ?? null).toBeNull()
  expect(routine[ids.phone] ?? null).toBeNull()
  expect(routine[ids.attachment] ?? null).toBeNull()
  expect(routine[ids.parties]).toContain('חברת ספק')

  // Case two: the urgent date is stored together with what it means, and with
  // the channel the prospect said is safe for them.
  expect(urgent[ids.keyDate]).toContain('2026-09-22')
  expect(urgent[ids.keyDateMeaning]).toBe(writtenDeadline)
  expect(urgent[ids.urgency]).toBe(urgencyDays)
  expect(urgent[ids.replyMethod]).toBe(phoneNoMessage)
  expect(urgent[ids.representation]).toBe(noRepresentation)

  // Both rows carry every boundary the prospect acknowledged, and nothing in a
  // stored row represents an accepted case, an appointment or a conflict check.
  const platformKeys = ['status', 'created_at', 'id', 'submission_id']
  for (const row of [routine, urgent]) {
    for (const id of [ids.noRepresentationAck, ids.noDeadlineAck, ids.noAdviceAck,
      ids.confidentialityAck, ids.contactConsent]) {
      expect(row[id]).toBeTruthy()
    }
    expect(row.status).toBe('completed')
    const answerKeys = Object.keys(row).filter(key => !platformKeys.includes(key))
    expect(answerKeys.some(key => /approv|accepted|retainer|conflict_?check|scheduled|booking|signature|payment/.test(key))).toBe(false)
  }

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  // Several option names contain a Hebrew gershayim written as a double quote
  // ('דוא"ל'), which a correct CSV writer doubles inside a quoted field. The
  // export is checked against that escaped form rather than the raw string, so
  // the assertion still proves the real value is there.
  const inCsv = (text: string) => text.replace(/"/g, '""')
  for (const text of [emailOnly, phoneNoMessage, contracts, labor, noKnownDate,
    writtenDeadline, urgencyNone, urgencyDays, noRepresentation]) {
    expect(csv).toContain(inCsv(text))
  }
  // A reader of the export sees who is waiting on a real date and who is not.
  expect(csv).toContain('בדיקת פונה דנה')
  expect(csv).toContain('בדיקת פונה רותם')
  await test.info().attach('legal-matter-enquiry-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains the legal enquiry intent through the creation wizard and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`legal-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת משרד עורכי דין')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  const registered = page.waitForResponse(response => response.url() === `${apiBase}/register` && response.request().method() === 'POST')
  await page.locator('button[type="submit"]').click()
  const response = await registered
  expect(response.ok()).toBe(true)
  const token = (await response.json()).token
  // /welcome is a retired route that now redirects to creation, carrying the
  // chosen template with it, so a registration started from a template link
  // still arrives holding that template.
  await page.waitForURL(new RegExp(`/forms/create\\?.*template=${slug}`), { timeout: 30_000 })
  await expect(page.getByTestId('create-method-predefined')).toBeVisible()
  await page.getByTestId('wizard-continue').click()
  await expect(page.getByTestId('save-form-button')).toBeVisible({ timeout: 30_000 })
  await ready(page)
  const created = page.waitForResponse(response => response.url() === `${apiBase}/open/forms` && response.request().method() === 'POST')
  await page.getByTestId('save-form-button').click()
  const createdResponse = await created
  expect(createdResponse.ok()).toBe(true)
  const { form } = await createdResponse.json()
  owned.push({ id: form.id, token })
  expectDefaults(form)
  expect(createdResponse.request().postDataJSON().template_source.slug).toBe(slug)
})
