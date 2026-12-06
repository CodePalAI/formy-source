// @vitest-environment nuxt
/**
 * What a respondent meets after pressing submit.
 *
 * On screen it is obvious: the form is replaced by a confirmation. To a screen
 * reader it was silent. The submit button — where focus was — is removed from
 * the document, so focus falls back to <body>, and nothing announces that the
 * submission went through. On a form that stands in for a signature, that
 * leaves someone genuinely unsure whether they have signed.
 *
 * The confirmation also cannot be left to `submitted_text`, because a form
 * author may leave it empty, in which case the old success page had nothing to
 * announce even if something had been listening.
 */
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import FormSuccessPage from '../../components/open/forms/FormSuccessPage.vue'
import { translateHe } from '../support/i18n'

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => translateHe(key) }),
}))

const mountSuccessPage = (form: Record<string, unknown> = {}) =>
  mount(FormSuccessPage, {
    props: { form },
    attachTo: document.body,
    global: {
      stubs: {
        TextBlock: { template: '<div />' },
        UIcon: { template: '<i />' },
        UButton: { template: '<button><slot /></button>' },
        'open-form-button': { template: '<button><slot /></button>' },
      },
    },
  })

describe('confirming a submission to someone who cannot see the page', () => {
  it('says in words that the form was submitted', () => {
    expect(mountSuccessPage().text()).toContain(translateHe('forms.submitted_announcement'))
  })

  it('says it even when the author left the success message empty', () => {
    const wrapper = mountSuccessPage({ submitted_text: '' })

    expect(wrapper.text()).toContain(translateHe('forms.submitted_announcement'))
  })

  it('keeps the confirmation out of the way of people who can see it', () => {
    const heading = mountSuccessPage().find('h2')

    expect(heading.classes()).toContain('sr-only')
  })

  it('gives the confirmation a heading rather than loose text', () => {
    expect(mountSuccessPage().find('h2').exists()).toBe(true)
  })

  it('moves focus onto the confirmation, since the button focus was on is gone', () => {
    const wrapper = mountSuccessPage()

    expect(document.activeElement).toBe(wrapper.element)
  })

  it('makes the confirmation focusable without adding it to the tab order', () => {
    expect(mountSuccessPage().attributes('tabindex')).toBe('-1')
  })

  it('does not draw a focus ring around the whole page for mouse users', () => {
    expect(mountSuccessPage().classes()).toContain('focus:outline-none')
  })
})

describe('the actions offered after submitting', () => {
  const mountWithActions = (form: Record<string, unknown>) =>
    mount(FormSuccessPage, {
      props: { form, submittedPdfUrl: 'https://example.test/a.pdf', submissionId: 7 },
      attachTo: document.body,
      global: {
        stubs: {
          TextBlock: { template: '<div />' },
          UIcon: { template: '<i />' },
          UButton: { template: '<a :class="$attrs.class"><slot /></a>' },
          'open-form-button': { template: '<button><slot /></button>' },
        },
      },
    })

  it('gives the next-step button a thumb-sized target', () => {
    const cta = mountWithActions({ success_cta_url: '/dashboard', success_cta_text: 'להטפסים שלי' })
      .find('[data-testid="form-success-cta"]')

    expect(cta.classes()).toContain('min-h-11')
  })

  it('gives the PDF link a thumb-sized target', () => {
    // It sits in a row beside buttons that are 44px, so at its old 38px it
    // was both harder to hit and visibly out of line with its neighbours.
    const link = mountWithActions({}).find('[data-testid="form-pdf-download-button"]')

    expect(link.classes()).toContain('min-h-11')
  })

  it('warns that the PDF opens somewhere else', () => {
    // A link that opens a tab leaves the back button doing nothing, which is
    // disorienting if you did not know the tab had opened.
    const link = mountWithActions({}).find('[data-testid="form-pdf-download-button"]')

    expect(link.text()).toContain(translateHe('forms.opens_in_new_tab'))
  })

  it('warns that an external next step opens somewhere else', () => {
    const cta = mountWithActions({
      success_cta_url: 'https://example.test/next',
      success_cta_text: 'להמשך',
    }).find('[data-testid="form-success-cta"]')

    expect(cta.exists()).toBe(true)
    expect(cta.text()).toContain(translateHe('forms.opens_in_new_tab'))
  })

  it('says nothing about tabs for a step that stays on this site', () => {
    const cta = mountWithActions({ success_cta_url: '/dashboard', success_cta_text: 'להטפסים שלי' })
      .find('[data-testid="form-success-cta"]')

    expect(cta.exists()).toBe(true)
    expect(cta.text()).not.toContain(translateHe('forms.opens_in_new_tab'))
  })
})

describe('a form opened from a home-screen icon', () => {
  // There is no reload button in an installed web app, so without this the
  // thank-you screen is a dead end on a form whose owner did not turn on
  // "fill again" — the next report cannot be started.
  const mountFor = (form: Record<string, unknown>, offerNewResponse: boolean) =>
    mount(FormSuccessPage, {
      props: { form, offerNewResponse },
      attachTo: document.body,
      global: {
        stubs: {
          TextBlock: { template: '<div />' },
          UIcon: { template: '<i />' },
          UButton: { template: '<a><slot /></a>' },
          'open-form-button': { template: '<button><slot /></button>' },
        },
      },
    })

  it('always offers a new response, even when the owner did not turn re-fill on', async () => {
    const wrapper = mountFor({ re_fillable: false, re_fill_button_text: 'Fill Again' }, true)
    const button = wrapper.get('[data-testid="form-success-new-response"]')

    expect(button.text()).toBe(translateHe('forms.buttons.re_fill'))
    await button.trigger('click')
    expect(wrapper.emitted('restart')).toHaveLength(1)
  })

  it("keeps the owner's own wording when they did turn it on", () => {
    const wrapper = mountFor({ re_fillable: true, re_fill_button_text: 'דוח חדש' }, true)

    expect(wrapper.get('[data-testid="form-success-new-response"]').text()).toBe('דוח חדש')
  })

  it('changes nothing in a browser tab', () => {
    expect(mountFor({ re_fillable: false }, false).find('[data-testid="form-success-new-response"]').exists()).toBe(false)
    expect(mountFor({ re_fillable: true, re_fill_button_text: 'שוב' }, false).get('[data-testid="form-success-new-response"]').text()).toBe('שוב')
  })
})
