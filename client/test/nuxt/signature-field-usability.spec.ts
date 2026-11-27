// @vitest-environment nuxt
/**
 * The signature field is the one a signing product exists for, and it was the
 * least explained control on the form.
 *
 * A respondent met a blank dashed rectangle 150px tall with nothing in it and
 * nothing above it. The only two actions — upload an image instead, clear —
 * sat underneath in the help slot's plain grey, styled as ordinary text, and
 * were anchors with href="#": announced as links, unreachable with Space,
 * offering "open in a new tab" for something that goes nowhere.
 *
 * The upload path repeated a bug fixed on FileInput a commit earlier. Its
 * catch was `loading = false; file = null` — so a signer uploaded a photo of
 * their signature, watched the spinner vanish, and was returned to the empty
 * pad with no explanation, on the field that carries legal assent.
 *
 * Real he.json strings throughout, because a stub that echoes keys cannot see
 * a placeholder the component never fills or a sentence that is still English.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import Errors from '../../composables/lib/vForm/Errors'
import { translateHe as translate } from '../support/i18n'
import { SIGNATURE_CEREMONY_KEY } from '../../lib/forms/composables/useSignatureCeremony.js'

const storeFile = vi.fn()
vi.mock('~/lib/file-uploads.js', () => ({
  storeFile: (...args: unknown[]) => storeFile(...args),
}))

const i18nStub = () => ({ t: translate, locale: ref('he'), locales: ref(['he']) })
vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

const stubs = {
  InputWrapper: {
    template: '<div><slot name="label" /><slot /><slot name="bottom_after_help" /><slot name="error" /></div>',
  },
  VueSignaturePad: {
    template: '<div class="signature-pad-stub" />',
    // The real pad exposes these; without them mounted()'s resize throws.
    methods: { resizeCanvas() {}, clearSignature() {}, saveSignature: () => ({}) },
  },
  Loader: { template: '<span />' },
  UploadedFile: { template: '<div class="uploaded-file-stub" />' },
  SignerIdentityVerification: { template: '<div />' },
}

let SignatureInput: unknown

beforeEach(async () => {
  setActivePinia(createPinia())
  storeFile.mockReset()
  Element.prototype.scrollIntoView = vi.fn()
  // jsdom has no object-URL support; the component builds a preview src from it.
  ;(globalThis.URL as unknown as { createObjectURL: unknown }).createObjectURL = vi.fn(() => 'blob:preview')
  SignatureInput = (await import('../../components/forms/heavy/SignatureInput.vue')).default
})

function makeForm() {
  return reactive({ signature: null, errors: new Errors(), data: () => ({}) })
}

/** No ceremony injected: the pad renders, as it does in editor preview. */
function mountPad(props: Record<string, unknown> = {}) {
  const form = makeForm()
  const wrapper = mount(SignatureInput as never, {
    props: { name: 'signature', form, modelValue: null, ...props },
    global: {
      stubs,
      mocks: { $t: translate },
      plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]],
    },
  })
  return { wrapper, form }
}

/** A live ceremony with consent still outstanding: the gate renders instead. */
function mountGated(form = makeForm()) {
  return mount(SignatureInput as never, {
    props: { name: 'signature', form, modelValue: null },
    global: {
      stubs,
      mocks: { $t: translate },
      plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]],
      provide: {
        [SIGNATURE_CEREMONY_KEY]: {
          hasConsent: ref(false),
          hasIdentity: ref(true),
          requireIdentity: ref(false),
          record: vi.fn(),
          setConsent: vi.fn(),
        },
      },
    },
  })
}

function fileOf(name: string, size = 1024) {
  const file = new File(['x'], name, { type: 'image/png' })
  Object.defineProperty(file, 'size', { value: size })
  return file
}

describe('telling the signer what to do', () => {
  it('says how to sign, above the pad', () => {
    const { wrapper } = mountPad()
    expect(wrapper.text()).toContain(translate('forms.signatureInput.drawHint'))
    wrapper.unmount()
  })

  it('mentions the upload alternative, so a signer without a pointer knows there is one', () => {
    const { wrapper } = mountPad()
    const hint = translate('forms.signatureInput.drawHint')
    expect(hint).toContain('להעלות')
    expect(wrapper.text()).toContain(hint)
    wrapper.unmount()
  })

  it('does not resolve the hint into literal braces', () => {
    const { wrapper } = mountPad()
    expect(wrapper.text()).not.toMatch(/[{}]/)
    wrapper.unmount()
  })

  it('gives the pad an accessible name', () => {
    const { wrapper } = mountPad()
    const pad = wrapper.find('.signature-pad-stub')
    expect(pad.attributes('role')).toBe('group')
    expect(pad.attributes('aria-label')).toBe(translate('forms.signatureInput.padLabel'))
    wrapper.unmount()
  })

  it('withholds the hint while consent is still outstanding, since there is no pad yet', () => {
    const wrapper = mountGated()
    expect(wrapper.find('.signature-pad-stub').exists()).toBe(false)
    expect(wrapper.text()).not.toContain(translate('forms.signatureInput.drawHint'))
    wrapper.unmount()
  })
})

describe('the two actions under the pad', () => {
  it('are buttons rather than links', () => {
    const { wrapper } = mountPad()
    expect(wrapper.findAll('a')).toHaveLength(0)
    expect(wrapper.findAll('button').length).toBeGreaterThanOrEqual(2)
    wrapper.unmount()
  })

  it('declare type="button", or clearing a signature would submit the form', () => {
    const { wrapper } = mountPad()
    wrapper.findAll('button').forEach((button) => {
      expect(button.attributes('type')).toBe('button')
    })
    wrapper.unmount()
  })

  it('look pressable rather than like the grey help text around them', () => {
    const { wrapper } = mountPad()
    const classes = wrapper.findAll('button').map(b => b.attributes('class') ?? '')
    classes.forEach(cls => expect(cls).toContain('underline'))
    wrapper.unmount()
  })

  it('keep a visible keyboard focus ring', () => {
    const { wrapper } = mountPad()
    wrapper.findAll('button').forEach((button) => {
      expect(button.attributes('class') ?? '').toContain('focus-visible:ring-2')
    })
    wrapper.unmount()
  })

  it('is big enough to hit with a thumb', () => {
    const { wrapper } = mountPad()
    // Measured in a browser before this: "clear" was a 21x18px target, the
    // smallest thing on the form, on the field a signer has to operate on a
    // phone. min-h-6/min-w-6 is the 24px WCAG 2.5.8 floor.
    wrapper.findAll('button').forEach((button) => {
      const cls = button.attributes('class') ?? ''
      expect(cls).toContain('min-h-6')
      expect(cls).toContain('min-w-6')
    })
    wrapper.unmount()
  })

  it('grows the hit area without moving the text', () => {
    const { wrapper } = mountPad()
    wrapper.findAll('button').forEach((button) => {
      const cls = button.attributes('class') ?? ''
      expect(cls).toContain('px-1')
      expect(cls).toContain('-mx-1')
    })
    wrapper.unmount()
  })
})

describe('uploading an image of a signature', () => {
  it('explains a failure instead of silently emptying the pad', async () => {
    storeFile.mockRejectedValue(new Error('network'))
    const { wrapper, form } = mountPad()

    await (wrapper.vm as never as { uploadFileToServer: (f: File) => void })
      .uploadFileToServer(fileOf('signature.png'))
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(form.errors.get('signature')).toBe(
      translate('forms.fileInput.uploadFailed', { name: 'signature.png' }),
    )
    wrapper.unmount()
  })

  it('refuses a file over the limit without spending an upload on it', async () => {
    const { wrapper, form } = mountPad({ mbLimit: 2 })

    await (wrapper.vm as never as { uploadFileToServer: (f: File) => void })
      .uploadFileToServer(fileOf('huge.png', 3 * 1024 * 1024))

    expect(storeFile).not.toHaveBeenCalled()
    expect(form.errors.get('signature')).toContain('huge.png')
    wrapper.unmount()
  })

  it('refuses a file type the field never accepted', async () => {
    const { wrapper, form } = mountPad()

    await (wrapper.vm as never as { uploadFileToServer: (f: File) => void })
      .uploadFileToServer(fileOf('signature.exe'))

    expect(storeFile).not.toHaveBeenCalled()
    expect(form.errors.get('signature')).toContain('signature.exe')
    wrapper.unmount()
  })

  it('checks the same list the file picker filters on', () => {
    const { wrapper } = mountPad()
    const accept = wrapper.find('input[type="file"]').attributes('accept')
    expect(accept).toBe((wrapper.vm as never as { acceptedFileTypes: string }).acceptedFileTypes)
    wrapper.unmount()
  })

  it('announces that an upload is under way', async () => {
    let settle: (value: unknown) => void = () => {}
    storeFile.mockReturnValue(new Promise((resolve) => { settle = resolve }))
    const { wrapper } = mountPad()

    ;(wrapper.vm as never as { uploadFileToServer: (f: File) => void })
      .uploadFileToServer(fileOf('signature.png'))
    await wrapper.vm.$nextTick()

    const status = wrapper.find('[role="status"]')
    expect(status.exists()).toBe(true)
    expect(status.text()).toContain(translate('forms.fileInput.uploadingFile'))

    settle({ uuid: 'u', extension: 'png' })
    wrapper.unmount()
  })

  it('keeps the message in Hebrew', async () => {
    storeFile.mockRejectedValue(new Error('network'))
    const { wrapper, form } = mountPad()

    await (wrapper.vm as never as { uploadFileToServer: (f: File) => void })
      .uploadFileToServer(fileOf('signature.png'))
    await new Promise(resolve => setTimeout(resolve, 0))

    const message = (form.errors.get('signature') ?? '').replace('signature.png', '')
    expect(message).not.toMatch(/[A-Za-z]/)
    wrapper.unmount()
  })

  it('clears a previous complaint once a good file is chosen', async () => {
    const { wrapper, form } = mountPad({ mbLimit: 2 })
    const vm = wrapper.vm as never as { uploadFileToServer: (f: File) => void }

    await vm.uploadFileToServer(fileOf('huge.png', 3 * 1024 * 1024))
    expect(form.errors.any()).toBe(true)

    storeFile.mockResolvedValue({ uuid: 'u', extension: 'png' })
    await vm.uploadFileToServer(fileOf('small.png'))
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(form.errors.get('signature')).toBeUndefined()
    wrapper.unmount()
  })
})

/**
 * An uploaded signature is stored like any other file. On a form whose plan
 * refuses uploads the server could not keep it, and a respondent who chose
 * that path lost their whole submission after being told it arrived.
 */
describe('a signature on a form whose plan refuses uploads', () => {
  it('offers only the pad', () => {
    const { wrapper } = mountPad({ allowUpload: false })
    const labels = wrapper.findAll('button').map(button => button.text())
    expect(labels).not.toContain(translate('forms.signatureInput.uploadFileInstead'))
    expect(labels).toContain(translate('forms.signatureInput.clear'))
    expect(wrapper.find('input[type="file"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('does not tell the signer they can upload instead', () => {
    const { wrapper } = mountPad({ allowUpload: false })
    expect(wrapper.text()).toContain(translate('forms.signatureInput.drawOnlyHint'))
    expect(wrapper.text()).not.toContain('להעלות')
    wrapper.unmount()
  })

  it('never sends a file', async () => {
    const { wrapper } = mountPad({ allowUpload: false })
    await (wrapper.vm as never as { uploadFileToServer: (f: File) => void })
      .uploadFileToServer(fileOf('signature.png'))
    expect(storeFile).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('still offers the upload by default', () => {
    const { wrapper } = mountPad()
    const labels = wrapper.findAll('button').map(button => button.text())
    expect(labels).toContain(translate('forms.signatureInput.uploadFileInstead'))
    wrapper.unmount()
  })
})

/**
 * The signature is the field the whole document exists for, and after a failed
 * submit it was announced no differently from a field that had been accepted:
 * no `aria-invalid`, and no association with the error text sitting right
 * below it.
 */
describe('the signature after a failed submit', () => {
  it('marks the pad as invalid', async () => {
    const { wrapper, form } = mountPad()
    form.errors.set('signature', 'השדה חתימה דיגיטלית הוא שדה חובה.')
    await wrapper.vm.$nextTick()

    expect(wrapper.find('.signature-pad-stub').attributes('aria-invalid')).toBe('true')
  })

  it('points the pad at its own error text', async () => {
    const { wrapper, form } = mountPad()
    form.errors.set('signature', 'השדה חתימה דיגיטלית הוא שדה חובה.')
    await wrapper.vm.$nextTick()

    expect(wrapper.find('.signature-pad-stub').attributes('aria-describedby'))
      .toContain('signature-error')
  })

  it('says nothing about validity while the field is still valid', () => {
    const { wrapper } = mountPad()

    expect(wrapper.find('.signature-pad-stub').attributes('aria-invalid')).toBeUndefined()
  })
})

/**
 * On a live signing form the pad is gated behind the electronic-signature
 * disclosure, so after a failed submit the respondent is told the signature is
 * required while the only control on screen is the consent tick box. That box
 * was announced as though nothing were wrong, and carried no route to the
 * error text explaining why it mattered.
 */
describe('the gated signature after a failed submit', () => {
  const gatedWithError = async () => {
    const form = makeForm()
    form.errors.set('signature', 'השדה חתימה דיגיטלית הוא שדה חובה.')
    const wrapper = mountGated(form)
    await wrapper.vm.$nextTick()
    return wrapper
  }

  it('marks the consent box as the thing that needs fixing', async () => {
    const wrapper = await gatedWithError()

    expect(wrapper.find('input[type="checkbox"]').attributes('aria-invalid')).toBe('true')
  })

  it('routes the consent box to the error explaining why', async () => {
    const wrapper = await gatedWithError()

    expect(wrapper.find('input[type="checkbox"]').attributes('aria-describedby'))
      .toContain('signature-error')
  })

  it('says nothing about validity before the respondent has submitted', () => {
    const wrapper = mountGated()

    expect(wrapper.find('input[type="checkbox"]').attributes('aria-invalid')).toBeUndefined()
  })
})
