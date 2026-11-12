import { expect, test as base, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import he from '../../i18n/lang/he.json' with { type: 'json' }

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || 'http://127.0.0.1:8089'
type WorkspaceRole = 'admin' | 'user' | 'readonly'
type Member = { id: number; name: string; email: string; pivot: { role: WorkspaceRole } }
type Invite = { id: number; email: string; role: WorkspaceRole; status: string }
const acknowledgement = 'Controlled member operation completed.'

async function prepareMembers(
  page: Page,
  context: BrowserContext,
  request: APIRequestContext,
  baseURL: string | undefined,
  workspaceRole: WorkspaceRole,
) {
  expect(baseURL).toBeTruthy()
  expect(['localhost', '127.0.0.1']).toContain(new URL(baseURL!).hostname)
  expect(['localhost', '127.0.0.1']).toContain(new URL(API_BASE_URL).hostname)
  const login = await request.post(`${API_BASE_URL}/login`, {
    headers: { Accept: 'application/json' },
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
  })
  expect(login.ok()).toBe(true)
  const { token } = await login.json()
  const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` }
  await context.addCookies([{ name: 'opnform_token', value: token, url: baseURL! }])
  const listed = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
  expect(listed.ok()).toBe(true)
  const originals = await listed.json()
  const source = originals.find(workspace => workspace.id === 1)
  expect(source).toBeTruthy()
  const marker = randomUUID()
  const workspaces = [
    { ...source, id: 1, name: `Member source ${marker}`, users_count: 2, is_admin: workspaceRole === 'admin', is_readonly: workspaceRole === 'readonly' },
    { ...source, id: 91002, name: `Member destination ${marker}`, users_count: 2, is_admin: workspaceRole === 'admin', is_readonly: workspaceRole === 'readonly' },
  ]
  const memberEmail = `member-${marker}@example.test`
  const invitedEmail = `invited-${marker}@example.test`
  const newEmail = `new-${marker}@example.test`
  const pendingEmail = `pending-${marker}@example.test`
  const currentUser: Member = {
    id: 1, name: 'Codex Admin', email: 'e2e@example.test', pivot: { role: workspaceRole },
  }
  const member: Member = {
    id: 93001, name: 'Context audit member', email: memberEmail, pivot: { role: 'user' },
  }
  const users = new Map<number, Member[]>([
    [1, [currentUser, structuredClone(member)]],
    [91002, [currentUser, { ...structuredClone(member), pivot: { role: 'readonly' } }]],
  ])
  const invites = new Map<number, Invite[]>([
    [1, [{ id: 93002, email: invitedEmail, role: 'user', status: 'pending' }]],
    [91002, [{ id: 93003, email: `other-${marker}@example.test`, role: 'user', status: 'pending' }]],
  ])
  let visibleWorkspaces = workspaces
  let workspaceReads = 0
  let rejectMutations = false
  let nextGate: Promise<void> | null = null
  const releases: Array<() => void> = []
  const invitationReads: number[] = []
  const actions: Array<{ method: string; path: string }> = []
  const unexpectedWrites: string[] = []
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))

  await page.route(url => url.origin === new URL(API_BASE_URL).origin, async route => {
    const outgoing = route.request()
    const path = new URL(outgoing.url()).pathname
    const method = outgoing.method()
    if (method === 'GET' && path === '/open/workspaces') {
      workspaceReads += 1
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(visibleWorkspaces) })
      return
    }
    const list = path.match(/^\/open\/workspaces\/(1|91002)\/(users|invites)$/)
    if (method === 'GET' && list) {
      const id = Number(list[1])
      if (list[2] === 'invites') {
        invitationReads.push(id)
        if (!workspaces.find(workspace => workspace.id === id)?.is_admin) {
          await route.fulfill({
            status: 403, contentType: 'application/json',
            body: JSON.stringify({ message: 'Only workspace administrators may read invitations.' }),
          })
          return
        }
      }
      const data = (list[2] === 'users' ? users : invites).get(id)
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) })
      return
    }
    const mutation = path.match(/^\/open\/workspaces\/(1|91002)\/(?:users\/(?:add|93001\/(?:remove|update-role))|invites\/93002\/(?:resend|cancel))$/)
    if (mutation && ['POST', 'PUT', 'DELETE'].includes(method)) {
      actions.push({ method, path })
      const id = Number(mutation[1])
      const data = ['POST', 'PUT'].includes(method) ? outgoing.postDataJSON() : null
      const gate = nextGate
      nextGate = null
      if (gate) await gate
      if (rejectMutations || !workspaces.find(workspace => workspace.id === id)?.is_admin) {
        await route.fulfill({
          status: rejectMutations ? 422 : 403, contentType: 'application/json',
          body: JSON.stringify({ message: 'Controlled target failure; no server data was changed.' }),
        })
        return
      }
      const acknowledgementBody: { type: string; message: string; invite?: Invite } = {
        type: 'success', message: acknowledgement,
      }
      if (path.endsWith('/remove')) users.set(id, users.get(id)!.filter(user => user.id !== member.id))
      if (path.endsWith('/update-role')) {
        users.set(id, users.get(id)!.map(user =>
          user.id === member.id ? { ...user, pivot: { ...user.pivot, role: data.role } } : user,
        ))
      }
      if (path.endsWith('/cancel')) invites.set(id, invites.get(id)!.filter(invite => invite.id !== 93002))
      if (path.endsWith('/add')
        && !users.get(id)!.some(user => user.email === data.email)
        && !invites.get(id)!.some(invite => invite.email === data.email)) {
        if (data.email === pendingEmail) {
          const invite: Invite = { id: 93005, email: data.email, role: data.role, status: 'pending' }
          invites.set(id, [...invites.get(id)!, invite])
          acknowledgementBody.invite = invite
        } else {
          users.set(id, [...users.get(id)!, {
            id: 93004, name: 'Added audit member', email: data.email, pivot: { role: data.role },
          }])
        }
      }
      workspaces.find(workspace => workspace.id === id)!.users_count = users.get(id)!.length
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(acknowledgementBody) })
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

  await page.goto('/home')
  await page.waitForLoadState('networkidle')
  const consent = page.getByRole('button', {
    name: '\u05d4\u05db\u05e8\u05d7\u05d9\u05d5\u05ea \u05d1\u05dc\u05d1\u05d3', exact: true,
  })
  if (await consent.isVisible()) await consent.click()
  await page.goto('/home?workspace_id=1&workspace-settings=members')
  const dialog = page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: he.workspaces.settings.members.title, exact: true }),
  })
  await expect(dialog).toBeVisible()
  const subject = dialog.getByRole('row').filter({ hasText: memberEmail })
  const roleEditor = page.getByRole('dialog', { name: he.workspaces.settings.members.edit_role_title, exact: true })
  const inviteEditor = page.getByRole('dialog', { name: he.workspaces.invite_user.modal_title, exact: true })
  return {
    dialog, subject, roleEditor, inviteEditor,
    memberEmail, invitedEmail, newEmail, pendingEmail, actions, invitationReads,
    rejectMutations: () => { rejectMutations = true },
    openRole: async () => {
      await subject.getByRole('button', { name: he.workspaces.settings.members.tooltips.edit, exact: true }).click()
      await expect(roleEditor).toBeVisible()
      return roleEditor
    },
    openInvite: async () => {
      await dialog.getByRole('button', { name: he.workspaces.settings.members.invite, exact: true }).click()
      await expect(inviteEditor).toBeVisible()
      return inviteEditor
    },
    holdNextMutation: () => {
      let release: () => void = () => { throw new Error('No held mutation') }
      nextGate = new Promise<void>(resolve => { release = resolve })
      releases.push(release)
      return release
    },
    switchWorkspace: async () => {
      const previousReads = workspaceReads
      visibleWorkspaces = [workspaces[1]]
      await page.evaluate(() => {
        window.dispatchEvent(new Event('offline'))
        window.dispatchEvent(new Event('online'))
      })
      await expect.poll(() => workspaceReads).toBeGreaterThan(previousReads)
      await expect(page.getByRole('button', {
        name: he.dashboard.workspace.switch, exact: true, includeHidden: true,
      }).first()).toContainText(workspaces[1].name)
      await expect(page.locator('tbody tr').filter({ hasText: memberEmail }).locator('td').nth(2))
        .toHaveText(he.workspaces.invite_user.roles.readonly)
    },
    revokeAdministration: async () => {
      const previousReads = workspaceReads
      workspaces[0].is_admin = false
      workspaces[0].is_readonly = true
      users.set(1, users.get(1)!.map(user =>
        user.id === currentUser.id ? { ...user, pivot: { role: 'readonly' } } : user,
      ))
      await page.evaluate(() => {
        window.dispatchEvent(new Event('offline'))
        window.dispatchEvent(new Event('online'))
      })
      await expect.poll(() => workspaceReads).toBeGreaterThan(previousReads)
    },
    dispose: async () => {
      releases.forEach(release => release())
      const unchanged = await request.get(`${API_BASE_URL}/open/workspaces`, { headers })
      expect(unchanged.ok()).toBe(true)
      expect((await unchanged.json()).map(workspace => ({ id: workspace.id, name: workspace.name })))
        .toEqual(originals.map(workspace => ({ id: workspace.id, name: workspace.name })))
      expect(unexpectedWrites).toEqual([])
      expect(errors).toEqual([])
    },
  }
}

const test = base.extend<{
  workspaceRole: WorkspaceRole
  members: Awaited<ReturnType<typeof prepareMembers>>
}>({
  workspaceRole: ['admin', { option: true }],
  members: async ({ page, context, request, baseURL, workspaceRole }, use) => {
    const members = await prepareMembers(page, context, request, baseURL, workspaceRole)
    try {
      await use(members)
    } finally {
      await members.dispose()
    }
  },
})
test.setTimeout(90_000)

for (const width of [1440, 390]) {
  test(`member roles and invitation acknowledgements remain accurate at ${width}px`, async ({ page, members }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 })
    const roleEditor = await members.openRole()
    await roleEditor.getByRole('radio', { name: he.workspaces.invite_user.roles.admin, exact: true }).click()
    await roleEditor.getByRole('button', { name: he.workspaces.settings.members.save_role, exact: true }).click()
    await expect(roleEditor).toBeHidden()
    await expect(members.subject.getByRole('cell').nth(2)).toHaveText(he.workspaces.invite_user.roles.admin)

    for (const email of [members.newEmail, members.memberEmail, members.invitedEmail, members.pendingEmail]) {
      const editor = await members.openInvite()
      await expect(editor.getByRole('button', { name: he.common.close, exact: true })).toBeVisible()
      await editor.locator('input[name="email"]').fill(email)
      await editor.getByRole('button', { name: he.workspaces.invite_user.submit, exact: true }).click()
      await expect(editor).toBeHidden()
      await expect(members.dialog.getByRole('cell', { name: email, exact: true })).toHaveCount(1)
      const emails = await members.dialog.locator('tbody tr td:nth-child(2)').allTextContents()
      expect(emails.every(email => email.trim().length > 0)).toBe(true)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.screenshot({ path: testInfo.outputPath(`member-feedback-${width}.png`), fullPage: true })
  })
}

for (const operation of ['add', 'remove'] as const) {
  test(`the workspace switcher shows the current member count after ${operation}`, async ({ page, members }) => {
    if (operation === 'add') {
      const editor = await members.openInvite()
      await editor.locator('input[name="email"]').fill(members.newEmail)
      await editor.getByRole('button', { name: he.workspaces.invite_user.submit, exact: true }).click()
      await expect(editor).toBeHidden()
      await expect(members.dialog.getByRole('cell', { name: members.newEmail, exact: true })).toBeVisible()
    } else {
      await members.subject.getByRole('button', { name: he.workspaces.settings.members.tooltips.remove, exact: true }).click()
      await page.getByRole('dialog', { name: he.common.are_you_sure, exact: true })
        .getByRole('button', { name: he.common.yes, exact: true }).click()
      await expect(page.getByText(he.workspaces.settings.members.remove_success, { exact: true })).toBeVisible()
    }
    await members.dialog.getByRole('button', { name: he.common.close, exact: true }).click()
    await expect(members.dialog).toBeHidden()
    await page.getByRole('button', { name: he.dashboard.workspace.switch, exact: true }).click()
    const header = page.getByRole('button', { name: he.dashboard.workspace.settings, exact: true })
      .locator('..').locator('..')
    const variants = he.dashboard.workspace.member_count.split('|').map(text => text.trim())
    const expected = operation === 'add' ? variants[1].replace('{count}', '3') : variants[0]

    await expect(header).toContainText(expected)
    expect(members.actions).toHaveLength(1)
  })
}

for (const operation of ['remove', 'resend', 'cancel'] as const) {
  test(`member ${operation} confirmation retains the original workspace after a background refresh`, async ({ page, members }) => {
    members.rejectMutations()
    const row = operation === 'remove' ? members.subject : members.dialog.getByRole('row').filter({ hasText: members.invitedEmail })
    await row.getByRole('button', { name: he.workspaces.settings.members.tooltips[operation], exact: true }).click()
    const confirmation = page.getByRole('dialog', { name: he.common.are_you_sure, exact: true })
    await expect(confirmation).toBeVisible()
    await members.switchWorkspace()
    await confirmation.getByRole('button', { name: he.common.yes, exact: true }).click()
    await expect.poll(() => members.actions.length).toBe(1)

    expect(members.actions[0]).toEqual({
      method: operation === 'resend' ? 'POST' : 'DELETE',
      path: `/open/workspaces/1/${operation === 'remove' ? 'users/93001/remove' : `invites/93002/${operation}`}`,
    })
  })
}

test('a late member removal never removes a destination-workspace row', async ({ page, members }) => {
  const release = members.holdNextMutation()
  await members.subject.getByRole('button', { name: he.workspaces.settings.members.tooltips.remove, exact: true }).click()
  await page.getByRole('dialog', { name: he.common.are_you_sure, exact: true })
    .getByRole('button', { name: he.common.yes, exact: true }).click()
  await expect.poll(() => members.actions.length).toBe(1)
  await members.switchWorkspace()
  release()
  await expect(page.getByText(he.workspaces.settings.members.remove_success, { exact: true })).toBeVisible()

  await expect(members.subject).toBeVisible()
  await expect(members.subject.getByRole('cell').nth(2)).toHaveText(he.workspaces.invite_user.roles.readonly)
  expect(members.actions[0].path).toBe('/open/workspaces/1/users/93001/remove')
})

for (const kind of ['role', 'invitation']) {
  test(`changing workspace closes the old ${kind} editor without submitting its draft elsewhere`, async ({ page, members }) => {
    const editor = kind === 'role' ? await members.openRole() : await members.openInvite()
    if (kind === 'role') await editor.getByRole('radio', { name: he.workspaces.invite_user.roles.admin, exact: true }).click()
    else await editor.locator('input[name="email"]').fill(members.newEmail)
    await members.switchWorkspace()

    await expect(editor).toBeHidden()
    await expect(page.getByText(he.workspaces.settings.members.workspace_changed, { exact: true })).toBeVisible()
    expect(members.actions).toEqual([])
  })
}

test('an older role response preserves a reopened editor and its new draft', async ({ page, members }) => {
  const release = members.holdNextMutation()
  const editor = await members.openRole()
  await editor.getByRole('radio', { name: he.workspaces.invite_user.roles.admin, exact: true }).click()
  await editor.getByRole('button', { name: he.workspaces.settings.members.save_role, exact: true }).click()
  await expect.poll(() => members.actions.length).toBe(1)
  await page.keyboard.press('Escape')
  await expect(editor).toBeHidden()
  await members.openRole()
  await editor.getByRole('radio', { name: he.workspaces.invite_user.roles.readonly, exact: true }).click()
  release()
  await expect(page.getByText(acknowledgement, { exact: true })).toBeVisible()

  await expect(editor).toBeVisible()
  await expect(editor.getByRole('radio', { name: he.workspaces.invite_user.roles.readonly, exact: true }))
    .toHaveAttribute('aria-checked', 'true')
})

test('an older invitation response preserves a reopened invitation draft', async ({ page, members }) => {
  const release = members.holdNextMutation()
  const editor = await members.openInvite()
  await editor.locator('input[name="email"]').fill(members.newEmail)
  await editor.getByRole('button', { name: he.workspaces.invite_user.submit, exact: true }).click()
  await expect.poll(() => members.actions.length).toBe(1)
  await page.keyboard.press('Escape')
  await expect(editor).toBeHidden()
  await members.openInvite()
  await editor.locator('input[name="email"]').fill(members.pendingEmail)
  release()
  await expect(page.getByText(acknowledgement, { exact: true })).toBeVisible()

  await expect(editor).toBeVisible()
  await expect(editor.locator('input[name="email"]')).toHaveValue(members.pendingEmail)
})

test('revoking administration closes invitations opened from the workspace switcher', async ({ page, members }) => {
  await members.dialog.getByRole('button', { name: he.common.close, exact: true }).click()
  await expect(members.dialog).toBeHidden()
  await page.getByRole('button', { name: he.dashboard.workspace.switch, exact: true }).click()
  await page.getByRole('button', { name: he.dashboard.workspace.invite_members, exact: true }).click()
  const editor = page.getByRole('dialog', { name: he.workspaces.invite_user.modal_title, exact: true })
  await expect(editor).toBeVisible()
  await editor.locator('input[name="email"]').fill(members.newEmail)
  await members.revokeAdministration()

  await expect(editor).toBeHidden()
  await expect(page.getByText(he.workspaces.settings.members.permissions_changed, { exact: true })).toBeVisible()
  expect(members.actions).toEqual([])
})

for (const kind of ['role', 'invitation']) {
  test(`revoking administration closes the ${kind} editor without hiding permitted members`, async ({ page, members }) => {
    const editor = kind === 'role' ? await members.openRole() : await members.openInvite()
    if (kind === 'role') await editor.getByRole('radio', { name: he.workspaces.invite_user.roles.admin, exact: true }).click()
    else await editor.locator('input[name="email"]').fill(members.newEmail)
    await members.revokeAdministration()

    await expect(editor).toBeHidden()
    await expect(members.subject).toBeVisible()
    await expect(members.dialog.getByRole('alert')).toHaveCount(0)
    await expect(members.dialog.getByText(members.invitedEmail, { exact: true })).toHaveCount(0)
    await expect(members.dialog.getByRole('button', { name: he.workspaces.settings.members.invite, exact: true })).toHaveCount(0)
    await expect(page.getByText(he.workspaces.settings.members.permissions_changed, { exact: true })).toBeVisible()
    expect(members.actions).toEqual([])
  })
}

for (const role of ['user', 'readonly'] as const) {
  test.describe(`${role} workspace member`, () => {
    test.use({ workspaceRole: role })
    test('can read the member list without requesting administrator-only invitations', async ({ members }) => {
      await expect(members.subject).toBeVisible()
      await expect(members.dialog.getByRole('alert')).toHaveCount(0)
      await expect(members.dialog.getByRole('button', { name: he.workspaces.settings.members.invite, exact: true })).toHaveCount(0)
      expect(members.invitationReads).toEqual([])
      expect(members.actions).toEqual([])
    })
  })
}
