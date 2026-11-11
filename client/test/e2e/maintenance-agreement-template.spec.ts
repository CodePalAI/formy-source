import { expect, test, type Page } from '@playwright/test'

const slug = 'maintenance-agreement-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL || 'http://127.0.0.1:8089'
const fieldId = (name: string) => `maintenance-agreement-${name}`
const expectedIds = [
  'document', 'parties', 'scope', 'period', 'commercial', 'access', 'customer',
  'customer-id', 'contact', 'role', 'email', 'phone', 'reference', 'response-date',
  'read', 'decision', 'notes',
].map(fieldId)
const customers = [
  { name: 'משרד הדגמה א', reference: 'DEMO-A v1', asset: 'DEMO-EQ-A', visits: 4, price: 1200, decision: 'מאשר את התנאים המוצגים', notes: 'אין בקשת שינוי בדוגמה זו' },
  { name: 'משרד הדגמה ב', reference: 'DEMO-B v2', asset: 'DEMO-EQ-B', visits: 6, price: 1800, decision: 'מבקש שינוי או הבהרה לפני אישור', notes: 'אבקש לשנות את חלון ההגעה לשעות אחר הצהריים. '.repeat(14).trim() },
]

test.setTimeout(300_000)

async function dismissOverlays(page: Page) {
  const cookies = page.getByRole('button', { name: /אישור הכול|accept all/i }).first()
  if (await cookies.isVisible()) await cookies.click()
  const tour = page.locator('.formy-tour-skip')
  if (await tour.isVisible()) await tour.click()
}

async function fillResponse(page: Page, index: number) {
  const customer = customers[index]
  const values = {
    customer: customer.name, contact: `נציג הדגמה ${index + 1}`, role: 'איש קשר סינתטי',
    email: `maintenance-${index + 1}@example.test`, reference: customer.reference, notes: customer.notes,
  }
  // Fill once, like a respondent. New copies keep browser-draft saving and partial
  // submissions off, so nothing may restore over a value after it is typed: a wipe
  // here is a real defect and must fail rather than be retried away.
  for (const [name, value] of Object.entries(values)) {
    const input = page.locator(`[id="${fieldId(name)}"]`)
    await input.fill(value)
    await expect(input).toHaveValue(value)
  }
  const day = page.locator(`.vc-day.in-month.day-${index + 2} .vc-day-content`)
  await expect(async () => {
    if (!await day.isVisible()) await page.locator(`#${fieldId('response-date')}`).click()
    await expect(day).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 15_000 })
  await day.click()
  await page.keyboard.press('Escape')
  await expect(page.locator(`#${fieldId('response-date')}`)).toContainText(`0${index + 2}/`)
  const read = page.getByRole('checkbox', { name: 'קראתי את פרטי ההסכם ואת התנאים המוצגים מעל המענה', exact: true })
  await read.focus()
  await page.keyboard.press('Space')
  await expect(read).toBeChecked()
  const decision = page.getByRole('radio', { name: customer.decision, exact: true })
  await decision.focus()
  await page.keyboard.press('Space')
  await expect(decision).toHaveAttribute('aria-checked', 'true')
  // Guard the whole answer right before submit, so a wipe fails here rather than as a 422.
  for (const [name, value] of Object.entries(values)) {
    await expect(page.locator(`[id="${fieldId(name)}"]`)).toHaveValue(value)
  }
  return Object.fromEntries(Object.entries(values).map(([name, value]) => [fieldId(name), value]))
}

/**
 * Walk the two-step creation wizard that `/forms/create?template=` now opens.
 *
 * The wizard's "predefined" row is the template the visit arrived with, and it
 * falls back to the contact starter when the catalogue could not answer. Assert
 * the row actually names this agreement before clicking, so a silently dropped
 * template intent fails here instead of quietly editing the wrong starter.
 */
async function startFromTemplate(page: Page) {
  const predefined = page.getByTestId('create-method-predefined')
  await expect(predefined).toBeVisible({ timeout: 60_000 })
  // The consent banner sits over the bottom of this screen, so clear it before
  // choosing rather than after the editor opens.
  await dismissOverlays(page)
  await expect(predefined).toContainText('הסכם שירות ותחזוקה תקופתית')
  await expect(predefined).toContainText('התבנית שבחרתם')
  await expect(predefined).toBeEnabled()
  await predefined.click()
  await expect(page.getByTestId('save-form-button')).toBeVisible({ timeout: 60_000 })
}

function ownerTerms(index: number) {
  const customer = customers[index]
  return {
    document: `<h2>${customer.reference}</h2><p>סביבת בדיקה בלבד - לא הצעה מסחרית. תאריך נוסח: 06/09/2026. תרחיש טכני סינתטי, ללא טענה לבדיקה משפטית.</p>`,
    parties: `<h2>צדדים וציוד</h2><p>נותן שירות: שירות הדגמה, demo-service@example.test. מזמין: ${customer.name}. אתר: בניין הדגמה ${index + 1}. ציוד מכוסה: ${customer.asset}. לתיאום: נציג הדגמה ${index + 1}.</p>`,
    scope: '<h2>היקף והחרגות</h2><p>כלול: ניקוי מעטפת ובדיקה חזותית ותיעוד הממצאים. חלפים, תיקונים וקריאות חירום אינם כלולים. הצעת מחיר נפרדת ואישור המזמין בכתב נדרשים לפני עבודה נוספת. אין התחייבות לזמן תגובה.</p>',
    period: `<h2>תקופה ותדירות</h2><p>01/10/2026 עד 30/09/2027, ${customer.visits} ביקורים בחלוקה אחידה לאורך התקופה. תיאום בדוא"ל בשעות 09:00 עד 12:00. שינוי מועד בתיאום נפרד. אין חידוש אוטומטי. בתרחיש הדגמה זה בקשת סיום מועברת בדוא"ל והצדדים בוחנים יתרה שלא נוצלה.</p>`,
    commercial: `<h2>תנאים מסחריים להדגמה</h2><p>${customer.price} ש"ח כולל מסים לכל התקופה; ארבעה תשלומים שווים בתחילת כל רבעון בהעברה בנקאית מחוץ לטופס. אין הוצאה נלווית ללא הצעת מחיר ואישור נפרדים. הנתונים סינתטיים ואינם תנאים שאושרו לשימוש מסחרי.</p>`,
    access: '<h2>גישה ומידע</h2><p>איש הקשר מלווה את נותן השירות. אין למסור קודי גישה בטופס. פרטי הקשר משמשים לתיאום; תיעוד סינתטי יימחק בסיום הבדיקה. לפרטיות: demo-service@example.test. אחריות וביטוח טעונים ניסוח ובדיקה מקצועית לפני כל שימוש אמיתי; אין בתרחיש בדיקה כזה.</p>',
  }
}

test('prepares two separate copies before sharing and preserves displayed terms with each customer response', async ({ page, request, browser, baseURL }) => {
  page.setDefaultTimeout(20_000)
  expect(['127.0.0.1', 'localhost']).toContain(new URL(baseURL!).hostname)
  expect(['127.0.0.1', 'localhost']).toContain(new URL(apiBase).hostname)
  const detail = await request.get(`${apiBase}/templates/${slug}`)
  expect(detail.ok()).toBe(true)
  expect((await detail.json()).structure.properties.map(field => field.id)).toEqual(expectedIds)

  await page.goto(`/templates/${slug}`)
  await expect(page.locator(`#${fieldId('customer')}`)).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('heading', { name: 'השירות הכלול ומה שאינו כלול', exact: true })).toBeVisible()
  await dismissOverlays(page)
  await page.locator(`#${fieldId('customer')}`).focus()
  await page.keyboard.press('Tab')
  await expect(page.locator(`#${fieldId('customer-id')}`)).toBeFocused()
  await fillResponse(page, 0)
  await page.getByRole('button', { name: 'שליחת המענה להסכם', exact: true }).click()
  await expect(page.locator('.template-demo-success')).toBeVisible()
  await page.locator(`a[href^="/register?"][href*="template=${slug}"]`).first().click()
  await expect(page).toHaveURL(/\/register\?/)
  await page.locator(`a[href^="/login"][href*="template=${slug}"]`).first().click()
  await expect(page).toHaveURL(/\/login\?/)
  await expect(async () => {
    if (!new URL(page.url()).pathname.startsWith('/login')) return
    await page.locator('input[name="email"]').fill('e2e@example.test')
    await page.locator('input[name="password"]').fill('Abcd@1234')
    await page.locator('button[type="submit"]').click()
    await expect(page).not.toHaveURL(/\/login/, { timeout: 10_000 })
  }).toPass({ timeout: 60_000 })

  const login = await request.post(`${apiBase}/login`, {
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
  })
  expect(login.ok()).toBe(true)
  const headers = { Authorization: `Bearer ${(await login.json()).token}`, Accept: 'application/json' }
  const ownedForms: Array<{ id: number, slug: string, workspace_id: number }> = []
  const recordIds = []
  try {
    for (const index of [0, 1]) {
      await page.goto(`/templates/${slug}`)
      await page.locator(`a[href^="/forms/create?"][href*="template=${slug}"]`).first().click()
      await startFromTemplate(page)
      await dismissOverlays(page)
      await page.locator('#form-editor-title').fill(`בדיקת הסכם ${customers[index].reference}`)
      const creation = page.waitForResponse(response =>
        response.url() === `${apiBase}/open/forms` && response.request().method() === 'POST')
      const modifier = await page.evaluate(() => /Macintosh;/.test(navigator.userAgent) ? 'Meta' : 'Control')
      await page.keyboard.press(`${modifier}+s`)
      const created = await creation
      expect(created.ok(), await created.text()).toBe(true)
      expect(created.request().postDataJSON().template_source).toMatchObject({ contract: 'template-origin-v1', slug })
      const form = (await created.json()).form
      ownedForms.push(form)
      expect(form.visibility).toBe('draft')
      expect(form.layout_rtl).toBe(true)
      expect(form.properties.map(field => field.id)).toEqual(expectedIds)
      await expect(page).toHaveURL(new RegExp(`/forms/${form.slug}/edit$`), { timeout: 60_000 })

      const terms = ownerTerms(index)
      const properties = form.properties.map(field => field.type === 'nf-text'
        ? { ...field, content: terms[field.id.replace('maintenance-agreement-', '') as keyof typeof terms] }
        : field)
      const configured = await request.put(`${apiBase}/open/forms/${form.id}`, {
        headers, data: { ...form, properties, visibility: 'draft' },
      })
      expect(configured.ok(), await configured.text()).toBe(true)
      const savedDraft = await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })
      expect(savedDraft.ok()).toBe(true)
      expect((await savedDraft.json()).properties.slice(0, 6).map(field => field.content)).toEqual(Object.values(terms))
      await page.goto(`/forms/${form.slug}/edit`)
      await expect(page.getByText(customers[index].asset, { exact: false }).first()).toBeVisible({ timeout: 60_000 })
      await dismissOverlays(page)
      // The editor mounts its save control before the loaded form is wired to it,
      // so wait for the enabled control instead of clicking into a dead button.
      const saveButton = page.getByTestId('save-form-button')
      await expect(saveButton).toBeEnabled({ timeout: 60_000 })
      const publication = page.waitForResponse(response =>
        response.url() === `${apiBase}/open/forms/${form.id}` && response.request().method() === 'PUT', { timeout: 60_000 })
      await saveButton.click()
      const published = await publication
      expect(published.ok(), await published.text()).toBe(true)
      const saved = await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })
      const configuredForm = await saved.json()
      expect(configuredForm.visibility).toBe('public')
      expect(configuredForm.properties.slice(0, 6).map(field => field.content)).toEqual(Object.values(terms))
      expect(configuredForm.properties.map(field => field.id)).toEqual(expectedIds)
      expect((await request.post(`${apiBase}/forms/${form.slug}/answer`, { data: {} })).status()).toBe(422)

      const context = await browser.newContext({ viewport: { width: index === 0 ? 1280 : 390, height: 844 }, hasTouch: index === 1 })
      try {
        // Browser-draft saving and partial submissions are off in new copies, so a
        // shared browser must not carry one customer's answers into the next visit.
        // Abandon a half-filled response, then return in the same browser.
        const abandoning = await context.newPage()
        await abandoning.goto(`${baseURL}/forms/${form.slug}`)
        await expect(abandoning.locator(`#${fieldId('customer')}`)).toBeVisible({ timeout: 60_000 })
        await dismissOverlays(abandoning)
        await abandoning.locator(`#${fieldId('customer')}`).fill('נטוש - לא אמור לחזור')
        await abandoning.locator(`#${fieldId('notes')}`).fill('טיוטה נטושה')
        // Longer than the 1s auto-save throttle, so a draft would have been stored.
        await abandoning.waitForTimeout(3000)
        expect(await abandoning.evaluate(() => Object.keys(window.localStorage)
          .filter(key => key.includes('pending-submission')))).toEqual([])
        await abandoning.close()

        const respondent = await context.newPage()
        await respondent.goto(`${baseURL}/forms/${form.slug}`)
        await expect(respondent.locator(`#${fieldId('customer')}`)).toBeVisible({ timeout: 60_000 })
        await dismissOverlays(respondent)
        // The abandoned answers must not be restored for the next person, and must
        // not appear late either: assert on arrival and again after any restore window.
        await expect(respondent.locator(`#${fieldId('customer')}`)).toHaveValue('')
        await respondent.waitForTimeout(3000)
        expect(await respondent.locator('html').getAttribute('dir')).toBe('rtl')
        expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
        await expect(respondent.locator(`#${fieldId('customer')}`)).toHaveValue('')
        await expect(respondent.locator(`#${fieldId('notes')}`)).toHaveValue('')
        await expect(respondent.getByRole('radio', { name: customers[0].decision, exact: true })).toHaveAttribute('aria-checked', 'false')
        for (const text of [customers[index].asset, customers[index].reference, `${customers[index].visits} ביקורים`, `${customers[index].price} ש"ח`]) {
          await expect(respondent.getByText(text, { exact: false }).first()).toBeVisible()
        }
        await expect(respondent.getByText(customers[1 - index].asset, { exact: false })).toHaveCount(0)
        await test.info().attach(`agreement-${index + 1}-displayed-terms`, {
          body: await respondent.screenshot({ fullPage: true }), contentType: 'image/png',
        })
        const expected = await fillResponse(respondent, index)
        const answer = respondent.waitForResponse(response =>
          response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST')
        await respondent.getByRole('button', { name: 'שליחת המענה להסכם', exact: true }).click()
        const submitted = await answer
        expect(submitted.ok(), await submitted.text()).toBe(true)
        await expect(respondent.getByText('בקשת שינוי או אי-אישור אינן הסכמה לתנאים.', { exact: false })).toBeVisible()
        const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
          headers, data: { format: 'json', columns: Object.fromEntries(expectedIds.map(id => [id, true])) },
        })
        expect(exported.ok(), await exported.text()).toBe(true)
        const records = (await exported.json()).submissions
        expect(records).toHaveLength(1)
        expect(records[0]).toMatchObject({ ...expected, [fieldId('decision')]: customers[index].decision })
        expect(records[0][fieldId('response-date')]).toBeTruthy()
        expect(records[0][fieldId('read')]).toBeTruthy()
        for (const name of Object.keys(terms)) expect(records[0][fieldId(name)]).toBeNull()
        recordIds.push(records[0].id)
        const finalForm = await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })
        expect((await finalForm.json()).properties.slice(0, 6).map(field => field.content)).toEqual(Object.values(terms))
        await test.info().attach(`synthetic-agreement-${index + 1}-terms-and-response`, {
          body: JSON.stringify({ formId: form.id, formSlug: form.slug, terms, response: records[0] }),
          contentType: 'application/json',
        })
      }
      finally {
        await context.close()
      }
    }
    expect(new Set(ownedForms.map(form => form.id)).size).toBe(2)
    expect(new Set(recordIds).size).toBe(2)
    for (const [index, form] of ownedForms.entries()) {
      const saved = await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })
      expect((await saved.json()).properties.slice(0, 6).map(field => field.content)).toEqual(Object.values(ownerTerms(index)))
    }
  }
  finally {
    for (const form of ownedForms) {
      const owned = await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })
      expect(owned.ok()).toBe(true)
      expect(await owned.json()).toMatchObject({ id: form.id, slug: form.slug, workspace_id: form.workspace_id })
      expect((await request.delete(`${apiBase}/open/forms/${form.id}`, { headers })).ok()).toBe(true)
    }
  }
})

test('exposes the agreement through gallery, hubs, SSR and sitemap without dropping existing templates', async ({ page, request, baseURL }) => {
  expect(['127.0.0.1', 'localhost']).toContain(new URL(baseURL!).hostname)
  const catalog = await request.get(`${apiBase}/templates?summary=true`)
  expect(catalog.ok()).toBe(true)
  const slugs = (await catalog.json()).map(template => template.slug)
  for (const expected of [slug, 'equipment-maintenance-service-log-form-template', 'work-log-form-template']) expect(slugs).toContain(expected)
  expect(slugs.filter(value => value === slug)).toHaveLength(1)
  const ssr = await request.get(`/templates/${slug}`)
  const html = await ssr.text()
  expect(ssr.ok()).toBe(true)
  expect(html).toContain('מסכימים על המסגרת לפני הביקור הראשון')
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html.match(/<link[^>]*rel="canonical"[^>]*>/)?.[0]).toContain(`href="${baseURL}/templates/${slug}"`)
  expect(html.match(/<title>(.*?)<\/title>/)?.[1]).toBe('הסכם תחזוקה | תבנית תנאים לשירות תקופתי - Formy')
  expect(html.match(/<meta property="og:url"[^>]*>/)?.[0]).toContain(`${baseURL}/templates/${slug}`)
  expect(html.match(/<meta name="description"[^>]*>/)?.[0]).toContain('להתאמה ולבדיקה מקצועית')
  expect(html).not.toMatch(/name="robots" content="[^"]*noindex/)
  const faq = html.match(/<script[^>]*data-hid="template-faq-jsonld"[^>]*>(.*?)<\/script>/)?.[1]
  expect(JSON.parse(faq!).mainEntity).toHaveLength(3)
  await page.goto('/templates?search=הסכם%20שירות%20ותחזוקה')
  await expect(page.locator(`a[href="/templates/${slug}"]`).first()).toBeVisible({ timeout: 60_000 })
  for (const hub of ['types/maintenance_forms', 'types/consent_forms', 'industries/services_forms']) {
    await page.goto(`/templates/${hub}`)
    await expect(page.locator(`a[href="/templates/${slug}"]`).first()).toBeVisible({ timeout: 60_000 })
  }
  const sitemap = await request.get('/sitemap.xml')
  expect(sitemap.ok()).toBe(true)
  const entry = (await sitemap.text()).match(new RegExp(`<url>\\s*<loc>${baseURL}/templates/${slug}</loc>([\\s\\S]*?)</url>`))
  expect(entry).not.toBeNull()
  expect(entry![1]).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}T/)
})
