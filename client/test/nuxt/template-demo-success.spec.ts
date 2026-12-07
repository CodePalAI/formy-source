// @vitest-environment nuxt
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import TemplateDemoSuccess from '../../components/pages/templates/TemplateDemoSuccess.vue'

const forkTarget = { name: 'register', query: { template: 'work-log-form-template' } }

function mountComponent(locale: 'he' | 'en', extraProps: Record<string, unknown> = {}) {
  const i18n = createI18n({
    legacy: false,
    locale,
    fallbackLocale: 'en',
    messages: { he, en },
    missingWarn: false,
    fallbackWarn: false,
  })

  return mount(TemplateDemoSuccess, {
    props: {
      useTemplateTo: forkTarget,
      templateSlug: 'work-log-form-template',
      freeSubmissionLimit: 8,
      ...extraProps,
    },
    global: {
      plugins: [i18n],
      stubs: {
        UIcon: { template: '<span />' },
        // Expose the resolved `to` and `label` so we can assert the fork CTA.
        UButton: {
          props: ['to', 'label'],
          emits: ['click'],
          template:
            '<button class="ubtn" :data-to="JSON.stringify(to)" @click="$emit(\'click\')">{{ label }}<slot /></button>',
        },
        TrackClick: { template: '<span class="track"><slot /></span>' },
      },
    },
  })
}

describe('TemplateDemoSuccess', () => {
  it('makes clear the demo was not a real submission (he)', () => {
    const wrapper = mountComponent('he')
    const text = wrapper.text()

    expect(text).toContain('תצוגת הדגמה')
    expect(text).toContain('ראיתם בדיוק איך הטופס עובד')
    // The core reassurance: nothing was sent / saved.
    expect(text).toContain('כלום לא נשלח')
  })

  it('renders the fork CTA pointing at the create-from-template route', () => {
    const wrapper = mountComponent('he')

    const primary = wrapper
      .findAll('button.ubtn')
      .find((btn) => btn.text().includes('צרו את הטופס הזה'))

    expect(primary).toBeTruthy()
    expect(primary!.attributes('data-to')).toBe(JSON.stringify(forkTarget))
  })

  it('interpolates the free submission limit in the trust row', () => {
    // The meter is named "signed documents" everywhere, including here: calling
    // it "responses" implied unsigned responses were metered, which they are not.
    expect(mountComponent('he').text()).toContain('עד 8 מסמכים חתומים')
    expect(mountComponent('en').text()).toContain('Up to 8 signed documents')
  })

  it('names unlimited responses instead for a template with no signature question', () => {
    // Free meters only documents someone is asked to sign; showing the signed
    // allowance under a survey read as a cap on its responses.
    const he = mountComponent('he', { collectsSignatures: false }).text()
    expect(he).toContain('תגובות ללא הגבלה, גם במסלול החינמי')
    expect(he).not.toContain('מסמכים חתומים')
    expect(mountComponent('en', { collectsSignatures: false }).text()).toContain('Unlimited responses, on Free too')
  })

  it.each(['he', 'en'] as const)('omits generic signup benefits while retaining the allowance (%s)', (locale) => {
    const wrapper = mountComponent(locale)
    const benefits = wrapper.findAll('li')

    expect(benefits).toHaveLength(4)
    for (const benefit of benefits) {
      expect(benefit.text()).not.toMatch(/כרטיס אשראי|כל היכולות הבסיסיות בחינם|No credit card|All basic features for free/i)
    }
  })

  it('emits restart when the replay button is clicked', async () => {
    const wrapper = mountComponent('he')

    const restart = wrapper
      .findAll('button.ubtn')
      .find((btn) => btn.text().includes('מילוי ההדגמה מחדש'))

    expect(restart).toBeTruthy()
    await restart!.trigger('click')
    expect(wrapper.emitted('restart')).toBeTruthy()
  })

  it('renders localized English copy', () => {
    const text = mountComponent('en').text()
    expect(text).toContain('Demo preview')
    expect(text).toContain('nothing was sent')
    expect(text).toContain('Create this form')
  })
})
