// @vitest-environment nuxt
import { defineComponent, h } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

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

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import BackofficeListShell from '../../components/backoffice/BackofficeListShell.vue'

/**
 * Mirrors the Nuxt UI v3 `UPagination` contract: it is controlled through the
 * `page` prop and only ever emits `update:page`. The v2 `model-value` /
 * `update:model-value` / `page-count` API silently does nothing here, which is
 * exactly the regression these tests guard against.
 */
const PaginationStub = defineComponent({
  name: 'UPagination',
  props: {
    page: { type: Number, default: undefined },
    itemsPerPage: { type: Number, default: 10 },
    total: { type: Number, default: 0 },
    // A real v3 prop. Declaring it here keeps `data-legacy-attrs` meaningful:
    // it must only ever catch the v2 API (`model-value`, `page-count`).
    siblingCount: { type: Number, default: 2 },
  },
  emits: ['update:page'],
  setup(props, { emit, attrs, slots }) {
    // Standard passthrough attributes (aria-*, role, class...) legitimately land
    // in $attrs on the real component and are not the v2 API this guards against.
    const isPassthroughAttr = (key: string) =>
      key.startsWith('aria-') || key.startsWith('data-')
      || ['role', 'class', 'style', 'id'].includes(key)

    return () => h('nav', {
      'data-page': props.page,
      'data-total': props.total,
      'data-sibling-count': props.siblingCount,
      'aria-label': attrs['aria-label'],
      'data-legacy-attrs': Object.keys(attrs).filter((key) => !isPassthroughAttr(key)).join(','),
    }, [
      h('button', { onClick: () => emit('update:page', 2) }, '2'),
      // Mirror how Nuxt UI renders its control and page-number slots, so the
      // Hebrew aria-labels the shell supplies are actually exercised.
      slots.prev?.({}),
      slots.next?.({}),
      slots.first?.({}),
      slots.last?.({}),
      slots.item?.({ item: { type: 'page', value: 3 }, index: 0, page: props.page, pageCount: 4 }),
    ])
  },
})

function paginatedPayload(currentPage = 1) {
  return {
    data: [{ id: 1 }, { id: 2 }],
    meta: {
      current_page: currentPage,
      last_page: 4,
      per_page: 25,
      total: 87,
      from: (currentPage - 1) * 25 + 1,
      to: currentPage * 25,
    },
  }
}

function mountShell(data: Record<string, unknown>) {
  return mount(BackofficeListShell, {
    props: { data, isLoading: false, error: null },
    slots: { table: '<div class="rows" />' },
    global: {
      stubs: { UPagination: PaginationStub },
    },
  })
}

describe('BackofficeListShell pagination', () => {
  it('drives UPagination through the v3 `page` prop', async () => {
    const wrapper = mountShell(paginatedPayload(3))
    await flushPromises()

    const pagination = wrapper.find('nav')
    expect(pagination.exists()).toBe(true)
    expect(pagination.attributes('data-page')).toBe('3')
    expect(pagination.attributes('data-total')).toBe('87')
    // No leftover v2 props (`model-value`, `page-count`) falling through.
    expect(pagination.attributes('data-legacy-attrs')).toBe('')
  })

  it('keeps the pager from overflowing a phone viewport', async () => {
    const wrapper = mountShell(paginatedPayload(3))
    await flushPromises()

    // The pager was ~320px of buttons in an unclipped flex row, which pushed
    // document.scrollWidth past the viewport and slid the whole console
    // sideways on mobile. The scroll container makes that impossible at any
    // width, whatever the sibling count resolves to.
    const pagerBox = wrapper.find('nav').element.parentElement
    expect(pagerBox?.className).toContain('overflow-x-auto')
    expect(pagerBox?.className).toContain('min-w-0')

    // jsdom reports a desktop width, so the full sibling count still applies.
    expect(wrapper.find('nav').attributes('data-sibling-count')).toBe('2')
  })

  it('gives every pager control a translated accessible name', async () => {
    const wrapper = mountShell(paginatedPayload(3))
    await flushPromises()

    // Reka UI hardcodes English aria-labels ("Page 3", "Next Page") with no prop
    // to override them, which a screen reader would announce in the middle of an
    // otherwise Hebrew console. The shell overrides them through the slots.
    // `t` is stubbed to echo its key, so the keys are what we assert on.
    expect(wrapper.find('nav').attributes('aria-label'))
      .toBe('admin.backoffice.list.pagination_nav')

    const labels = wrapper.findAll('[aria-label]').map((el) => el.attributes('aria-label'))
    expect(labels).toEqual(expect.arrayContaining([
      'admin.backoffice.list.pagination_first',
      'admin.backoffice.list.pagination_prev',
      'admin.backoffice.list.pagination_next',
      'admin.backoffice.list.pagination_last',
      'admin.backoffice.list.pagination_page',
    ]))
    // Nothing may fall back to Reka's English defaults.
    expect(labels.join(' ')).not.toMatch(/Page|Previous|Next|First|Last/)
  })

  it('emits update:page when another page is selected', async () => {
    const wrapper = mountShell(paginatedPayload(1))
    await flushPromises()

    await wrapper.find('nav button').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('update:page')?.[0]).toEqual([2])
    // Highlights the new page immediately, before the next response lands.
    expect(wrapper.find('nav').attributes('data-page')).toBe('2')
  })

  it('re-syncs with the server page once new data arrives', async () => {
    const wrapper = mountShell(paginatedPayload(1))
    await flushPromises()

    await wrapper.find('nav button').trigger('click')
    await wrapper.setProps({ data: paginatedPayload(2) })
    await flushPromises()
    expect(wrapper.find('nav').attributes('data-page')).toBe('2')

    // A filter reset server-side pushes us back to page 1.
    await wrapper.setProps({ data: paginatedPayload(1) })
    await flushPromises()
    expect(wrapper.find('nav').attributes('data-page')).toBe('1')
  })

  it('hides pagination when there is a single page', async () => {
    const wrapper = mountShell({
      data: [{ id: 1 }],
      meta: { current_page: 1, last_page: 1, per_page: 25, total: 1, from: 1, to: 1 },
    })
    await flushPromises()

    expect(wrapper.find('nav').exists()).toBe(false)
  })
})
