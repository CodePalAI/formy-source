// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import DiscountRequestForm from '../../components/pricing/discount/DiscountRequestForm.vue'

/**
 * The nonprofit / student discount request form. It checks what the browser
 * can before a 10MB scan is uploaded, sends the one multipart body the API
 * expects, and shows the server's own field errors next to the fields.
 */
const { mutateAsync } = vi.hoisted(() => ({ mutateAsync: vi.fn() }))

vi.mock('~/composables/query/useDiscountEligibility', () => ({
  useDiscountEligibility: () => ({ submit: { mutateAsync } }),
}))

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

const stubs = {
  UButton: {
    props: ['loading', 'disabled'],
    template: '<button v-bind="$attrs" :disabled="disabled"><slot /></button>',
  },
  NuxtLink: { template: '<a><slot /></a>' },
}

function mountForm(props = {}) {
  return mount(DiscountRequestForm, {
    props: { context: { planFamily: 'lite', planInterval: 'monthly', sourceSurface: 'checkout' }, ...props },
    global: { stubs, mocks: { $t: (key: string) => key } },
    attachTo: document.body,
  })
}

async function pickProof(wrapper: ReturnType<typeof mountForm>, file: File) {
  const input = wrapper.find('[data-testid="discount-request-proof"]')
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change')
}

function formEntries(body: FormData) {
  return Object.fromEntries([...body.entries()].map(([key, value]) => [key, value instanceof File ? value.name : value]))
}

beforeEach(() => {
  mutateAsync.mockReset()
  document.body.innerHTML = ''
})

describe('the discount request form', () => {
  it('asks a nonprofit for its registration number and a student for neither', async () => {
    const wrapper = mountForm()
    expect(wrapper.find('[data-testid="discount-request-registration"]').exists()).toBe(true)

    await wrapper.find('[data-testid="discount-request-type-student"]').setValue(true)
    await flushPromises()

    expect(wrapper.find('[data-testid="discount-request-registration"]').exists()).toBe(false)
  })

  it('says what is missing instead of sending an incomplete request', async () => {
    const wrapper = mountForm()

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(mutateAsync).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="discount-request-error"]').text()).toBe('discount_request.form.errors.check_fields')
    expect(wrapper.text()).toContain('discount_request.form.errors.proof_missing')
    expect(wrapper.find('[data-testid="discount-request-proof"]').attributes('aria-invalid')).toBe('true')
  })

  it('refuses a file the server would refuse, before uploading it', async () => {
    const wrapper = mountForm({ limits: { max_proof_kb: 1 } })

    await pickProof(wrapper, new File(['x'.repeat(4096)], 'scan.pdf', { type: 'application/pdf' }))
    expect(wrapper.text()).toContain('discount_request.form.errors.proof_size')

    await pickProof(wrapper, new File(['<html></html>'], 'proof.html', { type: 'text/html' }))
    expect(wrapper.text()).toContain('discount_request.form.errors.proof_type')
  })

  it('sends one multipart request with the plan the buyer was looking at', async () => {
    mutateAsync.mockResolvedValue({ message: 'ok', eligibility: { offered: true } })
    const wrapper = mountForm()

    await wrapper.find('[data-testid="discount-request-organization"] input').setValue('עמותת אור לילדים')
    await wrapper.find('[data-testid="discount-request-registration"] input').setValue('58-0123456')
    await pickProof(wrapper, new File(['%PDF-1.4'], 'אישור.pdf', { type: 'application/pdf' }))
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(mutateAsync).toHaveBeenCalledOnce()
    expect(formEntries(mutateAsync.mock.calls[0][0])).toEqual({
      type: 'nonprofit',
      organization_name: 'עמותת אור לילדים',
      registration_number: '580123456',
      plan_family: 'lite',
      plan_interval: 'monthly',
      source_surface: 'checkout',
      proof: 'אישור.pdf',
    })
    expect(wrapper.emitted('submitted')?.[0]).toEqual([{ offered: true }, 'ok'])
  })

  it('shows the server\'s field errors next to the fields', async () => {
    mutateAsync.mockRejectedValue({
      response: { status: 422, _data: { message: 'invalid', errors: { proof: ['הקובץ פגום'], registration_number: ['מספר שגוי'] } } },
    })
    const wrapper = mountForm()

    await wrapper.find('[data-testid="discount-request-organization"] input').setValue('עמותת אור')
    await wrapper.find('[data-testid="discount-request-registration"] input').setValue('580123456')
    await pickProof(wrapper, new File(['%PDF-1.4'], 'proof.pdf', { type: 'application/pdf' }))
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('הקובץ פגום')
    expect(wrapper.text()).toContain('מספר שגוי')
    expect(wrapper.emitted('submitted')).toBeUndefined()
  })
})
