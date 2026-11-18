import { expect, test, type Page } from '@playwright/test'

// Runs against a disposable local worktree stack seeded from the checked-in local catalog.
const slug = 'photo-video-publication-consent-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const owned: Array<{ id: number, token: string }> = []

const USE_IDS = [
  'consent-use-website',
  'consent-use-social-organic',
  'consent-use-paid-ads',
  'consent-use-print',
  'consent-use-portfolio',
  'consent-use-press-third-party',
  'consent-use-internal',
]

const USE = {
  notRequested: 'לא נכלל בבקשה - לא ביקשנו את השימוש הזה',
  declined: 'לא מאשר או מאשרת את השימוש הזה',
  limited: 'מאשר או מאשרת בהגבלה שמפורטת בשדה ההגבלות',
  approved: 'מאשר או מאשרת את השימוש הזה',
}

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

// Since the launchpad was retired, /forms/create?template=SLUG opens the creation
// wizard rather than the editor. The method defaults to AI, so the template the
// visit arrived with has to be chosen explicitly — and the row that offers it
// must name the template itself, not a generic starter.
async function openEditorFromTemplateIntent(page: Page) {
  const predefined = page.getByTestId('create-method-predefined')
  await expect(predefined).toBeVisible({ timeout: 90_000 })
  await expect(predefined).toContainText('טופס הסכמה לפרסום תמונות וסרטונים')
  await predefined.click()
  await page.getByTestId('wizard-continue').click()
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

// The calendar re-renders when the popup for the next trigger opens, so a cell
// resolved a moment earlier can detach mid-click. Retry the whole open-and-pick
// cycle; the success condition stays the strict one — the trigger shows the day.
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

// The seven per-use questions deliberately share one answer vocabulary, because
// each of them asks the same thing about a different channel. A label alone is
// therefore ambiguous here, so every choice is scoped to its own radiogroup —
// which is exactly what proves the answers are recorded per use and not merged.
async function chooseInField(page: Page, fieldId: string, name: string) {
  const group = page.locator(`[id="${fieldId}"][role="radiogroup"]`)
  await group.scrollIntoViewIfNeeded()
  const option = group.getByRole('radio', { name, exact: true })
  await option.focus()
  await page.keyboard.press('Space')
  await expect(option).toHaveAttribute('aria-checked', 'true')
}

// Labels outside the seven use fields are unique across the whole form, except
// for the shared "not requested" wording, so those are scoped by field too.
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

type ConsentRecord = {
  reference: string
  stage: string
  recordDay: string
  linked: string | null
  organizer: string
  organizerId: string | null
  organizerContact: string | null
  organizerEmail: string
  project: string
  projectDescription: string
  participant: string
  adultStatus: string
  participantEmail: string | null
  participantRole: string | null
  session: string
  mediaDay: string | null
  mediaLocation: string | null
  mediaDescription: string
  mediaKinds: string[]
  purpose: string
  purposeDetails: string
  uses: Record<string, string>
  restrictions: string | null
  namePublication: string
  tagging: string
  editing: string
  duration: string
  durationEndDay: string | null
  territory: string | null
  decision: string
  decisionDay: string | null
  decisionNotes: string | null
  withdrawalContact: string
  withdrawalInstructions: string
  withdrawalStatus: string | null
  notes: string | null
}

/**
 * Three synthetic records covering both cases the ticket names.
 *
 * The first is the request itself, before anyone answered: it must never read
 * as consent. The second is the adult who allows the website and the portfolio
 * but REFUSES social media — the per-use answers have to survive separately or
 * this record is a lie. The third is a different adult who refuses everything,
 * and the whole point is that it saves like any other record, with no hidden
 * mandatory yes standing between a refusal and a stored answer.
 */
const records: ConsentRecord[] = [
  {
    reference: 'CONSENT-DEMO-410-A',
    stage: 'בקשה - נוסחה בקשת הפרסום, טרם התקבלה תשובה',
    recordDay: '10',
    linked: null,
    organizer: 'סטודיו בדיוני בעמ',
    organizerId: '515151515',
    organizerContact: 'רון בדיוני',
    organizerEmail: 'consent-demo@example.test',
    project: 'יום עיון מקצועי בדיוני 2026',
    projectDescription: 'יום עיון מקצועי למשתתפים בגירים, כולל הרצאות וסדנאות, שתועד בצילום סטילס ובווידאו.',
    participant: 'נועה בדיונית',
    adultStatus: 'המשתתף מצהיר שהוא בגיר, מגיל 18 ומעלה',
    participantEmail: 'noa-demo@example.test',
    participantRole: 'מרצה, מנחה או פאנליסט',
    session: 'צילומי יום עיון, אולם ב',
    mediaDay: '9',
    mediaLocation: 'אולם בדיוני, עיר בדיונית',
    mediaDescription: 'ארבע תמונות סטילס מההרצאה ושני קטעי וידאו קצרים מהפאנל, כולם באולם ההרצאות.',
    mediaKinds: ['תמונות סטילס', 'וידאו'],
    purpose: 'שיווק ופרסום של הארגון',
    purposeDetails: 'הצגת יום העיון בעמוד האירועים באתר, ובמצגת מכירות פנימית לצוות. אין כוונה לפרסום ממומן.',
    uses: {
      'consent-use-website': USE.approved,
      'consent-use-social-organic': USE.approved,
      'consent-use-paid-ads': USE.notRequested,
      'consent-use-print': USE.notRequested,
      'consent-use-portfolio': USE.approved,
      'consent-use-press-third-party': USE.notRequested,
      'consent-use-internal': USE.approved,
    },
    restrictions: null,
    namePublication: 'שם מלא',
    tagging: 'מותר לתייג',
    editing: 'עריכה מותרת',
    duration: 'לתקופה קצובה, עם תאריך סיום בשדה הבא',
    durationEndDay: '20',
    territory: 'ישראל בלבד',
    // The request is only a request. Nothing here was agreed by anyone yet.
    decision: 'הבקשה טרם הוצגה למשתתף',
    decisionDay: null,
    decisionNotes: 'הבקשה נוסחה ותוזמנה לשיחה עם המשתתפת. טרם הוצגה לה.',
    withdrawalContact: 'רון בדיוני, מנהל הסטודיו, consent-demo@example.test',
    withdrawalInstructions: 'פנייה בכתב לכתובת שלמעלה. נטפל בבקשה תוך שבעה ימי עסקים. ההסרה אינה מיידית ואינה אוטומטית, ותוכן שכבר הופץ או שותף בידי אחרים עשוי להישאר זמין.',
    withdrawalStatus: 'לא התקבלה בקשה',
    notes: null,
  },
  {
    reference: 'CONSENT-DEMO-410-B',
    stage: 'תשובת המשתתף - התקבלה החלטה על הבקשה',
    recordDay: '12',
    linked: 'CONSENT-DEMO-410-A',
    organizer: 'סטודיו בדיוני בעמ',
    organizerId: '515151515',
    organizerContact: 'רון בדיוני',
    organizerEmail: 'consent-demo@example.test',
    project: 'יום עיון מקצועי בדיוני 2026',
    projectDescription: 'יום עיון מקצועי למשתתפים בגירים, כולל הרצאות וסדנאות, שתועד בצילום סטילס ובווידאו.',
    participant: 'נועה בדיונית',
    adultStatus: 'המשתתף מצהיר שהוא בגיר, מגיל 18 ומעלה',
    participantEmail: 'noa-demo@example.test',
    participantRole: 'מרצה, מנחה או פאנליסט',
    session: 'צילומי יום עיון, אולם ב',
    mediaDay: '9',
    mediaLocation: 'אולם בדיוני, עיר בדיונית',
    mediaDescription: 'ארבע תמונות סטילס מההרצאה ושני קטעי וידאו קצרים מהפאנל, כולם באולם ההרצאות.',
    mediaKinds: ['תמונות סטילס', 'וידאו'],
    purpose: 'שיווק ופרסום של הארגון',
    purposeDetails: 'הצגת יום העיון בעמוד האירועים באתר, ובמצגת מכירות פנימית לצוות. אין כוונה לפרסום ממומן.',
    // The mandated case: the website is allowed, social media is refused, and
    // the two answers have to stay apart all the way into the export.
    uses: {
      'consent-use-website': USE.approved,
      'consent-use-social-organic': USE.declined,
      'consent-use-paid-ads': USE.notRequested,
      'consent-use-print': USE.notRequested,
      'consent-use-portfolio': USE.approved,
      'consent-use-press-third-party': USE.notRequested,
      'consent-use-internal': USE.limited,
    },
    restrictions: 'שימוש פנימי רק במצגות לצוות, בלי הפצה מחוץ לארגון. אין להשתמש בתמונות שבהן נראים משתתפים אחרים.',
    namePublication: 'שם פרטי בלבד',
    tagging: 'לא לתייג',
    editing: 'עריכה טכנית בלבד, בלי שינוי הקשר או משמעות',
    duration: 'לתקופה קצובה, עם תאריך סיום בשדה הבא',
    durationEndDay: '20',
    territory: 'ישראל בלבד',
    decision: 'המשתתף אישר חלק מהשימושים בלבד',
    decisionDay: '12',
    decisionNotes: 'המשתתפת אישרה אתר ותיק עבודות, סירבה במפורש לרשתות חברתיות, וביקשה שלא לתייג אותה בשום פרסום.',
    withdrawalContact: 'רון בדיוני, מנהל הסטודיו, consent-demo@example.test',
    withdrawalInstructions: 'פנייה בכתב לכתובת שלמעלה. נטפל בבקשה תוך שבעה ימי עסקים. ההסרה אינה מיידית ואינה אוטומטית, ותוכן שכבר הופץ או שותף בידי אחרים עשוי להישאר זמין.',
    withdrawalStatus: 'לא התקבלה בקשה',
    notes: 'ההחלטה התקבלה בשיחה ואושרה במייל חוזר מהמשתתפת.',
  },
  {
    reference: 'CONSENT-DEMO-411-A',
    stage: 'תשובת המשתתף - התקבלה החלטה על הבקשה',
    recordDay: '12',
    linked: null,
    organizer: 'סטודיו בדיוני בעמ',
    organizerId: null,
    organizerContact: null,
    organizerEmail: 'consent-demo@example.test',
    project: 'יום עיון מקצועי בדיוני 2026',
    projectDescription: 'יום עיון מקצועי למשתתפים בגירים. אותו אירוע, משתתף אחר.',
    participant: 'איתי בדיוני',
    adultStatus: 'המשתתף מצהיר שהוא בגיר, מגיל 18 ומעלה',
    participantEmail: null,
    participantRole: 'אורח או משתתף באירוע',
    session: 'צילומי יום עיון, אולם ב',
    mediaDay: '9',
    mediaLocation: null,
    mediaDescription: 'שתי תמונות קבוצה מהמסדרון שבהן המשתתף נראה ברקע.',
    mediaKinds: ['תמונות סטילס', 'צילומי קבוצה שבהם המשתתף אינו הנושא המרכזי'],
    purpose: 'שיווק ופרסום של הארגון',
    purposeDetails: 'הצגת יום העיון בעמוד האירועים באתר ובפוסט סיכום.',
    // The second mandated case: a refusal across the board. Nothing in the form
    // may stand between this participant and a stored, dated answer.
    uses: {
      'consent-use-website': USE.declined,
      'consent-use-social-organic': USE.declined,
      'consent-use-paid-ads': USE.notRequested,
      'consent-use-print': USE.notRequested,
      'consent-use-portfolio': USE.declined,
      'consent-use-press-third-party': USE.notRequested,
      'consent-use-internal': USE.declined,
    },
    restrictions: 'ביקש שלא להופיע בשום פרסום, כולל תמונות קבוצה שבהן הוא ברקע.',
    namePublication: 'לא לפרסם שם כלל',
    tagging: 'לא לתייג',
    editing: 'לפרסם ללא עריכה',
    duration: 'טרם סוכמה תקופה',
    durationEndDay: null,
    territory: null,
    decision: 'המשתתף סירב לכל פרסום',
    decisionDay: '12',
    decisionNotes: 'המשתתף סירב לכל שימוש. הוסכם שהתמונות שבהן הוא נראה לא ייכללו בחומרי הסיכום.',
    withdrawalContact: 'רון בדיוני, מנהל הסטודיו, consent-demo@example.test',
    withdrawalInstructions: 'פנייה בכתב לכתובת שלמעלה. נטפל בבקשה תוך שבעה ימי עסקים. ההסרה אינה מיידית ואינה אוטומטית, ותוכן שכבר הופץ או שותף בידי אחרים עשוי להישאר זמין.',
    withdrawalStatus: null,
    notes: null,
  },
]

async function fillRecord(page: Page, index: number) {
  const data = records[index]
  await input(page, 'consent-record-reference').fill(data.reference)
  await choose(page, data.stage)
  await pickDate(page, 'consent-record-date', data.recordDay)
  if (data.linked) await input(page, 'consent-linked-record-reference').fill(data.linked)

  await input(page, 'consent-organizer-name').fill(data.organizer)
  if (data.organizerId) await input(page, 'consent-organizer-business-id').fill(data.organizerId)
  if (data.organizerContact) await input(page, 'consent-organizer-contact-name').fill(data.organizerContact)
  await input(page, 'consent-organizer-email').fill(data.organizerEmail)
  await input(page, 'consent-project-name').fill(data.project)
  await input(page, 'consent-project-description').fill(data.projectDescription)

  await input(page, 'consent-participant-name').fill(data.participant)
  await choose(page, data.adultStatus)
  if (data.participantEmail) await input(page, 'consent-participant-email').fill(data.participantEmail)
  if (data.participantRole) await chooseFromDropdown(page, 'consent-participant-role', data.participantRole)

  await input(page, 'consent-media-session-reference').fill(data.session)
  if (data.mediaDay) await pickDate(page, 'consent-media-date', data.mediaDay)
  if (data.mediaLocation) await input(page, 'consent-media-location').fill(data.mediaLocation)
  await input(page, 'consent-media-description').fill(data.mediaDescription)
  await chooseMany(page, 'consent-media-kinds', data.mediaKinds)

  await chooseFromDropdown(page, 'consent-purpose-category', data.purpose)
  await input(page, 'consent-purpose-details').fill(data.purposeDetails)

  for (const id of USE_IDS) await chooseInField(page, id, data.uses[id])
  if (data.restrictions) await input(page, 'consent-use-restrictions').fill(data.restrictions)
  await chooseInField(page, 'consent-name-publication', data.namePublication)
  await chooseInField(page, 'consent-tagging', data.tagging)
  await chooseInField(page, 'consent-editing', data.editing)

  await choose(page, data.duration)
  if (data.durationEndDay) await pickDate(page, 'consent-duration-end-date', data.durationEndDay)
  if (data.territory) await chooseFromDropdown(page, 'consent-territory', data.territory)

  await choose(page, data.decision)
  if (data.decisionDay) await pickDate(page, 'consent-decision-date', data.decisionDay)
  if (data.decisionNotes) await input(page, 'consent-decision-notes').fill(data.decisionNotes)

  await input(page, 'consent-withdrawal-contact').fill(data.withdrawalContact)
  await input(page, 'consent-withdrawal-instructions').fill(data.withdrawalInstructions)
  if (data.withdrawalStatus) await chooseInField(page, 'consent-withdrawal-request-status', data.withdrawalStatus)
  if (data.notes) await input(page, 'consent-notes').fill(data.notes)

  await page.locator('input[type="checkbox"][id="consent-recording-acknowledgement"]').check()
}

function optionName(form, fieldId: string, optionId: string) {
  const field = form.properties.find(property => property.id === fieldId)
  const option = field[field.type].options.find(candidate => candidate.id === optionId)
  if (!option) throw new Error(`no option ${optionId} on ${fieldId}`)
  return option.name
}

function expectConsentDefaults(form) {
  const byId = (id: string) => form.properties.find(field => field.id === id)
  expect(form.properties).toHaveLength(60)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(60)

  for (const id of [
    'consent-record-reference', 'consent-record-stage', 'consent-record-date',
    'consent-organizer-name', 'consent-organizer-email', 'consent-project-name',
    'consent-project-description', 'consent-participant-name', 'consent-participant-adult-status',
    'consent-media-session-reference', 'consent-media-description', 'consent-media-kinds',
    'consent-purpose-category', 'consent-purpose-details', 'consent-name-publication',
    'consent-tagging', 'consent-editing', 'consent-duration-basis',
    'consent-participant-decision', 'consent-withdrawal-contact',
    'consent-withdrawal-instructions', 'consent-recording-acknowledgement',
    ...USE_IDS,
  ]) {
    expect(byId(id).required).toBe(true)
  }

  // Every requested use is its own question in the copied form too. There is no
  // aggregate approval field, so partial consent survives by construction.
  expect(form.properties.filter(field => field.id.startsWith('consent-use-') && field.id !== 'consent-use-restrictions')
    .map(field => field.id)).toEqual(USE_IDS)
  for (const id of USE_IDS) {
    const field = byId(id)
    // Not-requested first, approved last, and no pre-selected value anywhere:
    // a copied form must never arrive with consent already given.
    expect(field.select.options.map(option => option.id)).toEqual([
      'use-not-requested', 'use-declined', 'use-approved-limited', 'use-approved',
    ])
    expect(field.value ?? null).toBeNull()
  }

  // Refusal is a first-class answer.
  expect(byId('consent-participant-decision').select.options.map(option => option.id)).toEqual([
    'decision-not-presented', 'decision-pending', 'decision-declined-all',
    'decision-changes-requested', 'decision-approved-partial', 'decision-approved-all',
  ])
  // No blanket, perpetual consent is offered at all.
  expect(byId('consent-duration-basis').select.options.map(option => option.id)).toEqual([
    'duration-not-agreed', 'duration-single-project', 'duration-fixed-period', 'duration-until-withdrawn',
  ])
  expect(byId('consent-duration-basis').select.options.map(option => option.name).join(' ')).not.toContain('ללא הגבלת זמן')

  // The only mandatory checkbox is a comprehension acknowledgement. A consent
  // checkbox here would make a full refusal unsavable, which is the defect the
  // ticket exists to prevent.
  const checkboxes = form.properties.filter(field => field.type === 'checkbox')
  expect(checkboxes.map(field => field.id)).toEqual(['consent-recording-acknowledgement'])
  expect(checkboxes[0].required).toBe(true)
  expect(checkboxes[0].name).toBe('אני מאשר או מאשרת שהבנתי מה הרשומה הזו אינה')
  expect(checkboxes[0].value ?? null).toBeNull()

  // The unsigned, upload-free path stays usable on a plan without file upload.
  expect(form.properties.filter(field => field.type === 'signature').every(field => field.required === false)).toBe(true)
  expect(form.properties.filter(field => field.type === 'files').every(field => field.required === false)).toBe(true)
  expect(form.layout_rtl).toBe(true)
  expect(form.auto_save).toBe(false)
  expect(form.enable_partial_submissions).toBe(false)
}

test('publishes the consent template and keeps a per-channel refusal a recorded answer', async ({ page, browser, request, baseURL }) => {
  const catalog = await request.get(`${apiBase}/templates?summary=true`)
  expect(catalog.ok()).toBe(true)
  expect((await catalog.json()).map(template => template.slug)).toContain(slug)
  const detail = await request.get(`${apiBase}/templates/${slug}`)
  expect(detail.ok()).toBe(true)
  const source = await detail.json()
  expect(source.structure.properties).toHaveLength(60)
  expect(source.types).toEqual(['consent_forms', 'authorization_forms'])
  expect(source.industries).toEqual(['photography_forms', 'marketing_forms'])

  const ssr = await request.get(`${baseURL}/templates/${slug}`)
  expect(ssr.ok()).toBe(true)
  const html = await ssr.text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain('אינו מעביר זכויות יוצרים')
  expect(html).toContain('אינו מסיר תוכן שכבר פורסם')
  expect(html.match(/<title>(.*?)<\/title>/)?.[1]).toBe('טופס הסכמה לפרסום תמונות וסרטונים | ערוצים ותקופה - Formy')
  expect(html.match(/<link[^>]*rel="canonical"[^>]*>/)?.[0]).toContain(`href="${baseURL}/templates/${slug}"`)
  expect(html).not.toMatch(/name="robots" content="[^"]*noindex/)
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1]!
  expect(description).toContain('פרסום')
  // Served meta must stay inside the desktop SERP snippet budget Google truncates at.
  expect(description.length).toBeLessThanOrEqual(160)
  expect(html.match(/<meta property="og:url"[^>]*>/)?.[0]).toContain(`${baseURL}/templates/${slug}`)
  expect(JSON.parse(html.match(/<script[^>]*data-hid="template-faq-jsonld"[^>]*>(.*?)<\/script>/)?.[1]!).mainEntity).toHaveLength(10)
  expect(html).toContain('href="/templates/types/consent_forms"')
  expect(html).toContain('href="/templates/types/authorization_forms"')
  expect(html).toContain('href="/templates/industries/photography_forms"')
  expect(html).toContain('href="/templates/industries/marketing_forms"')
  // The distinct neighbours are linked and actually reachable, not invented.
  for (const related of [
    'field-trip-permission-slip-form-template',
    'alumni-testimonial-submission-form-template',
  ]) {
    expect(html).toContain(`/templates/${related}`)
    expect((await request.get(`${baseURL}/templates/${related}`)).ok()).toBe(true)
  }
  const sitemap = await request.get(`${baseURL}/sitemap.xml`)
  if (sitemap.ok()) expect(await sitemap.text()).toContain(`/templates/${slug}`)

  await page.goto(`/templates/${slug}`)
  await expect(page).toHaveTitle(/הסכמה לפרסום תמונות וסרטונים/)
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /הסכמה לפרסום/)
  await dismissOverlays(page)
  await expect(page.locator('#consent-record-reference')).toBeVisible({ timeout: 60_000 })
  // Nothing in the demo arrives already approved: every use question starts with
  // no option selected at all, so consent can only come from a real answer.
  for (const id of USE_IDS) {
    const group = page.locator(`[id="${id}"][role="radiogroup"]`)
    await expect(group).toHaveAttribute('aria-required', 'true')
    expect(await group.locator('[role="radio"][aria-checked="true"]').count()).toBe(0)
  }
  await fillRecord(page, 0)
  await page.getByRole('button', { name: 'שמירת רשומת ההסכמה', exact: true }).click()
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
  const loginResponse = await login
  expect(loginResponse.status(), await loginResponse.text()).toBe(200)
  const token = (await loginResponse.json()).token
  expect(typeof token, `login body keys: ${Object.keys(await loginResponse.json()).join(",")}`).toBe("string")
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
  expectConsentDefaults(form)
  expect(form.visibility).toBe('public')
  expect(createdResponse.request().postDataJSON().template_source.slug).toBe(slug)
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  const fetched = await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })
  expect(fetched.status(), await fetched.text()).toBe(200)
  const fetchedBody = await fetched.json()
  expectConsentDefaults(fetchedBody.form ?? fetchedBody)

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
    // Each record starts blank, and no use question arrives pre-approved.
    for (const id of ['consent-record-reference', 'consent-linked-record-reference', 'consent-use-restrictions']) {
      await expect(input(client, id)).toHaveValue('')
    }
    for (const id of USE_IDS) {
      expect(await client.locator(`[id="${id}"][role="radiogroup"] [role="radio"][aria-checked="true"]`).count()).toBe(0)
    }
    await expect(client.locator('input[type="checkbox"][id="consent-recording-acknowledgement"]')).not.toBeChecked()
    await fillRecord(client, index)
    expect(await client.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (index === 1) {
      await test.info().attach('photo-video-publication-consent-mobile-rtl.png', {
        body: await client.screenshot({ fullPage: true }), contentType: 'image/png',
      })
    }
    const submitted = client.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await client.getByRole('button', { name: 'שמירת רשומת ההסכמה', exact: true }).click()
    const result = await submitted
    // The refusal record saves exactly like the others. If a hidden mandatory
    // yes existed anywhere, this is where the third record would fail.
    expect(result.ok()).toBe(true)
    await expect(client.getByText('הרשומה נשמרה בדיוק כפי שמילאתם אותה', { exact: false })).toBeVisible()
    await expect(client.getByText('סירוב לפרסום נשמר כתשובה מלאה ותקפה', { exact: false })).toBeVisible()
    await expect(client.getByText('אינה מעבירה זכויות יוצרים', { exact: false })).toBeVisible()
    await expect(client.getByText('אינה מסירה תוכן שכבר פורסם', { exact: false })).toBeVisible()
    await expect(client.getByText('אינה מאמתת גיל או אפוטרופסות', { exact: false })).toBeVisible()
    await expect(client.getByText('נדרשת בדיקה של עורך דין בישראל', { exact: false })).toBeVisible()

    if (!index) {
      const validPayload = result.request().postDataJSON()
      // The exit criterion at API level: a participant who refuses every single
      // use is still accepted and stored, with no consent field to satisfy.
      const refusal = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' },
        data: {
          ...validPayload,
          'consent-record-reference': 'CONSENT-DEMO-API-REFUSAL',
          // Answers travel as the option label the participant actually saw, so
          // the refusal is resolved from the served form rather than guessed.
          ...Object.fromEntries(USE_IDS.map(id => [id, optionName(form, id, 'use-declined')])),
          'consent-participant-decision': optionName(form, 'consent-participant-decision', 'decision-declined-all'),
          'consent-name-publication': optionName(form, 'consent-name-publication', 'name-none'),
          'consent-tagging': optionName(form, 'consent-tagging', 'tag-declined'),
          'consent-editing': optionName(form, 'consent-editing', 'edit-declined'),
          'consent-duration-basis': optionName(form, 'consent-duration-basis', 'duration-not-agreed'),
          'consent-duration-end-date': null,
        },
      })
      expect(refusal.status(), await refusal.text()).toBe(200)
      expect((await refusal.json()).type).toBe('success')
      const missing = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
        headers: { Accept: 'application/json' }, data: { 'consent-record-reference': '' },
      })
      expect(missing.status()).toBe(422)
      const errors = (await missing.json()).errors
      for (const field of form.properties.filter(field => field.required)) expect(errors).toHaveProperty(field.id)
      // Optional detail, the uploads, the signatures and everything that only
      // applies to some stages are never forced.
      for (const id of [
        'consent-media-attachment', 'consent-participant-signature', 'consent-organizer-signature',
        'consent-linked-record-reference', 'consent-organizer-business-id', 'consent-organizer-contact-name',
        'consent-organizer-phone', 'consent-participant-email', 'consent-participant-phone',
        'consent-participant-role', 'consent-participant-reference', 'consent-media-date',
        'consent-media-location', 'consent-use-restrictions', 'consent-duration-end-date',
        'consent-territory', 'consent-decision-date', 'consent-decision-notes',
        'consent-withdrawal-request-status', 'consent-withdrawal-request-date',
        'consent-withdrawal-response', 'consent-notes',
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
  // Values legitimately contain commas (instructions and notes are free text)
  // and every header is quoted, so the export is parsed rather than split.
  const table = parseCsv(csv)
  const header = table[0].map(cell => cell.replace(/^\ufeff/, ''))
  // Match on the reference column itself rather than anywhere in the row, so a
  // reference quoted inside a free-text note can never select the wrong record.
  const referenceColumn = header.indexOf('מזהה רשומת ההסכמה')
  expect(referenceColumn).toBeGreaterThanOrEqual(0)
  const rowFor = (reference: string) => {
    const matches = table.slice(1).filter(row => row[referenceColumn] === reference)
    expect(matches).toHaveLength(1)
    return matches[0]
  }
  const requested = rowFor('CONSENT-DEMO-410-A')
  const partial = rowFor('CONSENT-DEMO-410-B')
  const refused = rowFor('CONSENT-DEMO-411-A')
  const apiRefusal = rowFor('CONSENT-DEMO-API-REFUSAL')

  const stageColumn = header.indexOf('שלב הרשומה')
  const decisionColumn = header.indexOf('ההחלטה שהתקבלה')
  const websiteColumn = header.indexOf('פרסום באתר האינטרנט של המארגן')
  const socialColumn = header.indexOf('פרסום ברשתות חברתיות אורגניות')
  const adsColumn = header.indexOf('שימוש בפרסום ממומן')
  const portfolioColumn = header.indexOf('הצגה בתיק עבודות מקצועי')
  const internalColumn = header.indexOf('שימוש פנימי בארגון בלבד')
  const purposeColumn = header.indexOf('קטגוריית המטרה')
  const purposeDetailsColumn = header.indexOf('פירוט המטרה במילים שלכם')
  const durationColumn = header.indexOf('משך ההסכמה')
  const durationEndColumn = header.indexOf('תאריך סיום התקופה')
  const nameColumn = header.indexOf('פרסום שמו של המשתתף')
  const taggingColumn = header.indexOf('תיוג המשתתף ברשתות חברתיות')
  const restrictionsColumn = header.indexOf('הגבלות שסוכמו')
  const linkedColumn = header.indexOf('מזהה רשומה קודמת')
  const withdrawalContactColumn = header.indexOf('למי פונים בבקשת ביטול או שינוי')
  const columns = [
    stageColumn, decisionColumn, websiteColumn, socialColumn, adsColumn, portfolioColumn,
    internalColumn, purposeColumn, purposeDetailsColumn, durationColumn, durationEndColumn,
    nameColumn, taggingColumn, restrictionsColumn, linkedColumn, withdrawalContactColumn,
  ]
  for (const column of columns) expect(column).toBeGreaterThanOrEqual(0)
  // Seven use questions must be seven distinct columns, or the export merged
  // answers that the form deliberately kept apart.
  expect(new Set(columns).size).toBe(columns.length)
  expect(new Set(USE_IDS.map(id => header.indexOf(form.properties.find(field => field.id === id).name))).size).toBe(7)

  // The request is a request: it carries the asked-for channels but records no
  // decision at all, so it can never be read later as permission.
  expect(requested[stageColumn]).toBe('בקשה - נוסחה בקשת הפרסום, טרם התקבלה תשובה')
  expect(requested[decisionColumn]).toBe('הבקשה טרם הוצגה למשתתף')
  expect(requested[linkedColumn]).toBe('')

  // The mandated case: the website is permitted while social media is refused,
  // in the same record, and both survive into the export as distinct values.
  expect(partial[decisionColumn]).toBe('המשתתף אישר חלק מהשימושים בלבד')
  expect(partial[websiteColumn]).toBe('מאשר או מאשרת את השימוש הזה')
  expect(partial[socialColumn]).toBe('לא מאשר או מאשרת את השימוש הזה')
  expect(partial[portfolioColumn]).toBe('מאשר או מאשרת את השימוש הזה')
  expect(partial[internalColumn]).toBe('מאשר או מאשרת בהגבלה שמפורטת בשדה ההגבלות')
  // A channel nobody asked about is never exported as consent.
  expect(partial[adsColumn]).toBe('לא נכלל בבקשה - לא ביקשנו את השימוש הזה')
  expect(partial[nameColumn]).toBe('שם פרטי בלבד')
  expect(partial[taggingColumn]).toBe('לא לתייג')
  expect(partial[linkedColumn]).toBe('CONSENT-DEMO-410-A')
  // Purpose, channel and duration are all legible on the record itself, which is
  // the ticket's stated exit criterion for the output.
  expect(partial[purposeColumn]).toBe('שיווק ופרסום של הארגון')
  expect(partial[purposeDetailsColumn]).toContain('עמוד האירועים באתר')
  expect(partial[durationColumn]).toBe('לתקופה קצובה, עם תאריך סיום בשדה הבא')
  expect(partial[durationEndColumn]).not.toBe('')
  expect(partial[withdrawalContactColumn]).toContain('consent-demo@example.test')
  expect(partial[restrictionsColumn]).toContain('בלי הפצה מחוץ לארגון')

  // The second mandated case: a full refusal is stored as an explicit decision
  // with explicit per-use refusals, not as a blank or a missing record.
  expect(refused[decisionColumn]).toBe('המשתתף סירב לכל פרסום')
  for (const column of [websiteColumn, socialColumn, portfolioColumn, internalColumn]) {
    expect(refused[column]).toBe('לא מאשר או מאשרת את השימוש הזה')
  }
  expect(refused[nameColumn]).toBe('לא לפרסם שם כלל')
  expect(refused[durationColumn]).toBe('טרם סוכמה תקופה')
  expect(refused[durationEndColumn]).toBe('')
  expect(refused[restrictionsColumn]).toContain('ביקש שלא להופיע בשום פרסום')
  // The API-level refusal landed the same way.
  expect(apiRefusal[decisionColumn]).toBe('המשתתף סירב לכל פרסום')
  expect(apiRefusal[socialColumn]).toBe('לא מאשר או מאשרת את השימוש הזה')

  // Optional detail left blank stays blank rather than being filled in for us.
  expect(refused[header.indexOf('אימייל המשתתף')]).toBe('')
  expect(refused[header.indexOf('היקף גיאוגרפי')]).toBe('')
  expect(requested[header.indexOf('הגבלות שסוכמו')]).toBe('')
  await test.info().attach('photo-video-publication-consent-export.csv', { body: csv, contentType: 'text/csv' })

  // The published template itself is unchanged by any of the above.
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(source.structure)
})

test('registration carries the selected consent template into form creation and first draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`)
  await dismissOverlays(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await hydrated(page)
  await page.locator('input[name="email"]').fill(`consent-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('מנהל סטודיו בדיוני')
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
  expectConsentDefaults(form)
  expect(form.visibility).toBe('draft')
  expect(saved.request().postDataJSON().template_source.slug).toBe(slug)
})
