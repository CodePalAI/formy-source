// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { ref, toValue } from 'vue'
import { translateHe as translate } from '../support/i18n'

enableAutoUnmount(afterEach)

const settingsActions = vi.hoisted(() => ({
  updateProfile: vi.fn(),
  updateWorkspace: vi.fn(),
  deleteAccount: vi.fn(),
  removeWorkspace: vi.fn(),
  leaveWorkspace: vi.fn(),
  invalidateUser: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  confirm: vi.fn(),
  closeWorkspaceSettings: vi.fn(),
  navigate: vi.fn(),
}))
mockNuxtImport('useRouter', () => () => ({ push: settingsActions.navigate }))
const user = ref({
  id: 1, name: 'Original user', email: 'owner@example.test',
  can_change_email: true, contacts_tour_completed_at: null as string | null,
})
const workspace = ref({
  id: 1, name: 'Original workspace', icon: 'A', is_admin: true, is_readonly: false,
  has_morning_connections: false,
})
const pending = ref(false)
const workspaceSettingsOpen = ref(true)
const workspaceSettingsTab = ref<string | null>('information')

function departureMutation(
  action: typeof settingsActions.removeWorkspace,
  options: { onMutate?: (id: number) => unknown; onSuccess?: (data: unknown, id: number, context: unknown) => unknown } = {},
) {
  return {
    isPending: pending,
    mutateAsync: (id: number) => {
      const context = options.onMutate?.(id)
      return action(id).then((data: unknown) => {
        const completion = options.onSuccess?.(data, id, context)
        if (workspace.value.id === id) {
          workspace.value = { ...workspace.value, id: 2, name: 'Another workspace' }
        }
        return Promise.resolve(completion).then(() => data)
      })
    },
  }
}

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({
    user: () => ({ data: user }),
    updateProfile: () => ({ mutateAsync: settingsActions.updateProfile, isPending: pending }),
    deleteAccount: () => ({ mutateAsync: settingsActions.deleteAccount, isPending: pending }),
    invalidateUser: settingsActions.invalidateUser,
  }),
}))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/query/useWorkspaces', () => ({
  useWorkspaces: () => ({
    update: (workspaceId: number | (() => number)) => ({
      mutateAsync: (data: unknown) => settingsActions.updateWorkspace(toValue(workspaceId), data),
      isPending: pending,
    }),
    remove: (options: Parameters<typeof departureMutation>[1]) => departureMutation(settingsActions.removeWorkspace, options),
    leave: (options: Parameters<typeof departureMutation>[1]) => departureMutation(settingsActions.leaveWorkspace, options),
  }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => settingsActions,
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({
    closeWorkspaceSettings: settingsActions.closeWorkspaceSettings,
    isWorkspaceSettingsOpen: workspaceSettingsOpen,
    workspaceSettingsTab,
  }),
}))

const Account = (await import('~/components/users/settings/Account.vue')).default
const Information = (await import('~/components/workspaces/settings/Information.vue')).default

const global = {
  mocks: { $t: translate },
  stubs: {
    VForm: { name: 'VForm', emits: ['submit'], template: '<div><slot /></div>' },
    TextInput: {
      name: 'TextInput',
      props: ['form', 'name', 'label', 'disabled', 'nativeType', 'ui'],
      template: `<label>{{ label }}<input :name="name" :value="form[name]"
        :type="nativeType || 'text'" :disabled="disabled"
        @input="form[name] = $event.target.value" /><slot name="help" /></label>`,
    },
    UButton: {
      props: ['label', 'loading', 'disabled'],
      emits: ['click'],
      template: '<button :disabled="disabled || loading" @click="$emit(\'click\', $event)">{{ label }}<slot /></button>',
    },
    UIcon: true,
    NuxtLink: { template: '<a><slot /></a>' },
  },
}
const mountAccount = () => mount(Account, { global })
const mountWorkspace = () => mount(Information, { global })
const input = (wrapper: ReturnType<typeof mount>, name: string) => wrapper.get(`input[name="${name}"]`)
const value = (wrapper: ReturnType<typeof mount>, name: string) =>
  (input(wrapper, name).element as HTMLInputElement).value

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
  for (const action of Object.values(settingsActions)) action.mockReset()
  pending.value = false
  workspaceSettingsOpen.value = true
  workspaceSettingsTab.value = 'information'
  settingsActions.closeWorkspaceSettings.mockImplementation(() => {
    workspaceSettingsOpen.value = false
    workspaceSettingsTab.value = null
    return Promise.resolve()
  })
  settingsActions.navigate.mockResolvedValue(undefined)
  user.value = {
    id: 1, name: 'Original user', email: 'owner@example.test',
    can_change_email: true, contacts_tour_completed_at: null,
  }
  workspace.value = {
    id: 1, name: 'Original workspace', icon: 'A', is_admin: true, is_readonly: false,
    has_morning_connections: false,
  }
  settingsActions.updateProfile.mockImplementation(data => {
    user.value = { ...user.value, name: data.name, email: data.email }
    return Promise.resolve({ ...user.value })
  })
  settingsActions.updateWorkspace.mockResolvedValue({})
})
afterEach(() => vi.unstubAllGlobals())

describe('profile mutation feedback', () => {
  it('remembers that the submitted request changed email after the cache has updated', async () => {
    const wrapper = mountAccount()
    const form = wrapper.getComponent({ name: 'TextInput' }).props('form')
    await input(wrapper, 'email').setValue('changed@example.test')
    await input(wrapper, 'current_password').setValue('test-password')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(user.value.email).toBe('changed@example.test')
    expect(settingsActions.success).toHaveBeenCalledWith('הפרטים עודכנו. שלחנו קישור אימות לכתובת החדשה.')
    expect(settingsActions.invalidateUser).toHaveBeenCalledOnce()
    expect(form.current_password).toBe('')
  })

  it('keeps the ordinary success message for a name-only change', async () => {
    const wrapper = mountAccount()
    await input(wrapper, 'name').setValue('New name')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(settingsActions.success).toHaveBeenCalledWith('הפרטים שלכם עודכנו!')
  })

  it('does not classify a casing-only address edit as a new address', async () => {
    const wrapper = mountAccount()
    await input(wrapper, 'email').setValue('OWNER@example.test')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(settingsActions.success).toHaveBeenCalledWith('הפרטים שלכם עודכנו!')
  })

  it('still clears the confirmation password when saving fails', async () => {
    settingsActions.updateProfile.mockRejectedValue({ data: { message: 'הסיסמה הנוכחית שגויה.' } })
    const wrapper = mountAccount()
    const form = wrapper.getComponent({ name: 'TextInput' }).props('form')
    await input(wrapper, 'email').setValue('changed@example.test')
    await input(wrapper, 'current_password').setValue('test-password')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(form.current_password).toBe('')
    expect(settingsActions.error).toHaveBeenCalledWith('הסיסמה הנוכחית שגויה.')
  })
})

describe('profile draft synchronization', () => {
  it('keeps all typed fields when unrelated user metadata refreshes', async () => {
    const wrapper = mountAccount()
    await input(wrapper, 'name').setValue('Draft name')
    await input(wrapper, 'email').setValue('draft@example.test')
    await input(wrapper, 'current_password').setValue('test-password')
    user.value = { ...user.value, contacts_tour_completed_at: '2026-09-05T09:00:00Z' }
    await flushPromises()
    expect(value(wrapper, 'name')).toBe('Draft name')
    expect(value(wrapper, 'email')).toBe('draft@example.test')
    expect(value(wrapper, 'current_password')).toBe('test-password')
  })

  it('still updates the fields when the persisted profile values change', async () => {
    const wrapper = mountAccount()
    user.value = { ...user.value, name: 'Saved elsewhere', email: 'saved@example.test' }
    await flushPromises()
    expect(value(wrapper, 'name')).toBe('Saved elsewhere')
    expect(value(wrapper, 'email')).toBe('saved@example.test')
  })

  it('resets drafts and secrets when the authenticated identity changes', async () => {
    const wrapper = mountAccount()
    const form = wrapper.getComponent({ name: 'TextInput' }).props('form')
    await input(wrapper, 'name').setValue('Draft name')
    await input(wrapper, 'email').setValue('draft@example.test')
    await input(wrapper, 'current_password').setValue('test-password')
    user.value = { ...user.value, id: 2 }
    await flushPromises()
    expect(value(wrapper, 'name')).toBe('Original user')
    expect(value(wrapper, 'email')).toBe('owner@example.test')
    expect(form.current_password).toBe('')
  })

  it('clears a password when the account no longer allows password-confirmed email changes', async () => {
    const wrapper = mountAccount()
    const form = wrapper.getComponent({ name: 'TextInput' }).props('form')
    await input(wrapper, 'email').setValue('draft@example.test')
    await input(wrapper, 'current_password').setValue('test-password')
    user.value = { ...user.value, can_change_email: false }
    await flushPromises()
    expect(input(wrapper, 'email').attributes('disabled')).toBeDefined()
    expect(form.current_password).toBe('')
  })
})

describe('workspace information editing', () => {
  it('saves the displayed workspace after the active workspace changes in place', async () => {
    const wrapper = mountWorkspace()
    workspace.value = { ...workspace.value, id: 2, name: 'Another workspace' }
    await flushPromises()
    await input(wrapper, 'name').setValue('Destination draft')
    wrapper.getComponent({ name: 'VForm' }).vm.$emit('submit', new Event('submit'))
    await flushPromises()

    expect(settingsActions.updateWorkspace).toHaveBeenCalledExactlyOnceWith(2, {
      name: 'Destination draft', emoji: 'A',
    })
  })

  it.each(['success', 'error'] as const)('keeps an earlier save %s out of the destination form state', async outcome => {
    let resolve!: (value: unknown) => void
    let reject!: (error: unknown) => void
    settingsActions.updateWorkspace.mockReturnValue(new Promise((yes, no) => {
      resolve = yes
      reject = no
    }))
    const wrapper = mountWorkspace()
    await input(wrapper, 'name').setValue('Source draft')
    wrapper.getComponent({ name: 'VForm' }).vm.$emit('submit', new Event('submit'))
    await flushPromises()
    workspace.value = { ...workspace.value, id: 2, name: 'Another workspace' }
    await flushPromises()
    await input(wrapper, 'name').setValue('Destination draft')
    const destinationForm = wrapper.getComponent({ name: 'TextInput' }).props('form')
    const destinationBusy = destinationForm.busy

    if (outcome === 'error') reject({ data: { errors: { name: ['The source name was rejected.'] } } })
    else resolve({})
    await flushPromises()

    expect(destinationBusy).toBe(false)
    expect(destinationForm.errors.has('name')).toBe(false)
    expect(destinationForm.successful).toBe(false)
    expect(value(wrapper, 'name')).toBe('Destination draft')
  })

  it('keeps name and icon drafts when unrelated workspace metadata refreshes', async () => {
    const wrapper = mountWorkspace()
    await input(wrapper, 'name').setValue('Draft workspace')
    await input(wrapper, 'emoji').setValue('B')
    workspace.value = { ...workspace.value, has_morning_connections: true }
    await flushPromises()
    expect(value(wrapper, 'name')).toBe('Draft workspace')
    expect(value(wrapper, 'emoji')).toBe('B')
  })

  it('updates clean fields when the saved name or icon changes', async () => {
    const wrapper = mountWorkspace()
    workspace.value = { ...workspace.value, name: 'Saved workspace', icon: 'C' }
    await flushPromises()
    expect(value(wrapper, 'name')).toBe('Saved workspace')
    expect(value(wrapper, 'emoji')).toBe('C')
  })

  it('resets a draft on a different workspace even when its initial fields are identical', async () => {
    const wrapper = mountWorkspace()
    await input(wrapper, 'name').setValue('Previous workspace draft')
    workspace.value = { ...workspace.value, id: 2 }
    await flushPromises()
    expect(value(wrapper, 'name')).toBe('Original workspace')
  })

  it.each([
    { message: 'Server Error', expected: 'לא הצלחנו לעדכן את פרטי סביבת העבודה.' },
    { message: 'אין הרשאה לעדכן את סביבת העבודה.', expected: 'אין הרשאה לעדכן את סביבת העבודה.' },
  ])('shows a readable error for $message and retains the submitted draft', async ({ message, expected }) => {
    settingsActions.updateWorkspace.mockRejectedValue({ data: { message } })
    const wrapper = mountWorkspace()
    await input(wrapper, 'name').setValue('Draft workspace')
    wrapper.getComponent({ name: 'VForm' }).vm.$emit('submit', new Event('submit'))
    await flushPromises()
    expect(settingsActions.error).toHaveBeenCalledWith(expected)
    expect(value(wrapper, 'name')).toBe('Draft workspace')
    expect(settingsActions.success).not.toHaveBeenCalled()
  })
})

describe.each(['delete', 'leave'] as const)('workspace %s confirmation', (operation) => {
  const action = () => operation === 'delete'
    ? settingsActions.removeWorkspace
    : settingsActions.leaveWorkspace

  const requestConfirmation = async (wrapper: ReturnType<typeof mountWorkspace>) => {
    const label = translate(`workspaces.settings.information.${operation}_action`)
    const button = wrapper.findAll('button').find(candidate => candidate.text() === label)
    if (!button) throw new Error(`Missing ${operation} button`)
    await button.trigger('click')
    expect(settingsActions.confirm).toHaveBeenCalledOnce()
    return settingsActions.confirm.mock.calls[0][1]
  }

  beforeEach(() => {
    workspace.value = { ...workspace.value, is_admin: operation === 'delete' }
    action().mockRejectedValue({ data: { message: 'Controlled workspace action failure' } })
  })

  it.each([false, true])('retains the original workspace after switching, with unmount=%s', async (unmount) => {
    const wrapper = mountWorkspace()
    const confirm = await requestConfirmation(wrapper)
    if (unmount) wrapper.unmount()
    workspace.value = { ...workspace.value, id: 2, name: 'Another workspace' }
    await flushPromises()

    confirm()
    await flushPromises()

    expect(action()).toHaveBeenCalledExactlyOnceWith(1)
  })

  it('does not mutate before confirmation and still acts on an unchanged workspace', async () => {
    const wrapper = mountWorkspace()
    const confirm = await requestConfirmation(wrapper)
    expect(action()).not.toHaveBeenCalled()

    confirm()
    await flushPromises()

    expect(action()).toHaveBeenCalledExactlyOnceWith(1)
  })

  it('still closes the original settings view when a successful departure selects a fallback workspace', async () => {
    action().mockResolvedValue({ message: 'Workspace departure succeeded' })
    const wrapper = mountWorkspace()
    const confirm = await requestConfirmation(wrapper)
    confirm()
    await flushPromises()

    expect(workspace.value.id).toBe(2)
    expect(settingsActions.closeWorkspaceSettings).toHaveBeenCalledOnce()
    expect(settingsActions.navigate).toHaveBeenCalledExactlyOnceWith({ name: 'home', query: {} })
  })

  it.each([false, true])('preserves a newer destination view on late success, with reopen=%s', async reopen => {
    let reply!: (value: unknown) => void
    action().mockReturnValue(new Promise(resolve => { reply = resolve }))
    let wrapper = mountWorkspace()
    const confirm = await requestConfirmation(wrapper)
    confirm()
    await flushPromises()
    if (reopen) wrapper.unmount()
    workspace.value = { ...workspace.value, id: 2, name: 'Another workspace' }
    if (reopen) wrapper = mountWorkspace()
    await flushPromises()
    await input(wrapper, 'name').setValue('Destination draft')
    reply({ message: 'Workspace departure succeeded' })
    await flushPromises()

    expect(settingsActions.success).toHaveBeenCalled()
    expect(settingsActions.closeWorkspaceSettings).not.toHaveBeenCalled()
    expect(settingsActions.navigate).not.toHaveBeenCalled()
    expect(value(wrapper, 'name')).toBe('Destination draft')
  })

  it('does not close destination settings when a stale confirmation is accepted there', async () => {
    action().mockResolvedValue({ message: 'Workspace departure succeeded' })
    const wrapper = mountWorkspace()
    const confirm = await requestConfirmation(wrapper)
    workspace.value = { ...workspace.value, id: 2, name: 'Another workspace' }
    await flushPromises()
    await input(wrapper, 'name').setValue('Destination draft')
    confirm()
    await flushPromises()

    expect(action()).toHaveBeenCalledExactlyOnceWith(1)
    expect(settingsActions.closeWorkspaceSettings).not.toHaveBeenCalled()
    expect(settingsActions.navigate).not.toHaveBeenCalled()
    expect(value(wrapper, 'name')).toBe('Destination draft')
  })
})
