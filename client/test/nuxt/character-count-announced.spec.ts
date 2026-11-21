import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ref } from 'vue'
import TextInput from '~/components/forms/core/TextInput.vue'
import TextAreaInput from '~/components/forms/core/TextAreaInput.vue'
import InputWrapper from '~/components/forms/core/components/InputWrapper.vue'
import InputHelp from '~/components/forms/core/components/InputHelp.vue'
import InputLabel from '~/components/forms/core/components/InputLabel.vue'
import CharacterCount from '~/components/forms/core/components/CharacterCount.vue'
import HasError from '~/components/forms/core/validation/HasError.vue'

/**
 * The character counter under a length-limited field, on the public form.
 *
 * This is the surface every respondent touches, and it carried three separate
 * faults, none of them reported:
 *
 *  1. The counter rendered "47/200" and nothing else. Announced on its own that
 *     is "47 slash 200" — two numbers with no subject.
 *  2. `aria-describedby` was decided by `hasHelp` alone. The counter lives
 *     inside the help element, so on a field with a limit but no help text the
 *     element existed, held the counter, and was referenced by nothing.
 *  3. A masked field pointed `aria-describedby` at `{name}-mask-help`, an id
 *     that appears nowhere else in the codebase. That is worse than omitting
 *     the attribute: the input claims a description, the description is not
 *     there, and the help id that *does* exist is ignored.
 *
 * The assertions below resolve the reference rather than trusting it — they
 * look up the element the input names and read what is inside it. An
 * `aria-describedby` test that only checks the attribute is present is the test
 * that would have passed against fault 3 for as long as it shipped.
 */

const mountGlobals = {
  components: {
    InputWrapper,
    InputHelp,
    InputLabel,
    HasError,
    CharacterCount,
  },
  mocks: {
    $t: (key: string, params?: Record<string, unknown>) => {
      if (key === 'forms.character_count') {
        return `${params?.used} מתוך ${params?.limit} תווים`
      }
      return key
    },
  },
  stubs: {
    VTransition: { template: '<div><slot /></div>' },
    BlockMediaLayout: true,
    Icon: true,
    UIcon: true,
  },
}

function createForm(field: string) {
  return {
    [field]: '',
    errors: {
      has: vi.fn(() => false),
      any: vi.fn(() => false),
      all: vi.fn(() => ({})),
      get: vi.fn(() => null),
      clear: vi.fn(),
    },
  }
}

function read(relative: string) {
  return readFileSync(resolve(process.cwd(), relative), 'utf8')
}

const COUNTER_HOSTS = [
  'components/forms/core/TextInput.vue',
  'components/forms/core/TextAreaInput.vue',
  'components/forms/heavy/MaskInput.vue',
  'components/forms/heavy/RichTextAreaInput.client.vue',
]

describe('character counter is announced, not just drawn', () => {
  beforeEach(() => {
    vi.stubGlobal('useI18n', () => ({ locale: ref('he'), t: (key: string) => key }))
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { defaultDirection: 'rtl' } }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('hides the bare ratio from assistive technology and says it in words', () => {
    const wrapper = mount(TextInput, {
      props: {
        name: 'nickname',
        form: createForm('nickname'),
        label: 'כינוי',
        maxCharLimit: 200,
        showCharLimit: true,
      },
      global: mountGlobals,
    })

    const counter = wrapper.getComponent(CharacterCount)
    const figure = counter.get('[aria-hidden="true"]')
    expect(figure.text()).toBe('0/200')

    // The sentence, not the ratio, is what a screen reader gets.
    expect(counter.get('.sr-only').text()).toBe('0 מתוך 200 תווים')
  })

  it('points a limited field at its counter even when it has no help text', () => {
    const wrapper = mount(TextInput, {
      props: {
        name: 'nickname',
        form: createForm('nickname'),
        label: 'כינוי',
        maxCharLimit: 200,
        showCharLimit: true,
      },
      global: mountGlobals,
    })

    const describedBy = wrapper.get('input').attributes('aria-describedby')
    expect(describedBy).toBeTruthy()

    // Resolve the reference rather than trusting that it exists.
    const described = wrapper.get(`#${describedBy}`)
    expect(described.text()).toContain('מתוך 200 תווים')
  })

  it('keeps the help text in the same description when both are present', () => {
    const wrapper = mount(TextInput, {
      props: {
        name: 'nickname',
        form: createForm('nickname'),
        label: 'כינוי',
        help: 'שם קצר שיוצג לאחרים.',
        maxCharLimit: 200,
        showCharLimit: true,
      },
      global: mountGlobals,
    })

    const describedBy = wrapper.get('input').attributes('aria-describedby')
    const described = wrapper.get(`#${describedBy}`)
    expect(described.text()).toContain('שם קצר שיוצג לאחרים.')
    expect(described.text()).toContain('מתוך 200 תווים')
  })

  it('leaves a field with neither help nor a limit undescribed', () => {
    const wrapper = mount(TextInput, {
      props: { name: 'nickname', form: createForm('nickname'), label: 'כינוי' },
      global: mountGlobals,
    })

    // Nothing to describe, so no dangling promise of a description.
    expect(wrapper.get('input').attributes('aria-describedby')).toBeUndefined()
  })

  it('describes a long-text field, which had no description at all', () => {
    const wrapper = mount(TextAreaInput, {
      props: {
        name: 'about',
        form: createForm('about'),
        label: 'קצת עליך',
        help: 'עד 500 תווים.',
        maxCharLimit: 500,
        showCharLimit: true,
      },
      global: mountGlobals,
    })

    const describedBy = wrapper.get('textarea').attributes('aria-describedby')
    expect(describedBy).toBeTruthy()

    const described = wrapper.get(`#${describedBy}`)
    expect(described.text()).toContain('עד 500 תווים.')
    expect(described.text()).toContain('מתוך 500 תווים')
  })

  it('never points a masked field at an id nothing renders', () => {
    const source = read('components/forms/heavy/MaskInput.vue')

    // The id it used to name existed in exactly one place: this attribute.
    expect(source).not.toContain('mask-help')
    expect(source).toContain(':aria-describedby="ariaDescribedBy"')

    // `ariaDescribedBy` only resolves to a real id if it is actually pulled out
    // of the composable, which is the half of the fix that is easy to drop.
    // Match the destructured block rather than a fixed line position, so that
    // adding a sibling binding (`ariaInvalid`, say) does not fail this test for
    // a reason that has nothing to do with what it is guarding.
    const destructured = source.match(/const \{([^}]*)\} = useFormInput/)
    expect(destructured?.[1]).toContain('ariaDescribedBy')
  })

  it('keeps every limited field on the shared counter', () => {
    for (const path of COUNTER_HOSTS) {
      const source = read(path)
      expect(source, path).toContain('<CharacterCount')

      // A fifth hand-rolled copy is how the accessible name gets lost again.
      expect(source, path).not.toContain('{{ charCount }}/{{ maxCharLimit }}')
    }
  })

  it('counts the counter, not just help text, when deciding to describe', () => {
    const source = read('components/forms/useFormInput.js')
    expect(source).toContain('hasCharCounter')
    expect(source).toContain('if (hasHelp.value || hasCharCounter.value)')
  })

  it('offers the same numbers to eyes and to ears', () => {
    const source = read('components/forms/core/components/CharacterCount.vue')

    // "47 of 200" spoken against "47/200" drawn. Two framings of one limit —
    // e.g. saying how many are left — is how a support call starts.
    expect(source).toContain('{{ used }}/{{ limit }}')
    expect(source).toContain("$t('forms.character_count', { used, limit })")
  })
})
