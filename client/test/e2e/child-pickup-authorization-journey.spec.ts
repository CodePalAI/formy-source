import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'child-pickup-authorization-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'pickup-intro',
  program: 'pickup-program-reference',
  child: 'pickup-child-name',
  group: 'pickup-child-group',
  guardian: 'pickup-guardian-name',
  guardianRelationship: 'pickup-guardian-relationship',
  guardianEmail: 'pickup-guardian-email',
  guardianPhone: 'pickup-guardian-phone',
  action: 'pickup-action',
  previous: 'pickup-previous-reference',
  authorized: 'pickup-authorized-name',
  authorizedRelationship: 'pickup-authorized-relationship',
  authorizedPhone: 'pickup-authorized-phone',
  validityType: 'pickup-validity-type',
  validFrom: 'pickup-valid-from',
  validUntil: 'pickup-valid-until',
  restrictions: 'pickup-restrictions',
  restrictionsNote: 'pickup-restrictions-note',
  changeReason: 'pickup-change-reason',
  privacyNote: 'pickup-privacy-note',
  attachment: 'pickup-attachment',
  notes: 'pickup-notes',
  signature: 'pickup-signature',
  limitsNote: 'pickup-limits-note',
  verificationAck: 'pickup-verification-ack',
  urgencyAck: 'pickup-urgency-ack',
}
const requiredIds = [
  ids.program, ids.child, ids.guardian, ids.guardianRelationship, ids.guardianEmail,
  ids.action, ids.authorized, ids.authorizedRelationship, ids.validityType,
  ids.validFrom, ids.restrictions, ids.verificationAck, ids.urgencyAck,
]
const optionalIds = [
  ids.group, ids.guardianPhone, ids.previous, ids.authorizedPhone, ids.validUntil,
  ids.restrictionsNote, ids.changeReason, ids.attachment, ids.notes, ids.signature,
]
const parent = 'הורה'
const actionAuthorize = 'הרשאה חדשה למבוגר שעדיין לא רשום'
const actionRevoke = 'ביטול הרשאה קיימת'
const singleDay = 'יום בודד'
const openEnded = 'תוקף פתוח עד להודעה חדשה'
const mainGate = 'איסוף בשער הראשי בלבד'
const showId = 'הצגת מסמך מזהה בפני הצוות'
const noLimits = 'אין הגבלות מיוחדות'
const childName = 'בדיקת ילד איתי'
const programName = 'גן בדיקה "רקפת"'
const submit = 'שליחת ההרשאה לרישום'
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
  await openOptions(page, field, value)
  await page.getByRole('option', { name: value, exact: true }).first().click()
}

// Clicking the trigger can land while the field is still re-rendering (for
// example right after the empty-submit validation pass repaints every error
// line), and the popover then never opens. Re-click until an option is really
// on screen instead of waiting out the click timeout on a closed list.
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

// A multi-select keeps its list open between picks, so every value is chosen
// before the popover is dismissed.
async function chooseMany(page: Page, id: string, values: string[]) {
  const field = page.locator(`[id="${id}"]`)
  await openOptions(page, field, values[0])
  for (const value of values) {
    await page.getByRole('option', { name: value, exact: true }).first().click()
  }
  await page.keyboard.press('Escape')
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

type Record = {
  program: string, child: string, group?: string, guardian: string,
  guardianRelationship: string, guardianEmail: string, action: string,
  previous?: string, authorized: string, authorizedRelationship: string,
  validityType: string, validFrom: string, validUntil?: string,
  restrictions: string[], restrictionsNote?: string, changeReason?: string,
  notes?: string,
}

async function fillRecord(page: Page, record: Record) {
  await ready(page)
  await page.locator(`input[id="${ids.program}"]`).fill(record.program)
  await page.locator(`input[id="${ids.child}"]`).fill(record.child)
  if (record.group) await page.locator(`input[id="${ids.group}"]`).fill(record.group)
  await page.locator(`input[id="${ids.guardian}"]`).fill(record.guardian)
  await choose(page, ids.guardianRelationship, record.guardianRelationship)
  await page.locator(`input[id="${ids.guardianEmail}"]`).fill(record.guardianEmail)
  await choose(page, ids.action, record.action)
  if (record.previous) await page.locator(`input[id="${ids.previous}"]`).fill(record.previous)
  await page.locator(`input[id="${ids.authorized}"]`).fill(record.authorized)
  await page.locator(`input[id="${ids.authorizedRelationship}"]`).fill(record.authorizedRelationship)
  await choose(page, ids.validityType, record.validityType)
  await pickDate(page, ids.validFrom, record.validFrom)
  if (record.validUntil) await pickDate(page, ids.validUntil, record.validUntil)
  await chooseMany(page, ids.restrictions, record.restrictions)
  if (record.restrictionsNote) await page.locator(`textarea[id="${ids.restrictionsNote}"]`).fill(record.restrictionsNote)
  if (record.changeReason) await page.locator(`textarea[id="${ids.changeReason}"]`).fill(record.changeReason)
  if (record.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(record.notes)
  await page.locator(`input[type="checkbox"][id="${ids.verificationAck}"]`).check()
  await page.locator(`input[type="checkbox"][id="${ids.urgencyAck}"]`).check()
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(26)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(26)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual(requiredIds)
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion lives here: authorize, change and revoke are one
  // explicit answer, so a revocation can never read as another addition.
  expect(byId[ids.action]).toMatchObject({ type: 'select', required: true })
  expect(byId[ids.action].select.options.map(option => option.id)).toEqual([
    'pickup-action-authorize', 'pickup-action-change', 'pickup-action-revoke',
  ])
  // Dates: a start is mandatory and an open-ended permission is a deliberate,
  // named choice rather than a blank field.
  expect(byId[ids.validFrom]).toMatchObject({ type: 'date', required: true })
  expect(byId[ids.validUntil].required ?? false).toBe(false)
  expect(byId[ids.validityType].select.options.map(option => option.id)).toEqual([
    'pickup-validity-single-day', 'pickup-validity-range', 'pickup-validity-open',
  ])
  // The renderer reads options from field[field.type]; parking them under
  // `select` on a multi_select renders an empty, unusable list.
  expect(byId[ids.restrictions]).toMatchObject({ type: 'multi_select', required: true })
  expect(byId[ids.restrictions].multi_select.options).toHaveLength(5)
  expect(byId[ids.restrictions].select).toBeUndefined()
  // Both boundary acknowledgements are required, so neither is skippable.
  expect(byId[ids.verificationAck]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.urgencyAck]).toMatchObject({ type: 'checkbox', required: true })
  // Nothing in the saved structure records a staff decision, and no identity
  // document is ever demanded.
  expect(form.properties.some(field => /decision|approv|verified|status|release/.test(field.id))).toBe(false)
  const identityOrPrivate = /(^|\s)(תעודת זהות|ת\.ז|ספח|דרכון|תלוש|משכורת|הכנסה|מצב משפחתי|היריון|הריון|דת|מוצא|מצב בריאות|צו|משמורת)(\s|$)/
  for (const field of form.properties) {
    expect(identityOrPrivate.test(field.name)).toBe(false)
    for (const option of field[field.type]?.options ?? []) {
      expect(identityOrPrivate.test(option.name)).toBe(false)
    }
    expect(field.prefill ?? null).toBeNull()
    expect(field.prefill_today ?? false).toBe(false)
  }
  expect(form.properties.filter(field => field.type === 'files')).toHaveLength(1)
  expect(byId[ids.attachment].required ?? false).toBe(false)
  expect(byId[ids.signature].required ?? false).toBe(false)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a one-day pickup permission and a later revocation kept as independent records', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(13)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('לא אימות זהות')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/טופס אישור איסוף ילד/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /לא אימות זהות ולא הכרעה במשמורת/)

  await fillRecord(page, {
    program: programName, child: childName, guardian: 'בדיקת הורה',
    guardianRelationship: parent, guardianEmail: 'preview@example.test',
    action: actionAuthorize, authorized: 'בדיקת סבתא',
    authorizedRelationship: 'סבתא', validityType: singleDay,
    validFrom: '2026-09-22', validUntil: '2026-09-22',
    restrictions: [mainGate],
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
  // The template CTA navigates client-side, which can outrun the default
  // 5s expect timeout on a cold dev build.
  await page.waitForURL(new RegExp(`/forms/create\\?.*template=${slug}`), { timeout: 30_000 })
  // Creation is a two-step wizard: a template arrives on the method step as one
  // of the ways to start, and choosing that row is what opens the editor.
  await page.getByTestId('create-method-predefined').click()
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
    [ids.program]: programName, [ids.child]: childName,
    [ids.guardian]: 'בדיקת הורה', [ids.guardianRelationship]: parent,
    [ids.guardianEmail]: 'guardian@example.test', [ids.action]: actionAuthorize,
    [ids.authorized]: 'בדיקת סבתא', [ids.authorizedRelationship]: 'סבתא',
    [ids.validityType]: singleDay, [ids.validFrom]: '2026-09-22',
    [ids.restrictions]: [mainGate],
    [ids.verificationAck]: true, [ids.urgencyAck]: true,
  }
  for (const [override, invalidId] of [
    // Without the programme and the child there is no record to file, and a
    // record that cannot be filed protects nobody.
    [{ [ids.program]: undefined }, ids.program],
    [{ [ids.child]: undefined }, ids.child],
    [{ [ids.guardian]: undefined }, ids.guardian],
    [{ [ids.guardianRelationship]: undefined }, ids.guardianRelationship],
    [{ [ids.guardianEmail]: undefined }, ids.guardianEmail],
    [{ [ids.guardianEmail]: 'not-an-email' }, ids.guardianEmail],
    // Authorize, change and revoke must be stated, never inferred.
    [{ [ids.action]: undefined }, ids.action],
    [{ [ids.authorized]: undefined }, ids.authorized],
    [{ [ids.authorizedRelationship]: undefined }, ids.authorizedRelationship],
    // An authorization with no start date cannot be checked at the gate.
    [{ [ids.validityType]: undefined }, ids.validityType],
    [{ [ids.validFrom]: undefined }, ids.validFrom],
    // "No special restrictions" is an option, so an empty answer is refused
    // rather than read as a deliberate absence of conditions.
    [{ [ids.restrictions]: undefined }, ids.restrictions],
    [{ [ids.restrictions]: [] }, ids.restrictions],
    // Both boundary acknowledgements are the guardian's own words that this is
    // not an approval and not an urgent channel; an unticked box is no default.
    [{ [ids.verificationAck]: false }, ids.verificationAck],
    [{ [ids.urgencyAck]: false }, ids.urgencyAck],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than quietly stored as a new value.
    [{ [ids.action]: 'pickup-action-revoke' }, ids.action],
    [{ [ids.validityType]: 'pickup-validity-single-day' }, ids.validityType],
    [{ [ids.restrictions]: ['pickup-limit-main-gate'] }, ids.restrictions],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = Object.keys((await response.json()).errors)
    expect(errors.some(key => key === invalidId || key.startsWith(`${invalidId}.`))).toBe(true)
    // No identity document and no upload is ever demanded: every optional field
    // must stay genuinely optional.
    for (const optional of optionalIds) {
      if (Object.prototype.hasOwnProperty.call(override, optional)) continue
      expect(errors.some(key => key === optional || key.startsWith(`${optional}.`))).toBe(false)
    }
  }

  // The ticket's two synthetic cases:
  //   case 1, desktop and mouse - a one-day alternate pickup permission;
  //   case 2, mobile and keyboard - a separate open-ended permission and a
  //   later revocation of the first one, which stays unresolved because no
  //   staff acknowledgement exists anywhere in the form.
  const cases: Array<{ viewport: { width: number, height: number }, keyboard: boolean, records: Record[] }> = [
    {
      viewport: { width: 1280, height: 900 }, keyboard: false,
      records: [
        {
          program: programName, child: childName, group: 'קבוצת בדיקה',
          guardian: 'בדיקת הורה נועה', guardianRelationship: parent,
          guardianEmail: 'guardian-a@example.test', action: actionAuthorize,
          authorized: 'בדיקת סבתא', authorizedRelationship: 'סבתא',
          validityType: singleDay, validFrom: '2026-09-22', validUntil: '2026-09-22',
          restrictions: [mainGate, showId],
          restrictionsNote: 'איסוף בדיוני לצורכי בדיקה, בשער הראשי בלבד.',
          notes: 'רשומה בדיונית. לא צורף שום מסמך.',
        },
      ],
    },
    {
      viewport: { width: 390, height: 844 }, keyboard: true,
      records: [
        {
          program: programName, child: childName, group: 'קבוצת בדיקה',
          guardian: 'בדיקת הורה נועה', guardianRelationship: parent,
          guardianEmail: 'guardian-b@example.test', action: actionAuthorize,
          authorized: 'בדיקת שכנה', authorizedRelationship: 'שכנה',
          validityType: openEnded, validFrom: '2026-09-23',
          restrictions: [noLimits],
          notes: 'רשומה בדיונית שנייה, תוקף פתוח.',
        },
        {
          program: programName, child: childName, group: 'קבוצת בדיקה',
          guardian: 'בדיקת הורה נועה', guardianRelationship: parent,
          guardianEmail: 'guardian-c@example.test', action: actionRevoke,
          previous: 'הרשאה בדיונית מיום 22/09/2026 עבור בדיקת סבתא',
          authorized: 'בדיקת סבתא', authorizedRelationship: 'סבתא',
          validityType: singleDay, validFrom: '2026-09-24', validUntil: '2026-09-24',
          restrictions: [noLimits],
          changeReason: 'ההסדר הבדיוני הסתיים.',
          notes: 'ביטול בדיוני. ממתין לטיפול של איש צוות.',
        },
      ],
    },
  ]
  for (const [index, testCase] of cases.entries()) {
    const context = await browser.newContext({ viewport: testCase.viewport })
    const respondent = await context.newPage()
    for (const [position, record] of testCase.records.entries()) {
      await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
      await expect(respondent.locator(`input[id="${ids.program}"]`)).toHaveValue('')
      await expect(respondent.locator(`input[id="${ids.previous}"]`)).toHaveValue('')
      await expect(respondent.locator(`input[type="checkbox"][id="${ids.verificationAck}"]`)).not.toBeChecked()
      await expect(respondent.locator(`input[type="checkbox"][id="${ids.urgencyAck}"]`)).not.toBeChecked()
      if (!index && !position) {
        await respondent.getByRole('button', { name: submit, exact: true }).click()
        await expect(respondent.locator(`input[id="${ids.program}"]`)).toHaveAttribute('aria-invalid', 'true')
        await expect(respondent.locator(`input[id="${ids.authorized}"]`)).toHaveAttribute('aria-invalid', 'true')
        // No optional field may be flagged: a record with no previous
        // reference, no phone, no upload and no signature is complete.
        await expect(respondent.locator(`input[id="${ids.previous}"]`)).not.toHaveAttribute('aria-invalid', 'true')
        await expect(respondent.locator(`[id="${ids.attachment}"]`)).not.toHaveAttribute('aria-invalid', 'true')
      }
      await fillRecord(respondent, record)
      expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      if (!position) {
        await test.info().attach(index ? 'child-pickup-mobile-rtl.png' : 'child-pickup-desktop-rtl.png', {
          body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
        })
      }
      const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
      const button = respondent.getByRole('button', { name: submit, exact: true })
      if (testCase.keyboard) {
        await button.focus()
        await respondent.keyboard.press('Enter')
      } else {
        await button.click()
      }
      expect((await submitted).ok()).toBe(true)
      // The success screen describes what was recorded and denies the approval,
      // the automatic list update, the revocation elsewhere and the identity
      // check, then sends anything urgent to the programme directly.
      await expect(respondent.getByText('הרשומה ממתינה לטיפול של איש צוות', { exact: false })).toBeVisible()
      await expect(respondent.getByText('היא אינה אישור', { exact: false })).toBeVisible()
      await expect(respondent.getByText('אינה מבטלת הרשאה קודמת בשום מערכת', { exact: false })).toBeVisible()
      await expect(respondent.getByText('אינו מזהה את מי שמגיע בפועל לשער', { exact: false })).toBeVisible()
      await expect(respondent.getByText('צרו קשר ישיר עם המסגרת', { exact: false })).toBeVisible()
    }
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(3)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(3)
  const rows = stored.data.map(record => record.data)
  const at = email => rows.find(row => row[ids.guardianEmail] === email)
  const dayPermission = at('guardian-a@example.test')
  const openPermission = at('guardian-b@example.test')
  const revocation = at('guardian-c@example.test')
  for (const row of [dayPermission, openPermission, revocation]) expect(row).toBeTruthy()

  // Case one: a one-day permission with a named adult, a start, an end and
  // explicit conditions.
  expect(dayPermission[ids.child]).toBe(childName)
  expect(dayPermission[ids.authorized]).toBe('בדיקת סבתא')
  expect(dayPermission[ids.action]).toBe(actionAuthorize)
  expect(dayPermission[ids.validityType]).toBe(singleDay)
  expect(dayPermission[ids.validFrom]).toContain('2026-09-22')
  expect(dayPermission[ids.validUntil]).toContain('2026-09-22')
  expect(dayPermission[ids.restrictions]).toEqual([mainGate, showId])
  expect(dayPermission[ids.attachment] ?? null).toBeNull()
  expect(dayPermission[ids.signature] ?? null).toBeNull()

  // Case two: an open-ended permission carries no end date, and the later
  // revocation is its own dated record naming the authorization it removes.
  expect(openPermission[ids.validityType]).toBe(openEnded)
  expect(openPermission[ids.validUntil] ?? null).toBeNull()
  expect(revocation[ids.action]).toBe(actionRevoke)
  expect(revocation[ids.previous]).toContain('22/09/2026')
  expect(revocation[ids.authorized]).toBe(dayPermission[ids.authorized])
  expect(revocation[ids.validFrom]).toContain('2026-09-24')

  // The heart of the exit criterion: revoking changes nothing about the record
  // it revokes. The original permission is stored exactly as it was submitted,
  // so the pair has to be read by a person rather than resolved by the form.
  expect(dayPermission[ids.action]).toBe(actionAuthorize)
  expect(dayPermission[ids.validUntil]).toContain('2026-09-22')
  expect(rows).toHaveLength(3)

  // The platform adds its own submission metadata to every row on every form.
  // "status" there is the submission lifecycle ("completed"), not a staff
  // decision, so it is separated out instead of being read as an answer.
  const platformKeys = ['status', 'created_at', 'id', 'submission_id']
  for (const row of [dayPermission, openPermission, revocation]) {
    expect(row.status).toBe('completed')
    // Nothing the template stores is a staff acknowledgement, an approval or a
    // verified-identity flag: the acknowledgement stays unresolved by design,
    // and the two "ack" fields are the guardian's own, not the programme's.
    const answerKeys = Object.keys(row)
      .filter(key => ![ids.verificationAck, ids.urgencyAck].includes(key) && !platformKeys.includes(key))
    expect(answerKeys.length).toBeGreaterThan(10)
    expect(answerKeys.some(key => /approv|decision|verified|confirmed|released|status/.test(key))).toBe(false)
    expect(answerKeys.some(key => /identity|passport|id-number|custody/.test(key))).toBe(false)
    // Both guardian acknowledgements were required to submit at all.
    expect(row[ids.verificationAck]).toBeTruthy()
    expect(row[ids.urgencyAck]).toBeTruthy()
  }

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [childName, actionAuthorize, actionRevoke, singleDay, openEnded, mainGate]) {
    expect(csv).toContain(text)
  }
  // A reader of the export sees the permission and its revocation side by side.
  expect(csv).toContain('guardian-a@example.test')
  expect(csv).toContain('guardian-c@example.test')
  await test.info().attach('child-pickup-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains the pickup authorization intent through the creation wizard and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`program-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מנהלת גן')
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
  await expect(page).not.toHaveURL(/\/welcome/)
  await page.getByTestId('create-method-predefined').click()
  await expect(page.getByTestId('save-form-button')).toBeVisible({ timeout: 30_000 })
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
