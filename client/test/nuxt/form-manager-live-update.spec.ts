import { describe, expect, it, vi } from 'vitest'
import { useFormManager } from '../../lib/forms/composables/useFormManager'

vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))

// The payment composable pulls in the Stripe helper, which imports `useI18n`
// from `#imports`, unavailable in the test build. Nothing here pays.
vi.mock('~/composables/components/stripe/useStripeElements', () => ({
  createStripeElements: () => ({}),
}))

/**
 * An author who saves a change to a live form bumps its revision, and a send
 * made against the old one is refused. The public page reloads the form; the
 * person filling it in must not lose what they typed, and a long form must not
 * send them back to its first page.
 */
const textField = (id: string) => ({ id, type: 'text', name: id })
const pageBreak = (id: string) => ({ id, type: 'nf-page-break', name: 'Page Break' })

const liveForm = (overrides: Record<string, unknown> = {}) => ({
  id: 7,
  slug: 'live-form',
  definition_revision: 1,
  form_pending_submission_key: 'openform-7-pending-submission-111111',
  auto_save: true,
  properties: [textField('name'), pageBreak('pb_1'), textField('phone'), textField('removed')],
  ...overrides,
})

describe('a live form its author changes while someone fills it in', () => {
  it('keeps the answers to questions that still exist, and the page', async () => {
    window.localStorage.clear()
    const manager = useFormManager(liveForm(), 'live')
    await manager.initialize({ eagerStructure: true })
    manager.form.name = 'דנה'
    manager.form.phone = '0501234567'
    manager.form.removed = 'gone'
    manager.state.currentPage = 1

    await manager.updateConfig(liveForm({
      definition_revision: 2,
      form_pending_submission_key: 'openform-7-pending-submission-222222',
      properties: [textField('name'), pageBreak('pb_1'), textField('phone'), textField('added')],
    }))

    expect(manager.config.value.definition_revision).toBe(2)
    expect(manager.form.data()).toMatchObject({ name: 'דנה', phone: '0501234567' })
    expect(manager.form.data().removed).toBeUndefined()
    expect(manager.state.currentPage).toBe(1)
    expect(manager.pendingSubmission.getSubmissionVersion()).toMatchObject({ formId: 7, formRevision: 2, submissionHash: null })
  })

  it('leaves the author\'s fields to the author: hidden values, changed defaults and a re-signed document', async () => {
    window.localStorage.clear()
    const base = liveForm({
      properties: [
        textField('name'),
        { id: 'source', type: 'text', name: 'source', hidden: true, prefill: 'fb' },
        { id: 'city', type: 'text', name: 'city', prefill: 'חיפה' },
        { id: 'sig', type: 'signature', name: 'sig' },
      ],
      document_template: { revision_hash: 'rev-1' },
    })
    const manager = useFormManager(base, 'live')
    await manager.initialize({ eagerStructure: true })
    manager.form.name = 'דנה'
    manager.form.sig = 'data:image/png;base64,AAAA'
    expect(manager.form.source).toBe('fb')
    expect(manager.form.city).toBe('חיפה')

    await manager.updateConfig(liveForm({
      definition_revision: 2,
      form_pending_submission_key: 'openform-7-pending-submission-444444',
      properties: [
        textField('name'),
        { id: 'source', type: 'text', name: 'source', hidden: true, prefill: 'ig' },
        { id: 'city', type: 'text', name: 'city', prefill: 'תל אביב' },
        { id: 'sig', type: 'signature', name: 'sig' },
      ],
      document_template: { revision_hash: 'rev-2' },
    }))

    expect(manager.form.name).toBe('דנה')
    expect(manager.form.source).toBe('ig')
    expect(manager.form.city).toBe('תל אביב')
    expect(manager.form.sig ?? null).toBeNull()
  })

  it('does not carry answers into a different form', async () => {
    window.localStorage.clear()
    const manager = useFormManager(liveForm(), 'live')
    await manager.initialize({ eagerStructure: true })
    manager.form.name = 'דנה'

    await manager.updateConfig(liveForm({ id: 8, slug: 'other-form', form_pending_submission_key: 'openform-8-pending-submission-333333' }))

    expect(manager.form.data().name ?? null).toBeNull()
    expect(manager.state.currentPage).toBe(0)
  })
})
