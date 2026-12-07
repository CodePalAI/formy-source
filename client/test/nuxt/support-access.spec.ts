import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { nextTick, reactive, ref } from 'vue'
import { useState } from '#app'
import { useSupport } from '~/composables/useSupport.js'
import { initialSupportState } from '~/lib/support.js'
import SupportWidget from '~/components/support/SupportWidget.vue'

const actor = ref<{ id: number; email: string; name: string } | null>(null)
const route = reactive({ path: '/home', name: 'home', fullPath: '/home', query: {} })
const embedded = { value: false }
vi.mock('~/composables/useCurrentActor.js', () => ({
  useCurrentActor: () => ({ user: actor }),
}))
mockNuxtImport('useRoute', () => () => route)
mockNuxtImport('useRouter', () => () => ({ currentRoute: { value: route } }))
mockNuxtImport('useIsIframe', () => () => embedded.value)
enableAutoUnmount(afterEach)

function mountWidget(props = {}) {
  return mount(SupportWidget, {
    props,
    global: {
      stubs: {
        UButton: { template: '<button><slot /></button>' },
        SupportContactModal: true,
      },
    },
  })
}

beforeEach(() => {
  actor.value = null
  Object.assign(route, { path: '/home', name: 'home', fullPath: '/home', query: {} })
  embedded.value = false
  useState('support-contact', initialSupportState).value = initialSupportState()
  useState('cookie-consent-height', () => 0).value = 0
  useState('template-sticky-cta-height', () => 0).value = 0
  useState('support-launcher-suppressed', () => false).value = false
})

describe('support access', () => {
  it('opens from the visible launcher without navigating', async () => {
    const wrapper = mountWidget()
    await wrapper.get('#support-launcher').trigger('click')
    expect(useSupport().state.value.open).toBe(true)
    expect(route.path).toBe('/home')
  })

  it('can hide only the launcher while preserving shell-triggered support', async () => {
    const wrapper = mountWidget({ showLauncher: false })
    expect(wrapper.find('#support-launcher').exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'SupportContactModal' }).exists()).toBe(true)
    useSupport().open()
    await nextTick()
    expect(useSupport().state.value.open).toBe(true)
    expect(wrapper.find('[data-testid="support-widget"]').exists()).toBe(true)
  })

  it('prefills signed-in identity while keeping the destination editable', () => {
    actor.value = { id: 42, email: 'member@example.test', name: 'A Member' }
    const support = useSupport()
    support.open({ topic: 'billing' })
    expect(support.state.value.draft).toMatchObject({
      email: 'member@example.test', name: 'A Member', topic: 'billing', page: 'home',
    })
    support.state.value.draft.email = 'reply-elsewhere@example.test'
    support.state.value.open = false
    support.open()
    expect(support.state.value.draft.email).toBe('reply-elsewhere@example.test')
  })

  it('never replaces an unfinished message with a new contact intent', () => {
    const support = useSupport()
    support.open({ topic: 'feedback', message: 'An unfinished idea.' })
    support.state.value.open = false
    route.name = 'pricing'
    support.open({ topic: 'sales', message: 'A seeded pricing question.' })
    expect(support.state.value.draft).toMatchObject({
      topic: 'feedback', message: 'An unfinished idea.', page: 'home',
    })
  })

  it('normalizes an account display name so hidden prefilled data cannot block sending', () => {
    actor.value = { id: 42, email: 'member@example.test', name: ' A\r\nMember ' }
    const support = useSupport()
    support.open()
    expect(support.state.value.draft.name).toBe('A Member')
  })

  it('only captures the route name, not a password reset URL or query', () => {
    Object.assign(route, {
      name: 'password-reset-token', path: '/password/reset/private-token',
      fullPath: '/password/reset/private-token?email=private@example.test',
      query: { email: 'private@example.test' },
    })
    const support = useSupport()
    support.open()
    expect(support.state.value.draft.page).toBe('password-reset-token')
    expect(JSON.stringify(support.state.value.draft)).not.toContain('private')
  })

  it('clears a signed-out account draft', async () => {
    actor.value = { id: 42, email: 'member@example.test', name: 'A Member' }
    mountWidget()
    const support = useSupport()
    support.open({ message: 'A private account question.' })
    actor.value = null
    await nextTick()
    expect(support.state.value).toEqual(initialSupportState())
  })

  it('hides the contact UI on public forms and closes it during navigation there', async () => {
    const wrapper = mountWidget()
    useSupport().open()
    Object.assign(route, { path: '/forms/example', name: 'forms-slug' })
    await nextTick()
    expect(wrapper.find('[data-testid="support-widget"]').exists()).toBe(false)
    expect(useSupport().state.value.open).toBe(false)
    Object.assign(route, { path: '/forms/example/edit', name: 'forms-slug-edit' })
    await nextTick()
    expect(wrapper.find('[data-testid="support-widget"]').exists()).toBe(true)
  })

  it('hides only the launcher in the form editor, where the help menu already opens support', async () => {
    Object.assign(route, { path: '/forms/example/edit', name: 'forms-slug-edit' })
    const wrapper = mountWidget()
    expect(wrapper.find('#support-launcher').exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'SupportContactModal' }).exists()).toBe(true)
    useSupport().open()
    await nextTick()
    expect(useSupport().state.value.open).toBe(true)
  })

  it('steps the launcher aside while a page asks it to, and brings it back', async () => {
    const wrapper = mountWidget()
    expect(wrapper.find('#support-launcher').exists()).toBe(true)
    useState('support-launcher-suppressed').value = true
    await nextTick()
    expect(wrapper.find('#support-launcher').exists()).toBe(false)
    // Support itself stays reachable.
    expect(wrapper.findComponent({ name: 'SupportContactModal' }).exists()).toBe(true)
    useState('support-launcher-suppressed').value = false
    await nextTick()
    expect(wrapper.find('#support-launcher').exists()).toBe(true)
  })

  it('never renders the launcher or modal in an iframe', () => {
    embedded.value = true
    const wrapper = mountWidget()
    expect(wrapper.find('[data-testid="support-widget"]').exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'SupportContactModal' }).exists()).toBe(false)
  })

  it('steps aside on phones while a bottom action bar is shown', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const css = readFileSync(resolve(__dirname, '../../css/app.css'), 'utf8')
    expect(css).toMatch(/@media \(max-width: 639\.98px\)\s*\{\s*body:has\(\[data-bottom-action-bar\]\) #support-launcher\s*\{\s*display: none;/)
    for (const bar of ['bulk-send/BulkSendActionBar.vue', 'pages/home/BulkActionBar.vue', 'contacts/ContactBulkBar.vue']) {
      expect(readFileSync(resolve(__dirname, `../../components/${bar}`), 'utf8')).toContain('data-bottom-action-bar')
    }
  })

  it('keeps the launcher above the cookie banner without requiring consent', () => {
    useState('cookie-consent-height', () => 0).value = 300
    const wrapper = mountWidget()
    expect(wrapper.get('#support-launcher').attributes('style')).toContain('300px')
    // On phones it steps aside until the banner is answered, instead of
    // floating over the page's own buttons; wider screens keep it.
    expect(wrapper.get('#support-launcher').classes()).toContain('max-sm:hidden')
    expect(wrapper.get('#support-launcher').attributes('disabled')).toBeUndefined()
  })

  it('rises above the template sticky bar with a transform, so the bar coming and going is no layout shift', async () => {
    const wrapper = mountWidget()
    const launcher = () => wrapper.get('#support-launcher').element as HTMLElement
    const resting = launcher().style.bottom
    expect(resting).not.toBe('')
    expect(launcher().style.transform).toBe('translateY(0px)')

    // Moving a fixed element by changing `bottom` counts toward CLS; a transform does not.
    useState('template-sticky-cta-height').value = 76
    await nextTick()
    expect(launcher().style.bottom).toBe(resting)
    expect(launcher().style.transform).toBe('translateY(calc(env(safe-area-inset-bottom, 0px) - 76px))')

    useState('template-sticky-cta-height').value = 0
    await nextTick()
    expect(launcher().style.bottom).toBe(resting)
    expect(launcher().style.transform).toBe('translateY(0px)')
  })
})

/**
 * With little room (text at 150% or more, or a short screen) the launcher is
 * its icon alone, at least 44px; its name stays aria-label's.
 */
describe('the support launcher with little room', () => {
  const innerHeight = window.innerHeight

  afterEach(() => {
    document.documentElement.style.fontSize = ''
    Object.defineProperty(window, 'innerHeight', { value: innerHeight, configurable: true, writable: true })
  })

  it('keeps its words at the usual text size on a usual screen', async () => {
    const wrapper = mountWidget()
    await nextTick()
    const launcher = wrapper.get('#support-launcher')
    expect(launcher.attributes('data-compact')).toBeUndefined()
    expect(launcher.findAll('span')).toHaveLength(2)
  })

  it('is its icon alone with large text, its name unchanged', async () => {
    document.documentElement.style.fontSize = '32px'
    const wrapper = mountWidget()
    await nextTick()
    const launcher = wrapper.get('#support-launcher')
    expect(launcher.attributes('data-compact')).toBe('')
    expect(launcher.findAll('span')).toHaveLength(0)
    expect(launcher.attributes('aria-label')).toBeTruthy()
    expect(launcher.attributes('aria-haspopup')).toBe('dialog')
  })

  it('is its icon alone on a short screen, and has its words again when the screen is taller', async () => {
    Object.defineProperty(window, 'innerHeight', { value: 400, configurable: true, writable: true })
    const wrapper = mountWidget()
    await nextTick()
    expect(wrapper.get('#support-launcher').attributes('data-compact')).toBe('')

    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true, writable: true })
    window.dispatchEvent(new Event('resize'))
    await nextTick()
    await nextTick()
    expect(wrapper.get('#support-launcher').attributes('data-compact')).toBeUndefined()
    expect(wrapper.get('#support-launcher').findAll('span')).toHaveLength(2)
  })
})
