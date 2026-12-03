import { expect, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import he from '../../i18n/lang/he.json' with { type: 'json' }

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || 'http://127.0.0.1:8089'
type OwnedWorkspace = {
  id: number
  name: string
  headers: Record<string, string>
  forms: Array<{ id: number; slug: string; title: string }>
}
const ownedWorkspaces = new Map<string, OwnedWorkspace>()

test.setTimeout(120_000)

test.beforeEach(async ({ context, request, baseURL }) => {
  expect(baseURL).toBeTruthy()
  expect(['127.0.0.1', 'localhost']).toContain(new URL(baseURL!).hostname)
  expect(['127.0.0.1', 'localhost']).toContain(new URL(API_BASE_URL).hostname)
  const login = await request.post(`${API_BASE_URL}/login`, {
    headers: { Accept: 'application/json' },
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
  })
  expect(login.ok()).toBe(true)
  const { token } = await login.json()
  await context.addCookies([{ name: 'opnform_token', value: token, url: baseURL! }])
})

async function authHeaders(context: BrowserContext) {
  const token = (await context.cookies()).find(cookie => cookie.name === 'opnform_token')?.value
  if (!token) throw new Error('The local test account is not authenticated')
  return { Accept: 'application/json', Authorization: `Bearer ${token}` }
}

async function dismissConsent(page: Page) {
  const necessary = page.getByRole('button', {
    name: '\u05d4\u05db\u05e8\u05d7\u05d9\u05d5\u05ea \u05d1\u05dc\u05d1\u05d3', exact: true,
  })
  if (await necessary.isVisible()) await necessary.click()
}

async function visitHome(page: Page) {
  await page.goto('/home')
  await page.waitForLoadState('networkidle')
  await dismissConsent(page)
}

async function assertOwnedWorkspaceForms(
  request: APIRequestContext,
  owned: OwnedWorkspace,
) {
  const listed = []
  for (const suffix of ['', '/trashed']) {
    const response = await request.get(`${API_BASE_URL}/open/workspaces/${owned.id}/forms${suffix}`, {
      headers: owned.headers,
    })
    expect(response.ok()).toBe(true)
    const body = await response.json()
    const rows = Array.isArray(body) ? body : body.data
    expect(Array.isArray(rows)).toBe(true)
    for (const row of rows) {
      const expected = owned.forms.find(form => form.id === row.id)
      expect(expected, 'Refusing to delete a workspace containing an unowned form').toBeTruthy()
      expect(row).toMatchObject({ id: expected!.id, title: expected!.title })
      listed.push(row.id)
    }
  }
  expect(listed.sort()).toEqual(owned.forms.map(form => form.id).sort())
}

test.afterEach(async ({ request }, testInfo) => {
  const owned = ownedWorkspaces.get(testInfo.testId)
  if (!owned) return
  const response = await request.get(`${API_BASE_URL}/open/workspaces`, { headers: owned.headers })
  expect(response.ok()).toBe(true)
  const existing = (await response.json()).find(workspace => workspace.id === owned.id)
  if (existing) {
    expect(existing.name).toBe(owned.name)
    await assertOwnedWorkspaceForms(request, owned)
    expect((await request.delete(`${API_BASE_URL}/open/workspaces/${owned.id}`, {
      headers: owned.headers,
    })).ok()).toBe(true)
  }
  for (const form of owned.forms) {
    expect((await request.get(`${API_BASE_URL}/open/forms/${form.slug}`, {
      headers: owned.headers,
    })).status()).toBe(404)
  }
  ownedWorkspaces.delete(testInfo.testId)
})

for (const width of [1440, 390]) {
  test(`account and workspace settings close without reopening at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 })
    const pageErrors: string[] = []
    const writes: string[] = []
    page.on('pageerror', error => pageErrors.push(error.message))
    await page.route(url => url.origin === new URL(API_BASE_URL).origin, async route => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      if (request.method() === 'POST' && path === '/audit/events') {
        await route.fulfill({ status: 204, body: '' })
      } else if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
        await route.continue()
      } else {
        writes.push(`${request.method()} ${path}`)
        await route.abort('blockedbyclient')
      }
    })
    await visitHome(page)

    for (const [kind, tab] of [['user', 'account'], ['workspace', 'information']]) {
      for (const closeVia of ['escape', 'button']) {
        await page.goto(`/home?${kind}-settings=${tab}&audit_view=retained`)
        const dialog = page.getByRole('dialog').filter({ has: page.locator('input[name="name"]') })
        await expect(dialog).toBeVisible()
        await expect(dialog.locator('input[name="name"]')).not.toHaveValue('')
        if (closeVia === 'escape') await page.keyboard.press('Escape')
        else await dialog.getByRole('button', { name: he.common.close, exact: true }).click()

        await expect(page.getByRole('dialog')).toHaveCount(0)
        await expect.poll(() => new URL(page.url()).searchParams.has(`${kind}-settings`)).toBe(false)
        expect(new URL(page.url()).searchParams.get('audit_view')).toBe('retained')
        await expect(page.getByTestId('dashboard-form-grid')).toBeVisible()
      }
    }
    await page.screenshot({ path: testInfo.outputPath(`settings-closed-${width}.png`), fullPage: true })
    expect(writes).toEqual([])
    expect(pageErrors).toEqual([])
  })
}

for (const [operation, width] of [
  ['delete', 1440], ['leave', 1440], ['delete', 390], ['leave', 390],
] as const) {
  test(`workspace ${operation} confirmation is accessible and retains its target after refresh at ${width}px`, async ({
    page, context, request,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 })
    const headers = await authHeaders(context)
    const response = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
    expect(response.ok()).toBe(true)
    const originals = await response.json()
    const source = originals.find(workspace => workspace.id === 1)
    expect(source).toBeTruthy()
    const run = randomUUID()
    const workspaces = [
      { ...source, name: `Scope original ${run}`, is_admin: operation === 'delete', is_readonly: false },
      { ...source, id: 91002, name: `Scope destination ${run}`, is_admin: operation === 'delete', is_readonly: false },
    ]
    let visibleWorkspaces = workspaces
    let workspaceReads = 0
    const actions: Array<{ method: string; path: string }> = []
    const blocked: string[] = []
    const pageErrors: string[] = []
    page.on('pageerror', error => pageErrors.push(error.message))
    await page.route(url => url.origin === new URL(API_BASE_URL).origin, async route => {
      const outgoing = route.request()
      const path = new URL(outgoing.url()).pathname
      if (outgoing.method() === 'GET' && path === '/open/workspaces') {
        workspaceReads += 1
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify(visibleWorkspaces) })
      } else if (
        (outgoing.method() === 'DELETE' && /^\/open\/workspaces\/\d+$/.test(path))
        || (outgoing.method() === 'POST' && /^\/open\/workspaces\/\d+\/leave$/.test(path))
      ) {
        actions.push({ method: outgoing.method(), path })
        await route.fulfill({
          status: 422, contentType: 'application/json',
          body: JSON.stringify({ message: 'Controlled scope failure; no workspace was changed.' }),
        })
      } else if (outgoing.method() === 'POST' && path === '/audit/events') {
        await route.fulfill({ status: 204, body: '' })
      } else if (['GET', 'HEAD', 'OPTIONS'].includes(outgoing.method())) {
        if (path.startsWith('/open/workspaces/91002/')) {
          const original = await route.fetch({
            url: outgoing.url().replace('/open/workspaces/91002/', '/open/workspaces/1/'),
          })
          await route.fulfill({ response: original })
        } else {
          await route.continue()
        }
      } else {
        blocked.push(`${outgoing.method()} ${path}`)
        await route.abort('blockedbyclient')
      }
    })
    await visitHome(page)
    await page.goto('/home?workspace-settings=information&workspace_id=1')
    const dialog = page.getByRole('dialog').filter({ has: page.locator('input[name="name"]') })
    await expect(dialog.locator('input[name="name"]')).toHaveValue(workspaces[0].name)
    const trigger = dialog.getByRole('button', {
      name: he.workspaces.settings.information[`${operation}_action`], exact: true,
    })
    const confirmation = page.getByRole('dialog', { name: he.common.are_you_sure, exact: true })
    for (const closeVia of ['no', 'escape', 'button']) {
      await trigger.click()
      await expect(confirmation).toBeVisible()
      for (const answer of [he.common.yes, he.common.no]) {
        const button = confirmation.getByRole('button', { name: answer, exact: true })
        await expect(button).toBeVisible()
        await expect.poll(async () => (await button.boundingBox())?.height ?? 0)
          .toBeGreaterThanOrEqual(44)
      }
      for (let index = 0; index < 4; index += 1) {
        await page.keyboard.press('Tab')
        expect(await confirmation.evaluate(element => element.contains(document.activeElement))).toBe(true)
      }
      const bounds = (await confirmation.boundingBox())!
      expect(bounds.x).toBeGreaterThanOrEqual(0)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
      expect(bounds.y).toBeGreaterThanOrEqual(0)
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(1000)
      if (closeVia === 'no') await confirmation.getByRole('button', { name: he.common.no, exact: true }).click()
      else if (closeVia === 'escape') await page.keyboard.press('Escape')
      else await confirmation.getByRole('button', { name: he.common.close, exact: true }).click()
      await expect(confirmation).toHaveCount(0)
      await expect(dialog).toBeVisible()
      await expect(trigger).toBeFocused()
      expect(actions).toEqual([])
    }

    await trigger.click()
    await expect(confirmation).toBeVisible()
    await expect(page.getByText(he.workspaces.settings.information[`${operation}_confirm`], { exact: true }))
      .toBeVisible()
    await page.screenshot({
      path: testInfo.outputPath(`${operation}-confirmation-${width}.png`), fullPage: true,
    })

    const previousReads = workspaceReads
    visibleWorkspaces = [workspaces[1]]
    await page.evaluate(() => {
      window.dispatchEvent(new Event('offline'))
      window.dispatchEvent(new Event('online'))
    })
    await expect.poll(() => workspaceReads).toBeGreaterThan(previousReads)
    await expect(page.locator('input[name="name"]')).toHaveValue(workspaces[1].name)
    await expect(confirmation).toBeVisible()
    await confirmation.getByRole('button', { name: he.common.yes, exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect.poll(() => actions.length).toBe(1)
    expect(actions).toEqual([{
      method: operation === 'delete' ? 'DELETE' : 'POST',
      path: `/open/workspaces/1${operation === 'leave' ? '/leave' : ''}`,
    }])
    await page.screenshot({ path: testInfo.outputPath(`${operation}-original-target.png`), fullPage: true })
    const unchanged = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
    expect(unchanged.ok()).toBe(true)
    expect((await unchanged.json()).map(workspace => ({ id: workspace.id, name: workspace.name })))
      .toEqual(originals.map(workspace => ({ id: workspace.id, name: workspace.name })))
    expect(blocked).toEqual([])
    expect(pageErrors).toEqual([])
  })
}

test('deleting an owned workspace removes its active and trashed uploaded forms', async ({
  page, context, request, browser, baseURL,
}, testInfo) => {
  const headers = await authHeaders(context)
  const flags = await request.get(`${API_BASE_URL}/content/feature-flags`)
  expect(flags.ok()).toBe(true)
  expect((await flags.json()).storage.local).toBe(true)
  const baseline = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
  expect(baseline.ok()).toBe(true)
  const originalWorkspaces = await baseline.json()
  const retained = originalWorkspaces.find(workspace => workspace.id === 1)
  expect(retained).toBeTruthy()
  const run = randomUUID()
  const name = `Workspace cleanup ${run}`
  const created = await request.post(`${API_BASE_URL}/open/workspaces/create`, {
    headers, data: { name, emoji: 'W' },
  })
  expect(created.ok(), await created.text()).toBe(true)
  const workspace = (await created.json()).workspace
  expect(workspace.name).toBe(name)
  expect(Number.isInteger(workspace.id) && workspace.id > 1).toBe(true)
  const owned: OwnedWorkspace = { id: workspace.id, name, headers, forms: [] }
  ownedWorkspaces.set(testInfo.testId, owned)
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  const respondent = await browser.newContext({ baseURL, locale: 'he-IL' })

  try {
    const publicPage = await respondent.newPage()
    publicPage.on('pageerror', error => pageErrors.push(error.message))
    for (const state of ['active', 'trashed']) {
      const fieldId = randomUUID()
      const title = `Workspace ${state} form ${run}`
      const fieldName = 'Owned document'
      const fileName = `${state}-${run}.txt`
      const contents = `Owned ${state} workspace upload ${run}\n`
      const successText = `Saved ${state} workspace fixture`
      const formResponse = await request.post(`${API_BASE_URL}/open/forms`, {
        headers,
        data: {
          title, workspace_id: owned.id, visibility: 'public', language: 'he',
          presentation_style: 'classic', layout_rtl: true, theme: 'default',
          width: 'centered', size: 'md', border_radius: 'small', color: '#2563eb',
          dark_mode: 'light', pdf_settings: { enabled: false },
          uppercase_labels: false, no_branding: false, transparent_background: false,
          submitted_text: successText, submit_button_text: 'Submit owned fixture',
          properties: [{
            id: fieldId, name: fieldName, type: 'files', required: true,
            multiple: true, allowed_file_types: 'txt', max_file_size: 1,
          }],
        },
      })
      expect(formResponse.ok(), await formResponse.text()).toBe(true)
      const form = (await formResponse.json()).form
      expect(form).toMatchObject({ title, workspace_id: owned.id })
      expect(Number.isInteger(form.id) && form.id > 0).toBe(true)
      owned.forms.push({ id: form.id, slug: form.slug, title })
      await publicPage.goto(`/forms/${form.slug}`)
      await publicPage.waitForLoadState('networkidle')
      await dismissConsent(publicPage)
      const field = publicPage.getByRole('button', { name: new RegExp(`^${fieldName}`) })
      const input = field.locator('input[type="file"]')
      await expect(input).toHaveAttribute('multiple', '')
      const uploaded = publicPage.waitForResponse(response =>
        new URL(response.url()).pathname === '/upload-file' && response.request().method() === 'POST',
      )
      await input.setInputFiles({ name: fileName, mimeType: 'text/plain', buffer: Buffer.from(contents) })
      const upload = await uploaded
      expect(upload.ok()).toBe(true)
      const { uuid } = await upload.json()
      await expect(field.locator(`[title="${fileName}"]`)).toBeVisible()
      const answered = publicPage.waitForResponse(response =>
        new URL(response.url()).pathname === `/forms/${form.slug}/answer`
        && response.request().method() === 'POST',
      )
      await publicPage.getByRole('button', { name: 'Submit owned fixture', exact: true }).click()
      expect((await answered).ok()).toBe(true)
      await expect(publicPage.getByText(successText, { exact: true })).toBeVisible()
      const submissions = await request.get(`${API_BASE_URL}/open/forms/${form.id}/submissions`, { headers })
      expect(submissions.ok()).toBe(true)
      const rows = (await submissions.json()).data
      expect(rows).toHaveLength(1)
      const saved = rows[0].data[fieldId][0]
      expect(saved.file_name).toBe(`${fileName.slice(0, -4)}_${uuid}.txt`)
      expect(new URL(saved.file_url).origin).toBe(new URL(API_BASE_URL).origin)
      const download = await request.get(saved.file_url, { headers })
      expect(download.ok()).toBe(true)
      expect((await download.body()).toString()).toBe(contents)
      if (state === 'trashed') {
        expect((await request.delete(`${API_BASE_URL}/open/forms/${form.id}`, { headers })).ok()).toBe(true)
      }
    }
    await assertOwnedWorkspaceForms(request, owned)
    const proof = { workspace_id: owned.id, name, forms: owned.forms }
    await testInfo.attach('owned-workspace-fixture', {
      body: JSON.stringify(proof, null, 2), contentType: 'application/json',
    })
    console.log(`Owned workspace fixture: ${JSON.stringify(proof)}`)
    await visitHome(page)
    await page.goto(`/home?workspace_id=${owned.id}&workspace-settings=information`)
    const information = page.getByRole('dialog').filter({ has: page.locator('input[name="name"]') })
    await expect(information.locator('input[name="name"]')).toHaveValue(name)
    await information.getByRole('button', {
      name: he.workspaces.settings.information.delete_action, exact: true,
    }).click()
    await expect(page.getByText(he.workspaces.settings.information.delete_confirm, { exact: true })).toBeVisible()
    const deleted = page.waitForResponse(response =>
      new URL(response.url()).pathname === `/open/workspaces/${owned.id}`
      && response.request().method() === 'DELETE',
    )
    await page.getByRole('button', { name: he.common.yes, exact: true }).click()
    expect((await deleted).ok()).toBe(true)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByTestId('dashboard-form-grid')).toBeVisible()
    await expect(page.getByRole('button', { name: he.dashboard.workspace.switch, exact: true }))
      .toContainText(retained.name)
    const remaining = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
    expect(remaining.ok()).toBe(true)
    expect((await remaining.json()).map(workspace => ({ id: workspace.id, name: workspace.name })))
      .toEqual(originalWorkspaces.map(workspace => ({ id: workspace.id, name: workspace.name })))
    for (const form of owned.forms) {
      expect((await request.get(`${API_BASE_URL}/forms/${form.slug}`)).status()).toBe(404)
    }
    await page.screenshot({ path: testInfo.outputPath('workspace-deleted.png'), fullPage: true })
    expect(pageErrors).toEqual([])
  } finally {
    await respondent.close()
  }
})

type InformationOperation = 'update' | 'delete' | 'leave'
type SaveOutcome = 'success' | 'error'
const departureAcknowledgement = 'Controlled workspace departure completed.'
const sourceValidationFailure = 'Controlled source-workspace validation failure.'

async function prepareInformation(
  page: Page,
  context: BrowserContext,
  request: APIRequestContext,
  operation: InformationOperation,
) {
  const headers = await authHeaders(context)
  const listed = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
  expect(listed.ok()).toBe(true)
  const originals = await listed.json()
  const source = originals.find(workspace => workspace.id === 1)
  expect(source).toBeTruthy()
  const marker = randomUUID()
  const workspaces = [
    { ...source, name: `Information source ${marker}`, is_admin: operation !== 'leave', is_readonly: false },
    { ...source, id: 91002, name: `Information destination ${marker}`, is_admin: operation !== 'leave', is_readonly: false },
  ]
  let visibleWorkspaces = workspaces
  let workspaceReads = 0
  let saveOutcome: SaveOutcome = 'error'
  let nextGate: Promise<void> | null = null
  let nextReadGate: Promise<void> | null = null
  const releases: Array<() => void> = []
  const actions: Array<{ method: string; path: string; data?: { name: string; emoji: string } }> = []
  const unexpectedWrites: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  await page.route(url => url.origin === new URL(API_BASE_URL).origin, async route => {
    const outgoing = route.request()
    const path = new URL(outgoing.url()).pathname
    const method = outgoing.method()
    if (method === 'GET' && path === '/open/workspaces') {
      workspaceReads++
      const snapshot = structuredClone(visibleWorkspaces)
      const gate = nextReadGate
      nextReadGate = null
      if (gate) await gate
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(snapshot) })
      return
    }
    const target = path.match(/^\/open\/workspaces\/(1|91002)(\/leave)?$/)
    const mutation = target && (
      (['PUT', 'DELETE'].includes(method) && !target[2])
      || (method === 'POST' && target[2] === '/leave')
    )
    if (mutation) {
      const id = Number(target[1])
      const data = method === 'PUT' ? outgoing.postDataJSON() : undefined
      actions.push({ method, path, ...(data ? { data } : {}) })
      const gate = nextGate
      nextGate = null
      if (gate) await gate
      if (method === 'PUT') {
        if (saveOutcome === 'error') {
          await route.fulfill({
            status: 422, contentType: 'application/json',
            body: JSON.stringify({ message: 'Controlled update failure', errors: { name: [sourceValidationFailure] } }),
          })
        } else {
          const workspace = workspaces.find(workspace => workspace.id === id)!
          workspace.name = data.name
          workspace.icon = data.emoji
          await route.fulfill({
            contentType: 'application/json',
            body: JSON.stringify({ type: 'success', workspace }),
          })
        }
      } else {
        visibleWorkspaces = visibleWorkspaces.filter(workspace => workspace.id !== id)
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ type: 'success', message: departureAcknowledgement }),
        })
      }
      return
    }
    if (method === 'POST' && path === '/audit/events') {
      await route.fulfill({ status: 204, body: '' })
    } else if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      if (path.startsWith('/open/workspaces/91002/')) {
        const original = await route.fetch({
          url: outgoing.url().replace('/open/workspaces/91002/', '/open/workspaces/1/'),
        })
        await route.fulfill({ response: original })
      } else {
        await route.continue()
      }
    } else {
      unexpectedWrites.push(`${method} ${path}`)
      await route.abort('blockedbyclient')
    }
  })
  await page.goto('/home?audit_view=preserved')
  await page.waitForLoadState('networkidle')
  await dismissConsent(page)
  const switcher = page.getByRole('button', { name: he.dashboard.workspace.switch, exact: true })
  const settings = page.getByRole('button', { name: he.dashboard.workspace.settings, exact: true })
  await switcher.click()
  await settings.click()
  const dialog = page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: he.workspaces.settings.information.title, exact: true }),
  })
  const name = dialog.locator('input[name="name"]')
  const save = dialog.getByRole('button', { name: he.workspaces.settings.information.save, exact: true })
  await expect(name).toHaveValue(workspaces[0].name)

  return {
    dialog, name, save, switcher, actions,
    sourceName: workspaces[0].name,
    destinationName: workspaces[1].name,
    holdNextMutation: () => {
      let release: () => void = () => { throw new Error('No held information mutation') }
      nextGate = new Promise<void>(resolve => { release = resolve })
      releases.push(release)
      return release
    },
    setSaveOutcome: (outcome: SaveOutcome) => { saveOutcome = outcome },
    holdWorkspaceRefresh: async () => {
      let release: () => void = () => { throw new Error('No held workspace read') }
      nextReadGate = new Promise<void>(resolve => { release = resolve })
      releases.push(release)
      const previousReads = workspaceReads
      await page.evaluate(() => {
        window.dispatchEvent(new Event('offline'))
        window.dispatchEvent(new Event('online'))
      })
      await expect.poll(() => workspaceReads).toBeGreaterThan(previousReads)
      return async () => {
        const completed = page.waitForResponse(response =>
          response.request().method() === 'GET'
          && new URL(response.url()).pathname === '/open/workspaces',
        )
        release()
        await (await completed).finished()
      }
    },
    refreshToDestination: async () => {
      const previousReads = workspaceReads
      visibleWorkspaces = [workspaces[1]]
      await page.evaluate(() => {
        window.dispatchEvent(new Event('offline'))
        window.dispatchEvent(new Event('online'))
      })
      await expect.poll(() => workspaceReads).toBeGreaterThan(previousReads)
      await expect(name).toHaveValue(workspaces[1].name)
    },
    reopenDestination: async () => {
      await dialog.getByRole('button', { name: he.common.close, exact: true }).click()
      await expect(dialog).toHaveCount(0)
      await switcher.click()
      await page.getByRole('button', { name: new RegExp(`${workspaces[1].name}$`) }).click()
      await expect(switcher).toContainText(workspaces[1].name)
      await settings.click()
      await expect(name).toHaveValue(workspaces[1].name)
    },
    confirmDeparture: async () => {
      if (operation === 'update') throw new Error('The update fixture cannot confirm a departure')
      await dialog.getByRole('button', {
        name: he.workspaces.settings.information[`${operation}_action`], exact: true,
      }).click()
      await page.getByRole('dialog', { name: he.common.are_you_sure, exact: true })
        .getByRole('button', { name: he.common.yes, exact: true }).click()
      await expect.poll(() => actions.length).toBe(1)
      await expect(name).toBeVisible()
    },
    waitForAcknowledgement: async () => {
      const message = operation === 'delete' ? departureAcknowledgement
        : operation === 'leave' ? he.workspaces.settings.information.left
          : he.workspaces.settings.information[saveOutcome === 'success' ? 'saved' : 'save_error']
      await expect(page.getByText(message, { exact: true })).toBeVisible()
    },
    dispose: async () => {
      releases.forEach(release => release())
      const unchanged = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
      expect(unchanged.ok()).toBe(true)
      expect((await unchanged.json()).map(workspace => ({ id: workspace.id, name: workspace.name, icon: workspace.icon })))
        .toEqual(originals.map(workspace => ({ id: workspace.id, name: workspace.name, icon: workspace.icon })))
      expect(unexpectedWrites).toEqual([])
      expect(pageErrors).toEqual([])
    },
  }
}

const informationTest = test.extend<{
  informationOperation: InformationOperation
  information: Awaited<ReturnType<typeof prepareInformation>>
}>({
  informationOperation: ['update', { option: true }],
  information: async ({ page, context, request, informationOperation }, use) => {
    const information = await prepareInformation(page, context, request, informationOperation)
    try {
      await use(information)
    } finally {
      await information.dispose()
    }
  },
})

informationTest('information saves target the displayed workspace after a background workspace change', async ({
  information,
}) => {
  await information.refreshToDestination()
  await information.name.fill('Destination information draft')
  await information.save.click()
  await expect.poll(() => information.actions.length).toBe(1)
  expect(information.actions[0]).toMatchObject({
    method: 'PUT', path: '/open/workspaces/91002', data: { name: 'Destination information draft' },
  })
  await information.waitForAcknowledgement()
})

informationTest('an older workspace-list response cannot undo an acknowledged information save', async ({
  page, information,
}) => {
  information.setSaveOutcome('success')
  const finishRead = await information.holdWorkspaceRefresh()
  await information.name.fill('Persisted information name')
  await information.save.click()
  await information.waitForAcknowledgement()
  await expect(information.name).toHaveValue('Persisted information name')
  await finishRead()
  await information.name.focus()
  await page.keyboard.press('Tab')

  await expect(information.name).toHaveValue('Persisted information name')
})

for (const outcome of ['success', 'error'] as const) {
  informationTest(`an earlier information save ${outcome} cannot change destination form state`, async ({ information }) => {
    information.setSaveOutcome(outcome)
    const release = information.holdNextMutation()
    await information.name.fill('Source information draft')
    await information.save.click()
    await expect.poll(() => information.actions.length).toBe(1)
    expect(information.actions[0].path).toBe('/open/workspaces/1')
    await information.refreshToDestination()
    await information.name.fill('Destination information draft')
    await expect(information.save).toBeEnabled()
    release()
    await information.waitForAcknowledgement()

    await expect(information.name).toHaveValue('Destination information draft')
    await expect(information.name).not.toHaveAttribute('aria-invalid', 'true')
    await expect(information.dialog.getByText(sourceValidationFailure, { exact: true })).toHaveCount(0)
    await expect(information.save).toBeEnabled()
  })
}

for (const operation of ['delete', 'leave'] as const) {
  informationTest.describe(`${operation} information completion`, () => {
    informationTest.use({ informationOperation: operation })

    informationTest(`an older workspace-list response cannot restore a workspace after ${operation}`, async ({
      page, information,
    }) => {
      const finishRead = await information.holdWorkspaceRefresh()
      const releaseMutation = information.holdNextMutation()
      await information.confirmDeparture()
      releaseMutation()
      await information.waitForAcknowledgement()
      await expect(information.dialog).toHaveCount(0)
      await finishRead()
      await information.switcher.click()

      await expect(page.getByRole('button', { name: new RegExp(`${information.sourceName}$`) })).toHaveCount(0)
      await expect(information.switcher).toContainText(information.destinationName)
    })

    for (const reopen of [false, true]) {
      informationTest(`a late ${operation} preserves an editable destination view with reopen=${reopen}`, async ({
        page, information,
      }) => {
        const release = information.holdNextMutation()
        await information.confirmDeparture()
        expect(information.actions[0].path).toBe(`/open/workspaces/1${operation === 'leave' ? '/leave' : ''}`)
        if (reopen) await information.reopenDestination()
        else await information.refreshToDestination()
        await information.name.fill('Destination information draft')
        release()
        await information.waitForAcknowledgement()
        await expect(information.name).toHaveValue('Destination information draft')

        await information.name.fill('Continued destination draft')
        await information.save.click()
        await expect.poll(() => information.actions.length).toBe(2)
        expect(information.actions[1]).toMatchObject({
          method: 'PUT', path: '/open/workspaces/91002', data: { name: 'Continued destination draft' },
        })
        expect(new URL(page.url()).searchParams.get('audit_view')).toBe('preserved')
        await expect(information.dialog).toBeVisible()
      })
    }

    informationTest(`an ordinary successful ${operation} still closes settings and selects the remaining workspace`, async ({
      page, information,
    }) => {
      const release = information.holdNextMutation()
      await information.confirmDeparture()
      release()
      await information.waitForAcknowledgement()

      await expect(information.dialog).toHaveCount(0)
      await expect.poll(() => {
        const url = new URL(page.url())
        return `${url.pathname}${url.search}`
      }).toBe('/home')
      await expect(information.switcher).toContainText(information.destinationName)
    })
  })
}
