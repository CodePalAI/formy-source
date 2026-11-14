import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'

// @ts-expect-error SFC import transformed by Nuxt Vitest
import LibraryMap from '~/components/studio/map/LibraryMap.vue'

/**
 * Coming back to the library from a request's page, its forms are already
 * loaded: the map lays them out as it is set up, mid-run, with a folder
 * chosen whole, and names each folder in full.
 */
const LONG = 'משאבי אנוש (טפסים שבשימוש פנימי)'
const row = (id: string, folder: string, order: number) => ({
  id, title: 'טופס', formCode: String(100 + order), folder, format: 'pdf', pageCount: 1, status: 'ready', thumbnailUrl: null, checks: 0, grade: null, order,
})
const rows = [
  ...Array.from({ length: 6 }, (_, index) => row(`a-${index}`, LONG, index)),
  ...Array.from({ length: 4 }, (_, index) => row(`b-${index}`, 'אבטלה', 6 + index)),
]

const original = globalThis.ResizeObserver
const getContext = HTMLCanvasElement.prototype.getContext
beforeAll(() => {
  // jsdom draws no text: the map falls back to its estimate of a name's width.
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof getContext
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})
afterAll(() => {
  globalThis.ResizeObserver = original
  HTMLCanvasElement.prototype.getContext = getContext
})

describe('LibraryMap set up with its library loaded', () => {
  it('lays out a run under way, with a folder chosen whole, and every name in full', async () => {
    const wrapper = await mountSuspended(LibraryMap, {
      props: {
        rows,
        grades: { 'a-0': 'green', 'a-1': 'processing' },
        selected: new Set(rows.filter(entry => entry.folder === 'אבטלה').map(entry => entry.id)),
      },
      global: { stubs: { UIcon: true } },
    })

    expect(wrapper.findAll('.map-cell[data-id]')).toHaveLength(rows.length)
    expect(wrapper.find('[data-folder="אבטלה"] .map-block-head').classes()).toContain('is-chosen')
    expect(wrapper.find(`[data-folder="${LONG}"] .map-block-name`).text()).toBe(LONG)
  })
})
