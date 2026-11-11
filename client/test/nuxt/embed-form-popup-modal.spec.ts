// @vitest-environment nuxt
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { defineComponent, h, nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import EmbedFormAsPopupModal from '~/components/pages/forms/show/EmbedFormAsPopupModal.vue'

mockNuxtImport('useCrisp', () => () => ({ hideChat: vi.fn(), showChat: vi.fn() }))
mockNuxtImport('useAlert', () => () => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn() }))
mockNuxtImport('useAmplitude', () => () => ({ logEvent: vi.fn() }))

/**
 * The popup-embed window tells the owner where the live demo button sits. The
 * widget's `position` is an English value ("right" | "left"); it once went
 * straight into the Hebrew sentence ("לחצו על הכפתור בפינה תחתונה right").
 * This mounts the window and reads the sentence for both positions.
 */

const form = { id: 7, slug: 'cake-order', color: '#b45309', presentation_style: 'classic', share_url: 'https://formy.co.il/forms/cake-order' }
const wrappers = []

const Button = defineComponent({
  emits: ['click'],
  setup: (_, { emit, slots }) => () => h('button', { type: 'button', onClick: () => emit('click') }, slots.default?.()),
})
const Modal = defineComponent({
  props: ['open', 'title', 'content', 'ui'],
  setup: (props, { slots }) => () => props.open ? h('section', { role: 'dialog' }, [h('h2', props.title), slots.body?.()]) : null,
})
const Position = defineComponent({
  props: ['modelValue', 'options', 'label', 'name'],
  emits: ['update:modelValue'],
  setup: (props, { emit }) => () => h('fieldset', { 'data-testid': 'position' }, [
    h('legend', props.label),
    ...(props.options || []).map((option) => h('button', {
      type: 'button',
      'data-value': option.value,
      onClick: () => emit('update:modelValue', option.value),
    }, option.name)),
  ]),
})
const Slot = defineComponent({ setup: (_, { slots }) => () => h('div', slots.default?.()) })

async function openWindow() {
  const wrapper = await mountSuspended(EmbedFormAsPopupModal, {
    props: { form },
    global: {
      stubs: { UButton: Button, UModal: Modal, FlatSelectInput: Position, VForm: Slot, ColorInput: true, TextInput: true, Icon: true },
    },
  })
  wrappers.push(wrapper)
  await wrapper.find('button').trigger('click')
  await nextTick()
  return wrapper
}

beforeEach(() => {
  vi.stubGlobal('useClipboard', () => ({ copy: vi.fn() }))
})

/** The Hebrew paragraph around the demo hint, not the code snippet below it. */
const demoParagraph = (wrapper) => wrapper.get('[data-testid="embed-popup-demo-hint"]').element.parentElement.textContent

afterEach(() => {
  vi.unstubAllGlobals()
  for (const wrapper of wrappers.splice(0)) wrapper.unmount()
  document.head.querySelector('#nf-popup-preview')?.remove()
  document.body.querySelector('.nf-main')?.remove()
})

describe('popup embed window: where the demo button is, in Hebrew', () => {
  it('names the bottom-right corner for the default position, without the raw value', async () => {
    const wrapper = await openWindow()
    const hint = wrapper.get('[data-testid="embed-popup-demo-hint"]').text()
    expect(hint).toBe('לחצו על הכפתור בפינה הימנית התחתונה כדי לנסות')
    expect(demoParagraph(wrapper)).not.toMatch(/right|left/)
    // The value stays where it belongs: in the snippet the owner copies.
    expect(wrapper.get('[role="dialog"]').text()).toContain('"position":"right"')
  })

  it('names the bottom-left corner when the owner picks the left position', async () => {
    const wrapper = await openWindow()
    await wrapper.get('[data-testid="position"] [data-value="left"]').trigger('click')
    await nextTick()
    const hint = wrapper.get('[data-testid="embed-popup-demo-hint"]').text()
    expect(hint).toBe('לחצו על הכפתור בפינה השמאלית התחתונה כדי לנסות')
    expect(demoParagraph(wrapper)).not.toMatch(/right|left/)
    expect(wrapper.get('[role="dialog"]').text()).toContain('"position":"left"')
  })

  it('offers the two positions with Hebrew labels', async () => {
    const wrapper = await openWindow()
    const options = wrapper.findAll('[data-testid="position"] [data-value]')
    expect(options.map((option) => [option.attributes('data-value'), option.text()])).toEqual([
      ['right', 'למטה מימין'],
      ['left', 'למטה משמאל'],
    ])
  })
})

describe('popup embed window: the snippet the owner copies', () => {
  // The window is rtl, and a paragraph takes its base direction from it: the
  // bidi algorithm then carried the "<" of "<script" to the far end of the
  // line, so the code on screen read "script async …</script><". Code reads
  // left to right whatever the page around it does.
  it('lays the code out left to right, starting at "<script"', async () => {
    const wrapper = await openWindow()
    const code = wrapper.get('[data-testid="embed-popup-code"]')

    expect(code.attributes('dir')).toBe('ltr')
    expect(code.classes()).toContain('text-start')
    expect(code.text()).toMatch(/^<script async data-nf='\{.*\}' src='[^']*\/widgets\/embed-min\.js'><\/script>$/)
  })

  it('keeps the Hebrew around it right to left', async () => {
    const wrapper = await openWindow()
    const hint = wrapper.get('[data-testid="embed-popup-demo-hint"]').element

    expect(hint.closest('[dir="ltr"]')).toBeNull()
  })
})
