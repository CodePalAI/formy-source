// @vitest-environment nuxt
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import OpenSourcePage from '~/pages/open-source.vue'

// /open-source is the notice and source offer the AGPL asks a network service
// to show (§5(d), §13). It names the upstream project once, in the copyright
// line it must keep.

const seo = vi.hoisted(() => ({ calls: [] as Record<string, unknown>[] }))
mockNuxtImport('useOpnSeoMeta', () => (meta: Record<string, unknown>) => {
  seo.calls.push(meta)
})
mockNuxtImport('useRuntimeConfig', () => () => ({
  app: { baseURL: '/' },
  public: {
    appVersion: 'f00dfeed',
    sourceCodeUrl: 'https://github.com/CodePalAI/formy-source/archive/refs/tags/source-f00dfeed.tar.gz',
  },
}))

const upstreamCopyright = readFileSync(resolve(__dirname, '../../../LICENSE'), 'utf8')
  .split('\n')
  .find(line => line.startsWith('Copyright (c)'))

describe('licence notice page', () => {
  it('shows the copyright notice, the licence, the disclaimer and the source offer', async () => {
    const page = await mountSuspended(OpenSourcePage)
    const text = page.text()

    expect(upstreamCopyright).toBeTruthy()
    expect(text).toContain(upstreamCopyright)
    expect(page.find('a[href="https://www.gnu.org/licenses/agpl-3.0.html"]').exists()).toBe(true)
    expect(text).toContain('AS IS')
    expect(text).toContain('f00dfeed')

    const download = page.findAll('a').find(link => link.text().includes('הורדת קוד המקור'))
    expect(download?.attributes('href'))
      .toBe('https://github.com/CodePalAI/formy-source/archive/refs/tags/source-f00dfeed.tar.gz')
  })

  it('names the upstream project only in its copyright line', async () => {
    const page = await mountSuspended(OpenSourcePage)

    expect(page.text().match(/opn\s?form/gi)).toHaveLength(1)
  })

  it('stays out of the index', async () => {
    seo.calls.length = 0
    await mountSuspended(OpenSourcePage)

    expect(seo.calls.at(-1)).toMatchObject({ robots: 'noindex, follow' })
  })
})
