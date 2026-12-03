import { mount, flushPromises } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, ref, toValue } from 'vue'
import IntegrationModal from '../../components/open/integrations/components/IntegrationModal.vue'
import integrationDefinitions from '../../data/forms/integrations.json'

interface SavedIntegration {
  id: number
  integration_id: string
  status: string
  oauth_id: string
  data: { title: string; spreadsheet_id: string }
  logic: null
}

const { create, update, retry, alertError, alertSuccess, requestUpgrade, listOptions } = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  retry: vi.fn(),
  alertError: vi.fn(),
  alertSuccess: vi.fn(),
  requestUpgrade: vi.fn(),
  listOptions: vi.fn(),
}))

const records = ref<SavedIntegration[] | undefined>([])
const isError = ref(false)
const isSuccess = ref(true)
const isFetching = ref(false)
const isPending = ref(false)
const isFeatureAllowed = ref(true)
const workspace = ref({ id: 1, plan_tier: 'free' })

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
mockNuxtImport('useFeatureFlag', () => (_key: string, fallback = false) => fallback)

mockNuxtImport('useFormIntegrations', () => () => ({
  list: (_formId, options) => {
    listOptions(options)
    return {
      data: records, isError, isSuccess, isFetching, refetch: retry,
      isLoading: computed(() => isFetching.value && !records.value),
    }
  },
  createIntegration: () => ({ mutateAsync: create, isPending }),
  updateIntegration: () => ({ mutateAsync: update, isPending }),
}))
mockNuxtImport('usePlanFeatureGate', () => () => ({
  isAllowed: isFeatureAllowed,
  minimumPlanLabel: ref('Basic'),
  requestUpgrade,
}))
mockNuxtImport('useCrisp', () => () => ({ isEnabled: false }))
mockNuxtImport('useAlert', () => () => ({ error: alertError, success: alertSuccess }))

const Settings = defineComponent({
  props: ['integrationData', 'formIntegration'],
  template: `
    <div data-test="settings">
      <input id="data.title" name="data.title" data-test="title" v-model="integrationData.data.title"
        :aria-invalid="integrationData.errors.has('data.title') ? 'true' : null" />
      <span data-test="status">{{ integrationData.status }}</span>
      <span data-test="destination">{{ formIntegration?.data?.spreadsheet_id }}</span>
    </div>
  `,
})

const IssuanceHistory = defineComponent({
  props: ['formId', 'formIntegrationId'],
  template: '<div data-test="issuance-history">Stored issuance history</div>',
})

vi.mock('~/composables/components/useComponentRegistry', () => ({
  useComponentRegistry: () => ({
    getIntegrationComponent: () => Settings,
    getIntegrationRecordComponent: (name: string) => name === 'MorningIssuanceHistory' ? IssuanceHistory : null,
  }),
}))

const ModalStub = defineComponent({
  props: ['content'],
  template: '<div><h2><slot name="title" /></h2><slot name="actions" /><slot name="body" /><slot name="footer" /></div>',
})
const stubs = {
  UModal: ModalStub,
  OverlayScrollbarsComponent: { template: '<div><slot /></div>' },
  VForm: { template: '<form><slot /></form>' },
  UButton: {
    props: ['label', 'disabled', 'loading'],
    emits: ['click'],
    template: '<button :disabled="disabled || loading" @click="$emit(\'click\', $event)">{{ label }}<slot /></button>',
  },
  UAlert: {
    props: ['title'],
    template: '<div role="alert">{{ title }}<slot name="actions" /></div>',
  },
  USkeleton: { template: '<div data-test="skeleton" />' },
  Icon: true,
  ProTag: true,
}

function record(id = 51, title = 'Saved settings'): SavedIntegration {
  return {
    id,
    integration_id: 'google_sheets',
    status: 'active',
    oauth_id: '9',
    data: { title, spreadsheet_id: `sheet-${id}` },
    logic: null,
  }
}

const wrappers: ReturnType<typeof mount>[] = []
const fixtures: HTMLElement[] = []
function mountModal(props = {}, attachTo?: HTMLElement) {
  const wrapper = mount(IntegrationModal, {
    attachTo,
    props: {
      show: true,
      form: { id: 7 },
      integrationKey: 'google_sheets',
      integration: { id: 'google_sheets', name: 'Google Sheets' },
      formIntegrationId: 51,
      ...props,
    },
    global: { stubs },
  })
  wrappers.push(wrapper)
  return wrapper
}

function button(wrapper: ReturnType<typeof mount>, label: string) {
  const found = wrapper.findAll('button').find(item => item.text() === label)
  if (!found) throw new Error(`Missing button: ${label}`)
  return found
}

beforeEach(() => {
  vi.clearAllMocks()
  records.value = [record()]
  isError.value = false
  isSuccess.value = true
  isFetching.value = false
  isPending.value = false
  isFeatureAllowed.value = true
  create.mockResolvedValue({ message: 'Saved' })
  update.mockResolvedValue({ message: 'Saved' })
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  fixtures.splice(0).forEach(element => element.remove())
})

describe('IntegrationModal saved settings lifecycle', () => {
  it('keeps stored Morning records visible when the plan locks settings and saving', async () => {
    isFeatureAllowed.value = false
    records.value = [{ ...record(), integration_id: 'morning' }]
    const wrapper = mountModal({
      integrationKey: 'morning',
      integration: { id: 'morning', ...integrationDefinitions.morning },
    })
    await flushPromises()

    expect(wrapper.find('[data-test="settings"]').exists()).toBe(true)
    expect(wrapper.getComponent(IssuanceHistory).props()).toEqual({
      formId: 7,
      formIntegrationId: 51,
    })
    expect(button(wrapper, 'common.save').attributes('disabled')).toBeUndefined()
    await button(wrapper, 'common.save').trigger('click')
    expect(requestUpgrade).toHaveBeenCalledOnce()
    expect(create).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('opens pricing on a locked Save even when the inert form has invalid required fields', async () => {
    isFeatureAllowed.value = false
    records.value = [{ ...record(), integration_id: 'slack' }]
    const host = document.createElement('div')
    document.body.append(host)
    fixtures.push(host)
    const wrapper = mountModal({
      integrationKey: 'slack', integration: { id: 'slack', ...integrationDefinitions.slack },
    }, host)
    await flushPromises()
    const input = wrapper.get<HTMLInputElement>('[data-test="title"]')
    input.element.required = true
    await input.setValue('')
    expect(input.element.closest('[inert]')).not.toBeNull()
    expect(button(wrapper, 'common.save').attributes('type')).toBe('button')
    await button(wrapper, 'common.save').trigger('click')
    expect(requestUpgrade).toHaveBeenCalledOnce()
    expect(update).not.toHaveBeenCalled()
  })

  it('uses the current saved status when a previously mounted card opens', async () => {
    const wrapper = mountModal({ show: false })
    records.value = [{ ...record(), status: 'inactive' }]

    await wrapper.setProps({ show: true })

    expect(wrapper.get('[data-test="status"]').text()).toBe('inactive')
  })

  it('discards a cancelled draft on reopen without changing the saved record', async () => {
    const wrapper = mountModal()
    await wrapper.get('[data-test="title"]').setValue('Unsaved changes')
    expect(records.value?.[0].data.title).toBe('Saved settings')
    await button(wrapper, 'common.close').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)

    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })

    expect(wrapper.get<HTMLInputElement>('[data-test="title"]').element.value).toBe('Saved settings')
  })

  it('waits for saved settings instead of allowing an empty update', async () => {
    records.value = undefined
    isSuccess.value = false
    isFetching.value = true
    const wrapper = mountModal()

    expect(wrapper.find('[data-test="settings"]').exists()).toBe(false)
    expect(button(wrapper, 'common.save').attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'common.close').attributes('disabled')).toBeUndefined()

    records.value = [record()]
    isSuccess.value = true
    isFetching.value = false
    await flushPromises()

    expect(wrapper.get<HTMLInputElement>('[data-test="title"]').element.value).toBe('Saved settings')
    expect(button(wrapper, 'common.save').attributes('disabled')).toBeUndefined()
  })

  it('replaces the draft when another integration of the same type is selected', async () => {
    records.value = [record(), record(52, 'Second connection')]
    const wrapper = mountModal()
    await wrapper.get('[data-test="title"]').setValue('First connection draft')

    await wrapper.setProps({ formIntegrationId: 52 })

    expect(wrapper.get<HTMLInputElement>('[data-test="title"]').element.value).toBe('Second connection')
  })

  it('refreshes the saved destination without overwriting an open draft', async () => {
    const wrapper = mountModal()
    await wrapper.get('[data-test="title"]').setValue('Still editing')

    records.value = [{
      ...record(),
      data: { title: 'Saved settings', spreadsheet_id: 'provisioned-sheet' },
    }]
    await flushPromises()

    expect(wrapper.get<HTMLInputElement>('[data-test="title"]').element.value).toBe('Still editing')
    expect(wrapper.get('[data-test="destination"]').text()).toBe('provisioned-sheet')
  })

  it('offers retry when settings cannot load, without presenting a new connection', async () => {
    records.value = undefined
    isSuccess.value = false
    isError.value = true
    const wrapper = mountModal()

    expect(wrapper.get('[role="alert"]').text()).toContain('integrations.modal.load_error')
    expect(wrapper.find('[data-test="settings"]').exists()).toBe(false)
    await button(wrapper, 'common.retry').trigger('click')
    expect(retry).toHaveBeenCalledOnce()
    expect(button(wrapper, 'common.save').attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'common.close').attributes('disabled')).toBeUndefined()
  })

  it('cannot save an integration that disappeared from the list', async () => {
    const wrapper = mountModal()
    records.value = []
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain('integrations.modal.not_found')
    expect(button(wrapper, 'common.save').attributes('disabled')).toBeDefined()
    expect(update).not.toHaveBeenCalled()
  })

  it('starts a new connection without carrying over an old destination or account', async () => {
    const wrapper = mountModal()
    await wrapper.setProps({ formIntegrationId: null })
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(create).toHaveBeenCalledWith({
      integration_id: 'google_sheets',
      status: 'active',
      data: {},
      logic: null,
      oauth_id: null,
    })
    expect(update).not.toHaveBeenCalled()
  })

  it('loads email eligibility before offering to save a new notification', async () => {
    records.value = undefined
    isSuccess.value = false
    isFetching.value = true
    isFeatureAllowed.value = false
    const wrapper = mountModal({
      formIntegrationId: null,
      integrationKey: 'email',
      integration: { id: 'email', ...integrationDefinitions.email },
    })
    expect(toValue(listOptions.mock.lastCall?.[0].enabled)).toBe(true)
    expect(button(wrapper, 'common.save').attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'common.close').attributes('disabled')).toBeUndefined()
    await button(wrapper, 'common.save').trigger('click')
    expect(create).not.toHaveBeenCalled()

    records.value = [{ ...record(), integration_id: 'email' }]
    isSuccess.value = true
    isFetching.value = false
    await flushPromises()

    expect(wrapper.find('[data-test="settings"]').exists()).toBe(true)
    expect(button(wrapper, 'common.save').attributes('disabled')).toBeUndefined()
    await button(wrapper, 'common.save').trigger('click')
    expect(requestUpgrade).toHaveBeenCalledOnce()
    expect(create).not.toHaveBeenCalled()
  })

  it('keeps a new email draft visible when a background list refresh fails', async () => {
    records.value = []
    const wrapper = mountModal({
      formIntegrationId: null,
      integrationKey: 'email',
      integration: { id: 'email', ...integrationDefinitions.email },
    })
    await wrapper.get('[data-test="title"]').setValue('Notification draft')
    isSuccess.value = false
    isError.value = true
    await flushPromises()

    expect(wrapper.get<HTMLInputElement>('[data-test="title"]').element.value).toBe('Notification draft')
    expect(button(wrapper, 'common.save').attributes('disabled')).toBeUndefined()
    expect(requestUpgrade).not.toHaveBeenCalled()
  })

  it('connects Save and keyboard submission to one named form without navigating away', async () => {
    const wrapper = mountModal()
    const form = wrapper.get('form')
    expect(wrapper.get('h2').text()).toBe('Google Sheets')
    expect(button(wrapper, 'common.save').attributes()).toMatchObject({
      type: 'submit',
      form: form.attributes('id'),
    })
    await wrapper.get('[data-test="title"]').setValue('Keyboard draft')
    const event = new Event('submit', { bubbles: true, cancelable: true })
    form.element.dispatchEvent(event)
    await flushPromises()
    expect(event.defaultPrevented).toBe(true)
    expect(update).toHaveBeenCalledOnce()
    expect(update.mock.calls[0][0].data.title).toBe('Keyboard draft')
  })

  it('uses the same native submission when an unlocked footer Save is clicked', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    fixtures.push(host)
    const wrapper = mountModal({}, host)
    await wrapper.get('[data-test="title"]').setValue('Clicked draft')
    await button(wrapper, 'common.save').trigger('click')
    await flushPromises()
    expect(update).toHaveBeenCalledOnce()
    expect(update.mock.calls[0][0].data.title).toBe('Clicked draft')
    expect(requestUpgrade).not.toHaveBeenCalled()
  })

  it('prevents another submission while the current save is pending', async () => {
    const wrapper = mountModal()
    isPending.value = true
    await wrapper.get('form').trigger('submit')
    expect(update).not.toHaveBeenCalled()
  })

  it('focuses the first rejected field without discarding its draft', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    fixtures.push(host)
    const wrapper = mountModal({}, host)
    wrapper.get('[data-test="title"]').element.scrollIntoView = vi.fn()
    update.mockRejectedValue({ data: { errors: { 'data.title': ['Choose another title'] } } })
    await wrapper.get('[data-test="title"]').setValue('Rejected title')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(document.activeElement).toBe(wrapper.get('[data-test="title"]').element)
    expect(wrapper.get<HTMLInputElement>('[data-test="title"]').element.value).toBe('Rejected title')
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(wrapper.get('[role="alert"]').text()).toBeTruthy()
    expect(alertError).not.toHaveBeenCalled()
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('restores focus to the opener on each use of a mounted modal', async () => {
    const opener = document.createElement('button')
    const other = document.createElement('button')
    document.body.append(opener, other)
    fixtures.push(opener, other)
    const wrapper = mountModal({ show: false })
    opener.focus()
    await wrapper.setProps({ show: true })
    other.focus()
    const event = new Event('closeAutoFocus', { cancelable: true })
    wrapper.getComponent(ModalStub).props('content').onCloseAutoFocus(event)
    expect(event.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(opener)
  })
})
