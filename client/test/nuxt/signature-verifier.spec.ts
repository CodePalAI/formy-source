import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, renderToString as renderComponentToString } from '@vue/test-utils'
import { createSSRApp, nextTick, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import { htmlTreeAsString } from '@sentry/core'
// posthog-js 1.4xx moved its autocapture rules into @posthog/browser-common,
// which posthog-js/lib/src/autocapture imports; this is the check it runs.
import { shouldCaptureElement } from '@posthog/browser-common/utils/autocapture-utils'
import SignatureVerifier from '../../components/tools/SignatureVerifier.vue'
import SignatureVerificationPage from '../../pages/tools/signature-verification.vue'
import { OG_CARDS } from '../../data/seo/og-cards.js'

mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: ref(false),
  isLocalActorMode: ref(false),
}))
mockNuxtImport('useFeatureFlag', () => () => false)
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useRoute', () => () => ({ path: '/tools/signature-verification' }))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect: () => false }),
}))

class SyntheticReader {
  static instances: SyntheticReader[] = []
  result: ArrayBuffer | null = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  abort = vi.fn(() => this.onabort?.())
  readAsArrayBuffer = vi.fn()

  constructor() {
    SyntheticReader.instances.push(this)
  }

  finish(content: string) {
    this.result = Uint8Array.from(content, character => character.charCodeAt(0)).buffer
    this.onload?.()
  }
}

const wrappers: ReturnType<typeof mount>[] = []
const privacySelector = '.ph-no-capture.sentry-block[data-clarity-mask="true"]'

function renderVerifier() {
  const wrapper = mount(SignatureVerifier)
  wrappers.push(wrapper)
  return wrapper
}

async function pick(wrapper: ReturnType<typeof mount>, name: string, file = new File(['synthetic'], name)) {
  await nextTick()
  const input = wrapper.get('input[type="file"]')
  Object.defineProperty(input.element, 'files', {
    value: [file],
    configurable: true,
  })
  await input.trigger('change')
  return SyntheticReader.instances.at(-1)!
}

function largeFile(name = 'large.pdf') {
  const file = new File(['synthetic placeholder'], name)
  Object.defineProperty(file, 'size', { value: 100 * 1024 * 1024 })
  const slice = vi.spyOn(file, 'slice').mockImplementation(() => new Blob(['synthetic range']))
  return { file, slice }
}

beforeEach(() => {
  SyntheticReader.instances = []
  vi.stubGlobal('FileReader', SyntheticReader)
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('signature inspector hydration readiness', () => {
  it('server-renders a disabled file picker and accessible loading state without hiding tool content', async () => {
    const html = await renderToString(createSSRApp(SignatureVerifier))
    const page = new DOMParser().parseFromString(html, 'text/html')
    const root = page.querySelector(privacySelector)
    const input = page.querySelector('input')

    expect(root?.getAttribute('aria-busy')).toBe('true')
    expect(input?.disabled).toBe(true)
    expect(page.querySelector('[role="status"]')?.textContent).toContain('טוענים את כלי הבדיקה')
    expect(page.body.textContent).toContain('הקריאה מקומית בדפדפן')
    expect(input?.getAttribute('accept')).toContain('.pdf')
    expect(page.querySelector('[inert], [hidden]')).toBeNull()
    expect(SyntheticReader.instances).toHaveLength(0)
  })

  it('enables the existing SSR picker only after mounting and handles the first selection once', async () => {
    const container = document.createElement('div')
    container.innerHTML = await renderToString(createSSRApp(SignatureVerifier))
    document.body.append(container)
    const input = container.querySelector('input')!
    const root = container.firstElementChild!
    const app = createSSRApp(SignatureVerifier)
    let mounted = false

    try {
      expect(input.disabled).toBe(true)
      expect(input.files).toHaveLength(0)
      app.mount(container)
      mounted = true
      await nextTick()

      expect(container.firstElementChild).toBe(root)
      expect(container.querySelector('input')).toBe(input)
      expect(input.disabled).toBe(false)
      expect(root.getAttribute('aria-busy')).toBe('false')
      expect(container.textContent).not.toContain('טוענים את כלי הבדיקה')
      expect(SyntheticReader.instances).toHaveLength(0)

      Object.defineProperty(input, 'files', {
        value: [new File(['synthetic'], 'first-selection.pdf')],
        configurable: true,
      })
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await nextTick()
      expect(root.getAttribute('aria-busy')).toBe('true')
      expect(SyntheticReader.instances).toHaveLength(1)
      SyntheticReader.instances[0].finish('%PDF-1.7\n/Type /Sig /Name (First selection)')
      await flushPromises()
      expect(container.textContent).toContain('first-selection.pdf')
      expect(container.textContent).toContain('First selection')
      expect(root.getAttribute('aria-busy')).toBe('false')
      expect(root.matches(privacySelector)).toBe(true)
    } finally {
      if (mounted) app.unmount()
      container.remove()
    }
  })
})

describe('local signature inspection boundaries', () => {
  it.each(['signed', 'p7s', 'p7b', 'der'])('does not detect a signature from a renamed .%s file', async (extension) => {
    const wrapper = renderVerifier()
    const reader = await pick(wrapper, `renamed.${extension}`)
    reader.finish('arbitrary text, not a signed document')
    await flushPromises()

    expect(wrapper.text()).toContain('סיומת קובץ בלבד')
    expect(wrapper.text()).not.toContain('זוהתה חתימה דיגיטלית בקובץ')
    expect(wrapper.find('.i-lucide\\:badge-check').exists()).toBe(false)
  })

  it('does not present spoofed PDF markers as a valid signature or verified signer', async () => {
    const wrapper = renderVerifier()
    const reader = await pick(wrapper, 'markers.pdf')
    reader.finish('%PDF-1.7\n/Type /Sig /ByteRange [0 12 34 56] /Name (Synthetic) /M (D:202609050900) /SubFilter /ETSI.RFC3161\nchanged content')
    await flushPromises()

    expect(wrapper.text()).toContain('נמצאו סימנים אפשריים לחתימה')
    expect(wrapper.text()).toContain('שם שנמצא בקובץ (לא אומת)')
    expect(wrapper.text()).toContain('מועד שנמצא בקובץ (לא אומת)')
    expect(wrapper.text()).toContain('סמן RFC3161 בלבד')
    expect(wrapper.find('.i-lucide\\:badge-check').exists()).toBe(false)
  })

  it('ignores an earlier read that completes after the next selected file', async () => {
    const wrapper = renderVerifier()
    const first = await pick(wrapper, 'old.pdf')
    const second = await pick(wrapper, 'current.txt')
    second.finish('unsupported content')
    await flushPromises()
    first.finish('%PDF-1.7\n/Type /Sig /Name (Previous)')
    await flushPromises()

    expect(wrapper.text()).toContain('current.txt')
    expect(wrapper.text()).not.toContain('old.pdf')
    expect(wrapper.text()).not.toContain('Previous')
  })

  it.each([
    ['cms.p7s', '-----BEGIN CMS-----\nnot valid base64\n-----END CMS-----'],
    ['bytes.der', String.fromCharCode(0x30, 0x80, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02)],
    ['namespace.xml', '<!-- http://www.w3.org/2000/09/xmldsig# etsi.org/01903 -->'],
  ])('treats %s markers as hints even when the content is not a valid signed document', async (name, content) => {
    const wrapper = renderVerifier()
    const reader = await pick(wrapper, name)
    reader.finish(content)
    await flushPromises()

    expect(wrapper.text()).toContain('נמצאו סימנים אפשריים לחתימה')
    expect(wrapper.text()).toContain('אלה סימנים מתוך הקובץ או סיומתו, לא תוצאת אימות')
    expect(wrapper.text()).not.toContain('שם שנמצא בקובץ')
    expect(wrapper.text()).not.toContain('מועד שנמצא בקובץ')
    expect(wrapper.find('.i-lucide\\:badge-check').exists()).toBe(false)
  })

  it.each([
    ['plain.pdf', '%PDF-1.7\nordinary content', 'לא נצפו סמני חתימה בסריקת ה-PDF'],
    ['opaque.bin', 'unsupported content', 'פורמט לא נתמך או לא מזוהה'],
    ['archive.docx', 'PKnot-a-real-zip', 'מסמך Office — ייתכן שמכיל חתימה'],
  ])('distinguishes uninspected or unobserved content in %s', async (name, content, expected) => {
    const wrapper = renderVerifier()
    const reader = await pick(wrapper, name)
    reader.finish(content)
    await flushPromises()

    expect(wrapper.text()).toContain(expected)
    expect(wrapper.text()).not.toContain('נמצאו סימנים אפשריים לחתימה')
    expect(wrapper.find('.i-lucide\\:badge-check').exists()).toBe(false)
  })

  it('does not invent missing PDF signer or date details', async () => {
    const wrapper = renderVerifier()
    const reader = await pick(wrapper, 'no-details.pdf')
    reader.finish('%PDF-1.7\n/Type /Sig /ByteRange [0 1 2 3]')
    await flushPromises()

    expect(wrapper.text()).toContain('סמני PDF אפשריים לחתימה')
    expect(wrapper.text()).not.toContain('שם שנמצא בקובץ')
    expect(wrapper.text()).not.toContain('מועד שנמצא בקובץ')
  })

  it('decodes escaped PDF strings instead of showing escape codes or dropping the date', async () => {
    const wrapper = renderVerifier()
    const reader = await pick(wrapper, 'escaped.pdf')
    // As pyHanko writes them: a Hebrew name as escaped UTF-16BE bytes, and a date whose colon is escaped.
    reader.finish('%PDF-1.7\n/Type /Sig /ByteRange [0 1 2 3] /Name (\\376\\377\\005\\331\\005\\351\\005\\350\\005\\320\\005\\334) /M (D\\07220261105091624\\05302\\04700\\047)')
    await flushPromises()

    expect(wrapper.text()).toContain('ישראל')
    expect(wrapper.text()).toContain('05/11/2026 09:16')
    expect(wrapper.text()).not.toContain('\\376')
  })

  it('names only the extension when the content is not recognised, and links the gov.il page that carries the Sign&Verify guide', async () => {
    const wrapper = renderVerifier()
    const reader = await pick(wrapper, 'renamed.signed')
    reader.finish('arbitrary text, not a signed document')
    await flushPromises()

    expect(wrapper.text()).toContain('התוכן לא זוהה')
    expect(wrapper.text()).not.toContain('PKCS#7')
    const link = wrapper.get('a[href^="https://www.gov.il/"]')
    expect(link.attributes('href')).toBe('https://www.gov.il/he/pages/solving_install_problems')
    expect(link.text()).toContain('Sign&Verify')
  })

  it.each([
    ['form.signed', 'https://www.gov.il/he/pages/solving_install_problems', true],
    ['report.xml', 'https://www.gov.il/he/pages/digital_signature', false],
  ])('sends an XML-DSig %s to the matching gov.il page', async (name, href, namesSignVerify) => {
    const wrapper = renderVerifier()
    const reader = await pick(wrapper, name)
    reader.finish('<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo/></Signature>')
    await flushPromises()

    expect(wrapper.get('a[href^="https://www.gov.il/"]').attributes('href')).toBe(href)
    expect(wrapper.text().includes('תוכנת Sign&Verify של המדינה חותמת בפרופיל XmlDSig')).toBe(namesSignVerify)
  })

  it('discloses a partial PDF scan without declaring unscanned content unsigned', async () => {
    const wrapper = renderVerifier()
    const { file, slice } = largeFile()
    const reader = await pick(wrapper, file.name, file)
    reader.finish('%PDF-1.7\nno markers in head')
    await flushPromises()
    expect(slice.mock.calls).toEqual([[0, 5 * 1024 * 1024], [95 * 1024 * 1024, 100 * 1024 * 1024]])
    expect(SyntheticReader.instances).toHaveLength(2)
    SyntheticReader.instances[1].finish('no markers in tail')
    await flushPromises()

    expect(wrapper.text()).toContain('סריקה חלקית')
    expect(wrapper.text()).toContain('100.0 MB')
    expect(wrapper.text()).toContain('לא נצפו סמני חתימה')
    expect(wrapper.text()).toContain('אין בכך הוכחה שהקובץ אינו חתום')
    for (const pending of SyntheticReader.instances) {
      expect(pending.readAsArrayBuffer).not.toHaveBeenCalledWith(file)
    }
  })

  it.each([
    ['%PDF-1.7\n/Type ', '/Sig', false],
    ['%PDF-1.7\n/ByteRange ', '[0 1 2 3]', false],
    ['%PDF-1.7\n/Name (Synthetic', 'Joined) /Type /Sig', true],
  ])('never assembles a marker or metadata across the unread gap: %s', async (head, tail, hasMarker) => {
    const wrapper = renderVerifier()
    const { file } = largeFile()
    const reader = await pick(wrapper, file.name, file)
    reader.finish(head)
    await flushPromises()
    expect(SyntheticReader.instances).toHaveLength(2)
    SyntheticReader.instances[1].finish(tail)
    await flushPromises()
    expect(wrapper.text().includes('נמצאו סימנים אפשריים לחתימה')).toBe(hasMarker)
    expect(wrapper.text()).not.toContain('SyntheticJoined')
    expect(wrapper.text()).toContain('סריקה חלקית')
  })

  it('aborts a superseded reader rather than just ignoring its result', async () => {
    const wrapper = renderVerifier()
    const first = await pick(wrapper, 'old.pdf')
    const second = await pick(wrapper, 'new.pdf')
    expect(first.abort).toHaveBeenCalledTimes(1)
    second.finish('%PDF-1.7\n/Type /Sig')
    await flushPromises()
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('aborts an active tail read when cancelled and never displays a half-read result', async () => {
    const wrapper = renderVerifier()
    const { file } = largeFile()
    const first = await pick(wrapper, file.name, file)
    first.finish('%PDF-1.7\n/Type /Sig')
    await flushPromises()
    const tail = SyntheticReader.instances[1]
    expect(tail).toBeDefined()
    expect(wrapper.text()).not.toContain('נמצאו סימנים אפשריים לחתימה')
    await wrapper.get('button[data-testid="cancel-file-read"]').trigger('click')
    expect(tail.abort).toHaveBeenCalledTimes(1)
    tail.finish('/Type /Sig')
    await flushPromises()
    expect(wrapper.find('dl').exists()).toBe(false)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('aborts reading on unmount', async () => {
    const wrapper = renderVerifier()
    const reader = await pick(wrapper, 'pending.pdf')
    wrapper.unmount()
    expect(reader.abort).toHaveBeenCalledTimes(1)
    await flushPromises()
  })

  it.each(['onerror', 'onabort'] as const)('does not report head markers when the tail read ends with %s', async (event) => {
    const wrapper = renderVerifier()
    const { file } = largeFile()
    const first = await pick(wrapper, file.name, file)
    first.finish('%PDF-1.7\n/Type /Sig')
    await flushPromises()
    SyntheticReader.instances[1][event]?.()
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain('לא הצלחנו לקרוא')
    expect(wrapper.find('dl').exists()).toBe(false)
    expect(wrapper.find('[data-testid="cancel-file-read"]').exists()).toBe(false)
  })

  it('does not start the tail read after cancellation between reading and inspecting the head', async () => {
    const wrapper = renderVerifier()
    const { file, slice } = largeFile()
    const reader = await pick(wrapper, file.name, file)
    reader.finish('%PDF-1.7\n/Type /Sig')
    await wrapper.get('[data-testid="cancel-file-read"]').trigger('click')
    await flushPromises()
    expect(slice.mock.calls).toEqual([[0, 5 * 1024 * 1024]])
    expect(SyntheticReader.instances).toHaveLength(1)
    expect(wrapper.find('dl').exists()).toBe(false)
  })

  it('aborts the previous tail when a different file is selected and keeps the new result', async () => {
    const wrapper = renderVerifier()
    const { file } = largeFile()
    const first = await pick(wrapper, file.name, file)
    first.finish('%PDF-1.7\n/Type /Sig /Name (Previous)')
    await flushPromises()
    const tail = SyntheticReader.instances[1]
    const next = await pick(wrapper, 'current.txt')
    expect(tail.abort).toHaveBeenCalledTimes(1)
    next.finish('unsupported content')
    await flushPromises()
    tail.finish('/Type /Sig')
    await flushPromises()
    expect(wrapper.text()).toContain('current.txt')
    expect(wrapper.text()).not.toContain('Previous')
    expect(wrapper.text()).not.toContain('large.pdf')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('bounds large non-PDF reads and does not search the tail for another format', async () => {
    const wrapper = renderVerifier()
    const { file, slice } = largeFile('large.signed')
    const reader = await pick(wrapper, file.name, file)
    reader.finish('opaque content')
    await flushPromises()
    expect(slice.mock.calls).toEqual([[0, 5 * 1024 * 1024]])
    expect(SyntheticReader.instances).toHaveLength(1)
    expect(wrapper.text()).toContain('קריאה חלקית')
    expect(wrapper.text()).toContain('100.0 MB')
    expect(wrapper.text()).toContain('סיומת קובץ בלבד')
  })

  it('reads an at-limit PDF as one contiguous range rather than splitting legitimate markers', async () => {
    const wrapper = renderVerifier()
    const file = new File(['synthetic'], 'limit.pdf')
    Object.defineProperty(file, 'size', { value: 20 * 1024 * 1024 })
    const slice = vi.spyOn(file, 'slice').mockReturnValue(new Blob(['synthetic range']))
    const reader = await pick(wrapper, file.name, file)
    reader.finish('%PDF-1.7\n/Type /Sig')
    await flushPromises()
    expect(slice.mock.calls).toEqual([[0, 20 * 1024 * 1024]])
    expect(SyntheticReader.instances).toHaveLength(1)
    expect(wrapper.text()).toContain('נמצאו סימנים אפשריים לחתימה')
    expect(wrapper.text()).not.toContain('סריקה חלקית')
    expect(wrapper.text()).toContain('20.0 MB')
  })

  it('clears the real input value so reselecting the same file after an error can fire change', async () => {
    const wrapper = renderVerifier()
    const input = wrapper.get('input[type="file"]').element as HTMLInputElement
    // jsdom cannot populate a native file picker. Model its value/files coupling:
    // selecting the same nonempty value again does not dispatch change.
    let selected = ''
    Object.defineProperty(input, 'value', {
      configurable: true,
      get: () => selected,
      set: (value: string) => { selected = value },
    })
    const file = new File(['synthetic'], 'retry.pdf')
    const choose = async () => {
      if (selected === file.name) return
      selected = file.name
      await pick(wrapper, file.name, file)
    }
    await choose()
    SyntheticReader.instances[0].onerror?.()
    await flushPromises()
    expect(input.value).toBe('')
    await choose()
    expect(SyntheticReader.instances).toHaveLength(2)
    SyntheticReader.instances[1].finish('%PDF-1.7\n/Type /Sig')
    await flushPromises()
    expect(wrapper.text()).toContain('retry.pdf')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('discloses that XML markers are only searched near the start', async () => {
    const wrapper = renderVerifier()
    const reader = await pick(wrapper, 'limited.xml')
    reader.finish('<root xmlns:ds="http://www.w3.org/2000/09/xmldsig#"/>')
    await flushPromises()
    expect(wrapper.text()).toContain('נבדקים רק 8 KiB מתחילת הקובץ')
  })

  it('shows an empty file as an error, not a filename-based result', async () => {
    const wrapper = renderVerifier()
    const reader = await pick(wrapper, 'empty.signed')
    reader.finish('')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain('לא בוצעה בדיקה')
    expect(wrapper.text()).not.toContain('סיומת קובץ בלבד')
  })

  it('reports a read failure and lets the user retry', async () => {
    const wrapper = renderVerifier()
    const first = await pick(wrapper, 'unreadable.pdf')
    first.onerror?.()
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('לא הצלחנו לקרוא')

    const second = await pick(wrapper, 'retry.pdf')
    second.finish('%PDF-1.7\n/Type /Sig')
    await flushPromises()
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('retry.pdf')
  })

  it('does not let an obsolete read error invalidate the current result', async () => {
    const wrapper = renderVerifier()
    const first = await pick(wrapper, 'old.pdf')
    const second = await pick(wrapper, 'current.pdf')
    second.finish('%PDF-1.7\n/Type /Sig')
    await flushPromises()
    first.onerror?.()
    await flushPromises()

    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('current.pdf')
  })

  it('clears extracted details before inspecting another file and ignores completed readers after reset', async () => {
    const wrapper = renderVerifier()
    const first = await pick(wrapper, 'first.pdf')
    first.finish('%PDF-1.7\n/Type /Sig /Name (Previous)')
    await flushPromises()
    await wrapper.get('button').trigger('click')
    first.finish('%PDF-1.7\n/Type /Sig /Name (Previous)')
    await flushPromises()
    expect(wrapper.text()).not.toContain('Previous')
    expect(wrapper.find('input[type="file"]').exists()).toBe(true)

    const second = await pick(wrapper, 'second.txt')
    second.finish('unsupported')
    await flushPromises()
    expect(wrapper.text()).not.toContain('Previous')
    expect(wrapper.text()).toContain('second.txt')
  })

  it('keeps file contents local and out of browser persistence', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch')
    const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const storage = vi.spyOn(Storage.prototype, 'setItem')
    const wrapper = renderVerifier()
    const reader = await pick(wrapper, 'local.pdf')
    reader.finish('%PDF-1.7\n/Type /Sig /Name (Synthetic)')
    await flushPromises()

    expect(fetch).not.toHaveBeenCalled()
    expect(xhr).not.toHaveBeenCalled()
    expect(storage).not.toHaveBeenCalled()
    fetch.mockRestore()
    xhr.mockRestore()
    storage.mockRestore()
  })

  it('keeps recorder isolation on the same root through reading, results, reset and errors', async () => {
    const wrapper = renderVerifier()
    const root = wrapper.element
    const expectIsolation = () => {
      expect(wrapper.element).toBe(root)
      expect(root.matches(privacySelector)).toBe(true)
      expect(wrapper.find('.ph-include, [data-clarity-unmask], .sentry-unblock, [data-sentry-unblock]').exists()).toBe(false)
      for (const element of root.querySelectorAll('*')) {
        expect(element.closest(privacySelector)).toBe(root)
        expect(shouldCaptureElement(element)).toBe(false)
      }
    }
    expectIsolation()

    const first = await pick(wrapper, 'private.pdf')
    expectIsolation()
    first.finish('%PDF-1.7\n/Type /Sig /Name (Private Signer)')
    await flushPromises()
    expectIsolation()
    expect(wrapper.text()).toContain('Private Signer')
    await wrapper.get('button').trigger('click')
    expectIsolation()
    expect(wrapper.text()).not.toContain('Private Signer')

    const failed = await pick(wrapper, 'unreadable.pdf')
    failed.onerror?.()
    await flushPromises()
    expectIsolation()
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)

    const next = await pick(wrapper, 'private.signed')
    next.finish('arbitrary bytes')
    await flushPromises()
    expectIsolation()
    expect(wrapper.text()).toContain('סיומת קובץ בלבד')
  })

  it('keeps file-derived details as isolated text, not breadcrumb or DOM attribute metadata', async () => {
    const wrapper = renderVerifier()
    const privateValues = [
      'Synthetic-Private-File.pdf',
      'Synthetic Private Signer',
      'Synthetic Private Reason',
      'Synthetic Private Location',
      'Synthetic.Private.SubFilter',
    ]
    const reader = await pick(wrapper, privateValues[0])
    reader.finish(`%PDF-1.7\n/Type /Sig /Name (${privateValues[1]}) /Reason (${privateValues[2]}) /Location (${privateValues[3]}) /SubFilter /${privateValues[4]}`)
    await flushPromises()

    const elements = [wrapper.element, ...wrapper.element.querySelectorAll('*')]
    const attributes = elements.flatMap(element => [...element.attributes].map(attribute => attribute.value))
    const breadcrumbs = elements.map(element => htmlTreeAsString(element))
    for (const value of privateValues) {
      expect(wrapper.text()).toContain(value)
      expect(attributes.join('\n')).not.toContain(value)
      expect(breadcrumbs.join('\n')).not.toContain(value)
    }
    expect(wrapper.get('dl dd').classes()).toContain('break-all')
    for (const element of wrapper.findAll('dd, li span')) {
      expect(element.element.closest(privacySelector)).toBe(wrapper.element)
      expect(shouldCaptureElement(element.element)).toBe(false)
    }
  })
})

describe('signature inspection page contract', () => {
  const source = readFileSync(resolve(__dirname, '../../pages/tools/signature-verification.vue'), 'utf8')

  it('server-renders the corrected card byte fingerprint in both social image tags', async () => {
    const head = createHead()
    await renderComponentToString(SignatureVerificationPage, {
      global: { stubs: { NuxtLink: true, UIcon: true, ToolsSignatureVerifier: true }, plugins: [head] },
    })
    const { headTags } = await renderSSRHead(head)
    const document = new DOMParser().parseFromString(`<html><head>${headTags}</head><body></body></html>`, 'text/html')
    const bytes = readFileSync(resolve(__dirname, '../../public/img/og/signature-verification.jpg'))
    const hash = createHash('sha256').update(bytes).digest('hex')
    const expected = `https://formy.co.il/img/og/signature-verification.${hash}.jpg`
    for (const name of ['og:image', 'twitter:image']) {
      const tags = document.querySelectorAll(`meta[name="${name}"], meta[property="${name}"]`)
      expect(tags).toHaveLength(1)
      expect(tags[0].getAttribute('content')).toBe(expected)
    }
  })

  it('preserves the direct SSR tool and existing optional authenticated/free CTA', () => {
    expect(source).toContain('<ToolsSignatureVerifier />')
    expect(source).not.toContain('<ClientOnly')
    expect(source).toContain('dir="rtl"')
    expect(source).toContain("ref: 'tools_signature_verification'")
    expect(source).toContain("name: 'forms-create'")
    expect(source).toContain("name: 'register'")
    expect(source).toContain("name: 'login'")
    expect(source).toContain('to="/verify"')
    expect(source).toContain('to="/features/digital-signature"')
  })

  it('server-renders the isolation boundary without excluding the outer page or business CTA', async () => {
    const inspector = await renderToString(createSSRApp(SignatureVerifier))
    // Use the actual page shell without executing its auth/analytics integrations.
    const template = source.split('<template>')[1].split('</template>')[0]
    const page = new DOMParser().parseFromString(template.replace('<ToolsSignatureVerifier />', inspector), 'text/html')
    const root = page.querySelector(privacySelector)
    expect(root).not.toBeNull()
    expect(page.querySelectorAll(privacySelector)).toHaveLength(1)
    expect(page.querySelector('input[type="file"]')?.closest(privacySelector)).toBe(root)
    expect(SyntheticReader.instances).toHaveLength(0)

    for (const selector of ['h1', '#collect nuxtlink', 'nuxtlink[to="/verify"]']) {
      const element = page.querySelector(selector)
      expect(element).not.toBeNull()
      expect(element?.closest(privacySelector)).toBeNull()
      expect(shouldCaptureElement(element!)).toBe(true)
    }
  })

  it('limits metadata and structured-data claims to inspection rather than assurance', () => {
    expect(source).toContain('בדיקת חתימה דיגיטלית בקובץ PDF/signed: זיהוי ראשוני')
    expect(source).toContain("applicationSubCategory: 'Signature Format Inspection'")
    expect(source).toContain("price: '0'")
    expect(source).toContain('mainEntity: faqItems.map')
    expect(source).not.toContain('אימות תקינות מסמך חתום בדפדפן')
    expect(source).not.toContain('כך שלא ניתן להכחיש את החתימה')
    expect(source).not.toContain('עריכה שקטה של התיעוד אינה אפשרית')
    expect(source).not.toContain('מונע מהחותם להתכחש לה')
    expect(source).not.toContain('מציג מי חתם ומתי')
    expect(OG_CARDS.find(card => card.id === 'signature-verification')?.sub)
      .toBe('זיהוי ראשוני בלבד · בדפדפן · בלי העלאה ובלי הרשמה')
  })
})
