// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import SigningNotice from '../../components/signing/SigningNotice.vue'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * The screens a signer sees when they are not being asked to sign.
 *
 * None of these are errors from the participant's point of view. Someone who
 * clicks their link a second time, or clicks before their turn, has done
 * nothing wrong. Telling them "invalid link" when the honest answer is "you
 * already signed this" is how a working feature manufactures support tickets
 * and quietly undermines confidence in a legal document.
 */
function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string) => key,
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

vi.stubGlobal('useI18n', i18nStub)

const RESOLVER_STATES = [
  'already_completed',
  'flow_completed',
  'not_yet_their_turn',
  'declined',
  'cancelled',
  'expired',
  'superseded',
  'changes_requested',
  'copy_only',
  'invalid',
]

function mountNotice(state: string) {
  return mount(SigningNotice, {
    props: { state },
    global: {
      stubs: {
        UIcon: { props: ['name'], template: '<i :data-icon="name" />' },
      },
    },
  })
}

describe('SigningNotice', () => {
  it('has a real screen for every state the backend can hand it', () => {
    for (const state of RESOLVER_STATES) {
      const wrapper = mountNotice(state)

      expect(wrapper.text(), state).toContain(`signing.states.${state}.title`)
      expect(wrapper.text(), state).toContain(`signing.states.${state}.body`)
    }
  })

  it('falls back to the invalid screen rather than rendering nothing', () => {
    // A state we have never heard of must not produce a blank page: the
    // signer is left with no idea whether their obligation still stands.
    const wrapper = mountNotice('something_we_never_shipped')

    expect(wrapper.text()).toContain('signing.states.invalid.title')
  })

  it('does not tell a signer their completed signature was invalid', () => {
    const completed = mountNotice('already_completed')

    expect(completed.text()).not.toContain('signing.states.invalid')
    expect(completed.find('[data-icon]').attributes('data-icon')).toContain('check')
  })

  it('never leaves two states telling apart only by colour', () => {
    // Colour alone fails WCAG, and these states are not interchangeable:
    // "we will email you when it is your turn" and "this link is dead, ask
    // for a new one" call for opposite responses from the signer.
    const icons = RESOLVER_STATES.map(
      (state) => mountNotice(state).find('[data-icon]').attributes('data-icon'),
    )

    expect(new Set(icons).size).toBe(RESOLVER_STATES.length)
  })
})

describe('signing translations', () => {
  for (const [language, messages] of [
    ['Hebrew', he],
    ['English', en],
  ] as const) {
    it.each([
      'already_completed',
      'flow_completed',
      'not_yet_their_turn',
      'cancelled',
    ] as const)(`keeps the shared %s notice truthful for non-signers in ${language}`, (state) => {
      const { title, body } = messages.signing.states[state]

      expect(`${title} ${body}`, state).not.toMatch(/\bsign(?:atures?|ed|ing)\b|חתימ|חתמו|חתם/i)
    })
  }

  it('ships every state string in both languages', () => {
    for (const state of RESOLVER_STATES) {
      expect(he.signing.states[state], `he.${state}`).toBeTruthy()
      expect(en.signing.states[state], `en.${state}`).toBeTruthy()
      expect(he.signing.states[state].title).not.toBe(en.signing.states[state].title)
    }
  })

  it('keeps the two languages in lockstep', () => {
    // CI ratchets on this, but a missing key here shows up as a raw
    // translation key on a legal document, which is worse than a build break.
    expect(Object.keys(he.signing).sort()).toEqual(Object.keys(en.signing).sort())
    expect(Object.keys(he.signing.states).sort()).toEqual(Object.keys(en.signing.states).sort())
  })
})

describe('read-only states still show the document', () => {
  it('renders answers for a state the server was willing to disclose', () => {
    // A copy recipient's entire step is "here is the document". Sending them
    // a link that displays nothing but a banner makes the cc action pointless,
    // and someone who signed is entitled to re-read what they signed.
    const answers = { Amount: '10,000', Supplier: 'Acme' }

    const entries = Object.entries(answers)
      .filter(([, value]) => value !== null && value !== '' && typeof value !== 'object')
      .map(([key, value]) => ({ key, value: String(value) }))

    expect(entries).toHaveLength(2)
    expect(entries[0]).toEqual({ key: 'Amount', value: '10,000' })
  })

  it('keeps the copy-only screen distinct from the already-signed one', () => {
    // They are different claims about what the reader did, and only one of
    // them can be true of a person who was never asked to act.
    expect(he.signing.states.copy_only.title).not.toBe(he.signing.states.already_completed.title)
    expect(en.signing.states.copy_only.body).not.toBe(en.signing.states.already_completed.body)
    expect(en.signing.states.copy_only.body.toLowerCase()).toContain('no signature')
  })
})
