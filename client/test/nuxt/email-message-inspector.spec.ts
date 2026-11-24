import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, defineComponent, h, reactive, ref } from 'vue'
import he from '../../i18n/lang/he.json'
import MessageInspector from '../../components/backoffice/emails/MessageInspector.vue'

const calls = vi.hoisted(() => ({
  refetch: vi.fn(),
  resend: vi.fn(),
  copy: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}))

const example = () => ({
  uuid: 'message-1',
  to_email: 'dana@example.test',
  subject: 'הטופס הראשון שלך',
  status: 'sent',
  category: 'lifecycle',
  template_key: 'lifecycle.first-form',
  provider: 'log',
  provider_message_id: 'provider-17',
  sent_at: '2026-07-01T08:00:00Z',
  delivered_at: null,
  events: [{ id: 1, type: 'sent', occurred_at: '2026-07-01T08:00:00Z', metadata: {} }],
  related: { broadcast: { uuid: 'campaign-1', name: 'מתחילים ליצור' } },
  resend: { can: true, count: 0, limit: 3 },
})
const state = reactive({
  message: example(),
  error: null as Error | null,
  loading: false,
  fetching: false,
  resending: false,
  mobile: false,
})

function translate(key: string, params?: Record<string, unknown> | string) {
  const value = key.split('.').reduce<unknown>((current, part) =>
    current && typeof current === 'object' ? (current as Record<string, unknown>)[part] : undefined, he)
  if (typeof value !== 'string') return typeof params === 'string' ? params : key
  return value.replace(/\{(\w+)\}/g, (_match, name: string) =>
    String(typeof params === 'object' ? params[name] ?? '' : ''))
}
vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
vi.mock('vue-i18n', async (original) => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale: ref('he') }),
}))
mockNuxtImport('useAppDirection', () => () => ({
  isRtl: ref(true), backIcon: 'i-heroicons-arrow-right', forwardIcon: 'i-heroicons-arrow-left',
}))
mockNuxtImport('useAlert', () => () => ({ success: calls.success, error: calls.error }))
vi.mock('@vueuse/core', async (original) => ({
  ...await original<typeof import('@vueuse/core')>(),
  useClipboard: () => ({ copy: calls.copy }),
  useMediaQuery: () => computed(() => state.mobile),
  usePreferredReducedMotion: () => ref('reduce'),
}))
vi.mock('~/composables/query/useBackoffice.js', () => ({
  useBackofficeEmail: () => ({
    data: computed(() => state.message),
    error: computed(() => state.error),
    isLoading: computed(() => state.loading),
    isFetching: computed(() => state.fetching),
    dataUpdatedAt: ref(Date.parse('2026-07-01T08:01:00Z')),
    refetch: calls.refetch,
  }),
  useBackofficeEmailResend: () => ({
    isPending: computed(() => state.resending),
    mutateAsync: (uuid: string) => {
      state.resending = true
      return calls.resend(uuid).finally(() => { state.resending = false })
    },
  }),
}))

const Button = defineComponent({
  props: ['disabled', 'loading', 'to'],
  setup: (props, { slots }) => () =>
    h(props.to ? 'a' : 'button', { disabled: props.disabled || props.loading, href: props.to }, slots.default?.()),
})
const Panel = defineComponent({
  props: ['open', 'title', 'description', 'modal', 'overlay', 'side', 'transition'],
  emits: ['update:open', 'after:leave'],
  setup: (props, { slots }) => () => props.open
    ? h('section', [h('h2', props.title), h('p', props.description), slots.body?.(), slots.footer?.()])
    : null,
})
const Modal = defineComponent({
  props: ['open', 'title', 'description', 'dismissible'],
  emits: ['update:open'],
  setup: (props, { slots }) => () => props.open
    ? h('section', { role: 'dialog' }, [h('h2', props.title), h('p', props.description), slots.body?.(), slots.footer?.()])
    : null,
})

const wrappers: ReturnType<typeof mount>[] = []
function inspect(props: Record<string, unknown> = {}) {
  const wrapper = mount(MessageInspector, {
    props: { modelValue: 'message-1', rows: [{ uuid: 'message-1' }, { uuid: 'message-2' }], ...props },
    global: {
      stubs: {
        USlideover: Panel, UModal: Modal, UButton: Button,
        UButtonGroup: { template: '<div><slot /></div>' },
        UBadge: { template: '<span><slot /></span>' },
        UAlert: { props: ['title', 'description'], template: '<div role="alert">{{ title }} {{ description }}</div>' },
        UIcon: true, USkeleton: true, BackofficeTimeAgo: true,
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}
beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(state, { message: example(), error: null, loading: false, fetching: false, resending: false, mobile: false })
  calls.copy.mockResolvedValue(undefined)
  calls.resend.mockResolvedValue({ uuid: 'new-copy' })
  calls.refetch.mockResolvedValue(undefined)
})
afterEach(() => { for (const wrapper of wrappers.splice(0)) wrapper.unmount() })

describe('email message inspector', () => {
  it('renders localized delivery evidence and a real campaign link', () => {
    const wrapper = inspect()
    expect(wrapper.text()).not.toMatch(/admin\.backoffice\./)
    expect(wrapper.text()).toContain(translate('admin.backoffice.email_workbench.accepted_not_delivered'))
    expect(wrapper.get('a').attributes('href')).toBe('/admin/emails/broadcasts/campaign-1')
    expect(wrapper.get('[data-testid="email-timeline"]').text()).toContain(translate('admin.backoffice.emails.event_sent'))
  })

  it('does not expose an old message after the requested identity changes', () => {
    const wrapper = inspect({ modelValue: 'message-2' })
    expect(wrapper.text()).not.toContain('dana@example.test')
    expect(wrapper.get('[data-testid="email-resend"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[data-testid="email-copy-provider"]').exists()).toBe(false)
  })

  it('blocks resend after a failed detail read, then recovers without closing the drawer', async () => {
    state.error = new Error('Offline')
    const wrapper = inspect()
    expect(wrapper.get('[data-testid="email-detail-error"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="email-resend"]').attributes('disabled')).toBeDefined()
    calls.refetch.mockImplementation(() => { state.error = null; return Promise.resolve() })
    await wrapper.get('[data-testid="email-detail-refresh"]').trigger('click')
    await flushPromises()
    expect(calls.refetch).toHaveBeenCalledOnce()
    expect(wrapper.find('[data-testid="email-detail-error"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="email-resend"]').attributes('disabled')).toBeUndefined()
  })

  it('holds consequential actions while a fresh detail request is in flight', async () => {
    state.fetching = true
    const wrapper = inspect()
    await wrapper.get('[data-testid="email-resend"]').trigger('click')
    expect(wrapper.find('[data-testid="email-confirm-resend"]').exists()).toBe(false)
    expect(calls.resend).not.toHaveBeenCalled()
  })

  it('requires a named-recipient confirmation and follows the new copy, not the original', async () => {
    const wrapper = inspect()
    await wrapper.get('[data-testid="email-resend"]').trigger('click')
    expect(calls.resend).not.toHaveBeenCalled()
    expect(wrapper.get('[role="dialog"]').text()).toContain('dana@example.test')
    expect(wrapper.get('[role="dialog"]').text()).toContain('הטופס הראשון שלך')
    await wrapper.get('[data-testid="email-confirm-resend"]').trigger('click')
    await flushPromises()
    expect(calls.resend).toHaveBeenCalledExactlyOnceWith('message-1')
    expect(wrapper.emitted('update:modelValue')).toEqual([['new-copy']])
  })

  it('prevents duplicate resends and navigation during the confirmation request', async () => {
    let finish!: (value: unknown) => void
    calls.resend.mockReturnValue(new Promise(resolve => { finish = resolve }))
    const wrapper = inspect()
    await wrapper.get('[data-testid="email-resend"]').trigger('click')
    await wrapper.get('[data-testid="email-confirm-resend"]').trigger('click')
    expect(wrapper.get('[data-testid="email-confirm-resend"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="email-next"]').attributes('disabled')).toBeDefined()
    expect(wrapper.getComponent(Modal).props('dismissible')).toBe(false)
    finish({ uuid: 'new-copy' })
    await flushPromises()
    expect(calls.resend).toHaveBeenCalledOnce()
  })

  it('navigates only within the held page and restores the opener on close', async () => {
    const returnFocus = vi.fn()
    const wrapper = inspect({ returnFocus })
    expect(wrapper.get('[data-testid="email-previous"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="email-next"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([['message-2']])
    wrapper.getComponent(Panel).vm.$emit('after:leave')
    expect(returnFocus).toHaveBeenCalledOnce()
  })

  it('uses a modal mobile inspector and a nonmodal desktop inspector in RTL', async () => {
    const wrapper = inspect()
    expect(wrapper.getComponent(Panel).props()).toMatchObject({ modal: false, overlay: false, side: 'left', transition: false })
    state.mobile = true
    await flushPromises()
    expect(wrapper.getComponent(Panel).props()).toMatchObject({ modal: true, overlay: true })
  })

  it('copies a durable message link and reports clipboard failures explicitly', async () => {
    const wrapper = inspect()
    await wrapper.get('[data-testid="email-copy-link"]').trigger('click')
    await flushPromises()
    const link = new URL(calls.copy.mock.calls[0][0])
    expect(link.pathname).toBe('/admin/emails')
    expect(link.searchParams.get('message')).toBe('message-1')
    calls.copy.mockRejectedValue(new Error('Clipboard denied'))
    await wrapper.get('[data-testid="email-copy-provider"]').trigger('click')
    await flushPromises()
    expect(calls.error).toHaveBeenCalledWith(translate('admin.backoffice.email_workbench.copy_failed'))
  })
})
