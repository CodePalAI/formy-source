import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { mount } from '@vue/test-utils'
import McpApprovalPreview from '~/components/mcp/McpApprovalPreview.vue'
import { MCP_EXPORT_FIELD_TYPES, MCP_EXPORT_PROVENANCES, MCP_EXPORT_OPERATORS, MCP_EXPORT_SCALARS } from '~/lib/mcp/approval-exports.js'
import { exportIdsPreviewFixture, exportPreviewFixture } from '../utils/mcp-export-fixtures'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

const wrappers = []
let language = 'he'
const messages = { en, he }
const fetch = vi.fn()
const localizedFormats = ['en', 'he'].flatMap(locale => ['csv', 'json', 'xlsx'].map(format => [locale, format]))
function render(preview) {
  const wrapper = mount(McpApprovalPreview, { props: { preview } })
  wrappers.push(wrapper)
  return wrapper
}
beforeEach(() => {
  language = 'he'
  fetch.mockReset()
  vi.stubGlobal('$fetch', fetch)
  vi.stubGlobal('useI18n', () => ({
    locale: ref(language),
    t: (key, params = {}) => {
      const value = key.split('.').reduce((value, part) => value?.[part], messages[language])
      return typeof value === 'string' ? value.replace(/\{(\w+)\}/g, (_, key) => String(params[key])) : key
    },
  }))
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe('Inert native export review', () => {
  it.each(localizedFormats)('shows exact frozen fields, typed filters, counts, provenance and capture lifetime in %s for %s', (locale, format) => {
    language = locale
    const preview = { ...exportPreviewFixture(), format }
    preview.definitions[2].name = '<img src=https://untrusted.example/pixel> טקסט\n<script>alert(1)</script>'
    preview.definitions[3].field_type = 'text'
    preview.selection.filters[0] = {
      operator: 'eq', field_id: 'score', value: { kind: 'text', value: '<a href="javascript:alert(1)">literal</a>' },
    }
    const wrapper = render(preview)
    const copy = messages[locale].mcp.approval
    expect(wrapper.text()).toContain(copy.operations.submissions_export)
    expect(wrapper.text()).toContain(copy.not_executed)
    expect(wrapper.text()).toContain(preview.definitions[2].name)
    expect(wrapper.text()).toContain(preview.selection.filters[0].value.value)
    expect(wrapper.text()).toContain(copy.export.fields_title)
    expect(wrapper.text()).toContain(copy.export.references_title)
    expect(wrapper.text()).toContain(copy.export.provenances.archived_definition)
    expect(wrapper.text()).toContain(copy.export.formats[format])
    expect(wrapper.text()).toContain(copy.export.profile_help[format])
    expect(wrapper.text()).toContain(copy.export.snapshot_help)
    expect(wrapper.text()).toContain(copy.export.one_file_help)
    expect(wrapper.text()).toContain(copy.export.expiry_help)
    expect(wrapper.text()).toContain(copy.export.access_help)
    for (const value of ['line_items::amount', 'score', '6144', '3600', preview.captured_at, preview.expires_no_later_than]) {
      expect(wrapper.text()).toContain(value)
    }
    expect(wrapper.findAll('time').map(time => time.attributes('datetime'))).toEqual([
      preview.selection.created_at.from, preview.selection.created_at.before, preview.captured_at, preview.expires_no_later_than,
    ])
    expect(wrapper.findAll('time bdi').every(value => value.attributes('dir') === 'ltr')).toBe(true)
    expect(wrapper.findAll('.border-s-2.ps-3').length).toBeGreaterThan(0)
    expect(wrapper.findAll('a,img,iframe,script,input,button')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('mcp.approval.export.')
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['csv', 'json', 'xlsx'])('shows an exact empty %s capture as a requested structured file, never a completed export or automatic no-op', format => {
    const wrapper = render({ ...exportPreviewFixture(), row_count: 0, redacted_cells: 0, format })
    expect(wrapper.text()).toContain(he.mcp.approval.export.empty_capture)
    expect(wrapper.text()).toContain(he.mcp.approval.export.formats[format])
    expect(wrapper.text()).toContain(he.mcp.approval.export.profile_help[format])
    expect(wrapper.text()).not.toContain(he.mcp.approval.consequences.no_change)
    expect(wrapper.find('[role=status]').exists()).toBe(false)
    expect(wrapper.findAll('a,button')).toHaveLength(0)
  })

  it('keeps all requested IDs in a native keyboard-accessible disclosure without fetching rows', async () => {
    const preview = exportIdsPreviewFixture()
    const wrapper = render(preview)
    const disclosure = wrapper.get('details')
    expect(disclosure.get('summary').text()).toContain('(2)')
    expect(disclosure.findAll('li bdi').map(node => node.text())).toEqual(['92', '91'])
    expect(disclosure.text()).toContain(he.mcp.approval.export.ids_help)
    disclosure.element.open = true
    await disclosure.trigger('toggle')
    expect(wrapper.text()).toContain(he.mcp.approval.export.no_order)
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([
    [{ kind: 'null' }, he.mcp.approval.values.null],
    [{ kind: 'text', value: '' }, he.mcp.approval.values.empty_text],
    [{ kind: 'boolean', value: false }, he.mcp.approval.values.false],
    [{ kind: 'decimal', value: '123456789012345678.000001' }, '123456789012345678.000001'],
    [{ kind: 'date', value: '2028-02-29' }, '2028-02-29'],
    [{ kind: 'timestamp', value: '2028-02-29T23:59:59Z' }, '2028-02-29T23:59:59Z'],
  ])('visibly distinguishes the exact typed filter literal %j', (value, label) => {
    const preview = exportPreviewFixture()
    preview.selection.filters[0].value = value
    const wrapper = render(preview)
    expect(wrapper.text()).toContain(label)
    expect(wrapper.text()).toContain(he.mcp.approval.export.scalar_kinds[value.kind])
    expect(wrapper.findAll('time bdi').every(node => node.attributes('dir') === 'ltr')).toBe(true)
  })

  it.each([
    { kind: 'submission_export' }, { renderer_version: 2 }, { effect: 'committed' },
    { definitions: [] }, { download_url: 'https://untrusted.example' }, { result: { state: 'available' } },
    { format: 'XLSX' }, { format: 'xlsx ' }, { format: 'xlsx\n' }, { format: 'xlsm' },
    { content_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  ])('rejects malformed, result or future shapes with a visible fixed error: %j', patch => {
    const wrapper = render({ ...exportPreviewFixture(), ...patch })
    expect(wrapper.get('[role=alert]').text()).toBeTruthy()
    expect(wrapper.findAll('details,dl,pre,code,img,a,button,input')).toHaveLength(0)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('localizes every qualified finite field type, origin, operator and scalar in both languages', () => {
    for (const copy of [en.mcp.approval, he.mcp.approval]) {
      expect(copy.operations.submissions_export).toBeTruthy()
      for (const format of ['csv', 'json', 'xlsx']) {
        expect(copy.export.formats[format]).toBeTruthy()
        expect(copy.export.profile_help[format]).toBeTruthy()
      }
      for (const value of MCP_EXPORT_FIELD_TYPES) expect(copy.export.field_types[value]).toBeTruthy()
      for (const value of MCP_EXPORT_PROVENANCES) expect(copy.export.provenances[value]).toBeTruthy()
      for (const value of MCP_EXPORT_OPERATORS) expect(copy.export.operators[value]).toBeTruthy()
      for (const value of MCP_EXPORT_SCALARS) expect(copy.export.scalar_kinds[value]).toBeTruthy()
    }
  })
})
