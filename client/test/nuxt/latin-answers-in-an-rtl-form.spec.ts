// @vitest-environment nuxt
/**
 * Fields whose answer is Latin text, inside a Hebrew form.
 *
 * Measured on a running form at 360px, by reading the on-screen x position of
 * every character rather than trusting the string:
 *
 *   typed  +972-50-1234567    displayed  972-50-1234567+
 *   typed  omer@gmail.com.    displayed  .omer@gmail.com
 *   typed  www.formy.co.il.   displayed  .www.formy.co.il
 *
 * The value is stored correctly; it is only wrong on screen. The bidi
 * algorithm gives a neutral character — the leading `+`, the trailing `.` —
 * the direction of the surrounding paragraph, so in an RTL form it moves to
 * the far end. A respondent types their own phone number into a contract and
 * watches it come out mangled, which reads as the form being broken.
 *
 * `dir="ltr"` pins the run. jsdom performs no bidi layout, so the reordering
 * itself cannot be reproduced here; what is asserted instead is the whole
 * chain that prevents it — the renderer choosing the attribute, and the input
 * actually carrying it. Both halves have to hold, and neither is visible from
 * the other file.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { translateHe } from '../support/i18n'

const i18nStub = () => ({ t: translateHe, locale: ref('he'), locales: ref(['he']) })
vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

beforeEach(() => {
  setActivePinia(createPinia())
  Element.prototype.scrollIntoView = vi.fn()
})

const rendererSource = readFileSync(
  resolve(__dirname, '../../components/open/forms/BlockRenderer.vue'),
  'utf8'
)

/** The body of one `else if (field.type === …)` arm, so a claim about the email
 *  branch cannot be satisfied by a line in the phone branch. */
const branch = (head: string) => {
  const start = rendererSource.indexOf(head)
  if (start === -1) return ''
  const next = rendererSource.indexOf('\n  } else if', start + head.length)
  return rendererSource.slice(start, next === -1 ? rendererSource.length : next)
}

const latinBranch = branch("} else if (field.type === 'email' || field.type === 'url')")
const simplePhoneBranch = branch("} else if (field.type === 'phone_number' && field.use_simple_text_input)")

describe('the renderer pins direction on fields that hold Latin text', () => {
  it('has a branch for email and url at all', () => {
    // There was none: both fell through to a bare text input that inherited
    // the form's RTL, with no keyboard hint and no autofill.
    expect(latinBranch).not.toBe('')
  })

  it.each([
    ['an address', latinBranch],
    ['a plain-text phone number', simplePhoneBranch],
  ])('sets dir=ltr on %s', (_label, source) => {
    expect(source).toMatch(/inputProperties\.dir = 'ltr'/)
  })

  it('asks for the keyboard that has an @ on it', () => {
    expect(latinBranch).toMatch(/nativeType = 'email'/)
    expect(latinBranch).toMatch(/inputmode = 'email'/)
    expect(latinBranch).toMatch(/inputmode = 'url'/)
  })

  it('does not set type=url, which would reject an address without a scheme', () => {
    // `formy.co.il` is what someone types. `type="url"` marks it invalid.
    expect(latinBranch).not.toMatch(/nativeType = 'url'/)
  })

  it('stops the phone keyboard capitalising the first letter of an address', () => {
    expect(latinBranch).toMatch(/autocapitalize = 'none'/)
    expect(latinBranch).toMatch(/spellcheck = false/)
  })
})

describe('autofill', () => {
  // WCAG 2.1 AA 1.3.5 asks for these, but the reason to care is plainer than
  // that: a non-technical respondent on a phone should not have to type their
  // own email address into a contract by hand.
  it.each([
    ['email', latinBranch, "autocomplete = 'email'"],
    ['url', latinBranch, "autocomplete = 'url'"],
    ['phone', simplePhoneBranch, "autocomplete = 'tel'"],
  ])('declares the purpose of a %s field', (_label, source, expected) => {
    expect(source).toContain(expected)
  })

  it('declares it on the country-code phone input too', () => {
    const phoneInput = readFileSync(
      resolve(__dirname, '../../components/forms/heavy/PhoneInput.vue'),
      'utf8'
    )
    // `tel-national`, not `tel`: the country code is a separate control, so
    // the box only ever holds the national part.
    expect(phoneInput).toMatch(/autocomplete="tel-national"/)
    expect(phoneInput).toMatch(/inputmode="tel"/)
  })
})

describe('the attributes reach the element', () => {
  // The half the source assertions cannot see. `TextInput` resolves `dir`
  // through a computed that falls back to the app direction, and binds
  // `spellcheck`/`autocapitalize` separately -- any of which could silently
  // drop what the renderer chose.
  const mountText = async (props: Record<string, unknown>) => {
    const mod = await import('../../components/forms/core/TextInput.vue')
    return mount(mod.default as never, {
      props: { name: 'f', label: 'דוא״ל', modelValue: null, ...props },
      global: { stubs: { Icon: true, UButton: true, UTooltip: true } },
    })
  }

  it('renders dir=ltr when the renderer asks for it', async () => {
    const el = (await mountText({ dir: 'ltr' })).find('input')
    expect(el.attributes('dir')).toBe('ltr')
  })

  it('still follows the form direction when it does not', async () => {
    const el = (await mountText({})).find('input')
    expect(el.attributes('dir')).not.toBe('ltr')
  })

  it('carries the keyboard and autofill hints through', async () => {
    const el = (await mountText({
      nativeType: 'email',
      inputmode: 'email',
      autocomplete: 'email',
      autocapitalize: 'none',
      spellcheck: false,
    })).find('input')

    expect(el.attributes('type')).toBe('email')
    expect(el.attributes('inputmode')).toBe('email')
    expect(el.attributes('autocomplete')).toBe('email')
    expect(el.attributes('autocapitalize')).toBe('none')
    expect(el.attributes('spellcheck')).toBe('false')
  })
})
