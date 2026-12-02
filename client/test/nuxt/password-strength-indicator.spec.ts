import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import PasswordStrengthIndicator from '~/components/pages/auth/PasswordStrengthIndicator.vue'

;(globalThis as unknown as { useI18n: () => unknown }).useI18n = () => ({
  t: (key: string) => ({
    'auth.register.password_strength_levels.weak': 'Weak',
    'auth.register.password_strength_levels.good': 'Good',
    'auth.register.password_strength_levels.strong': 'Strong',
  })[key] ?? key,
})

function mountMeter(password: string) {
  return mount(PasswordStrengthIndicator, {
    props: { password },
    global: { stubs: { UIcon: true } },
  })
}

describe('PasswordStrengthIndicator', () => {
  it('treats a hyphen as a special character', () => {
    const wrapper = mountMeter('Abcd-1234')

    expect(wrapper.text()).toContain('Strong')
    expect(wrapper.text()).not.toContain('Good')
  })

  it('fills a segment per met rule but reads weak until the API would accept it', () => {
    const lettersOnly = mountMeter('abcdefgh')
    expect(lettersOnly.findAll('[data-filled]')).toHaveLength(2)
    expect(lettersOnly.find('[data-level]').attributes('data-level')).toBe('weak')
    expect(lettersOnly.text()).toContain('Weak')

    const accepted = mountMeter('abcd1234')
    expect(accepted.findAll('[data-filled]')).toHaveLength(3)
    expect(accepted.find('[data-level]').attributes('data-level')).toBe('good')
    expect(accepted.find('[role="progressbar"]').attributes('aria-valuenow')).toBe('75')
  })
})
