import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'conference-abstract-submission-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  callReference: 'ca-call-reference',
  submissionType: 'ca-submission-type',
  proposalReference: 'ca-proposal-reference',
  revisionSummary: 'ca-revision-summary',
  presenterName: 'ca-presenter-name',
  presenterEmail: 'ca-presenter-email',
  presenterPhone: 'ca-presenter-phone',
  affiliation: 'ca-affiliation',
  presenterBackground: 'ca-presenter-background',
  contributionTitle: 'ca-contribution-title',
  track: 'ca-track',
  format: 'ca-format',
  formatFlexibility: 'ca-format-flexibility',
  abstractLanguage: 'ca-abstract-language',
  abstract: 'ca-abstract',
  audienceTakeaway: 'ca-audience-takeaway',
  keywords: 'ca-keywords',
  coauthors: 'ca-coauthors',
  presentingAuthor: 'ca-presenting-author',
  priorPublication: 'ca-prior-publication',
  originalWork: 'ca-original-work',
  permissions: 'ca-permissions',
  availability: 'ca-availability',
  availabilityNotes: 'ca-availability-notes',
  technicalNeeds: 'ca-technical-needs',
  accessibilityNeeds: 'ca-accessibility-needs',
  supportingFile: 'ca-supporting-file',
  reviewConsent: 'ca-review-consent',
  notes: 'ca-notes',
}
const requiredIds = [
  ids.callReference, ids.submissionType, ids.presenterName, ids.presenterEmail,
  ids.contributionTitle, ids.track, ids.format, ids.formatFlexibility,
  ids.abstractLanguage, ids.abstract, ids.audienceTakeaway, ids.keywords,
  ids.priorPublication, ids.originalWork, ids.permissions, ids.availability,
  ids.reviewConsent,
]
const optionalIds = [
  ids.proposalReference, ids.revisionSummary, ids.presenterPhone, ids.affiliation,
  ids.presenterBackground, ids.coauthors, ids.presentingAuthor, ids.availabilityNotes,
  ids.technicalNeeds, ids.accessibilityNeeds, ids.supportingFile, ids.notes,
]
const newSubmission = 'הצעה חדשה'
const revision = 'גרסה מתוקנת של הצעה שכבר הוגשה'
const poster = 'פוסטר'
const fullTalk = 'הרצאה מלאה'
const methodTrack = 'שיטה, כלי או תשתית'
const researchTrack = 'מחקר ותוצאות'
const notPublished = 'לא פורסמה ולא הוצגה קודם'
const presentedBefore = 'הוצגה בכנס או בפורום אחר'
const proposalId = 'ABS-DEMO-119'
const sharedAbstract = 'העבודה בוחנת כיצד צוותי תמיכה מתעדים תקלות חוזרות, ומשווה שתי שיטות תיעוד על פני מדגם בדיוני של פניות. נציג את שאלת המחקר, את אופן איסוף הנתונים, את הממצא המרכזי ואת המגבלות של השיטה.'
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

async function chooseMany(page: Page, id: string, values: string[]) {
  const field = page.locator(`[id="${id}"]`)
  await field.scrollIntoViewIfNeeded()
  await field.click()
  for (const value of values) {
    await page.getByRole('option', { name: value, exact: true }).first().click()
  }
  await page.keyboard.press('Escape')
}

type Proposal = {
  callReference: string, submissionType: string, presenterName: string, presenterEmail: string,
  contributionTitle: string, track: string, format: string, formatFlexibility: string,
  abstractLanguage: string, abstract: string, audienceTakeaway: string, keywords: string,
  priorPublication: string, availability: string[],
  proposalReference?: string, revisionSummary?: string, presenterPhone?: string,
  affiliation?: string, presenterBackground?: string, coauthors?: string,
  presentingAuthor?: string, availabilityNotes?: string, technicalNeeds?: string[],
  accessibilityNeeds?: string, notes?: string,
}

async function fillProposal(page: Page, proposal: Proposal) {
  await ready(page)
  await page.locator(`input[id="${ids.callReference}"]`).fill(proposal.callReference)
  await choose(page, ids.submissionType, proposal.submissionType)
  if (proposal.proposalReference) await page.locator(`input[id="${ids.proposalReference}"]`).fill(proposal.proposalReference)
  if (proposal.revisionSummary) await page.locator(`textarea[id="${ids.revisionSummary}"]`).fill(proposal.revisionSummary)
  await page.locator(`input[id="${ids.presenterName}"]`).fill(proposal.presenterName)
  await page.locator(`input[id="${ids.presenterEmail}"]`).fill(proposal.presenterEmail)
  if (proposal.presenterPhone) await page.locator(`input[id="${ids.presenterPhone}"]`).fill(proposal.presenterPhone)
  if (proposal.affiliation) await page.locator(`input[id="${ids.affiliation}"]`).fill(proposal.affiliation)
  if (proposal.presenterBackground) await page.locator(`textarea[id="${ids.presenterBackground}"]`).fill(proposal.presenterBackground)
  await page.locator(`input[id="${ids.contributionTitle}"]`).fill(proposal.contributionTitle)
  await choose(page, ids.track, proposal.track)
  await choose(page, ids.format, proposal.format)
  await choose(page, ids.formatFlexibility, proposal.formatFlexibility)
  await choose(page, ids.abstractLanguage, proposal.abstractLanguage)
  await page.locator(`textarea[id="${ids.abstract}"]`).fill(proposal.abstract)
  await page.locator(`textarea[id="${ids.audienceTakeaway}"]`).fill(proposal.audienceTakeaway)
  await page.locator(`input[id="${ids.keywords}"]`).fill(proposal.keywords)
  if (proposal.coauthors) await page.locator(`textarea[id="${ids.coauthors}"]`).fill(proposal.coauthors)
  if (proposal.presentingAuthor) await page.locator(`input[id="${ids.presentingAuthor}"]`).fill(proposal.presentingAuthor)
  await choose(page, ids.priorPublication, proposal.priorPublication)
  await page.locator(`input[type="checkbox"][id="${ids.originalWork}"]`).check()
  await page.locator(`input[type="checkbox"][id="${ids.permissions}"]`).check()
  await chooseMany(page, ids.availability, proposal.availability)
  if (proposal.availabilityNotes) await page.locator(`textarea[id="${ids.availabilityNotes}"]`).fill(proposal.availabilityNotes)
  if (proposal.technicalNeeds) await chooseMany(page, ids.technicalNeeds, proposal.technicalNeeds)
  if (proposal.accessibilityNeeds) await page.locator(`textarea[id="${ids.accessibilityNeeds}"]`).fill(proposal.accessibilityNeeds)
  await page.locator(`input[type="checkbox"][id="${ids.reviewConsent}"]`).check()
  if (proposal.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(proposal.notes)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(30)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(30)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual(requiredIds)
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criterion lives here: the proposal, its track and its preferred
  // format are all first-class required fields, and none of them is a ticket.
  expect(byId[ids.contributionTitle]).toMatchObject({ type: 'text', required: true })
  expect(byId[ids.track]).toMatchObject({ type: 'select', required: true })
  expect(byId[ids.format]).toMatchObject({ type: 'select', required: true })
  expect(byId[ids.format].select.options.map(option => option.name)).toContain(poster)
  expect(byId[ids.format].select.options.map(option => option.name)).toContain(fullTalk)
  expect(byId[ids.abstract]).toMatchObject({ type: 'text', required: true, max_char_limit: 2500 })
  // A revision references the original; neither field may be forced on a first
  // submission, which has no earlier proposal to point at.
  expect(byId[ids.submissionType].select.options.map(option => option.name)).toEqual([newSubmission, revision])
  expect(byId[ids.proposalReference].required ?? false).toBe(false)
  expect(byId[ids.revisionSummary].required ?? false).toBe(false)
  expect(byId[ids.originalWork]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.permissions]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.reviewConsent]).toMatchObject({ type: 'checkbox', required: true })
  expect(byId[ids.affiliation].required ?? false).toBe(false)
  expect(byId[ids.coauthors].required ?? false).toBe(false)
  expect(byId[ids.supportingFile]).toMatchObject({ type: 'files' })
  expect(byId[ids.supportingFile].required ?? false).toBe(false)
  for (const field of form.properties) {
    expect(field.prefill ?? null).toBeNull()
    expect(field.prefill_today ?? false).toBe(false)
  }
  expect(form.properties.some(field => field.type === 'signature')).toBe(false)
  expect(form.properties.some(field => field.type === 'payment')).toBe(false)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, a single-author poster and a revised multi-author talk', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(17)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('לא רישום משתתפים')
  expect(html).toContain('application/ld+json')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/טופס הגשת תקציר לכנס/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /ההגשה ממתינה לבדיקה ואינה קבלה/)

  await fillProposal(page, {
    callReference: 'בדיקת תצוגה מקדימה', submissionType: newSubmission,
    presenterName: 'בדיקת מגיש', presenterEmail: 'preview@example.test',
    contributionTitle: 'בדיקת כותרת הצעה', track: methodTrack, format: poster,
    formatFlexibility: 'מסכים לכל פורמט שתציע הוועדה', abstractLanguage: 'עברית',
    abstract: sharedAbstract, audienceTakeaway: 'שתי נקודות מעשיות לבדיקה',
    keywords: 'תיעוד, תמיכה, שיטה', priorPublication: notPublished,
    availability: ['יום הכנס הראשון'],
  })
  await page.getByRole('button', { name: 'שליחת ההצעה לבדיקה', exact: true }).click()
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
    [ids.callReference]: 'כנס בדיקה 2026', [ids.submissionType]: newSubmission,
    [ids.presenterName]: 'בדיקת מגישה', [ids.presenterEmail]: 'submitter@example.test',
    [ids.contributionTitle]: 'שתי שיטות לתיעוד תקלות חוזרות',
    [ids.track]: methodTrack, [ids.format]: poster,
    [ids.formatFlexibility]: 'מסכים לכל פורמט שתציע הוועדה',
    [ids.abstractLanguage]: 'עברית', [ids.abstract]: sharedAbstract,
    [ids.audienceTakeaway]: 'איך לבחור שיטת תיעוד ומה עולה כל אחת מהן',
    [ids.keywords]: 'תיעוד, תמיכה, שיטה', [ids.priorPublication]: notPublished,
    [ids.originalWork]: true, [ids.permissions]: true,
    [ids.availability]: ['יום הכנס הראשון'], [ids.reviewConsent]: true,
  }
  for (const [override, invalidId] of [
    [{ [ids.callReference]: undefined }, ids.callReference],
    [{ [ids.contributionTitle]: undefined }, ids.contributionTitle],
    [{ [ids.track]: undefined }, ids.track],
    [{ [ids.format]: undefined }, ids.format],
    [{ [ids.abstract]: undefined }, ids.abstract],
    // The declarations are the submitter's word; an unticked box is not a
    // silent default, so the record cannot be filed without them.
    [{ [ids.originalWork]: false }, ids.originalWork],
    [{ [ids.permissions]: false }, ids.permissions],
    [{ [ids.reviewConsent]: false }, ids.reviewConsent],
    [{ [ids.availability]: undefined }, ids.availability],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than quietly stored as a new value.
    [{ [ids.format]: 'ca-format-poster' }, ids.format],
    [{ [ids.priorPublication]: 'ca-prior-none' }, ids.priorPublication],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = Object.keys((await response.json()).errors)
    expect(errors.some(key => key === invalidId || key.startsWith(`${invalidId}.`))).toBe(true)
    // Affiliation, co-authors, the revision fields and the upload are genuinely
    // optional and must never be the reason a proposal is rejected.
    for (const optional of optionalIds) {
      expect(errors.some(key => key === optional || key.startsWith(`${optional}.`))).toBe(false)
    }
  }

  // The ticket's two synthetic cases: a single-author poster proposal, and a
  // multi-author talk resubmitted under an existing proposal reference that is
  // still awaiting review.
  const proposals: Array<Proposal & { viewport: { width: number, height: number }, keyboard: boolean }> = [
    {
      viewport: { width: 1280, height: 900 }, keyboard: false,
      callReference: 'כנס תיעוד ותמיכה 2026, קול קורא ראשי', submissionType: newSubmission,
      presenterName: 'בדיקת חוקרת עצמאית', presenterEmail: 'solo@example.test',
      presenterPhone: '050-0000000',
      contributionTitle: 'שתי שיטות לתיעוד תקלות חוזרות',
      track: methodTrack, format: poster,
      formatFlexibility: 'רלוונטי רק בפורמט שביקשתי', abstractLanguage: 'עברית',
      abstract: sharedAbstract,
      audienceTakeaway: 'איך לבחור שיטת תיעוד, ומה העלות של כל אחת מהן בזמן צוות',
      keywords: 'תיעוד, תקלות חוזרות, שיטת עבודה',
      priorPublication: notPublished,
      availability: ['יום הכנס הראשון'],
      availabilityNotes: 'לא זמינה ביום השני',
      technicalNeeds: ['לוח תלייה לפוסטר'],
      notes: 'הצעה בדיונית לצורכי בדיקה',
    },
    {
      viewport: { width: 390, height: 844 }, keyboard: true,
      callReference: 'כנס תיעוד ותמיכה 2026, קול קורא ראשי', submissionType: revision,
      proposalReference: proposalId,
      revisionSummary: 'התקציר קוצר לבקשת הוועדה, והמציגה בפועל התחלפה',
      presenterName: 'בדיקת מגיש מרכז', presenterEmail: 'team@example.test',
      affiliation: 'מעבדת בדיקות בדיונית',
      contributionTitle: 'תיעוד תקלות חוזרות בצוותי תמיכה גדולים',
      track: researchTrack, format: fullTalk,
      formatFlexibility: 'מעדיף הרצאה, אבל מסכים לפוסטר', abstractLanguage: 'עברית',
      abstract: sharedAbstract,
      audienceTakeaway: 'ממצא אחד על עלות התיעוד, ומגבלה אחת של המדגם',
      keywords: 'תיעוד, תקלות חוזרות, צוותי תמיכה',
      coauthors: 'בדיקת מגיש מרכז - איסוף נתונים\nבדיקת שותפה - ניתוח\nבדיקת שותף - כתיבה',
      presentingAuthor: 'בדיקת שותפה',
      priorPublication: presentedBefore,
      availability: ['יום הכנס השני', 'שעות הבוקר בלבד'],
      technicalNeeds: ['מקרן ומסך', 'הגברה והשמעת קול'],
      accessibilityNeeds: 'עמדת הצגה בישיבה',
    },
  ]
  for (const [index, proposal] of proposals.entries()) {
    const context = await browser.newContext({ viewport: proposal.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    await expect(respondent.locator(`input[id="${ids.callReference}"]`)).toHaveValue('')
    await expect(respondent.locator(`input[id="${ids.proposalReference}"]`)).toHaveValue('')
    await expect(respondent.locator(`input[type="checkbox"][id="${ids.originalWork}"]`)).not.toBeChecked()
    if (!index) {
      await respondent.getByRole('button', { name: 'שליחת ההצעה לבדיקה', exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.callReference}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.contributionTitle}"]`)).toHaveAttribute('aria-invalid', 'true')
      // Affiliation is optional on purpose, so an independent submitter is not
      // flagged for leaving it blank.
      await expect(respondent.locator(`input[id="${ids.affiliation}"]`)).not.toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.proposalReference}"]`)).not.toHaveAttribute('aria-invalid', 'true')
    }
    await fillProposal(respondent, proposal)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await test.info().attach(index ? 'conference-abstract-mobile-rtl.png' : 'conference-abstract-desktop-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    const submit = respondent.getByRole('button', { name: 'שליחת ההצעה לבדיקה', exact: true })
    if (proposal.keyboard) {
      await submit.focus()
      await respondent.keyboard.press('Enter')
    } else {
      await submit.click()
    }
    expect((await submitted).ok()).toBe(true)
    // The success screen must deny the acceptance and the scheduling a reader
    // would otherwise assume from a saved proposal.
    await expect(respondent.getByText('ממתינה לבדיקת ועדת התוכנית', { exact: false })).toBeVisible()
    await expect(respondent.getByText('לא אושרה ולא נדחתה', { exact: false })).toBeVisible()
    await expect(respondent.getByText('לא שובץ לה מועד או אולם', { exact: false })).toBeVisible()
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)
  const rows = stored.data.map(record => record.data)
  const solo = rows.find(row => row[ids.submissionType] === newSubmission)
  const revised = rows.find(row => row[ids.submissionType] === revision)

  // Case one: a single author with no affiliation and no co-authors is a
  // complete proposal, stored without inventing either value.
  expect(solo[ids.format]).toBe(poster)
  expect(solo[ids.track]).toBe(methodTrack)
  expect(solo[ids.contributionTitle]).toBe('שתי שיטות לתיעוד תקלות חוזרות')
  expect(solo[ids.affiliation] ?? null).toBeNull()
  expect(solo[ids.coauthors] ?? null).toBeNull()
  expect(solo[ids.presentingAuthor] ?? null).toBeNull()
  expect(solo[ids.proposalReference] ?? null).toBeNull()
  expect(solo[ids.revisionSummary] ?? null).toBeNull()
  expect(solo[ids.priorPublication]).toBe(notPublished)

  // Case two: the revision points at the original proposal id and says what
  // changed. It is a second record, not an edit of the first.
  expect(revised[ids.proposalReference]).toBe(proposalId)
  expect(revised[ids.revisionSummary]).toContain('המציגה בפועל התחלפה')
  expect(revised[ids.format]).toBe(fullTalk)
  expect(revised[ids.presentingAuthor]).toBe('בדיקת שותפה')
  expect(revised[ids.presentingAuthor]).not.toBe(revised[ids.presenterName])
  expect(revised[ids.coauthors]).toContain('בדיקת שותפה - ניתוח')
  expect(revised[ids.priorPublication]).toBe(presentedBefore)
  expect(revised[ids.availability]).toEqual(['יום הכנס השני', 'שעות הבוקר בלבד'])
  // Neither record carries a status a reader could mistake for acceptance, and
  // no field records a decision, a score or a scheduled slot at all.
  for (const row of [solo, revised]) {
    expect(row[ids.originalWork]).toBeTruthy()
    expect(row[ids.permissions]).toBeTruthy()
    expect(row[ids.reviewConsent]).toBeTruthy()
    expect(Object.keys(row).some(key => /accept|decision|score|schedule|slot/.test(key))).toBe(false)
    expect(JSON.stringify(row)).not.toContain('התקבלה')
  }
  // The revision did not replace the original: both proposals are still on file
  // and both are still awaiting review.
  expect(rows).toHaveLength(2)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [proposalId, 'שתי שיטות לתיעוד תקלות חוזרות', 'המציגה בפועל התחלפה']) {
    expect(csv).toContain(text)
  }
  // Both proposals appear with their own preferred format, so a reviewer reading
  // the export can tell a poster from a talk without opening the form.
  expect(csv).toContain(poster)
  expect(csv).toContain(fullTalk)
  await test.info().attach('conference-abstract-export.csv', { body: csv, contentType: 'text/csv' })
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains the abstract submission intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`chair-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת מארגן כנס')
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
