// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'
import { translateHe as translate } from '../support/i18n'

enableAutoUnmount(afterEach)

/**
 * The rule drawer on /admin/whatsapp. The topic is the sentence Meta fills
 * into `{{2}}`, so the drawer must say plainly when it cannot be sent, and
 * must never mark a sendable one as invalid.
 */
mockNuxtImport('useAppDirection', () => () => ({ isRtl: ref(true) }))

const WelcomeRuleDrawer = (await import('~/components/backoffice/whatsapp/WelcomeRuleDrawer.vue')).default

const defaultRule = {
  id: 1,
  intent: 'default',
  template_slug: null,
  topic: 'יוצרים טופס עם AI ומשנים אותו בשיחה',
  video_url: '/video/how-to/create-form-with-ai-portrait.42da57f3.mp4',
  poster_url: '/video/how-to/create-form-with-ai-portrait.42da57f3.jpg',
  continue_path: 'forms/create',
  enabled: true,
  is_default: true,
}

// UFormField keeps Nuxt UI's `error: [Boolean, String]` prop, so an empty
// string is cast to `true` here exactly as it is in the real field.
const global = {
  stubs: {
    USlideover: {
      props: ['open'],
      template: '<div v-if="open"><slot name="body" /><slot name="footer" /></div>',
    },
    UFormField: {
      props: { label: String, error: { type: [Boolean, String], default: undefined } },
      template: `<div class="field" :data-invalid="error ? 'true' : null"><label>{{ label }}</label><slot />
        <p v-if="typeof error === 'string' && error" class="field-error">{{ error }}</p></div>`,
    },
    UInput: {
      props: ['modelValue'],
      emits: ['update:modelValue'],
      template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
    },
    USelect: { props: ['modelValue'], template: '<select />' },
    USwitch: { props: ['modelValue'], template: '<input type="checkbox" :checked="modelValue">' },
    UButton: {
      props: ['loading', 'disabled'],
      template: '<button :disabled="disabled || loading"><slot /></button>',
    },
    UIcon: true,
  },
}
const mountDrawer = (rule: Record<string, unknown> | null = defaultRule) =>
  mount(WelcomeRuleDrawer, { props: { open: true, rule }, global })
const topic = (wrapper: ReturnType<typeof mount>) => wrapper.get('input[data-testid="whatsapp-rule-topic"]')
const topicInvalid = (wrapper: ReturnType<typeof mount>) =>
  topic(wrapper).element.closest('.field')?.getAttribute('data-invalid') === 'true'

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
})
afterEach(() => vi.unstubAllGlobals())

describe('welcome rule drawer', () => {
  it('does not mark a sendable topic as invalid', () => {
    const wrapper = mountDrawer()

    expect(topicInvalid(wrapper)).toBe(false)
  })

  it('says why a topic Meta would reject cannot be sent and holds the save', async () => {
    const wrapper = mountDrawer()

    await topic(wrapper).setValue('בונים טופס    ומשתפים אותו')

    expect(wrapper.text()).toContain('בלי רצף של ארבעה רווחים או יותר.')
    expect(topicInvalid(wrapper)).toBe(true)
    expect(wrapper.get('[data-testid="whatsapp-rule-save"]').attributes('disabled')).toBeDefined()
  })

  it('asks for a sentence when saving a new rule without one', async () => {
    const wrapper = mountDrawer(null)

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('צריך משפט שמתאר את הסרטון.')
    expect(wrapper.emitted('save')).toBeUndefined()
  })

  it('saves the default rule without an intent or template', async () => {
    const wrapper = mountDrawer()

    await topic(wrapper).setValue('  בונים טופס ומשתפים אותו  ')
    await wrapper.get('form').trigger('submit')

    expect(wrapper.emitted('save')?.[0]?.[0]).toEqual({
      topic: 'בונים טופס ומשתפים אותו',
      video_url: defaultRule.video_url,
      poster_url: defaultRule.poster_url,
      continue_path: 'forms/create',
      enabled: true,
    })
  })
})
