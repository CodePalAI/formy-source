// @vitest-environment nuxt
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { createHash, webcrypto } from 'node:crypto'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'
import { DOCUMENT_DISCLOSURE_VERSION, SIGNATURE_CEREMONY_KEY, useSignatureCeremony } from '../../lib/forms/composables/useSignatureCeremony.js'
import { DOCUMENT_REVIEW_KEY } from '../../lib/forms/document-template.js'

/**
 * The intent-to-sign gate is the one control a respondent must operate before
 * the product's paid feature will do anything, and it was the only tick box in
 * the respondent-facing tree that did not go through `VCheckbox`. Left bare it
 * rendered as the browser default — roughly 13px on a phone against the 20px
 * of an ordinary checkbox field, in the UA's blue rather than the form's own
 * colour, and under the 24px WCAG 2.2 asks of a target.
 *
 * These assertions are about the rendered attributes rather than the source,
 * so they keep holding if the classes move into a theme file.
 */
const activeLocale = ref('he')
const i18nStub = () => ({ t: (key: string) => key, locale: activeLocale, locales: ref(['he', 'en']) })
vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

const stubs = {
  InputWrapper: { template: '<div><slot name="label" /><slot /><slot name="bottom_after_help" /></div>' },
  VueSignaturePad: { template: '<div class="signature-pad-stub" />', methods: { resizeCanvas: vi.fn() } },
  Loader: { template: '<span />' },
  UIcon: { template: '<span />' },
  UButton: { template: '<button><slot /></button>' },
}

let SignatureInput: unknown

beforeEach(async () => {
  activeLocale.value = 'he'
  setActivePinia(createPinia())
  Element.prototype.scrollIntoView = vi.fn()
  SignatureInput = (await import('../../components/forms/heavy/SignatureInput.vue')).default
})

/**
 * The gate only renders when a live ceremony is injected — the editor preview
 * and the read-only submission modals deliberately skip it.
 */
const ceremony = () => ({
  hasConsent: ref(false),
  hasIdentity: ref(true),
  requireIdentity: ref(false),
  record: vi.fn(),
  setConsent: vi.fn(),
})

const mountGate = (provide = {}, t = (key: string) => key) =>
  mount(SignatureInput as never, {
    props: { name: 'signature', modelValue: null },
    global: {
      stubs,
      mocks: { $t: t },
      plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]],
      provide: { [SIGNATURE_CEREMONY_KEY]: ceremony(), ...provide },
    },
  })

describe('signature consent gate', () => {
  it('renders the disclosure and its tick box', () => {
    const wrapper = mountGate()
    const box = wrapper.find('input[type="checkbox"]')
    expect(box.exists()).toBe(true)
    wrapper.unmount()
  })

  it('sizes the tick box like every other checkbox in the product', () => {
    const wrapper = mountGate()
    const cls = wrapper.find('input[type="checkbox"]').attributes('class') ?? ''

    // `size-5` is 20px — the `md` value in v-checkbox.theme.js, and what a
    // respondent sees on an ordinary checkbox field.
    expect(cls).toContain('size-5')
    expect(cls).toContain('rounded')
    expect(cls).toContain('checkbox')

    wrapper.unmount()
  })

  it('takes the form owner\u2019s colour rather than the browser default', () => {
    const wrapper = mountGate()
    const style = wrapper.find('input[type="checkbox"]').attributes('style') ?? ''
    expect(style.replace(/\s/g, '')).toContain('--accent-color:var(--color-form)')
    wrapper.unmount()
  })

  it('keeps a visible keyboard focus ring', () => {
    const wrapper = mountGate()
    const cls = wrapper.find('input[type="checkbox"]').attributes('class') ?? ''
    expect(cls).toContain('focus-visible:ring-2')
    wrapper.unmount()
  })

  it('keeps the whole disclosure line tappable, not just the box', () => {
    const wrapper = mountGate()
    const label = wrapper.find('label')
    expect(label.exists()).toBe(true)
    expect(label.find('input[type="checkbox"]').exists()).toBe(true)
    expect(label.attributes('class') ?? '').toContain('cursor-pointer')
    wrapper.unmount()
  })

  it('requires a verified original before consenting or drawing on document-backed forms', async () => {
    const review = { required: ref(true), ready: ref(false), imagesOnly: ref(true) }
    const wrapper = mountGate({ [DOCUMENT_REVIEW_KEY]: review })
    expect(wrapper.text()).toContain('document_template.review_required')
    expect(wrapper.find('input[type=checkbox]').exists()).toBe(false)
    expect(wrapper.find('.signature-pad-stub').exists()).toBe(false)
    review.ready.value = true
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('document_template.consent_disclosure')
    expect(wrapper.find('input[type=checkbox]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('accepts only signature images for PDF-backed forms, leaving ordinary fields unchanged', () => {
    const recorder = ceremony()
    recorder.hasConsent.value = true
    const document = mountGate({
      [SIGNATURE_CEREMONY_KEY]: recorder,
      [DOCUMENT_REVIEW_KEY]: { required: ref(true), ready: ref(true), imagesOnly: ref(true) },
    })
    expect(document.get('input[type=file]').attributes('accept')).toBe('.png,.jpg,.jpeg')
    document.unmount()
    const ordinary = mountGate({ [SIGNATURE_CEREMONY_KEY]: recorder })
    expect(ordinary.get('input[type=file]').attributes('accept')).toBe('.pdf,.png,.jpg,.jpeg')
    ordinary.unmount()
  })

  it.each(['en', 'he'] as const)('hashes both actually displayed disclosure paragraphs in %s', async locale => {
    const originalCrypto = globalThis.crypto
    vi.stubGlobal('crypto', webcrypto)
    activeLocale.value = locale
    const messages = locale === 'he' ? he : en
    const t = (key: string) => key.split('.').reduce((value: any, segment) => value?.[segment], messages) || key
    const recorder = useSignatureCeremony()
    const wrapper = mountGate({
      [SIGNATURE_CEREMONY_KEY]: recorder,
      [DOCUMENT_REVIEW_KEY]: { required: ref(true), ready: ref(true), imagesOnly: ref(true) },
    }, t)
    try {
      const displayedParagraphs = wrapper.findAll('p').map(paragraph => paragraph.text())
      expect(displayedParagraphs).toEqual([
        messages.forms.signatureInput.consentDisclosure,
        messages.document_template.consent_disclosure,
      ])
      const hash = createHash('sha256').update(displayedParagraphs.join('\n')).digest('hex')
      await wrapper.get('input[type=checkbox]').setValue(true)
      await vi.waitFor(() => expect(recorder.getConsentPayload()).toMatchObject({
        accepted: true,
        disclosure_version: DOCUMENT_DISCLOSURE_VERSION,
        disclosure_hash: hash,
        agreement_locale: locale,
      }))
      expect(hash).not.toBe(createHash('sha256').update(displayedParagraphs[0]).digest('hex'))
      recorder.clearConsent()
      await wrapper.vm.$nextTick()
      expect((wrapper.get('input[type=checkbox]').element as HTMLInputElement).checked).toBe(false)
    } finally {
      wrapper.unmount()
      vi.stubGlobal('crypto', originalCrypto)
    }
  })
})
