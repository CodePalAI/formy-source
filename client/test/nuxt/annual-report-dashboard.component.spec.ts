// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import AnnualReportDetails from '../../components/annual-report/AnnualReportDetails.vue'
import AnnualReportSignaturePlacement from '../../components/annual-report/AnnualReportSignaturePlacement.vue'

vi.stubGlobal('useI18n', () => ({
  t: (key: string) => ({ 'annual_report.events.request_created': 'הבקשה נוצרה' } as Record<string, string>)[key] ?? key,
  locale: { value: 'he' },
}))
vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({
    t: (key: string) => ({ 'annual_report.events.request_created': 'הבקשה נוצרה' } as Record<string, string>)[key] ?? key,
    locale: { value: 'he' },
  }),
}))

const stubs = {
  UBadge: { template: '<span><slot /></span>' },
  UButton: { props: ['to'], emits: ['click'], template: '<button @click="$emit(`click`)"><slot /></button>' },
}

const detail = {
  id: '9b1c0b5e-1111-4111-8111-111111111111',
  client_name: 'ישראלה ישראלי',
  client_email: 'client@example.test',
  client_phone_masked: null,
  tax_year: 2025,
  status: 'signed',
  identity_method: 'otp',
  file_name: 'report.pdf',
  page_count: 12,
  created_at: '2026-10-17T10:00:00Z',
  sent_at: '2026-10-17T10:00:00Z',
  expires_at: '2026-11-16T10:00:00Z',
  signed_at: '2026-10-17T11:00:00Z',
  form: { id: 1, slug: 'abc', title: 'דוח שנתי' },
  submission_id: 5,
  signed_pdf_available: true,
  source_sha256: 'a'.repeat(64),
  created_by: { name: 'דנה כהן', email: 'dana@example.test' },
  created_ip: '203.0.113.7',
  sent_ip: '203.0.113.8',
  attestation: {
    identification: 'prior_acquaintance', contact_ownership: true, sms_consent: false,
    statement_sha256: 'b'.repeat(64), attested_at: '2026-10-17T10:00:00Z', attested_by: { name: 'דנה כהן', email: 'dana@example.test' },
  },
  identity_verification: { methods: ['email_otp'], verified_at: '2026-10-17T10:30:00Z', ip: '198.51.100.2' },
  read_confirmation: { confirmed_at: '2026-10-17T10:40:00Z', ip: '198.51.100.2' },
  events: [
    { seq: 0, type: 'request_created', actor: 'representative', at: '2026-10-17T10:00:00.000000Z', ip: '203.0.113.7', meta: { file_name: 'report.pdf' }, hash: 'c'.repeat(64) },
    { seq: 1, type: 'code_failed', actor: 'signer', at: '2026-10-17T10:29:00.000000Z', ip: '198.51.100.2', meta: { reason: 'invalid_code' }, hash: 'd'.repeat(64) },
  ],
  event_log: { intact: true, event_count: 2, chain_tip: 'd'.repeat(64), broken_at: null },
  document_integrity: 'intact',
  signed_pdf: { available: true, sha256: 'e'.repeat(64), status: 'verified' },
  copies: { signer: { sent_at: '2026-10-17T11:01:00Z' }, representative: { sent_at: '2026-10-17T11:01:00Z' } },
}

describe('annual report details', () => {
  it('shows the signing path, the attestation and the event log with both IP addresses', () => {
    const wrapper = mount(AnnualReportDetails, { props: { request: detail }, global: { stubs } })
    const text = wrapper.text()

    expect(text).toContain('דנה כהן · dana@example.test')
    expect(text).toContain('203.0.113.7')
    expect(text).toContain('203.0.113.8')
    expect(text).toContain('היכרות מוקדמת (זיהוי חלופי)')
    expect(text).toContain('קוד חד-פעמי שנשלח בדוא"ל')
    expect(text).toContain('הבקשה נוצרה')
    expect(text).toContain('reason: invalid_code')
    expect(text).toContain('יומן האירועים שלם: 2 רשומות')
    expect(text).toContain('הקובץ בטופס זהה לקובץ שנשלח ללקוח')
    expect(text).not.toContain('שליחה מחדש')
  })

  it('says plainly when the log or the document no longer match', () => {
    const broken = { ...detail, status: 'verified', document_integrity: 'changed', event_log: { intact: false, event_count: 2, chain_tip: null, broken_at: 1 } }
    const wrapper = mount(AnnualReportDetails, { props: { request: broken }, global: { stubs } })

    expect(wrapper.text()).toContain('יומן האירועים נפגע ברשומה 2')
    expect(wrapper.text()).toContain('הקובץ בטופס שונה מהקובץ שנשלח ללקוח')
    expect(wrapper.text()).toContain('שליחה מחדש')
  })

  it('names the colleague who sent the link again beside their own IP, and keeps the creator', () => {
    const resent = { ...detail, sent_by: { name: 'יוסי לוי', email: 'yossi@example.test' }, sent_ip: '192.0.2.44' }
    const wrapper = mount(AnnualReportDetails, { props: { request: resent }, global: { stubs } })
    const rows = wrapper.findAll('dl > div').map(row => row.text())

    expect(rows).toContain('יוצר המסמךדנה כהן · dana@example.test')
    expect(rows).toContain('השולחיוסי לוי · yossi@example.test')
    expect(rows).toContain('כתובת ה-IP של השולח192.0.2.44')
  })
})

describe('signature placement', () => {
  it('centres the box on a click and keeps it inside the page', async () => {
    const wrapper = mount(AnnualReportSignaturePlacement, {
      props: { pdf: null, page: 1, pageCount: 3, box: { x: 0.06, y: 0.84, width: 0.34, height: 0.09 } },
      global: { stubs },
    })
    const surface = wrapper.get('.cursor-crosshair')
    Object.defineProperty(surface.element, 'getBoundingClientRect', {
      value: () => ({ left: 0, top: 0, width: 100, height: 140 }),
    })

    await surface.trigger('click', { clientX: 99, clientY: 139 })
    expect(wrapper.emitted('update:box')?.[0]?.[0]).toEqual({ x: 0.66, y: 0.91, width: 0.34, height: 0.09 })

    await surface.trigger('click', { clientX: 50, clientY: 70 })
    expect(wrapper.emitted('update:box')?.[1]?.[0]).toEqual({ x: 0.33, y: 0.455, width: 0.34, height: 0.09 })
  })

  it('moves between pages within the report', async () => {
    const wrapper = mount(AnnualReportSignaturePlacement, {
      props: { pdf: null, page: 3, pageCount: 3, box: { x: 0, y: 0, width: 0.3, height: 0.1 } },
      global: { stubs },
    })
    await wrapper.findAll('button')[0].trigger('click')
    expect(wrapper.emitted('update:page')?.[0]).toEqual([2])
  })
})
