// @vitest-environment nuxt
//
// A smoke test for the address book page and the pieces it is assembled from.
//
// The page is mostly presentation, and presentation bugs here are the silent
// kind: a binding that throws during render leaves a blank panel rather than an
// error anybody sees, and the selection logic underneath it drives a bulk
// delete. So this covers two things — that every component sets up and renders
// at all, and that the selection state the destructive actions read is the
// state the user actually expressed.
//
// `nuxt.config.ts` drops `@nuxt/ui` under VITEST, so its components never
// resolve here and cannot be clicked. Rendering still evaluates every binding
// in the template, which is what catches the undefined-variable class of bug.

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { enableAutoUnmount } from '@vue/test-utils'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { ref, unref, computed } from 'vue'

enableAutoUnmount(afterEach)

const initialContacts = [
  { id: 1, name: 'דנה כהן', email: 'dana@acme.co.il', company: 'אקמה', groups: [{ id: 9, name: 'ספקים' }] },
  { id: 2, name: 'רון לוי', email: 'ron@acme.co.il', company: null, groups: [] },
  { id: 3, name: null, email: 'no-name@acme.co.il', company: null, groups: [] },
]
const contactsRef = ref(initialContacts)

const totalRef = ref(120)
const bulkMutate = vi.fn()
const queryIsError = ref(false)
const queryIsFetching = ref(false)
const lastPageRef = ref(5)
const refetch = vi.fn()
const currentWorkspaceRef = ref<{ id: number; is_readonly: boolean } | null>({ id: 1, is_readonly: false })

vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ error: vi.fn(), success: vi.fn(), confirm: vi.fn() }),
}))

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: currentWorkspaceRef }),
}))

// The page offers a guided tour to a first-time visitor. Stubbed with the flag
// already set, so a mounted page never shows the offer or drives driver.js over
// an unrendered @nuxt/ui tree.
const completeTourMutate = vi.fn()

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({
    user: () => ({ data: ref({ id: 1, contacts_tour_completed_at: '2026-01-01T00:00:00+00:00' }) }),
    completeTour: () => ({ mutate: completeTourMutate }),
  }),
}))

vi.mock('~/composables/query/useContacts', () => ({
  useContacts: () => ({
    query: {
      isLoading: ref(false),
      isFetching: queryIsFetching,
      isError: queryIsError,
      isSuccess: computed(() => !queryIsError.value),
      isPlaceholderData: ref(false),
      refetch,
    },
    contacts: contactsRef,
    total: totalRef,
    lastPage: lastPageRef,
    invalidate: vi.fn(),
    create: () => ({ mutate: vi.fn(), isPending: ref(false) }),
    update: () => ({ mutate: vi.fn(), isPending: ref(false) }),
    remove: () => ({ mutate: vi.fn(), isPending: ref(false) }),
    bulk: () => ({ mutate: bulkMutate, isPending: ref(false) }),
    importContacts: () => ({ mutate: vi.fn(), isPending: ref(false) }),
    exportCsv: vi.fn(() => Promise.resolve('csv')),
  }),
  useContactGroups: () => ({
    groups: ref([{ id: 9, name: 'ספקים', contacts_count: 3 }]),
    query: { isLoading: ref(false) },
    create: () => ({ mutate: vi.fn(), isPending: ref(false) }),
    update: () => ({ mutate: vi.fn(), isPending: ref(false) }),
    create: () => ({ mutate: vi.fn(), isPending: ref(false) }),
    update: () => ({ mutate: vi.fn(), isPending: ref(false) }),
    remove: () => ({ mutate: vi.fn(), isPending: ref(false) }),
  }),
  useContact: () => ({
    query: { isLoading: ref(false) },
    contact: ref(null),
    activity: ref([]),
  }),
}))

;(globalThis as any).useAppDirection = () => ({ isRtl: computed(() => true) })
;(globalThis as any).useOpnSeoMeta = () => {}
;(globalThis as any).definePageMeta = () => {}

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import ContactsPage from '~/pages/contacts.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import ContactAvatar from '~/components/contacts/ContactAvatar.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import ContactBulkBar from '~/components/contacts/ContactBulkBar.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import ContactGroupsModal from '~/components/contacts/ContactGroupsModal.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import ContactDetailSlideover from '~/components/contacts/ContactDetailSlideover.vue'

const mountOptions = {
  global: {
    mocks: { $t: (key: string) => key },
    stubs: {
      UButton: {
        props: ['label', 'loading'],
        emits: ['click'],
        template: '<button :disabled="loading" @click="$emit(\'click\')">{{ label }}<slot /></button>',
      },
    },
  },
}

const read = (vm: any, key: string) => unref(vm[key])

// Writes have to go through the ref itself. Assigning to the proxy silently
// does nothing for a `<script setup>` binding, which reads as a passing test
// asserting the old value.
const write = (vm: any, key: string, value: unknown) => {
  const candidates = [vm[key], vm.$?.setupState?.[key]]

  for (const candidate of candidates) {
    if (candidate && candidate.__v_isRef) {
      candidate.value = value

      return
    }
  }

  vm[key] = value
}

async function mountPage() {
  const wrapper = await mountSuspended(ContactsPage, mountOptions)

  return { wrapper, vm: wrapper.vm as any }
}

beforeEach(() => {
  bulkMutate.mockReset()
  totalRef.value = 120
  contactsRef.value = initialContacts
  queryIsError.value = false
  queryIsFetching.value = false
  lastPageRef.value = 5
  refetch.mockReset()
  currentWorkspaceRef.value = { id: 1, is_readonly: false }
})

describe('contacts page', () => {
  it('shows a retryable error without announcing an empty address book', async () => {
    queryIsError.value = true
    contactsRef.value = []
    totalRef.value = 0
    const { wrapper } = await mountPage()

    expect(wrapper.find('[data-tour="contacts-empty"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('contacts.results_announcement')
    const error = wrapper.get('[data-testid="contacts-load-error"]')
    expect(error.attributes('role')).toBe('alert')
    expect(error.text()).toContain('contacts.load_error')
    await error.get('button').trigger('click')
    expect(refetch).toHaveBeenCalledOnce()

    queryIsFetching.value = true
    await wrapper.vm.$nextTick()
    expect(error.get('button').attributes('disabled')).toBeDefined()

    queryIsError.value = false
    queryIsFetching.value = false
    contactsRef.value = initialContacts
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="contacts-load-error"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="contacts-list"]').text()).toContain('דנה כהן')
  })

  it('does not reset the requested page using empty metadata from a failed request', async () => {
    const { wrapper, vm } = await mountPage()
    write(vm, 'page', 3)
    await wrapper.vm.$nextTick()

    queryIsError.value = true
    lastPageRef.value = 1
    await wrapper.vm.$nextTick()

    expect(read(vm, 'page')).toBe(3)

    queryIsError.value = false
    await wrapper.vm.$nextTick()
    expect(read(vm, 'page')).toBe(1)
  })

  it('renders without a binding blowing up', async () => {
    const { wrapper } = await mountPage()

    // Every binding in the template is evaluated by the render, so an
    // undefined variable or a bad path fails here rather than in production.
    // Nuxt UI itself cannot resolve under VITEST, so this asserts on the rows
    // the page renders on its own.
    expect(wrapper.text()).toContain('דנה כהן')
    expect(wrapper.text()).toContain('no-name@acme.co.il')
  })

  it('starts with nothing selected', async () => {
    const { vm } = await mountPage()

    expect(read(vm, 'selectedCount')).toBe(0)
    expect(read(vm, 'someSelected')).toBe(false)
    expect(read(vm, 'headerCheckboxState')).toBe(false)
  })

  it('shows the header tick as mixed once some rows are picked', async () => {
    // Nuxt UI has no `indeterminate` prop — the mixed state is the value
    // itself, and a plain `false` here reads as "nothing selected" while the
    // bulk bar says otherwise.
    const { wrapper, vm } = await mountPage()

    vm.toggleOne(1, 0)
    await wrapper.vm.$nextTick()

    expect(read(vm, 'headerCheckboxState')).toBe('indeterminate')
  })

  it('shows the header tick as full once the page is picked', async () => {
    const { wrapper, vm } = await mountPage()

    vm.togglePage()
    await wrapper.vm.$nextTick()

    expect(read(vm, 'allPageSelected')).toBe(true)
    expect(read(vm, 'headerCheckboxState')).toBe(true)
    expect(read(vm, 'selectedCount')).toBe(3)
  })

  it('unpicks the whole page on a second toggle', async () => {
    const { wrapper, vm } = await mountPage()

    vm.togglePage()
    await wrapper.vm.$nextTick()
    vm.togglePage()
    await wrapper.vm.$nextTick()

    expect(read(vm, 'selectedCount')).toBe(0)
  })

  it('extends the selection when the modifier was held', async () => {
    // The anchor moves on every toggle, so the modifier has to be read before
    // the checkbox updates it — reading it afterwards can never see a range.
    const { wrapper, vm } = await mountPage()

    vm.toggleOne(1, 0)
    await wrapper.vm.$nextTick()

    vm.rememberRangeModifier({ shiftKey: true })
    vm.toggleOne(3, 2)
    await wrapper.vm.$nextTick()

    expect(read(vm, 'selectedCount')).toBe(3)
  })

  it('does not extend when the modifier was not held', async () => {
    const { wrapper, vm } = await mountPage()

    vm.toggleOne(1, 0)
    await wrapper.vm.$nextTick()

    vm.rememberRangeModifier({ shiftKey: false })
    vm.toggleOne(3, 2)
    await wrapper.vm.$nextTick()

    expect(read(vm, 'selectedCount')).toBe(2)
  })

  it('forgets the modifier after one use', async () => {
    // Otherwise a single shift-click leaves the page in range mode and the
    // next ordinary click silently selects everything between.
    const { wrapper, vm } = await mountPage()

    vm.toggleOne(1, 0)
    vm.rememberRangeModifier({ shiftKey: true })
    vm.toggleOne(2, 1)
    await wrapper.vm.$nextTick()

    vm.toggleOne(3, 2)
    await wrapper.vm.$nextTick()

    expect(read(vm, 'selectedCount')).toBe(3)

    // A plain re-click now deselects rather than extending.
    vm.toggleOne(3, 2)
    await wrapper.vm.$nextTick()

    expect(read(vm, 'selectedCount')).toBe(2)
  })

  it('counts the whole result set once all matching is chosen', async () => {
    const { wrapper, vm } = await mountPage()

    vm.togglePage()
    await wrapper.vm.$nextTick()

    write(vm, 'selectAllMatching', true)
    await wrapper.vm.$nextTick()

    // 120, not the 3 on screen — the number the confirm dialog quotes has to
    // be the number that will actually be deleted.
    expect(read(vm, 'selectedCount')).toBe(120)
  })

  it('drops all matching the moment the user curates by hand', async () => {
    const { wrapper, vm } = await mountPage()

    vm.togglePage()
    write(vm, 'selectAllMatching', true)
    await wrapper.vm.$nextTick()

    vm.toggleOne(1, 0)
    await wrapper.vm.$nextTick()

    expect(read(vm, 'selectAllMatching')).toBe(false)
    expect(read(vm, 'selectedCount')).toBe(2)
  })

  it('sends the filters rather than the visible ids when all matching is on', async () => {
    // The single most destructive thing this page can get wrong: acting on the
    // 3 rows on screen when the user asked for all 120 results, or the reverse.
    const { wrapper, vm } = await mountPage()

    vm.togglePage()
    write(vm, 'selectAllMatching', true)
    await wrapper.vm.$nextTick()

    vm.doBulkDelete()

    expect(bulkMutate).toHaveBeenCalledTimes(1)

    const payload = bulkMutate.mock.calls[0][0]

    expect(payload.action).toBe('delete')
    // The composable drops the ids and sends the active filters instead, so
    // the server recomputes the set rather than trusting one page of it.
    expect(payload.all).toBe(true)
  })

  it('sends explicit ids when the user picked rows by hand', async () => {
    const { wrapper, vm } = await mountPage()

    vm.toggleOne(1, 0)
    vm.toggleOne(2, 1)
    await wrapper.vm.$nextTick()

    vm.doBulkDelete()

    const payload = bulkMutate.mock.calls[0][0]

    expect(payload.all).toBe(false)
    expect(payload.ids).toEqual([1, 2])
  })

  it('clears the selection when the filters change', async () => {
    // Carrying a selection across a filter change is how a bulk delete lands
    // on rows nobody remembers ticking.
    const { wrapper, vm } = await mountPage()

    vm.togglePage()
    await wrapper.vm.$nextTick()
    expect(read(vm, 'selectedCount')).toBe(3)

    write(vm, 'groupId', 9)
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()

    expect(read(vm, 'selectedCount')).toBe(0)
  })

  it('clears selected contacts and the range anchor when the workspace changes', async () => {
    const { wrapper, vm } = await mountPage()
    vm.toggleOne(1, 0)
    await wrapper.vm.$nextTick()
    expect(read(vm, 'selectedCount')).toBe(1)

    currentWorkspaceRef.value = { id: 2, is_readonly: false }
    await wrapper.vm.$nextTick()

    expect(read(vm, 'selectedCount')).toBe(0)
    expect(read(vm, 'headerCheckboxState')).toBe(false)

    contactsRef.value = initialContacts.map(contact => ({ ...contact, id: contact.id + 10 }))
    await wrapper.vm.$nextTick()
    vm.rememberRangeModifier({ shiftKey: true })
    vm.toggleOne(13, 2)
    await wrapper.vm.$nextTick()

    expect([...read(vm, 'selectedIds')]).toEqual([13])
  })

  it('clears all-matching selection before a new workspace gains contacts', async () => {
    const { wrapper, vm } = await mountPage()
    vm.togglePage()
    write(vm, 'selectAllMatching', true)
    await wrapper.vm.$nextTick()
    expect(read(vm, 'selectedCount')).toBe(120)

    currentWorkspaceRef.value = { id: 2, is_readonly: false }
    contactsRef.value = []
    totalRef.value = 0
    await wrapper.vm.$nextTick()

    expect(read(vm, 'selectAllMatching')).toBe(false)
    expect(read(vm, 'selectedIds').size).toBe(0)

    contactsRef.value = [{ ...initialContacts[0], id: 11 }]
    totalRef.value = 1
    await wrapper.vm.$nextTick()
    expect(read(vm, 'selectedCount')).toBe(0)
  })

  it('clears selection while the current workspace is temporarily unavailable', async () => {
    const { wrapper, vm } = await mountPage()
    vm.togglePage()
    await wrapper.vm.$nextTick()

    currentWorkspaceRef.value = null
    await wrapper.vm.$nextTick()
    expect(read(vm, 'selectedCount')).toBe(0)
  })

  it('preserves selection when workspace metadata refreshes with the same identity', async () => {
    const { wrapper, vm } = await mountPage()
    vm.toggleOne(1, 0)
    await wrapper.vm.$nextTick()

    currentWorkspaceRef.value = { id: 1, is_readonly: false }
    await wrapper.vm.$nextTick()
    expect([...read(vm, 'selectedIds')]).toEqual([1])
  })

  it('cycles the sort direction on the same column and resets on a new one', async () => {
    const { wrapper, vm } = await mountPage()

    expect(read(vm, 'sort')).toBe('name')
    expect(read(vm, 'direction')).toBe('asc')

    vm.toggleSort('name')
    await wrapper.vm.$nextTick()
    expect(read(vm, 'direction')).toBe('desc')

    vm.toggleSort('company')
    await wrapper.vm.$nextTick()
    expect(read(vm, 'sort')).toBe('company')
    // A new column starts ascending rather than inheriting the last one's
    // direction, which otherwise reads as a broken sort.
    expect(read(vm, 'direction')).toBe('asc')
  })
})

describe('contacts page components', () => {
  it('renders an avatar from an initial and a colour', async () => {
    const wrapper = await mountSuspended(ContactAvatar, {
      props: { contact: { name: 'דנה כהן', email: 'dana@acme.co.il' } },
      ...mountOptions,
    })

    expect(wrapper.text()).toContain('ד')
  })

  it('falls back to the address when a contact has no name', async () => {
    const wrapper = await mountSuspended(ContactAvatar, {
      props: { contact: { name: null, email: 'dana@acme.co.il' } },
      ...mountOptions,
    })

    expect(wrapper.text().trim()).toBeTruthy()
  })

  it('renders the bulk bar', async () => {
    const wrapper = await mountSuspended(ContactBulkBar, {
      props: {
        count: 12,
        total: 120,
        groups: [{ id: 9, name: 'ספקים' }],
        allMatching: false,
        canSelectAllMatching: true,
        busy: false,
      },
      ...mountOptions,
    })

    expect(wrapper.text()).toContain('contacts.bulk')
  })

  it('renders the groups modal', async () => {
    const wrapper = await mountSuspended(ContactGroupsModal, {
      props: { modelValue: true, workspaceId: 1 },
      ...mountOptions,
    })

    expect(wrapper.html().length).toBeGreaterThan(50)
  })

  it('renders the detail slideover for a contact with history', async () => {
    const wrapper = await mountSuspended(ContactDetailSlideover, {
      props: { modelValue: true, workspaceId: 1, contactId: 1 },
      ...mountOptions,
    })

    expect(wrapper.html().length).toBeGreaterThan(50)
  })
})
