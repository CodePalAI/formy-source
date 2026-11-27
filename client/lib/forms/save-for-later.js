/**
 * "שמירה והמשך אחר כך": a respondent keeps a draft on the server and is
 * emailed a link that reopens it, answers and step, on any device, for 30
 * days. What the form manager, the renderers and the public page share.
 * The server side is ResumeLinks (api/app/Service/Forms/SaveForLater), and
 * docs/features/save-and-continue.mdx describes the behaviour.
 */
import { FormMode } from './FormModeStrategy.js'
import { isProtectedPreset } from './privacy-presets.js'
import { formPlanWorkspace, workspaceHasPlanFeature } from '../plan/feature-gates.js'
import { parseTimestamp } from '../timestamps.js'

export const RESUME_PARAM = 'resume'
export const RESUME_LINK_DAYS = 30

// A single-page form offers it from this many questions, a multi-step form
// always, and a one-question-per-screen form from this many screens. Shorter
// forms are finished in less time than the email takes.
export const LONG_FORM_QUESTIONS = 10
export const LONG_FOCUSED_FORM_QUESTIONS = 5

const TOKEN = /^[A-Za-z0-9]{40}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * The token in the mailed link's fragment (`#resume=…`). The fragment is
 * never sent by a browser, so the token stays out of request lines, access
 * logs and Referer headers.
 */
export function resumeTokenFromHash(hash) {
  if (typeof hash !== 'string' || !hash.includes(`${RESUME_PARAM}=`)) return null
  const token = new URLSearchParams(hash.replace(/^#/, '')).get(RESUME_PARAM)
  return TOKEN.test(token ?? '') ? token : null
}

/** The page's address with the link's fragment taken away. */
export function addressWithoutResume(location) {
  return `${location.pathname}${location.search}`
}

/** Set on <html> while a page opened from a resume link is still loading. */
export const RESUME_LINK_ATTRIBUTE = 'data-resume-link'

/**
 * An inline script for the top of the public form's <body>: it marks <html>
 * when the address carries a resume link, with the same test as
 * `resumeTokenFromHash`. The server cannot see the fragment, so it renders the
 * notice's loading state on every form that offers drafts, hidden by
 * css/app.css unless the mark is there. A page opened from a link then has the
 * notice's space from its first frame, and the form below it never moves.
 */
export function resumeLinkMarkScript() {
  return `(function(){try{var h=window.location.hash;if(h.indexOf('${RESUME_PARAM}=')>-1&&/${TOKEN.source}/.test(new URLSearchParams(h.replace(/^#/,'')).get('${RESUME_PARAM}')||''))document.documentElement.setAttribute('${RESUME_LINK_ATTRIBUTE}','')}catch(e){}})()`
}

const dateLocale = locale => (String(locale || '').toLowerCase().startsWith('en') ? 'en-GB' : 'he-IL')

/** "12 בנובמבר 2026": until when a link works. Empty for no date. */
export function formatLinkDate(value, locale) {
  const date = parseTimestamp(value)
  return date
    ? new Intl.DateTimeFormat(dateLocale(locale), { day: 'numeric', month: 'long', year: 'numeric' }).format(date)
    : ''
}

/** "12 בנובמבר, 14:30": when a draft was saved. Empty for no date. */
export function formatSavedMoment(value, locale) {
  const date = parseTimestamp(value)
  return date
    ? new Intl.DateTimeFormat(dateLocale(locale), {
      day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(date)
    : ''
}

/** "14:30": the time of day a draft was saved. Empty for no date. */
export function formatClockTime(value, locale) {
  const date = parseTimestamp(value)
  return date
    ? new Intl.DateTimeFormat(dateLocale(locale), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date)
    : ''
}

const isLayoutBlock = type => typeof type === 'string' && type.startsWith('nf-')

/** The questions a respondent answers: no layout blocks, computed or hidden fields. */
export function answerableFields(form) {
  return (form?.properties || []).filter(field => field?.id && !isLayoutBlock(field.type)
    && field.type !== 'computed' && field.hidden !== true)
}

/** Long enough that leaving and coming back is worth offering. */
export function isLongForm(form, pageCount = 1) {
  const questions = answerableFields(form).length
  if (questions === 0) return false
  if (form?.presentation_style === 'focused' && !form?.document_template) {
    return questions >= LONG_FOCUSED_FORM_QUESTIONS
  }
  return pageCount > 1 || questions >= LONG_FORM_QUESTIONS
}

/**
 * How this copy of the form offers it: `live` sends a real link, `preview`
 * shows the owner the same action without sending anything, and null hides
 * it (an edit, a prefill link, a sample or a read-only copy).
 *
 * A live form follows the server's word (`offers_save_for_later`: the
 * owner's switch, their plan, the privacy preset and no protected evidence).
 * A preview reads the working copy, so the switch shows the moment the owner
 * flips it.
 */
export function saveForLaterMode(form, mode) {
  if (!form) return null
  if (mode === FormMode.LIVE) return form.offers_save_for_later === true ? 'live' : null
  if (mode !== FormMode.PREVIEW && mode !== FormMode.TEST) return null
  const offered = form.save_for_later !== false
    && !isProtectedPreset(form)
    && form.signing_evidence_profile !== 'protected'
    && form.evidence?.profile !== 'protected'
    && !(Array.isArray(form.database_fields_update) && form.database_fields_update.length > 0)
    && workspaceHasPlanFeature(formPlanWorkspace(form, null), 'partial_submissions')
  return offered ? 'preview' : null
}

/** Whether the responses table, summary and export count in-progress rows. */
export function showsDraftResponses(form) {
  return form?.enable_partial_submissions === true || form?.has_saved_drafts === true
}

export function isEmailAddress(value) {
  return typeof value === 'string' && value.length <= 254 && EMAIL.test(value.trim())
}

/** Where the link goes unless the respondent says otherwise: the first email they gave. */
export function emailFromAnswers(form, answers) {
  for (const field of answerableFields(form)) {
    if (field.type !== 'email') continue
    const value = answers?.[field.id]
    if (isEmailAddress(value)) return value.trim()
  }
  return ''
}

const isFilled = value => value !== null && value !== undefined && value !== ''
  && !(Array.isArray(value) && value.length === 0)
  && !(typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0)

// What a field fills in for itself as it appears, before anyone answers it:
// an unticked box, a rating with no stars, a slider not yet moved. It is not
// an answer, and its arriving is not a change, so a page opened from a link
// never takes it for something the respondent typed.
const MOUNT_DEFAULTS = Object.freeze({ checkbox: false, rating: 0, slider: 0 })
const answered = (field, value) => isFilled(value)
  && !(Object.hasOwn(MOUNT_DEFAULTS, field?.type) && value === MOUNT_DEFAULTS[field.type])

const fieldIdsOfType = (form, type) => new Set((form?.properties || [])
  .filter(field => field?.id && field.type === type).map(field => field.id))

export function formHasSignature(form) {
  return fieldIdsOfType(form, 'signature').size > 0
}

export function hasSignatureAnswer(form, answers) {
  return [...fieldIdsOfType(form, 'signature')].some(id => isFilled(answers?.[id]))
}

export function hasFileAnswer(form, answers) {
  return [...fieldIdsOfType(form, 'files')].some(id => isFilled(answers?.[id]))
}

/** Whether the respondent has answered anything yet. */
export function hasAnyAnswer(form, answers) {
  return answerableFields(form).some(field => field.type !== 'signature' && answered(field, answers?.[field.id]))
}

/**
 * What a draft keeps: the answers, never a signature (or the stamp laid
 * under one). Both are captured again when the form is sent.
 */
export function draftAnswers(form, answers) {
  const signatures = fieldIdsOfType(form, 'signature')
  const kept = {}
  for (const [key, value] of Object.entries(answers || {})) {
    if (key === 'signature_stamps') continue
    kept[key] = signatures.has(key) ? null : value
  }
  return kept
}

// A stored file comes back from the server as a signed address and sits in
// a device's draft as its stored name; both end in the same name.
const fileName = value => (typeof value === 'string' ? value.split('?')[0].split('/').pop() : value)
const comparable = (field, value) => {
  if (!answered(field, value)) return null
  if (field.type === 'files') return (Array.isArray(value) ? value : [value]).map(item => fileName(item?.file_name ?? item?.url ?? item))
  return value
}

/** Whether two sets of answers say the same thing, signatures aside. */
export function sameAnswers(form, a, b) {
  return answerableFields(form).every(field => field.type === 'signature'
    || JSON.stringify(comparable(field, a?.[field.id])) === JSON.stringify(comparable(field, b?.[field.id])))
}

/**
 * Which answers a reopened draft starts from: the device's own draft or the
 * one the link names, whichever was saved last. The other is never dropped
 * in silence; it comes back as `other`, for the respondent to switch to.
 *
 * @param {Object} form
 * @param {{answers: Object, savedAt: number|null}} local - the draft this
 *   device held when the page opened
 * @param {{answers: Object, savedAt: string|null}} link - the draft the link opened
 * @returns {{use: 'link'|'device', same: boolean, other: null|{source: 'link'|'device', answers: Object, savedAt: string|null}}}
 */
export function reconcileResumedDraft(form, { local, link }) {
  const localAnswers = local?.answers || {}
  if (!hasAnyAnswer(form, localAnswers)) return { use: 'link', same: false, other: null }
  if (sameAnswers(form, localAnswers, link.answers)) return { use: 'device', same: true, other: null }
  const localAt = Number(local?.savedAt) || 0
  const linkAt = Date.parse(link?.savedAt ?? '') || 0
  const localSavedAt = localAt ? new Date(localAt).toISOString() : null
  if (localAt > linkAt) {
    return { use: 'device', same: false, other: { source: 'link', answers: link.answers, savedAt: link.savedAt ?? null } }
  }
  return { use: 'link', same: false, other: { source: 'device', answers: localAnswers, savedAt: localSavedAt } }
}
