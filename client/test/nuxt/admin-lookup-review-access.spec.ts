// @vitest-environment nuxt
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import LookupReviewAccess from '../../components/backoffice/lookup/LookupReviewAccess.vue'

/**
 * The support desk's "עין שנייה" switch: opening it sends a customer's
 * clients' proposals to the AI provider, so switching on waits for a
 * confirmation with a reason, switching off applies at once, and an operator
 * without support permissions only looks.
 */
const { getMock, setMock, successMock, errorMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  setMock: vi.fn(),
  successMock: vi.fn(),
  errorMock: vi.fn(),
}))

vi.mock('~/api/admin', () => ({
  adminApi: {
    reviewAccess: {
      get: getMock,
      set: setMock,
    },
  },
}))

function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string) => key,
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

vi.stubGlobal('useI18n', i18nStub)
mockNuxtImport('useAlert', () => () => ({ success: successMock, error: errorMock }))

const user = { id: 104, name: 'דנה בן-דוד', email: 'dana@example.test' }

function statePayload(enabled = false, overrides = {}) {
  return {
    user_id: 104,
    enabled,
    partial: false,
    staff: false,
    workspaces: [
      { id: 7, name: 'סוכנות לדוגמה', enabled, enabled_at: null, enabled_by: null, note: null },
      { id: 9, name: 'סניף צפון', enabled, enabled_at: null, enabled_by: null, note: null },
    ],
    ...overrides,
  }
}

const stubs = {
  LookupPanel: {
    props: ['title', 'icon', 'isLoading', 'isEmpty', 'error', 'permissionDenied', 'emptyLabel', 'count'],
    template: '<section><span class="panel-count">{{ count }}</span><span class="panel-empty">{{ isEmpty }}</span><slot /></section>',
  },
  LookupConfirm: {
    name: 'LookupConfirm',
    props: ['open', 'title', 'subject', 'consequence', 'busy', 'error', 'requireReason'],
    emits: ['update:open', 'confirm'],
    template: '<div v-if="open" class="confirm"><span class="confirm-error">{{ error }}</span></div>',
  },
  UBadge: { template: '<span class="badge"><slot /></span>' },
  USwitch: {
    props: ['modelValue', 'disabled', 'loading'],
    emits: ['update:modelValue'],
    template: '<button class="switch" :disabled="disabled" v-bind="$attrs" @click="$emit(\'update:modelValue\', !modelValue)">{{ modelValue }}</button>',
  },
}

function mountPanel(props = {}) {
  return mount(LookupReviewAccess, {
    props: { user, canManage: true, ...props },
    global: { stubs },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  getMock.mockResolvedValue(statePayload(false))
})

describe('lookup review access panel', () => {
  it('shows each workspace the account administers and how many are open', async () => {
    getMock.mockResolvedValue(statePayload(false, {
      partial: true,
      workspaces: [
        { id: 7, name: 'סוכנות לדוגמה', enabled: true, enabled_at: null, enabled_by: null, note: null },
        { id: 9, name: 'סניף צפון', enabled: false, enabled_at: null, enabled_by: null, note: null },
      ],
    }))

    const wrapper = mountPanel()
    await flushPromises()

    expect(getMock).toHaveBeenCalledWith(104)
    expect(wrapper.findAll('[data-testid="lookup-review-access-workspace"]')).toHaveLength(2)
    expect(wrapper.find('.panel-count').text()).toBe('1')
    expect(wrapper.find('[data-testid="lookup-review-access-summary"]').text()).toBe('admin.backoffice.lookup.review_access_some_open')
  })

  it('asks for a reason before opening it, and writes nothing until it is given', async () => {
    setMock.mockResolvedValue({ ...statePayload(true), message: 'ok' })

    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.find('[data-testid="lookup-review-access-toggle"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('.confirm').exists()).toBe(true)
    expect(setMock).not.toHaveBeenCalled()

    wrapper.findComponent({ name: 'LookupConfirm' }).vm.$emit('confirm', 'DPA signed')
    await flushPromises()

    expect(setMock).toHaveBeenCalledWith(104, { enabled: true, note: 'DPA signed' })
    expect(successMock).toHaveBeenCalledWith('ok')
    expect(wrapper.find('.confirm').exists()).toBe(false)
  })

  it('closes it at once, with no confirmation in the way', async () => {
    getMock.mockResolvedValue(statePayload(true))
    setMock.mockResolvedValue(statePayload(false))

    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.find('[data-testid="lookup-review-access-toggle"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('.confirm').exists()).toBe(false)
    expect(setMock).toHaveBeenCalledWith(104, { enabled: false, note: undefined })
  })

  it('only looks for an operator who cannot run support actions', async () => {
    const wrapper = mountPanel({ canManage: false })
    await flushPromises()

    const toggle = wrapper.find('[data-testid="lookup-review-access-toggle"]')
    expect(toggle.attributes('disabled')).toBeDefined()
    await toggle.trigger('click')
    await flushPromises()

    expect(setMock).not.toHaveBeenCalled()
  })

  it('says there is nothing to open for an account that administers no workspace', async () => {
    getMock.mockResolvedValue(statePayload(false, { workspaces: [] }))

    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.find('.panel-empty').text()).toBe('true')
    expect(wrapper.find('[data-testid="lookup-review-access-toggle"]').exists()).toBe(false)
  })

  it('shows the server\'s state again after a failed write', async () => {
    getMock.mockResolvedValue(statePayload(true))
    setMock.mockRejectedValue({ data: { message: 'שגיאה' }, status: 500 })

    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.find('[data-testid="lookup-review-access-toggle"]').trigger('click')
    await flushPromises()

    expect(errorMock).toHaveBeenCalled()
    expect(getMock).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-testid="lookup-review-access-toggle"]').text()).toBe('true')
  })
})
