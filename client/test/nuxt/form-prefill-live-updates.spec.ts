import { describe, expect, it, vi } from 'vitest'
import { reactive, ref, nextTick, watch } from 'vue'
import { useFormInitialization } from '../../lib/forms/composables/useFormInitialization'
import { useForm } from '../../composables/useForm'
import { formPrefillSignature } from '../../lib/forms/prefill.js'
import { useFormSubmission } from '../../lib/forms/composables/useFormSubmission'
import { newPublicSubmissionVersion } from '../../lib/forms/submission-revision'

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

  describe('a signature is the respondent\'s own act', () => {
    const fields = [
      { id: 'client', type: 'text', name: 'שם הלקוח' },
      { id: 'sig', type: 'signature', name: 'חתימת הלקוח' },
    ]

    it('never applies a signature that arrives in the link, and keeps the other answers', async () => {
      const { form, initialization } = setup(fields)
      const drawn = 'data:image/png;base64,AAAA'
      await initialization.initialize({
        urlParams: new URLSearchParams({ client: 'דנה כהן', sig: drawn, 'sig[]': drawn }),
      })
      expect(form.client).toBe('דנה כהן')
      expect(form.sig).not.toBe(drawn)
      expect(form.sig).not.toEqual([drawn])
    })
  })

  describe('a link fills the form\'s own fields and nothing else', () => {
    const fields = [
      { id: 'client', type: 'text', name: 'שם הלקוח' },
      { id: 'plan', type: 'select', name: 'חבילה', multiple: true },
      { id: 'sig', type: 'signature', name: 'חתימת הלקוח', stamps: 'optional' },
      { id: 'docs', type: 'files', name: 'מסמכים' },
      { id: 'pay', type: 'payment', name: 'תשלום', provider: 'cardcom' },
    ]
    const image = 'data:image/png;base64,AAAA'
    const stamps = JSON.stringify({ sig: { space: { w: 300, h: 150 }, stamp: image, signature: image } })
    const consent = JSON.stringify({ accepted: true, disclosure_hash: 'x' })

    const crafted = () => new URLSearchParams([
      ['client', 'דנה כהן'],
      ['plan[]', 'חבילה 2'],
      ['signature_stamps', stamps],
      ['signature_consent', consent],
      ['signature_audit_trail[]', '{}'],
      ['evidence', '{"a":1}'],
      ['fill_link_token', 'forged'],
      ['bulk_invite_token', 'forged'],
      ['document_template_hash', 'forged'],
      ['__proto__', '{"polluted":true}'],
      ['constructor', 'forged'],
      ['docs[]', 'https://attacker.example/file.pdf'],
      ['docs', 'https://attacker.example/file.pdf'],
      ['pay', '{"status":"paid"}'],
    ])

    it('applies field answers and drops every other key, files and payments included', async () => {
      const { form, initialization } = setup(fields)
      await initialization.initialize({ urlParams: crafted() })
      const data = form.data()

      expect(data.client).toBe('דנה כהן')
      expect(data.plan).toEqual(['חבילה 2'])
      for (const key of ['signature_stamps', 'signature_consent', 'signature_audit_trail', 'evidence',
        'fill_link_token', 'bulk_invite_token', 'document_template_hash']) {
        expect(Object.prototype.hasOwnProperty.call(data, key), key).toBe(false)
      }
      expect(data.docs ?? null).toBeNull()
      expect(data.pay ?? null).toBeNull()
      expect(Object.getPrototypeOf(data)).toBe(Object.prototype)
      expect(({} as Record<string, unknown>).polluted).toBeUndefined()
      expect(typeof form.data).toBe('function')
    })

    it('sends a stamp-optional signature drawn without a stamp with no stamp layers from the link', async () => {
      const { config, form, initialization } = setup(fields)
      await initialization.initialize({ urlParams: crafted() })
      form.sig = 'data:image/png;base64,DRAWN'

      const post = vi.fn().mockResolvedValue({ type: 'success', processing_status: 'accepted', form_revision: 1 })
      const target = { post, data: () => form.data() }
      const live = ref({ ...config.value, id: 7, definition_revision: 1 })
      const { submit } = useFormSubmission(live, target)
      await submit({
        formModeStrategy: { validation: { performActualSubmission: true }, submission: {} },
        submissionVersion: newPublicSubmissionVersion(live.value),
        signatureStamps: null,
      })

      // Form.submit sends the form's own data with the metadata on top.
      const sent = { ...form.data(), ...post.mock.calls[0][1].data }
      expect(sent.sig).toBe('data:image/png;base64,DRAWN')
      expect(sent).not.toHaveProperty('signature_stamps')
      expect(sent).not.toHaveProperty('signature_consent')
      expect(sent).not.toHaveProperty('fill_link_token')
    })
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
