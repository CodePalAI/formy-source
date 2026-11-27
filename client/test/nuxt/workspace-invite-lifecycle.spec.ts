// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, defineComponent, reactive, ref } from 'vue'
import { translateHe as translate } from '../support/i18n'

enableAutoUnmount(afterEach)

const actions = vi.hoisted(() => ({
  add: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn(),
  upgrade: vi.fn(), planError: vi.fn(), handlePlanError: vi.fn(),
}))
const workspace = ref({ id: 1, name: 'Original workspace', is_admin: true })

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: ref({ active_license: null }) }) }),
}))
vi.mock('~/composables/query/useWorkspaceUsers', () => ({
  useWorkspaceUsers: () => ({
    addUser: () => ({ isPending: ref(false), mutateAsync: actions.add }),
    // The seat headline reads both to decide whether this invitation is the
    // one that starts costing money.
    users: () => ({ data: ref([]) }),
    invites: () => ({ data: ref([]) }),
  }),
}))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace, currentId: computed(() => workspace.value.id) }),
}))
vi.mock('~/composables/useAlert', () => ({ useAlert: () => actions }))
vi.mock('~/composables/useCrisp', () => ({
  useCrisp: () => ({ isEnabled: false, openHelpdeskArticle: vi.fn() }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: () => false, useFeatureFlagRef: () => ref(false),
}))
vi.mock('~/composables/usePlanFeatureGate', () => ({
  usePlanFeatureGate: () => ({
    isAllowed: ref(true),
    minimumPlanLabel: ref(translate('plan_limits.plan_labels.basic')),
    requestUpgrade: actions.upgrade,
  }),
}))
vi.mock('~/composables/useWorkspaceAbilities', () => ({
  useWorkspaceAbilities: () => ({ limit: () => null }),
}))
vi.mock('~/composables/usePlanMatrix', () => ({
  usePlanMatrix: () => ({ extraSeatPrice: ref({ monthly: 0, yearly: 0 }), currencySymbol: ref('') }),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  isPlanLimitError: actions.planError, handlePlanLimitError: actions.handlePlanError,
}))
vi.mock('~/composables/useForm', () => ({
  useForm: (fields: Record<string, unknown>) => {
    const form = reactive({ ...fields, reset: vi.fn() })
    form.reset.mockImplementation(() => Object.assign(form, fields))
    return form
  },
}))

const InviteUser = (await import('~/components/workspaces/settings/InviteUser.vue')).default

function mountInvite() {
  const open = ref(true)
  const wrapper = mount(defineComponent({
    components: { InviteUser },
    setup: () => ({ open }),
    template: '<InviteUser v-model="open" />',
  }), {
    global: {
      stubs: {
        UModal: {
          props: ['open', 'title', 'close'],
          emits: ['update:open'],
          template: `<section v-if="open" role="dialog" :aria-label="title">
            <slot v-if="$slots.header" name="header" />
            <header v-else><h2>{{ title }}</h2><slot name="actions" />
              <button data-dismiss :aria-label="close?.['aria-label']" @click="$emit('update:open', false)">X</button>
            </header>
            <slot name="body" />
          </section>`,
        },
        VForm: { template: '<form><slot /></form>' },
        TextInput: {
          props: ['form', 'name', 'label'],
          template: '<input v-model="form[name]" :name="name" :aria-label="label" />',
        },
        FlatSelectInput: {
          props: ['form', 'name', 'options'],
          template: `<select v-model="form[name]" :name="name">
            <option v-for="option in options" :key="option.value" :value="option.value">{{ option.name }}</option>
          </select>`,
        },
        UButton: {
          props: ['disabled', 'loading'],
          template: '<button :disabled="disabled || loading"><slot /></button>',
        },
        UAlert: true,
        NuxtLink: true,
      },
    },
  })
  return { wrapper, open, invite: wrapper.getComponent(InviteUser) }
}

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
  workspace.value = { id: 1, name: 'Original workspace', is_admin: true }
  for (const action of Object.values(actions)) action.mockReset()
  actions.add.mockResolvedValue({ message: 'Member added' })
  actions.planError.mockReturnValue(false)
})

afterEach(() => vi.unstubAllGlobals())

describe('workspace invitation lifecycle', () => {
  it('invites a member with Hebrew labels while submitting the original user role', async () => {
    const { wrapper } = mountInvite()

    expect(wrapper.get('[role="dialog"]').attributes('aria-label')).toBe('הזמנת חבר חדש')
    expect(wrapper.get('button[type="submit"]').text()).toBe('הזמנת חבר')
    expect(wrapper.get('input[name="email"]').attributes('placeholder')).toBe('הוספת חבר חדש לפי כתובת אימייל')
    expect(wrapper.get('option[value="user"]').text()).toBe('חבר')
    expect(wrapper.text()).not.toContain('משתמש')

    await wrapper.get('input[name="email"]').setValue('member@example.test')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(actions.add).toHaveBeenCalledWith({ workspaceId: 1, email: 'member@example.test', role: 'user' })
  })

  it('provides an accessible title and a named close control', () => {
    const { wrapper } = mountInvite()

    expect(wrapper.get('[role="dialog"]').attributes('aria-label')).toBe(translate('workspaces.invite_user.modal_title'))
    expect(wrapper.get('[data-dismiss]').attributes('aria-label')).toBe(translate('common.close'))
  })

  it('closes and clears an old-workspace draft with an explanation before it can be submitted elsewhere', async () => {
    const { wrapper, open } = mountInvite()
    await wrapper.get('input[name="email"]').setValue('old@example.test')
    await wrapper.get('select[name="role"]').setValue('admin')
    workspace.value = { id: 2, name: 'Next workspace', is_admin: true }
    await flushPromises()

    expect(open.value).toBe(false)
    expect(actions.warning).toHaveBeenCalledOnce()
    expect(actions.add).not.toHaveBeenCalled()
    open.value = true
    await flushPromises()
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('')
    expect((wrapper.get('select').element as HTMLSelectElement).value).toBe('user')
  })

  it('preserves a draft when only data for the same workspace refreshes', async () => {
    const { wrapper, open } = mountInvite()
    await wrapper.get('input[name="email"]').setValue('draft@example.test')
    workspace.value = { ...workspace.value, name: 'Renamed workspace' }
    await flushPromises()

    expect(open.value).toBe(true)
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('draft@example.test')
    expect(actions.warning).not.toHaveBeenCalled()
  })

  it('submits the current workspace and member data and then closes normally', async () => {
    const { wrapper, open, invite } = mountInvite()
    await wrapper.get('input[name="email"]').setValue('new@example.test')
    await wrapper.get('select[name="role"]').setValue('admin')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(actions.add).toHaveBeenCalledWith({ workspaceId: 1, email: 'new@example.test', role: 'admin' })
    expect(open.value).toBe(false)
    expect(invite.emitted('user-added')).toHaveLength(1)
  })

  it.each([false, true])('preserves a reopened draft after an earlier success, with workspace change=%s', async (switchWorkspace) => {
    let finish: (value: object) => void = () => { throw new Error('Invitation request did not start') }
    actions.add.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const { wrapper, open, invite } = mountInvite()
    await wrapper.get('input[name="email"]').setValue('earlier@example.test')
    await wrapper.get('form').trigger('submit')
    if (switchWorkspace) {
      workspace.value = { id: 2, name: 'Next workspace', is_admin: true }
      await flushPromises()
      expect(open.value).toBe(false)
    } else {
      open.value = false
      await flushPromises()
    }
    open.value = true
    await flushPromises()
    await wrapper.get('input[name="email"]').setValue('new-draft@example.test')
    await wrapper.get('select[name="role"]').setValue('admin')

    finish({ message: 'Earlier invitation completed' })
    await flushPromises()

    expect(open.value).toBe(true)
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('new-draft@example.test')
    expect((wrapper.get('select').element as HTMLSelectElement).value).toBe('admin')
    expect(invite.emitted('user-added')).toBeUndefined()
    expect(actions.success).toHaveBeenCalledOnce()
  })

  it('reports an earlier failure without discarding the next-workspace draft', async () => {
    let fail: (error: Error) => void = () => { throw new Error('Invitation request did not start') }
    actions.add.mockImplementation(() => new Promise((_resolve, reject) => { fail = reject }))
    const { wrapper, open } = mountInvite()
    await wrapper.get('input[name="email"]').setValue('earlier@example.test')
    await wrapper.get('form').trigger('submit')
    workspace.value = { id: 2, name: 'Next workspace', is_admin: true }
    await flushPromises()
    open.value = true
    await flushPromises()
    await wrapper.get('input[name="email"]').setValue('new-draft@example.test')

    fail(new Error('Controlled invitation failure'))
    await flushPromises()

    expect(open.value).toBe(true)
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('new-draft@example.test')
    expect(actions.error).toHaveBeenCalledOnce()
  })

  it('closes and clears a standalone invitation when administration access is revoked', async () => {
    const { wrapper, open } = mountInvite()
    await wrapper.get('input[name="email"]').setValue('privileged-draft@example.test')
    workspace.value = { ...workspace.value, is_admin: false }
    await flushPromises()

    expect(open.value).toBe(false)
    expect(actions.warning).toHaveBeenCalledWith(translate('workspaces.settings.members.permissions_changed'))
    expect(actions.add).not.toHaveBeenCalled()
    workspace.value = { ...workspace.value, is_admin: true }
    await flushPromises()
    expect(open.value).toBe(false)
    open.value = true
    await flushPromises()
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('')
  })
})
