import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'toolbox-talk-attendance-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  reference: 'toolbox-talk-session-reference',
  topic: 'toolbox-talk-topic',
  version: 'toolbox-talk-material-version',
  link: 'toolbox-talk-material-link',
  site: 'toolbox-talk-site',
  datetime: 'toolbox-talk-datetime',
  instructor: 'toolbox-talk-instructor',
  participant: 'toolbox-talk-participant-name',
  team: 'toolbox-talk-participant-team',
  attendance: 'toolbox-talk-attendance-status',
  language: 'toolbox-talk-language',
  clarification: 'toolbox-talk-clarification-status',
  questions: 'toolbox-talk-questions',
  acknowledgment: 'toolbox-talk-acknowledgment',
  notes: 'toolbox-talk-notes',
}
const requiredIds = [
  ids.reference, ids.topic, ids.site, ids.datetime,
  ids.instructor, ids.participant, ids.attendance, ids.acknowledgment,
]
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

// The briefing moment is a date and a clock time, so the picker has to be driven
// the way a foreman on site would: pick the day, then set the hour and minute.
async function pickMoment(page: Page, day: number, hour: string, minute: string) {
  const trigger = page.locator(`button[id="${ids.datetime}"]`)
  await trigger.click()
  await page.locator('.vc-day:not(.is-not-in-month) .vc-day-content')
    .filter({ hasText: new RegExp(`^${day}$`) }).first().click()
  const selects = page.locator('.vc-base-select select')
  await selects.first().selectOption(hour)
  await selects.last().selectOption(minute)
  await page.keyboard.press('Escape')
  await expect(trigger).toContainText(new RegExp(`\\b0?${day}\\b`))
  await expect(trigger).toContainText(`${hour.padStart(2, '0')}:${minute}`)
}

type Record = {
  reference: string, topic: string, version: string, participant: string,
  attendance: string, clarification?: string, question?: string, team?: string,
}

async function fillAttendance(page: Page, record: Record, day: number) {
  await ready(page)
  await page.locator(`input[id="${ids.reference}"]`).fill(record.reference)
  await page.locator(`input[id="${ids.topic}"]`).fill(record.topic)
  await page.locator(`input[id="${ids.version}"]`).fill(record.version)
  await page.locator(`input[id="${ids.site}"]`).fill('אתר הדוגמה, מבנה ב')
  await pickMoment(page, day, '6', '45')
  await page.locator(`input[id="${ids.instructor}"]`).fill('בדיקת ממונה בטיחות')
  await page.locator(`input[id="${ids.participant}"]`).fill(record.participant)
  if (record.team) await page.locator(`input[id="${ids.team}"]`).fill(record.team)
  await page.getByText(record.attendance, { exact: true }).click()
  if (record.clarification) await page.getByText(record.clarification, { exact: true }).click()
  if (record.question) await page.locator(`textarea[id="${ids.questions}"]`).fill(record.question)
  await page.locator(`input[id="${ids.acknowledgment}"]`).check()
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(16)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(16)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual(requiredIds)
  const attendance = form.properties.find(field => field.id === ids.attendance)
  expect(attendance.select.options.map(option => option.name)).toEqual([
    'נכחתי בתדריך המלא', 'נכחתי בחלק מהתדריך', 'לא נכחתי, נדרש תדריך השלמה',
  ])
  // Nothing is answered for the participant before they touch the form.
  for (const field of form.properties) {
    expect(field.prefill ?? null).toBeNull()
    expect(field.prefill_today ?? false).toBe(false)
  }
  // No signature and no upload, so the whole flow stays inside the free plan.
  expect(form.properties.some(field => field.type === 'signature')).toBe(false)
  expect(form.properties.some(field => field.type === 'files')).toBe(false)
  expect(form.properties.find(field => field.id === ids.datetime).with_time).toBe(true)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, two participants and two briefing versions with real export', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(8)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('סטטוס הנוכחות בפועל')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/טופס נוכחות בתדריך בטיחות/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /כל משתתף נשמר כרשומה נפרדת/)

  await fillAttendance(page, {
    reference: 'TT-DEMO-00', topic: 'בדיקת תצוגה מקדימה', version: '1.0',
    participant: 'בדיקת תצוגה מקדימה', attendance: 'נכחתי בתדריך המלא',
  }, 15)
  await page.getByRole('button', { name: 'שמירת רישום הנוכחות', exact: true }).click()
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
    [ids.reference]: 'TT-DEMO-14', [ids.topic]: 'עבודה בגובה', [ids.site]: 'אתר הדוגמה',
    [ids.datetime]: '2026-09-08 06:45', [ids.instructor]: 'בדיקת ממונה בטיחות',
    [ids.participant]: 'בדיקת עובד', [ids.attendance]: 'נכחתי בתדריך המלא',
    [ids.acknowledgment]: true,
  }
  for (const [override, invalidId] of [
    [{ [ids.participant]: undefined }, ids.participant],
    [{ [ids.reference]: undefined }, ids.reference],
    [{ [ids.attendance]: undefined }, ids.attendance],
    // The declaration is the participant's own act; an unticked box is not one.
    [{ [ids.acknowledgment]: false }, ids.acknowledgment],
    [{ [ids.link]: 'not-a-url' }, ids.link],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than quietly stored as a new value.
    [{ [ids.attendance]: 'attendance-full' }, ids.attendance],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    expect(errors).toHaveProperty(invalidId)
    for (const optional of [ids.version, ids.team, ids.language, ids.clarification, ids.questions, ids.notes]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two synthetic cases, at the same briefing: someone who simply
  // attended, and someone who attended and still needs something explained.
  const cases: Array<Record & { viewport: { width: number, height: number }, keyboard: boolean }> = [
    {
      viewport: { width: 1280, height: 900 }, keyboard: false,
      reference: 'TT-DEMO-14', topic: 'עבודה בגובה על גג רעפים', version: '3.1',
      participant: 'בדיקת עובד ראשון', team: 'צוות גמר',
      attendance: 'נכחתי בתדריך המלא', clarification: 'לא, הכול היה ברור',
    },
    {
      viewport: { width: 390, height: 844 }, keyboard: true,
      reference: 'TT-DEMO-14', topic: 'עבודה בגובה על גג רעפים', version: '3.1',
      participant: 'בדיקת עובד שני', team: 'קבלן משנה לדוגמה',
      attendance: 'נכחתי בתדריך המלא', clarification: 'כן, נדרשת הבהרה',
      question: 'לא היה ברור לי היכן נקודות העיגון על גג הרעפים',
    },
  ]
  for (const [index, record] of cases.entries()) {
    const context = await browser.newContext({ viewport: record.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // Nothing is pre-answered: the declaration starts unticked and no
    // attendance option is selected before the participant chooses one.
    await expect(respondent.locator(`input[id="${ids.acknowledgment}"]`)).not.toBeChecked()
    await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: 'שמירת רישום הנוכחות', exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.participant}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.reference}"]`)).toHaveAttribute('aria-invalid', 'true')
    }
    await fillAttendance(respondent, record, 8)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (index) await test.info().attach('toolbox-talk-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    else await test.info().attach('toolbox-talk-desktop-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    const submit = respondent.getByRole('button', { name: 'שמירת רישום הנוכחות', exact: true })
    if (record.keyboard) {
      await submit.focus()
      await respondent.keyboard.press('Enter')
    } else {
      await submit.click()
    }
    expect((await submitted).ok()).toBe(true)
    await expect(respondent.getByText('רישום הנוכחות נשמר כרשומה נפרדת', { exact: false })).toBeVisible()
    await context.close()
  }

  const attended = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  const moment = attended.data[0].data[ids.datetime]
  expect(moment).toBeTruthy()

  // The same person at the updated version of the same talk is a new record,
  // not an amendment of the one taken against version 3.1.
  const updated = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.reference]: 'TT-DEMO-21', [ids.version]: '3.2',
      [ids.topic]: 'עבודה בגובה על גג רעפים', [ids.datetime]: moment,
      [ids.participant]: 'בדיקת עובד ראשון', [ids.attendance]: 'נכחתי בתדריך המלא',
    },
  })
  expect(updated.ok()).toBe(true)

  const records = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(records.meta.total).toBe(3)
  expect(new Set(records.data.map(record => record.id)).size).toBe(3)
  const rows = records.data.map(record => record.data)
  const first = rows.find(row => row[ids.participant] === 'בדיקת עובד ראשון' && row[ids.reference] === 'TT-DEMO-14')
  const second = rows.find(row => row[ids.participant] === 'בדיקת עובד שני')
  const later = rows.find(row => row[ids.reference] === 'TT-DEMO-21')

  // Two people at one briefing stay two records, and the person who asked for a
  // clarification is still recorded as having attended.
  expect(first[ids.attendance]).toBe('נכחתי בתדריך המלא')
  expect(first[ids.clarification]).toBe('לא, הכול היה ברור')
  expect(first[ids.questions] ?? null).toBeNull()
  expect(second[ids.attendance]).toBe('נכחתי בתדריך המלא')
  expect(second[ids.clarification]).toBe('כן, נדרשת הבהרה')
  expect(second[ids.questions]).toContain('נקודות העיגון')
  expect(second[ids.participant]).not.toBe(first[ids.participant])
  expect(second[ids.team]).not.toBe(first[ids.team])
  // Attendance without a signature is a complete record here: there is no
  // signature field to leave blank in the first place.
  expect(Object.keys(first).some(key => key.includes('signature'))).toBe(false)

  // Two versions of one talk never merge into one attendance list.
  expect(first[ids.version]).toBe('3.1')
  expect(later[ids.version]).toBe('3.2')
  expect(later[ids.reference]).not.toBe(first[ids.reference])
  expect(rows.filter(row => row[ids.reference] === 'TT-DEMO-14')).toHaveLength(2)
  expect(rows.filter(row => row[ids.reference] === 'TT-DEMO-21')).toHaveLength(1)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of ['בדיקת עובד ראשון', 'בדיקת עובד שני', 'TT-DEMO-14', 'TT-DEMO-21', '3.1', '3.2']) {
    expect(csv).toContain(text)
  }
  // The open question survives the export attached to the person who asked it.
  expect(csv.split('כן, נדרשת הבהרה')).toHaveLength(2)
  expect(csv).toContain('נקודות העיגון')
  await test.info().attach('toolbox-talk-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains attendance intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`toolbox-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מנהל עבודה חדש')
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
