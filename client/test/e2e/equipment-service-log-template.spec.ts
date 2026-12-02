import { expect, test, type Page } from '@playwright/test'

const slug = 'equipment-maintenance-service-log-form-template'
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL || 'http://127.0.0.1:8089'
const expectedIds = [
  'asset-id', 'asset-name', 'location', 'reference', 'date', 'technician', 'type',
  'procedure', 'work', 'parts', 'before', 'after', 'unresolved', 'next-action',
  'next-owner', 'next-date', 'acknowledgment',
].map(name => `equipment-service-${name}`)

test.setTimeout(240_000)

async function dismissOverlays(page: Page) {
  const cookies = page.getByRole('button', { name: /אישור הכול|accept all/i }).first()
  if (await cookies.isVisible()) await cookies.click()
  const tour = page.locator('.formy-tour-skip')
  if (await tour.isVisible()) await tour.click()
}

async function fillVisit(page: Page, corrective = false) {
  const values = {
    'asset-id': 'EQ-DEMO-17',
    'asset-name': 'מאוורר בדיקה סינתטי',
    location: 'אתר הדגמה בלבד',
    reference: corrective ? 'DEMO-309 המשך DEMO-301' : 'DEMO-301',
    technician: corrective ? 'טכנאי הדגמה ב' : 'טכנאית הדגמה א',
    work: corrective ? 'החלפת מסנן ובדיקה חלקית' : 'ניקוי ובדיקה מתוכננת',
    parts: corrective ? 'מסנן DEMO-FILTER, יחידה אחת' : 'ללא חלקים או חומרים שנצרכו',
    before: corrective ? 'רעש בעומס' : 'אבק על המעטפת',
    after: corrective ? 'הרעש נותר; בדיקת עומס מלאה לא הושלמה' : 'לא נצפתה חריגה בבדיקה המתוארת',
    unresolved: corrective ? 'רעש בעומס דורש אבחון נוסף' : 'לא זוהו נושאים פתוחים בביקור זה',
    'next-action': corrective ? 'העברת האבחון לטכנאי הדגמה ג' : 'לא נקבעה פעולת המשך',
  }
  for (const [field, value] of Object.entries(values)) {
    await page.locator(`#equipment-service-${field}`).fill(value)
  }
  const day = page.locator(`.vc-day.in-month.day-${corrective ? 5 : 2} .vc-day-content`)
  await expect(async () => {
    if (!await day.isVisible()) await page.locator('#equipment-service-date').click()
    await expect(day).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 15_000 })
  await day.click()
  await page.keyboard.press('Escape')
  await expect(page.locator('#equipment-service-date')).toContainText(corrective ? '05/' : '02/')
  const choice = page.getByRole('radio', {
    name: corrective ? 'טיפול בעקבות תקלה' : 'טיפול מונע מתוכנן', exact: true,
  })
  await choice.focus()
  await page.keyboard.press('Space')
  await expect(choice).toHaveAttribute('aria-checked', 'true')
  if (corrective) await page.locator('#equipment-service-next-owner').fill('טכנאי הדגמה ג')
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [`equipment-service-${key}`, value]))
}

test('copies the service log through guest login, then records two independent asset visits', async ({ page, request, baseURL, browser }) => {
  page.setDefaultTimeout(20_000)
  expect(['127.0.0.1', 'localhost']).toContain(new URL(baseURL!).hostname)
  expect(['127.0.0.1', 'localhost']).toContain(new URL(apiBase).hostname)

  const catalog = await request.get(`${apiBase}/templates?summary=true`)
  expect(catalog.ok()).toBe(true)
  const slugs = (await catalog.json()).map(template => template.slug)
  expect(slugs).toContain(slug)
  expect(slugs).toContain('work-log-form-template')
  const detail = await request.get(`${apiBase}/templates/${slug}`)
  expect(detail.ok()).toBe(true)
  expect((await detail.json()).structure.properties.map(field => field.id)).toEqual(expectedIds)

  const ssr = await request.get(`/templates/${slug}`)
  const html = await ssr.text()
  expect(ssr.ok()).toBe(true)
  expect(html).toContain('תיעוד טיפול שבוצע')
  expect(html.match(/<h1(?:\s|>)/g)).toHaveLength(1)
  expect(html.match(/<link[^>]*rel="canonical"[^>]*>/)?.[0]).toContain(`href="${baseURL}/templates/${slug}"`)
  expect(html).not.toMatch(/name="robots" content="[^"]*noindex/)
  expect(html.match(/<title>(.*?)<\/title>/)?.[1]).toBe('יומן תחזוקת ציוד | טופס תיעוד טיפול שבוצע - Formy')
  expect(html.match(/<meta property="og:url"[^>]*>/)?.[0]).toContain(`${baseURL}/templates/${slug}`)
  expect(html.match(/<meta name="description"[^>]*>/)?.[0]).toContain('כל ביקור נשמר כרשומה נפרדת')
  const faqJson = html.match(/<script[^>]*data-hid="template-faq-jsonld"[^>]*>(.*?)<\/script>/)?.[1]
  expect(JSON.parse(faqJson!).mainEntity).toHaveLength(3)

  await page.goto(`/templates/${slug}`)
  await expect(page.locator('#equipment-service-work')).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('#equipment-service-date')).toBeVisible()
  await expect(page.getByRole('radio', { name: 'טיפול מונע מתוכנן', exact: true })).toBeVisible()
  await page.locator('#equipment-service-asset-id').focus()
  await page.keyboard.press('Tab')
  await expect(page.locator('#equipment-service-asset-name')).toBeFocused()
  await dismissOverlays(page)
  await fillVisit(page)
  await page.getByRole('button', { name: 'שמירת דיווח הטיפול', exact: true }).click()
  await expect(page.locator('.template-demo-success')).toBeVisible()
  const guestCta = page.locator(`a[href^="/register?"][href*="template=${slug}"]`).first()
  await guestCta.click()
  await expect(page).toHaveURL(/\/register\?/)
  await page.locator(`a[href^="/login"][href*="template=${slug}"]`).first().click()
  await expect(page).toHaveURL(/\/login\?/)
  await expect(async () => {
    if (!new URL(page.url()).pathname.startsWith('/login')) return
    const email = page.locator('input[name="email"]')
    const password = page.locator('input[name="password"]')
    await email.fill('e2e@example.test')
    await password.fill('Abcd@1234')
    await expect(email).toHaveValue('e2e@example.test')
    await expect(password).toHaveValue('Abcd@1234')
    await page.locator('button[type="submit"]').click()
    await expect(page).not.toHaveURL(/\/login/, { timeout: 10_000 })
  }).toPass({ timeout: 60_000 })

  await page.goto(`/templates/${slug}`)
  const authenticatedCta = page.locator(`a[href^="/forms/create?"][href*="template=${slug}"]`).first()
  await expect(authenticatedCta).toBeVisible({ timeout: 60_000 })
  await authenticatedCta.click()
  await expect(page.getByTestId('save-form-button')).toBeVisible({ timeout: 60_000 })
  await dismissOverlays(page)
  const createdResponse = page.waitForResponse(response =>
    response.url() === `${apiBase}/open/forms` && response.request().method() === 'POST',
  )
  await page.getByTestId('save-form-button').click()
  const created = await createdResponse
  expect(created.ok(), await created.text()).toBe(true)
  expect(created.request().postDataJSON().template_source).toMatchObject({ contract: 'template-origin-v1', slug })
  const form = (await created.json()).form
  expect(form.properties.map(field => field.id)).toEqual(expectedIds)
  expect(form.layout_rtl).toBe(true)
  expect(form.visibility).toBe('public')
  expect(form.submitted_text).toContain('אין בכך אישור')

  await test.info().attach('owned-synthetic-service-form', {
    body: JSON.stringify({ id: form.id, slug: form.slug, fieldIds: expectedIds }),
    contentType: 'application/json',
  })

  const login = await request.post(`${apiBase}/login`, {
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
  })
  expect(login.ok()).toBe(true)
  const headers = { Authorization: `Bearer ${(await login.json()).token}`, Accept: 'application/json' }
  const incomplete = await request.post(`${apiBase}/forms/${form.slug}/answer`, { data: {} })
  expect(incomplete.status()).toBe(422)
  const publicContext = await browser.newContext({ viewport: { width: 390, height: 844 } })
  publicContext.setDefaultTimeout(20_000)
  const respondent = await publicContext.newPage()
  const expectedRecords: Record<string, string>[] = []
  try {
    for (const corrective of [false, true]) {
      await respondent.goto(`${baseURL}/forms/${form.slug}`)
      await expect(respondent.locator('#equipment-service-work')).toBeVisible({ timeout: 60_000 })
      await dismissOverlays(respondent)
      expect(await respondent.locator('html').getAttribute('dir')).toBe('rtl')
      expect(await respondent.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
      expectedRecords.push(await fillVisit(respondent, corrective))
      const submission = respondent.waitForResponse(response =>
        response.url().includes(`/forms/${form.slug}/answer`) && response.request().method() === 'POST',
      )
      await respondent.getByRole('button', { name: 'שמירת דיווח הטיפול', exact: true }).click()
      const submitted = await submission
      expect(submitted.ok(), await submitted.text()).toBe(true)
      await expect(respondent.getByText('דיווח הטיפול התקבל.', { exact: false })).toBeVisible()
      await expect(respondent.getByText('אין בכך אישור שהתקלה נפתרה', { exact: false })).toBeVisible()
    }
    const saved = await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })
    expect(saved.ok()).toBe(true)
    expect((await saved.json()).properties.map(field => field.id)).toEqual(expectedIds)
    const exported = await request.post(`${apiBase}/open/forms/${form.id}/submissions/export`, {
      headers, data: { format: 'json', columns: Object.fromEntries(expectedIds.map(id => [id, true])) },
    })
    expect(exported.ok(), await exported.text()).toBe(true)
    const records = (await exported.json()).submissions
    expect(records).toHaveLength(2)
    expect(new Set(records.map(record => record.id)).size).toBe(2)
    for (const expected of expectedRecords) expect(records).toContainEqual(expect.objectContaining(expected))
    expect(new Set(records.map(record => record['equipment-service-date'])).size).toBe(2)
    expect(records.find(record => record['equipment-service-reference'] === 'DEMO-301')['equipment-service-type']).toBe('טיפול מונע מתוכנן')
    expect(records.find(record => record['equipment-service-reference'].startsWith('DEMO-309'))['equipment-service-type']).toBe('טיפול בעקבות תקלה')
    await test.info().attach('service-journey-evidence', {
      body: JSON.stringify({ template: slug, formId: form.id, records: records.length, independentDates: true, mobileWidth: 390 }),
      contentType: 'application/json',
    })
  }
  finally {
    await publicContext.close()
    const owned = await request.get(`${apiBase}/open/forms/${form.slug}`, { headers })
    expect(owned.ok()).toBe(true)
    expect(await owned.json()).toMatchObject({ id: form.id, slug: form.slug, workspace_id: form.workspace_id })
    expect((await request.delete(`${apiBase}/open/forms/${form.id}`, { headers })).ok()).toBe(true)
  }
})

test('discovers the service log from gallery, supported hubs and sitemap', async ({ page, request, baseURL }) => {
  expect(['127.0.0.1', 'localhost']).toContain(new URL(baseURL!).hostname)
  await page.goto('/templates?search=יומן%20טיפולים')
  await expect(page.locator(`a[href="/templates/${slug}"]`).first()).toBeVisible({ timeout: 60_000 })
  for (const hub of ['types/maintenance_forms', 'types/tracking_forms', 'industries/manufacturing_forms', 'industries/services_forms']) {
    await page.goto(`/templates/${hub}`)
    await expect(page.locator(`a[href="/templates/${slug}"]`).first()).toBeVisible({ timeout: 60_000 })
  }
  const sitemap = await request.get('/sitemap.xml')
  expect(sitemap.ok()).toBe(true)
  const entry = (await sitemap.text()).match(new RegExp(`<url>\\s*<loc>${baseURL}/templates/${slug}</loc>([\\s\\S]*?)</url>`))
  expect(entry).not.toBeNull()
  expect(entry![1]).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}T/)
})
