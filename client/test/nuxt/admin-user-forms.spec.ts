// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import UserForms from '../../components/pages/admin/UserForms.vue'

const { listMock } = vi.hoisted(() => ({
  listMock: vi.fn(),
}))

vi.mock('~/api/admin', () => ({
  adminApi: {
    forms: {
      list: listMock,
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

mockNuxtImport('useAuth', () => () => ({
  user: () => ({ data: ref({ id: 9, admin: true }) }),
}))
mockNuxtImport('useAlert', () => () => ({ error: vi.fn(), success: vi.fn() }))

const globalStubs = {
  AdminCard: {
    props: ['title', 'icon'],
    template: '<section><h3>{{ title }}</h3><slot /></section>',
  },
  UTable: {
    props: ['data', 'columns', 'loading'],
    template: `
      <table><tbody>
        <tr v-for="row in data" :key="row.id" class="form-row">
          <td class="form-title"><slot name="title-cell" :row="{ original: row }" /></td>
          <td class="form-visibility"><slot name="visibility-cell" :row="{ original: row }" /></td>
          <td class="form-submissions">{{ row.submissions_count }}</td>
        </tr>
      </tbody></table>
    `,
  },
  UBadge: { template: '<span class="badge"><slot /></span>' },
  UPagination: true,
  NuxtLink: {
    props: ['to'],
    template: '<a :href="to"><slot /></a>',
  },
}

function mountUserForms() {
  return mount(UserForms, {
    props: { user: { id: 42 } },
    global: { stubs: globalStubs },
  })
}

describe('UserForms admin panel', () => {
  it('loads and lists the active forms of the looked-up user', async () => {
    listMock.mockResolvedValueOnce({
      forms: [
        {
          id: 1,
          slug: 'contact-us',
          title: 'Contact us',
          visibility: 'public',
          workspace: 'Acme',
          created_by: 'owner@example.com',
          submissions_count: 12,
          created_at: '2026-07-01',
        },
      ],
    })

    const wrapper = mountUserForms()
    await flushPromises()

    expect(listMock).toHaveBeenCalledWith(42)
    const rows = wrapper.findAll('.form-row')
    expect(rows).toHaveLength(1)
    expect(rows[0].find('.form-title').text()).toContain('Contact us')
    expect(rows[0].find('.form-title').text()).toContain('contact-us')
    expect(rows[0].find('.form-submissions').text()).toBe('12')
  })

  it('links each form to the admin form view for admins', async () => {
    listMock.mockResolvedValueOnce({
      forms: [
        {
          id: 2,
          slug: 'feedback',
          title: 'Feedback',
          visibility: 'draft',
          workspace: 'Acme',
          created_by: 'owner@example.com',
          submissions_count: 0,
          created_at: '2026-07-02',
        },
      ],
    })

    const wrapper = mountUserForms()
    await flushPromises()

    expect(wrapper.find('.form-title a').attributes('href')).toBe('/admin/forms/feedback')
  })

  it('renders an empty table when the user has no forms', async () => {
    listMock.mockResolvedValueOnce({ forms: [] })

    const wrapper = mountUserForms()
    await flushPromises()

    expect(wrapper.findAll('.form-row')).toHaveLength(0)
  })
})
