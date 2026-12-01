import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, nextTick, type Component } from 'vue'
import DevCode from '../../components/pages/developers/DevCode.vue'
import RentalExtensionAppendix from '../../components/tools/RentalExtensionAppendix.vue'
import RentalGuaranteeLetter from '../../components/tools/RentalGuaranteeLetter.vue'

// A copy button whose label changes says so in a live region too. The region
// empties at once and fills 150 ms later, in a later task, so a second copy
// before the label resets changes the region again and is announced again
// (docs/seo/decision-log/2026-11-13-blank-icons.md, "B7"). Only setTimeout is
// faked, so flushPromises still runs.

const LinkStub = defineComponent({
  name: 'LinkStub',
  props: { to: { type: [String, Object], default: '' } },
  setup: (props, { slots }) => () => h('a', { href: typeof props.to === 'string' ? props.to : '#' }, slots.default?.()),
})

const writeText = vi.fn()
const execCommand = vi.fn()
const mounted: VueWrapper[] = []

function setClipboard(value: unknown) {
  Object.defineProperty(navigator, 'clipboard', { value, configurable: true })
}

function mountTool(component: Component, props: Record<string, unknown> = {}) {
  const wrapper = mount(component, { props, global: { stubs: { NuxtLink: LinkStub, RouterLink: LinkStub } } })
  mounted.push(wrapper)
  return wrapper
}

const region = (wrapper: VueWrapper) => wrapper.get('[aria-live="polite"]').text()

async function wait(ms: number) {
  vi.advanceTimersByTime(ms)
  await nextTick()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  writeText.mockReset().mockResolvedValue(undefined)
  execCommand.mockReset().mockReturnValue(true)
  setClipboard({ writeText })
  Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true })
})

afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount()
  delete (navigator as { clipboard?: unknown }).clipboard
  delete (document as { execCommand?: unknown }).execCommand
  vi.useRealTimers()
})

describe('DevCode', () => {
  const code = 'curl -s https://formy.co.il/api/v1/forms'

  it('announces a copy 150 ms after it, and a second copy again', async () => {
    const wrapper = mountTool(DevCode, { code, lang: 'bash' })
    const button = wrapper.get('button')
    expect(region(wrapper)).toBe('')

    await button.trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(code)
    expect(button.text()).toBe('Copied')
    expect(button.attributes('aria-label')).toBe('Copied')
    expect(region(wrapper)).toBe('')
    await wait(150)
    expect(region(wrapper)).toBe('Copied')

    await wait(1000)
    await button.trigger('click')
    expect(region(wrapper)).toBe('')
    await flushPromises()
    expect(button.text()).toBe('Copied')
    expect(region(wrapper)).toBe('')
    await wait(150)
    expect(region(wrapper)).toBe('Copied')

    await wait(1849)
    expect(button.text()).toBe('Copied')
    await wait(1)
    expect(button.text()).toBe('Copy')
    expect(region(wrapper)).toBe('')
  })

  it('takes "Copied" off the button when a copy fails, and says nothing', async () => {
    const wrapper = mountTool(DevCode, { code })
    const button = wrapper.get('button')
    await button.trigger('click')
    await flushPromises()
    await wait(150)
    expect(region(wrapper)).toBe('Copied')

    writeText.mockRejectedValueOnce(new Error('denied'))
    await button.trigger('click')
    await flushPromises()
    expect(button.text()).toBe('Copy')
    expect(region(wrapper)).toBe('')
    await wait(3000)
    expect(region(wrapper)).toBe('')
  })

  it('leaves no timer running once it is gone', async () => {
    const wrapper = mountTool(DevCode, { code })
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(vi.getTimerCount()).toBe(2)
    mounted.pop()?.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe.each([
  ['RentalExtensionAppendix', RentalExtensionAppendix],
  ['RentalGuaranteeLetter', RentalGuaranteeLetter],
])('%s', (_name, component) => {
  const copyButton = (wrapper: VueWrapper) => {
    const button = wrapper.findAll('button').find((candidate: DOMWrapper<HTMLButtonElement>) =>
      ['העתקת הנוסח כטקסט', 'הנוסח הועתק'].includes(candidate.text()))
    expect(button).toBeDefined()
    return button as DOMWrapper<HTMLButtonElement>
  }

  it('announces a copy 150 ms after it, and a second copy again', async () => {
    const wrapper = mountTool(component)
    const button = copyButton(wrapper)
    expect(region(wrapper)).toBe('')

    await button.trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(button.text()).toBe('הנוסח הועתק')
    expect(region(wrapper)).toBe('')
    await wait(150)
    expect(region(wrapper)).toBe('הנוסח הועתק')

    await wait(1000)
    await button.trigger('click')
    expect(region(wrapper)).toBe('')
    await flushPromises()
    expect(button.text()).toBe('הנוסח הועתק')
    expect(region(wrapper)).toBe('')
    await wait(150)
    expect(region(wrapper)).toBe('הנוסח הועתק')

    await wait(2250)
    expect(button.text()).toBe('העתקת הנוסח כטקסט')
    expect(region(wrapper)).toBe('')
  })

  it('announces a second copy again when it copies with execCommand, in one task', async () => {
    setClipboard(undefined)
    const wrapper = mountTool(component)
    const button = copyButton(wrapper)

    await button.trigger('click')
    expect(execCommand).toHaveBeenCalledWith('copy')
    expect(button.text()).toBe('הנוסח הועתק')
    expect(region(wrapper)).toBe('')
    await wait(150)
    expect(region(wrapper)).toBe('הנוסח הועתק')

    await button.trigger('click')
    expect(execCommand).toHaveBeenCalledTimes(2)
    expect(region(wrapper)).toBe('')
    await wait(150)
    expect(region(wrapper)).toBe('הנוסח הועתק')
  })

  it('takes "הנוסח הועתק" off the button when the clipboard refuses, and shows the alert', async () => {
    const wrapper = mountTool(component)
    const button = copyButton(wrapper)
    await button.trigger('click')
    await flushPromises()
    await wait(150)
    expect(region(wrapper)).toBe('הנוסח הועתק')

    writeText.mockRejectedValueOnce(new Error('denied'))
    await button.trigger('click')
    await flushPromises()
    expect(button.text()).toBe('העתקת הנוסח כטקסט')
    expect(region(wrapper)).toBe('')
    expect(wrapper.get('[role="alert"]').text()).toContain('הפעולה לא הושלמה בדפדפן')
    await wait(3000)
    expect(region(wrapper)).toBe('')
  })

  it('takes "הנוסח הועתק" off the button when execCommand fails, and shows the alert', async () => {
    setClipboard(undefined)
    const wrapper = mountTool(component)
    const button = copyButton(wrapper)
    await button.trigger('click')
    await wait(150)
    expect(region(wrapper)).toBe('הנוסח הועתק')

    execCommand.mockReturnValueOnce(false)
    await button.trigger('click')
    expect(button.text()).toBe('העתקת הנוסח כטקסט')
    expect(region(wrapper)).toBe('')
    expect(wrapper.get('[role="alert"]').text()).toContain('הפעולה לא הושלמה בדפדפן')
    await wait(3000)
    expect(region(wrapper)).toBe('')
  })

  it('leaves no timer running once it is gone', async () => {
    const wrapper = mountTool(component)
    await copyButton(wrapper).trigger('click')
    await flushPromises()
    expect(vi.getTimerCount()).toBe(2)
    mounted.pop()?.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
