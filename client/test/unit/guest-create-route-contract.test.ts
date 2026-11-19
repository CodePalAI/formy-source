import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const guestRoutePath = resolve(clientRoot, 'pages/forms/create/guest.vue')

describe('guest create route contract', () => {
  it('keeps the public route and its authenticated save handoff', () => {
    expect(
      existsSync(guestRoutePath),
      'public CTAs depend on pages/forms/create/guest.vue',
    ).toBe(true)

    const source = readFileSync(guestRoutePath, 'utf8')

    expect(source).toContain("middleware: ['guest-create', 'self-hosted']")
    expect(source).toContain('WindowMessageTypes.AFTER_LOGIN')
    expect(source).toContain('waitForWorkspaceHydration')
    expect(source).toContain('editor.value?.saveFormCreate?.()')

    const workspaceComposable = source.indexOf('const { current: liveWorkspace } = useCurrentWorkspace()')
    const loginHandler = source.indexOf('function afterLogin()')
    expect(workspaceComposable).toBeGreaterThan(-1)
    expect(workspaceComposable).toBeLessThan(loginHandler)
  })
})