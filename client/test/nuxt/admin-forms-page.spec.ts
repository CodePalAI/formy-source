// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

/**
 * The forms tab is where an operator answers "is anyone actually using this?"
 * and "why can't my customer reach their form?". Both questions are answered
 * by cells that have historically been wrong in silent ways: a usage column
 * that renders blank instead of a real zero, and a `visibility` badge that
 * says "public" about a form already closed by date or by quota.
 */
const { listState, refetch, routeQuery, routerReplace, queryArgs } = vi.hoisted(() => {
  const makeRef = <T>(value: T) => ({ __v_isRef: true, value })
  return {
    listState: {
      data: makeRef<unknown>(null),
      error: makeRef<unknown>(null),
      isFetching: makeRef(false),
      isLoading: makeRef(false),
    },
    refetch: vi.fn(() => Promise.resolve({})),
    routeQuery: {} as Record<string, string>,
    routerReplace: vi.fn(() => Promise.resolve()),
    // The page passes a derived ref, so the assertions read it live rather
    // than snapshotting whatever it held at mount.
    queryArgs: { params: null as { value?: Record<string, unknown> } | null },
  }
})

vi.mock('~/composables/query/useBackoffice.js', () => ({
  useBackofficeForms: (params: { value?: Record<string, unknown> }) => {
    queryArgs.params = params
    return { ...listState, refetch }
  },
}))

const requestedParams = () => queryArgs.params?.value ?? {}

mockNuxtImport('useRoute', () => () => ({ query: routeQuery }))
mockNuxtImport('useRouter', () => () => ({ replace: routerReplace }))

const HE: Record<string, string> = {
  'admin.backoffice.forms.untitled': '(ללא כותרת)',
  'admin.backoffice.forms.status_public': 'מקבל תגובות',
  'admin.backoffice.forms.status_draft': 'טיוטה',
  'admin.backoffice.forms.status_closed': 'נסגר ידנית',
  'admin.backoffice.forms.status_closed_by_date': 'נסגר בתאריך',
  'admin.backoffice.forms.status_limit_reached': 'מכסת התגובות מלאה',
  'admin.backoffice.forms.status_deleted': 'נמחק',
  'admin.backoffice.forms.visibility_public': 'ציבורי',
  'admin.backoffice.forms.visibility_draft': 'טיוטה',
  'admin.backoffice.form_view.meta_missing': 'לא זמין',
}

function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string, params?: Record<string, unknown>) => {
      if (key === 'admin.backoffice.forms.status_hint_visibility') return `נראות: ${params?.value}`
      if (key === 'admin.backoffice.forms.status_hint_closes_on') return `נסגר ב־${params?.date}`
      if (key === 'admin.backoffice.forms.status_hint_closing_on') return `ייסגר ב־${params?.date}`
      if (key === 'admin.backoffice.forms.status_hint_limit') return `${params?.count} מתוך ${params?.max} תגובות`
      if (key === 'admin.backoffice.forms.status_hint_deleted') return `נמחק ב־${params?.date}`
      if (key === 'admin.backoffice.forms.scope_workspace') return `מסונן לסביבת עבודה: ${params?.name}`
      if (key === 'admin.backoffice.forms.scope_workspace_unknown') return `מסונן לסביבת עבודה #${params?.id} — לא נמצאה`
      if (key === 'admin.backoffice.forms.scope_creator') return `מסונן ליוצר: ${params?.name}`
      if (key === 'admin.backoffice.forms.scope_creator_unknown') return `מסונן ליוצר #${params?.id} — לא נמצא`
      return HE[key] ?? key
    },
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import FormsPage from '../../pages/admin/forms/index.vue'

type Row = Record<string, unknown>

const globalStubs = {
  // The real `UTable` builds a TanStack instance that does not render rows
  // under jsdom; the repo's convention is to stub it and forward the cell
  // slots, which is what these tests are actually about.
  UTable: {
    props: ['data', 'columns', 'columnVisibility'],
    template: `
      <table><tbody>
        <tr v-for="row in data" :key="row.id" class="form-row">
          <td class="cell-title"><slot name="title-cell" :row="{ original: row }" /></td>
          <td class="cell-workspace"><slot name="workspace-cell" :row="{ original: row }" /></td>
          <td class="cell-creator"><slot name="creator-cell" :row="{ original: row }" /></td>
          <td class="cell-status"><slot name="status-cell" :row="{ original: row }" /></td>
          <td class="cell-views"><slot name="views-cell" :row="{ original: row }" /></td>
          <td class="cell-submissions"><slot name="submissions-cell" :row="{ original: row }" /></td>
          <td class="cell-created"><slot name="created_at-cell" :row="{ original: row }" /></td>
          <td class="cell-updated"><slot name="updated_at-cell" :row="{ original: row }" /></td>
        </tr>
      </tbody></table>
    `,
  },
  NuxtLink: { props: ['to'], template: '<a :href="to" v-bind="$attrs"><slot /></a>' },
  UBadge: { template: '<span class="badge" v-bind="$attrs"><slot /></span>' },
  UButton: {
    emits: ['click'],
    template: '<button type="button" v-bind="$attrs" @click="$emit(\'click\')"><slot /></button>',
  },
  USkeleton: { template: '<div class="skeleton" />' },
  UInput: { props: ['modelValue'], template: '<input v-bind="$attrs">' },
  USelect: { props: ['modelValue', 'items'], template: '<select v-bind="$attrs" />' },
}

function row(overrides: Row = {}): Row {
  return {
    id: 11,
    slug: 'contact-us-abc',
    title: 'צור קשר',
    visibility: 'public',
    effective_state: 'public',
    deleted_at: null,
    closes_at: null,
    max_submissions_count: null,
    views_count: 1234,
    submissions_count: 5,
    workspace: { id: 1, name: 'Acme' },
    creator: { id: 2, name: 'דנה', email: 'dana@example.test' },
    created_at: '2026-06-01T09:00:00+03:00',
    updated_at: '2026-07-01T09:00:00+03:00',
    ...overrides,
  }
}

async function mountPage(rows: Row[], meta: Record<string, unknown> = {}) {
  listState.data.value = {
    data: rows,
    meta: { current_page: 1, last_page: 1, per_page: 25, total: rows.length, ...meta },
  }
  const wrapper = mount(FormsPage, { global: { stubs: globalStubs } })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  listState.data.value = null
  listState.error.value = null
  listState.isFetching.value = false
  listState.isLoading.value = false
  for (const key of Object.keys(routeQuery)) delete routeQuery[key]
  queryArgs.params = null
})

describe('forms tab usage columns', () => {
  it('renders zero usage as a real 0 rather than a blank cell', async () => {
    const wrapper = await mountPage([row({ views_count: 0, submissions_count: 0 })])

    expect(wrapper.get('[data-testid="form-views"]').text()).toBe('0')
    expect(wrapper.get('[data-testid="form-submissions"]').text()).toBe('0')
  })

  it('formats large counts for he-IL and keeps the digits in an LTR run', async () => {
    const wrapper = await mountPage([row({ views_count: 1234, submissions_count: 5 })])

    const views = wrapper.get('[data-testid="form-views"]')
    expect(views.text()).toBe('1,234')
    // Without dir="ltr" the thousands separator lands on the wrong side of the
    // number inside the RTL table.
    expect(views.attributes('dir')).toBe('ltr')
  })

  it('shows an em dash only when the count is genuinely absent', async () => {
    const wrapper = await mountPage([row({ views_count: null, submissions_count: undefined })])

    expect(wrapper.get('[data-testid="form-views"]').text()).toBe('—')
    expect(wrapper.get('[data-testid="form-submissions"]').text()).toBe('—')
  })
})

describe('forms tab effective state', () => {
  it('says a form is closed by date even though its visibility column says public', async () => {
    const wrapper = await mountPage([row({
      visibility: 'public',
      effective_state: 'closed_by_date',
      closes_at: '2026-07-01T09:00:00+03:00',
    })])

    expect(wrapper.get('[data-testid="form-status"]').text()).toBe('נסגר בתאריך')
    const hint = wrapper.get('[data-testid="form-status-hint"]').text()
    expect(hint).toContain('נראות: ציבורי')
    expect(hint).toContain('נסגר ב־2026-07-01')
  })

  it('explains a quota-closed form with the numbers that closed it', async () => {
    const wrapper = await mountPage([row({
      visibility: 'public',
      effective_state: 'limit_reached',
      max_submissions_count: 2,
      submissions_count: 2,
    })])

    expect(wrapper.get('[data-testid="form-status"]').text()).toBe('מכסת התגובות מלאה')
    expect(wrapper.get('[data-testid="form-status-hint"]').text()).toContain('2 מתוך 2 תגובות')
  })

  it('marks a soft-deleted form as deleted instead of showing it as a normal row', async () => {
    const wrapper = await mountPage([row({
      visibility: 'public',
      effective_state: 'deleted',
      deleted_at: '2026-07-10T09:00:00+03:00',
    })])

    expect(wrapper.get('[data-testid="form-status"]').text()).toBe('נמחק')
    expect(wrapper.get('[data-testid="form-status-hint"]').text()).toContain('נמחק ב־2026-07-10')
    // Struck through as well: an operator scanning the list should not have to
    // read the badge to notice the form no longer exists.
    expect(wrapper.get('[data-testid="form-title-link"]').classes().join(' ')).toContain('line-through')
  })

  it('warns about an upcoming closing date on a form that is still open', async () => {
    const wrapper = await mountPage([row({
      effective_state: 'public',
      closes_at: '2026-09-01T09:00:00+03:00',
    })])

    expect(wrapper.get('[data-testid="form-status-hint"]').text()).toContain('ייסגר ב־2026-09-01')
  })

  it('falls back to the raw columns when the API omits the effective state', async () => {
    const wrapper = await mountPage([row({ effective_state: undefined, visibility: 'draft' })])

    expect(wrapper.get('[data-testid="form-status"]').text()).toBe('טיוטה')
  })
})

describe('forms tab identity and links', () => {
  it('keeps a blank-titled form identifiable', async () => {
    const wrapper = await mountPage([
      row({ id: 1, title: '' }),
      row({ id: 2, title: '   ' }),
      row({ id: 3, title: null }),
    ])

    const titles = wrapper.findAll('[data-testid="form-title-link"]')
    for (const title of titles) expect(title.text()).toBe('(ללא כותרת)')
    // The slug is still on the row, so the form can be found in the database.
    expect(wrapper.text()).toContain('contact-us-abc')
  })

  it('truncates long Hebrew titles instead of stretching the grid', async () => {
    const wrapper = await mountPage([row({ title: 'טופס '.repeat(60) })])

    const link = wrapper.get('[data-testid="form-title-link"]')
    expect(link.classes()).toContain('truncate')
    // The full title stays reachable on hover for the operator who needs it.
    expect(link.attributes('title')).toContain('טופס')
  })

  it('links a row to its workspace and its creator', async () => {
    const wrapper = await mountPage([row()])

    const hrefs = wrapper.findAll('a').map((a) => a.attributes('href'))
    expect(hrefs).toContain('/admin/forms/contact-us-abc')
    expect(hrefs).toContain('/admin/workspaces?q=Acme')
    expect(hrefs).toContain('/admin/lookup?identifier=dana%40example.test')
  })

  it('says so plainly when a form has lost its workspace or creator', async () => {
    const wrapper = await mountPage([row({ workspace: null, creator: null })])

    expect(wrapper.get('.cell-workspace').text()).toBe('לא זמין')
    expect(wrapper.get('.cell-creator').text()).toBe('לא זמין')
  })
})

describe('forms tab workspace scope', () => {
  it('names the workspace it is scoped to instead of looking unfiltered', async () => {
    routeQuery.workspace = '7'

    const wrapper = await mountPage([row()], {
      scope: { workspace: { id: 7, name: 'Acme' } },
    })

    const chip = wrapper.get('[data-testid="workspace-scope"]')
    expect(chip.text()).toContain('Acme')
    expect(requestedParams()).toMatchObject({ workspace_id: 7 })
  })

  it('accepts the legacy ?workspace_id= deep link and re-pins it to a key the app will not eat', async () => {
    // `useCurrentWorkspace` (global navbar) treats `?workspace_id=` as a
    // request to switch the customer workspace and strips it from the URL, so
    // a scope parked on that key survives in memory but dies on reload.
    routeQuery.workspace_id = '7'

    const wrapper = await mountPage([row()], {
      scope: { workspace: { id: 7, name: 'Acme' } },
    })

    expect(wrapper.get('[data-testid="workspace-scope"]').text()).toContain('Acme')
    expect(requestedParams()).toMatchObject({ workspace_id: 7 })
    // The scope is mirrored back under the key that survives, and the legacy
    // one is dropped so clearing the scope cannot be undone by a reload.
    expect(routerReplace).toHaveBeenCalled()
    const query = routerReplace.mock.calls.at(-1)?.[0]?.query ?? {}
    expect(query.workspace).toBe('7')
    expect(query).not.toHaveProperty('workspace_id')
  })

  it('never forwards the URL-only key to the API', async () => {
    routeQuery.workspace = '7'

    await mountPage([row()], { scope: { workspace: { id: 7, name: 'Acme' } } })

    expect(requestedParams()).not.toHaveProperty('workspace')
  })

  it('still says the list is scoped when the workspace is gone and nothing matches', async () => {
    routeQuery.workspace = '404'

    const wrapper = await mountPage([], {
      total: 0,
      scope: { workspace: { id: 404, name: null } },
    })

    // An empty list that looks unfiltered sends the operator hunting for a form
    // that is right there in another workspace.
    expect(wrapper.get('[data-testid="workspace-scope"]').text()).toContain('404')
  })

  it('clears the scope from the chip', async () => {
    routeQuery.workspace = '7'

    const wrapper = await mountPage([row()], {
      scope: { workspace: { id: 7, name: 'Acme' } },
    })

    await wrapper.get('[data-testid="workspace-scope"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="workspace-scope"]').exists()).toBe(false)
    expect(requestedParams()).not.toHaveProperty('workspace_id')
  })

  it('ignores a junk workspace id rather than turning the page into an error', async () => {
    routeQuery.workspace = 'not-an-id'

    const wrapper = await mountPage([row()])

    expect(wrapper.find('[data-testid="workspace-scope"]').exists()).toBe(false)
    expect(requestedParams()).not.toHaveProperty('workspace_id')
  })

  it('keeps the scope while the other filters change', async () => {
    routeQuery.workspace = '7'
    routeQuery.visibility = 'draft'
    routeQuery.q = 'סקר'

    await mountPage([row()], { scope: { workspace: { id: 7, name: 'Acme' } } })

    expect(requestedParams()).toMatchObject({ workspace_id: 7, visibility: 'draft', q: 'סקר' })
  })
})

/**
 * The users tab links in here with "everything this person built". Searching by
 * their email would have been the lazy version and a wrong one: the free-text
 * search also matches titles and workspace names, so an address in a title
 * would pull in forms they never touched.
 */
describe('forms tab creator scope', () => {
  it('names the creator it is scoped to and asks the API by id', async () => {
    routeQuery.creator = '42'

    const wrapper = await mountPage([row()], {
      scope: { creator: { id: 42, name: 'דנה כהן', email: 'dana@example.test' } },
    })

    expect(wrapper.get('[data-testid="creator-scope"]').text()).toContain('דנה כהן')
    expect(requestedParams()).toMatchObject({ creator_id: 42 })
    expect(requestedParams()).not.toHaveProperty('creator')
  })

  it('falls back to the address when the account has no name', async () => {
    routeQuery.creator = '42'

    const wrapper = await mountPage([row()], {
      scope: { creator: { id: 42, name: null, email: 'dana@example.test' } },
    })

    expect(wrapper.get('[data-testid="creator-scope"]').text()).toContain('dana@example.test')
  })

  it('still says the list is scoped when the account is gone and nothing matches', async () => {
    routeQuery.creator = '404'

    const wrapper = await mountPage([], { total: 0, scope: {} })

    expect(wrapper.get('[data-testid="creator-scope"]').text()).toContain('404')
  })

  it('clears the scope from the chip', async () => {
    routeQuery.creator = '42'

    const wrapper = await mountPage([row()], {
      scope: { creator: { id: 42, name: 'דנה כהן' } },
    })

    await wrapper.get('[data-testid="creator-scope"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="creator-scope"]').exists()).toBe(false)
    expect(requestedParams()).not.toHaveProperty('creator_id')
  })

  it('ignores a junk creator id rather than turning the page into an error', async () => {
    routeQuery.creator = 'not-an-id'

    const wrapper = await mountPage([row()])

    expect(wrapper.find('[data-testid="creator-scope"]').exists()).toBe(false)
    expect(requestedParams()).not.toHaveProperty('creator_id')
  })

  it('composes with the workspace scope instead of replacing it', async () => {
    routeQuery.creator = '42'
    routeQuery.workspace = '7'

    await mountPage([row()], {
      scope: { workspace: { id: 7, name: 'Acme' }, creator: { id: 42, name: 'דנה כהן' } },
    })

    expect(requestedParams()).toMatchObject({ workspace_id: 7, creator_id: 42 })
  })
})
