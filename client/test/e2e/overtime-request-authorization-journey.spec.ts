import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'overtime-request-authorization-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'ot-intro',
  recordType: 'ot-record-type',
  reference: 'ot-request-reference',
  employeeName: 'ot-employee-name',
  team: 'ot-team',
  employeeEmail: 'ot-employee-email',
  workDate: 'ot-work-date',
  startTime: 'ot-start-time',
  endTime: 'ot-end-time',
  crossesMidnight: 'ot-crosses-midnight',
  endDate: 'ot-end-date',
  proposedHours: 'ot-proposed-hours',
  project: 'ot-project',
  reason: 'ot-reason',
  alternatives: 'ot-alternatives',
  managerName: 'ot-manager-name',
  managerEmail: 'ot-manager-email',
  employeeAck: 'ot-employee-ack',
  decisionSection: 'ot-decision-section',
  decision: 'ot-decision',
  approvedHours: 'ot-approved-hours',
  conditions: 'ot-decision-conditions',
  decisionDate: 'ot-decision-date',
  decisionBy: 'ot-decision-by',
  timeRecord: 'ot-time-record-reference',
  supportingFile: 'ot-supporting-file',
  notes: 'ot-notes',
}
const requiredIds = [
  ids.recordType, ids.reference, ids.employeeName, ids.workDate, ids.startTime,
  ids.endTime, ids.crossesMidnight, ids.proposedHours, ids.project, ids.reason,
  ids.managerName, ids.managerEmail, ids.employeeAck,
]
const optionalIds = [
  ids.team, ids.employeeEmail, ids.endDate, ids.alternatives, ids.decision,
  ids.approvedHours, ids.conditions, ids.decisionDate, ids.decisionBy,
  ids.timeRecord, ids.supportingFile, ids.notes,
]
const requestType = 'בקשה של עובד לשעות נוספות'
const decisionType = 'החלטת מנהל על בקשה קיימת'
const sameDay = 'לא, המשמרת מסתיימת באותו יום'
const nextDay = 'כן, המשמרת מסתיימת ביום למחרת'
const reduced = 'אושר בהיקף מופחת'
const revisionNeeded = 'נדרש תיקון או הבהרה'
const refReduced = 'OT-DEMO-2026-09-15-A'
const refMidnight = 'OT-DEMO-2026-09-18-B'
const submit = 'שמירת הרשומה'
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
  await field.scrollIntoViewIfNeeded()
  await field.click()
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

type Record = {
  recordType: string, reference: string, employeeName: string, workDate: string,
  startTime: string, endTime: string, crossesMidnight: string, proposedHours: string,
  project: string, reason: string, managerName: string, managerEmail: string,
  team?: string, employeeEmail?: string, endDate?: string, alternatives?: string,
  decision?: string, approvedHours?: string, conditions?: string, decisionDate?: string,
  decisionBy?: string, timeRecord?: string, notes?: string,
}

async function fillRecord(page: Page, record: Record) {
  await ready(page)
  await choose(page, ids.recordType, record.recordType)
  await page.locator(`input[id="${ids.reference}"]`).fill(record.reference)
  await page.locator(`input[id="${ids.employeeName}"]`).fill(record.employeeName)
  if (record.team) await page.locator(`input[id="${ids.team}"]`).fill(record.team)
  if (record.employeeEmail) await page.locator(`input[id="${ids.employeeEmail}"]`).fill(record.employeeEmail)
  await pickDate(page, ids.workDate, record.workDate)
  await page.locator(`input[id="${ids.startTime}"]`).fill(record.startTime)
  await page.locator(`input[id="${ids.endTime}"]`).fill(record.endTime)
  await choose(page, ids.crossesMidnight, record.crossesMidnight)
  if (record.endDate) await pickDate(page, ids.endDate, record.endDate)
  await page.locator(`input[id="${ids.proposedHours}"]`).fill(record.proposedHours)
  await page.locator(`input[id="${ids.project}"]`).fill(record.project)
  await page.locator(`textarea[id="${ids.reason}"]`).fill(record.reason)
  if (record.alternatives) await page.locator(`textarea[id="${ids.alternatives}"]`).fill(record.alternatives)
  await page.locator(`input[id="${ids.managerName}"]`).fill(record.managerName)
  await page.locator(`input[id="${ids.managerEmail}"]`).fill(record.managerEmail)
  await page.locator(`input[type="checkbox"][id="${ids.employeeAck}"]`).check()
  if (record.decision) await choose(page, ids.decision, record.decision)
  if (record.approvedHours) await page.locator(`input[id="${ids.approvedHours}"]`).fill(record.approvedHours)
  if (record.conditions) await page.locator(`textarea[id="${ids.conditions}"]`).fill(record.conditions)
  if (record.decisionDate) await pickDate(page, ids.decisionDate, record.decisionDate)
  if (record.decisionBy) await page.locator(`input[id="${ids.decisionBy}"]`).fill(record.decisionBy)
  if (record.timeRecord) await page.locator(`input[id="${ids.timeRecord}"]`).fill(record.timeRecord)
  if (record.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(record.notes)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(27)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(27)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual(requiredIds)
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion lives here: the request and the decision are two record
  // types joined by one reference, and the proposed and approved hours are two
  // separate numbers so a reduced approval stays readable.
  expect(byId[ids.recordType]).toMatchObject({ type: 'select', required: true })
  expect(byId[ids.recordType].select.options.map(option => option.name)).toEqual([requestType, decisionType])
  expect(byId[ids.reference]).toMatchObject({ type: 'text', required: true })
  expect(byId[ids.proposedHours]).toMatchObject({ type: 'number', required: true })
  expect(byId[ids.approvedHours]).toMatchObject({ type: 'number' })
  expect(byId[ids.approvedHours].required ?? false).toBe(false)
  // A cross-midnight shift must declare itself; the end date stays optional
  // because most shifts end the same day.
  expect(byId[ids.crossesMidnight]).toMatchObject({ type: 'select', required: true })
  expect(byId[ids.endDate]).toMatchObject({ type: 'date' })
  expect(byId[ids.endDate].required ?? false).toBe(false)
  // No decision field is required, because a request record must be able to
  // carry no decision at all.
  for (const id of [ids.decision, ids.conditions, ids.decisionDate, ids.decisionBy]) {
    expect(byId[id].required ?? false).toBe(false)
  }
  expect(byId[ids.decision].select.options.map(option => option.name))
    .toEqual(['ממתין להחלטה', 'אושר במלואו', reduced, 'נדחה', revisionNeeded])
  expect(byId[ids.employeeAck]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.supportingFile]).toMatchObject({ type: 'files' })
  expect(byId[ids.supportingFile].required ?? false).toBe(false)
  for (const field of form.properties) {
    expect(field.prefill ?? null).toBeNull()
    expect(field.prefill_today ?? false).toBe(false)
  }
  // No signature, no payment, and no wage or rate field anywhere.
  expect(form.properties.some(field => field.type === 'signature')).toBe(false)
  expect(form.properties.some(field => field.type === 'payment')).toBe(false)
  expect(form.properties.some(field => /תעריף|שכר|סכום|עלות/.test(field.name))).toBe(false)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a request approved for fewer hours and a cross-midnight request sent back for clarification', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(13)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('לא דיווח שכר')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/טופס בקשה ואישור שעות נוספות/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /אינו מחשבון שכר ואינו מעדכן שכר/)

  await fillRecord(page, {
    recordType: requestType, reference: 'בדיקת תצוגה מקדימה',
    employeeName: 'בדיקת עובדת', workDate: '2026-09-15',
    startTime: '18:00', endTime: '22:00', crossesMidnight: sameDay,
    proposedHours: '4', project: 'בדיקת פרויקט', reason: 'סיבת בדיקה',
    managerName: 'בדיקת מנהל', managerEmail: 'preview@example.test',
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
    [ids.recordType]: requestType, [ids.reference]: refReduced,
    [ids.employeeName]: 'בדיקת עובדת', [ids.workDate]: '2026-09-15',
    [ids.startTime]: '18:00', [ids.endTime]: '22:00', [ids.crossesMidnight]: sameDay,
    [ids.proposedHours]: 4, [ids.project]: 'בדיקת העברת נתונים',
    [ids.reason]: 'סיבת בדיקה עסקית', [ids.managerName]: 'בדיקת מנהל',
    [ids.managerEmail]: 'manager@example.test', [ids.employeeAck]: true,
  }
  for (const [override, invalidId] of [
    // The record type and the reference are what join a decision to a request,
    // so neither can be omitted on either record.
    [{ [ids.recordType]: undefined }, ids.recordType],
    [{ [ids.reference]: undefined }, ids.reference],
    [{ [ids.employeeName]: undefined }, ids.employeeName],
    [{ [ids.workDate]: undefined }, ids.workDate],
    [{ [ids.startTime]: undefined }, ids.startTime],
    [{ [ids.endTime]: undefined }, ids.endTime],
    // Without this answer a 22:00-02:00 shift cannot be read as four hours or
    // as twenty, so it is refused rather than guessed.
    [{ [ids.crossesMidnight]: undefined }, ids.crossesMidnight],
    [{ [ids.proposedHours]: undefined }, ids.proposedHours],
    [{ [ids.reason]: undefined }, ids.reason],
    [{ [ids.managerName]: undefined }, ids.managerName],
    // The acknowledgement is the employee's word that submitting is not
    // approval; an unticked box is not a silent default.
    [{ [ids.employeeAck]: false }, ids.employeeAck],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than quietly stored as a new value.
    [{ [ids.recordType]: 'ot-type-request' }, ids.recordType],
    [{ [ids.crossesMidnight]: 'ot-midnight-yes' }, ids.crossesMidnight],
    [{ [ids.decision]: 'ot-decision-approved' }, ids.decision],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = Object.keys((await response.json()).errors)
    expect(errors.some(key => key === invalidId || key.startsWith(`${invalidId}.`))).toBe(true)
    // Every decision field, the end date and the upload are genuinely optional:
    // a request record carries none of them and must still be accepted.
    for (const optional of optionalIds) {
      if (Object.prototype.hasOwnProperty.call(override, optional)) continue
      expect(errors.some(key => key === optional || key.startsWith(`${optional}.`))).toBe(false)
    }
  }

  // The ticket's two synthetic cases, each filed as a request record and then a
  // separate manager decision record against the same reference:
  //   case 1, desktop and mouse - four hours proposed, two and a half approved;
  //   case 2, mobile and keyboard - a 22:00-02:00 shift sent back for the dates
  //   to be clarified before any decision is made.
  const cases: Array<{ viewport: { width: number, height: number }, keyboard: boolean, records: Record[] }> = [
    {
      viewport: { width: 1280, height: 900 }, keyboard: false,
      records: [
        {
          recordType: requestType, reference: refReduced,
          employeeName: 'בדיקת עובדת נתונים', team: 'צוות בדיקות נתונים',
          employeeEmail: 'employee@example.test',
          workDate: '2026-09-15', startTime: '18:00', endTime: '22:00',
          crossesMidnight: sameDay, proposedHours: '4',
          project: 'העברת נתונים לפני עלייה לאוויר',
          reason: 'ההעברה חייבת להסתיים לפני חלון העלייה לאוויר בבוקר שאחרי, ואי אפשר להריץ אותה בשעות הרגילות בזמן שהמערכת בשימוש.',
          alternatives: 'נשקלה חלוקה בין שני עובדים, אבל רק עובדת אחת מכירה את סקריפט ההעברה',
          managerName: 'בדיקת מנהל מוצר', managerEmail: 'manager@example.test',
          notes: 'בקשה בדיונית לצורכי בדיקה',
        },
        {
          recordType: decisionType, reference: refReduced,
          employeeName: 'בדיקת עובדת נתונים', team: 'צוות בדיקות נתונים',
          workDate: '2026-09-15', startTime: '18:00', endTime: '22:00',
          crossesMidnight: sameDay, proposedHours: '4',
          project: 'העברת נתונים לפני עלייה לאוויר',
          reason: 'החלטה על הבקשה שהוגשה לאותו תאריך ואותן שעות.',
          managerName: 'בדיקת מנהל מוצר', managerEmail: 'manager@example.test',
          decision: reduced, approvedHours: '2.5',
          conditions: 'מאושרות שעתיים וחצי בלבד עד 20:30. יתרת ההעברה תבוצע בשבוע הבא בשעות הרגילות.',
          decisionDate: '2026-09-14', decisionBy: 'בדיקת מנהל מוצר',
          timeRecord: 'WL-DEMO-2026-09-15',
        },
      ],
    },
    {
      viewport: { width: 390, height: 844 }, keyboard: true,
      records: [
        {
          recordType: requestType, reference: refMidnight,
          employeeName: 'בדיקת עובד תפעול', team: 'משמרות לילה',
          workDate: '2026-09-18', startTime: '22:00', endTime: '02:00',
          crossesMidnight: nextDay, endDate: '2026-09-19', proposedHours: '4',
          project: 'החלפת ציוד בחדר השרתים',
          reason: 'ההחלפה מחייבת השבתה, ואפשר לבצע אותה רק אחרי סגירת יום העבודה.',
          managerName: 'בדיקת מנהלת תפעול', managerEmail: 'ops@example.test',
        },
        {
          recordType: decisionType, reference: refMidnight,
          employeeName: 'בדיקת עובד תפעול', team: 'משמרות לילה',
          workDate: '2026-09-18', startTime: '22:00', endTime: '02:00',
          crossesMidnight: nextDay, endDate: '2026-09-19', proposedHours: '4',
          project: 'החלפת ציוד בחדר השרתים',
          reason: 'החלטה על הבקשה החוצה חצות.',
          managerName: 'בדיקת מנהלת תפעול', managerEmail: 'ops@example.test',
          decision: revisionNeeded,
          conditions: 'נדרש להבהיר לאיזה יום נזקפות השעות שאחרי חצות ומי מחליף בבוקר שאחרי, לפני שתתקבל החלטה.',
          decisionDate: '2026-09-17', decisionBy: 'בדיקת מנהלת תפעול',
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
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
      await expect(respondent.locator(`input[id="${ids.approvedHours}"]`)).toHaveValue('')
      await expect(respondent.locator(`input[type="checkbox"][id="${ids.employeeAck}"]`)).not.toBeChecked()
      if (!index && !position) {
        await respondent.getByRole('button', { name: submit, exact: true }).click()
        await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveAttribute('aria-invalid', 'true')
        await expect(respondent.locator(`input[id="${ids.proposedHours}"]`)).toHaveAttribute('aria-invalid', 'true')
        // Neither the approved hours nor the end date may be flagged: a request
        // record legitimately carries neither.
        await expect(respondent.locator(`input[id="${ids.approvedHours}"]`)).not.toHaveAttribute('aria-invalid', 'true')
        await expect(respondent.locator(`[id="${ids.endDate}"]`)).not.toHaveAttribute('aria-invalid', 'true')
      }
      await fillRecord(respondent, record)
      expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      if (!position) {
        await test.info().attach(index ? 'overtime-mobile-rtl.png' : 'overtime-desktop-rtl.png', {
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
      // The success screen must deny the routing, the approval and the payroll
      // update, and must not deny pay for work already performed either.
      await expect(respondent.getByText('שמירת בקשה אינה אישור', { exact: false })).toBeVisible()
      await expect(respondent.getByText('לא נשלחה הודעה למנהל', { exact: false })).toBeVisible()
      await expect(respondent.getByText('אינה מעדכנת שכר', { exact: false })).toBeVisible()
      await expect(respondent.getByText('אינה קובעת - ואינה שוללת - זכויות על עבודה שכבר בוצעה בפועל', { exact: false })).toBeVisible()
    }
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(4)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(4)
  const rows = stored.data.map(record => record.data)
  const at = (reference, type) => rows.find(row => row[ids.reference] === reference && row[ids.recordType] === type)
  const requestA = at(refReduced, requestType)
  const decisionA = at(refReduced, decisionType)
  const requestB = at(refMidnight, requestType)
  const decisionB = at(refMidnight, decisionType)
  for (const row of [requestA, decisionA, requestB, decisionB]) expect(row).toBeTruthy()

  // Case one: four hours were proposed and two and a half approved. Both
  // numbers survive, on two records joined by one reference, so the reduction
  // is readable rather than looking like the original request.
  expect(Number(requestA[ids.proposedHours])).toBe(4)
  expect(requestA[ids.decision] ?? null).toBeNull()
  expect(requestA[ids.approvedHours] ?? null).toBeNull()
  expect(decisionA[ids.decision]).toBe(reduced)
  expect(Number(decisionA[ids.approvedHours])).toBe(2.5)
  expect(Number(decisionA[ids.approvedHours])).toBeLessThan(Number(requestA[ids.proposedHours]))
  expect(Number(decisionA[ids.proposedHours])).toBe(4)
  expect(decisionA[ids.conditions]).toContain('יתרת ההעברה תבוצע בשבוע הבא')
  expect(decisionA[ids.timeRecord]).toBe('WL-DEMO-2026-09-15')

  // Case two: the cross-midnight request declares the next-day end and carries
  // an end date, and its decision record asks for clarification instead of
  // approving, so the request is still not approved.
  expect(requestB[ids.crossesMidnight]).toBe(nextDay)
  expect(requestB[ids.endDate]).toContain('2026-09-19')
  expect(requestB[ids.workDate]).toContain('2026-09-18')
  expect(decisionB[ids.decision]).toBe(revisionNeeded)
  expect(decisionB[ids.approvedHours] ?? null).toBeNull()
  expect(decisionB[ids.conditions]).toContain('לאיזה יום נזקפות השעות שאחרי חצות')
  expect(decisionB[ids.decision]).not.toBe(reduced)
  // Neither a request nor a clarification request may read as an approval, and
  // no record stores a rate, a wage or a computed amount.
  for (const row of [requestA, requestB, decisionB]) {
    expect(row[ids.decision] === 'אושר במלואו' || row[ids.decision] === reduced).toBe(false)
  }
  for (const row of [requestA, decisionA, requestB, decisionB]) {
    expect(row[ids.employeeAck]).toBeTruthy()
    expect(Object.keys(row).some(key => /rate|wage|salary|payroll|amount/.test(key))).toBe(false)
  }
  // Four records, not two: a decision never overwrote or amended its request.
  expect(rows).toHaveLength(4)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [refReduced, refMidnight, reduced, revisionNeeded, nextDay]) {
    expect(csv).toContain(text)
  }
  // A reader of the export can see both the proposed and the approved figures
  // side by side without opening the form.
  expect(csv).toContain('2.5')
  await test.info().attach('overtime-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains the overtime request intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`hr-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מנהלת משאבי אנוש')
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
