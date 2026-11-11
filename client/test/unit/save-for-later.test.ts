import { describe, expect, it } from 'vitest'
import { FormMode } from '~/lib/forms/FormModeStrategy.js'
import {
  addressWithoutResume,
  draftAnswers,
  emailFromAnswers,
  formatLinkDate,
  hasAnyAnswer,
  hasFileAnswer,
  hasSignatureAnswer,
  isEmailAddress,
  isLongForm,
  reconcileResumedDraft,
  resumeTokenFromHash,
  sameAnswers,
  saveForLaterMode,
  showsDraftResponses,
} from '~/lib/forms/save-for-later.js'

const TOKEN = 'a'.repeat(20) + 'B'.repeat(10) + '0123456789'

const field = (id: string, type = 'text', extra: Record<string, unknown> = {}) => ({ id, name: id, type, ...extra })
const questions = (count: number) => Array.from({ length: count }, (_, i) => field(`q${i}`))

const basicPlan = { workspace: { features: { partial_submissions: true } } }
const freePlan = { workspace: { features: { partial_submissions: false } } }

describe('the resume link in the address', () => {
  it('reads a well-formed token from the fragment only', () => {
    expect(resumeTokenFromHash(`#resume=${TOKEN}`)).toBe(TOKEN)
    expect(resumeTokenFromHash(`#utm=x&resume=${TOKEN}`)).toBe(TOKEN)
  })

  it.each([
    ['', 'empty'],
    ['#resume=short', 'too short'],
    [`#resume=${TOKEN}x`, 'too long'],
    [`#resume=${TOKEN.slice(0, 39)}-`, 'not alphanumeric'],
    [`#other=${TOKEN}`, 'another parameter'],
  ])('ignores %s (%s)', (hash) => {
    expect(resumeTokenFromHash(hash)).toBeNull()
  })

  it('drops the fragment and keeps the path and query', () => {
    expect(addressWithoutResume({ pathname: '/forms/intake', search: '?lang=he', hash: `#resume=${TOKEN}` }))
      .toBe('/forms/intake?lang=he')
  })
})

describe('which forms offer it', () => {
  it('offers it on every multi-step form', () => {
    expect(isLongForm({ properties: questions(2) }, 2)).toBe(true)
  })

  it('offers it on a single page from ten questions', () => {
    expect(isLongForm({ properties: questions(9) }, 1)).toBe(false)
    expect(isLongForm({ properties: questions(10) }, 1)).toBe(true)
  })

  it('counts only questions a respondent answers', () => {
    const properties = [...questions(9), field('title', 'nf-text'), field('sum', 'computed'), field('secret', 'text', { hidden: true })]
    expect(isLongForm({ properties }, 1)).toBe(false)
  })

  it('offers it on a one-question-per-screen form from five questions', () => {
    expect(isLongForm({ presentation_style: 'focused', properties: questions(4) }, 4)).toBe(false)
    expect(isLongForm({ presentation_style: 'focused', properties: questions(5) }, 5)).toBe(true)
  })

  it('never offers it on a form without questions', () => {
    expect(isLongForm({ properties: [] }, 3)).toBe(false)
  })
})

describe('saveForLaterMode', () => {
  it('follows the server on a live form', () => {
    expect(saveForLaterMode({ offers_save_for_later: true }, FormMode.LIVE)).toBe('live')
    expect(saveForLaterMode({ offers_save_for_later: false, save_for_later: true, ...basicPlan }, FormMode.LIVE)).toBeNull()
  })

  it('shows a preview from the working copy when the plan allows it', () => {
    expect(saveForLaterMode({ save_for_later: true, ...basicPlan }, FormMode.PREVIEW)).toBe('preview')
    expect(saveForLaterMode({ save_for_later: true, ...basicPlan }, FormMode.TEST)).toBe('preview')
  })

  it.each([
    ['the plan lacks partial responses', { save_for_later: true, ...freePlan }],
    ['the owner switched it off', { save_for_later: false, ...basicPlan }],
    ['the protected questionnaire is on', { save_for_later: true, privacy_preset: 'protected', ...basicPlan }],
    ['signing evidence is protected', { save_for_later: true, signing_evidence_profile: 'protected', ...basicPlan }],
    ['the form updates a matching response', { save_for_later: true, database_fields_update: ['email'], ...basicPlan }],
  ])('hides the preview when %s', (_, form) => {
    expect(saveForLaterMode(form, FormMode.PREVIEW)).toBeNull()
  })

  it('hides it on an edit or a read-only copy', () => {
    expect(saveForLaterMode({ offers_save_for_later: true }, FormMode.EDIT)).toBeNull()
    expect(saveForLaterMode(null, FormMode.LIVE)).toBeNull()
  })
})

describe('the owner sees saved drafts', () => {
  it('shows in-progress rows when partials are collected or drafts were saved', () => {
    expect(showsDraftResponses({ enable_partial_submissions: true })).toBe(true)
    expect(showsDraftResponses({ has_saved_drafts: true })).toBe(true)
    expect(showsDraftResponses({ enable_partial_submissions: false, has_saved_drafts: false })).toBe(false)
    expect(showsDraftResponses(null)).toBe(false)
  })
})

describe('the email address', () => {
  it('accepts an ordinary address and refuses the rest', () => {
    expect(isEmailAddress('dana@example.co.il')).toBe(true)
    expect(isEmailAddress(' dana@example.co.il ')).toBe(true)
    expect(isEmailAddress('dana@example')).toBe(false)
    expect(isEmailAddress('dana example.com')).toBe(false)
    expect(isEmailAddress(`${'a'.repeat(250)}@x.co`)).toBe(false)
    expect(isEmailAddress(null)).toBe(false)
  })

  it('prefills the first valid email the respondent gave', () => {
    const form = { properties: [field('name'), field('work', 'email'), field('home', 'email')] }
    expect(emailFromAnswers(form, { name: 'Dana', work: 'not-an-address', home: ' dana@example.com ' })).toBe('dana@example.com')
    expect(emailFromAnswers(form, { name: 'Dana' })).toBe('')
  })
})

describe('what a draft keeps', () => {
  const form = { properties: [field('name'), field('sig', 'signature'), field('docs', 'files')] }

  it('never keeps a signature or the stamp laid under it', () => {
    const kept = draftAnswers(form, { name: 'Dana', sig: 'data:image/png;base64,AAAA', signature_stamps: { sig: { id: 1 } }, docs: ['a.pdf'] })
    expect(kept).toEqual({ name: 'Dana', sig: null, docs: ['a.pdf'] })
    expect(kept).not.toHaveProperty('signature_stamps')
  })

  it('does not count a signature alone as something to save', () => {
    expect(hasAnyAnswer(form, { sig: 'data:image/png;base64,AAAA' })).toBe(false)
    expect(hasSignatureAnswer(form, { sig: 'data:image/png;base64,AAAA' })).toBe(true)
    expect(hasAnyAnswer(form, { name: 'Dana' })).toBe(true)
    expect(hasAnyAnswer(form, { name: '', docs: [] })).toBe(false)
  })

  it('knows when files travel with the draft', () => {
    expect(hasFileAnswer(form, { docs: ['a.pdf'] })).toBe(true)
    expect(hasFileAnswer(form, { docs: [] })).toBe(false)
  })
})

describe('reconciling the link with this device', () => {
  const form = { properties: [field('name'), field('city'), field('sig', 'signature'), field('docs', 'files')] }
  const link = { answers: { name: 'From link', city: 'Haifa' }, savedAt: '2026-11-10T10:00:00.000Z' }

  it('uses the link when this device has nothing', () => {
    expect(reconcileResumedDraft(form, { local: { answers: {}, savedAt: null }, link }))
      .toEqual({ use: 'link', same: false, other: null })
  })

  it('treats the same answers as one draft, signatures aside', () => {
    const local = { answers: { name: 'From link', city: 'Haifa', sig: 'data:x' }, savedAt: Date.parse('2026-11-10T09:00:00Z') }
    expect(reconcileResumedDraft(form, { local, link })).toEqual({ use: 'device', same: true, other: null })
  })

  it('compares stored files by name, signed address or not', () => {
    const a = { docs: [{ file_name: 'scan.pdf' }] }
    const b = { docs: ['https://files.example/forms/1/scan.pdf?signature=abc'] }
    expect(sameAnswers(form, a, b)).toBe(true)
  })

  it('keeps the newer device draft and offers the link as the other', () => {
    const local = { answers: { name: 'Typed later' }, savedAt: Date.parse('2026-11-10T11:00:00Z') }
    expect(reconcileResumedDraft(form, { local, link })).toEqual({
      use: 'device', same: false, other: { source: 'link', answers: link.answers, savedAt: link.savedAt },
    })
  })

  it('opens the newer link and keeps the device draft as the other, never dropping it', () => {
    const local = { answers: { name: 'Older on device' }, savedAt: Date.parse('2026-11-10T08:00:00Z') }
    expect(reconcileResumedDraft(form, { local, link })).toEqual({
      use: 'link', same: false, other: { source: 'device', answers: local.answers, savedAt: '2026-11-10T08:00:00.000Z' },
    })
  })
})

describe('dates the respondent reads', () => {
  it('writes the link date in the form language', () => {
    expect(formatLinkDate('2026-12-10T10:00:00Z', 'he')).toContain('2026')
    expect(formatLinkDate('2026-12-10T10:00:00Z', 'en')).toMatch(/10 December 2026/)
    expect(formatLinkDate(null, 'he')).toBe('')
  })
})
