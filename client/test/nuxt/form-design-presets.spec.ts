// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, ref } from 'vue'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import { mount } from '@vue/test-utils'
import FormDesignPresets from '~/components/open/forms/components/form-components/FormDesignPresets.vue'
import { useForm } from '~/composables/useForm'
import { useWorkingFormStore } from '~/stores/working_form'
import { PiniaHistory } from '~/plugins/pinia-history'

// The presets read the workspace brand; a workspace without one keeps them as they were.
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref(null) }),
}))

/*
  These presets write straight into the columns the API validates against an
  allow-list, so a typo here is not a cosmetic bug — it is a save that the
  backend rejects. The enum test below is the one that matters most.
*/
const VALID_THEMES = ['default', 'simple', 'notion', 'minimal', 'transparent']
const VALID_SIZES = ['sm', 'md', 'lg']
const VALID_RADII = ['none', 'small', 'full']

let store: ReturnType<typeof useWorkingFormStore>
const wrappers: ReturnType<typeof mount>[] = []

function mountPresets(overrides: Record<string, unknown> = {}) {
  store.set(useForm({ title: 'Draft', properties: [], ...overrides }))
  const wrapper = mount(FormDesignPresets, {
    global: {
      mocks: { $t: (key: string) => key },
      stubs: { UIcon: true },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

const tile = (wrapper: ReturnType<typeof mount>, id: string) =>
  wrapper.get(`[data-testid="design-preset-${id}"]`)

beforeEach(() => {
  const pinia = createPinia()
  pinia.use(PiniaHistory)
  createApp({}).use(pinia)
  setActivePinia(pinia)
  store = useWorkingFormStore()
  vi.stubGlobal('storeToRefs', storeToRefs)
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  store.$dispose()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Design style presets', () => {
  it('only ever writes values the API accepts', () => {
    const wrapper = mountPresets()
    const ids = wrapper.findAll('[data-testid^="design-preset-"]')
    expect(ids.length).toBeGreaterThan(0)

    for (const el of ids) {
      const id = el.attributes('data-testid')!.replace('design-preset-', '')
      wrapper.get(`[data-testid="design-preset-${id}"]`).trigger('click')
      expect(VALID_THEMES, `${id} theme`).toContain(store.content.theme)
      expect(VALID_SIZES, `${id} size`).toContain(store.content.size)
      expect(VALID_RADII, `${id} radius`).toContain(store.content.border_radius)
      expect(store.content.color, `${id} colour`).toMatch(/^#[0-9a-f]{6}$/i)
    }
  })

  it('applies every property of the chosen look together', async () => {
    const wrapper = mountPresets({ theme: 'default', color: '#3b82f6', border_radius: 'small', size: 'md' })
    await tile(wrapper, 'soft').trigger('click')

    expect(store.content.theme).toBe('default')
    expect(store.content.color).toBe('#4f46e5')
    expect(store.content.border_radius).toBe('full')
    expect(store.content.size).toBe('lg')
  })

  // A preset is only "current" while the form still matches it in full. If a
  // partial match kept the tile lit, the gallery would claim a look the form
  // no longer has.
  it('marks a preset current only while every one of its values still matches', async () => {
    const wrapper = mountPresets()
    await tile(wrapper, 'warm').trigger('click')
    expect(tile(wrapper, 'warm').attributes('aria-current')).toBe('true')

    store.content.border_radius = 'none'
    await wrapper.vm.$nextTick()
    expect(tile(wrapper, 'warm').attributes('aria-current')).toBeUndefined()
  })

  it('leaves nothing current when the form matches no preset', () => {
    const wrapper = mountPresets({ theme: 'notion', color: '#123456', border_radius: 'none', size: 'lg' })
    expect(wrapper.findAll('[aria-current="true"]')).toHaveLength(0)
  })

  // Layout and colour mode belong to the page and to the respondent's device,
  // not to a "look" — a preset must not quietly rearrange the form.
  it('does not touch width or colour mode', async () => {
    const wrapper = mountPresets({ width: 'full', dark_mode: 'dark' })
    await tile(wrapper, 'classic').trigger('click')
    expect(store.content.width).toBe('full')
    expect(store.content.dark_mode).toBe('dark')
  })

  // The swatch claims to show how the chosen theme renders an input, so the
  // class that drives that styling has to follow the preset's actual theme.
  it('draws each swatch with its own theme treatment', () => {
    const wrapper = mountPresets()
    expect(tile(wrapper, 'minimal').find('.preset-swatch--minimal').exists()).toBe(true)
    expect(tile(wrapper, 'fresh').find('.preset-swatch--simple').exists()).toBe(true)
    expect(tile(wrapper, 'classic').find('.preset-swatch--default').exists()).toBe(true)
  })

  it('collapses a whole look into a single undo step', async () => {
    const wrapper = mountPresets({ theme: 'default', color: '#3b82f6', border_radius: 'small', size: 'md' })
    await tile(wrapper, 'sharp').trigger('click')
    expect(store.content.color).toBe('#111827')

    store.undo()
    await wrapper.vm.$nextTick()
    expect(store.content.color).toBe('#3b82f6')
    expect(store.content.border_radius).toBe('small')
    expect(store.content.size).toBe('md')
  })
})
