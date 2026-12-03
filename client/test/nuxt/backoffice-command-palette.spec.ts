// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { nextTick } from 'vue'

import BackofficeCommandPalette from '~/components/backoffice/BackofficeCommandPalette.vue'
import BackofficeSegments from '~/components/backoffice/BackofficeSegments.vue'
import BackofficeColumnHeader from '~/components/backoffice/BackofficeColumnHeader.vue'

/**
 * Contract for the console-wide command palette and the table power controls.
 *
 * What matters here is the *shape* of what gets handed to Nuxt UI, because that
 * is where the subtle failures live: server-ranked groups must opt out of the
 * client-side Fuse pass (otherwise valid matches like an email search for
 * "co.il" silently vanish), and the palette must never become a dead end when
 * a term returns nothing.
 */

const { routerPush, search } = vi.hoisted(() => ({
  routerPush: vi.fn(() => Promise.resolve()),
  // Populated with real refs inside the module mock below, so the component's
  // computed groups actually track changes made by a test.
  search: {} as { data: any, isFetching: any, term: any },
}))

mockNuxtImport('useRoute', () => () => ({ path: '/admin', query: {} }))
mockNuxtImport('useRouter', () => () => ({ push: routerPush, replace: vi.fn() }))

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

vi.mock('~/composables/query/useBackoffice.js', async () => {
  const { ref } = await import('vue')
  search.data = ref(null)
  search.isFetching = ref(false)

  return {
    BACKOFFICE_SEARCH_MIN_LENGTH: 2,
    useBackofficeSearch: (term: unknown) => {
      search.term = term
      return { data: search.data, isFetching: search.isFetching }
    },
  }
})

function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key}:${JSON.stringify(params)}` : key),
  }
}

vi.stubGlobal('useI18n', i18nStub)

/**
 * Captures whatever the palette hands to `UCommandPalette` so the group shape
 * can be asserted without depending on Nuxt UI's internal rendering.
 */
let capturedGroups: any[] = []
let capturedTerm = ''
let setTerm: (value: string) => void = () => {}

const stubs = {
  UModal: {
    props: ['open'],
    template: '<div class="modal"><slot name="content" /></div>',
  },
  UCommandPalette: {
    props: ['groups', 'loading', 'searchTerm', 'placeholder'],
    emits: ['update:searchTerm', 'update:open'],
    setup(props: any, { emit }: any) {
      // Drive the real `v-model:search-term` binding rather than poking at the
      // component's internals, so the test breaks if that wiring is removed.
      setTerm = (value: string) => emit('update:searchTerm', value)
      // Read inside render so the stub re-captures whenever groups change.
      return () => {
        capturedGroups = props.groups
        capturedTerm = props.searchTerm
        return null
      }
    },
  },
  UIcon: { props: ['name'], template: '<i :data-icon="name" />' },
  UButton: {
    props: ['icon', 'label', 'color', 'variant', 'ariaLabel', 'disabled'],
    template: '<button :aria-label="ariaLabel" :data-icon="icon" :disabled="disabled" @click="$emit(\'click\')"><slot />{{ label }}</button>',
  },
  UTooltip: { template: '<div><slot /></div>' },
  UKbd: { template: '<kbd><slot /></kbd>' },
}

function group(id: string) {
  return capturedGroups.find((entry) => entry.id === id)
}

async function mountPalette(open = true) {
  const wrapper = mount(BackofficeCommandPalette, {
    props: {
      tabs: [
        { to: '/admin', label: 'Overview', icon: 'i-heroicons-home' },
        { to: '/admin/users', label: 'Users', icon: 'i-heroicons-users' },
      ],
    },
    global: { stubs },
  })

  if (open) {
    const palette = useBackofficeCommandPalette()
    palette.open()
    await nextTick()
    await flushPromises()
  }

  return wrapper
}

beforeEach(() => {
  capturedGroups = []
  routerPush.mockClear()
  search.data.value = null
  search.isFetching.value = false
  window.localStorage.clear()
  useBackofficeCommandPalette().close()
  // `useState` is shared across mounts within a file; reset it explicitly.
  useState('backoffice-command-palette-recents', () => []).value = []
  useState('backoffice-command-palette-recents-hydrated', () => false).value = false
})

describe('BackofficeCommandPalette', () => {
  it('offers the console tabs as navigation items before anything is typed', async () => {
    await mountPalette()

    const navigation = group('navigation')
    expect(navigation).toBeTruthy()
    expect(navigation.items.map((item: any) => item.label)).toEqual(['Overview', 'Users'])
  })

  it('navigates to a tab and closes when a navigation item is selected', async () => {
    await mountPalette()

    group('navigation').items[1].onSelect()
    await nextTick()

    expect(routerPush).toHaveBeenCalledWith('/admin/users')
    expect(useBackofficeCommandPalette().isOpen.value).toBe(false)
  })

  it('marks every server-ranked group as ignoreFilter so Fuse cannot drop matches', async () => {
    const wrapper = await mountPalette()

    search.data.value = {
      query: 'formy',
      users: [{ id: 1, name: 'Jane', email: 'jane@formy.co.il', is_verified: true }],
      forms: [{ id: 7, title: 'Contact', slug: 'contact', workspace: 'Acme' }],
      workspaces: [{ id: 3, name: 'Acme', forms_count: 4 }],
    }
    setTerm('formy')
    await nextTick()

    for (const id of ['users', 'forms', 'workspaces', 'jump']) {
      expect(group(id), `group ${id} missing`).toBeTruthy()
      expect(group(id).ignoreFilter, `group ${id} must bypass client filtering`).toBe(true)
    }
  })

  it('never becomes a dead end: a term always offers full-tab searches', async () => {
    const wrapper = await mountPalette()

    search.data.value = { query: 'zzzz', users: [], forms: [], workspaces: [] }
    setTerm('zzzz')
    await nextTick()

    const jump = group('jump')
    expect(jump.items.map((item: any) => item.id)).toEqual(['jump-users', 'jump-forms', 'jump-audit'])

    jump.items[0].onSelect()
    expect(routerPush).toHaveBeenCalledWith('/admin/users?q=zzzz')
  })

  it('does not offer jump items below the minimum term length', async () => {
    await mountPalette()

    setTerm('z')
    await nextTick()

    expect(group('jump')).toBeUndefined()
  })

  it('URL-encodes identifiers so an email or slug cannot break the target route', async () => {
    const wrapper = await mountPalette()

    search.data.value = {
      query: 'jane',
      users: [{ id: 1, name: 'Jane', email: 'jane+test@formy.co.il', is_verified: true }],
      forms: [{ id: 7, title: 'Contact', slug: 'a/b c', workspace: 'Acme' }],
      workspaces: [],
    }
    setTerm('jane')
    await nextTick()

    group('users').items[0].onSelect()
    expect(routerPush).toHaveBeenCalledWith('/admin/lookup?identifier=jane%2Btest%40formy.co.il')

    group('forms').items[0].onSelect()
    expect(routerPush).toHaveBeenCalledWith('/admin/forms/a%2Fb%20c')
  })

  it('remembers visited records and replays them as recents on the next open', async () => {
    const wrapper = await mountPalette()

    search.data.value = {
      query: 'jane',
      users: [{ id: 1, name: 'Jane', email: 'jane@formy.co.il', is_verified: true }],
      forms: [],
      workspaces: [],
    }
    setTerm('jane')
    await nextTick()

    group('users').items[0].onSelect()
    await nextTick()

    const reopened = await mountPalette()
    await nextTick()
    void reopened

    const recent = group('recent')
    expect(recent).toBeTruthy()
    expect(recent.ignoreFilter).toBe(true)
    expect(recent.items[0].label).toBe('Jane')
    expect(group('manage')).toBeTruthy()
  })

  it('flags blocked and unverified users with a distinct icon', async () => {
    const wrapper = await mountPalette()

    search.data.value = {
      query: 'a',
      users: [
        { id: 1, name: 'Blocked', email: 'b@x.co', is_blocked: true, is_verified: true },
        { id: 2, name: 'Unverified', email: 'u@x.co', is_blocked: false, is_verified: false },
        { id: 3, name: 'Normal', email: 'n@x.co', is_blocked: false, is_verified: true },
      ],
      forms: [],
      workspaces: [],
    }
    setTerm('ab')
    await nextTick()

    expect(group('users').items.map((item: any) => item.icon)).toEqual([
      'i-heroicons-no-symbol',
      'i-heroicons-envelope',
      'i-heroicons-user',
    ])
  })

  it('clears the term when the palette closes so it never reopens stale', async () => {
    const wrapper = await mountPalette()

    setTerm('jane')
    await nextTick()

    expect(capturedTerm).toBe('jane')

    useBackofficeCommandPalette().close()
    await nextTick()

    expect(capturedTerm).toBe('')
  })
})

describe('BackofficeSegments', () => {
  const segments = [
    { id: 'blocked', label: 'Blocked', icon: 'i-x', patch: { status: 'blocked' } },
    { id: 'paying', label: 'Paying', icon: 'i-x', patch: { plan: 'subscribed' } },
  ]

  it('marks the segment matching the live filters as active', () => {
    const wrapper = mount(BackofficeSegments, {
      props: { segments, filters: { status: 'blocked', plan: 'all' } },
      global: { stubs },
    })

    const chips = wrapper.findAll('[data-testid^="backoffice-segment-"]')
    expect(chips).toHaveLength(2)
    expect(chips[0].attributes('aria-pressed')).toBe('true')
    expect(chips[1].attributes('aria-pressed')).toBe('false')
  })

  it('emits the whole segment so the page can toggle it off', async () => {
    const wrapper = mount(BackofficeSegments, {
      props: { segments, filters: { status: 'all', plan: 'all' } },
      global: { stubs },
    })

    await wrapper.findAll('[data-testid^="backoffice-segment-"]')[1].trigger('click')

    expect(wrapper.emitted('apply')?.[0]).toEqual([segments[1]])
  })

  it('renders nothing when a page defines no segments', () => {
    const wrapper = mount(BackofficeSegments, {
      props: { segments: [], filters: {} },
      global: { stubs },
    })

    expect(wrapper.findAll('[data-testid^="backoffice-segment-"]')).toHaveLength(0)
  })
})

describe('BackofficeColumnHeader', () => {
  it('exposes the current and next sort state to assistive tech', () => {
    const wrapper = mount(BackofficeColumnHeader, {
      props: { label: 'Email', direction: 'asc', nextDirection: 'desc' },
      global: { stubs },
    })

    const label = wrapper.find('button').attributes('aria-label')
    expect(label).toContain('Email')
    expect(label).toContain('sorted_asc')
    expect(label).toContain('sort_to_desc')
  })

  it('describes an unsorted column as such', () => {
    const wrapper = mount(BackofficeColumnHeader, {
      props: { label: 'Email', direction: null, nextDirection: 'asc' },
      global: { stubs },
    })

    const label = wrapper.find('button').attributes('aria-label')
    expect(label).toContain('sorted_none')
    expect(label).toContain('sort_to_asc')
  })

  it('emits sort on activation', async () => {
    const wrapper = mount(BackofficeColumnHeader, {
      props: { label: 'Email', direction: null, nextDirection: 'asc' },
      global: { stubs },
    })

    await wrapper.find('button').trigger('click')
    expect(wrapper.emitted('sort')).toHaveLength(1)
  })
})

describe('useBackofficeRecents', () => {
  it('keeps the most recent entries first, de-duplicated and capped', () => {
    const { recents, load, remember } = useBackofficeRecents()
    load()

    for (let index = 0; index < 9; index += 1) {
      remember({ id: `u-${index}`, label: `User ${index}`, to: `/admin/lookup?identifier=${index}` })
    }
    remember({ id: 'u-0', label: 'User 0 again', to: '/admin/lookup?identifier=0' })

    expect(recents.value.length).toBeLessThanOrEqual(6)
    expect(recents.value[0].id).toBe('u-0')
    expect(new Set(recents.value.map((entry) => entry.id)).size).toBe(recents.value.length)
  })

  it('survives a corrupt storage entry', () => {
    window.localStorage.setItem('formy:backoffice:recents', 'not-json')

    const { recents, load } = useBackofficeRecents()
    expect(() => load()).not.toThrow()
    expect(recents.value).toEqual([])
  })
})
