import { test as base, expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import he from '../../i18n/lang/he.json' with { type: 'json' }

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || 'http://127.0.0.1:8089'
type Workspace = { id: number; name: string; [key: string]: unknown }
type Folder = { id: number; name: string; color: string; position: number; forms_count: number }
type FormRow = {
  id: number
  title: string
  slug: string
  workspace_id: number
  folder_id: number | null
  visibility: string
  [key: string]: unknown
}
type ListPayload = {
  data: FormRow[]
  folders: Folder[]
  meta: Record<string, unknown>
  [key: string]: unknown
}
type Action = { method: string; path: string; body: Record<string, unknown> | null }

function gate() {
  let release!: () => void
  const promise = new Promise<void>(resolve => { release = resolve })
  return { promise, release }
}

async function makeFixture(page: Page, context: BrowserContext, request: APIRequestContext, baseURL: string, pageSize = 0) {
  expect(['127.0.0.1', 'localhost']).toContain(new URL(baseURL).hostname)
  expect(['127.0.0.1', 'localhost']).toContain(new URL(API_BASE_URL).hostname)
  const login = await request.post(`${API_BASE_URL}/login`, {
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
    headers: { Accept: 'application/json' },
  })
  expect(login.ok()).toBe(true)
  const { token } = await login.json()
  const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` }
  await context.addCookies([{ name: 'opnform_token', value: token, url: baseURL }])

  const workspaceResponse = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
  expect(workspaceResponse.ok()).toBe(true)
  const originals: Workspace[] = await workspaceResponse.json()
  const source = originals.find(workspace => workspace.id === 1)
  if (!source) throw new Error('The established local audit workspace is unavailable')
  const listResponse = await request.get(`${API_BASE_URL}/open/workspaces/1/forms`, { headers })
  expect(listResponse.ok()).toBe(true)
  const originalList: ListPayload = await listResponse.json()
  if (!Array.isArray(originalList.data) || !originalList.data.length) {
    throw new Error('A real local list response is required for the browser fixture')
  }

  const run = randomUUID().slice(0, 8)
  const workspaces = [
    { ...source, name: `Folder source ${run}`, is_admin: true, is_readonly: false },
    { ...source, id: 91002, name: `Folder destination ${run}`, is_admin: true, is_readonly: false },
  ]
  const folder = { id: 910011, name: `Folder A ${run}`, color: 'brand', position: 1, forms_count: 1 }
  const destinationFolder = { ...folder, id: 910021, name: `Folder B ${run}`, color: 'rose' }
  const foldersByWorkspace = new Map<number, Folder[]>([[1, [folder]], [91002, [destinationFolder]]])
  const forms = [1, 2].map(index => ({
    ...originalList.data[0],
    id: 910100 + index,
    workspace_id: 1,
    title: `Folder audit form ${index} ${run}`,
    slug: `folder-audit-${run}-${index}`,
    visibility: 'public',
    folder_id: index === 1 ? folder.id : null,
    logo_picture: null,
    cover_picture: null,
  }))
  const destinationForm = {
    ...forms[0], id: 920101, workspace_id: 91002,
    title: `Destination form ${run}`, slug: `folder-destination-${run}`, folder_id: destinationFolder.id,
  }
  const rowsByWorkspace = new Map<number, FormRow[]>([[1, forms], [91002, [destinationForm]]])
  const actions: Action[] = []
  const reads: string[] = []
  const blocked: string[] = []
  const pageErrors: string[] = []
  const createGate = gate()
  const sourceGate = gate()
  const destinationGate = gate()
  const bulkGate = gate()
  const state = {
    holdCreate: false, failCreate: false, failDelete: false,
    holdSource: false, holdDestination: false, holdBulk: false,
    holdNextSourceRead: false,
  }
  page.on('pageerror', error => pageErrors.push(error.message))

  // All form/folder/workspace changes below are browser-local responses, never API writes.
  await page.route('**/*', async route => {
    const outgoing = route.request()
    const url = new URL(outgoing.url())
    const method = outgoing.method()
    const path = url.pathname
    if (![new URL(baseURL).origin, new URL(API_BASE_URL).origin].includes(url.origin)) {
      await route.abort('blockedbyclient')
      return
    }
    if (url.origin !== new URL(API_BASE_URL).origin) {
      await route.continue()
      return
    }
    const json = (body: unknown, status = 200) => route.fulfill({
      status, contentType: 'application/json', body: JSON.stringify(body),
    })
    if (method === 'GET' && path === '/open/workspaces') {
      await json(workspaces)
      return
    }
    const detail = path.match(/^\/open\/workspaces\/(\d+)$/)
    if (method === 'GET' && detail && workspaces.some(workspace => workspace.id === Number(detail[1]))) {
      await json(workspaces.find(workspace => workspace.id === Number(detail[1])))
      return
    }
    const list = path.match(/^\/open\/workspaces\/(\d+)\/forms$/)
    if (method === 'GET' && list && rowsByWorkspace.has(Number(list[1]))) {
      const workspaceId = Number(list[1])
      reads.push(outgoing.url())
      if (workspaceId === 1 && state.holdNextSourceRead) {
        state.holdNextSourceRead = false
        await sourceGate.promise
      }
      if (workspaceId === 1 && state.holdSource) await sourceGate.promise
      if (workspaceId === 91002 && state.holdDestination) await destinationGate.promise
      const rows = rowsByWorkspace.get(workspaceId)!
      const folderId = url.searchParams.get('folder_id')
      const search = (url.searchParams.get('search') || '').toLowerCase()
      const visible = rows.filter(row => (folderId === null || row.folder_id === Number(folderId))
        && row.title.toLowerCase().includes(search))
      const currentPage = Number(url.searchParams.get('page') || 1)
      await json({
        ...originalList,
        data: pageSize ? visible.slice((currentPage - 1) * pageSize, currentPage * pageSize) : visible,
        folders: foldersByWorkspace.get(workspaceId),
        counts: { all: rows.length, public: rows.length, draft: 0 },
        stats: { forms: rows.length, submissions: 0, views: 0 },
        meta: {
          ...originalList.meta, current_page: currentPage,
          last_page: pageSize ? Math.max(1, Math.ceil(visible.length / pageSize)) : 1,
          total: visible.length,
        },
      })
      return
    }
    const folderPath = path.match(/^\/open\/workspaces\/(\d+)\/folders(?:\/(\d+))?$/)
    if (folderPath && foldersByWorkspace.has(Number(folderPath[1]))) {
      const workspaceId = Number(folderPath[1])
      const current = foldersByWorkspace.get(workspaceId)!
      const folderId = folderPath[2] ? Number(folderPath[2]) : null
      if (method === 'GET' && folderId === null) {
        await json(current)
        return
      }
      const body: Record<string, unknown> | null = outgoing.postData() ? outgoing.postDataJSON() : null
      actions.push({ method, path, body })
      if (method === 'POST' && folderId === null) {
        if (state.holdCreate) await createGate.promise
        if (state.failCreate) {
          await json({ message: 'Controlled folder save failure' }, 503)
          return
        }
        if (typeof body?.name !== 'string' || typeof body.color !== 'string') {
          throw new Error('Unexpected folder creation payload')
        }
        const created = { id: 910099, name: body.name, color: body.color, position: 2, forms_count: 0 }
        foldersByWorkspace.set(workspaceId, [...current, created])
        await json(created, 201)
        return
      }
      if (method === 'PUT' && folderId !== null) {
        const existing = current.find(item => item.id === folderId)
        if (!existing || typeof body?.name !== 'string' || typeof body.color !== 'string') {
          await json({ message: 'Unknown virtual folder update target' }, 422)
          return
        }
        const updated = { ...existing, name: body.name, color: body.color }
        foldersByWorkspace.set(workspaceId, current.map(item => item.id === folderId ? updated : item))
        await json(updated)
        return
      }
      if (method === 'DELETE' && folderId !== null) {
        if (state.failDelete || !current.some(item => item.id === folderId)) {
          await json({ message: 'Controlled folder deletion failure' }, 422)
          return
        }
        foldersByWorkspace.set(workspaceId, current.filter(item => item.id !== folderId))
        await json({ message: 'Folder deleted' })
        return
      }
    }
    const bulk = path.match(/^\/open\/forms\/bulk\/(\d+)$/)
    if (method === 'POST' && bulk && rowsByWorkspace.has(Number(bulk[1]))) {
      const body: Record<string, unknown> = outgoing.postDataJSON()
      actions.push({ method, path, body })
      if (!Array.isArray(body.ids) || typeof body.action !== 'string') throw new Error('Unexpected bulk payload')
      if (state.holdBulk) await bulkGate.promise
      const workspaceId = Number(bulk[1])
      const rows = rowsByWorkspace.get(workspaceId)!
      const ids = body.ids
      if (!ids.every(id => rows.some(row => row.id === id))) {
        await json({ message: 'Unknown virtual bulk target' }, 422)
        return
      }
      if (body.action === 'trash') rowsByWorkspace.set(workspaceId, rows.filter(row => !ids.includes(row.id)))
      await json({ updated: ids.length, failed: [] })
      return
    }
    if (method === 'POST' && path === '/audit/events') {
      await route.fulfill({ status: 204, body: '' })
      return
    }
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      if (path.startsWith('/open/workspaces/91002/')) {
        const original = await route.fetch({ url: outgoing.url().replace('/open/workspaces/91002/', '/open/workspaces/1/') })
        await route.fulfill({ response: original })
      } else {
        await route.continue()
      }
      return
    }
    blocked.push(`${method} ${path}`)
    await route.abort('blockedbyclient')
  })

  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/home')
  await page.waitForLoadState('networkidle')
  const necessary = page.getByRole('button', { name: '\u05d4\u05db\u05e8\u05d7\u05d9\u05d5\u05ea \u05d1\u05dc\u05d1\u05d3', exact: true })
  if (await necessary.isVisible()) await necessary.click()
  await expect(page.getByTestId('dashboard-form-grid')).toContainText(forms[0].title)

  return {
    folder, forms, destinationForm, workspaces, state, actions, reads, blocked, pageErrors,
    releaseCreate: createGate.release,
    releaseBulk: bulkGate.release,
    releaseSource: sourceGate.release,
    releaseDestination: destinationGate.release,
    releaseAll: () => { createGate.release(); bulkGate.release(); sourceGate.release(); destinationGate.release() },
  }
}

const test = base.extend<{ folders: Awaited<ReturnType<typeof makeFixture>>; pageSize: number }>({
  pageSize: [0, { option: true }],
  folders: [async ({ page, context, request, baseURL, pageSize }, use) => {
    if (!baseURL) throw new Error('A worktree-specific browser URL is required')
    const fixture = await makeFixture(page, context, request, baseURL, pageSize)
    try {
      await use(fixture)
    } finally {
      fixture.releaseAll()
      expect(fixture.blocked).toEqual([])
      expect(fixture.pageErrors).toEqual([])
    }
  }, { auto: true }],
})
test.setTimeout(90_000)
test.use({ actionTimeout: 15_000 })

async function openFolders(page: Page, label = he.dashboard.folders.label) {
  await page.getByRole('button', { name: label, exact: true }).click()
  await expect(page.getByRole('button', { name: he.dashboard.folders.all_forms, exact: true })).toBeVisible()
}

function editor(page: Page, editing = false) {
  return page.getByRole('dialog').filter({
    has: page.getByRole('heading', {
      name: editing ? he.dashboard.folders.edit_title : he.dashboard.folders.create_title, exact: true,
    }),
  })
}

async function openCreate(page: Page) {
  await openFolders(page)
  await page.getByRole('button', { name: he.dashboard.folders.new, exact: true }).click()
  await expect(editor(page)).toBeVisible()
  return editor(page)
}

async function folderAction(page: Page, folder: Folder, action: 'rename' | 'delete') {
  await openFolders(page)
  const row = page.getByRole('button', { name: new RegExp(folder.name) }).locator('..')
  await row.hover()
  await row.getByRole('button', { name: he.dashboard.folders[action], exact: true }).click()
}

async function switchWorkspace(page: Page, workspace: Workspace) {
  const switcher = page.getByRole('button', { name: he.dashboard.workspace.switch, exact: true })
  await switcher.click()
  const choice = page.getByRole('button', { name: new RegExp(workspace.name) })
  await choice.click()
  await expect(switcher).toContainText(workspace.name)
  if (await choice.isVisible()) await switcher.click()
  await expect(choice).toBeHidden()
}

function selection(page: Page, form: FormRow) {
  return page.getByRole('checkbox', { name: he.dashboard.bulk.select_form.replace('{title}', form.title), exact: true })
}

async function setSelected(page: Page, form: FormRow, selected = true) {
  await selection(page, form).hover()
  await selection(page, form).setChecked(selected)
}

test.describe('paginated folder refresh', () => {
  test.use({ pageSize: 1 })

  for (const changeFilters of [false, true]) {
    test(`retains both original pages ${changeFilters ? 'after filters change' : 'without a filter change'}`, async ({ page, folders }) => {
      const cards = page.getByTestId('dashboard-form-card')
      const search = page.getByRole('textbox', { name: he.dashboard.forms.search_placeholder, exact: true })
      await expect(cards).toHaveCount(1)
      await page.getByTestId('dashboard-load-more').click()
      await expect(cards).toHaveCount(2)
      await folderAction(page, folders.folder, 'rename')
      const dialog = editor(page, true)
      await dialog.getByRole('textbox').fill('Updated folder for pagination')
      folders.state.holdNextSourceRead = true
      await dialog.getByRole('button', { name: he.dashboard.folders.save, exact: true }).click()
      await expect.poll(() => folders.state.holdNextSourceRead).toBe(false)
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
      if (changeFilters) {
        await search.fill(folders.forms[1].title)
        await expect(cards).toHaveCount(1)
        await expect(cards.first()).toContainText(folders.forms[1].title)
      }

      if (changeFilters) {
        // The abandoned query is now canceled; its cached pages remain intact.
        folders.releaseSource()
        await search.fill('')
      } else {
        const nextPage = page.waitForResponse(reply => {
          const url = new URL(reply.url())
          return reply.request().method() === 'GET' && url.pathname === '/open/workspaces/1/forms'
            && url.searchParams.get('page') === '2'
        })
        folders.releaseSource()
        const reply = await nextPage
        await reply.finished()
        expect(new URL(reply.url()).searchParams.get('search')).toBeNull()
      }
      await expect(page.getByText(he.dashboard.folders.updated, { exact: true }).first()).toBeAttached()
      await expect(cards).toHaveCount(2)
      for (const form of folders.forms) {
        await expect(page.getByTestId('dashboard-form-grid')).toContainText(form.title)
      }
    })
  }
})

test('a current-view folder creation refreshes the visible organizer', async ({ page, folders }) => {
  const dialog = await openCreate(page)
  await dialog.getByRole('textbox').fill('Current folder control')
  await dialog.getByRole('button', { name: he.dashboard.folders.save, exact: true }).click()
  await expect(dialog).toBeHidden()
  await openFolders(page)
  await expect(page.getByText('Current folder control', { exact: true })).toBeVisible()
  expect(folders.actions).toEqual([{
    method: 'POST', path: '/open/workspaces/1/folders', body: { name: 'Current folder control', color: 'brand' },
  }])
})

for (const width of [1440, 390]) {
  for (const kind of ['create', 'move'] as const) {
    test(`${kind} folder dialog has an accessible title at ${width}px`, async ({ page, folders }, testInfo) => {
      await page.setViewportSize({ width, height: 1000 })
      if (kind === 'create') await openCreate(page)
      else {
        await setSelected(page, folders.forms[0])
        await page.getByRole('button', { name: he.dashboard.bulk.move, exact: true }).click()
      }
      const title = kind === 'create' ? he.dashboard.folders.create_title : he.dashboard.move.title
      const dialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
      await expect(dialog).toBeVisible()
      await expect.soft(dialog).toHaveAccessibleName(title)
      await expect(dialog).toHaveCSS('opacity', '1')
      const bounds = (await dialog.boundingBox())!
      expect(bounds.x).toBeGreaterThanOrEqual(0)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
      await page.screenshot({
        path: testInfo.outputPath(`${kind}-folder-${width}.png`), fullPage: true, animations: 'disabled',
      })
    })
  }
}

test('folder names and color choices have Hebrew accessible labels', async ({ page }) => {
  const dialog = await openCreate(page)
  await expect.soft(dialog.getByRole('textbox')).toHaveAccessibleName(he.dashboard.folders.name_label)
  const colors = dialog.locator('button[aria-pressed]')
  expect(await colors.count()).toBe(7)
  for (const label of await colors.evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label')))) {
    expect.soft(label).toMatch(/[\u05d0-\u05ea]/)
  }
})

for (const failure of [false, true]) {
  test(`a dismissed create request cannot ${failure ? 'mark a new draft as failed' : 'close a new edit draft'}`, async ({ page, folders }) => {
    folders.state.holdCreate = true
    folders.state.failCreate = failure
    const first = await openCreate(page)
    await first.getByRole('textbox').fill('Earlier submitted draft')
    await first.getByRole('button', { name: he.dashboard.folders.save, exact: true }).click()
    await expect.poll(() => folders.actions.length).toBe(1)
    await page.keyboard.press('Escape')
    await expect(first).toBeHidden()

    await folderAction(page, folders.folder, 'rename')
    const next = editor(page, true)
    await next.getByRole('textbox').fill('New unsaved edit')
    const response = page.waitForResponse(reply => reply.request().method() === 'POST'
      && new URL(reply.url()).pathname === '/open/workspaces/1/folders')
    folders.releaseCreate()
    await (await response).finished()
    await expect(page.getByText(
      failure ? he.dashboard.folders.error : new RegExp(`${he.dashboard.folders.created}|${he.dashboard.folders.updated}`),
      { exact: true },
    ).first()).toBeAttached()

    await expect(next).toHaveAttribute('data-state', 'open')
    await expect(next).toBeVisible()
    await expect(next.getByRole('textbox')).toHaveValue('New unsaved edit')
    await expect(next.getByText(he.dashboard.folders.error, { exact: true })).toHaveCount(0)
  })
}

test('an earlier folder save does not disable a newly opened draft', async ({ page, folders }) => {
  folders.state.holdCreate = true
  const first = await openCreate(page)
  await first.getByRole('textbox').fill('Earlier submitted draft')
  await first.getByRole('button', { name: he.dashboard.folders.save, exact: true }).click()
  await expect.poll(() => folders.actions.length).toBe(1)
  await page.keyboard.press('Escape')
  await expect(first).toBeHidden()
  await folderAction(page, folders.folder, 'rename')
  await editor(page, true).getByRole('textbox').fill('Independent draft')
  await expect(editor(page, true).getByRole('button', { name: he.dashboard.folders.save, exact: true })).toBeEnabled()
})

test('a pending folder save cannot silently discard further field changes', async ({ page, folders }) => {
  folders.state.holdCreate = true
  const dialog = await openCreate(page)
  const input = dialog.getByRole('textbox')
  await input.fill('Submitted original')
  await dialog.getByRole('button', { name: he.dashboard.folders.save, exact: true }).click()
  await expect.poll(() => folders.actions.length).toBe(1)
  const editable = await input.isEditable()

  // A pending save must freeze fields or preserve any edits entered after submission.
  if (editable) {
    await input.fill('Further unsaved edits')
    await dialog.locator('button[aria-pressed]').nth(4).click()
  } else {
    for (const button of await dialog.locator('button[aria-pressed]').all()) await expect(button).toBeDisabled()
  }
  expect(folders.actions[0].body).toEqual({ name: 'Submitted original', color: 'brand' })
  const response = page.waitForResponse(reply => reply.request().method() === 'POST'
    && new URL(reply.url()).pathname === '/open/workspaces/1/folders')
  folders.releaseCreate()
  await (await response).finished()
  await expect(page.getByText(he.dashboard.folders.created, { exact: true }).first()).toBeAttached()
  if (editable) {
    await expect(dialog).toHaveAttribute('data-state', 'open')
    await expect(input).toHaveValue('Further unsaved edits')
  } else {
    await expect(dialog).toBeHidden()
  }
})

test('folder deletion failures show an error instead of silently doing nothing', async ({ page, folders }) => {
  folders.state.failDelete = true
  await folderAction(page, folders.folder, 'delete')
  await expect(page.getByRole('button', { name: he.dashboard.folders.all_forms, exact: true })).toBeHidden()
  await page.getByRole('button', { name: he.dashboard.folders.delete, exact: true }).click()
  await expect.poll(() => folders.actions.length).toBe(1)
  await expect(page.getByText(he.common.error, { exact: true })).toBeVisible()
})

test('a failed current folder save announces its inline error inside the modal', async ({ page, folders }) => {
  folders.state.failCreate = true
  const dialog = await openCreate(page)
  await dialog.getByRole('textbox').fill('Controlled failing save')
  await dialog.getByRole('button', { name: he.dashboard.folders.save, exact: true }).click()
  await expect(dialog.getByText(he.dashboard.folders.error, { exact: true })).toBeVisible()
  await expect(dialog.getByRole('alert')).toContainText(he.dashboard.folders.error)
})

for (const warm of [false, true]) {
  test(`folder deletion rejects a stale confirmation when the destination is ${warm ? 'previously visited' : 'newly visited'}`, async ({ page, folders }) => {
    if (warm) {
      await switchWorkspace(page, folders.workspaces[1])
      await expect(page.getByTestId('dashboard-form-grid')).toContainText(folders.destinationForm.title)
      await switchWorkspace(page, folders.workspaces[0])
      await expect(page.getByTestId('dashboard-form-grid')).toContainText(folders.forms[0].title)
    }
    await folderAction(page, folders.folder, 'delete')
    await switchWorkspace(page, folders.workspaces[1])
    await page.locator('[data-formy-toast-region]')
      .getByRole('button', { name: he.dashboard.folders.delete, exact: true }).click()
    await expect(page.getByText(he.dashboard.folders.delete_error, { exact: true })).toBeVisible()
    expect(folders.actions).toEqual([])

    await switchWorkspace(page, folders.workspaces[0])
    await expect(page.getByTestId('dashboard-form-grid')).toContainText(folders.forms[0].title)
    await folderAction(page, folders.folder, 'delete')
    await page.locator('[data-formy-toast-region]')
      .getByRole('button', { name: he.dashboard.folders.delete, exact: true }).click()
    await expect.poll(() => folders.actions.length).toBe(1)
    expect(folders.actions[0]).toMatchObject({ method: 'DELETE', path: `/open/workspaces/1/folders/${folders.folder.id}` })
  })
}

test('a workspace switch clears the old folder and hides foreign placeholder rows', async ({ page, folders }) => {
  await openFolders(page)
  await page.getByRole('button', { name: new RegExp(folders.folder.name) }).click()
  await expect(page.getByTestId('dashboard-form-grid')).toContainText(folders.forms[0].title)
  folders.state.holdDestination = true
  await switchWorkspace(page, folders.workspaces[1])
  await expect(page.getByText(folders.forms[0].title, { exact: true })).toHaveCount(0)
  await expect.poll(() => folders.reads.some(url => new URL(url).pathname === '/open/workspaces/91002/forms')).toBe(true)
  const requests = folders.reads.filter(url => new URL(url).pathname === '/open/workspaces/91002/forms')
  expect(requests.every(url => !new URL(url).searchParams.has('folder_id'))).toBe(true)
  folders.releaseDestination()
  await expect(page.getByTestId('dashboard-form-grid')).toContainText(folders.destinationForm.title)
  await expect(page.getByRole('button', { name: he.dashboard.folders.label, exact: true })).toBeVisible()
})

test('returning to a workspace hides foreign records while its list reloads', async ({ page, folders }) => {
  await switchWorkspace(page, folders.workspaces[1])
  await expect(page.getByTestId('dashboard-form-grid')).toContainText(folders.destinationForm.title)
  folders.state.holdSource = true
  await switchWorkspace(page, folders.workspaces[0])
  await expect(page.getByText(folders.destinationForm.title, { exact: true })).toHaveCount(0)
  folders.releaseSource()
  await expect(page.getByTestId('dashboard-form-grid')).toContainText(folders.forms[0].title)
})

test('bulk trash requires a new confirmation after the selection changes', async ({ page, folders }) => {
  await setSelected(page, folders.forms[0])
  await page.getByRole('button', { name: he.dashboard.bulk.trash, exact: true }).click()
  await expect(page.getByText(he.dashboard.bulk.trash_title, { exact: true }).first()).toBeVisible()
  await setSelected(page, folders.forms[0], false)
  await setSelected(page, folders.forms[1])
  await page.getByRole('button', { name: he.dashboard.bulk.trash, exact: true }).last().click()
  await expect(page.getByText(he.dashboard.bulk.selection_changed, { exact: true })).toBeVisible()
  expect(folders.actions).toEqual([])
  await expect(selection(page, folders.forms[1])).toBeChecked()

  await page.getByRole('button', { name: he.dashboard.bulk.trash, exact: true }).first().click()
  await page.getByRole('button', { name: he.dashboard.bulk.trash, exact: true }).last().click()
  await expect.poll(() => folders.actions.length).toBe(1)
  expect(folders.actions[0]).toMatchObject({
    path: '/open/forms/bulk/1', body: { action: 'trash', ids: [folders.forms[1].id] },
  })
  await expect(page.getByText(he.dashboard.bulk.done, { exact: true }).first()).toBeAttached()
  await expect(selection(page, folders.forms[0])).not.toBeChecked()
})

test('completion of an earlier bulk operation preserves a newer selection', async ({ page, folders }) => {
  folders.state.holdBulk = true
  await setSelected(page, folders.forms[0])
  await page.getByRole('button', { name: he.dashboard.bulk.publish, exact: true }).click()
  await expect.poll(() => folders.actions.length).toBe(1)
  await setSelected(page, folders.forms[0], false)
  await setSelected(page, folders.forms[1])
  const response = page.waitForResponse(reply => reply.request().method() === 'POST'
    && new URL(reply.url()).pathname === '/open/forms/bulk/1')
  folders.releaseBulk()
  await (await response).finished()
  await expect(page.getByText(he.dashboard.bulk.done, { exact: true }).first()).toBeAttached()
  await expect(selection(page, folders.forms[1])).toBeChecked()
})

test('a current-selection bulk operation still clears its completed selection', async ({ page, folders }) => {
  await setSelected(page, folders.forms[0])
  await page.getByRole('button', { name: he.dashboard.bulk.publish, exact: true }).click()
  await expect(page.getByText(he.dashboard.bulk.done, { exact: true }).first()).toBeAttached()
  await expect(selection(page, folders.forms[0])).not.toBeChecked()
  expect(folders.actions[0]).toMatchObject({ body: { action: 'publish', ids: [folders.forms[0].id] } })
})
