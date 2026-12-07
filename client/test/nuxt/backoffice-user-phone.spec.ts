// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'
import { translateHe as translate } from '../support/i18n'

enableAutoUnmount(afterEach)

/**
 * The phone shown next to a user's identity on every admin surface: the
 * national form on screen, the E.164 form on the clipboard and in the links,
 * and a calm empty state for accounts that never gave a number.
 */
const calls = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
mockNuxtImport('useAlert', () => () => calls)

const BackofficeUserPhone = (await import('~/components/backoffice/BackofficeUserPhone.vue')).default

const global = {
  stubs: {
    UButton: {
      props: ['ariaLabel', 'to'],
      emits: ['click'],
      template: '<a v-if="to" :href="to" :aria-label="ariaLabel"><slot /></a><button v-else :aria-label="ariaLabel" @click="$emit(\'click\', $event)"><slot /></button>',
    },
  },
}

const user = { id: 7, phone: '+972522345678', phone_display: '052-234-5678' }

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
  calls.success.mockReset()
  calls.error.mockReset()
})
afterEach(() => vi.unstubAllGlobals())

describe('BackofficeUserPhone', () => {
  it('shows the display form and dials and WhatsApps the E.164 number', () => {
    const wrapper = mount(BackofficeUserPhone, { props: { user }, global })
    const text = wrapper.get('[data-testid="backoffice-user-phone-text"]')

    expect(text.text()).toBe('052-234-5678')
    expect(text.attributes('href')).toBe('tel:+972522345678')
    expect(text.attributes('dir')).toBe('ltr')
    expect(wrapper.get('[data-testid="backoffice-user-phone-whatsapp"]').attributes('href')).toBe('https://wa.me/972522345678')
  })

  it('copies the E.164 number in one click', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const wrapper = mount(BackofficeUserPhone, { props: { user }, global })

    await wrapper.get('[data-testid="backoffice-user-phone-copy"]').trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalledWith('+972522345678')
    expect(calls.success).toHaveBeenCalledWith(translate('admin.backoffice.phone.copied'))
  })

  it('renders text only when plain, for rows that are buttons themselves', () => {
    const wrapper = mount(BackofficeUserPhone, { props: { user, plain: true }, global })

    expect(wrapper.get('[data-testid="backoffice-user-phone-text"]').element.tagName).toBe('SPAN')
    expect(wrapper.find('a').exists()).toBe(false)
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('handles an account without a number gracefully', () => {
    const none = { id: 8, phone: null, phone_display: null }

    expect(mount(BackofficeUserPhone, { props: { user: none }, global }).text()).toBe('')

    const dash = mount(BackofficeUserPhone, { props: { user: none, empty: 'dash' }, global })
    expect(dash.text()).toContain('—')
    expect(dash.text()).toContain(translate('admin.backoffice.phone.none'))
    expect(dash.text()).not.toContain('null')

    const label = mount(BackofficeUserPhone, { props: { user: none, empty: 'label' }, global })
    expect(label.text()).toBe(translate('admin.backoffice.phone.none'))
  })
})
