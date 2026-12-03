// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

import { isCrispEnabled, useCrisp } from '~/composables/useCrisp.js'
const config = vi.hoisted(() => ({ crispWebsiteId: null as string | null }))
const support = vi.hoisted(() => ({ open: vi.fn() }))
mockNuxtImport('useSupport', () => () => support)

mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { crispWebsiteId: config.crispWebsiteId },
}))

const chat = vi.hoisted(() => ({
  onChatOpened: vi.fn(),
  onChatClosed: vi.fn(),
  show: vi.fn(),
  open: vi.fn(),
}))

describe('useCrisp contact-support fallback', () => {
  let open: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    config.crispWebsiteId = null
    open = vi.fn()
    window.open = open as unknown as typeof window.open
    delete (window as any).Crisp
    ;(globalThis as any).useAppStore = () => ({ crisp: {} })
  })

  it('reports Crisp as disabled when no website id is configured', () => {
    useCrisp()

    expect(isCrispEnabled()).toBe(false)
  })

  it('opens in-app support without requiring a mail client', () => {
    useCrisp().openChat()

    expect(support.open).toHaveBeenCalledWith({ topic: 'support', message: '' })
    expect(open).not.toHaveBeenCalled()
  })

  it('carries a preset message into the contact draft', () => {
    useCrisp().openAndShowChat('שלום, יש לי בעיה')

    expect(support.open).toHaveBeenCalledWith({ topic: 'support', message: 'שלום, יש לי בעיה' })
    expect(open).not.toHaveBeenCalled()
  })

  it('still opens Crisp instead of mail when a workspace is configured', async () => {
    config.crispWebsiteId = 'website-id'
    ;(window as any).Crisp = { chat }

    useCrisp().openChat()
    await flushPromises()

    expect(isCrispEnabled()).toBe(true)
    expect(chat.open).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
    expect(support.open).not.toHaveBeenCalled()
  })

  it('preselects sales for enterprise and pricing enquiries', () => {
    useCrisp().contactSales('אשמח להצעת מחיר')

    expect(support.open).toHaveBeenCalledWith({ topic: 'sales', message: 'אשמח להצעת מחיר' })
    expect(open).not.toHaveBeenCalled()
  })

  it('falls back with the original intent when a configured chat fails to open', async () => {
    config.crispWebsiteId = 'website-id'
    ;(window as any).Crisp = { chat: { ...chat, open: () => { throw new Error('Synthetic chat failure') } } }
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    await useCrisp().contactSales('A pricing question')

    expect(support.open).toHaveBeenCalledWith({ topic: 'sales', message: 'A pricing question' })
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })

  it('exposes isEnabled so helpdesk affordances can hide themselves', () => {
    expect(useCrisp().isEnabled).toBe(false)

    config.crispWebsiteId = 'website-id'

    expect(useCrisp().isEnabled).toBe(true)
  })
})
