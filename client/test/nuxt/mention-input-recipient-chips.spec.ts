// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'

const { planUpgrade } = vi.hoisted(() => ({ planUpgrade: vi.fn() }))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: planUpgrade,
}))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref({ plan_tier: 'free' }) }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => key === 'billing.enabled',
}))

const t = (key: string, ...args: unknown[]) => {
  const named = (args.find(arg => arg && typeof arg === 'object') ?? {}) as Record<string, unknown>

  return `${key}${named.address ? `:${named.address}` : ''}`
}

;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({ t, locale: ref('en') })
;(globalThis as unknown as Record<string, unknown>).useAppModals = () => ({
  openSubscriptionModal: vi.fn(),
})

// @ts-expect-error — Vue SFC import has no TS types in this harness.
import MentionInput from '../../components/forms/heavy/MentionInput.vue'

const stubs = {
  InputWrapper: {
    template: '<div><slot name="label" /><slot /><slot name="help" /><slot name="error" /></div>',
  },
  MentionDropdown: { template: '<div><slot /></div>' },
  UButton: { template: '<button type="button"><slot /></button>' },
  UTooltip: { template: '<span><slot /></span>' },
  Icon: true,
}

const mountInput = (modelValue = '', props: Record<string, unknown> = {}) => mount(MentionInput, {
  attachTo: document.body,
  props: {
    name: 'send_to',
    recipientChips: true,
    modelValue,
    ...props,
  },
  global: { stubs },
})

const editable = (wrapper: ReturnType<typeof mountInput>) =>
  wrapper.find('.mention-input').element as HTMLElement

const chips = (wrapper: ReturnType<typeof mountInput>) =>
  Array.from(editable(wrapper).querySelectorAll('[recipient]')) as HTMLElement[]

const addresses = (wrapper: ReturnType<typeof mountInput>) =>
  chips(wrapper).map(chip => chip.getAttribute('recipient-address'))

const emitted = (wrapper: ReturnType<typeof mountInput>) => {
  const events = wrapper.emitted('update:modelValue')

  return events ? String(events[events.length - 1][0]) : ''
}

/** Put the caret at the end of the editable's last text node, as typing would. */
const caretAtEnd = (wrapper: ReturnType<typeof mountInput>) => {
  const node = editable(wrapper).lastChild as Text
  const range = document.createRange()
  range.setStart(node, node.data.length)
  range.collapse(true)

  const selection = window.getSelection()!
  selection.removeAllRanges()
  selection.addRange(range)
}

const type = async (wrapper: ReturnType<typeof mountInput>, text: string) => {
  editable(wrapper).append(document.createTextNode(text))
  await wrapper.find('.mention-input').trigger('input')
  caretAtEnd(wrapper)
}

const press = async (wrapper: ReturnType<typeof mountInput>, key: string) => {
  await wrapper.find('.mention-input').trigger('keydown', { key })
  await nextTick()
}

const mention = (name: string, id: string) =>
  `<span mention="true" mention-field-id="${id}" mention-field-name="${name}" contenteditable="false" class="mention-item">${name}</span>`

describe('MentionInput plan requirements', () => {
  it.each(['email_recipients', 'drive_folder_routing'])(
    'keeps the upgrade destination tied to the %s capability',
    async (scenario) => {
      planUpgrade.mockClear()
      const wrapper = mountInput('', {
        disableMention: true,
        upgradeScenario: scenario,
        upgradeTitle: 'Feature title',
        upgradeDescription: 'Feature description',
      })

      await wrapper.get('button').trigger('click')
      expect(wrapper.findAll('button')).toHaveLength(1)

      expect(planUpgrade).toHaveBeenCalledWith(
        { type: 'plan_limit', code: scenario },
        { modal_title: 'Feature title', modal_description: 'Feature description' },
      )
      wrapper.unmount()
    },
  )

  it('leaves manually entered recipient addresses usable when only field references require an upgrade', async () => {
    planUpgrade.mockClear()
    const wrapper = mountInput('', { disableMention: true, upgradeScenario: 'email_recipients' })
    await type(wrapper, 'manual@example.test')
    await press(wrapper, 'Enter')
    expect(addresses(wrapper)).toEqual(['manual@example.test'])
    expect(planUpgrade).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})

describe('MentionInput recipient chips', () => {
  it('chips an address already stored on the field', async () => {
    const wrapper = mountInput('tomer@formy.co.il')
    await nextTick()

    expect(addresses(wrapper)).toEqual(['tomer@formy.co.il'])
    expect(chips(wrapper)[0].getAttribute('recipient-valid')).toBe('true')
  })

  it('commits the typed address when space is pressed', async () => {
    const wrapper = mountInput()
    await type(wrapper, 'tomer@formy.co.il')
    await press(wrapper, ' ')

    expect(addresses(wrapper)).toEqual(['tomer@formy.co.il'])
    expect(emitted(wrapper)).toContain('recipient-address="tomer@formy.co.il"')
  })

  it('does not also type the delimiter it consumed', async () => {
    const wrapper = mountInput()
    await type(wrapper, 'a@x.com')
    const event = { key: ' ', preventDefault: vi.fn() }
    await wrapper.find('.mention-input').trigger('keydown', event)

    expect(event.preventDefault).toHaveBeenCalled()
  })

  it.each([',', ';', 'Enter'])('commits on %s too', async (key) => {
    const wrapper = mountInput()
    await type(wrapper, 'a@x.com')
    await press(wrapper, key)

    expect(addresses(wrapper)).toEqual(['a@x.com'])
  })

  it('lets Tab commit and still move on', async () => {
    const wrapper = mountInput()
    await type(wrapper, 'a@x.com')
    const event = { key: 'Tab', preventDefault: vi.fn() }
    await wrapper.find('.mention-input').trigger('keydown', event)

    expect(addresses(wrapper)).toEqual(['a@x.com'])
    expect(event.preventDefault).not.toHaveBeenCalled()
  })

  it('leaves an ordinary keystroke alone', async () => {
    const wrapper = mountInput()
    await type(wrapper, 'a@x.com')
    await press(wrapper, 'x')

    expect(chips(wrapper)).toHaveLength(0)
  })

  it('marks a misspelled address as invalid instead of discarding it', async () => {
    const wrapper = mountInput()
    await type(wrapper, 'tomer@formy')
    await press(wrapper, ' ')

    const chip = chips(wrapper)[0]
    expect(chip.getAttribute('recipient-address')).toBe('tomer@formy')
    expect(chip.getAttribute('recipient-valid')).toBe('false')
    // Never colour alone.
    expect(chip.getAttribute('aria-invalid')).toBe('true')
    expect(chip.getAttribute('title')).toBe('forms.recipient_chips.invalid')
  })

  it('commits what is left in the field on blur', async () => {
    const wrapper = mountInput()
    await type(wrapper, 'a@x.com')
    await wrapper.find('.mention-input').trigger('blur')

    expect(addresses(wrapper)).toEqual(['a@x.com'])
  })

  it('removes a chip from its own button, separator and all', async () => {
    const wrapper = mountInput()
    await type(wrapper, 'a@x.com')
    await press(wrapper, ' ')

    const button = chips(wrapper)[0].querySelector('[data-recipient-remove]') as HTMLElement
    expect(button.getAttribute('aria-label')).toBe('forms.recipient_chips.remove:a@x.com')

    button.click()
    await nextTick()

    expect(chips(wrapper)).toHaveLength(0)
    expect(editable(wrapper).textContent?.trim()).toBe('')
  })

  it('reopens a rejected address for editing rather than making it be retyped', async () => {
    const wrapper = mountInput()
    await type(wrapper, 'tomer@formy')
    await press(wrapper, ' ')

    ;(chips(wrapper)[0] as HTMLElement).click()
    await nextTick()

    expect(chips(wrapper)).toHaveLength(0)
    expect(editable(wrapper).textContent).toContain('tomer@formy')
  })

  it('keeps a valid chip whole when it is clicked', async () => {
    const wrapper = mountInput()
    await type(wrapper, 'a@x.com')
    await press(wrapper, ' ')

    ;(chips(wrapper)[0] as HTMLElement).click()
    await nextTick()

    expect(addresses(wrapper)).toEqual(['a@x.com'])
  })

  it('refuses a second chip for an address already on the list', async () => {
    const wrapper = mountInput()
    await type(wrapper, 'a@x.com')
    await press(wrapper, ' ')
    await type(wrapper, 'A@X.com')
    await press(wrapper, ' ')

    expect(addresses(wrapper)).toEqual(['a@x.com'])
  })

  it('splits a pasted list into one chip per address', async () => {
    const wrapper = mountInput()
    editable(wrapper).append(document.createTextNode(''))
    caretAtEnd(wrapper)

    await wrapper.find('.mention-input').trigger('paste', {
      clipboardData: { getData: () => 'a@x.com, b@x.com; c@x.com' },
    })
    await nextTick()

    expect(addresses(wrapper)).toEqual(['a@x.com', 'b@x.com', 'c@x.com'])
  })

  it('pastes a fragment of an address as text so it can be completed', async () => {
    const wrapper = mountInput()
    await type(wrapper, 'tom')

    await wrapper.find('.mention-input').trigger('paste', {
      clipboardData: { getData: () => 'er@x.com' },
    })
    await nextTick()

    expect(chips(wrapper)).toHaveLength(0)
    expect(editable(wrapper).textContent).toBe('tomer@x.com')
  })

  it('leaves a linked field mention untouched', async () => {
    const wrapper = mountInput(`office@arbel.example<br>${mention('Customer email', 'customer_email')}`)
    await nextTick()

    expect(addresses(wrapper)).toEqual(['office@arbel.example'])
    expect(editable(wrapper).querySelectorAll('[mention]')).toHaveLength(1)
  })

  it('announces what changed, which an inline chip cannot do on its own', async () => {
    const wrapper = mountInput()
    await type(wrapper, 'a@x.com')
    await press(wrapper, ' ')
    await nextTick()

    const live = wrapper.find('[aria-live="polite"]')
    expect(live.exists()).toBe(true)
    expect(live.text()).toBe('forms.recipient_chips.added:a@x.com')
  })

  it('stays out of the way when chips are not asked for', async () => {
    const wrapper = mountInput('tomer@formy.co.il', { recipientChips: false })
    await nextTick()

    expect(chips(wrapper)).toHaveLength(0)
    expect(editable(wrapper).innerHTML).toBe('tomer@formy.co.il')
    expect(wrapper.find('[aria-live="polite"]').exists()).toBe(false)
  })
})

describe('MentionInput recipient chips — keeping focus where it is', () => {
  it('does not let a press on a chip pull focus out of the field', async () => {
    // Blur commits whatever is half-typed, which rebuilds the field's markup and
    // takes the button being pressed with it — the click then lands on nothing
    // and the chip refuses to be removed.
    const wrapper = mountInput()
    await type(wrapper, 'a@x.com')
    await press(wrapper, ' ')

    const chip = chips(wrapper)[0]
    const event = { target: chip.querySelector('[data-recipient-remove]'), preventDefault: vi.fn() }
    wrapper.vm.recipientChipHandlers.onMousedown(event)

    expect(event.preventDefault).toHaveBeenCalled()
  })

  it('leaves a press on ordinary text alone, so the caret still moves', async () => {
    const wrapper = mountInput()
    await type(wrapper, 'a@x.com')

    const event = { target: editable(wrapper), preventDefault: vi.fn() }
    wrapper.vm.recipientChipHandlers.onMousedown(event)

    expect(event.preventDefault).not.toHaveBeenCalled()
  })

  it('does not let the mention button steal focus mid-address', async () => {
    // Otherwise blur rewrites the field before the caret is saved, and the
    // mention is dropped in at the very start instead of where it was asked for.
    const wrapper = mountInput()
    const button = wrapper.findAll('button').find(b => b.attributes('aria-label'))

    expect(button).toBeTruthy()
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    button!.element.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
  })
})

describe('MentionInput recipient chips — where the caret goes', () => {
  /** What the next keystroke would produce, chips written as their address. */
  const typeAtCaret = (wrapper: ReturnType<typeof mountInput>, text: string) => {
    const range = window.getSelection()!.getRangeAt(0)

    expect(editable(wrapper).contains(range.startContainer)).toBe(true)
    range.insertNode(document.createTextNode(text))

    return Array.from(editable(wrapper).childNodes)
      .map(node =>
        node.nodeType === Node.ELEMENT_NODE
          ? `[${(node as HTMLElement).getAttribute('recipient-address')}]`
          : (node.textContent ?? '').trim()
      )
      .filter(part => part !== '')
      .join(' ')
  }

  it('parks the caret in the gap the removed chip left', async () => {
    // Without this the browser puts it at offset 0 whenever the field was not
    // already focused, so the next keystroke lands before every other chip.
    const wrapper = mountInput()
    for (const address of ['a@x.com', 'b@x.com', 'c@x.com']) {
      await type(wrapper, address)
      await press(wrapper, ' ')
    }

    expect(addresses(wrapper)).toEqual(['a@x.com', 'b@x.com', 'c@x.com'])

    const middle = chips(wrapper)[1]
    ;(middle.querySelector('[data-recipient-remove]') as HTMLElement).click()
    await nextTick()

    expect(addresses(wrapper)).toEqual(['a@x.com', 'c@x.com'])
    expect(typeAtCaret(wrapper, 'z@x.com')).toBe('[a@x.com] z@x.com [c@x.com]')
  })

  it('parks the caret at the start when the first chip goes', async () => {
    const wrapper = mountInput()
    for (const address of ['a@x.com', 'b@x.com']) {
      await type(wrapper, address)
      await press(wrapper, ' ')
    }

    ;(chips(wrapper)[0].querySelector('[data-recipient-remove]') as HTMLElement).click()
    await nextTick()

    expect(addresses(wrapper)).toEqual(['b@x.com'])
    expect(typeAtCaret(wrapper, 'z@x.com')).toBe('z@x.com [b@x.com]')
  })
})
