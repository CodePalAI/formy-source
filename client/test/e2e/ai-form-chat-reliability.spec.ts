import { expect, test as base, type Page } from '@playwright/test'

type Field = { id: string; type: string; name: string; [key: string]: unknown }
type ChatResult = {
  summary: string
  answer: string | null
  properties: Field[] | null
  form_title: string | null
  changes: Record<string, unknown>[]
  outcomes: Record<string, unknown>[]
  limitations: string[]
  proposals: Record<string, unknown>[]
  follow_ups: string[]
  prefill_links?: { recipient: string; url: string; fields: Record<string, unknown>[] }[]
  prefill_notices?: { code: string; fields?: string[] }[]
  execution: {
    contract_version: number
    status: string
    counts: { applied: number; no_change: number; rejected: number }
    reason_codes: string[]
    persistence: string
    validation: string
  }
}
type EditorFixture = {
  id: number
  slug: string
  properties: Field[]
  send: (result: ChatResult, prompt: string) => Promise<void>
  saved: () => Promise<{ properties: Field[]; presentation_style: string }>
  pending: () => void
  savedRequests: () => number
  publish: () => Promise<string>
  signingRound: () => Promise<{ definition_revision: number; signing_flow_enabled: boolean; steps: Record<string, unknown>[] }>
  integrations: () => Promise<{ integration_id: string; status: string; data: Record<string, unknown> }[]>
}

const credentials = { email: 'e2e@example.test', password: 'Abcd@1234', remember: false }
const apiBase = process.env.PLAYWRIGHT_API_BASE_URL
const months = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר']

function localOrigin(value: string | undefined) {
  expect(value, 'Use the assigned isolated worktree stack').toBeTruthy()
  const url = new URL(value!)
  expect(url.protocol).toBe('http:')
  expect(['localhost', '127.0.0.1']).toContain(url.hostname)
  return url.origin
}

async function dismissTour(page: Page) {
  const skip = page.locator('.formy-tour-skip').first()
  const appeared = await skip.waitFor({ state: 'visible', timeout: 2500 }).then(() => true, () => false)
  if (appeared) {
    await skip.click()
    await expect(page.locator('.driver-overlay')).toBeHidden()
  }
}

async function login(page: Page) {
  await page.goto('/login')
  await expect(page.locator('input[name="email"]')).toBeEnabled({ timeout: 60_000 })
  const consent = page.getByRole('button', { name: /אישור הכול|accept all/i }).first()
  if (await consent.isVisible()) await consent.click()
  await page.locator('input[name="email"]').fill(credentials.email)
  await page.locator('input[name="password"]').fill(credentials.password)
  await page.locator('form button[type="submit"]').first().click()
  await expect(page).toHaveURL(/\/home$/, { timeout: 45_000 })
  await dismissTour(page)
}

function result(patch: Partial<ChatResult> = {}): ChatResult {
  return {
    summary: 'לא נוצר שינוי בטופס.',
    answer: null,
    properties: null,
    form_title: null,
    changes: [],
    outcomes: [],
    limitations: [],
    proposals: [],
    follow_ups: [],
    execution: {
      contract_version: 1,
      status: 'no_change',
      counts: { applied: 0, no_change: 0, rejected: 0 },
      reason_codes: [],
      persistence: 'not_observed',
      validation: 'passed',
    },
    ...patch,
  }
}

function changedFields(properties: Field[], changes: ChatResult['changes']): ChatResult {
  return result({
    summary: 'הוכנו השינויים בשדות.',
    properties,
    changes,
    execution: { ...result().execution, status: 'changed', counts: { applied: changes.length, no_change: 0, rejected: 0 } },
  })
}

const test = base.extend<{ editor: EditorFixture }>({
  editor: async ({ page, request, baseURL }, use) => {
    localOrigin(baseURL)
    const api = localOrigin(apiBase)
    const auth = await request.post(`${api}/login`, { data: credentials })
    expect(auth.ok()).toBe(true)
    const headers = { Accept: 'application/json', Authorization: `Bearer ${(await auth.json()).token}` }
    const workspaces = await request.get(`${api}/open/workspaces`, { headers })
    expect(workspaces.ok()).toBe(true)
    const workspaceId = (await workspaces.json())[0].id
    const title = `AI reliability ${Date.now()} ${Math.random().toString(36).slice(2, 7)}`
    const properties: Field[] = [
      { id: 'month', type: 'date', name: 'חודש הדיווח', required: true, prefill_today: true, hidden: false },
      { id: 'employee', type: 'text', name: 'שם העובד', required: true, hidden: false },
    ]
    const created = await request.post(`${api}/open/forms`, {
      headers,
      data: {
        title, properties, workspace_id: workspaceId, visibility: 'draft',
        language: 'he', layout_rtl: true, theme: 'default', presentation_style: 'classic',
        width: 'centered', size: 'md', border_radius: 'small', dark_mode: 'light',
        color: '#3B82F6', transparent_background: false, uppercase_labels: false,
        no_branding: false, auto_save: true, use_captcha: false,
        captcha_provider: 'recaptcha', seo_meta: {}, settings: {}, analytics: [], tags: [],
      },
    })
    expect(created.ok(), await created.text()).toBe(true)
    const form = (await created.json()).form
    let nextResult = result()
    let isPending = false
    let remaining = 20
    let saves = 0
    let postedTurns = 0
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', req => {
      if (req.method() === 'PUT' && req.url() === `${api}/open/forms/${form.id}`) saves += 1
    })
    await page.route(`${api}/content/feature-flags*`, async route => {
      const response = await route.fetch()
      expect(response.ok()).toBe(true)
      await route.fulfill({ response, json: { ...await response.json(), ai_features: true } })
    })
    // Provider completions are synthetic; real auth, editor application and
    // saving still use the isolated API. No test can spend a provider request.
    await page.route(`${api}/forms/ai/**`, async route => {
      const url = new URL(route.request().url())
      if (url.pathname === '/forms/ai/usage') {
        await route.fulfill({ json: { used: 20 - remaining, limit: 20, remaining } })
      } else if (url.pathname === '/forms/ai/chat') {
        postedTurns += 1
        expect(route.request().postDataJSON().form_id).toBe(form.id)
        remaining = isPending ? 0 : remaining - 1
        await route.fulfill({
          json: {
            ai_form_completion_id: 900000 + postedTurns,
            ai_usage: { used: 20 - remaining, limit: 20, remaining },
          },
        })
      } else if (/\/forms\/ai\/\d+$/.test(url.pathname)) {
        await route.fulfill({
          json: { ai_form_completion: { status: isPending ? 'processing' : 'completed', result: nextResult } },
        })
      } else {
        await route.abort('blockedbyclient')
        throw new Error(`Unexpected AI endpoint: ${url.pathname}`)
      }
    })
    try {
      await login(page)
      await page.goto(`/forms/${form.slug}/edit`)
      await expect(page.locator('#form-editor')).toBeVisible({ timeout: 60_000 })
      await dismissTour(page)
      await expect(page.getByTestId('ai-chat-button')).toBeVisible({ timeout: 15_000 })
      await page.getByTestId('ai-chat-button').click()
      await expect(page.getByTestId('ai-chat-prompt')).toBeVisible({ timeout: 30_000 })
      await use({
        id: form.id,
        slug: form.slug,
        properties,
        send: async (value, prompt) => {
          nextResult = value
          const previous = postedTurns
          await page.getByTestId('ai-chat-prompt').fill(prompt)
          await page.getByTestId('ai-chat-send').click()
          await expect.poll(() => postedTurns).toBe(previous + 1)
          if (!isPending) await expect(page.getByTestId('ai-chat-thinking')).toBeHidden({ timeout: 30_000 })
        },
        saved: async () => {
          const response = await request.get(`${api}/open/forms/${form.slug}`, { headers })
          expect(response.ok()).toBe(true)
          return response.json()
        },
        pending: () => { isPending = true },
        savedRequests: () => saves,
        // Publishes the saved form as it stands and returns its public address,
        // the base a personal link is built on.
        publish: async () => {
          const current = await request.get(`${api}/open/forms/${form.slug}`, { headers })
          expect(current.ok()).toBe(true)
          const saved = await current.json()
          const published = await request.put(`${api}/open/forms/${form.id}`, {
            headers,
            data: { ...saved, visibility: 'public', expected_revision: saved.definition_revision },
          })
          expect(published.ok(), await published.text()).toBe(true)
          return saved.share_url
        },
        // The round as the signing builder reads it.
        signingRound: async () => {
          const response = await request.get(`${api}/open/forms/${form.id}/signing-steps`, { headers })
          expect(response.ok()).toBe(true)
          return response.json()
        },
        integrations: async () => {
          const response = await request.get(`${api}/open/forms/${form.id}/integrations`, { headers })
          expect(response.ok()).toBe(true)
          const body = await response.json()
          return Array.isArray(body) ? body : body.data
        },
      })
      expect(errors).toEqual([])
    } finally {
      await page.close()
      const current = await request.get(`${api}/open/forms/${form.slug}`, { headers })
      expect(current.ok()).toBe(true)
      const saved = await current.json()
      expect(saved).toMatchObject({ id: form.id, title, workspace_id: workspaceId })
      const submissions = await request.get(`${api}/open/forms/${form.id}/submissions`, { headers })
      expect(submissions.ok()).toBe(true)
      const responses = await submissions.json()
      expect(responses.data).toEqual([])
      expect(responses.meta.total).toBe(0)
      // Both deletes are revision-checked like every other definition write.
      const trashed = await request.delete(`${api}/open/forms/${form.id}`, {
        headers, data: { expected_revision: saved.definition_revision },
      })
      expect(trashed.ok(), await trashed.text()).toBe(true)
      expect((await request.delete(`${api}/open/forms/${form.slug}/force`, {
        headers, data: { expected_revision: (await trashed.json()).definition_revision },
      })).ok()).toBe(true)
    }
  },
})

test.setTimeout(150_000)

async function screenshot(page: Page, name: string) {
  const path = test.info().outputPath(`${name}.png`)
  await page.screenshot({ path, fullPage: true, animations: 'disabled' })
  await test.info().attach(name, { path, contentType: 'image/png' })
  console.info(`Visual evidence: ${path}`)
}

for (const viewport of [{ width: 1440, height: 1000 }, { width: 768, height: 1024 }, { width: 390, height: 844 }]) {
  test.describe(`${viewport.width}px RTL editor`, () => {
    test.use({ viewport, hasTouch: viewport.width < 1024, isMobile: viewport.width < 640 })

    test('applies and saves a partial month correction without losing its answer or claiming all work succeeded', async ({ page, editor }) => {
      await screenshot(page, 'chat-empty')
      const updated: Field[] = [
        {
          id: 'month', type: 'select', name: 'חודש הדיווח', required: true, hidden: false,
          without_dropdown: false, use_focused_selector: false,
          select: { options: months.map((name, index) => ({ id: `month-${index + 1}`, name })) },
        },
        editor.properties[1],
      ]
      const partial = result({
        summary: 'הוכנה רשימת חודשי השנה. לא ניתן להוסיף קבוצה חוזרת במסלול הנוכחי.',
        answer: 'לבחירת חודש בלבד אין צורך לבחור יום. הרשימה כוללת את כל 12 חודשי השנה.',
        properties: updated,
        changes: [{ type: 'updated', id: 'month', name: 'חודש הדיווח' }],
        limitations: ['קבוצה חוזרת אינה זמינה במסלול הנוכחי. אפשר לרשום כל תאריך בשורה נפרדת.'],
        outcomes: [
          { operation_index: 0, action: 'update', id: 'month', name: 'חודש הדיווח', status: 'applied', changed_keys: ['type', 'select', 'without_dropdown', 'use_focused_selector'] },
          { operation_index: 1, action: 'add', name: 'תאריכי חופש', status: 'rejected', reason: 'capability_unavailable', changed_keys: [] },
        ],
        execution: {
          ...result().execution, status: 'partial',
          counts: { applied: 1, no_change: 0, rejected: 1 }, reason_codes: ['capability_unavailable'],
        },
      })
      await editor.send(partial, 'החליפו את חודש הדיווח ברשימה נפתחת של כל 12 החודשים והוסיפו כמה תאריכי חופש.')
      const reply = page.getByTestId('ai-chat-message-assistant').last()
      await expect(reply).toContainText(partial.answer!)
      await expect(page.getByTestId('ai-chat-limitations')).toContainText('קבוצה חוזרת')
      await expect(reply.locator('[data-testid^="ai-chat-persistence-"]')).toBeVisible()
      await expect.poll(async () => (await editor.saved()).properties.find(field => field.id === 'month')?.type).toBe('select')
      expect((await editor.saved()).properties[0]).toMatchObject({ without_dropdown: false, select: { options: months.map((name, index) => ({ id: `month-${index + 1}`, name })) } })
      expect(await page.getByTestId('ai-chat-modal').evaluate(el => getComputedStyle(el).direction)).toBe('rtl')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await expect(page.getByTestId('ai-chat-send')).toBeVisible()
      await screenshot(page, 'chat-partial-saved')

      if (viewport.width === 390) {
        await page.setViewportSize({ width: 390, height: 490 })
        await page.getByTestId('ai-chat-prompt').focus()
        await expect(page.getByTestId('ai-chat-send')).toBeInViewport()
        await screenshot(page, 'chat-short-viewport')
        await page.setViewportSize(viewport)
      }

      if (viewport.width === 1440) {
        await page.getByTestId('ai-chat-close').click()
        await expect(page.getByTestId('ai-chat-modal')).toBeHidden()
        const dropdown = page.locator('.form-editor-preview button[aria-haspopup="listbox"]')
        await expect(dropdown).toBeVisible()
        await dropdown.click()
        const search = page.getByRole('listbox').getByRole('textbox')
        // Options are virtualized, so exercise each choice through the real search.
        for (const month of months) {
          await search.fill(month)
          await expect(page.getByRole('option', { name: month, exact: true })).toBeVisible()
        }
        await search.fill('מרץ')
        await page.getByRole('option', { name: 'מרץ', exact: true }).click()
        await expect(dropdown).toContainText('מרץ')
        await screenshot(page, 'reporting-month-dropdown')
      }

      await page.reload()
      await expect(page.locator('#form-editor')).toBeVisible({ timeout: 30_000 })
      await page.getByTestId('ai-chat-button').click()
      await expect(page.getByTestId('ai-chat-message-assistant').last()).toContainText(partial.answer!)
      await expect(page.locator('[data-testid^="ai-chat-rollback-"]')).toHaveCount(0)
      await expect(page.locator('[data-testid^="ai-chat-persistence-"]')).toContainText('נשמר')
      await screenshot(page, 'chat-restored')
    })
  })
}

test('rejects an unsupported response version and preserves the draft', async ({ page, editor }) => {
  const before = await editor.saved()
  const saves = editor.savedRequests()
  await editor.send(result({
    summary: 'השינוי בוצע.',
    properties: [],
    execution: { ...result().execution, contract_version: 2, status: 'changed', counts: { applied: 1, no_change: 0, rejected: 0 } },
  }), 'הסירו שדה')
  await expect(page.getByTestId('ai-chat-error')).toBeVisible()
  expect((await editor.saved()).properties).toEqual(before.properties)
  expect(editor.savedRequests()).toBe(saves)
  await expect(page.locator('[data-testid^="ai-chat-rollback-"]')).toHaveCount(0)
  await screenshot(page, 'chat-invalid-response')
})

test('keeps Stop reachable when the request spends the last credit', async ({ page, editor }) => {
  editor.pending()
  await editor.send(result(), 'הוסיפו שדה תאריך')
  await expect(page.getByTestId('ai-chat-stop')).toBeVisible()
  await expect(page.getByTestId('ai-chat-exhausted')).toBeHidden()
  await page.getByTestId('ai-chat-stop').click()
  await expect(page.getByTestId('ai-chat-thinking')).toBeHidden()
  await expect(page.getByTestId('ai-chat-editor-lock')).toBeHidden()
  await expect(page.getByTestId('ai-chat-exhausted')).toBeVisible()
  await expect(page.getByTestId('ai-chat-close')).toBeEnabled()
  await screenshot(page, 'chat-stopped-last-credit')
})

test('does not promise a refund when an accepted request cannot be polled', async ({ page, editor }) => {
  const before = await editor.saved()
  const saves = editor.savedRequests()
  await page.route(`${localOrigin(apiBase)}/forms/ai/9*`, route =>
    route.fulfill({ status: 503, json: { message: 'Status temporarily unavailable.' } }),
  )
  await editor.send(result(), 'עדכנו את שם השדה')

  await expect(page.getByTestId('ai-chat-error')).toBeVisible()
  await expect(page.getByTestId('ai-chat-error-label')).toHaveText('לא הוחל בטופס')
  await expect(page.getByTestId('ai-chat-error')).not.toContainText('הבקשה לא נספרה במכסה')
  await expect(page.getByTestId('ai-chat-prompt')).toHaveValue('עדכנו את שם השדה')
  await expect(page.getByTestId('ai-chat-close')).toBeEnabled()
  await expect(page.getByTestId('ai-chat-editor-lock')).toBeHidden()
  expect((await editor.saved()).properties).toEqual(before.properties)
  expect(editor.savedRequests()).toBe(saves)
  await screenshot(page, 'chat-status-unconfirmed')
})

test('shows a failed save separately from application and recovers through the editor retry', async ({ page, editor }) => {
  const before = await editor.saved()
  let rejectSave = true
  await page.route(`${localOrigin(apiBase)}/open/forms/${editor.id}`, async route => {
    if (rejectSave && route.request().method() === 'PUT') {
      await route.fulfill({ status: 503, json: { message: 'Service temporarily unavailable.' } })
    } else {
      await route.continue()
    }
  })
  const properties = editor.properties.map(field => field.id === 'employee' ? { ...field, name: 'שם העובד המלא' } : field)
  await editor.send(changedFields(properties, [{ type: 'updated', id: 'employee', name: 'שם העובד המלא' }]), 'שנו את שם השדה לשם העובד המלא')

  await expect(page.locator('[data-testid^="ai-chat-persistence-"]').last()).toContainText('שמירת הטופס נכשלה')
  expect((await editor.saved()).properties).toEqual(before.properties)
  await screenshot(page, 'chat-save-failed')

  rejectSave = false
  await page.getByTestId('ai-chat-close').click()
  await expect(page.getByTestId('ai-chat-modal')).toBeHidden()
  const retry = page.getByRole('button', { name: /לא הצלחנו לשמור/ })
  await retry.hover()
  await expect(page.getByText(/^השרת לא הצליח לשמור/).first()).toBeVisible()
  await screenshot(page, 'editor-save-retry-tooltip')
  await retry.click({ timeout: 15_000 })
  await expect.poll(async () => (await editor.saved()).properties.find(field => field.id === 'employee')?.name).toBe('שם העובד המלא')
  await page.getByTestId('ai-chat-button').click()
  await expect(page.locator('[data-testid^="ai-chat-persistence-"]').last()).not.toContainText('שמירת הטופס נכשלה')
  await screenshot(page, 'chat-save-recovered')
})

test('asks before a destructive style switch, persists approval, and can undo it', async ({ page, editor }) => {
  const pageBreak: Field = { id: 'page-two', type: 'nf-page-break', name: 'פרטי העובד', next_btn_text: 'הבא', previous_btn_text: 'הקודם' }
  await editor.send(changedFields([editor.properties[0], pageBreak, editor.properties[1]], [
    { type: 'added', id: pageBreak.id, name: pageBreak.name },
  ]), 'הוסיפו מעבר עמוד לפני פרטי העובד')
  await expect.poll(async () => (await editor.saved()).properties.map(field => field.id)).toContain(pageBreak.id)
  const before = await editor.saved()
  const saves = editor.savedRequests()
  await editor.send(result({
    summary: 'מעבר לשאלה בכל פעם דורש הסרת מעבר העמוד ואישור שלכם.',
    proposals: [{ action: 'set_presentation_style', style: 'focused' }],
    execution: { ...result().execution, status: 'pending_confirmation', counts: { applied: 1, no_change: 0, rejected: 0 } },
  }), 'עברו לשאלה אחת בכל פעם')

  await expect(page.locator('[data-testid^="ai-chat-confirmation-"]').last()).toContainText(pageBreak.name)
  expect((await editor.saved()).presentation_style).toBe('classic')
  expect(editor.savedRequests()).toBe(saves)
  await screenshot(page, 'chat-style-confirmation')
  await page.locator('[data-testid^="ai-chat-confirm-"]').last().click()
  await expect.poll(async () => (await editor.saved()).presentation_style).toBe('focused')
  expect((await editor.saved()).properties.map(field => field.id)).toEqual(['month', 'employee'])

  await page.locator('[data-testid^="ai-chat-rollback-"]').last().click()
  await expect.poll(async () => (await editor.saved()).presentation_style).toBe('classic')
  expect((await editor.saved()).properties.map(field => field.id)).toEqual(before.properties.map(field => field.id))
  await screenshot(page, 'chat-style-undone')
})

test.describe('mobile content and keyboard access', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('wraps long identifiers without hiding content and returns focus on close', async ({ page, editor }) => {
    const identifier = `field_${'abcdefghij'.repeat(30)}`
    await editor.send(result({
      summary: 'הנה ההסבר על השדה.',
      answer: `מזהה השדה הוא ${identifier}.`,
      execution: { ...result().execution, status: 'answer' },
    }), `הסבירו על ${identifier}`)

    await expect(page.getByRole('dialog', { name: 'שיחה עם הטופס' })).toBeVisible()
    const transcript = page.getByTestId('ai-chat-transcript')
    expect(await transcript.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    for (const bubble of await page.locator('[data-testid^="ai-chat-message-"]').all()) {
      expect(await bubble.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
    await screenshot(page, 'chat-long-identifiers')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('ai-chat-modal')).toBeHidden()
    await expect(page.getByTestId('ai-chat-button')).toBeFocused()
  })
})

test('hands over a personal link, locks what was asked, and the link fills the locked field', async ({ page, editor }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const locked = editor.properties.map(field => field.id === 'employee' ? { ...field, disabled: true } : field)
  const shareUrl = (await editor.saved() as unknown as { share_url: string }).share_url
  const url = `${shareUrl}?employee=${new URLSearchParams({ v: 'דנה כהן' }).toString().slice(2)}`
  await editor.send(result({
    summary: 'השינויים המפורטים מוכנים לעורך. שמירת הטופס היא שלב נפרד.',
    properties: locked,
    changes: [{ type: 'updated', id: 'employee', name: 'שם העובד' }],
    outcomes: [
      { operation_index: 0, action: 'update', id: 'employee', name: 'שם העובד', status: 'applied', changed_keys: ['disabled'] },
      { operation_index: 0, action: 'prefill_link', name: 'דנה כהן', status: 'applied', changed_keys: [] },
    ],
    execution: { ...result().execution, status: 'changed', counts: { applied: 2, no_change: 0, rejected: 0 } },
    prefill_links: [{
      recipient: 'דנה כהן',
      url,
      fields: [{ id: 'employee', name: 'שם העובד', type: 'text', value: 'דנה כהן', locked: true }],
    }],
    prefill_notices: [
      { code: 'values_visible' },
      { code: 'lock_after_save_required', fields: ['שם העובד'] },
      { code: 'lock_not_tamper_proof_no_flow' },
    ],
  }), 'תכין לי קישור לדנה כהן עם השם שלה, ושהיא לא תוכל לשנות אותו')

  const card = page.getByTestId('ai-chat-prefill-link')
  await expect(card).toContainText('הקישור לא נשלח לאף אחד')
  await expect(card.getByTestId('ai-chat-prefill-link-url')).toHaveText(url)
  await expect(card.getByTestId('ai-chat-prefill-link-locked')).toBeVisible()
  await expect(page.getByTestId('ai-chat-prefill-notice-lock_after_save_required')).toBeVisible()
  await card.getByTestId('ai-chat-prefill-link-copy').click()
  await expect(card.getByTestId('ai-chat-prefill-link-copy')).toContainText('הקישור הועתק')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url)
  await expect.poll(async () => (await editor.saved()).properties.find(field => field.id === 'employee')?.disabled).toBe(true)
  await screenshot(page, 'chat-prefill-link')

  // What the card promised: opened, the link fills the locked field, which
  // the respondent can read but not change.
  await editor.publish()
  const respondent = await page.context().newPage()
  await respondent.goto(url)
  const input = respondent.locator('input[name="employee"]')
  await expect(input).toHaveValue('דנה כהן', { timeout: 30_000 })
  await expect(input).toBeDisabled()
  await screenshot(respondent, 'prefill-link-opened')
  await respondent.close()
})

test('prepares a signing round, saves it only on confirmation, and the form keeps saving after it', async ({ page, editor }) => {
  const before = await editor.signingRound()
  expect(before.steps).toEqual([])
  const step = {
    id: null, routing_order: 1, action: 'sign', assignment_mode: 'fixed', assigned_email: credentials.email,
    assigned_name: null, assigned_field_id: null, assigned_locale: null, delivery_channel: 'email',
    assigned_phone: null, assigned_phone_field_id: null, label: 'חתימת המעסיק', can_request_changes: true,
    require_identity_verification: false, reminder_after_hours: null, expires_after_hours: null,
    display: { action: 'sign', label: 'חתימת המעסיק', name: null, email: credentials.email, field: null, me: true, respondent: false },
  }
  await editor.send(result({
    summary: 'השינוי המוצע ממתין לאישור שלכם.',
    proposals: [{
      action: 'set_signing_round',
      form_id: editor.id,
      basis: { revision: before.definition_revision, enabled: before.signing_flow_enabled, notify_respondent: true, start_conditions: null, steps: [] },
      enabled: true,
      notify_respondent: true,
      start_conditions: null,
      steps: [step],
      removed: [],
      metered: true,
    }],
    execution: { ...result().execution, status: 'pending_confirmation' },
  }), 'אחרי שהעובד ממלא, גם אני חותם')

  const card = page.getByTestId('ai-chat-signing-round')
  await expect(card).toContainText('חתימה')
  await expect(card).toContainText(credentials.email)
  await expect(card.getByTestId('ai-chat-signing-round-cost')).toBeVisible()
  // Asked, not done.
  expect((await editor.signingRound()).steps).toEqual([])
  await screenshot(page, 'chat-signing-round-proposed')

  await card.getByTestId('ai-chat-signing-round-confirm').click()
  await expect(card.getByTestId('ai-chat-signing-round-status')).toContainText('סבב החתימות נשמר', { timeout: 15_000 })
  const after = await editor.signingRound()
  expect(after.signing_flow_enabled).toBe(true)
  expect(after.steps).toHaveLength(1)
  expect(after.steps[0]).toMatchObject({ action: 'sign', assigned_email: credentials.email, label: 'חתימת המעסיק' })
  await screenshot(page, 'chat-signing-round-saved')

  // The editor took the round's revision: its next save is not a conflict.
  await editor.send(changedFields([editor.properties[0], { ...editor.properties[1], name: 'שם העובד המלא' }], [
    { type: 'updated', id: 'employee', name: 'שם העובד המלא' },
  ]), 'שנו את שם השדה לשם העובד המלא')
  await expect.poll(async () => (await editor.saved()).properties.find(field => field.id === 'employee')?.name, { timeout: 30_000 })
    .toBe('שם העובד המלא')
  expect((await editor.signingRound()).steps).toHaveLength(1)
})

test('connects a pasted address only on confirmation, through the integrations endpoint', async ({ page, editor }) => {
  // A public address that needs no name lookup on the isolated stack.
  const address = 'https://1.1.1.1/formy-eval-hook'
  expect(await editor.integrations()).toEqual([])
  await editor.send(result({
    summary: 'השינוי המוצע ממתין לאישור שלכם.',
    proposals: [{
      action: 'connect_integration', form_id: editor.id, service: 'n8n', integration_id: 'webhook', url: address, host: '1.1.1.1',
      payload: { integration_id: 'webhook', status: 'active', data: { webhook_url: address }, logic: null },
    }],
    execution: { ...result().execution, status: 'pending_confirmation' },
  }), `תחבר את הטופס ל-n8n: ${address}`)

  const card = page.getByTestId('ai-chat-request-connect_integration')
  await expect(card.getByTestId('ai-chat-request-url')).toHaveText(address)
  expect(await editor.integrations()).toEqual([])
  await screenshot(page, 'chat-connection-proposed')

  await card.getByTestId('ai-chat-request-confirm').click()
  await expect(card.getByTestId('ai-chat-request-status')).toContainText('החיבור נשמר', { timeout: 15_000 })
  const saved = await editor.integrations()
  expect(saved).toHaveLength(1)
  expect(saved[0]).toMatchObject({ integration_id: 'webhook', status: 'active' })
  expect(saved[0].data).toMatchObject({ webhook_url: address })
  await screenshot(page, 'chat-connection-saved')
})

test('sets a password and a closing date only on confirmation, and the form saves them', async ({ page, editor }) => {
  await editor.send(result({
    summary: 'השינוי המוצע ממתין לאישור שלכם.',
    proposals: [{
      action: 'set_form_lifecycle',
      changes: { closes_at: '2027-12-01T18:00:00+02:00', password: 'Kfar-2026' },
      before: { visibility: 'draft', closes_at: null, has_password: false },
      closes_at_local: '2027-12-01 18:00',
    }],
    execution: { ...result().execution, status: 'pending_confirmation' },
  }), 'תשים סיסמה Kfar-2026 ושייסגר ב-1 בדצמבר 2027 ב-18:00')

  const card = page.getByTestId('ai-chat-request-set_form_lifecycle')
  await expect(card.getByTestId('ai-chat-request-change-password')).toContainText('Kfar-2026')
  await expect(card.getByTestId('ai-chat-request-change-closes_at')).toContainText('2027-12-01 18:00')
  const before = await editor.saved() as unknown as { password: string | null }
  expect(before.password ?? null).toBeNull()
  await screenshot(page, 'chat-lifecycle-proposed')

  await card.getByTestId('ai-chat-request-confirm').click()
  await expect(card.getByTestId('ai-chat-request-status')).toContainText('השינוי הוחל בעורך')
  await expect.poll(async () => (await editor.saved() as unknown as { password: string | null }).password, { timeout: 30_000 }).toBe('Kfar-2026')
  const saved = await editor.saved() as unknown as { closes_at: string | null }
  expect(new Date(saved.closes_at as string).toISOString()).toBe('2027-12-01T16:00:00.000Z')
  await screenshot(page, 'chat-lifecycle-saved')
})
