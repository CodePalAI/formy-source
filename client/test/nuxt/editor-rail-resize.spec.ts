// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, nextTick, ref } from 'vue'
import { mount } from '@vue/test-utils'
import ResizeHandle from '~/components/global/ResizeHandle.vue'
import EditorRightSidebar from '~/components/open/editors/EditorRightSidebar.vue'
import { useResizable } from '~/composables/components/useResizable.js'

const viewport = ref(1440)
const container = ref(1440)
vi.mock('@vueuse/core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@vueuse/core')>(),
  useWindowSize: () => ({ width: viewport }),
  useElementSize: () => ({ width: container }),
  useBreakpoints: () => ({
    greaterOrEqual: () => computed(() => viewport.value >= 1024),
    smaller: () => computed(() => viewport.value < 1280),
  }),
}))

const KEY = 'editor-rail-resize-test'
const INSPECTOR_KEY = 'formEditorRightSidebarWidth'
const wrappers: ReturnType<typeof mount>[] = []
let resize: ReturnType<typeof useResizable>

function mountRail(options = {}) {
  const wrapper = mount(defineComponent({
    components: { ResizeHandle },
    setup() {
      resize = useResizable({ storageKey: KEY, defaultWidth: 344, direction: 'left', ...options })
      return { ...resize, isRtl: options.isRtl ?? false, direction: options.direction ?? 'left' }
    },
    template: `<div>
      <div id="test-field-rail" ref="elementRef" :style="dynamicStyles">
        <ResizeHandle :show="isResizable" :direction="direction" :is-rtl="isRtl"
          :value-now="width" :value-min="minWidth" :value-max="maxWidth" controls="test-field-rail"
          @start-resize="startResize" @resize="resizeBy" @reset="resetWidth" @set-width="setWidth" />
      </div>
    </div>`,
  }), {
    attachTo: document.body,
    global: {
      stubs: {
        UTooltip: {
          name: 'TooltipStub',
          inheritAttrs: false,
          props: ['open', 'reference', 'text'],
          template: '<slot />',
        },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  viewport.value = 1440
  container.value = 1440
  localStorage.removeItem(KEY)
  localStorage.removeItem(INSPECTOR_KEY)
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: ref('he') }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  localStorage.removeItem(KEY)
  localStorage.removeItem(INSPECTOR_KEY)
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  vi.unstubAllGlobals()
})

describe('existing inspector resize consumer', () => {
  function mountInspector(resizable = true) {
    const wrapper = mount(EditorRightSidebar, {
      props: { show: true, resizable, ariaLabel: 'Field settings' },
      attachTo: document.body,
      slots: { default: '<button>Settings control</button>' },
      global: {
        stubs: {
          UTooltip: { inheritAttrs: false, template: '<slot />' },
          OverlayScrollbarsComponent: { template: '<div><slot /></div>' },
        },
      },
    })
    wrappers.push(wrapper)
    return wrapper
  }

  it('retains the inspector default, separate persisted preference and RTL edge', async () => {
    localStorage.setItem(KEY, '580')
    const wrapper = mountInspector()
    await nextTick()
    const handle = wrapper.get('[role="separator"]')
    expect(handle.attributes('aria-valuenow')).toBe('315')
    expect(wrapper.get('.editor-sidebar').attributes('style')).toContain('width: 315px')
    expect(handle.classes()).toContain('-start-1.5')
    await handle.trigger('keydown', { key: 'ArrowRight', shiftKey: true })
    expect(handle.attributes('aria-valuenow')).toBe('363')
    expect(localStorage.getItem(INSPECTOR_KEY)).toBe('363')
    expect(localStorage.getItem(KEY)).toBe('580')
    await handle.trigger('keydown', { key: 'Enter' })
    expect(handle.attributes('aria-valuenow')).toBe('315')
    expect(localStorage.getItem(INSPECTOR_KEY)).toBe('315')
  })

  it('restores the inspector preference and respects its opt-out from resizing', async () => {
    localStorage.setItem(INSPECTOR_KEY, '470')
    const wrapper = mountInspector()
    await nextTick()
    expect(wrapper.get('[role="separator"]').attributes('aria-valuenow')).toBe('470')
    expect(wrapper.get('.editor-sidebar').attributes('style')).toContain('width: 470px')
    await wrapper.setProps({ resizable: false })
    expect(wrapper.find('[role="separator"]').exists()).toBe(false)
    expect(wrapper.get('.editor-sidebar').attributes('style') || '').not.toContain('width:')
    expect(localStorage.getItem(INSPECTOR_KEY)).toBe('470')
  })
})

describe('editor rail resize control', () => {
  it('shows resize guidance at the handle when reached by keyboard', async () => {
    const wrapper = mountRail()
    await nextTick()
    const tooltip = wrapper.getComponent({ name: 'TooltipStub' })
    expect(tooltip.props('open')).toBe(false)
    ;(wrapper.get('[role="separator"]').element as HTMLElement).focus()
    await nextTick()
    expect(tooltip.props('open')).toBe(true)
    expect(tooltip.props('text')).toBe('editor.resize.drag_hint')
    expect(tooltip.props('reference')).toBeUndefined()
  })

  it.each([
    { direction: 'left', isRtl: false, growingKey: 'ArrowRight', delta: 100, edge: '-end-1.5' },
    { direction: 'left', isRtl: true, growingKey: 'ArrowLeft', delta: -100, edge: '-end-1.5' },
    { direction: 'right', isRtl: false, growingKey: 'ArrowLeft', delta: -100, edge: '-start-1.5' },
    { direction: 'right', isRtl: true, growingKey: 'ArrowRight', delta: 100, edge: '-start-1.5' },
  ])('uses the correct edge, pointer and keyboard direction for $direction / RTL=$isRtl', async ({
    direction, isRtl, growingKey, delta, edge,
  }) => {
    const wrapper = mountRail({ direction, isRtl })
    const handle = wrapper.get('[role="separator"]')
    expect(handle.classes()).toContain(edge)
    expect(handle.attributes()).toMatchObject({
      tabindex: '0', 'aria-orientation': 'vertical', 'aria-controls': 'test-field-rail',
      'aria-valuenow': '344', 'aria-valuemin': '315', 'aria-valuemax': '600',
    })
    await handle.trigger('pointerdown', { clientX: 500, button: 0 })
    document.dispatchEvent(new MouseEvent('pointermove', { clientX: 500 + delta }))
    document.dispatchEvent(new MouseEvent('pointerup'))
    await nextTick()
    expect(resize.width.value).toBe(444)
    await handle.trigger('keydown', { key: growingKey })
    expect(resize.width.value).toBe(456)
    await handle.trigger('keydown', { key: growingKey, shiftKey: true })
    expect(resize.width.value).toBe(504)
    await handle.trigger('keydown', { key: growingKey === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft' })
    expect(resize.width.value).toBe(492)
    expect(handle.attributes('aria-valuenow')).toBe('492')
  })

  it('supports minimum, maximum and reset from the keyboard and clamps repeated arrows', async () => {
    const wrapper = mountRail({ direction: 'left', isRtl: true })
    const handle = wrapper.get('[role="separator"]')
    await handle.trigger('keydown', { key: 'Home' })
    await handle.trigger('keydown', { key: 'ArrowRight' })
    expect(resize.width.value).toBe(315)
    await handle.trigger('keydown', { key: 'End' })
    await handle.trigger('keydown', { key: 'ArrowLeft' })
    expect(resize.width.value).toBe(600)
    await handle.trigger('keydown', { key: 'Enter' })
    expect(resize.width.value).toBe(344)
    await handle.trigger('keydown', { key: 'ArrowLeft', ctrlKey: true })
    await handle.trigger('keydown', { key: 'Home', isComposing: true })
    expect(resize.width.value).toBe(344)
    await handle.trigger('keydown', { key: 'End' })
    await handle.trigger('dblclick')
    expect(resize.width.value).toBe(344)
  })

  it('uses container bounds for pointer, keyboard, restored width and ARIA without discarding preferences', async () => {
    const inspector = ref(315)
    container.value = 1280
    localStorage.setItem(KEY, '580')
    const wrapper = mountRail({
      direction: 'left',
      maxWidth: (width: number) => Math.min(600, width - inspector.value - 320),
    })
    await nextTick()
    expect(resize.width.value).toBe(580)
    inspector.value = 600
    await nextTick()
    const handle = wrapper.get('[role="separator"]')
    expect(resize.width.value).toBe(360)
    expect(handle.attributes('aria-valuenow')).toBe('360')
    expect(handle.attributes('aria-valuemax')).toBe('360')
    expect(wrapper.get('#test-field-rail').attributes('style')).toContain('width: 360px')
    expect(localStorage.getItem(KEY)).toBe('580')
    inspector.value = 315
    await nextTick()
    expect(resize.width.value).toBe(580)

    container.value = 1100
    await nextTick()
    await handle.trigger('keydown', { key: 'End' })
    expect(resize.width.value).toBe(465)
    await handle.trigger('pointerdown', { clientX: 300, button: 0 })
    document.dispatchEvent(new MouseEvent('pointermove', { clientX: 1400 }))
    document.dispatchEvent(new MouseEvent('pointerup'))
    await nextTick()
    expect(resize.width.value).toBe(465)
    expect(localStorage.getItem(KEY)).toBe('465')
  })

  it.each(['1', '900', 'not-a-number'])('sanitizes a stored width of %s', async (stored) => {
    localStorage.setItem(KEY, stored)
    mountRail()
    await nextTick()
    expect(resize.width.value).toBe(stored === '1' ? 315 : stored === '900' ? 600 : 344)
    resize.setWidth(Number.NaN)
    expect(Number.isFinite(resize.width.value)).toBe(true)
  })

  it('persists only the local width, restores it on remount and removes sizing on small screens', async () => {
    const wrapper = mountRail({ direction: 'left' })
    await wrapper.get('[role="separator"]').trigger('keydown', { key: 'End' })
    await nextTick()
    wrapper.unmount()
    const restored = mountRail()
    await nextTick()
    expect(resize.width.value).toBe(600)
    viewport.value = 390
    container.value = 390
    await nextTick()
    expect(restored.find('[role="separator"]').exists()).toBe(false)
    expect(resize.dynamicStyles.value).toEqual({})
    resize.resizeBy(-48)
    expect(localStorage.getItem(KEY)).toBe('600')
    viewport.value = 1024
    container.value = 1024
    await nextTick()
    expect(restored.find('[role="separator"]').exists()).toBe(true)
    expect(resize.width.value).toBe(600)
  })

  it.each(['pointercancel', 'blur', 'unmount', 'breakpoint'])('cleans up an active drag on %s', async (end) => {
    document.body.style.cursor = 'crosshair'
    document.body.style.userSelect = 'text'
    const wrapper = mountRail()
    const handle = wrapper.get('[role="separator"]')
    await handle.trigger('pointerdown', { clientX: 500, button: 2 })
    expect(resize.isResizing.value).toBe(false)
    await handle.trigger('pointerdown', { clientX: 500, button: 0 })
    expect(document.body.style.cursor).toBe('col-resize')
    if (end === 'unmount') wrapper.unmount()
    else if (end === 'breakpoint') viewport.value = 390
    else (end === 'blur' ? window : document).dispatchEvent(new Event(end))
    await nextTick()
    expect(resize.isResizing.value).toBe(false)
    expect(document.body.style.cursor).toBe('crosshair')
    expect(document.body.style.userSelect).toBe('text')
  })
})
