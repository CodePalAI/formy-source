import { describe, it, expect, vi } from 'vitest'
import { buildEvidenceAnswerPayload, customCodeRunsOnForm, evidenceLevelLabelKey, evidenceStatusKey, isPageFramed, protectedSigningOffered, shouldSkipCustomSurfaceCode, showsEvidenceControls } from '../../../lib/signing/evidence.js'
import { createEvidenceCopyPoller } from '../../../lib/signing/evidence-copy-polling.js'

describe('recorded evidence level claims', () => {
  it('only labels completed protected requests as protected', () => {
    expect(evidenceLevelLabelKey({ profile: 'protected', status: 'completed' })).toBe('protected')
    for (const status of ['approval_recorded', 'processing', 'outcome_unknown', 'attention_required', undefined]) {
      expect(evidenceLevelLabelKey({ profile: 'protected', status })).toBe('pending')
    }
    for (const status of ['declined', 'expired', 'cancelled', 'superseded', 'failed']) {
      expect(evidenceLevelLabelKey({ profile: 'protected', status })).toBe('incomplete')
      expect(evidenceStatusKey(status)).toBe('ended')
    }
    expect(evidenceLevelLabelKey({ profile: 'standard', status: 'completed' })).toBe('standard')
    expect(evidenceLevelLabelKey(null)).toBe('standard')
  })
})

describe('evidence answer payload', () => {
  it('builds the protected payload including framed state', () => {
    expect(buildEvidenceAnswerPayload({ profile: 'protected', binding: 'bind', capacity_statement: 'I sign as representative' }, { capacityAcknowledged: true, framed: true })).toEqual({
      binding: 'bind',
      capacity_acknowledged: true,
      framed: true,
    })
  })

  it('omits evidence for standard submissions', () => {
    expect(buildEvidenceAnswerPayload({ profile: 'standard' })).toBeNull()
  })

  it('detects framed windows defensively', () => {
    const win = { self: {} }
    Object.defineProperty(win, 'top', { get: () => { throw new Error('cross origin') } })
    expect(isPageFramed(win)).toBe(true)
  })
})

describe('protected evidence custom code guard', () => {
  it('skips custom CSS and JS for protected forms', () => {
    expect(shouldSkipCustomSurfaceCode({ evidence: { profile: 'protected' } })).toBe(true)
    expect(shouldSkipCustomSurfaceCode({ evidence: { profile: 'standard' } })).toBe(false)
  })
})

describe('protected signing offer', () => {
  it('is offered only when the server says so', () => {
    expect(protectedSigningOffered({ protected_signing_offered: true })).toBe(true)
    expect(protectedSigningOffered({ protected_signing_offered: 'true' })).toBe(false)
    expect(protectedSigningOffered({})).toBe(false)
    expect(protectedSigningOffered(null)).toBe(false)
  })

  it('keeps controls for a form already opted in', () => {
    expect(showsEvidenceControls({}, { signing_evidence_profile: 'protected' })).toBe(true)
    expect(showsEvidenceControls({ protected_signing_offered: true }, { signing_evidence_profile: 'standard' })).toBe(true)
    expect(showsEvidenceControls({}, { signing_evidence_profile: 'standard' })).toBe(false)
    expect(showsEvidenceControls(null, null)).toBe(false)
  })
})

describe('custom code that runs on a form', () => {
  it('always counts CSS from the form or its workspace', () => {
    expect(customCodeRunsOnForm({ custom_css: 'p{}' }, {})).toBe(true)
    expect(customCodeRunsOnForm({}, { settings: { custom_css: 'p{}' } })).toBe(true)
    expect(customCodeRunsOnForm({ custom_css: '   ' }, { settings: { custom_css: '' } })).toBe(false)
  })

  it('counts JavaScript and code blocks only where they execute', () => {
    const script = { custom_code: '<script></script>' }
    const block = { properties: [{ type: 'nf-code', content: '<b>x</b>' }] }
    expect(customCodeRunsOnForm(script, {})).toBe(false)
    expect(customCodeRunsOnForm(block, {})).toBe(false)
    expect(customCodeRunsOnForm({ ...script, custom_domain: 'forms.example.test' }, {})).toBe(true)
    expect(customCodeRunsOnForm(block, { custom_domains: ['forms.example.test'] })).toBe(true)
    expect(customCodeRunsOnForm({}, { settings: { custom_code: '<script></script>' }, custom_domains: ['forms.example.test'] })).toBe(true)
    expect(customCodeRunsOnForm(script, { custom_domains: [null, ''] })).toBe(false)
    expect(customCodeRunsOnForm(script, {}, { selfHostedRunsCustomJs: true })).toBe(true)
    expect(customCodeRunsOnForm({ properties: [{ type: 'nf-code', content: ' ' }] }, {}, { selfHostedRunsCustomJs: true })).toBe(false)
  })
})

describe('copy panel polling state machine', () => {
  it('backs off until completion and then stops', async () => {
    vi.useFakeTimers()
    const states = [{ status: 'approval_recorded' }, { status: 'processing' }, { status: 'completed', files: { package: true } }]
    const fetchCopy = vi.fn(() => Promise.resolve(states.shift()))
    const onUpdate = vi.fn()
    const poller = createEvidenceCopyPoller({ fetchCopy, onUpdate })

    await poller.start()
    expect(fetchCopy).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2000)
    await Promise.resolve()
    expect(fetchCopy).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(3200)
    await Promise.resolve()
    expect(fetchCopy).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(15000)
    expect(fetchCopy).toHaveBeenCalledTimes(3)
    expect(onUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'completed' }))
    vi.useRealTimers()
  })

  it('stops on expired copy links', async () => {
    vi.useFakeTimers()
    const fetchCopy = vi.fn()
      .mockResolvedValueOnce({ status: 'processing' })
      .mockRejectedValueOnce({ status: 404 })
    const poller = createEvidenceCopyPoller({ fetchCopy })
    await poller.start()
    await vi.advanceTimersByTimeAsync(2000)
    await vi.advanceTimersByTimeAsync(15000)
    expect(fetchCopy).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })
})
