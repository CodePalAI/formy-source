import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import he from '../../i18n/lang/he.json' with { type: 'json' }

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || 'http://127.0.0.1:8089'

test.setTimeout(120_000)

test.beforeEach(async ({ context, request, baseURL }) => {
  expect(baseURL).toBeTruthy()
  expect(['127.0.0.1', 'localhost']).toContain(new URL(baseURL!).hostname)
  expect(['127.0.0.1', 'localhost']).toContain(new URL(API_BASE_URL).hostname)

  const response = await request.post(`${API_BASE_URL}/login`, {
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
    headers: { Accept: 'application/json' },
  })
  expect(response.ok()).toBeTruthy()
  const { token } = await response.json()
  await context.addCookies([{ name: 'opnform_token', value: token, url: baseURL! }])
})

async function dismissCookieBanner(page: Page) {
  const accept = page.getByRole('button', { name: 'אישור הכול', exact: true })
  if (await accept.isVisible()) await accept.click()
}

async function findSeededSubmissionsPath(page: Page) {
  await page.goto('/home')
  await dismissCookieBanner(page)
  const search = page.getByRole('textbox', { name: he.dashboard.forms.search_placeholder, exact: true })
  await expect(search).toBeVisible()
  await search.fill('Product feedback')
  const responsesLink = page.getByRole('link', {
    name: he.dashboard.form_card.open_responses.replace('{title}', 'Product feedback'), exact: true,
  })
  await expect(responsesLink).toBeVisible()
  const href = await responsesLink.getAttribute('href')
  if (!href?.match(/^\/forms\/[^/]+\/show\/submissions$/)) {
    throw new Error('The seeded form did not expose a submissions link')
  }
  return href
}

async function interceptListOutage(page: Page, pathname: RegExp) {
  let failing = true
  await page.route(
    url => url.origin === new URL(API_BASE_URL).origin && pathname.test(url.pathname),
    route => failing && route.request().method() === 'GET'
      ? route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Temporary service outage' }),
      })
      : route.continue(),
  )
  return () => { failing = false }
}

test('personal templates remain reachable on direct navigation and reload', async ({ page }) => {
  const response = await page.goto('/templates/my-templates')

  await expect(page.getByRole('heading', { name: 'תבניות הטפסים שלי', exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/templates\/my-templates$/)
  expect(response?.headers()['cache-control']).toContain('no-store')

  await page.reload()
  await expect(page.getByRole('heading', { name: 'תבניות הטפסים שלי', exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/templates\/my-templates$/)
})

test('owned private template previews survive direct navigation and guest visits', async ({ page, context, request, browser, baseURL }) => {
  const token = (await context.cookies()).find(cookie => cookie.name === 'opnform_token')?.value
  if (!token) throw new Error('The seeded test account is not authenticated')
  const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` }
  const run = Date.now()
  const name = `Private template ${run}`
  const slug = `private-template-regression-${run}`
  let createdTemplate: { id: number; creator_id: number; slug: string; name: string } | null = null
  let guestContext: BrowserContext | null = null
  let releaseLoading: () => void
  const loadingGate = new Promise<void>(resolve => { releaseLoading = resolve })
  let markRequestSeen: () => void
  const requestSeen = new Promise<void>(resolve => { markRequestSeen = resolve })
  let holdLoading = true
  let failing = true

  try {
    const sourcePath = await findSeededSubmissionsPath(page)
    const sourceSlug = sourcePath.split('/')[2]
    const sourceResponse = await request.get(`${API_BASE_URL}/open/forms/${sourceSlug}`, { headers })
    expect(sourceResponse.ok()).toBe(true)
    const source = await sourceResponse.json()
    expect(source.title).toBe('Product feedback')
    const response = await request.post(`${API_BASE_URL}/templates`, {
      headers,
      data: {
        form: source,
        publicly_listed: false,
        name,
        slug,
        short_description: 'Owned private template regression',
        description: '<p>Private template preview.</p>',
        image_url: `${baseURL}/icon-192.png`,
        questions: [],
      },
    })
    expect(response.ok()).toBe(true)
    const { data: template } = await response.json()
    expect(Number.isInteger(template.id) && template.id > 0).toBe(true)
    expect(template.name).toBe(name)
    expect(template.slug).toBe(slug)
    expect(template.publicly_listed).toBe(false)
    createdTemplate = template

    await page.route(
      url => url.origin === new URL(API_BASE_URL).origin && url.pathname === `/templates/${slug}`,
      async route => {
        markRequestSeen()
        if (holdLoading) await loadingGate
        if (failing) {
          await route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({ message: 'Temporary template outage' }),
          })
        } else {
          await route.continue()
        }
      },
    )
    await page.goto('/templates/my-templates')
    const card = page.getByTestId(`my-template-card-${slug}`)
    await expect(card).toBeVisible()
    await card.getByRole('link', { name, exact: true }).click()
    await expect(page).toHaveURL(new URL(`/templates/${slug}`, baseURL!).href)
    await requestSeen
    try {
      await expect(page.getByRole('heading', { level: 1, name: he.templates_page.not_found_title, exact: true })).toBeHidden()
      await expect(page.getByTestId('template-detail-loading')).toBeVisible()
    } finally {
      holdLoading = false
      releaseLoading!()
    }
    const error = page.getByTestId('template-detail-error')
    await expect(error).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('heading', { level: 1, name: he.templates_page.not_found_title, exact: true })).toBeHidden()
    failing = false
    await error.getByRole('button', { name: he.common.retry, exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible()

    const preview = await page.goto(`/templates/${slug}`)
    expect(preview?.status()).toBe(200)
    expect(preview?.headers()['cache-control']).toContain('no-store')
    await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: he.templates_page.edit_template, exact: true })).toBeVisible()

    guestContext = await browser.newContext()
    const guest = await guestContext.newPage()
    const guestResponse = await guest.goto(new URL(`/templates/${slug}`, baseURL!).href)
    expect(guestResponse?.status()).toBe(404)
    await expect(guest.getByRole('heading', { level: 1, name: he.templates_page.not_found_title, exact: true })).toBeVisible()
    await expect(guest.getByRole('heading', { level: 1, name, exact: true })).toBeHidden()

    const reloaded = await page.reload()
    expect(reloaded?.status()).toBe(200)
    await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible()
  } finally {
    releaseLoading!()
    await guestContext?.close()
    await page.close()
    if (createdTemplate) {
      const lookup = await request.get(`${API_BASE_URL}/templates/${slug}`, { headers })
      expect(lookup.ok()).toBe(true)
      expect(await lookup.json()).toMatchObject({
        id: createdTemplate.id, creator_id: createdTemplate.creator_id, slug, name,
      })
      const deleted = await request.delete(`${API_BASE_URL}/templates/${createdTemplate.id}`, { headers })
      expect(deleted.ok()).toBe(true)
      const absent = await request.get(`${API_BASE_URL}/templates/${slug}`, { headers })
      expect(absent.status()).toBe(404)
    }
  }
})

test('mobile Hebrew settings arrows reach both ends of the tabs', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/home?user-settings=account')
  await expect(page.getByRole('dialog')).toBeVisible()
  await dismissCookieBanner(page)

  const nav = page.locator('[role="dialog"] nav ul').first()
  const forward = page.getByRole('button', { name: 'גלילה לסוף ניווט ההגדרות', exact: true })
  const back = page.getByRole('button', { name: 'גלילה לתחילת ניווט ההגדרות', exact: true })

  await expect(forward).toBeVisible()
  await forward.click()
  await expect.poll(() => nav.evaluate(el => el.scrollLeft)).toBeLessThan(-100)
  await expect.poll(() => nav.evaluate(el => el.scrollWidth - el.clientWidth + el.scrollLeft)).toBeLessThanOrEqual(1)
  await expect(back).toBeVisible()
  await expect(forward).toBeHidden()

  await back.click()
  await expect.poll(() => nav.evaluate(el => Math.abs(el.scrollLeft))).toBeLessThanOrEqual(1)
  await expect(forward).toBeVisible()
  await expect(back).toBeHidden()
})

test('dashboard list failures show a retry action instead of an empty workspace', async ({ page }) => {
  const recover = await interceptListOutage(page, /^\/open\/workspaces\/\d+\/forms$/)
  await page.goto('/home')
  await dismissCookieBanner(page)

  const error = page.getByTestId('dashboard-load-error')
  await expect(error).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('dashboard-empty-state')).toBeHidden()
  await expect(page.getByTestId('dashboard-no-results')).toBeHidden()
  await expect(page.getByRole('textbox', { name: 'חיפוש בטפסים שלי', exact: true })).toBeVisible()

  recover()
  await error.getByRole('button', { name: 'ניסיון נוסף', exact: true }).click()
  await expect(error).toBeHidden()
  await expect(page.getByTestId('dashboard-form-grid')).toBeVisible()
})

test('workspace creation dialog has an accessible title', async ({ page }) => {
  await page.goto('/home')
  await page.waitForLoadState('networkidle')
  await dismissCookieBanner(page)
  await page.getByRole('button', { name: 'החלפת סביבת עבודה', exact: true }).click()
  await page.getByTestId('workspace-create-btn').click()

  const dialog = page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: 'יצירת סביבת עבודה', exact: true }),
  })
  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAccessibleName('יצירת סביבת עבודה', { timeout: 5_000 })
  await expect(dialog.getByRole('textbox', { name: 'שם סביבת העבודה', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'ביטול', exact: true }).click()
  await expect(dialog).toBeHidden()
})

test('first publication and corrected submissions complete without stale warnings', async ({ page, context, request, browser }) => {
  const token = (await context.cookies()).find(cookie => cookie.name === 'opnform_token')?.value
  if (!token) throw new Error('The seeded test account is not authenticated')
  const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` }
  const title = `Publication regression ${Date.now()}`
  let createdForm: { id: number; slug: string; title: string } | null = null
  let publicContext: BrowserContext | null = null
  const prompts: string[] = []
  page.on('dialog', async dialog => {
    prompts.push(dialog.message())
    await dialog.dismiss()
  })

  try {
    await page.goto('/forms/create')
    await page.waitForLoadState('networkidle')
    await dismissCookieBanner(page)
    await page.getByTestId('create-method-contact').click()
    const titleInput = page.locator('#form-editor-title')
    await expect(titleInput).toBeVisible({ timeout: 30_000 })
    const creation = page.waitForResponse(response =>
      response.request().method() === 'POST'
      && new URL(response.url()).origin === new URL(API_BASE_URL).origin
      && new URL(response.url()).pathname === '/open/forms',
    )
    await titleInput.fill(title)
    await page.getByTestId('save-form-button').click()
    const response = await creation
    expect(response.ok()).toBeTruthy()
    const { form } = await response.json()
    expect(Number.isInteger(form.id) && form.id > 0).toBe(true)
    expect(form.slug).toMatch(/^[a-zA-Z0-9_-]+$/)
    expect(form.title).toBe(title)
    createdForm = { id: form.id, slug: form.slug, title }
    expect(form.visibility).toBe('public')

    const sharingPath = `/forms/${form.slug}/show/share`
    await expect.poll(() => prompts.length > 0 || new URL(page.url()).pathname === sharingPath, {
      timeout: 30_000,
    }).toBe(true)
    expect(prompts).toEqual([])
    await expect(page).toHaveURL(new URL(sharingPath, page.url()).href)

    publicContext = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const respondent = await publicContext.newPage()
    await respondent.goto(new URL(`/forms/${form.slug}`, page.url()).href)
    await dismissCookieBanner(respondent)
    const publicForm = respondent.locator('#public-form')
    const submit = publicForm.getByRole('button', {
      name: form.submit_button_text || he.forms.buttons.submit,
      exact: true,
    })
    const answerResponse = () => respondent.waitForResponse(response =>
      response.request().method() === 'POST'
      && new URL(response.url()).origin === new URL(API_BASE_URL).origin
      && new URL(response.url()).pathname === `/forms/${form.slug}/answer`,
    )
    const refused = answerResponse()
    await submit.click()
    expect((await refused).status()).toBe(422)
    const validationNotification = respondent.getByText(he.forms.validation_error, { exact: true })
    await expect(validationNotification).toBeVisible()

    for (const field of form.properties) {
      if (!['text', 'email'].includes(field.type)) continue
      const value = field.type === 'email'
        ? `publication-${form.id}@example.test`
        : field.multi_lines ? 'הודעת בדיקה' : 'אור בדיקה'
      await publicForm.getByTestId(`open-form-field-${field.id}`)
        .locator('input:visible, textarea:visible').fill(value)
    }
    await expect(validationNotification).toBeVisible()
    const accepted = answerResponse()
    await submit.click()
    expect((await accepted).ok()).toBeTruthy()
    await expect(respondent.getByText(form.submitted_text, { exact: true })).toBeVisible()
    await expect(validationNotification).toBeHidden({ timeout: 2_000 })
  } finally {
    await publicContext?.close()
    await page.close()
    if (createdForm) {
      const lookup = await request.get(`${API_BASE_URL}/open/forms/${createdForm.slug}`, { headers })
      expect(lookup.ok()).toBeTruthy()
      const payload = await lookup.json()
      const current = payload.form ?? payload
      expect(current.id).toBe(createdForm.id)
      expect(current.title).toBe(createdForm.title)
      expect((await request.delete(`${API_BASE_URL}/open/forms/${createdForm.id}`, { headers })).ok()).toBeTruthy()
      expect((await request.delete(`${API_BASE_URL}/open/forms/${createdForm.slug}/force`, { headers })).ok()).toBeTruthy()
    }
  }
})

test('contact list failures do not announce that the address book is empty', async ({ page }) => {
  const recover = await interceptListOutage(page, /^\/open\/workspaces\/\d+\/contacts$/)
  await page.goto('/contacts')
  await dismissCookieBanner(page)

  const error = page.getByTestId('contacts-load-error')
  await expect(error).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('heading', { name: 'עוד אין אנשי קשר', exact: true })).toBeHidden()
  await expect(page.getByRole('status')).not.toContainText('נמצאו 0')

  recover()
  await error.getByRole('button', { name: 'ניסיון נוסף', exact: true }).click()
  await expect(error).toBeHidden()
  await expect(page.locator('[data-testid="contacts-list"], [data-tour="contacts-empty"]').first()).toBeVisible()
})

test('trash failures offer retry rather than an empty-trash message', async ({ page }) => {
  const recover = await interceptListOutage(page, /^\/open\/workspaces\/\d+\/forms\/trashed$/)
  await page.goto('/trash')
  await dismissCookieBanner(page)

  const error = page.getByTestId('trash-load-error')
  await expect(error).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('trash-empty-state')).toBeHidden()
  await expect(page.getByTestId('trash-empty')).toBeHidden()
  recover()
  await error.getByRole('button', { name: he.common.retry, exact: true }).click()
  await expect(error).toBeHidden()
  await expect(page.locator('[data-testid="trash-list"], [data-testid="trash-empty-state"]').first()).toBeVisible()
})

test('trash search, selection and confirmations preserve their meaning', async ({ page }) => {
  const rows = [
    { id: -101, slug: 'quality-trash-original', title: 'Quality original' },
    { id: -102, slug: 'quality-trash-copy-one', title: 'Quality copy one' },
    { id: -103, slug: 'quality-trash-copy-two', title: 'Quality copy two' },
  ].map(form => ({ ...form, deleted_at: '2026-09-05T00:00:00Z', views_count: 0, submissions_count: 0 }))
  const mutations: string[] = []
  const apiOrigin = new URL(API_BASE_URL).origin
  const trashPath = /^\/open\/workspaces\/\d+\/forms\/trashed$/

  await page.route(
    url => url.origin === apiOrigin
      && (url.pathname.startsWith('/open/forms') || /^\/open\/workspaces\/\d+\/forms\/trashed(?:\/|$)/.test(url.pathname)),
    route => {
      const url = new URL(route.request().url())
      if (route.request().method() !== 'GET') {
        mutations.push(`${route.request().method()} ${url.pathname}`)
        return route.abort()
      }
      if (!trashPath.test(url.pathname)) return route.continue()
      const search = (url.searchParams.get('search') || '').toLowerCase()
      const matches = rows.filter(form => form.title.toLowerCase().includes(search))
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: matches, meta: { current_page: 1, last_page: 1, total: matches.length } }),
      })
    },
  )

  await page.goto('/trash')
  await dismissCookieBanner(page)
  const original = page.getByTestId('trashed-card-quality-trash-original')
  await expect(original).toBeVisible()
  await original.getByRole('checkbox').check()
  await expect(page.getByRole('checkbox', { name: he.dashboard.trash.select_all, exact: true })).toHaveAttribute('aria-checked', 'mixed')

  await page.getByTestId('trash-delete-selected').click()
  const selectedDialog = page.getByRole('dialog', { name: he.dashboard.trash.confirm_bulk_delete_title, exact: true })
  await expect(selectedDialog).toBeVisible()
  await selectedDialog.getByTestId('trash-bulk-cancel').click()
  await expect(selectedDialog).toBeHidden()
  await page.getByTestId('trash-clear-selection').click()

  const search = page.getByPlaceholder(he.dashboard.trash.search_placeholder, { exact: true })
  await search.fill('copy')
  await expect(page.locator('[data-testid^="trashed-card-"]')).toHaveCount(2)
  await expect(search).toBeFocused()
  await page.getByTestId('trash-empty').click()
  const emptyDialog = page.getByRole('dialog', { name: he.dashboard.trash.confirm_empty_title, exact: true })
  await expect(emptyDialog.getByText(he.dashboard.trash.confirm_empty_filtered_body, { exact: true })).toBeVisible()
  await emptyDialog.getByTestId('trash-bulk-cancel').click()
  await expect(emptyDialog).toBeHidden()

  await page.getByTestId('trash-restore-all').click()
  const restoreDialog = page.getByRole('dialog', { name: he.dashboard.trash.confirm_restore_all_title, exact: true })
  await expect(restoreDialog.getByText(he.dashboard.trash.confirm_restore_all_filtered_body, { exact: true })).toBeVisible()
  await restoreDialog.getByTestId('trash-bulk-cancel').click()
  await expect(restoreDialog).toBeHidden()

  await search.fill('no matching deleted forms')
  await expect(page.getByTestId('trash-no-results')).toBeVisible()
  await expect(search).toBeVisible()
  await expect(search).toBeFocused()
  await search.fill('')
  await expect(original).toBeVisible()
  await original.getByTestId('trashed-force-delete-btn').click()
  const singleDialog = page.getByRole('dialog', { name: he.dashboard.trash.confirm_title, exact: true })
  await expect(singleDialog).toBeVisible()
  await singleDialog.getByTestId('trash-confirm-cancel').click()
  await expect(singleDialog).toBeHidden()
  expect(mutations).toEqual([])
})

for (const width of [1440, 390]) {
  test(`response selection, dialogs and deletion confirmations stay correct at ${width}px`, async ({ page, context, request }) => {
    await page.setViewportSize({ width, height: 900 })
    const href = await findSeededSubmissionsPath(page)
    const slug = href.split('/')[2]
    const token = (await context.cookies()).find(cookie => cookie.name === 'opnform_token')?.value
    if (!token) throw new Error('The seeded test account is not authenticated')
    const lookup = await request.get(`${API_BASE_URL}/open/forms/${slug}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    })
    expect(lookup.ok()).toBeTruthy()
    const payload = await lookup.json()
    const form = payload.form ?? payload
    const field = form.properties.find((property: { type: string; multi_lines?: boolean }) =>
      property.type === 'text' && !property.multi_lines,
    )
    if (!field) throw new Error('The seeded feedback form needs a text field for these fixtures')
    const first = { id: -9101, created_at: '2026-09-01 09:00:00', [field.id]: 'Selection original' }
    const second = { id: -9102, created_at: '2026-09-01 08:00:00', [field.id]: 'Selection other' }
    const incoming = { id: -9103, created_at: '2026-09-01 10:00:00', [field.id]: 'Selection incoming' }
    let rows = [first, second]
    const allowedIds = [first.id, second.id, incoming.id]
    const deletions: number[][] = []
    let editAttempts = 0
    const blocked: string[] = []
    const listPath = `/open/forms/${form.id}/submissions`

    await page.route(url => url.origin === new URL(API_BASE_URL).origin && url.pathname.startsWith('/open/forms/'), async route => {
      const pathname = new URL(route.request().url()).pathname
      const method = route.request().method()
      if (method === 'GET' && pathname === `/open/forms/${slug}`) {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ ...form, editable_submissions: true }),
        })
      } else if (method === 'GET' && pathname === listPath) {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            data: rows.map(data => ({ data })),
            meta: { current_page: 1, last_page: 1, per_page: 100, total: rows.length },
          }),
        })
      } else if (method === 'PUT' && pathname === `${listPath}/${first.id}`) {
        editAttempts += 1
        if (editAttempts === 1) {
          await route.fulfill({
            status: 422,
            contentType: 'application/json',
            body: JSON.stringify({ errors: { [field.id]: ['יש למלא את השדה.'] } }),
          })
        } else {
          await route.fulfill({
            contentType: 'application/json',
            body: JSON.stringify({ type: 'success', message: 'Synthetic response updated', data: { data: first } }),
          })
        }
      } else if (method === 'POST' && pathname === `${listPath}/multi`) {
        const ids: unknown = route.request().postDataJSON()?.submissionIds
        if (!Array.isArray(ids) || !ids.every(id => allowedIds.includes(id))) {
          blocked.push(`${method} ${pathname}`)
          await route.abort('blockedbyclient')
          return
        }
        deletions.push(ids)
        rows = rows.filter(row => !ids.includes(row.id))
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ type: 'success', message: 'Synthetic responses deleted' }),
        })
      } else if (method === 'GET') {
        await route.continue()
      } else {
        blocked.push(`${method} ${pathname}`)
        await route.abort('blockedbyclient')
      }
    })

    await page.goto(href)
    if (width >= 768) await page.getByTestId('submissions-view-table').click()
    const row = (name: string) => (width < 768
      ? page.getByTestId('submission-card')
      : page.getByRole('table').getByRole('row'))
      .filter({ has: page.getByText(name, { exact: true }) })
    const checkbox = (name: string) => row(name).getByRole('checkbox', {
      name: he.forms.submissions.actions.select_row, exact: true,
    })

    await row('Selection original').getByTestId('submission-view-button').click()
    const viewer = page.getByRole('dialog', { name: he.forms.submissions.view_title, exact: true })
    await expect(viewer).toBeVisible()
    const viewedAnswers = viewer.getByTestId('submission-answers')
    await expect(viewedAnswers.getByText('Selection original', { exact: true })).toBeVisible()
    await expect(viewedAnswers.locator('input, textarea, [contenteditable="true"]')).toHaveCount(0)
    await viewer.getByRole('button', { name: he.forms.buttons.next, exact: true }).click()
    await expect(viewedAnswers.getByText('Selection other', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(viewer).toBeHidden()

    await row('Selection original').getByTestId('submission-more-button').click()
    await page.getByRole('menuitem', { name: he.forms.submissions.actions.edit, exact: true }).click()
    const editor = page.getByRole('dialog', { name: he.forms.edit_submission_modal.title, exact: true })
    await expect(editor).toBeVisible()
    await expect(editor.getByRole('button', { name: he.forms.edit_submission_modal.copy_link, exact: true })).toBeVisible()
    const editedInput = editor.getByTestId(`open-form-field-${field.id}`).locator('input')
    await expect(editedInput).toHaveValue('Selection original')
    await editedInput.fill('')
    await editor.getByRole('button', { name: he.forms.edit_submission_modal.submit, exact: true }).click()
    await expect(editedInput).toHaveAttribute('aria-invalid', 'true')
    const validation = page.getByText(he.forms.validation_error, { exact: true })
    await expect(validation).toBeVisible()
    await editedInput.fill('Selection original')
    await editor.getByRole('button', { name: he.forms.edit_submission_modal.submit, exact: true }).click()
    await expect(editor).toBeHidden()
    await expect(validation).toBeHidden({ timeout: 2_000 })
    expect(editAttempts).toBe(2)

    const original = checkbox('Selection original')
    await original.check()
    rows = [incoming, ...rows]
    await page.getByRole('button', { name: he.forms.submissions.refresh, exact: true }).click()
    const newRow = checkbox('Selection incoming')
    await expect(newRow).toBeVisible()
    await expect(original).toBeChecked()
    await expect(newRow).not.toBeChecked()

    await page.getByTestId('submissions-selection-bar').getByRole('button', {
      name: he.forms.submissions.delete_selected.split('|')[0].trim(), exact: true,
    }).click()
    await expect(page.getByText(he.forms.submissions.delete_selected_confirm.split('|')[0].trim(), {
      exact: true,
    })).toBeVisible()
    await original.uncheck()
    await newRow.check()
    await page.getByRole('button', { name: he.common.yes, exact: true }).click()
    await expect.poll(() => deletions.length).toBe(1)
    expect(deletions).toEqual([[first.id]])
    await expect(row('Selection original')).toBeHidden()
    await expect(page.getByTestId('submissions-count')).toHaveText('2 תגובות')
    expect(blocked).toEqual([])
  })
}

test('submission search survives a failed request and retry', async ({ page }) => {
  await page.goto(await findSeededSubmissionsPath(page))
  await expect(page.getByTestId('submissions-count')).toBeVisible()

  const recover = await interceptListOutage(page, /^\/open\/forms\/\d+\/submissions$/)
  await page.getByPlaceholder('חיפוש...', { exact: true }).fill('Alice')
  const error = page.getByTestId('submissions-load-error')
  await expect(error).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('אין עדיין תגובות', { exact: true })).toBeHidden()

  recover()
  await error.getByRole('button', { name: 'ניסיון נוסף', exact: true }).click()
  await expect(error).toBeHidden()
  await expect(page.getByPlaceholder('חיפוש...', { exact: true })).toHaveValue('Alice')
  await expect(page.getByTestId('submissions-count')).toHaveText('תוצאה מסוננת אחת')
  await page.getByRole('checkbox', { name: he.forms.submissions.actions.select_row, exact: true }).check()
  const selection = page.getByTestId('submissions-selection-bar')
  await expect(selection).toContainText('נבחרה תגובה אחת')
  await selection.getByRole('button', { name: he.forms.submissions.clear_selection, exact: true }).click()
  await expect(selection).toBeHidden()
})

test('response summaries do not report empty results while loading or after a request failure', async ({ page }, testInfo) => {
  const submissionsPath = await findSeededSubmissionsPath(page)
  let releaseLoading!: () => void
  const loadingGate = new Promise<void>(resolve => { releaseLoading = resolve })
  let markRequestSeen!: () => void
  const requestSeen = new Promise<void>(resolve => { markRequestSeen = resolve })
  let holdLoading = true
  let failing = true
  await page.route(
    url => url.origin === new URL(API_BASE_URL).origin && /^\/open\/workspaces\/\d+\/form-summary\/\d+$/.test(url.pathname),
    async route => {
      markRequestSeen()
      if (holdLoading) await loadingGate
      if (failing) {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Temporary summary outage' }),
        })
      } else {
        await route.continue()
      }
    },
  )
  await page.goto(submissionsPath.replace(/submissions$/, 'summary'))
  await requestSeen
  try {
    await expect(page.getByRole('heading', { name: he.forms.stats.summary.title, exact: true })).toBeVisible()
    await expect(page.getByText(/^מוצגים נתונים עבור/)).toHaveCount(0)
  } finally {
    holdLoading = false
    releaseLoading()
  }
  await expect(page.getByText(he.forms.stats.summary.load_error_title, { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/^מוצגים נתונים עבור/)).toHaveCount(0)
  await expect(page.getByText(he.forms.stats.summary.empty_description, { exact: true })).toBeHidden()
  failing = false
  await dismissCookieBanner(page)
  await page.getByRole('button', { name: he.forms.submissions.refresh, exact: true }).click()
  await expect(page.getByText('Alice Martin', { exact: true })).toBeVisible()
  const englishAnswer = page.getByText('The editor is quick and easy to use.', { exact: true })
  await expect(englishAnswer).toBeVisible()
  expect(await englishAnswer.evaluate(element => getComputedStyle(element).direction)).toBe('ltr')
  await expect(page.getByText(he.forms.stats.summary.load_error_title, { exact: true })).toBeHidden()
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(page.getByText(/^עם מענה: /).first()).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.screenshot({ path: testInfo.outputPath(`summary-recovered-${width}px.png`), fullPage: true })
  }
})

for (const timezoneId of ['Asia/Jerusalem', 'America/New_York']) {
  test.describe(`response timestamps in ${timezoneId}`, () => {
    test.use({ timezoneId })

    test('show the stored instant in mobile cards and the desktop viewer', async ({ page, context, request }) => {
      const href = await findSeededSubmissionsPath(page)
      const slug = href.split('/')[2]
      const token = (await context.cookies()).find(cookie => cookie.name === 'opnform_token')?.value
      if (!token) throw new Error('The seeded test account is not authenticated')
      const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` }
      const formResponse = await request.get(`${API_BASE_URL}/open/forms/${slug}`, { headers })
      expect(formResponse.ok()).toBe(true)
      const form = await formResponse.json()
      const submissionsResponse = await request.get(`${API_BASE_URL}/open/forms/${form.id}/submissions`, { headers })
      expect(submissionsResponse.ok()).toBe(true)
      const submission = (await submissionsResponse.json()).data[0].data
      const nameField = form.properties.find(field => field.type === 'text')
      expect(nameField).toBeTruthy()
      const name = submission[nameField.id]
      expect(typeof name).toBe('string')

      // The database stores UTC. Legacy responses omitted the offset, so using
      // their unqualified string as the expected date would repeat the bug.
      const rawTimestamp = submission.created_at.replace(' ', 'T')
      const utcTimestamp = /(Z|[+-]\d{2}:\d{2})$/.test(rawTimestamp) ? rawTimestamp : `${rawTimestamp}Z`
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(href)
      const expected = await page.evaluate(value =>
        new Date(value).toLocaleString('he-IL', { dateStyle: 'medium', timeStyle: 'short' }),
      utcTimestamp)
      const card = page.getByTestId('submission-card').filter({
        has: page.getByText(name, { exact: true }),
      })
      await expect(card).toBeVisible()
      await dismissCookieBanner(page)
      await card.scrollIntoViewIfNeeded()
      await expect(card.getByText(expected, { exact: true })).toBeVisible()

      await page.setViewportSize({ width: 1440, height: 1000 })
      await page.getByTestId('submissions-view-table').click()
      const row = page.getByRole('table').getByRole('row').filter({
        has: page.getByText(name, { exact: true }),
      })
      await row.getByTestId('submission-view-button').click()
      const viewer = page.getByRole('dialog', { name: he.forms.submissions.view_title, exact: true })
      await expect(viewer.getByText(expected, { exact: true })).toBeVisible()
      expect(submission.created_at).toMatch(/T\d{2}:\d{2}:\d{2}\.\d{6}Z$/)
    })
  })
}

for (const mode of [
  'next-file', 'empty-next', 'failed-read',
  'keyboard-remove-enter', 'keyboard-remove-space', 'keyboard-camera-enter', 'keyboard-camera-space',
]) {
  test(`attachment previews preserve response ownership and recover from ${mode}`, async ({ page, context, request, baseURL }) => {
    const token = (await context.cookies()).find(cookie => cookie.name === 'opnform_token')?.value
    if (!token) throw new Error('The seeded test account is not authenticated')
    const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` }
    const sourceResponse = await request.get(`${API_BASE_URL}/open/forms/1`, { headers })
    expect(sourceResponse.ok()).toBe(true)
    const source = await sourceResponse.json()
    expect(source.title).toBe('Product feedback')
    const files = [
      { file_url: new URL('/__audit/first-preview.svg', baseURL!).href, file_name: 'קובץ-ראשון.svg' },
      { file_url: new URL('/__audit/second-preview.svg', baseURL!).href, file_name: 'קובץ-שני.svg' },
    ]
    const editing = mode.startsWith('keyboard-')
    const sourceForm = {
      ...source,
      properties: [
        { id: 'audit_label', name: 'זיהוי תגובה', type: 'text' },
        { id: 'audit_file', name: 'קובץ לבדיקה', type: 'files', multiple: true, camera_upload: true, disabled: !editing },
      ],
    }
    const rows = [
      { id: -9601, created_at: '2026-09-01T10:00:00.000000Z', audit_label: 'תגובה ראשונה', audit_file: editing ? files : [files[0]] },
      { id: -9602, created_at: '2026-09-01T09:00:00.000000Z', audit_label: 'תגובה שנייה', audit_file: mode === 'empty-next' ? [] : [files[1]] },
    ]
    const gate = uploadGate()
    const blockedWrites: string[] = []
    const pageErrors: string[] = []
    let held = false
    let failing = mode === 'failed-read'
    let pickerRequests = 0
    const svg = (color: string) =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="${color}"/></svg>`
    page.on('pageerror', error => pageErrors.push(error.message))
    page.on('filechooser', () => { pickerRequests++ })
    await page.addInitScript(() => {
      if (!navigator.mediaDevices) return
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        configurable: true,
        value: () => {
          const root = document.documentElement
          root.dataset.auditCameraRequests = String(Number(root.dataset.auditCameraRequests || '0') + 1)
          return Promise.reject(new DOMException('Camera access blocked by the local fixture.', 'NotAllowedError'))
        },
      })
    })
    await page.route(url => url.origin === new URL(API_BASE_URL).origin, async route => {
      const operation = route.request()
      const path = new URL(operation.url()).pathname
      if (operation.method() === 'GET' && path === `/open/forms/${source.slug}`) {
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify(sourceForm) })
      } else if (operation.method() === 'GET' && path === `/open/forms/${source.id}/submissions`) {
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            data: rows.map(data => ({ id: data.id, data })),
            meta: { current_page: 1, last_page: 1, per_page: 100, total: rows.length },
          }),
        })
      } else if (operation.method() === 'POST' && path === '/audit/events') {
        await route.fulfill({ status: 204, body: '' })
      } else if (['GET', 'HEAD', 'OPTIONS'].includes(operation.method())) {
        await route.continue()
      } else {
        blockedWrites.push(`${operation.method()} ${path}`)
        await route.abort('blockedbyclient')
      }
    })
    await page.route(files[0].file_url, async route => {
      if (failing) {
        await route.abort('failed')
        return
      }
      if (mode === 'next-file' || mode === 'empty-next') {
        held = true
        await gate.promise
      }
      await route.fulfill({ contentType: 'image/svg+xml', body: svg('#ef4444') })
      held = false
    })
    await page.route(files[1].file_url, route =>
      route.fulfill({ contentType: 'image/svg+xml', body: svg('#2563eb') }))

    try {
      await page.goto(`/forms/${source.slug}/show/submissions`)
      await page.waitForLoadState('networkidle')
      await dismissCookieBanner(page)
      await page.getByTestId('submissions-view-table').click()
      const openEditor = async (name: string) => {
        const row = page.getByRole('table').getByRole('row').filter({
          has: page.getByText(name, { exact: true }),
        })
        await row.getByTestId('submission-more-button').click()
        await page.getByRole('menuitem', { name: he.forms.submissions.actions.edit, exact: true }).click()
      }
      await openEditor('תגובה ראשונה')
      const viewer = page.getByRole('dialog', {
        name: he.forms.edit_submission_modal.title, exact: true,
      })
      const label = viewer.locator('input[name="audit_label"]')
      const field = viewer.locator('#audit_file')
      await expect(label).toHaveValue('תגובה ראשונה')
      if (editing) {
        const remove = (name: string) => viewer.getByRole('button', {
          name: he.forms.fileInput.removeNamedFile.replace('{name}', name), exact: true,
        })
        await expect(remove(files[0].file_name)).toBeVisible()
        await expect(remove(files[1].file_name)).toBeVisible()
        const control = mode.includes('-remove-') ? remove(files[0].file_name)
          : viewer.getByRole('button', { name: he.forms.fileInput.useCamera, exact: true })
        await control.focus()
        await page.keyboard.press(mode.endsWith('-enter') ? 'Enter' : 'Space')
        if (mode.includes('-remove-')) {
          await expect(remove(files[0].file_name)).toBeHidden()
          await expect(remove(files[1].file_name)).toBeVisible()
        } else {
          await expect(page.locator('html')).toHaveAttribute('data-audit-camera-requests', '1')
          await expect(viewer.getByText(he.forms.cameraUpload.allowCameraPermission, { exact: true })).toBeVisible()
        }
        expect(pickerRequests).toBe(0)
      } else if (mode === 'failed-read') {
        await expect(viewer.getByRole('alert')).toContainText(he.forms.fileInput.previewFailed)
        await expect(field.getByRole('status')).toBeHidden()
        await expect(viewer.getByText(files[0].file_name, { exact: true })).toBeVisible()
        failing = false
        await viewer.getByRole('button', { name: he.common.retry, exact: true }).click()
        await expect(viewer.getByRole('alert')).toBeHidden()
        await expect(viewer.locator('img[src^="blob:"]')).toHaveCount(1)
      } else {
        await expect.poll(() => held).toBe(true)
        await expect(field.getByRole('status')).toHaveText(he.forms.fileInput.loadingFiles)
        await page.keyboard.press('Escape')
        await expect(viewer).toBeHidden()
        await openEditor('תגובה שנייה')
        await expect(label).toHaveValue('תגובה שנייה')
        if (mode === 'next-file') await expect(viewer.getByText(files[1].file_name, { exact: true })).toBeVisible()
        await expect(field.getByRole('status')).toBeHidden()
        const completed = page.waitForResponse(response => response.url() === files[0].file_url)
        gate.release()
        await (await completed).finished()
        await expect.poll(() => held).toBe(false)
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        await expect(label).toHaveValue('תגובה שנייה')
        await expect(viewer.getByText(files[0].file_name, { exact: true })).toBeHidden()
        await expect(viewer.locator('img[src^="blob:"]')).toHaveCount(mode === 'next-file' ? 1 : 0)
      }
      if (!editing) {
        await expect(field).not.toHaveAttribute('role', 'button')
        await expect(field).not.toHaveAttribute('tabindex', '0')
        await expect(field.locator('input[type="file"]')).toBeDisabled()
        await expect(viewer.getByRole('button', { name: he.forms.fileInput.useCamera, exact: true })).toHaveCount(0)
        if (mode === 'empty-next') {
          await expect(field.getByText(he.forms.fileInput.noFiles, { exact: true })).toBeVisible()
          for (const prompt of he.forms.fileInput.chooseFiles.split('|').map(part => part.trim())) {
            await expect(field).not.toContainText(prompt)
          }
        }
      }
      expect(blockedWrites).toEqual([])
      expect(pageErrors).toEqual([])
    } finally {
      gate.release()
    }
  })
}

function uploadGate() {
  let release!: () => void
  const promise = new Promise<void>(resolve => { release = resolve })
  return { promise, release }
}

const ownedUploadForms = new Map<string, {
  id: number
  slug: string
  workspace_id: number
  title: string
  headers: Record<string, string>
}>()

test.afterEach(async ({ request }, testInfo) => {
  const owned = ownedUploadForms.get(testInfo.testId)
  if (!owned) return
  const { headers } = owned
  const lookup = await request.get(`${API_BASE_URL}/open/forms/${owned.slug}`, { headers })
  expect(lookup.ok()).toBe(true)
  expect(await lookup.json()).toMatchObject({
    id: owned.id, title: owned.title, workspace_id: owned.workspace_id,
  })
  expect((await request.delete(`${API_BASE_URL}/open/forms/${owned.id}`, { headers })).ok()).toBe(true)
  expect((await request.delete(`${API_BASE_URL}/open/forms/${owned.slug}/force`, { headers })).ok()).toBe(true)
  expect((await request.get(`${API_BASE_URL}/open/forms/${owned.slug}`, { headers })).status()).toBe(404)
  ownedUploadForms.delete(testInfo.testId)
})

for (const presentation of ['classic', 'focused']) {
  test(`${presentation} uploads wait for completion and keep every saved attachment`, async ({
    page, context, request, browser, baseURL,
  }, testInfo) => {
    const token = (await context.cookies()).find(cookie => cookie.name === 'opnform_token')?.value
    if (!token) throw new Error('The seeded test account is not authenticated')
    const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` }
    const run = randomUUID()
    const title = `Upload regression ${run}`
    const fieldId = randomUUID()
    const fieldName = 'מסמכים לבדיקה'
    const successText = 'המסמכים נשלחו בהצלחה'
    const initialGate = uploadGate()
    const mixedGate = uploadGate()
    const editGate = uploadGate()
    const pageErrors: string[] = []
    const prematureRequests: string[] = []
    const file = (name: string) => ({
      name, mimeType: 'text/plain', buffer: Buffer.from(`Owned upload regression ${run}: ${name}\n`),
    })
    const files = [file('מסמך-ראשון.txt'), file('מסמך-שני.txt')]
    let owned: { id: number; slug: string; workspace_id: number } | null = null
    let respondent: BrowserContext | null = null

    try {
      const flagsResponse = await request.get(`${API_BASE_URL}/content/feature-flags`)
      expect(flagsResponse.ok()).toBe(true)
      expect((await flagsResponse.json()).storage.local).toBe(true)
      const sourceResponse = await request.get(`${API_BASE_URL}/open/forms/1`, { headers })
      expect(sourceResponse.ok()).toBe(true)
      const source = await sourceResponse.json()
      expect(source.title).toBe('Product feedback')
      const created = await request.post(`${API_BASE_URL}/open/forms`, {
        headers,
        data: {
          title, workspace_id: source.workspace_id, visibility: 'public',
          language: 'he', presentation_style: presentation, layout_rtl: true,
          theme: 'default', width: 'centered', size: 'md', border_radius: 'small',
          color: '#2563eb', dark_mode: 'light', pdf_settings: { enabled: false },
          uppercase_labels: false, no_branding: false, transparent_background: false,
          submitted_text: successText, submit_button_text: 'שליחה',
          properties: [{
            id: fieldId, name: fieldName, type: 'files', required: true,
            multiple: true, allowed_file_types: 'txt', max_file_size: 1,
          }],
        },
      })
      expect(created.ok(), await created.text()).toBe(true)
      const createdForm = (await created.json()).form
      expect(createdForm.title).toBe(title)
      expect(createdForm.workspace_id).toBe(source.workspace_id)
      expect(Number.isInteger(createdForm.id) && createdForm.id > 0).toBe(true)
      owned = createdForm
      if (!owned) throw new Error('The upload fixture was not created')
      ownedUploadForms.set(testInfo.testId, { ...owned, title, headers })

      respondent = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } })
      const publicPage = await respondent.newPage()
      publicPage.setDefaultTimeout(20_000)
      page.setDefaultTimeout(20_000)
      publicPage.on('pageerror', error => pageErrors.push(error.message))
      page.on('pageerror', error => pageErrors.push(error.message))
      let uploadCount = 0
      let initialHeld = false
      const respondentUploadUrl = `${API_BASE_URL}/forms/${owned.slug}/upload-file`
      await publicPage.route(respondentUploadUrl, async route => {
        if (route.request().method() === 'POST') {
          uploadCount++
          if (uploadCount === 2) {
            initialHeld = true
            await initialGate.promise
            initialHeld = false
          } else if (presentation === 'classic' && uploadCount === 3) {
            await route.fulfill({
              status: 503, contentType: 'application/json',
              body: JSON.stringify({ message: 'Controlled upload failure' }),
            })
            return
          } else if (presentation === 'classic' && uploadCount === 4) {
            await mixedGate.promise
          }
        }
        await route.continue()
      })
      const answerPath = `/forms/${owned.slug}/answer`
      await publicPage.route(`${API_BASE_URL}${answerPath}`, async route => {
        if (initialHeld && route.request().method() === 'POST') {
          prematureRequests.push('answer')
          await route.fulfill({
            status: 422, contentType: 'application/json',
            body: JSON.stringify({ errors: { [fieldId]: ['ההעלאה עדיין לא הסתיימה.'] } }),
          })
          return
        }
        await route.continue()
      })
      await publicPage.goto(`/forms/${owned.slug}`)
      await publicPage.waitForLoadState('networkidle')
      await dismissCookieBanner(publicPage)
      const field = publicPage.getByRole('button', { name: new RegExp(`^${fieldName}`) })
      const input = field.locator('input[type="file"]')
      await expect(input).toHaveAttribute('multiple', '')
      const firstUploaded = publicPage.waitForResponse(response =>
        response.url() === respondentUploadUrl && response.request().method() === 'POST',
      )
      await input.setInputFiles(files)
      const firstResponse = await firstUploaded
      expect(firstResponse.ok()).toBe(true)
      await firstResponse.finished()
      await expect.poll(() => initialHeld).toBe(true)
      await publicPage.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ))
      const submit = publicPage.getByRole('button', { name: 'שליחה', exact: true })
      try {
        await expect.soft(field.getByRole('status')).toBeVisible()
        await expect.soft(submit).toBeDisabled()
        await publicPage.screenshot({ path: testInfo.outputPath(`${presentation}-upload-pending.png`), fullPage: true })
      } finally {
        initialGate.release()
      }
      const remove = (name: string) => field.getByRole('button', {
        name: he.forms.fileInput.removeNamedFile.replace('{name}', name), exact: true,
      })
      for (const saved of files) await expect(remove(saved.name)).toBeVisible()

      if (presentation === 'classic') {
        const failed = file('מסמך-שנכשל.txt')
        const working = file('מסמך-שלישי.txt')
        const failedMessage = publicPage.getByText(
          he.forms.fileInput.uploadFailed.replace('{name}', failed.name), { exact: true },
        )
        await input.setInputFiles([failed, working])
        try {
          await expect.soft(failedMessage).toBeVisible()
        } finally {
          mixedGate.release()
        }
        await expect(remove(working.name)).toBeVisible()
        await expect.soft(failedMessage).toBeVisible()
        files.push(working)

        const rejected = file('מסמך-לא-נתמך.exe')
        const accepted = file('מסמך-רביעי.txt')
        await input.setInputFiles([rejected, accepted])
        await expect(remove(accepted.name)).toBeVisible()
        await expect.soft(publicPage.getByText(he.forms.fileInput.wrongType
          .replace('{name}', rejected.name).replace('{accepted}', 'txt'), { exact: true })).toBeVisible()
        await expect.soft(failedMessage).toBeHidden()
        files.push(accepted)
      }
      await expect(submit).toBeEnabled()
      const answered = publicPage.waitForResponse(response =>
        new URL(response.url()).pathname === answerPath && response.request().method() === 'POST',
      )
      await submit.click()
      expect((await answered).ok()).toBe(true)
      await expect(publicPage.getByText(successText, { exact: true })).toBeVisible()

      if (presentation === 'classic') {
        const responses = await request.get(`${API_BASE_URL}/open/forms/${owned.id}/submissions`, { headers })
        expect(responses.ok()).toBe(true)
        const rows = (await responses.json()).data
        expect(rows).toHaveLength(1)
        await page.goto(`/forms/${owned.slug}/show/submissions`)
        await dismissCookieBanner(page)
        const more = page.locator('[data-testid="submission-more-button"]:visible')
        await expect(more).toHaveCount(1)
        await more.click()
        await page.getByRole('menuitem', { name: he.forms.submissions.actions.edit, exact: true }).click()
        const editor = page.getByRole('dialog', { name: he.forms.edit_submission_modal.title, exact: true })
        for (const saved of rows[0].data[fieldId]) {
          await expect.soft(editor.getByRole('button', {
            name: he.forms.fileInput.removeNamedFile.replace('{name}', saved.file_name), exact: true,
          })).toBeVisible()
        }
        await page.screenshot({ path: testInfo.outputPath('saved-upload-filenames.png'), fullPage: true })
        let editHeld = false
        const ownerUploadUrl = `${API_BASE_URL}/open/forms/${owned.slug}/submissions/${rows[0].id}/upload-file`
        await page.route(ownerUploadUrl, async route => {
          if (route.request().method() === 'POST') {
            editHeld = true
            await editGate.promise
            editHeld = false
          }
          await route.continue()
        })
        const updatePath = `/open/forms/${owned.id}/submissions/${rows[0].id}`
        await page.route(`${API_BASE_URL}${updatePath}`, async route => {
          if (editHeld && route.request().method() === 'PUT') {
            prematureRequests.push('update')
            await route.fulfill({
              status: 422, contentType: 'application/json',
              body: JSON.stringify({ errors: { [fieldId]: ['ההעלאה עדיין לא הסתיימה.'] } }),
            })
            return
          }
          await route.continue()
        })
        const added = file('מסמך-עדכון.txt')
        await editor.locator('input[type="file"]').setInputFiles(added)
        await expect.poll(() => editHeld).toBe(true)
        const save = editor.getByRole('button', { name: he.forms.edit_submission_modal.submit, exact: true })
        try {
          await expect.soft(save).toBeDisabled()
          await expect.soft(editor.getByRole('button', { name: new RegExp(`^${fieldName}`) })
            .getByRole('status')).toBeVisible()
        } finally {
          editGate.release()
        }
        await expect(editor.getByRole('button', {
          name: he.forms.fileInput.removeNamedFile.replace('{name}', added.name), exact: true,
        })).toBeVisible()
        const updated = page.waitForResponse(response =>
          new URL(response.url()).pathname === updatePath && response.request().method() === 'PUT',
        )
        await save.click()
        expect((await updated).ok()).toBe(true)
        await expect(editor).toBeHidden()
        files.push(added)
      }

      await page.goto(`/forms/${owned.slug}/show/summary`)
      const card = page.locator('.rounded-xl.overflow-hidden').filter({
        has: page.getByRole('heading', { name: fieldName, exact: true }),
      })
      await expect(card.getByText('עם מענה: 1', { exact: true })).toBeVisible()
      await expect(card.getByRole('link')).toHaveCount(files.length)
      for (const saved of files) {
        const link = card.getByRole('link', { name: saved.name, exact: true })
        await expect(link).toBeVisible()
        const url = await link.getAttribute('href')
        if (!url) throw new Error('The saved upload has no download link')
        expect(new URL(url).origin).toBe(new URL(API_BASE_URL).origin)
        const download = await respondent.request.get(url, { maxRedirects: 0 })
        expect(download.ok()).toBe(true)
        expect(await download.body()).toEqual(saved.buffer)
      }
      await page.setViewportSize({ width: 390, height: 844 })
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
      expect(prematureRequests).toEqual([])
      expect(pageErrors).toEqual([])
    } finally {
      initialGate.release()
      mixedGate.release()
      editGate.release()
      await respondent?.close()
      await page.close()
    }
  })
}

for (const [failedQuery, width] of [['users', 390], ['invites', 1440]] as const) {
  test(`workspace ${failedQuery} failures recover with localized, named actions at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 })
    const counts = { users: 0, invites: 0 }
    const blockedMutations: string[] = []
    let failing = true
    await page.route(
      url => url.origin === new URL(API_BASE_URL).origin
        && /^\/open\/workspaces\/\d+\/(users|invites)(\/|$)/.test(url.pathname),
      async route => {
        const pathname = new URL(route.request().url()).pathname
        if (route.request().method() !== 'GET') {
          blockedMutations.push(`${route.request().method()} ${pathname}`)
          await route.abort('blockedbyclient')
          return
        }
        const isUsers = pathname.endsWith('/users')
        const kind = isUsers ? 'users' : 'invites'
        counts[kind]++
        if (failing && kind === failedQuery) {
          await route.fulfill({
            status: 503, contentType: 'application/json',
            body: JSON.stringify({ message: 'Controlled member-list outage' }),
          })
          return
        }
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify(isUsers ? [
            { id: -9401, name: 'מנהל בדיקה', email: 'admin@example.test', pivot: { role: 'admin' } },
            { id: -9402, name: 'חבר בדיקה', email: 'member@example.test', pivot: { role: 'user' } },
            { id: -9403, name: 'צופה בדיקה', email: 'viewer@example.test', pivot: { role: 'readonly' } },
          ] : [
            { id: -9404, email: 'invitee@example.test', role: 'user', status: 'pending' },
          ]),
        })
      },
    )
    await page.goto('/home?workspace-settings=members')
    await page.waitForLoadState('networkidle')
    await dismissCookieBanner(page)
    const dialog = page.getByRole('dialog', { name: 'חברים', exact: true })
    const error = dialog.getByTestId('workspace-members-load-error')
    await expect(error).toBeVisible({ timeout: 30_000 })
    await expect(error).toContainText(he.workspaces.settings.members.load_error_title)
    await expect(dialog.getByRole('table')).toBeHidden()
    await page.screenshot({ path: testInfo.outputPath(`workspace-${failedQuery}-error-${width}.png`), fullPage: true })
    const attempts = { ...counts }
    failing = false
    await error.getByRole('button', { name: he.common.retry, exact: true }).click()
    await expect(error).toBeHidden()
    const table = dialog.getByRole('table')
    for (const role of ['admin', 'user', 'readonly'] as const) {
      await expect(table.getByRole('cell', { name: he.workspaces.invite_user.roles[role], exact: true }))
        .toHaveCount(role === 'user' ? 2 : 1)
      await expect(table.getByRole('cell', { name: role, exact: true })).toHaveCount(0)
    }
    await expect(table.getByRole('button')).toHaveCount(8)
    await expect(table.getByRole('button', { name: '', exact: true })).toHaveCount(0)
    for (const action of ['edit', 'remove', 'resend', 'cancel'] as const) {
      await expect(table.getByRole('button', { name: he.workspaces.settings.members.tooltips[action], exact: true }))
        .toHaveCount(action === 'edit' || action === 'remove' ? 3 : 1)
    }
    expect(counts.users).toBeGreaterThan(attempts.users)
    expect(counts.invites).toBeGreaterThan(attempts.invites)
    expect(blockedMutations).toEqual([])
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}

for (const width of [1440, 390]) {
  test(`settings retain drafts and show accurate save feedback at ${width}px`, async ({ page, context, request }) => {
    await page.setViewportSize({ width, height: 1000 })
    const token = (await context.cookies()).find(cookie => cookie.name === 'opnform_token')?.value
    if (!token) throw new Error('The seeded test account is not authenticated')
    const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` }
    const userResponse = await request.get(`${API_BASE_URL}/user`, { headers })
    expect(userResponse.ok()).toBe(true)
    const originalUser = await userResponse.json()
    const workspacesResponse = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
    expect(workspacesResponse.ok()).toBe(true)
    const originalWorkspaces = await workspacesResponse.json()
    const originalWorkspace = originalWorkspaces.find(workspace => workspace.id === 1)
    expect(originalWorkspace).toBeTruthy()
    let user = { ...originalUser }
    let workspaces = originalWorkspaces.map(workspace => ({ ...workspace }))
    let userGets = 0
    let workspaceGets = 0
    let profileWrites = 0
    let workspaceWrites = 0
    const blockedWrites: string[] = []
    const run = randomUUID()
    const draftName = `טיוטת פרופיל ${run}`
    const draftEmail = `profile-${run}@example.test`
    const draftWorkspaceName = `טיוטת סביבה ${run}`

    await page.route(url => url.origin === new URL(API_BASE_URL).origin, async route => {
      const operation = route.request()
      const path = new URL(operation.url()).pathname
      if (operation.method() === 'GET' && path === '/user') {
        userGets++
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify(user) })
      } else if (operation.method() === 'GET' && path === '/open/workspaces') {
        workspaceGets++
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify(workspaces) })
      } else if (operation.method() === 'PATCH' && path === '/settings/profile') {
        const payload = operation.postDataJSON()
        expect(payload).toMatchObject({ name: draftName, email: draftEmail, current_password: 'controlled-test-password' })
        profileWrites++
        user = { ...user, name: payload.name, email: payload.email, email_verified_at: null }
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify(user) })
      } else if (operation.method() === 'PUT' && path === '/open/workspaces/1') {
        expect(operation.postDataJSON().name).toBe(draftWorkspaceName)
        workspaceWrites++
        await route.fulfill({
          status: 503, contentType: 'application/json',
          body: JSON.stringify({ message: 'Controlled workspace update outage' }),
        })
      } else if (operation.method() === 'POST' && path === '/audit/events') {
        await route.fulfill({ status: 204, body: '' })
      } else if (['GET', 'HEAD', 'OPTIONS'].includes(operation.method())) {
        await route.continue()
      } else {
        blockedWrites.push(`${operation.method()} ${path}`)
        await route.abort('blockedbyclient')
      }
    })

    await page.goto('/home?user-settings=account')
    await page.waitForLoadState('networkidle')
    await dismissCookieBanner(page)
    const account = page.getByRole('dialog').filter({
      has: page.getByRole('heading', { name: 'פרטי פרופיל', exact: true }),
    })
    await account.locator('input[name="name"]').fill(draftName)
    await account.locator('input[name="email"]').fill(draftEmail)
    await account.locator('input[name="current_password"]').fill('controlled-test-password')
    const previousUserGets = userGets
    user = { ...user, contacts_tour_completed_at: new Date().toISOString() }
    await page.evaluate(() => {
      window.dispatchEvent(new Event('offline'))
      window.dispatchEvent(new Event('online'))
    })
    await expect.poll(() => userGets).toBeGreaterThan(previousUserGets)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await expect(account.locator('input[name="name"]')).toHaveValue(draftName)
    await expect(account.locator('input[name="email"]')).toHaveValue(draftEmail)
    await expect(account.locator('input[name="current_password"]')).toHaveValue('controlled-test-password')
    await account.getByRole('button', { name: 'שמירת שינויים', exact: true }).click()
    await expect(page.getByText('הפרטים עודכנו. שלחנו קישור אימות לכתובת החדשה.', { exact: true })).toBeVisible()
    await expect(account.locator('input[name="current_password"]')).toBeHidden()
    expect(profileWrites).toBe(1)

    await page.goto('/home?workspace-settings=information')
    await page.waitForLoadState('networkidle')
    const information = page.getByRole('dialog').filter({
      has: page.getByRole('heading', { name: he.workspaces.settings.information.title, exact: true }),
    })
    const workspaceName = information.locator('input[name="name"]')
    await expect(workspaceName).toHaveValue(originalWorkspace.name)
    await workspaceName.fill(draftWorkspaceName)
    const previousWorkspaceGets = workspaceGets
    workspaces = workspaces.map(workspace => workspace.id === 1
      ? { ...workspace, has_morning_connections: !workspace.has_morning_connections }
      : workspace)
    await page.evaluate(() => {
      window.dispatchEvent(new Event('offline'))
      window.dispatchEvent(new Event('online'))
    })
    await expect.poll(() => workspaceGets).toBeGreaterThan(previousWorkspaceGets)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await expect(workspaceName).toHaveValue(draftWorkspaceName)
    await information.getByRole('button', { name: he.workspaces.settings.information.save, exact: true }).click()
    await expect(page.getByText(he.workspaces.settings.information.save_error, { exact: true })).toBeVisible()
    await expect(workspaceName).toHaveValue(draftWorkspaceName)
    expect(workspaceWrites).toBeGreaterThan(0)
    expect(blockedWrites).toEqual([])
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)

    const unchangedUser = await request.get(`${API_BASE_URL}/user`, { headers })
    expect(unchangedUser.ok()).toBe(true)
    expect(await unchangedUser.json()).toMatchObject({ id: originalUser.id, name: originalUser.name, email: originalUser.email })
    const unchangedWorkspaces = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
    expect(unchangedWorkspaces.ok()).toBe(true)
    expect((await unchangedWorkspaces.json()).find(workspace => workspace.id === 1))
      .toMatchObject({ name: originalWorkspace.name, icon: originalWorkspace.icon })
  })
}
