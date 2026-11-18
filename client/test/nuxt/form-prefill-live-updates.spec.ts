import { describe, expect, it } from 'vitest'
import { reactive, ref, nextTick, watch } from 'vue'
import { useFormInitialization } from '../../lib/forms/composables/useFormInitialization'
import { useForm } from '../../composables/useForm'
import { formPrefillSignature } from '../../lib/forms/prefill.js'

/**
 * Reproduces the form editor's live preview: an already-initialized form whose
 * configuration keeps changing while the author edits fields.
 */
const setup = (properties: Record<string, unknown>[]) => {
  const config = ref(reactive({ slug: 'test-form', properties }))
  const form = useForm()
  const initialization = useFormInitialization(config, form, null)

  // Same wiring as useFormManager: re-apply prefills when their config changes.
  watch(
    () => formPrefillSignature(config.value),
    () => { initialization.syncPrefillValues() },
  )

  return { config, form, initialization }
}

describe('prefill changes reach an initialized form', () => {
  it('fills the date when "prefill today" is switched on after initialization', async () => {
    const field = reactive({ id: 'date_1', type: 'date', name: 'Date', prefill_today: false })
    const { form, initialization } = setup([field])

    await initialization.initialize({})
    expect(form.date_1).toBeFalsy()

    field.prefill_today = true
    await nextTick()

    expect(typeof form.date_1).toBe('string')
    expect(new Date(form.date_1).toDateString()).toBe(new Date().toDateString())
  })

  describe('SMS consent is a fresh respondent choice', () => {
    const fields = [
      { id: 'consent', type: 'checkbox', name: 'I agree to receive a transactional SMS about this form submission.', prefill: false },
      { id: 'other', type: 'checkbox', name: 'Other checkbox', prefill: false },
    ]

    it('does not accept an SMS opt-in from a URL while retaining other prefills', async () => {
      const { form, initialization } = setup(fields)
      await initialization.initialize({ urlParams: new URLSearchParams('consent=1&other=1') })
      expect(form.consent).toBe(false)
      expect(form.other).toBe(true)
    })

    it('does not accept an SMS opt-in from imported default data', async () => {
      const { form, initialization } = setup(fields)
      await initialization.initialize({ defaultData: { consent: true, other: true } })
      expect(form.consent).toBe(false)
      expect(form.other).toBe(true)
    })

    it('does not carry SMS opt-in forward from a restored draft', async () => {
      const config = ref({ slug: 'sms-form', properties: fields })
      const form = useForm()
      const initialization = useFormInitialization(config, form, {
        enabled: ref(true),
        getAnswers: () => ({ consent: true, other: true }),
      })
      await initialization.initialize({})
      expect(form.consent).toBe(false)
      expect(form.other).toBe(true)
    })

    it('retains the checkbox value the respondent actually selects after initialization', async () => {
      const { form, initialization } = setup(fields)
      await initialization.initialize({})
      form.consent = true
      initialization.syncPrefillValues()
      expect(form.consent).toBe(true)
    })
  })

  it('clears the date again when "prefill today" is switched off', async () => {
    const field = reactive({ id: 'date_1', type: 'date', name: 'Date', prefill_today: true })
    const { form, initialization } = setup([field])

    await initialization.initialize({})
    expect(form.date_1).toBeTruthy()

    field.prefill_today = false
    await nextTick()

    expect(form.date_1).toBeNull()
  })

  it('follows an edited text prefill', async () => {
    const field = reactive({ id: 'text_1', type: 'text', name: 'Name', prefill: 'Ada' })
    const { form, initialization } = setup([field])

    await initialization.initialize({})
    expect(form.text_1).toBe('Ada')

    field.prefill = 'Grace'
    await nextTick()

    expect(form.text_1).toBe('Grace')
  })

  it('keeps a value the respondent typed', async () => {
    const field = reactive({ id: 'text_1', type: 'text', name: 'Name', prefill: 'Ada' })
    const { form, initialization } = setup([field])

    await initialization.initialize({})
    form.text_1 = 'typed by hand'

    field.prefill = 'Grace'
    await nextTick()

    expect(form.text_1).toBe('typed by hand')
  })

  it('stores select prefills as option names', async () => {
    const field = reactive({
      id: 'select_1',
      type: 'select',
      name: 'Choice',
      prefill: null,
      select: { options: [{ id: 'opt-1', name: 'First' }, { id: 'opt-2', name: 'Second' }] },
    })
    const { form, initialization } = setup([field])

    await initialization.initialize({})
    expect(form.select_1).toBeFalsy()

    field.prefill = 'opt-2'
    await nextTick()

    expect(form.select_1).toBe('Second')
  })

  it('does not disturb unrelated fields', async () => {
    const dateField = reactive({ id: 'date_1', type: 'date', name: 'Date', prefill_today: false })
    const textField = reactive({ id: 'text_1', type: 'text', name: 'Name' })
    const { form, initialization } = setup([dateField, textField])

    await initialization.initialize({})
    form.text_1 = 'kept'

    dateField.prefill_today = true
    await nextTick()

    expect(form.text_1).toBe('kept')
    expect(form.date_1).toBeTruthy()
  })
})
