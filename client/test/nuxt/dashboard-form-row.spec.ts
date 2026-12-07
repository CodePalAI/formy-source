// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { ref } from 'vue'
import FormRow from '~/components/dashboard/mvp/FormRow.vue'

enableAutoUnmount(afterEach)

const toast = { add: vi.fn() }
const global = {
  stubs: { UIcon: true, USwitch: true, NuxtLink: { template: '<a><slot /></a>' } },
}
const form = {
  id: 9, title: 'טופס הרשמה', slug: 'signup', visibility: 'public',
  share_url: 'https://example.test/forms/signup', submissions_count: 0, created_at: '2026-10-01T10:00:00Z',
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('useToast', () => toast)
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: ref('he') }))
})

afterEach(() => vi.unstubAllGlobals())

describe('dashboard form row', () => {
  it('offers publishing in place of copying the link on a draft', async () => {
    const wrapper = mount(FormRow, { props: { form: { ...form, visibility: 'draft' } }, global })
    expect(wrapper.find('[data-testid="form-row-share"]').exists()).toBe(false)
    const publish = wrapper.get('[data-testid="form-row-publish"]')
    expect(publish.attributes('aria-label')).toBe('dashboard.form_card.publish_label')

    await publish.trigger('click')
    expect(wrapper.emitted('toggle-publish')).toEqual([[{ id: 9, visibility: 'public' }]])
    expect(toast.add).not.toHaveBeenCalled()
  })

  it('does not ask twice while the publish is running', () => {
    const wrapper = mount(FormRow, { props: { form: { ...form, visibility: 'draft' }, togglingPublish: true }, global })
    expect(wrapper.get('[data-testid="form-row-publish"]').attributes('disabled')).toBeDefined()
  })

  it('keeps the copy button on a published form', () => {
    const wrapper = mount(FormRow, { props: { form }, global })
    expect(wrapper.find('[data-testid="form-row-publish"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="form-row-share"]').attributes('aria-label')).toBe('dashboard.form_card.menu.share')
  })
})
