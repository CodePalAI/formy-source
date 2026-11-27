// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

/**
 * The workspaces tab is the console's hub: a row has to answer "who owns this
 * account, how big is it, and are they actually using us?" without the operator
 * opening anything. These cover the parts of that which have gone wrong before
 * — bidi-mangled emoji next to Hebrew, rows that silently render as blank when
 * the name is null, "view" links with no accessible name, and counts that read
 * as a bare `0` with nothing to click.
 */
const {
  listState,
  detailState,
  detailId,
  refetch,
  routeQuery,
  routerReplace,
} = vi.hoisted(() => {
  const makeRef = <T>(value: T) => ({ __v_isRef: true, value })
  return {
    listState: {
      data: makeRef<unknown>(null),
      error: makeRef<unknown>(null),
      isFetching: makeRef(false),
      isLoading: makeRef(false),
    },
    detailState: {
      data: makeRef<unknown>(null),
      error: makeRef<unknown>(null),
      isLoading: makeRef(false),
    },
    detailId: { current: null as unknown },
    refetch: vi.fn(() => Promise.resolve({})),
    routeQuery: {} as Record<string, string>,
    routerReplace: vi.fn(() => Promise.resolve()),
  }
})

vi.mock('~/composables/query/useBackoffice.js', () => ({
  useBackofficeWorkspaces: () => ({ ...listState, refetch }),
  useBackofficeWorkspace: (id: { value: unknown }) => {
    detailId.current = id
    return { ...detailState, refetch: vi.fn() }
  },
}))

mockNuxtImport('useRoute', () => () => ({ query: routeQuery }))
mockNuxtImport('useRouter', () => () => ({ replace: routerReplace }))

function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string, params?: Record<string, unknown>) => {
      if (key === 'admin.backoffice.workspaces.unnamed') return 'סביבה ללא שם'
      if (key === 'admin.backoffice.workspaces.no_owner') return 'ללא בעלים'
      if (key === 'admin.backoffice.workspaces.never_used') return 'אף פעם'
      if (key === 'admin.backoffice.workspaces.owners_more') return `ועוד ${params?.count}`
      if (key === 'admin.backoffice.workspaces.members_aria') {
        return `הצגת ${params?.count} חברי סביבת העבודה ${params?.name}`
      }
      if (key === 'admin.backoffice.workspaces.forms_aria') {
        return `הצגת ${params?.count} טפסים בסביבת העבודה ${params?.name}`
      }
      if (key === 'admin.backoffice.workspaces.owner_aria') return `פתיחת ${params?.name} בלשונית המשתמשים`
      if (key === 'admin.backoffice.workspaces.detail_forms_all_aria') {
        return `פתיחת כל הטפסים של ${params?.name} בלשונית הטפסים`
      }
      if (key === 'admin.backoffice.workspaces.open_detail') return `פתיחת פרטי סביבת העבודה ${params?.name}`
      if (key === 'admin.backoffice.workspaces.workspace_id') return `מזהה ${params?.id}`
      if (key === 'admin.backoffice.workspaces.role_admin') return 'מנהל'
      if (key === 'admin.backoffice.workspaces.role_user') return 'חבר'
      return key
    },
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import WorkspacesPage from '../../pages/admin/workspaces.vue'

const source = readFileSync(resolve(__dirname, '../../pages/admin/workspaces.vue'), 'utf8')

type Row = Record<string, unknown>

const globalStubs = {
  // The real `UTable` builds a TanStack instance that does not render rows
  // under jsdom; the repo's convention is to stub it and forward the cell
  // slots, which is what these tests are actually about.
  UTable: {
    props: ['data', 'columns', 'columnVisibility'],
    template: `
      <table><tbody>
        <tr v-for="row in data" :key="row.id" class="workspace-row">
          <td class="cell-name"><slot name="name-cell" :row="{ original: row }" /></td>
          <td class="cell-plan"><slot name="plan-cell" :row="{ original: row }" /></td>
          <td class="cell-members"><slot name="members_count-cell" :row="{ original: row }" /></td>
          <td class="cell-forms"><slot name="forms_count-cell" :row="{ original: row }" /></td>
          <td class="cell-owners"><slot name="owners-cell" :row="{ original: row }" /></td>
          <td class="cell-last-form"><slot name="last_form_at-cell" :row="{ original: row }" /></td>
          <td class="cell-created"><slot name="created_at-cell" :row="{ original: row }" /></td>
        </tr>
      </tbody></table>
    `,
  },
  NuxtLink: {
    props: ['to'],
    template: '<a :href="to"><slot /></a>',
  },
  UBadge: { template: '<span class="badge"><slot /></span>' },
  UButton: { template: '<button type="button" v-bind="$attrs"><slot /></button>' },
  USkeleton: { template: '<div class="skeleton" />' },
  UInput: { props: ['modelValue'], template: '<input v-bind="$attrs">' },
  USelect: { props: ['modelValue', 'items'], template: '<select v-bind="$attrs" />' },
  // Renders the drawer's own slots so the detail states are assertable; the
  // real modal teleports out of the wrapper.
  UModal: {
    props: ['open'],
    template: '<div v-if="open" class="modal"><slot name="header" /><slot name="body" /></div>',
  },
}

function row(overrides: Row = {}): Row {
  return {
    id: 7,
    name: 'סביבת בדיקות',
    icon: '🧪',
    plan: 'free',
    is_trialing: false,
    is_yearly_plan: false,
    members_count: 3,
    owners_count: 1,
    forms_count: 2,
    last_form_at: '2026-07-01T09:00:00+03:00',
    owners: [{ id: 4, name: 'דנה', email: 'dana@example.test' }],
    created_at: '2026-06-01T09:00:00+03:00',
    ...overrides,
  }
}

function listPayload(rows: Row[]) {
  return {
    data: rows,
    meta: { current_page: 1, last_page: 1, per_page: 25, total: rows.length },
  }
}

async function mountPage(rows: Row[]) {
  listState.data.value = listPayload(rows)
  const wrapper = mount(WorkspacesPage, { global: { stubs: globalStubs } })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  listState.data.value = null
  listState.error.value = null
  listState.isFetching.value = false
  listState.isLoading.value = false
  detailState.data.value = null
  detailState.error.value = null
  detailState.isLoading.value = false
  detailId.current = null
  for (const key of Object.keys(routeQuery)) delete routeQuery[key]
})

describe('workspaces tab rows', () => {
  it('isolates the emoji icon from the Hebrew name so bidi cannot reorder them', async () => {
    const wrapper = await mountPage([row()])

    const icon = wrapper.find('[data-testid="workspace-open-detail"] span[aria-hidden="true"]')
    expect(icon.text()).toBe('🧪')
    // `isolation` (Tailwind's `isolate`) is a different property; only
    // `unicode-bidi` keeps a neutral emoji out of the surrounding RTL run.
    expect(icon.attributes('style')).toContain('unicode-bidi: isolate')

    const name = wrapper.find('[data-testid="workspace-open-detail"] span[dir="auto"]')
    expect(name.text()).toBe('סביבת בדיקות')
    expect(name.classes()).toContain('truncate')
  })

  it('keeps a nameless workspace identifiable instead of rendering a blank row', async () => {
    const wrapper = await mountPage([
      row({ id: 1, name: null, icon: '🚀' }),
      row({ id: 2, name: '   ', icon: null }),
    ])

    const names = wrapper.findAll('[data-testid="workspace-open-detail"] span[dir="auto"]')
    expect(names[0].text()).toBe('🚀')
    expect(names[1].text()).toBe('סביבה ללא שם')
    expect(wrapper.text()).toContain('מזהה 1')
  })

  it('flags a workspace whose only admin is gone rather than showing an em dash', async () => {
    const wrapper = await mountPage([row({ owners: [], owners_count: 0 })])

    expect(wrapper.text()).toContain('ללא בעלים')
    expect(wrapper.find('a[href^="/admin/users"]').exists()).toBe(false)
  })

  it('links an owner into the users tab, which seeds its filters from the URL', async () => {
    const wrapper = await mountPage([row()])

    const link = wrapper.find('a[href^="/admin/users"]')
    expect(link.attributes('href')).toBe('/admin/users?q=dana%40example.test')
    expect(link.attributes('aria-label')).toBe('פתיחת דנה בלשונית המשתמשים')
  })

  it('says how many owners are not shown when a workspace has several admins', async () => {
    const wrapper = await mountPage([
      row({
        owners_count: 5,
        owners: [
          { id: 1, name: 'א', email: 'a@example.test' },
          { id: 2, name: 'ב', email: 'b@example.test' },
          { id: 3, name: 'ג', email: 'c@example.test' },
        ],
      }),
    ])

    expect(wrapper.text()).toContain('ועוד 2')
  })

  it('reads a never-used workspace as never, not as an empty cell', async () => {
    const wrapper = await mountPage([row({ last_form_at: null })])

    expect(wrapper.text()).toContain('אף פעם')
  })

  it('gives the count controls accessible names that stand on their own', async () => {
    const wrapper = await mountPage([row()])

    const labels = [
      ...wrapper.findAll('button[aria-label]'),
      ...wrapper.findAll('a[aria-label]'),
    ].map((element) => element.attributes('aria-label'))
    expect(labels).toContain('הצגת 3 חברי סביבת העבודה סביבת בדיקות')
    expect(labels).toContain('הצגת 2 טפסים בסביבת העבודה סביבת בדיקות')
    expect(labels).toContain('פתיחת פרטי סביבת העבודה סביבת בדיקות')
  })

  it('scopes the form count to the forms tab by id, not by workspace name', async () => {
    // Names are neither unique nor stable, and the forms tab's own `q` does not
    // match a workspace name anyway — the numeric id is the only thing that
    // reliably lands on this account's forms.
    const wrapper = await mountPage([row({ id: 42, forms_count: 2 })])

    const link = wrapper.find('[data-testid="workspace-forms-link"]')
    expect(link.attributes('href')).toBe('/admin/forms?workspace=42')
    expect(link.text()).toBe('2')
  })

  it('still links a workspace with no forms, because an empty list is an answer', async () => {
    // The forms tab returns 200 with an empty list for an unknown or empty
    // scope, so there is nothing to guard against, and a count that is
    // sometimes a link and sometimes not is worse than one that always is.
    const wrapper = await mountPage([row({ id: 8, forms_count: 0 })])

    const link = wrapper.find('[data-testid="workspace-forms-link"]')
    expect(link.attributes('href')).toBe('/admin/forms?workspace=8')
    expect(link.text()).toBe('0')
  })

  it('never sends workspace_id, which the navbar strips out of the URL', async () => {
    // useCurrentWorkspace is loaded app-wide and reads `?workspace_id=` as
    // "switch the operator's own workspace", replacing the URL without it. A
    // link built that way holds its scope for one paint and then silently
    // loses it, so reloading or sharing it shows the unfiltered list.
    const wrapper = await mountPage([row({ id: 42 })])

    const hrefs = wrapper.findAll('a').map((link) => link.attributes('href') ?? '')
    expect(hrefs).toContain('/admin/forms?workspace=42')
    expect(hrefs.some((href) => href.includes('workspace_id'))).toBe(false)
  })

  it('asks the API for the workspace that was opened, and for nothing before that', async () => {
    const wrapper = await mountPage([row({ id: 42 })])

    expect((detailId.current as { value: unknown }).value).toBeNull()

    await wrapper.find('[data-testid="workspace-open-detail"]').trigger('click')
    await flushPromises()

    expect((detailId.current as { value: unknown }).value).toBe(42)
  })
})

describe('workspaces tab detail drawer', () => {
  async function openFirstRow(rows: Row[]) {
    const wrapper = await mountPage(rows)
    await wrapper.find('[data-testid="workspace-open-detail"]').trigger('click')
    await flushPromises()
    return wrapper
  }

  it('says so plainly when a workspace has no members and no forms', async () => {
    detailState.data.value = {
      id: 7,
      name: 'סביבת בדיקות',
      icon: '🧪',
      members: [],
      forms: [],
      members_count: 0,
      forms_count: 0,
    }

    const wrapper = await openFirstRow([row({ members_count: 0, forms_count: 0 })])

    expect(wrapper.find('[data-testid="workspace-detail"]').text())
      .toContain('admin.backoffice.workspaces.detail_members_empty')
    expect(wrapper.find('[data-testid="workspace-detail"]').text())
      .toContain('admin.backoffice.workspaces.detail_forms_empty')
  })

  it('lists members with their role and links each one into the users tab', async () => {
    detailState.data.value = {
      id: 7,
      name: 'סביבת בדיקות',
      members: [
        { id: 1, name: 'דנה', email: 'dana@example.test', role: 'admin', is_verified: true, is_blocked: false },
        { id: 2, name: 'יוסי', email: 'yossi@example.test', role: 'user', is_verified: false, is_blocked: false },
      ],
      forms: [{ id: 3, slug: 'my-form', title: 'טופס', visibility: 'public', created_at: '2026-07-01T09:00:00+03:00' }],
      members_count: 12,
      forms_count: 1,
    }

    const wrapper = await openFirstRow([row()])
    const detail = wrapper.find('[data-testid="workspace-detail"]')

    expect(detail.find('a[href="/admin/users?q=dana%40example.test"]').exists()).toBe(true)
    expect(detail.find('a[href="/admin/forms/my-form"]').exists()).toBe(true)
    expect(detail.text()).toContain('מנהל')
    expect(detail.text()).toContain('חבר')
    expect(detail.text()).toContain('admin.backoffice.workspaces.member_unverified')
    // "Showing 2 of 12" — the drawer caps its lists, so it has to say so.
    expect(detail.text()).toContain('admin.backoffice.workspaces.detail_showing')
  })

  it('offers a retry instead of an empty drawer when the detail request fails', async () => {
    detailState.error.value = new Error('boom')

    const wrapper = await openFirstRow([row()])

    expect(wrapper.find('[data-testid="workspace-detail-error"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="workspace-detail"]').exists()).toBe(false)
  })

  it('hands off to the real forms list, which it caps below and cannot search', async () => {
    detailState.data.value = {
      id: 42,
      name: 'סביבת בדיקות',
      members: [],
      forms: [{ id: 3, slug: 'my-form', title: 'טופס', visibility: 'public', created_at: '2026-07-01T09:00:00+03:00' }],
      members_count: 0,
      forms_count: 140,
    }

    const wrapper = await openFirstRow([row({ id: 42 })])

    const link = wrapper.find('[data-testid="workspace-detail-forms-link"]')
    expect(link.attributes('href')).toBe('/admin/forms?workspace=42')
    expect(link.attributes('aria-label')).toBe('פתיחת כל הטפסים של סביבת בדיקות בלשונית הטפסים')
  })

  it('does not offer to open a list it just said is empty', async () => {
    detailState.data.value = {
      id: 42,
      name: 'סביבת בדיקות',
      members: [],
      forms: [],
      members_count: 0,
      forms_count: 0,
    }

    const wrapper = await openFirstRow([row({ id: 42, forms_count: 0 })])

    expect(wrapper.find('[data-testid="workspace-detail-forms-link"]').exists()).toBe(false)
  })
})

describe('workspaces tab structure', () => {

  it('has exactly one root element, or the page transition never completes', () => {
    const template = source.slice(
      source.indexOf('<template>') + '<template>'.length,
      source.lastIndexOf('</template>'),
    )
    const roots = template.split('\n').filter((line) => /^\s{2}<[a-zA-Z]/.test(line))
    expect(roots).toHaveLength(1)
  })

  it('reads the member count from the aggregate the API now returns', () => {
    // `users_count` was a per-row accessor; the column moved to `members_count`
    // when it became a `withCount` alias. Reading the old key renders 0 for
    // every workspace.
    expect(source).toContain('members_count')
    expect(source).not.toContain('users_count')
  })
})
