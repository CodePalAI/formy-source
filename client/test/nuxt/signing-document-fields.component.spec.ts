// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import SigningDocumentFields from '../../components/signing/SigningDocumentFields.vue'

/**
 * What a manager actually reads before they approve something.
 *
 * Stored answers are not display values: an upload and a signature are both
 * bare filenames, a matrix is an object, a payment is a Stripe id. Printing
 * any of those raw is what put `sign_48d3475e-….png` in front of a signer
 * where the document should have been.
 */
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

const mountFields = (props: Record<string, unknown>) =>
  mount(SigningDocumentFields, {
    props,
    global: {
      stubs: { UIcon: { props: ['name'], template: '<i />' } },
      mocks: { $t: (key: string) => key },
    },
  })

describe('SigningDocumentFields', () => {
  it('reports that the respondent signed instead of naming the file', () => {
    const wrapper = mountFields({
      fields: [{ id: 'sig', label: 'חתימה', type: 'signature', signed: true, value: null }],
    })

    expect(wrapper.text()).toContain('signing.respondent_signed')
    expect(wrapper.text()).not.toContain('.png')
  })

  it('leaves out a signature question the respondent never signed', () => {
    const wrapper = mountFields({
      fields: [{ id: 'sig', label: 'חתימה', type: 'signature', signed: false, value: null }],
    })

    // Claiming a document was signed when it was not is the one mistake a
    // signing page must never make.
    expect(wrapper.text()).not.toContain('signing.respondent_signed')
    expect(wrapper.text()).toContain('signing.document_empty')
  })

  it('shows an uploaded image as a preview and a document as a named link', () => {
    const wrapper = mountFields({
      fields: [{
        id: 'files',
        label: 'צרופות',
        type: 'files',
        files: [
          { name: 'photo.png', url: 'https://example.test/photo.png?signature=abc' },
          { name: 'contract.pdf', url: 'https://example.test/contract.pdf?signature=def' },
        ],
      }],
    })

    const images = wrapper.findAll('img')
    expect(images).toHaveLength(1)
    expect(images[0].attributes('src')).toContain('photo.png')
    expect(wrapper.text()).toContain('contract.pdf')
    expect(wrapper.findAll('a')).toHaveLength(2)
  })

  it('opens attachments in a new tab without leaking the referrer', () => {
    const wrapper = mountFields({
      fields: [{
        id: 'files',
        label: 'צרופות',
        type: 'files',
        files: [{ name: 'a.pdf', url: 'https://example.test/a.pdf' }],
      }],
    })

    const link = wrapper.get('a')
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toBe('noopener noreferrer')
  })

  it('renders a multi-answer question as a readable list, not [object Object]', () => {
    const wrapper = mountFields({
      fields: [{ id: 'topics', label: 'נושאים', type: 'multi_select', value: ['שכר', 'חופשה'] }],
    })

    expect(wrapper.text()).toContain('שכר, חופשה')
    expect(wrapper.text()).not.toContain('object')
  })

  it('renders a matrix answer row by row', () => {
    const wrapper = mountFields({
      fields: [{ id: 'm', label: 'טבלה', type: 'matrix', value: { 'שורה א': 'כן', 'שורה ב': 'לא' } }],
    })

    expect(wrapper.text()).toContain('שורה א: כן')
    expect(wrapper.text()).toContain('שורה ב: לא')
  })

  it('renders a ticked checkbox as yes rather than true', () => {
    const wrapper = mountFields({
      fields: [{ id: 'agree', label: 'אישור', type: 'checkbox', value: true }],
    })

    expect(wrapper.text()).toContain('common.yes')
    expect(wrapper.text()).not.toContain('true')
  })

  it('keeps a false checkbox visible instead of dropping the answer', () => {
    // "They did not tick it" is a different fact from "they were never asked",
    // and an approver has to be able to tell them apart.
    const wrapper = mountFields({
      fields: [{ id: 'agree', label: 'אישור', type: 'checkbox', value: false }],
    })

    expect(wrapper.text()).toContain('common.no')
  })

  it('says a payment went through without handing over the charge id', () => {
    const wrapper = mountFields({
      fields: [{ id: 'pay', label: 'תשלום', type: 'payment', paid: true, value: null }],
    })

    expect(wrapper.text()).toContain('signing.payment_paid')
  })

  it('skips questions that were left blank', () => {
    const wrapper = mountFields({
      fields: [
        { id: 'a', label: 'שאלה א', type: 'text', value: 'תשובה' },
        { id: 'b', label: 'שאלה ב', type: 'text', value: '' },
        { id: 'c', label: 'שאלה ג', type: 'text', value: null },
      ],
    })

    expect(wrapper.text()).toContain('שאלה א')
    expect(wrapper.text()).not.toContain('שאלה ב')
    expect(wrapper.text()).not.toContain('שאלה ג')
  })

  it('lets the browser pick the direction of each answer', () => {
    // A Hebrew page showing an email address left to the page direction
    // renders it back to front.
    const wrapper = mountFields({
      fields: [{ id: 'email', label: 'אימייל', type: 'email', value: 'dana@example.com' }],
    })

    expect(wrapper.get('dd span').attributes('dir')).toBe('auto')
  })

  it('falls back to a named link when a thumbnail cannot be rendered', async () => {
    // Attachments are served as downloads, so a browser may refuse to render
    // one inline. A broken-image icon in the middle of a document somebody is
    // about to sign is worse than no thumbnail at all.
    const wrapper = mountFields({
      fields: [{
        id: 'files',
        label: 'צרופות',
        type: 'files',
        files: [{ name: 'photo.png', url: 'https://example.test/photo.png' }],
      }],
    })

    await wrapper.get('img').trigger('error')

    expect(wrapper.findAll('img')).toHaveLength(0)
    expect(wrapper.text()).toContain('photo.png')
    expect(wrapper.get('a').attributes('href')).toBe('https://example.test/photo.png')
  })

  it('renders a rich-text answer as text rather than printing its markup', () => {
    const wrapper = mountFields({
      fields: [{ id: 'notes', label: 'הערות', type: 'rich_text', value: '<p>שורה ראשונה</p><p>שורה שנייה</p>' }],
    })

    expect(wrapper.text()).toContain('שורה ראשונה')
    expect(wrapper.text()).toContain('שורה שנייה')
    expect(wrapper.text()).not.toContain('<p>')
    expect(wrapper.html()).not.toContain('<p>שורה')
  })

  it('falls back to raw answers when the pinned labels are unreadable', () => {
    const wrapper = mountFields({ fields: [], answers: { q: 'the answer' } })

    expect(wrapper.text()).toContain('the answer')
  })

  it('says so plainly when there is nothing to show', () => {
    const wrapper = mountFields({ fields: [], answers: {} })

    expect(wrapper.text()).toContain('signing.document_empty')
  })

  it('survives a payload with no fields or answers at all', () => {
    expect(() => mountFields({})).not.toThrow()
  })
})
