// @vitest-environment nuxt
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import FormUnavailable from '~/components/pages/FormUnavailable.vue'

/**
 * The screen a visitor lands on when the form could not be fetched for a reason
 * a retry might fix. It is the last thing standing between someone who was sent
 * a form on WhatsApp and giving up on it, so the bar is: say what happened in
 * plain Hebrew, offer exactly one thing to do, and be usable on a phone.
 */
const stubs = {
  Icon: { props: ['name'], template: '<span :data-icon="name" />' },
  Loader: { template: '<span data-testid="loader" />' },
}

function mountUnavailable(props = {}) {
  return mount(FormUnavailable, { props, global: { stubs } })
}

describe('FormUnavailable', () => {
  it('can describe a temporary template-catalog failure without claiming the content is gone', () => {
    const wrapper = mountUnavailable({
      title: 'התבניות לא נטענו',
      description: 'מאגר התבניות אינו זמין כרגע.',
    })
    expect(wrapper.get('h1').text()).toBe('התבניות לא נטענו')
    expect(wrapper.text()).toContain('מאגר התבניות אינו זמין כרגע.')
    expect(wrapper.findAll('h1')).toHaveLength(1)
  })

  it('reads right to left in Hebrew, whatever the surrounding app is set to', () => {
    const wrapper = mountUnavailable()
    const root = wrapper.get('div')

    expect(root.attributes('dir')).toBe('rtl')
    expect(root.attributes('lang')).toBe('he')
  })

  it('speaks the language of words a page passes in, and says it to a screen reader', () => {
    const wrapper = mountUnavailable({
      title: 'Formy is being updated',
      description: 'This takes a few minutes.',
      retryLabel: 'Try again',
      retryingLabel: 'Trying again…',
      lang: 'en',
      dir: 'ltr',
    })
    const root = wrapper.get('div')

    expect(root.attributes('lang')).toBe('en')
    expect(root.attributes('dir')).toBe('ltr')
    expect(wrapper.get('h1').text()).toBe('Formy is being updated')
    expect(wrapper.get('button').text()).toBe('Try again')
  })

  it('does not tell the visitor the form is gone', () => {
    const text = mountUnavailable().text()

    expect(text).not.toContain('לא נמצא')
    expect(text).not.toContain('נמחק')
    expect(text).toContain('רגע, הטופס לא נטען')
  })

  it('explains the failure without a status code, a stack trace or English', () => {
    const text = mountUnavailable().text()

    expect(text).toContain('זה כנראה זמני')
    expect(text).not.toMatch(/[A-Za-z]{4,}/)
    expect(text).not.toMatch(/\b(4\d\d|5\d\d)\b/)
  })

  it('offers exactly one action', () => {
    const wrapper = mountUnavailable()

    const buttons = wrapper.findAll('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0].text()).toContain('נסו שוב')
    expect(buttons[0].attributes('type')).toBe('button')
  })

  it('asks to retry when that button is pressed', async () => {
    const wrapper = mountUnavailable()

    await wrapper.get('button').trigger('click')

    expect(wrapper.emitted('retry')).toHaveLength(1)
  })

  it('locks the button while a retry is in flight so nobody stacks requests', async () => {
    const wrapper = mountUnavailable({ retrying: true })
    const button = wrapper.get('button')

    expect(button.attributes('disabled')).toBeDefined()
    expect(button.attributes('aria-busy')).toBe('true')
    expect(button.text()).toContain('מנסים שוב')
    expect(wrapper.find('[data-testid="loader"]').exists()).toBe(true)

    await button.trigger('click')
    expect(wrapper.emitted('retry')).toBeUndefined()
  })

  it('reports itself as busy only while it is', () => {
    expect(mountUnavailable().get('button').attributes('aria-busy')).toBe('false')
  })

  it('is announced to a screen reader without stealing focus', () => {
    const section = mountUnavailable().get('section')

    expect(section.attributes('role')).toBe('status')
    expect(section.attributes('aria-live')).toBe('polite')
  })

  it('hides the decorative icon from assistive tech', () => {
    expect(mountUnavailable().get('[data-icon]').attributes('aria-hidden')).toBe('true')
  })

  it('keeps the button a real tap target and full width on a phone', () => {
    const classes = mountUnavailable().get('button').classes()

    expect(classes).toContain('min-h-[44px]')
    expect(classes).toContain('w-full')
    expect(classes).toContain('sm:w-auto')
  })

  it('keeps a visible focus ring for keyboard users', () => {
    const classes = mountUnavailable().get('button').classes().join(' ')

    expect(classes).toContain('focus-visible:outline-2')
  })

  it('stays quiet about connections until repeated attempts have failed', () => {
    expect(mountUnavailable().text()).not.toContain('חיבור האינטרנט')
  })

  it('offers something else to try once clicking again has stopped helping', () => {
    const text = mountUnavailable({ showPersistentHelp: true }).text()

    expect(text).toContain('אם זה ממשיך')
    expect(text).toContain('חיבור האינטרנט')
  })
})
