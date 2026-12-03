/**
 * The submit button on every public form, and the one control a respondent is
 * guaranteed to press. It had no tests at all.
 *
 * While a submission is in flight the button is disabled and shows a spinner,
 * which is a complete answer for someone who can see it and no answer at all
 * for someone who cannot: the button simply became unavailable. `aria-busy` is
 * the marker for that, and the rest of this codebase already uses it — the
 * bulk-send screens set it on five components. The one button a signer presses
 * to commit to a contract was the one that did not.
 */
import { describe, expect, it } from 'vitest'
import { mount, renderToString } from '@vue/test-utils'
import { nextTick } from 'vue'
import OpenFormButton from '../../components/open/forms/OpenFormButton.vue'

const UButton = {
  inheritAttrs: true,
  props: ['type', 'disabled', 'loading', 'size', 'icon', 'color'],
  template: '<button :type="type" :disabled="disabled"><slot /></button>',
}

const options = (props: Record<string, unknown> = {}) => ({
  props: { form: { color: '#3B82F6', size: 'md' }, ...props },
  slots: { default: 'שליחה' },
  global: { stubs: { UButton } },
})

// The button is disabled until it is mounted (see "before the page has
// hydrated" below), and mounting re-renders it on the next tick.
async function mountButton(props: Record<string, unknown> = {}) {
  const wrapper = mount(OpenFormButton, options(props))
  await nextTick()
  return wrapper
}

describe('the submit button on a public form', () => {
  it('says nothing about being busy when it is idle', async () => {
    expect((await mountButton()).find('button').attributes('aria-busy')).toBeUndefined()
  })

  it('announces that the submission is under way', async () => {
    expect((await mountButton({ loading: true })).find('button').attributes('aria-busy')).toBe('true')
  })

  it('cannot be pressed twice while a submission is in flight', async () => {
    // A second submission on a signing form is a second contract.
    expect((await mountButton({ loading: true })).find('button').attributes('disabled')).toBeDefined()
  })

  it('submits the form by default rather than acting as a bare button', async () => {
    expect((await mountButton()).find('button').attributes('type')).toBe('submit')
  })

  it('keeps its label visible while loading, so the spinner is not the only content', async () => {
    expect((await mountButton({ loading: true })).text()).toContain('שליחה')
  })

  /**
   * Nuxt UI sizes buttons on its own scale and the fields use this project's,
   * so nothing kept the two in step: a default form rendered a 34px button in
   * 13px text under 40px fields in 15px. The control that submits the form was
   * the smallest thing on the page, and on a phone it sat under the 44px both
   * Apple and Android ask of a primary action.
   */
  it.each(['sm', 'md', 'lg'])('stays big enough to hit on a phone at size %s', async (size) => {
    const classes = (await mountButton({ form: { color: '#3B82F6', size } })).find('button').classes()

    expect(classes).toContain('min-h-11')
  })

  it('does not read smaller than the fields above it', async () => {
    expect((await mountButton()).find('button').classes()).toContain('text-[15px]')
  })
})

/**
 * A public form is server-rendered, and until Vue hydrates the page this button
 * reaches no handler. A press on it, or Enter in a field, submitted the bare
 * HTML form instead and reloaded the page with the answers in its URL. So it
 * renders disabled and busy until it is mounted. The browser proof is
 * test/e2e/public-form-prehydration-submit.spec.ts.
 */
describe('the submit button before the page has hydrated', () => {
  it('reaches the browser disabled and busy', async () => {
    const html = await renderToString(OpenFormButton, options())

    expect(html).toMatch(/<button[^>]*\sdisabled/)
    expect(html).toContain('aria-busy="true"')
  })

  it('renders the same on its first client render, so hydration does not mismatch', () => {
    const button = mount(OpenFormButton, options()).find('button')

    expect(button.attributes('disabled')).toBeDefined()
    expect(button.attributes('aria-busy')).toBe('true')
  })

  it('becomes pressable as soon as it is mounted', async () => {
    const button = (await mountButton()).find('button')

    expect(button.attributes('disabled')).toBeUndefined()
    expect(button.attributes('aria-busy')).toBeUndefined()
  })

  it('stays disabled, without claiming to be busy, when its caller disables it', async () => {
    const button = (await mountButton({ disabled: true })).find('button')

    expect(button.attributes('disabled')).toBeDefined()
    expect(button.attributes('aria-busy')).toBeUndefined()
  })
})
