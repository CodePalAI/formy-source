// @vitest-environment nuxt
//
// A signed response is no longer its respondent's to edit (Tomer, 27.10): the
// server refuses the edit, so nothing on the respondent's side offers it. The
// thank-you page drops its edit button for a signed response, and an old edit
// link lands on a page that says why rather than a bare "no access".

import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ref } from 'vue'

const { submissionGet } = vi.hoisted(() => ({ submissionGet: vi.fn() }))

vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useI18n: () => ({ t: (key: string) => key, locale: ref('he') }),
}))

vi.mock('~/api/forms', () => ({
  formsApi: { submissions: { get: submissionGet } },
}))

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import FormSuccessPage from '../../components/open/forms/FormSuccessPage.vue'
import { useFormInitialization } from '../../lib/forms/composables/useFormInitialization'
import { useForm } from '../../composables/useForm'

const form = {
  id: 1,
  slug: 'agreement',
  editable_submissions: true,
  editable_submissions_button_text: 'עריכת תגובה',
  submitted_text: '<p>תודה</p>',
  success_template: 'success',
  color: '#2563EB',
  language: 'he',
}

const mountSuccess = (props: Record<string, unknown>) => mount(FormSuccessPage, {
  props: { form, submissionId: 'f2d0c7a4-2b1d-4c59-9b65-2d6b1a7f6f10', autofocus: false, ...props },
  global: {
    stubs: {
      TextBlock: { template: '<div />' },
      OpenFormButton: { template: '<button v-bind="$attrs"><slot /></button>' },
      UIcon: { template: '<i />' },
    },
  },
})

describe('the thank-you page of a signed response', () => {
  it('does not offer to edit a response that was signed', () => {
    expect(mountSuccess({ submissionEditable: false }).find('[data-testid="form-success-edit-response"]').exists()).toBe(false)
  })

  it('still offers to edit an unsigned editable response', () => {
    expect(mountSuccess({}).find('[data-testid="form-success-edit-response"]').text()).toContain('עריכת תגובה')
  })
})

describe('an old edit link to a response that has since been signed', () => {
  it('ends on the page that says why, not on a form that could never be saved', async () => {
    submissionGet.mockRejectedValue(Object.assign(new Error('[GET] 403'), {
      response: { status: 403 },
      data: { type: 'error', code: 'signed_response_locked', message: 'התגובה הזו נחתמה' },
    }))
    const initialization = useFormInitialization(ref({ slug: 'agreement', properties: [] }), useForm(), null)

    await expect(initialization.initialize({ submissionId: 'f2d0c7a4-2b1d-4c59-9b65-2d6b1a7f6f10' }))
      .rejects.toMatchObject({ statusCode: 403, data: { code: 'signed_response_locked' } })
  })

  it('names the reason on the error page, in both languages', () => {
    const page = readFileSync(join(process.cwd(), 'error.vue'), 'utf8')
    expect(page).toContain("props.error?.data?.code === 'signed_response_locked'")
    expect(page).toContain("t('errors.signed_response_locked_title')")
    expect(page).toContain("t('errors.signed_response_locked_body')")

    for (const lang of ['he', 'en']) {
      const errors = JSON.parse(readFileSync(join(process.cwd(), 'i18n/lang', `${lang}.json`), 'utf8')).errors
      expect(errors.signed_response_locked_title, lang).toBeTruthy()
      expect(errors.signed_response_locked_body, lang).toBeTruthy()
    }
  })
})
