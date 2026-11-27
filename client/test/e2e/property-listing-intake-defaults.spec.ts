import { expect, test, type Page } from '@playwright/test'

// Runs against an isolated Codex stack seeded from the checked-in local catalog
// (php artisan formy:seed-local-templates), never a shared or production host.
const slug = 'property-listing-intake-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL!
const ids = {
  intro: 'pl-intro',
  ownerName: 'pl-owner-name',
  ownerPhone: 'pl-owner-phone',
  ownerEmail: 'pl-owner-email',
  capacity: 'pl-capacity',
  otherOwners: 'pl-other-owners',
  listingGoal: 'pl-listing-goal',
  propertyType: 'pl-property-type',
  address: 'pl-address',
  addressDisplay: 'pl-address-display',
  rooms: 'pl-rooms',
  area: 'pl-area',
  areaSource: 'pl-area-source',
  floor: 'pl-floor',
  accessibility: 'pl-accessibility',
  parking: 'pl-parking',
  balcony: 'pl-balcony',
  storage: 'pl-storage',
  condition: 'pl-condition',
  price: 'pl-price',
  priceBasis: 'pl-price-basis',
  availability: 'pl-availability',
  availabilityDate: 'pl-availability-date',
  photos: 'pl-photos',
  photoPermission: 'pl-photo-permission',
  contactPublication: 'pl-contact-publication',
  contactPreference: 'pl-contact-preference',
  notes: 'pl-notes',
}
const displayFull = 'כתובת מלאה, כולל מספר בית'
const displayStreetCity = 'רחוב ועיר, בלי מספר בית'
const displayNeighborhood = 'שכונה ועיר בלבד'
const displayNone = 'לא לפרסם פרטי מיקום עד שאאשר'
const photoNone = 'לא צורפו תמונות'
const photoInternal = 'לשימוש המתווך/ת בלבד, ללא פרסום'
const photoInterior = 'מותר לפרסם פנים הנכס בלבד, לא חזית הבניין'
const photoAll = 'מותר לפרסם את כל התמונות שצורפו'
const areaUnknown = 'לא נמדד ואינו ידוע'
const areaEstimate = 'הערכה שלי, לא נמדדה'
const areaSurveyor = 'מדידה של מודד או שמאי'
const basisNone = 'אין עדיין מחיר מבוקש'
const basisComparison = 'השוואה למודעות באזור'
const basisAppraiser = 'הערכת שמאי'
const capacityOwner = 'בעל/ת הנכס הרשום/ה'
const capacityPartner = 'שותף/ה לבעלות, יש בעלים נוספים'
const capacityNoPermission = 'איני הבעלים ואין לי עדיין הרשאה מהם'
const ownersNone = 'אין בעלים נוספים'
const ownersPendingConsent = 'יש בעלים נוספים והסכמתם עדיין לא התקבלה'
const goalSell = 'מכירה'
const goalRent = 'השכרה'
const typeApartment = 'דירה בבניין'
const typeHouse = 'בית פרטי או דו משפחתי'
const availabilityTenant = 'תפוס בשוכר/ת, לפי סיום החוזה'
const availabilityImmediate = 'מיידי, הנכס פנוי'
const contactBroker = 'רק דרך המתווך/ת, בלי פרטים שלי במודעה'
const contactPublishPhone = 'מותר לפרסם את מספר הטלפון שלי'
const preferMorning = 'טלפון, בשעות הבוקר'
const preferMessage = 'הודעת טקסט או ווטסאפ'
const accessElevator = 'יש מעלית'
const accessGround = 'כניסה בקומת קרקע, ללא מדרגות'
const submit = 'שליחת פרטי הנכס'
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

// Splits a CSV into records on the newlines that are not inside a quoted cell,
// so a multi-line note stays part of the row it belongs to.
function csvRows(csv: string) {
  const rows: string[] = []
  let current = ''
  let quoted = false
  for (const char of csv) {
    if (char === '"') quoted = !quoted
    if (char === '\n' && !quoted) {
      rows.push(current)
      current = ''
      continue
    }
    current += char
  }
  if (current) rows.push(current)
  return rows
}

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

// The date is a popover calendar, not a typed input. Re-clicking an already
// selected day clears it, so a trigger already showing the day is left alone.
async function pickDate(page: Page, id: string, day: number) {
  const trigger = page.locator(`button[id="${id}"]`)
  const dayShown = new RegExp(`\\b0?${day}\\b`)
  await expect(async () => {
    if (dayShown.test(await trigger.innerText())) return
    if (await trigger.getAttribute('aria-expanded') !== 'true') {
      await trigger.scrollIntoViewIfNeeded()
      await trigger.click()
    }
    const popover = page.locator(`[id="${await trigger.getAttribute('aria-controls')}"]`)
    await popover.locator('.vc-day:not(.is-not-in-month) .vc-day-content')
      .filter({ hasText: new RegExp(`^${day}$`) }).first().click({ force: true })
    await expect(trigger).toContainText(dayShown, { timeout: 8_000 })
  }).toPass({ timeout: 45_000 }).catch(async (error) => {
    await test.info().attach(`pickdate-${id}.png`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })
    throw new Error(`pickDate(${id}, day ${day}) failed at ${page.url()}, trigger "${await trigger.innerText().catch(() => '?')}"\n${error.message}`)
  })
  await page.keyboard.press('Escape')
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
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

type Listing = {
  ownerName: string, ownerPhone: string, capacity: string, otherOwners: string,
  listingGoal: string, propertyType: string, address: string, addressDisplay: string,
  rooms: string, areaSource: string, accessibility: string, priceBasis: string,
  availability: string, photoPermission: string, contactPublication: string,
  contactPreference: string, ownerEmail?: string, area?: string, floor?: string,
  parking?: string, balcony?: string, storage?: string, condition?: string,
  price?: string, availabilityDay?: number, notes?: string,
}

async function fillListing(page: Page, record: Listing) {
  await ready(page)
  await page.locator(`input[id="${ids.ownerName}"]`).fill(record.ownerName)
  await page.locator(`input[id="${ids.ownerPhone}"]`).fill(record.ownerPhone)
  if (record.ownerEmail) await page.locator(`input[id="${ids.ownerEmail}"]`).fill(record.ownerEmail)
  await page.locator(`input[id="${ids.address}"]`).fill(record.address)
  await page.locator(`input[id="${ids.rooms}"]`).fill(record.rooms)
  if (record.area) await page.locator(`input[id="${ids.area}"]`).fill(record.area)
  if (record.floor) await page.locator(`input[id="${ids.floor}"]`).fill(record.floor)
  if (record.price) await page.locator(`input[id="${ids.price}"]`).fill(record.price)
  if (record.notes) await page.locator(`textarea[id="${ids.notes}"]`).fill(record.notes)
  if (record.availabilityDay) await pickDate(page, ids.availabilityDate, record.availabilityDay)
  const selects: Array<[string, string]> = [
    [ids.capacity, record.capacity],
    [ids.otherOwners, record.otherOwners],
    [ids.listingGoal, record.listingGoal],
    [ids.propertyType, record.propertyType],
    [ids.addressDisplay, record.addressDisplay],
    [ids.areaSource, record.areaSource],
    [ids.accessibility, record.accessibility],
    [ids.priceBasis, record.priceBasis],
    [ids.availability, record.availability],
    [ids.photoPermission, record.photoPermission],
    [ids.contactPublication, record.contactPublication],
    [ids.contactPreference, record.contactPreference],
  ]
  for (const [key, id] of [['parking', ids.parking], ['balcony', ids.balcony], ['storage', ids.storage], ['condition', ids.condition]] as const) {
    if (record[key]) selects.push([id, record[key]!])
  }
  for (const [id, value] of selects) await choose(page, id, value)
}

function expectDefaults(form) {
  expect(form.properties).toHaveLength(28)
  expect(new Set(form.properties.map(field => field.id)).size).toBe(28)
  expect(form.properties.filter(field => field.required).map(field => field.id)).toEqual([
    ids.ownerName, ids.ownerPhone, ids.capacity, ids.otherOwners,
    ids.listingGoal, ids.propertyType, ids.address, ids.addressDisplay,
    ids.rooms, ids.areaSource, ids.accessibility, ids.priceBasis,
    ids.availability, ids.photoPermission, ids.contactPublication,
    ids.contactPreference,
  ])
  const byId = Object.fromEntries(form.properties.map(field => [field.id, field]))
  // The exit criteria survive the copy: the supplied address and the publishable
  // address are two separate required fields, and so are photos and their licence.
  expect(byId[ids.address]).toMatchObject({ type: 'text', required: true })
  expect(byId[ids.addressDisplay].select.options.map(option => option.name)).toEqual([
    displayFull, displayStreetCity, displayNeighborhood, 'עיר בלבד', displayNone,
  ])
  expect(byId[ids.photos]).toMatchObject({ type: 'files', required: false })
  expect(byId[ids.photoPermission]).toMatchObject({ type: 'select', required: true })
  expect(byId[ids.photoPermission].select.options.map(option => option.name)[0]).toBe(photoNone)
  // A measurement is optional but its provenance is not, so an unknown area
  // stays unknown instead of being guessed.
  expect(byId[ids.area]).toMatchObject({ type: 'number', required: false })
  expect(byId[ids.areaSource].select.options.map(option => option.name)[0]).toBe(areaUnknown)
  expect(byId[ids.price]).toMatchObject({ type: 'text', required: false })
  expect(byId[ids.priceBasis].select.options.map(option => option.name)[0]).toBe(basisNone)
  expect(byId[ids.capacity].select.options.map(option => option.name)).toContain(capacityNoPermission)
  expect(byId[ids.intro].type).toBe('nf-text')
  expect(byId[ids.intro].content).toContain('אינה מפרסמת מודעה ואינה הסכם תיווך')
  expect(form.properties.filter(field => field.type === 'signature')).toHaveLength(0)
  expect(form.properties.filter(field =>
    /valuation|appraisal|commission|exclusivity|tabu/i.test(field.id),
  )).toHaveLength(0)
  expect(form.layout_rtl).toBe(true)
}

test('guest preview to login, publish, an approximate area with its source and a seller who permits photos but not the street address', async ({ page, browser, request, baseURL }) => {
  const source = await request.get(`${apiBase}/templates/${slug}`)
  expect(source.ok()).toBe(true)
  const original = await source.json()
  expect(original.structure.properties.filter(field => field.required)).toHaveLength(16)
  const html = await (await request.get(`${baseURL}/templates/${slug}`)).text()
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html).toContain(areaUnknown)
  expect(html).toContain(displayNone)
  expect(html).toContain('application/ld+json')
  // The public page never sells a listing, a valuation or an ownership check.
  // (SSR escapes "/", so the asserted substrings are slash-free on purpose.)
  expect(html).not.toContain('המודעה תפורסם')
  expect(html).not.toContain('הערכת שווי אוטומטית')
  expect(html).not.toContain('אימות בעלות בטאבו')
  expect(html).not.toContain('הסכם בלעדיות')
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await expect(page).toHaveTitle(/פרטי נכס/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/templates/${slug}`)

  await fillListing(page, {
    ownerName: 'רונית דוגמה', ownerPhone: '0501234567', capacity: capacityOwner,
    otherOwners: ownersNone, listingGoal: goalSell, propertyType: typeApartment,
    address: 'רחוב דוגמה 12, עיר דוגמה', addressDisplay: displayNeighborhood,
    rooms: '4', areaSource: areaUnknown, accessibility: accessElevator,
    priceBasis: basisNone, availability: availabilityImmediate,
    photoPermission: photoNone, contactPublication: contactBroker,
    contactPreference: preferMorning,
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
    [ids.ownerName]: 'רונית דוגמה', [ids.ownerPhone]: '+972501234567',
    [ids.capacity]: capacityOwner, [ids.otherOwners]: ownersNone,
    [ids.listingGoal]: goalSell, [ids.propertyType]: typeApartment,
    [ids.address]: 'רחוב דוגמה 12, עיר דוגמה', [ids.addressDisplay]: displayNeighborhood,
    [ids.rooms]: 4, [ids.areaSource]: areaUnknown,
    [ids.accessibility]: accessElevator, [ids.priceBasis]: basisNone,
    [ids.availability]: availabilityImmediate, [ids.photoPermission]: photoNone,
    [ids.contactPublication]: contactBroker, [ids.contactPreference]: preferMorning,
  }
  for (const [override, invalidId] of [
    [{ [ids.ownerName]: undefined }, ids.ownerName],
    [{ [ids.ownerPhone]: undefined }, ids.ownerPhone],
    // A declared capacity is never assumed from the fact that someone filled in
    // the form; neither is the consent of any co-owner.
    [{ [ids.capacity]: undefined }, ids.capacity],
    [{ [ids.otherOwners]: undefined }, ids.otherOwners],
    [{ [ids.listingGoal]: undefined }, ids.listingGoal],
    [{ [ids.propertyType]: undefined }, ids.propertyType],
    [{ [ids.address]: undefined }, ids.address],
    // Supplying the address is not permission to publish it, so the separate
    // display permission is refused as missing on its own.
    [{ [ids.addressDisplay]: undefined }, ids.addressDisplay],
    [{ [ids.rooms]: undefined }, ids.rooms],
    // The area itself may be absent, but the source of the number may not.
    [{ [ids.areaSource]: undefined }, ids.areaSource],
    [{ [ids.accessibility]: undefined }, ids.accessibility],
    [{ [ids.priceBasis]: undefined }, ids.priceBasis],
    [{ [ids.availability]: undefined }, ids.availability],
    // An empty photo field never implies a publication licence.
    [{ [ids.photoPermission]: undefined }, ids.photoPermission],
    [{ [ids.contactPublication]: undefined }, ids.contactPublication],
    [{ [ids.contactPreference]: undefined }, ids.contactPreference],
    // Option identity is the localized name, not the catalog option id, so the
    // raw key must be refused rather than stored as a new value.
    [{ [ids.addressDisplay]: 'pl-address-display-full' }, ids.addressDisplay],
    [{ [ids.photoPermission]: 'pl-photo-permission-all' }, ids.photoPermission],
    [{ [ids.areaSource]: 'pl-area-source-unknown' }, ids.areaSource],
    [{ [ids.priceBasis]: 'pl-price-basis-none' }, ids.priceBasis],
  ] as const) {
    const data = { ...valid, ...override }
    for (const key of Object.keys(override)) if (override[key] === undefined) delete data[key]
    const response = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
      data, headers: { Accept: 'application/json' },
    })
    expect(response.status()).toBe(422)
    const errors = (await response.json()).errors
    expect(errors).toHaveProperty(invalidId)
    // Only the field under test fails, so no case passes for the wrong reason.
    expect(Object.keys(errors)).toEqual([invalidId])
    // The deliberately optional fields never become collateral blockers: an
    // owner with no measurement, no price and no photos is still complete.
    for (const optional of [
      ids.ownerEmail, ids.area, ids.floor, ids.parking, ids.balcony,
      ids.storage, ids.condition, ids.price, ids.availabilityDate,
      ids.photos, ids.notes,
    ]) {
      expect(errors).not.toHaveProperty(optional)
    }
  }

  // The ticket's two synthetic cases, submitted from two viewports: an owner
  // giving an approximate area together with its source, and a seller who
  // permits photos but not the exact street address.
  const listings: Array<Listing & { viewport: { width: number, height: number } }> = [
    {
      viewport: { width: 390, height: 844 },
      ownerName: 'רונית דוגמה', ownerPhone: '0501234567',
      ownerEmail: 'owner-demo@example.test', capacity: capacityOwner,
      otherOwners: ownersNone, listingGoal: goalSell, propertyType: typeApartment,
      address: 'רחוב דוגמה 12, עיר דוגמה', addressDisplay: displayStreetCity,
      rooms: '4',
      // The approximate measurement is recorded together with the fact that it
      // was never measured, so it can never be quoted as a surveyed figure.
      area: '92', areaSource: areaEstimate, floor: '3 מתוך 6',
      accessibility: accessElevator, parking: 'חניה ברחוב בלבד',
      balcony: 'מרפסת שמש פתוחה', storage: 'איני יודע/ת', condition: 'שמור, ללא שיפוץ אחרון',
      price: '1,850,000 עד 1,950,000', priceBasis: basisComparison,
      availability: availabilityTenant, photoPermission: photoInternal,
      contactPublication: contactBroker, contactPreference: preferMorning,
      notes: 'השטח נמדד בעין בלבד, לא על ידי מודד',
    },
    {
      viewport: { width: 1280, height: 900 },
      ownerName: 'יואב דוגמה', ownerPhone: '0507654321',
      capacity: capacityPartner, otherOwners: ownersPendingConsent,
      listingGoal: goalRent, propertyType: typeHouse,
      address: 'רחוב אחר 8, עיר דוגמה',
      // The seller permits interior photos and withholds the street address.
      addressDisplay: displayNeighborhood, rooms: '5', area: '140',
      areaSource: areaSurveyor, accessibility: accessGround,
      parking: 'חניה פרטית צמודה', condition: 'משופץ',
      price: '7,400', priceBasis: basisAppraiser, availability: availabilityImmediate,
      availabilityDay: 24, photoPermission: photoInterior,
      contactPublication: contactPublishPhone, contactPreference: preferMessage,
      notes: 'אפשר לצלם מבפנים, לא לפרסם את הכתובת המדויקת',
    },
  ]
  for (const [index, record] of listings.entries()) {
    const context = await browser.newContext({ viewport: record.viewport })
    const respondent = await context.newPage()
    await respondent.goto(`${baseURL}/forms/${form.slug}`, { waitUntil: 'domcontentloaded' })
    await ready(respondent)
    await expect(respondent.locator('.open-complete-form')).toHaveAttribute('dir', 'rtl')
    // The scope notice is on screen before anything is filled in, on the narrow
    // viewport as well as the wide one.
    await expect(respondent.locator('.open-complete-form')).toContainText('אינה מפרסמת מודעה ואינה הסכם תיווך')
    await expect(respondent.locator(`input[id="${ids.ownerName}"]`)).toHaveValue('')
    if (!index) {
      await respondent.getByRole('button', { name: submit, exact: true }).click()
      await expect(respondent.locator(`input[id="${ids.ownerName}"]`)).toHaveAttribute('aria-invalid', 'true')
      await expect(respondent.locator(`input[id="${ids.address}"]`)).toHaveAttribute('aria-invalid', 'true')
      // The validation alert stays on screen and covers the middle of a narrow
      // viewport, including the calendar popover; a reload clears it and
      // returns the respondent to an empty form.
      await respondent.reload({ waitUntil: 'domcontentloaded' })
      await ready(respondent)
      await expect(respondent.locator(`input[id="${ids.ownerName}"]`)).toHaveValue('')
    }
    await fillListing(respondent, record)
    expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (!index) await test.info().attach('property-listing-intake-mobile-rtl.png', {
      body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
    })
    const submitted = respondent.waitForResponse(response => response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
    await respondent.getByRole('button', { name: submit, exact: true }).focus()
    await respondent.keyboard.press('Enter')
    expect((await submitted).ok()).toBe(true)
    // The success screen states what was recorded and refuses to claim a
    // listing, a valuation, an ownership check or a brokerage agreement.
    const success = respondent.locator('.open-complete-form')
    await expect(success).toContainText('כל אחת בנפרד')
    await expect(success).toContainText('השמירה אינה פרסום')
    await expect(success).toContainText('לא נוצרה מודעה')
    await expect(success).toContainText('אינו הערכת שווי')
    await expect(success).toContainText('אינו אישור שטח מדוד')
    await expect(success).toContainText('אינו הסכם תיווך או בלעדיות')
    await expect(success).not.toContainText('המודעה פורסמה')
    await expect(success).not.toContainText('הנכס עלה לאתר')
    await context.close()
  }

  const stored = await (await request.get(`${apiBase}/open/forms/${form.id}/submissions`, { headers })).json()
  expect(stored.meta.total).toBe(2)
  expect(new Set(stored.data.map(record => record.id)).size).toBe(2)

  const estimated = stored.data.find(record => record.data[ids.ownerName] === 'רונית דוגמה')
  const seller = stored.data.find(record => record.data[ids.ownerName] === 'יואב דוגמה')
  expect(estimated).toBeTruthy()
  expect(seller).toBeTruthy()

  // Case one: the approximate area. The number is stored, and so is the fact
  // that it is an unmeasured estimate; it never becomes a surveyed figure.
  expect(String(estimated.data[ids.area])).toBe('92')
  expect(estimated.data[ids.areaSource]).toBe(areaEstimate)
  expect(estimated.data[ids.areaSource]).not.toBe(areaSurveyor)
  expect(estimated.data[ids.priceBasis]).toBe(basisComparison)
  expect(estimated.data[ids.priceBasis]).not.toBe(basisAppraiser)
  expect(estimated.data[ids.availability]).toBe(availabilityTenant)
  expect(estimated.data[ids.ownerPhone]).toContain('501234567')
  // Nothing was uploaded and the permission says exactly that.
  expect(estimated.data[ids.photos] ?? null).toBeNull()
  expect(estimated.data[ids.photoPermission]).toBe(photoInternal)
  expect(estimated.data[ids.photoPermission]).not.toBe(photoAll)

  // Case two: photos permitted, exact address withheld. The full address is
  // stored for the broker, and the publication permission is narrower.
  expect(seller.data[ids.address]).toContain('רחוב אחר 8')
  expect(seller.data[ids.addressDisplay]).toBe(displayNeighborhood)
  expect(seller.data[ids.addressDisplay]).not.toBe(displayFull)
  expect(seller.data[ids.addressDisplay]).not.toBe(displayStreetCity)
  expect(seller.data[ids.photoPermission]).toBe(photoInterior)
  expect(seller.data[ids.photoPermission]).not.toBe(photoAll)
  // The declared capacity keeps the missing co-owner consent visible.
  expect(seller.data[ids.capacity]).toBe(capacityPartner)
  expect(seller.data[ids.otherOwners]).toBe(ownersPendingConsent)
  // Nothing stored is a valuation, a commission or an exclusivity term.
  // (The platform's own submission `status` key is not an answer.)
  const answered = Object.keys(seller.data).filter(key => key.startsWith('pl-'))
  expect(answered.filter(key => /valuation|appraisal|commission|exclusivity|tabu/i.test(key))).toHaveLength(0)
  expect(answered).toContain(ids.addressDisplay)
  expect(answered).toContain(ids.photoPermission)

  const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
    headers, data: { format: 'csv', columns: Object.fromEntries(Object.values(ids).map(id => [id, true])) },
  })
  expect(exported.ok()).toBe(true)
  const csv = await exported.text()
  for (const text of [displayStreetCity, displayNeighborhood, areaEstimate, areaSurveyor, photoInterior]) {
    expect(csv).toContain(text)
  }
  const rows = csvRows(csv)
  const estimatedRow = rows.find(row => row.includes('רונית דוגמה'))
  const sellerRow = rows.find(row => row.includes('יואב דוגמה'))
  expect(estimatedRow).toBeTruthy()
  expect(sellerRow).toBeTruthy()
  // The estimated record never picks up the surveyed source, the appraiser
  // basis or the other listing's photo licence.
  expect(estimatedRow).toContain(areaEstimate)
  expect(estimatedRow).toContain(photoInternal)
  expect(estimatedRow).not.toContain(areaSurveyor)
  expect(estimatedRow).not.toContain(basisAppraiser)
  expect(estimatedRow).not.toContain(photoInterior)
  // The seller's row exports with the narrower address permission intact and
  // never as a full-address licence.
  expect(sellerRow).toContain(displayNeighborhood)
  expect(sellerRow).toContain(photoInterior)
  expect(sellerRow).not.toContain(displayFull)
  expect(sellerRow).not.toContain(photoAll)
  // No exported column claims a listing, a valuation or a commission.
  const header = rows[0]
  expect(header).not.toMatch(/שווי הנכס שנקבע|מספר מודעה שפורסמה|דמי תיווך|אימות בעלות/)
  expect(header).toContain('מה מותר לפרסם מתוך הכתובת')
  expect(header).toContain('מקור נתון השטח')
  await test.info().attach('property-listing-intake-export.csv', { body: csv, contentType: 'text/csv' })
  // A third record from someone who is not the owner and has no permission yet
  // is accepted as-is, so an unauthorized declaration stays visible rather than
  // being blocked into a claim of ownership the person never made.
  const unauthorized = await request.post(`${apiBase}/forms/${form.slug}/answer`, {
    headers: { Accept: 'application/json' },
    data: {
      ...valid, [ids.ownerName]: 'שלישי דוגמה',
      [ids.capacity]: capacityNoPermission, [ids.otherOwners]: 'איני יודע/ת',
      [ids.addressDisplay]: displayNone, [ids.areaSource]: areaUnknown,
    },
  })
  expect(unauthorized.ok()).toBe(true)
  expect((await (await request.get(`${apiBase}/templates/${slug}`)).json()).structure).toEqual(original.structure)
})

test('new registration retains property listing intake intent through welcome and draft save', async ({ page }) => {
  await page.goto(`/templates/${slug}`, { waitUntil: 'domcontentloaded' })
  await ready(page)
  await page.getByRole('link', { name: 'שימוש בתבנית', exact: true }).first().click()
  await page.locator('input[name="email"]').fill(`property-listing-owner-${Date.now()}@example.test`)
  // The form opens the name and password fields once the email continues.
  await page.locator('button[type="submit"]').click()
  await page.locator('input[name="name"]').fill('בדיקת קליטת נכסים')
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
