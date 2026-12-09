// @vitest-environment nuxt
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import AddFormBlock from '~/components/open/forms/components/form-components/AddFormBlock.vue'
import blocksTypes from '~/data/blocks_types.json'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'

const workspace = ref({ id: 1, plan_tier: 'free', ...FALLBACK_PLAN_MATRIX.tiers.free })
const billingEnabled = ref(false)
const openUpgrade = vi.fn()
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => key === 'billing.enabled' && billingEnabled.value,
  useFeatureFlagRef: (key: string, fallback: unknown) => key === 'billing.enabled' ? billingEnabled : ref(fallback),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => openUpgrade(...args),
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal: vi.fn() }),
}))

/**
 * Keyboard use of the add-field palette.
 *
 * The palette is built to be driven from the search box: type, arrow down to
 * the field you want, press Enter. That last step added the wrong field —
 * `selectedIndex < totalBlocks.length` compared an index against `undefined`
 * (`totalBlocks` is already a count), so the guarded branch never ran and every
 * Enter fell through to the one that adds the first field in the list.
 */

const translate = (key: string, params?: Record<string, unknown>) => (
  params ? `${key}:${Object.values(params).join(',')}` : key
)

/** Title as rendered in the palette, for the block the store was asked to add. */
const titleOf = (name: string) => (blocksTypes as Record<string, { title: string }>)[name]?.title

const mountPalette = () => mount(AddFormBlock, {
  attachTo: document.body,
  global: {
    mocks: { $t: translate },
    stubs: {
      Icon: true,
      UIcon: true,
      UBadge: true,
      UButton: { template: '<button><slot /></button>' },
      UInput: {
        props: ['modelValue'],
        emits: ['update:modelValue'],
        template: '<div><input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)"><slot name="trailing" /></div>',
      },
      AiFieldGenerator: true,
      BlockTypeIcon: true,
      UTooltip: { template: '<span><slot /></span>' },
      VueDraggable: { template: '<div><slot /></div>' },
    },
  },
})

let added: string[]
const wrappers: ReturnType<typeof mount>[] = []

// The palette reads the store through Nuxt's auto-import, so the stub has to
// be a global rather than a Pinia instance handed in through `global.plugins`.
const store = {
  content: { properties: [], presentation_style: 'classic' },
  draggingNewBlock: false,
  sidebarBounce: false,
  addFieldSearchFocusNonce: 0,
  addBlock: (type: string) => { added.push(type) },
  closeAddFieldSidebar: vi.fn(),
  resetBlockForm: () => {},
  setBotProtection: vi.fn(),
  // The real store's preset registry, which the palette fills in.
  presets: new Map<string, () => { field: Record<string, unknown>, settingsGroup?: string }>(),
  registerBlockPreset(name: string, preset: () => { field: Record<string, unknown>, settingsGroup?: string }) {
    this.presets.set(name, preset)
  },
  blockPreset(type: unknown) {
    return typeof type === 'string' ? this.presets.get(type)?.() ?? null : null
  },
}

const setup = () => {
  added = []
  const wrapper = mountPalette()
  wrappers.push(wrapper)
  return { wrapper, root: wrapper.find('[tabindex="-1"]') }
}

beforeEach(() => {
  setActivePinia(createPinia())
  // jsdom implements no layout, so it has no `scrollIntoView`. The palette
  // calls it from a `nextTick`, where the throw would surface as an unhandled
  // rejection rather than a failed assertion.
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
  vi.stubGlobal('useWorkingFormStore', () => store)
  vi.stubGlobal('useIsAuthenticated', () => ({ isAuthenticated: ref(true) }))
  store.closeAddFieldSidebar.mockClear()
  store.setBotProtection.mockClear()
  billingEnabled.value = false
  openUpgrade.mockReset()
})

describe('paid fields remain discoverable', () => {
  it.each([
    ['files', 'lite'], ['password', 'lite'], ['repeater', 'basic'],
  ])('offers pricing rather than inserting a locked %s field', async (type, tier) => {
    billingEnabled.value = true
    const { wrapper } = setup()
    const row = wrapper.get(`[data-block-type="${type}"]`)
    expect(row.text()).toContain(`plan_limits.plan_labels.${tier}`)
    expect(row.attributes('disabled')).toBeUndefined()
    await row.trigger('click')
    expect(added).toHaveLength(0)
    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: tier }))
  })

  it('blocks a locked drag without duplicating upgrade requests on movement', () => {
    billingEnabled.value = true
    const { wrapper } = setup()
    const dragged = { dataset: { blockType: 'repeater' } }
    expect(wrapper.vm.handleDragPull(null, null, dragged)).toBe(false)
    expect(wrapper.vm.handleDragPull(null, null, dragged)).toBe(false)
    expect(added).toHaveLength(0)
    expect(openUpgrade).toHaveBeenCalledOnce()
  })

  it('still lets free fields be dragged', () => {
    billingEnabled.value = true
    const { wrapper } = setup()
    expect(wrapper.vm.handleDragPull(null, null, { dataset: { blockType: 'text' } })).toBe('clone')
    expect(openUpgrade).not.toHaveBeenCalled()
  })
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe('palette rows say what the respondent can do', () => {
  it.each(['files', 'repeater', 'nf-page-break', 'nf-text', 'rich_text'])('shows and announces the %s description', (type) => {
    const { wrapper } = setup()
    const block = (blocksTypes as Record<string, { title: string, description?: string }>)[type]
    const row = wrapper.get(`[data-block-type="${type}"]`)
    const describedBy = row.attributes('aria-describedby')

    expect(block.description).toBeTruthy()
    expect(describedBy).toBeTruthy()
    expect(row.get(`[id="${describedBy}"]`).text()).toBe(block.description)
    // The name stays the visible title; the description is not folded into it.
    expect(row.attributes('aria-label')).toBe(block.title)
  })

  it('leaves rows without a description undescribed', () => {
    const { wrapper } = setup()
    const row = wrapper.get('[data-block-type="text"]')

    expect(row.attributes('aria-describedby')).toBeUndefined()
    expect(row.text()).toBe(titleOf('text'))
  })

  it('keeps describing a locked row', () => {
    billingEnabled.value = true
    const { wrapper } = setup()
    const row = wrapper.get('[data-block-type="files"]')

    expect(row.text()).toContain(blocksTypes.files.description)
    expect(row.text()).toContain('plan_limits.plan_labels.lite')
    expect(row.get(`[id="${row.attributes('aria-describedby')}"]`).text()).toBe(blocksTypes.files.description)
  })
})

describe('add-field palette keyboard navigation', () => {
  it('adds the field the author arrowed to, not the first one', async () => {
    const { wrapper, root } = setup()

    await root.trigger('keydown', { key: 'ArrowDown' })
    await root.trigger('keydown', { key: 'ArrowDown' })
    await root.trigger('keydown', { key: 'Enter' })

    const rows = wrapper.findAll('button[data-block-index]')
    expect(rows.length).toBeGreaterThan(3)

    expect(added).toHaveLength(1)
    // Selection starts at row 0, so two downs land on row 2.
    expect(titleOf(added[0])).toBe(rows[2].text())
    expect(titleOf(added[0])).not.toBe(rows[0].text())
  })

  // The last row is bot protection, which is a form setting rather than a
  // block, so it commits through its own action. What is being checked is the
  // wrap: ArrowUp from the search box lands on the final row, and Enter takes
  // that row rather than the first one.
  it('commits the highlighted row after wrapping past the end', async () => {
    const { wrapper, root } = setup()

    await root.trigger('keydown', { key: 'ArrowUp' })
    await root.trigger('keydown', { key: 'Enter' })

    const rows = wrapper.findAll('button[data-block-index]')

    expect(rows[rows.length - 1].attributes('data-testid')).toBe('palette-bot-protection')
    expect(added).toHaveLength(0)
    expect(store.setBotProtection).toHaveBeenCalledWith(true)
  })

  it('commits the last field when wrapping one row further', async () => {
    const { wrapper, root } = setup()

    await root.trigger('keydown', { key: 'ArrowUp' })
    await root.trigger('keydown', { key: 'ArrowUp' })
    await root.trigger('keydown', { key: 'Enter' })

    const rows = wrapper.findAll('button[data-block-index]')

    expect(added).toHaveLength(1)
    expect(titleOf(added[0])).toBe(rows[rows.length - 2].text())
  })

  it('adds exactly one field per Enter', async () => {
    const { root } = setup()

    await root.trigger('keydown', { key: 'Enter' })

    expect(added).toHaveLength(1)
  })

  it('lets a focused block use its native Enter click without adding twice', async () => {
    const { wrapper } = setup()
    const block = wrapper.findAll('button[data-block-index]')[2]
    ;(block.element as HTMLElement).focus()
    const enter = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    })
    block.element.dispatchEvent(enter)
    await nextTick()

    expect(enter.defaultPrevented).toBe(false)
    expect(added).toHaveLength(0)
    // jsdom does not synthesize the native button click from a key press.
    await block.trigger('click')
    expect(added).toHaveLength(1)
    expect(titleOf(added[0])).toBe(block.text())
  })

  it('moves actual focus with the highlighted block, including wrapping', async () => {
    const { wrapper } = setup()
    const blocks = wrapper.findAll('button[data-block-index]')
    ;(blocks[0].element as HTMLElement).focus()
    await blocks[0].trigger('keydown', { key: 'ArrowDown' })
    await nextTick()

    expect(document.activeElement).toBe(blocks[1].element)
    expect(blocks[1].attributes('tabindex')).toBe('0')

    ;(blocks[0].element as HTMLElement).focus()
    await blocks[0].trigger('keydown', { key: 'ArrowUp' })
    await nextTick()
    expect(document.activeElement).toBe(blocks.at(-1)?.element)
  })

  it('moves from search into the first result with ArrowDown', async () => {
    const { wrapper } = setup()
    await wrapper.get('input').trigger('keydown', { key: 'ArrowDown' })
    await nextTick()

    expect(document.activeElement).toBe(wrapper.get('button[data-block-index="0"]').element)
  })

  it('clears an empty-results search on Escape before closing the palette', async () => {
    const { wrapper } = setup()
    await wrapper.get('input').setValue('zzzz-no-matching-field')
    expect(wrapper.findAll('button[data-block-index]')).toHaveLength(0)

    await wrapper.get('input').trigger('keydown', { key: 'Escape' })
    await nextTick()

    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('')
    expect(wrapper.findAll('button[data-block-index]').length).toBeGreaterThan(0)
    expect(store.closeAddFieldSidebar).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(wrapper.get('input').element)

    await wrapper.get('input').trigger('keydown', { key: 'Escape' })
    expect(store.closeAddFieldSidebar).toHaveBeenCalledOnce()
  })

  it('does not add a block when Enter activates a toolbar control', async () => {
    const { wrapper } = setup()
    await wrapper.get('button[aria-label="common.close"]').trigger('keydown', { key: 'Enter' })

    expect(added).toHaveLength(0)
  })

  it('does not add a block when Enter confirms text composition', async () => {
    const { wrapper } = setup()
    await wrapper.get('input').trigger('keydown', { key: 'Enter', isComposing: true })

    expect(added).toHaveLength(0)
  })
})

/**
 * The palette lists input fields above layout blocks, so the search's best
 * match is not always the top row. Typing "טקסט" ranks the block titled
 * "טקסט" first, and it sits below "טקסט עשיר" and "הזנת טקסט" — the rows an
 * owner who wanted fixed text for a declaration ended up choosing.
 */
describe('a search highlights its best match', () => {
  const highlighted = (wrapper: ReturnType<typeof mount>) => wrapper
    .findAll('button[data-block-index]')
    .filter(row => row.attributes('tabindex') === '0')
    .map(row => row.attributes('data-block-type'))

  it('adds the text block for "טקסט", not the first input listed', async () => {
    const { wrapper } = setup()
    await wrapper.get('input').setValue('טקסט')

    const rows = wrapper.findAll('button[data-block-index]').map(row => row.attributes('data-block-type'))
    expect(rows.slice(0, 3)).toEqual(['rich_text', 'text', 'nf-text'])
    expect(highlighted(wrapper)).toEqual(['nf-text'])

    await wrapper.get('input').trigger('keydown', { key: 'Enter' })
    expect(added).toEqual(['nf-text'])
  })

  it('adds the text block for "נוסח", above the formula field listed first', async () => {
    const { wrapper } = setup()
    await wrapper.get('input').setValue('נוסח')

    expect(wrapper.findAll('button[data-block-index]')[0].attributes('data-block-type')).toBe('computed')
    expect(highlighted(wrapper)).toEqual(['nf-text'])

    await wrapper.get('input').trigger('keydown', { key: 'Enter' })
    expect(added).toEqual(['nf-text'])
  })

  it('still adds the long answer for "תשובה ארוכה"', async () => {
    const { wrapper } = setup()
    await wrapper.get('input').setValue('תשובה ארוכה')
    await wrapper.get('input').trigger('keydown', { key: 'Enter' })

    expect(added).toEqual(['rich_text'])
  })

  it('keeps the top row when an input is the best match', async () => {
    const { wrapper } = setup()
    await wrapper.get('input').setValue('פסקה')

    expect(highlighted(wrapper)).toEqual(['rich_text'])
    expect(wrapper.get('button[data-block-index="0"]').attributes('data-block-type')).toBe('rich_text')
  })

  it('enters the list at the highlighted row with ArrowDown', async () => {
    const { wrapper } = setup()
    await wrapper.get('input').setValue('טקסט')
    await wrapper.get('input').trigger('keydown', { key: 'ArrowDown' })
    await nextTick()

    expect((document.activeElement as HTMLElement).dataset.blockType).toBe('nf-text')
  })
})
