// @vitest-environment nuxt
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import LookupFeatureFlags from '../../components/backoffice/lookup/LookupFeatureFlags.vue'

/**
 * The support desk's feature-flag panel.
 *
 * A flag here can hand a customer a capability nobody paid for — the first one
 * issues tax documents that cannot be voided. So these tests care about the
 * guard rails as much as the toggle: who may write, what confirmation stands
 * in front of switching one on, and whether the panel tells the truth when a
 * stored grant is not actually in effect.
 */
const { listMock, setMock, successMock, errorMock } = vi.hoisted(() => ({
  listMock: vi.fn(),
  setMock: vi.fn(),
  successMock: vi.fn(),
  errorMock: vi.fn(),
}))

vi.mock('~/api/admin', () => ({
  adminApi: {
    featureFlags: {
      list: listMock,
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

function flagPayload(overrides = {}) {
  return {
    user_id: 104,
    system_enabled: true,
    flags: [
      {
        key: 'morning_integration',
        label: 'חשבונית ירוקה (Morning)',
        description: 'תיאור',
        dangerous: true,
        enabled: false,
        effective: false,
        note: null,
        granted_by: null,
        updated_at: null,
      },
    ],
    ...overrides,
  }
}

const stubs = {
  LookupPanel: {
    props: ['title', 'icon', 'isLoading', 'isEmpty', 'error', 'permissionDenied', 'emptyLabel', 'count'],
    template: '<section><span class="panel-count">{{ count }}</span><span class="panel-error">{{ error }}</span><slot /></section>',
  },
  LookupConfirm: {
    name: 'LookupConfirm',
    props: ['open', 'title', 'subject', 'consequence', 'busy', 'error', 'requireReason'],
    emits: ['update:open', 'confirm'],
    template: '<div v-if="open" class="confirm"><span class="confirm-subject">{{ subject }}</span><span class="confirm-error">{{ error }}</span></div>',
  },
  UBadge: { template: '<span class="badge"><slot /></span>' },
  UIcon: { props: ['name'], template: '<span class="icon" />' },
  USwitch: {
    props: ['modelValue', 'disabled', 'loading'],
    emits: ['update:modelValue'],
    template: '<button class="switch" :disabled="disabled" v-bind="$attrs" @click="$emit(\'update:modelValue\', !modelValue)">{{ modelValue }}</button>',
  },
}

function mountPanel(props = {}) {
  return mount(LookupFeatureFlags, {
    props: { user, canManage: true, ...props },
    global: { stubs },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  listMock.mockResolvedValue(flagPayload())
})

describe('lookup feature flags panel', () => {
  it('lists every declared flag for the account', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    expect(listMock).toHaveBeenCalledWith(104)
    expect(wrapper.find('[data-testid="lookup-feature-flag-label"]').text()).toBe('חשבונית ירוקה (Morning)')
  })

  it('counts only the flags that are switched on', async () => {
    listMock.mockResolvedValue(flagPayload({
      flags: [
        { key: 'a', label: 'A', description: '', dangerous: false, enabled: true, effective: true, note: null, granted_by: null, updated_at: null },
        { key: 'b', label: 'B', description: '', dangerous: false, enabled: false, effective: false, note: null, granted_by: null, updated_at: null },
      ],
    }))

    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.find('.panel-count').text()).toBe('1')
  })

  it('asks for confirmation before switching a flag on, and does not write until it is given', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.find('[data-testid="lookup-feature-flag-toggle-morning_integration"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('.confirm').exists()).toBe(true)
    expect(setMock).not.toHaveBeenCalled()
  })

  it('writes the flag with the reason once confirmed', async () => {
    setMock.mockResolvedValue(flagPayload({
      flags: [{ ...flagPayload().flags[0], enabled: true, effective: true, note: 'pilot' }],
      message: 'ok',
    }))

    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.find('[data-testid="lookup-feature-flag-toggle-morning_integration"]').trigger('click')
    await flushPromises()

    wrapper.findComponent({ name: 'LookupConfirm' }).vm.$emit('confirm', 'pilot')
    await flushPromises()

    expect(setMock).toHaveBeenCalledWith(104, {
      flag: 'morning_integration',
      enabled: true,
      note: 'pilot',
    })
    expect(successMock).toHaveBeenCalled()
  })

  it('withdraws a flag immediately, with no confirmation in the way', async () => {
    // Turning a grant off can only ever remove access. Making support click
    // through a dialog to undo a mistake is friction in the wrong direction.
    listMock.mockResolvedValue(flagPayload({
      flags: [{ ...flagPayload().flags[0], enabled: true, effective: true }],
    }))
    setMock.mockResolvedValue(flagPayload())

    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.find('[data-testid="lookup-feature-flag-toggle-morning_integration"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('.confirm').exists()).toBe(false)
    expect(setMock).toHaveBeenCalledWith(104, {
      flag: 'morning_integration',
      enabled: false,
      note: undefined,
    })
  })

  it('refuses to write for an operator who cannot run support actions', async () => {
    const wrapper = mountPanel({ canManage: false })
    await flushPromises()

    const toggle = wrapper.find('[data-testid="lookup-feature-flag-toggle-morning_integration"]')
    expect(toggle.attributes('disabled')).toBeDefined()

    await toggle.trigger('click')
    await flushPromises()

    expect(setMock).not.toHaveBeenCalled()
  })

  it('warns when the master switch has disabled every grant', async () => {
    listMock.mockResolvedValue(flagPayload({
      system_enabled: false,
      flags: [{ ...flagPayload().flags[0], enabled: true, effective: false }],
    }))

    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.find('[data-testid="lookup-feature-flags-disabled"]').exists()).toBe(true)
  })

  it('marks a stored grant as inactive even when the flag is also sensitive', async () => {
    // These two badges answer different questions, so they have to be able to
    // appear together. Chained as v-if/v-else-if the "inactive" one is
    // unreachable for exactly the flags that matter most — every flag worth
    // marking sensitive — and the panel silently claims a dead grant is live.
    listMock.mockResolvedValue(flagPayload({
      system_enabled: false,
      flags: [{ ...flagPayload().flags[0], dangerous: true, enabled: true, effective: false }],
    }))

    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.find('[data-testid="lookup-feature-flag-sensitive"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="lookup-feature-flag-inactive"]').exists()).toBe(true)
  })

  it('does not mark an effective grant as inactive', async () => {
    listMock.mockResolvedValue(flagPayload({
      flags: [{ ...flagPayload().flags[0], enabled: true, effective: true }],
    }))

    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.find('[data-testid="lookup-feature-flag-inactive"]').exists()).toBe(false)
  })

  it('locks every toggle while a write is in flight, not just the row being written', async () => {
    // Two concurrent writes would race to define the panel's state, and the
    // loser would be overwritten by a list response describing the other one.
    // Ignoring the second click silently is worse: the operator sees a switch
    // that does nothing and clicks it again.
    listMock.mockResolvedValue(flagPayload({
      flags: [
        { key: 'a', label: 'A', description: '', dangerous: false, enabled: true, effective: true, note: null, granted_by: null, updated_at: null },
        { key: 'b', label: 'B', description: '', dangerous: false, enabled: true, effective: true, note: null, granted_by: null, updated_at: null },
      ],
    }))
    setMock.mockReturnValue(new Promise(() => {}))

    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.find('[data-testid="lookup-feature-flag-toggle-a"]').trigger('click')
    await flushPromises()

    expect(setMock).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="lookup-feature-flag-toggle-b"]').attributes('disabled')).toBeDefined()
  })

  it('still shows who last touched a grant after it is withdrawn', async () => {
    // The row outlives being switched off so that "who had this, and when was
    // it taken away" stays answerable. Hiding it once disabled throws away the
    // only reason for keeping the row.
    listMock.mockResolvedValue(flagPayload({
      flags: [{
        ...flagPayload().flags[0],
        enabled: false,
        effective: false,
        note: 'pilot ended',
        granted_by: { id: 1, name: 'Ops' },
        updated_at: '2026-08-01T09:00:00+00:00',
      }],
    }))

    const wrapper = mountPanel()
    await flushPromises()

    const meta = wrapper.find('[data-testid="lookup-feature-flag-granted-by"]')
    expect(meta.exists()).toBe(true)
    expect(meta.text()).toBe('admin.backoffice.lookup.feature_flags_withdrawn_by')
  })

  it('drops the pending grant when the confirmation is dismissed', async () => {
    // A stale pending flag names the wrong subject in the next confirmation,
    // which is the one line the operator reads before granting.
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.find('[data-testid="lookup-feature-flag-toggle-morning_integration"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('.confirm').exists()).toBe(true)

    wrapper.findComponent({ name: 'LookupConfirm' }).vm.$emit('update:open', false)
    await flushPromises()

    expect(wrapper.find('.confirm').exists()).toBe(false)
    expect(setMock).not.toHaveBeenCalled()
  })

  it('keeps a failed write inside the dialog and re-reads the stored state', async () => {
    // The switch shows what the server holds, not what the operator intended.
    // Leaving it flipped after a rejected write is how someone concludes a
    // customer has access they do not have.
    setMock.mockRejectedValue({ data: { message: 'nope' } })

    const wrapper = mountPanel()
    await flushPromises()
    listMock.mockClear()

    await wrapper.find('[data-testid="lookup-feature-flag-toggle-morning_integration"]').trigger('click')
    await flushPromises()

    wrapper.findComponent({ name: 'LookupConfirm' }).vm.$emit('confirm', 'pilot')
    await flushPromises()

    expect(wrapper.find('.confirm-error').text()).toBe('nope')
    expect(listMock).toHaveBeenCalledTimes(1)
    expect(successMock).not.toHaveBeenCalled()
  })

  it('surfaces a load failure in the panel instead of rendering an empty list', async () => {
    listMock.mockRejectedValue({ data: { message: 'boom' } })

    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.find('.panel-error').text()).toBe('boom')
    expect(wrapper.findAll('[data-testid="lookup-feature-flag-row"]')).toHaveLength(0)
  })

  it('reloads when the operator looks up a different account', async () => {
    const wrapper = mountPanel()
    await flushPromises()
    expect(listMock).toHaveBeenCalledWith(104)

    await wrapper.setProps({ user: { id: 205, name: 'Other', email: 'other@example.test' } })
    await flushPromises()

    expect(listMock).toHaveBeenCalledWith(205)
  })
})
