// @vitest-environment nuxt
//
// The submissions dashboard must let an owner download a PDF copy of any single
// submission. There are two delivery paths (server render, browser print) and
// the row UI has to work on both, so this pins the wiring rather than the
// rendering: which endpoint is called, and what happens when it is unavailable.

import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { Blob } from 'node:buffer'
import { useSubmissionPdf } from '../../composables/useSubmissionPdf'

const { pdfLink, exportSubmission, alertError } = vi.hoisted(() => ({
  pdfLink: vi.fn(),
  exportSubmission: vi.fn(),
  alertError: vi.fn(),
}))

vi.mock('~/api/forms', () => ({
  formsApi: { submissions: { pdfLink } },
}))

vi.mock('~/composables/usePdfExport', () => ({
  usePdfExport: () => ({ exportSubmission, exportForm: vi.fn() }),
}))

vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({
    error: alertError,
    success: vi.fn(),
    confirm: (_message: string, onConfirm: () => void) => onConfirm(),
  }),
}))

vi.mock('~/composables/query/forms/useFormSubmissions', () => ({
  useFormSubmissions: () => ({
    deleteSubmission: () => ({ mutateAsync: vi.fn().mockResolvedValue({ type: 'success' }), isPending: { value: false } }),
    deleteMultiSubmissions: () => ({ mutateAsync: vi.fn().mockResolvedValue({ type: 'success' }), isPending: { value: false } }),
  }),
}))

;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  t: (key: string) => key,
  locale: { value: 'he' },
})
;(globalThis as unknown as Record<string, unknown>).useAlert = () => ({
  error: alertError,
  success: vi.fn(),
  confirm: (_message: string, onConfirm: () => void) => onConfirm(),
})
;(globalThis as unknown as Record<string, unknown>).useAmplitude = () => ({ logEvent: vi.fn() })

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import RecordOperations from '../../components/open/components/RecordOperations.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import SubmissionCards from '../../components/open/tables/SubmissionCards.vue'

const form = { id: 42, slug: 'rental', layout_rtl: true, properties: [] }
const submissions = [
  { id: 7, created_at: '2026-07-29 10:49:00', name: 'Jane' },
  { id: 8, created_at: '2026-07-30 09:00:00', name: 'John' },
]

const stubs = {
  UButton: {
    template: '<button type="button" v-bind="$attrs" @click="$emit(\'click\', $event)"><slot />{{ label }}</button>',
    props: ['label', 'loading', 'icon'],
  },
  UTooltip: { template: '<div><slot /></div>' },
  UDropdownMenu: { name: 'UDropdownMenu', template: '<div><slot /></div>', props: ['items'] },
  UCheckbox: {
    template: '<input type="checkbox" :checked="modelValue" @change="$emit(\'update:modelValue\', !modelValue)" />',
    props: ['modelValue'],
    emits: ['update:modelValue'],
  },
  UIcon: { template: '<i />' },
  USkeleton: { template: '<div />' },
}

const mountOperations = (props = {}) => mount(RecordOperations, {
  props: { form, submissionId: 7, data: submissions, ...props },
  global: { stubs, mocks: { $t: (key: string) => key } },
})

const PdfDownloadHarness = defineComponent({
  props: ['form', 'submission'],
  setup(props) {
    const { download, isPending } = useSubmissionPdf()
    return { downloadPdf: () => download(props.form, props.submission), isPending }
  },
  template: '<button data-testid="submission-pdf-button" @click="downloadPdf">PDF</button>',
})

const mountPdfDownload = (props = {}) => mount(PdfDownloadHarness, {
  props: { form, submission: submissions[0], ...props },
  global: { stubs, mocks: { $t: (key: string) => key } },
})

beforeEach(() => {
  pdfLink.mockReset()
  exportSubmission.mockReset()
  alertError.mockReset()
  // jsdom has no object-URL implementation; the composable only needs the
  // handles it hands to the anchor and then revokes.
  ;(globalThis.URL as unknown as Record<string, unknown>).createObjectURL = vi.fn(() => 'blob:mock')
  ;(globalThis.URL as unknown as Record<string, unknown>).revokeObjectURL = vi.fn()
})

/** A successful PDF response from the signed download URL. */
const pdfResponse = () => ({
  ok: true,
  status: 200,
  headers: {
    get: (name: string) => (
      name.toLowerCase() === 'content-disposition'
        ? 'attachment; filename="rental-submission-7.pdf"'
        : null
    ),
  },
  blob: () => Promise.resolve(new Blob(['%PDF-1.4 pretend'], { type: 'application/pdf' })),
})

describe('per-submission PDF download', () => {
  it('mints a signed server URL and downloads it', async () => {
    pdfLink.mockResolvedValue({ type: 'success', url: 'https://api.test/signed.pdf' })
    const fetchMock = vi.fn().mockResolvedValue(pdfResponse())
    vi.stubGlobal('fetch', fetchMock)
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const wrapper = mountPdfDownload()
    await expect(wrapper.vm.downloadPdf()).resolves.toBe('download')

    expect(pdfLink).toHaveBeenCalledWith(42, 7)
    // Fetched, not navigated: the browser's download manager must never own
    // the outcome, or a server-side failure becomes a dead download with no
    // route back to the print fallback below.
    expect(fetchMock).toHaveBeenCalledWith('https://api.test/signed.pdf', { credentials: 'omit' })
    expect(click).toHaveBeenCalled()
    expect(exportSubmission).not.toHaveBeenCalled()
    click.mockRestore()
    vi.unstubAllGlobals()
  })

  it('prints instead when the signed URL answers 502', async () => {
    // The shape of the outage a customer reported: `pdf-link` succeeds, and the
    // render behind the signed URL then fails. Navigating an anchor at that URL
    // left them with "Site wasn't available" and a Resume button; the document
    // has to keep arriving by the print path instead.
    pdfLink.mockResolvedValue({ type: 'success', url: 'https://api.test/signed.pdf' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 502,
      headers: { get: () => null },
      blob: () => Promise.resolve(new Blob([])),
    }))

    const wrapper = mountPdfDownload()
    await wrapper.find('[data-testid="submission-pdf-button"]').trigger('click')
    await flushPromises()

    expect(exportSubmission).toHaveBeenCalledWith(form, submissions[0], { isRtl: true })
    expect(alertError).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('says why, and never prints, when a signed response was edited after signing (FORMY-PHP-4V)', async () => {
    // Printing in the browser would set the edited answers beside a signature
    // that covers only the original ones: the very PDF the server refused.
    pdfLink.mockResolvedValue({ type: 'success', url: 'https://api.test/signed.pdf' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      headers: { get: () => 'application/json' },
      json: () => Promise.resolve({ type: 'error', code: 'signed_response_amended', message: 'server copy' }),
    }))

    const wrapper = mountPdfDownload()
    const outcome = wrapper.vm.downloadPdf()

    await expect(outcome).rejects.toMatchObject({
      code: 'signed_response_amended',
      message: 'forms.submissions.pdf.amended_after_signing',
      data: { message: 'forms.submissions.pdf.amended_after_signing' },
    })
    expect(exportSubmission).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('still prints when a 409 is not the edited-after-signing refusal', async () => {
    pdfLink.mockResolvedValue({ type: 'success', url: 'https://api.test/signed.pdf' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      headers: { get: () => null },
      json: () => Promise.reject(new Error('not json')),
    }))
    exportSubmission.mockResolvedValue(undefined)

    const wrapper = mountPdfDownload()
    await expect(wrapper.vm.downloadPdf()).resolves.toBe('print')
    expect(exportSubmission).toHaveBeenCalledOnce()
    vi.unstubAllGlobals()
  })

  it('prints instead when the download is empty', async () => {
    pdfLink.mockResolvedValue({ type: 'success', url: 'https://api.test/signed.pdf' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      blob: () => Promise.resolve(new Blob([])),
    }))

    const wrapper = mountPdfDownload()
    await wrapper.find('[data-testid="submission-pdf-button"]').trigger('click')
    await flushPromises()

    expect(exportSubmission).toHaveBeenCalled()
    expect(alertError).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('falls back to browser print when the server pipeline is disabled', async () => {
    pdfLink.mockRejectedValue({ status: 404 })

    const wrapper = mountPdfDownload()
    await expect(wrapper.vm.downloadPdf()).resolves.toBe('print')

    expect(exportSubmission).toHaveBeenCalledWith(form, submissions[0], { isRtl: true })
    expect(alertError).not.toHaveBeenCalled()
  })

  it('does not save an HTML error page as a PDF', async () => {
    pdfLink.mockResolvedValue({ url: 'https://api.test/signed.pdf' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ...pdfResponse(),
      blob: () => Promise.resolve(new Blob(['<html>Unavailable</html>'], { type: 'text/html' })),
    }))
    const wrapper = mountPdfDownload()
    await expect(wrapper.vm.downloadPdf()).resolves.toBe('print')
    expect(exportSubmission).toHaveBeenCalledOnce()
    expect(URL.createObjectURL).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('prints an LTR form left-to-right instead of forcing the Hebrew default', async () => {
    // A form resource carries `layout_rtl`, never `is_rtl`; reading the wrong
    // name made every printed PDF RTL regardless of the author's choice.
    const ltrForm = { ...form, layout_rtl: false }
    pdfLink.mockRejectedValue({ status: 404 })

    const wrapper = mountPdfDownload({ form: ltrForm })
    await wrapper.find('[data-testid="submission-pdf-button"]').trigger('click')
    await flushPromises()

    expect(exportSubmission).toHaveBeenCalledWith(ltrForm, submissions[0], { isRtl: false })
  })

  it('rejects rather than reporting success when both paths fail', async () => {
    pdfLink.mockRejectedValue({ status: 500 })
    exportSubmission.mockImplementation(() => { throw new Error('no print') })

    const wrapper = mountPdfDownload()
    await expect(wrapper.vm.downloadPdf()).rejects.toThrow('forms.submissions.pdf.download_failed')

    expect(wrapper.vm.isPending(7)).toBe(false)
    expect(alertError).not.toHaveBeenCalled()
  })

  it('propagates asynchronous print failures to the export chooser', async () => {
    pdfLink.mockRejectedValue({ status: 500 })
    exportSubmission.mockRejectedValue(new Error('Printing unavailable'))
    const wrapper = mountPdfDownload()
    await expect(wrapper.vm.downloadPdf()).rejects.toThrow('forms.submissions.pdf.download_failed')
    expect(wrapper.vm.isPending(7)).toBe(false)
  })

  it('does not treat an unavailable response as a successful PDF export', async () => {
    const wrapper = mountPdfDownload({ submission: null })
    await expect(wrapper.vm.downloadPdf()).rejects.toThrow('forms.submissions.pdf.download_failed')
    expect(pdfLink).not.toHaveBeenCalled()
  })

  it('shares a pending delivery rather than reporting an early second success', async () => {
    let finish: (value: { url: string }) => void
    pdfLink.mockReturnValue(new Promise(resolve => { finish = resolve }))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(pdfResponse()))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const wrapper = mountPdfDownload()
    const first = wrapper.vm.downloadPdf()
    const second = wrapper.vm.downloadPdf()
    expect(second).toBe(first)
    await flushPromises()
    expect(pdfLink).toHaveBeenCalledOnce()
    finish!({ url: 'https://api.test/signed.pdf' })
    await expect(first).resolves.toBe('download')
    expect(wrapper.vm.isPending(7)).toBe(false)
    click.mockRestore()
    vi.unstubAllGlobals()
  })
})

describe('row actions', () => {
  it('opens the shared export chooser for the exact response', async () => {
    const wrapper = mountOperations()
    await wrapper.find('[data-testid="submission-export-button"]').trigger('click')
    expect(wrapper.emitted('export')?.[0]).toEqual([submissions[0]])
    expect(wrapper.findComponent({ name: 'FormExportModal' }).exists()).toBe(false)
  })

  it('delegates view and edit to the parent instead of owning a modal', async () => {
    const wrapper = mountOperations()

    await wrapper.find('[data-testid="submission-view-button"]').trigger('click')

    expect(wrapper.emitted('view')?.[0]).toEqual([submissions[0]])
    // One modal per row is what the parent table now avoids; the action bar
    // must not render one itself.
    expect(wrapper.findComponent({ name: 'ViewSubmissionModal' }).exists()).toBe(false)
  })

  it('hides destructive actions on a read-only workspace', () => {
    // Nothing in the overflow menu is available read-only, so the trigger
    // itself goes away rather than opening an empty menu.
    const readOnly = mountOperations({ canModify: false })

    expect(readOnly.find('[data-testid="submission-more-button"]').exists()).toBe(false)
    expect(readOnly.find('[data-testid="submission-export-button"]').exists()).toBe(true)
    expect(readOnly.find('[data-testid="submission-view-button"]').exists()).toBe(true)
  })

  it('keeps the overflow menu to actions that are not already buttons', () => {
    const items = mountOperations().findComponent({ name: 'UDropdownMenu' }).props('items')
    const labels = items.flat().map((item: { label: string }) => item.label)

    expect(labels).toEqual([
      'forms.submissions.actions.edit',
      'forms.submissions.actions.delete',
    ])
  })
})

describe('mobile submission cards', () => {
  const columns = [
    { id: 'name', header: 'Full name', type: 'text' },
    { id: 'created_at', header: 'Created at', type: 'date' },
  ]

  const mountCards = (props = {}) => mount(SubmissionCards, {
    props: { data: submissions, columns, form, ...props },
    global: { stubs, mocks: { $t: (key: string) => key } },
  })

  it('renders a card per submission', () => {
    expect(mountCards().findAll('[data-testid="submission-card"]')).toHaveLength(2)
  })

  it('shows the empty state instead of a blank list', () => {
    const wrapper = mountCards({ data: [] })

    expect(wrapper.findAll('[data-testid="submission-card"]')).toHaveLength(0)
    expect(wrapper.text()).toContain('forms.submissions.empty_state')
  })

  it('shares the table row-selection map, keyed by stable submission id', async () => {
    const wrapper = mountCards({ selection: {} })

    await wrapper.findAll('input[type="checkbox"]')[1].trigger('change')

    expect(wrapper.emitted('update:selection')?.[0]).toEqual([{ 8: true }])
  })

  it('lets read-only members select responses for export', async () => {
    const wrapper = mountCards({ canModify: false })
    await wrapper.findAll('input[type="checkbox"]')[0].trigger('change')
    expect(wrapper.emitted('update:selection')?.[0]).toEqual([{ 7: true }])
  })

  it('opens the detail modal when a card is tapped', async () => {
    const wrapper = mountCards()

    await wrapper.findAll('[data-testid="submission-card"]')[0].find('button').trigger('click')

    expect(wrapper.emitted('open')?.[0]).toEqual([submissions[0]])
  })

  it('lets controls inside a preview cell keep their own click', async () => {
    const wrapper = mountCards()
    const card = wrapper.findAll('[data-testid="submission-card"]')[0]

    // A row-action button lives inside the card; tapping it must not also open
    // the submission behind it.
    await card.find('[data-testid="submission-more-button"]').trigger('click')

    expect(wrapper.emitted('open')).toBeUndefined()
  })
})
