// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PdfSourceViewer from '../../components/open/forms/document/PdfSourceViewer.vue'
import { documentFixture } from '../utils/document-template'

const pdfjs = vi.hoisted(() => ({ load: vi.fn(), getDocument: vi.fn() }))
vi.mock('~/lib/forms/document-template', async original => ({
  ...await original<typeof import('../../lib/forms/document-template')>(),
  loadDocumentPdfJs: pdfjs.load,
}))
vi.mock('~/lib/forms/document-source', async () => {
  const { fetchVerifiedDocument } = await import('../../lib/forms/document-template')
  return { loadPrivateDocumentSource: fetchVerifiedDocument }
})
const wrappers: ReturnType<typeof mount>[] = []
let fixture: Awaited<ReturnType<typeof documentFixture>>
let destroy: ReturnType<typeof vi.fn>
let render: ReturnType<typeof vi.fn>
let cancel: ReturnType<typeof vi.fn>

function renderViewer() {
  const wrapper = mount(PdfSourceViewer, {
    props: { template: fixture.template },
    global: {
      mocks: { $t: (key: string) => key },
      stubs: { UButton: { template: '<button><slot /></button>' } },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(async () => {
  fixture = await documentFixture()
  vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve({
    ok: true, headers: new Headers(), arrayBuffer: () => Promise.resolve(fixture.bytes.slice().buffer),
  })))
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn().mockReturnValue('blob:verified-source') })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never)
  destroy = vi.fn().mockResolvedValue(undefined)
  cancel = vi.fn()
  render = vi.fn().mockReturnValue({ promise: Promise.resolve(), cancel })
  pdfjs.load.mockReset().mockResolvedValue({ getDocument: pdfjs.getDocument })
  pdfjs.getDocument.mockReset().mockReturnValue({
    destroy,
    promise: Promise.resolve({
      numPages: 2,
      getPage: vi.fn().mockImplementation((page: number) => Promise.resolve({
        getViewport: ({ scale }: { scale: number }) => ({
          width: fixture.template.pages[page - 1].width * scale,
          height: fixture.template.pages[page - 1].height * scale,
        }),
        render,
        getTextContent: () => Promise.resolve({ items: [{ str: '<script>not executed</script>', hasEOL: true }] }),
        cleanup: vi.fn(),
      })),
    }),
  })
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('verified original document viewer', () => {
  it('announces readiness only after byte verification and rendering, with accessible text and a local download', async () => {
    const wrapper = renderViewer()
    expect(wrapper.emitted('ready')).toBeUndefined()
    await flushPromises()
    expect(wrapper.emitted('ready')?.[0]).toEqual([{
      revisionHash: fixture.template.revision_hash, sha256: fixture.template.sha256, page: 1,
    }])
    expect(wrapper.get('a[download]').attributes('href')).toBe('blob:verified-source')
    expect(wrapper.get('details').text()).toContain('<script>not executed</script>')
    expect(wrapper.find('script').exists()).toBe(false)
    expect(pdfjs.getDocument).toHaveBeenCalledWith(expect.objectContaining({ isEvalSupported: false }))
    expect(render).toHaveBeenCalledWith(expect.objectContaining({ annotationMode: 0 }))
    expect(wrapper.classes()).toContain('ph-no-capture')
    expect(wrapper.attributes('data-clarity-mask')).toBe('true')
  })

  it('never parses or displays a mismatched source and does not emit ready', async () => {
    fixture.template.sha256 = 'f'.repeat(64)
    const wrapper = renderViewer()
    await flushPromises()
    expect(wrapper.get('[role=alert]').text()).toContain('document_template.hash_mismatch')
    expect(wrapper.find('a[download]').exists()).toBe(false)
    expect(wrapper.emitted('ready')).toBeUndefined()
    expect(wrapper.emitted('error')).toEqual([['hash_mismatch']])
    expect(pdfjs.load).not.toHaveBeenCalled()
  })

  it('retries failed loading without falling back to a blank document', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Offline'))
    const wrapper = renderViewer()
    await flushPromises()
    expect(wrapper.get('[role=alert]').text()).toContain('document_template.load_failed')
    expect(wrapper.emitted('ready')).toBeUndefined()
    await wrapper.get('[role=alert] button').trigger('click')
    await flushPromises()
    expect(wrapper.emitted('ready')).toHaveLength(1)
    expect(wrapper.find('[role=alert]').exists()).toBe(false)
  })

  it('treats renderer failures as blocking errors rather than successful reviews', async () => {
    render.mockReturnValueOnce({ promise: Promise.reject(new Error('Bad page')), cancel })
    const wrapper = renderViewer()
    await flushPromises()
    expect(wrapper.emitted('ready')).toBeUndefined()
    expect(wrapper.emitted('error')).toEqual([['load_failed']])
  })

  it('cleans up loaded documents, pending rendering and object URLs on unmount', async () => {
    const wrapper = renderViewer()
    await flushPromises()
    wrapper.unmount()
    await flushPromises()
    expect(cancel).toHaveBeenCalled()
    expect(destroy).toHaveBeenCalled()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:verified-source')
    expect((vi.mocked(fetch).mock.calls[0][1]?.signal as AbortSignal).aborted).toBe(true)
  })

  it('ignores a late response from a replaced source and aborts its request', async () => {
    let resolveOld!: (response: unknown) => void
    vi.mocked(fetch).mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve }) as Promise<Response>)
    const wrapper = renderViewer()
    await flushPromises()
    const oldSignal = vi.mocked(fetch).mock.calls[0][1]?.signal as AbortSignal
    await wrapper.setProps({ template: { ...fixture.template, revision_hash: 'c'.repeat(64), source_url: 'https://formy.example.test/new.pdf' } })
    await flushPromises()
    expect(oldSignal.aborted).toBe(true)
    resolveOld({ ok: true, headers: new Headers(), arrayBuffer: () => Promise.resolve(fixture.bytes.slice().buffer) })
    await flushPromises()
    expect(wrapper.emitted('ready')).toHaveLength(1)
    expect(wrapper.emitted('ready')?.[0][0]).toMatchObject({ revisionHash: 'c'.repeat(64) })
  })
})
