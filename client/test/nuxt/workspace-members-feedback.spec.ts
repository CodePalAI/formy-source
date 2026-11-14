// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, ref, toValue } from 'vue'
import { translateHe as translate } from '../support/i18n'

enableAutoUnmount(afterEach)

const memberActions = vi.hoisted(() => ({
  refetchUsers: vi.fn(),
  refetchInvites: vi.fn(),
  invitesOptions: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  resend: vi.fn(),
  cancel: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  confirm: vi.fn(),
}))
const usersQuery = {
  data: ref<Array<{ id: number; name: string; email: string; pivot: { role: string } }>>([]),
  isLoading: ref(false),
  isError: ref(false),
  isFetching: ref(false),
  refetch: memberActions.refetchUsers,
}
const invitesQuery = {
  data: ref<Array<{ id: number; email: string; role: string; status: string }>>([]),
  isLoading: ref(false),
  isError: ref(false),
  isFetching: ref(false),
  refetch: memberActions.refetchInvites,
}
const workspace = ref({ id: 1, is_admin: true, is_readonly: false })
const mutationPending = ref(false)

vi.mock('~/composables/query/useWorkspaceUsers', () => ({
  useWorkspaceUsers: () => ({
    users: () => usersQuery,
    invites: (...args) => {
      memberActions.invitesOptions(...args)
      return invitesQuery
    },
    updateUserRole: () => ({ mutateAsync: memberActions.update, isPending: mutationPending }),
    removeUser: () => ({ mutateAsync: memberActions.remove, isPending: mutationPending }),
    resendInvite: () => ({ mutateAsync: memberActions.resend, isPending: mutationPending }),
    cancelInvite: () => ({ mutateAsync: memberActions.cancel, isPending: mutationPending }),
  }),
}))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace, currentId: computed(() => workspace.value.id) }),
}))
vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: ref({ id: 1 }) }) }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => memberActions,
}))
vi.mock('~/components/workspaces/settings/InviteUser.vue', () => ({
  default: { template: '<div />' },
}))

const Members = (await import('~/components/workspaces/settings/Members.vue')).default

function mountMembers() {
  return mount(Members, {
    global: {
      mocks: { $t: translate },
      stubs: {
        UIcon: true,
        UTooltip: { props: ['text'], template: '<span><slot /></span>' },
        UButton: {
          props: ['label', 'loading', 'disabled'],
          emits: ['click'],
          template: `<button :disabled="disabled || loading" :data-loading="loading"
            @click="$emit('click', $event)">{{ label }}<slot /></button>`,
        },
        UModal: {
          props: ['open', 'title'],
          emits: ['update:open'],
          template: `<section v-if="open" role="dialog"><h2>{{ title }}</h2>
            <button data-close-editor @click="$emit('update:open', false)">Close</button>
            <slot name="body" /></section>`,
        },
        UTable: {
          props: ['data', 'columns', 'loading'],
          template: `<table :data-loading="loading"><tbody>
            <tr v-for="item in data" :key="item.id" :data-row-id="item.id">
              <td v-for="column in columns" :key="column.id || column.accessorKey">
                <slot :name="(column.id || column.accessorKey) + '-cell'" :row="{ original: item }">
                  {{ item[column.accessorKey] }}
                </slot>
              </td>
            </tr>
            <tr v-if="!data.length && !loading"><td>No data</td></tr>
          </tbody></table>`,
        },
        FlatSelectInput: {
          props: ['form', 'name', 'options'],
          template: `<select :value="form[name]" @change="form[name] = $event.target.value">
            <option v-for="option in options" :key="option.value" :value="option.value">{{ option.name }}</option>
          </select>`,
        },
      },
    },
  })
}

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
  for (const action of Object.values(memberActions)) action.mockReset()
  memberActions.refetchUsers.mockResolvedValue({})
  memberActions.refetchInvites.mockResolvedValue({})
  memberActions.update.mockResolvedValue({})
  memberActions.remove.mockResolvedValue({})
  memberActions.resend.mockResolvedValue({})
  memberActions.cancel.mockResolvedValue({})
  workspace.value = { id: 1, is_admin: true, is_readonly: false }
  mutationPending.value = false
  for (const query of [usersQuery, invitesQuery]) {
    query.isLoading.value = false
    query.isError.value = false
    query.isFetching.value = false
  }
  usersQuery.data.value = ['admin', 'user', 'readonly'].map((role, index) => ({
    id: index + 2, name: `Member ${index}`, email: `member-${index}@example.test`, pivot: { role },
  }))
  invitesQuery.data.value = [{ id: 8, email: 'invited@example.test', role: 'user', status: 'pending' }]
})

afterEach(() => vi.unstubAllGlobals())

describe('workspace member query feedback', () => {
  it.each(['users', 'invites', 'both'])('shows a retry instead of an incomplete table when %s fail', async (failed) => {
    usersQuery.data.value = []
    invitesQuery.data.value = []
    usersQuery.isError.value = failed !== 'invites'
    invitesQuery.isError.value = failed !== 'users'
    const wrapper = mountMembers()

    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    expect(wrapper.find('table').exists()).toBe(false)
    await wrapper.get('[role="alert"] button').trigger('click')
    await flushPromises()
    expect(memberActions.refetchUsers).toHaveBeenCalledOnce()
    expect(memberActions.refetchInvites).toHaveBeenCalledOnce()

    usersQuery.isError.value = false
    invitesQuery.isError.value = false
    usersQuery.data.value = [{ id: 2, name: 'Recovered', email: 'recovered@example.test', pivot: { role: 'user' } }]
    await flushPromises()
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.get('table').text()).toContain('Recovered')
  })

  it('does not present cached rows as a complete list after a failed refresh', () => {
    invitesQuery.isError.value = true
    const wrapper = mountMembers()
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    expect(wrapper.find('table').exists()).toBe(false)
  })

  it('disables duplicate retries while either member query is fetching', () => {
    invitesQuery.isError.value = true
    usersQuery.isFetching.value = true
    const wrapper = mountMembers()
    expect(wrapper.get('[role="alert"] button').attributes('disabled')).toBeDefined()
  })

  it('keeps the loading table rather than an error while initial data is pending', () => {
    usersQuery.data.value = []
    invitesQuery.data.value = []
    invitesQuery.isLoading.value = true
    const wrapper = mountMembers()
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.get('table').attributes('data-loading')).toBe('true')
    expect(wrapper.text()).not.toContain('No data')
  })
})

describe('workspace member labels and actions', () => {
  it('uses member wording in the list, actions, and role editor', async () => {
    const wrapper = mountMembers()

    expect(wrapper.get('h3').text()).toBe('חברי סביבת העבודה')
    expect(wrapper.get('button').text()).toBe('הזמנת חבר')
    expect(wrapper.get('[data-row-id="3"] td:nth-child(3)').text()).toBe('חבר')
    expect(wrapper.find('[data-row-id="3"] button[aria-label="הסרת חבר"]').exists()).toBe(true)

    await wrapper.get('[data-row-id="3"] button[aria-label="עריכת תפקיד החבר"]').trigger('click')

    expect(wrapper.get('[role="dialog"] h2').text()).toBe('עריכת תפקיד החבר')
    expect(wrapper.get('option[value="user"]').text()).toBe('חבר')
    expect(wrapper.text()).not.toContain('משתמש')
  })

  it.each(['admin', 'user', 'readonly'])('translates the %s role without changing its stored code', (role) => {
    const wrapper = mountMembers()
    const cells = wrapper.findAll('td').map(cell => cell.text())
    expect(cells).toContain(translate(`workspaces.invite_user.roles.${role}`))
    expect(cells).not.toContain(role)
    expect(usersQuery.data.value.some(user => user.pivot.role === role)).toBe(true)
  })

  it('keeps an unknown server role visible without printing an untranslated key', () => {
    usersQuery.data.value[0].pivot.role = 'future-role'
    const wrapper = mountMembers()
    expect(wrapper.get('table').text()).toContain('future-role')
    expect(wrapper.get('table').text()).not.toContain('workspaces.invite_user.roles.future-role')
  })

  it('names every member and invitation action', () => {
    const wrapper = mountMembers()
    const buttons = wrapper.get('table').findAll('button')
    expect(buttons).toHaveLength(8)
    expect(buttons.every(button => Boolean(button.attributes('aria-label')))).toBe(true)
    const labels = buttons.map(button => button.attributes('aria-label'))
    for (const action of ['edit', 'remove', 'resend', 'cancel']) {
      expect(labels).toContain(translate(`workspaces.settings.members.tooltips.${action}`))
    }
  })

  it.each(['user', 'admin', 'readonly'])('edits and submits the original %s role code, not its label', async (role) => {
    const wrapper = mountMembers()
    await wrapper.get('[data-row-id="4"] button').trigger('click')
    const select = wrapper.get('select')
    expect((select.element as HTMLSelectElement).value).toBe('readonly')
    await select.setValue(role)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(memberActions.update).toHaveBeenCalledWith({ workspaceId: 1, userId: 4, data: { role } })
  })

  describe('workspace member operation ownership', () => {
    for (const action of ['remove', 'resend', 'cancel'] as const) {
      it.each([false, true])(`retains the original ${action} target after switching, with unmount=%s`, async (unmount) => {
        const wrapper = mountMembers()
        const id = action === 'remove' ? 2 : 8
        await wrapper.get(`[data-row-id="${id}"] button[aria-label="${translate(`workspaces.settings.members.tooltips.${action}`)}"]`)
          .trigger('click')
        expect(memberActions.confirm).toHaveBeenCalledOnce()
        expect(memberActions[action]).not.toHaveBeenCalled()
        workspace.value = { ...workspace.value, id: 2 }
        if (unmount) wrapper.unmount()
        await flushPromises()

        memberActions.confirm.mock.calls[0][1]()
        await flushPromises()

        expect(memberActions[action]).toHaveBeenCalledWith({
          workspaceId: 1,
          [action === 'remove' ? 'userId' : 'inviteId']: id,
        })
      })
    }

    it('closes a role editor with an explanation when the workspace changes', async () => {
      const wrapper = mountMembers()
      await wrapper.get('[data-row-id="4"] button').trigger('click')
      await wrapper.get('select').setValue('admin')
      workspace.value = { ...workspace.value, id: 2 }
      await flushPromises()

      expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
      expect(memberActions.update).not.toHaveBeenCalled()
      expect(memberActions.warning).toHaveBeenCalledOnce()
    })

    it('does not close an editor when only the current workspace data refreshes', async () => {
      const wrapper = mountMembers()
      await wrapper.get('[data-row-id="4"] button').trigger('click')
      await wrapper.get('select').setValue('admin')
      workspace.value = { ...workspace.value }
      await flushPromises()

      expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
      expect((wrapper.get('select').element as HTMLSelectElement).value).toBe('admin')
      expect(memberActions.warning).not.toHaveBeenCalled()
    })

    it.each([false, true])('does not let an earlier role response close a new editor, with workspace change=%s', async (switchWorkspace) => {
      let finish: (data: object) => void = () => { throw new Error('Role request did not start') }
      memberActions.update.mockImplementation(() => new Promise(resolve => { finish = resolve }))
      const wrapper = mountMembers()
      await wrapper.get('[data-row-id="4"] button').trigger('click')
      await wrapper.get('select').setValue('user')
      await wrapper.get('form').trigger('submit')
      if (switchWorkspace) {
        workspace.value = { ...workspace.value, id: 2 }
        await flushPromises()
        expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
      } else {
        await wrapper.get('[data-close-editor]').trigger('click')
      }
      await wrapper.get('[data-row-id="4"] button').trigger('click')
      await wrapper.get('select').setValue('admin')

      finish({ message: 'Earlier role update completed' })
      await flushPromises()

      expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
      expect((wrapper.get('select').element as HTMLSelectElement).value).toBe('admin')
    })
  })

  it('does not reveal administration actions to a read-only workspace member', () => {
    workspace.value = { id: 1, is_admin: false, is_readonly: true }
    const wrapper = mountMembers()
    expect(wrapper.get('table').findAll('button')).toHaveLength(0)
    expect(wrapper.findAll('button')).toHaveLength(0)
  })
})

describe('workspace member query permissions', () => {
  it.each([false, true])('keeps permitted member rows when invitations are forbidden, with readonly=%s', (readonly) => {
    workspace.value = { id: 1, is_admin: false, is_readonly: readonly }
    invitesQuery.isError.value = true
    const wrapper = mountMembers()

    expect(wrapper.find('table').exists()).toBe(true)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.get('table').text()).toContain('member-0@example.test')
    expect(wrapper.text()).not.toContain('invited@example.test')
    expect(wrapper.findAll('button')).toHaveLength(0)
  })

  it('does not offer the administrator-only invitation action to an ordinary member', () => {
    workspace.value = { id: 1, is_admin: false, is_readonly: false }
    const wrapper = mountMembers()

    expect(wrapper.findAll('button')).toHaveLength(0)
  })

  it('reactively enables invitation reads only for an administrator', async () => {
    workspace.value = { id: 1, is_admin: false, is_readonly: false }
    mountMembers()
    const options = memberActions.invitesOptions.mock.calls[0][1]

    expect(toValue(options?.enabled)).toBe(false)
    workspace.value = { id: 1, is_admin: true, is_readonly: false }
    await flushPromises()
    expect(toValue(options.enabled)).toBe(true)
  })

  it('ignores loading and cached rows from an invitation query the member cannot use', () => {
    workspace.value = { id: 1, is_admin: false, is_readonly: true }
    invitesQuery.isLoading.value = true
    invitesQuery.isFetching.value = true
    const wrapper = mountMembers()

    expect(wrapper.get('table').attributes('data-loading')).toBe('false')
    expect(wrapper.get('table').findAll('tr')).toHaveLength(3)
    expect(wrapper.text()).not.toContain('invited@example.test')
  })

  it('retries only permitted member reads for a non-administrator', async () => {
    workspace.value = { id: 1, is_admin: false, is_readonly: true }
    usersQuery.isError.value = true
    invitesQuery.isError.value = true
    const wrapper = mountMembers()
    await wrapper.get('[role="alert"] button').trigger('click')
    await flushPromises()

    expect(memberActions.refetchUsers).toHaveBeenCalledOnce()
    expect(memberActions.refetchInvites).not.toHaveBeenCalled()
  })

  it('drops privileged invitation rows and controls when administration access is revoked', async () => {
    const wrapper = mountMembers()
    expect(wrapper.get('table').text()).toContain('invited@example.test')
    workspace.value = { id: 1, is_admin: false, is_readonly: true }
    invitesQuery.isError.value = true
    await flushPromises()

    expect(wrapper.find('table').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('invited@example.test')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.findAll('button')).toHaveLength(0)
  })

  it('closes a role editor when administration access is lost without changing workspace', async () => {
    const wrapper = mountMembers()
    await wrapper.get('[data-row-id="4"] button').trigger('click')
    await wrapper.get('select').setValue('admin')
    workspace.value = { id: 1, is_admin: false, is_readonly: true }
    await flushPromises()

    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(memberActions.update).not.toHaveBeenCalled()
    expect(memberActions.warning).toHaveBeenCalledOnce()
    workspace.value = { id: 1, is_admin: true, is_readonly: false }
    await flushPromises()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })
})
