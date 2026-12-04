// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { computed, reactive, ref } from 'vue'

enableAutoUnmount(afterEach)

/**
 * The studio's own workspace switch: it offers the person's other workspaces
 * where the studio is open, switches without leaving the studio, and lands on
 * the same section (a document, run or template of the old workspace is left
 * behind for its section's start).
 */

const { routeState, push, resolve, access, store } = vi.hoisted(() => {
  return {
    routeState: { value: { name: 'studio', fullPath: '/studio' } as Record<string, unknown> },
    push: vi.fn(() => Promise.resolve()),
    resolve: vi.fn((to: { name: string }) => ({ fullPath: `/${to.name.replace(/-/g, '/')}` })),
    access: vi.fn(),
    store: { setCurrentId: (_id: number | null) => {} },
  }
})

mockNuxtImport('useRoute', () => () => routeState.value)
mockNuxtImport('useRouter', () => () => ({ push, resolve }))

vi.mock('~/api/studio', () => ({ studioApi: { access: (...args: unknown[]) => access(...args) } }))

const state = reactive({ currentId: 11 as number | null })
store.setCurrentId = (id: number | null) => { state.currentId = id }
vi.mock('~/stores/app', () => ({
  useAppStore: () => store,
}))

const list = ref<Array<Record<string, unknown>>>([])
vi.mock('~/composables/query/useWorkspaces.js', () => ({
  useWorkspaces: () => ({ list: () => ({ data: list }) }),
}))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: computed(() => list.value.find(item => item.id === state.currentId) ?? null) }),
}))

import StudioWorkspaceSwitcher from '~/components/studio/StudioWorkspaceSwitcher.vue'
import { studioSectionFor } from '~/lib/studio/sections'

function workspace(id: number, name: string, overrides: Record<string, unknown> = {}) {
  return { id, name, icon: null, is_admin: false, enterprise: null, ...overrides }
}

const stubs = {
  UIcon: true,
  WorkspaceIcon: true,
  UPopover: {
    props: ['open'],
    emits: ['update:open'],
    template: '<div><div @click="$emit(\'update:open\', !open)"><slot /></div><div v-if="open" data-testid="popover"><slot name="content" /></div></div>',
  },
}

let client: QueryClient

function mountSwitcher() {
  return mount(StudioWorkspaceSwitcher as never, {
    global: { plugins: [[VueQueryPlugin, { queryClient: client }]], stubs },
  })
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  push.mockClear()
  resolve.mockClear()
  access.mockReset()
  state.currentId = 11
  routeState.value = { name: 'studio', fullPath: '/studio' }
  list.value = [
    workspace(11, 'אגף גבייה'),
    workspace(12, 'אגף גמלאות'),
    workspace(13, 'מחוז צפון'),
  ]
  access.mockImplementation((id: number) => Promise.resolve({ enabled: id !== 13 }))
})

describe('StudioWorkspaceSwitcher', () => {
  it('offers only the workspaces where the studio is open, the current one marked', async () => {
    const wrapper = mountSwitcher()
    await flushPromises()

    // Asked once each for the others; the current one is the gate's own answer.
    expect(access.mock.calls.map(call => call[0]).sort()).toEqual([12, 13])
    await wrapper.get('[data-testid="studio-workspace-switcher"]').trigger('click')

    expect(wrapper.get('[data-testid="studio-workspace-option-11"]').attributes('aria-current')).toBe('true')
    expect(wrapper.get('[data-testid="studio-workspace-option-12"]').attributes('aria-current')).toBeUndefined()
    expect(wrapper.find('[data-testid="studio-workspace-option-13"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="studio-workspace-switcher"]').attributes('aria-label')).toBe('studio.switcher.aria')
  })

  it('stays out of sight when no other workspace has the studio, or there is no other', async () => {
    access.mockResolvedValue({ enabled: false })
    const wrapper = mountSwitcher()
    await flushPromises()
    expect(wrapper.find('[data-testid="studio-workspace-switcher"]').exists()).toBe(false)

    list.value = [workspace(11, 'אגף גבייה')]
    access.mockClear()
    const single = mountSwitcher()
    await flushPromises()
    expect(single.find('[data-testid="studio-workspace-switcher"]').exists()).toBe(false)
    expect(access).not.toHaveBeenCalled()
  })

  it('switches the workspace and stays on the library', async () => {
    const wrapper = mountSwitcher()
    await flushPromises()
    await wrapper.get('[data-testid="studio-workspace-switcher"]').trigger('click')
    await wrapper.get('[data-testid="studio-workspace-option-12"]').trigger('click')

    expect(state.currentId).toBe(12)
    // Already on the library: nothing to navigate to.
    expect(push).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="popover"]').exists()).toBe(false)
  })

  it('leaves a run of the old workspace for the runs list of the new one', async () => {
    routeState.value = { name: 'studio-runs-id', fullPath: '/studio/runs/77' }
    const wrapper = mountSwitcher()
    await flushPromises()
    await wrapper.get('[data-testid="studio-workspace-switcher"]').trigger('click')
    await wrapper.get('[data-testid="studio-workspace-option-12"]').trigger('click')

    expect(state.currentId).toBe(12)
    expect(push).toHaveBeenCalledWith({ name: 'studio-runs' })
  })

  it('asks about many workspaces only once the menu opens', async () => {
    list.value = Array.from({ length: 8 }, (_, index) => workspace(11 + index, `סביבה ${index + 1}`))
    access.mockImplementation((id: number) => Promise.resolve({ enabled: id === 15 }))
    const wrapper = mountSwitcher()
    await flushPromises()

    expect(access).not.toHaveBeenCalled()
    await wrapper.get('[data-testid="studio-workspace-switcher"]').trigger('click')
    await flushPromises()

    expect(access).toHaveBeenCalledTimes(7)
    expect(wrapper.find('[data-testid="studio-workspace-option-15"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-workspace-option-12"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="studio-workspace-switcher-checking"]').exists()).toBe(false)
  })

  it('says so when, asked on opening, none of the others has the studio', async () => {
    list.value = Array.from({ length: 8 }, (_, index) => workspace(11 + index, `סביבה ${index + 1}`))
    access.mockResolvedValue({ enabled: false })
    const wrapper = mountSwitcher()
    await flushPromises()
    await wrapper.get('[data-testid="studio-workspace-switcher"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="studio-workspace-switcher-none"]').exists()).toBe(true)
  })
})

describe('studioSectionFor', () => {
  const admin = { is_admin: true, enterprise: { phase: 'active' } }

  it('keeps the section and drops what belongs to the old workspace', () => {
    expect(studioSectionFor('studio', admin)).toEqual({ name: 'studio' })
    expect(studioSectionFor('studio-documents-id', admin)).toEqual({ name: 'studio' })
    expect(studioSectionFor('studio-runs', admin)).toEqual({ name: 'studio-runs' })
    expect(studioSectionFor('studio-runs-id', admin)).toEqual({ name: 'studio-runs' })
    expect(studioSectionFor('studio-new', admin)).toEqual({ name: 'studio-new' })
    expect(studioSectionFor('studio-templates-id', admin)).toEqual({ name: 'studio-new' })
    expect(studioSectionFor('studio-templates-new', admin)).toEqual({ name: 'studio-new' })
  })

  it('keeps the profile and the audit log only where they are the person\'s to see', () => {
    expect(studioSectionFor('studio-profile', admin)).toEqual({ name: 'studio-profile' })
    expect(studioSectionFor('studio-profile', { is_admin: true, enterprise: { phase: 'grace' } })).toEqual({ name: 'studio-profile' })
    expect(studioSectionFor('studio-profile', { is_admin: true, enterprise: { phase: 'export_only' } })).toEqual({ name: 'studio' })
    expect(studioSectionFor('studio-profile', { is_admin: false, enterprise: { phase: 'active' } })).toEqual({ name: 'studio' })
    expect(studioSectionFor('studio-profile', { is_admin: true, enterprise: null })).toEqual({ name: 'studio' })
    expect(studioSectionFor('studio-audit', { is_admin: true })).toEqual({ name: 'studio-audit' })
    expect(studioSectionFor('studio-audit', { is_admin: false })).toEqual({ name: 'studio' })
  })
})
