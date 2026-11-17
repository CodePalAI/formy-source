// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import SigningRespondentNotice from '../../components/signing/SigningRespondentNotice.vue'

/**
 * What the respondent is told before they press send.
 *
 * Somebody filling in a form believes they are finished at that moment. If
 * the document then quietly goes to two managers, the first they hear of it
 * is a week later when nothing has happened — "I thought I was done" is
 * exactly where the support tickets come from.
 */
function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key,
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

vi.stubGlobal('useI18n', i18nStub)

const mountNotice = (form: unknown) =>
  mount(SigningRespondentNotice, {
    props: { form },
    global: {
      stubs: { UIcon: { props: ['name'], template: '<i />' } },
      mocks: {
        $t: (key: string, params?: Record<string, unknown>) =>
          params ? `${key}:${JSON.stringify(params)}` : key,
      },
    },
  })

describe('SigningRespondentNotice', () => {
  it('names the roles the form will travel through', () => {
    const wrapper = mountNotice({
      signing_flow_enabled: true,
      signing_flow_steps: [
        { routing_order: 1, action: 'approve', label: 'Line manager' },
        { routing_order: 2, action: 'sign', label: 'Director' },
      ],
    })

    expect(wrapper.text()).toContain('Line manager → Director')
  })

  it('says nothing on an ordinary form', () => {
    const wrapper = mountNotice({ signing_flow_enabled: false, signing_flow_steps: [] })

    expect(wrapper.text()).toBe('')
  })

  it('still sets the expectation when the steps were never named', () => {
    const wrapper = mountNotice({
      signing_flow_enabled: true,
      signing_flow_steps: [
        { routing_order: 1, action: 'approve', label: null },
        { routing_order: 2, action: 'approve', label: '' },
      ],
    })

    // Better to say "two more people" than to stay silent and let them
    // believe they are finished.
    expect(wrapper.text()).toContain('signing.respondent_notice.generic')
    expect(wrapper.text()).toContain('"count":2')
  })

  it('does not count copy-only recipients as approvers', () => {
    const wrapper = mountNotice({
      signing_flow_enabled: true,
      signing_flow_steps: [
        { routing_order: 1, action: 'approve', label: 'Line manager' },
        { routing_order: 2, action: 'cc', label: 'Archive' },
      ],
    })

    // A cc recipient is never asked for anything, so promising the respondent
    // that "Archive" will approve their form would be a lie.
    expect(wrapper.text()).not.toContain('Archive')
  })

  it('survives a form payload that has no flow keys at all', () => {
    expect(() => mountNotice({})).not.toThrow()
    expect(() => mountNotice(null)).not.toThrow()
  })
})
