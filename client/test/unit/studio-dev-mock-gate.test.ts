import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { STUDIO_MOCK_STORAGE_KEY, studioMockEnabled } from '~/lib/studio/mock/switch'

/**
 * The studio's stand-in API and its "נתוני הדגמה" notice exist for development
 * only. In front of a customer, demo data presented as the library would be
 * the worst kind of wrong answer, so every door to it is pinned shut here:
 * the switch, the plugin that answers the calls, and the notice itself.
 */

const clientRoot = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')

describe('studio development stand-in', () => {
  it('stays off outside a development build, whatever the browser stored', () => {
    globalThis.localStorage?.setItem(STUDIO_MOCK_STORAGE_KEY, '1')
    try {
      expect(studioMockEnabled()).toBe(false)
    } finally {
      globalThis.localStorage?.removeItem(STUDIO_MOCK_STORAGE_KEY)
    }
  })

  it('is answered by a plugin that returns at once in a production build', () => {
    const plugin = read('plugins/studio-dev-mock.client.js')
    const body = plugin.slice(plugin.indexOf('defineNuxtPlugin'))

    expect(body).toMatch(/^defineNuxtPlugin\(\(\) => \{\s*if \(!import\.meta\.dev \|\| !import\.meta\.client\) return/)
  })

  it('never reaches the API module, which only lists real calls', () => {
    const api = read('api/studio.js')
    expect(api).not.toMatch(/from\s+['"][^'"]*mock[^'"]*['"]/)
    expect(api).not.toMatch(/import\(\s*['"][^'"]*mock/)
  })

  it('shows the demo-data notice only in a development build', () => {
    const shell = read('pages/studio.vue')

    expect(shell).toContain('const isDevBuild = import.meta.dev')
    expect(shell).toMatch(/v-if="isDevBuild && mockOn"[\s\S]*?data-testid="studio-dev-mock"/)
    expect(shell.match(/studio\.dev_mock/g)).toHaveLength(1)
  })

  it('reads the switch only after mount, and only in development', () => {
    const gate = read('composables/studio/useStudioGate.js')
    expect(gate).toMatch(/if \(import\.meta\.dev && getCurrentInstance\(\)\) \{\s*onMounted/)
  })
})
