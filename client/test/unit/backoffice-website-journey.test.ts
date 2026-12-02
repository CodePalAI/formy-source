import { describe, expect, it } from 'vitest'
import {
  journeyDuration, readWebsiteJourney, readWebsiteReplay, safeJourneyPath, safeJourneyReferrer, safeJourneyText,
  WEBSITE_REPLAY_CSP, WEBSITE_REPLAY_SANDBOX,
} from '../../lib/backoffice/website-journey.js'

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`
const at = (number: number) => `2026-09-15T09:${String(number).padStart(2, '0')}:00Z`

function visit(number = 1) {
  return {
    id: id(number), path: '/forms/abc/show?secret=hidden', route: 'Form',
    form_label: 'Customer feedback', started_at: at(number), observed_at: at(number + 1),
    active_ms: 15_000, ended: true, provenance: 'before_login', click_count: 1,
    clicks: [{ id: id(number + 10), at: at(number), action: 'button' }],
    replay_status: 'ready', replay_segments: [{ id: 5, sequence: 0 }],
  }
}
function response() {
  return {
    data: [{
      id: id(100), started_at: at(1), last_observed_at: at(4),
      active_ms: 30_000, page_count: 2, device: 'Desktop', browser: 'Firefox',
      referrer: 'example.test', visits: [visit(3), visit(1)], has_more: true,
    }],
    meta: {
      current_page: 1, last_page: 2, total: 3, generated_at: at(20), retention_days: 90,
      summary: { sessions: 3, page_views: 8, active_ms: 120_000 },
      collection_enabled: true, replay_enabled: true,
    },
  }
}

describe('website journey read contract', () => {
  it('orders sessions newest first, visits oldest first, preserving total counts and truncation', () => {
    const input = response()
    input.data.push({ ...input.data[0], id: id(101), started_at: at(10) })
    const result = readWebsiteJourney(input)
    expect(result.data.map((session) => session.id)).toEqual([id(101), id(100)])
    expect(result.data[0].visits.map((v) => v.id)).toEqual([id(1), id(3)])
    expect(result.meta.summary.page_views).toBe(8)
    expect(result.data[0].has_more).toBe(true)
    expect(input.data[0].visits[0].id).toBe(id(3))
  })

  it.each([
    (input) => { input.meta.summary = {} },
    (input) => { input.meta.retention_days = 365 },
    (input) => { input.meta.generated_at = 'bad' },
    (input) => { input.meta.collection_enabled = 'yes' },
    (input) => { input.meta.error = 'Unavailable' },
    (input) => { input.meta.current_page = 2 },
    (input) => { input.data[0].visits[0].click_count = -1 },
    (input) => { input.data[0].visits[0].clicks[0].action = 'raw confidential label' },
    (input) => { input.data[0].visits[0].replay_status = 'unknown' },
    (input) => { input.data[0].visits[0].clicks_has_more = 1 },
    (input) => { input.data[0].visits[0].replay_segments_has_more = 1 },
    (input) => { input.meta.limits = { visits: 'unlimited' } },
    (input) => { input.data = Array.from({ length: 21 }, (_, i) => ({ ...input.data[0], id: id(i + 100) })) },
    (input) => { input.data[0].visits = Array.from({ length: 101 }, (_, i) => visit(i)) },
    (input) => {
      input.data[0].visits[0].clicks = Array.from({ length: 101 }, (_, i) => ({ id: id(i), at: at(1), action: 'button' }))
    },
    (input) => {
      input.data[0].visits[0].replay_segments = Array.from({ length: 121 }, (_, i) => ({ id: i + 1, sequence: i }))
    },
    (input) => { input.data = [null] },
  ])('rejects malformed or success-shaped error responses explicitly', (mutate) => {
    const input = response()
    mutate(input)
    expect(() => readWebsiteJourney(input)).toThrow('invalid_website_journey')
  })

  it('preserves server segment truncation and full-range totals instead of counting capped arrays', () => {
    const input = response()
    input.meta.limits = { sessions: 20, visits: 100, clicks: 100, replay_segments: 120 }
    input.data[0].visits[0].replay_segments_has_more = true
    input.data[0].page_count = 150
    const result = readWebsiteJourney(input)
    expect(result.data[0].visits[1].replay_segments_has_more).toBe(true)
    expect(result.data[0].page_count).toBe(150)
    expect(result.meta.summary).toEqual(input.meta.summary)
    expect(result.meta.limits).toEqual(input.meta.limits)
  })

  it('accepts absent legacy duration without converting it to zero', () => {
    const input = response()
    input.data[0].visits[0].active_ms = null
    expect(readWebsiteJourney(input).data[0].visits[1].active_ms).toBeNull()
    expect(journeyDuration(null)).toBeNull()
    expect(journeyDuration(65_000, 'en')).toBe('1:05')
    expect(journeyDuration(0, 'en')).toBe('0:00')
  })

  it('never exposes query strings, fragments, signing credentials or bidi controls', () => {
    expect(safeJourneyPath('/forms/abc?token=secret#secret')).toBe('/forms/abc')
    expect(safeJourneyPath('/sign/secret')).toBe('')
    expect(safeJourneyPath('//host.test/secret')).toBe('')
    expect(safeJourneyPath('javascript:alert(1)')).toBe('')
    expect(safeJourneyText('label\u202e\u0000')).toBe('label')
    expect(safeJourneyReferrer('https://user:secret@example.test/private?token=secret')).toBe('example.test')
    expect(safeJourneyReferrer('example.test/private')).toBe('example.test')
    expect(safeJourneyReferrer('javascript:alert(1)')).toBe('')
  })
})

function element(id: number, tagName: string, attributes = {}, childNodes: object[] = []) {
  return { type: 2, id, tagName, attributes, childNodes }
}
function recording(children: object[] = []) {
  return {
    data: {
      events: [
        { type: 4, timestamp: 1000, data: { href: 'https://secret.test/path?token=secret', width: 1000, height: 700 } },
        { type: 2, timestamp: 1001, data: { node: { type: 0, id: 1, childNodes: [
          element(2, 'html', {}, [element(3, 'head'), element(4, 'body', {}, children)]),
        ] }, initialOffset: { top: 0, left: 0 } } },
      ],
    },
  }
}

describe('hostile replay boundary', () => {
  it('plays standalone snapshots without optional Meta using a neutral schematic viewport', () => {
    const raw = recording([element(5, 'div', {}, [{ type: 3, id: 6, textContent: '***' }])])
    raw.data.events.shift()
    const result = readWebsiteReplay(raw)
    expect(result.events).toHaveLength(2)
    expect(result.events[0]).toEqual({
      type: 4, timestamp: 1001, data: { href: 'about:blank', width: 1024, height: 768 },
    })
    expect(JSON.stringify(result)).toContain('•••')
    expect(JSON.stringify(result)).toContain(WEBSITE_REPLAY_CSP)
    expect(raw.data.events).toHaveLength(1)
  })

  it('removes active content, URL attributes, style URLs, CSS, media and embedded documents', () => {
    const raw = recording([
      element(5, 'a', { href: 'javascript:alert(1)', target: '_top', onclick: 'alert(1)' }),
      element(6, 'img', { src: 'https://exfil.test', srcset: 'https://exfil.test/a 1x', rr_dataURL: 'secret' }),
      element(7, 'iframe', { srcdoc: '<script>parent.alert(1)</script>' }),
      element(8, 'script', {}, [{ type: 3, id: 80, textContent: 'parent.alert(1)' }]),
      element(9, 'style', { _cssText: '@import "https://exfil.test"' }),
      element(10, 'div', { style: 'width:200px;background-image:url(https://exfil.test);color:red', onload: 'alert(1)', id: 'secret' }),
      element(11, 'form', { action: '/admin/delete', method: 'post' }),
      element(12, 'input', { value: 'secret', name: 'secret', formaction: '/delete' }),
      element(13, 'meta', { 'http-equiv': 'refresh', content: '0;url=https://exfil.test' }),
      element(14, 'svg', {}, [element(140, 'animate', { attributeName: 'href', values: 'javascript:alert(1)' })]),
      { type: 3, id: 15, textContent: 'private customer answer' },
    ])
    const result = readWebsiteReplay(raw)
    const serialized = JSON.stringify(result)
    expect(serialized).not.toMatch(/exfil|secret|parent\.alert|onclick|formaction|srcdoc|javascript/)
    expect(serialized).toContain('width:200px;color:red')
    expect(serialized).toContain('••••••• •••••••• ••••••')
    expect(serialized).toContain(WEBSITE_REPLAY_CSP)
    expect(WEBSITE_REPLAY_SANDBOX).toBe('allow-same-origin')
    expect(WEBSITE_REPLAY_CSP).toContain("default-src 'none'")
    expect(WEBSITE_REPLAY_CSP).toContain("form-action 'none'")
    expect(raw.data.events[0].data.href).toContain('secret')
  })

  it('applies the same rules to incremental additions, attributes and text', () => {
    const raw = recording([element(5, 'div')])
    raw.data.events.push({
      type: 3, timestamp: 1002, data: {
        source: 0, removes: [],
        adds: [{ parentId: 4, nextId: null, node: element(6, 'img', { src: 'https://exfil.test' }) }],
        attributes: [{ id: 5, attributes: { src: 'https://exfil.test', style: '--x:url(https://exfil.test);width:10px' } }],
        texts: [{ id: 5, value: 'secret' }],
      },
    })
    expect(JSON.stringify(readWebsiteReplay(raw))).not.toMatch(/exfil|secret/)
    expect(JSON.stringify(readWebsiteReplay(raw))).toContain('width:10px')
  })

  it.each([1, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])('fails closed for unsupported incremental source %s', (source) => {
    const raw = recording()
    raw.data.events.push({ type: 3, timestamp: 1002, data: { source } })
    expect(() => readWebsiteReplay(raw)).toThrow('unsafe_website_replay')
  })

  it('blocks unsupported events, missing snapshot chains, oversized payloads and reserved node IDs', () => {
    expect(() => readWebsiteReplay({ data: { events: [
      { type: 3, timestamp: 1000, data: { source: 4, width: 10, height: 10 } },
      { type: 3, timestamp: 1001, data: { source: 4, width: 10, height: 10 } },
    ] } })).toThrow('unsafe_website_replay')
    const raw = recording([element(100_000_001, 'div')])
    expect(() => readWebsiteReplay(raw)).toThrow('unsafe_website_replay')
    expect(() => readWebsiteReplay(recording([{ type: 3, id: 5, textContent: 'a'.repeat(600_000) }]))).toThrow('unsafe_website_replay')
    const unknown = recording()
    unknown.data.events.push({ type: 6, timestamp: 1002, data: {} })
    expect(() => readWebsiteReplay(unknown)).toThrow('unsafe_website_replay')
  })
})
