/**
 * The studio's audit trail as its page reads it (`pages/studio/audit.vue`).
 *
 * Rows come from `GET /studio/{workspace}/audit` and carry only what the
 * server lets through: who (a member by name, Formy staff as a role, the
 * system), what, on what, and how much. A question is a row that says it was
 * asked, where and how long it was, never what it said.
 */
import { fileSize } from '~/lib/studio/format'

export const AUDIT_GROUPS = ['uploads', 'downloads', 'requests', 'approvals', 'changes', 'settings']

export const AUDIT_GROUP_ICONS = {
  uploads: 'i-heroicons-arrow-up-tray',
  downloads: 'i-heroicons-arrow-down-tray',
  requests: 'i-heroicons-chat-bubble-left-right',
  approvals: 'i-heroicons-check-badge',
  changes: 'i-heroicons-arrow-path',
  settings: 'i-heroicons-cog-6-tooth',
}

const DELETIONS = ['studio.document.deleted', 'studio.template.deleted']

const SURFACES = ['library', 'template_describe', 'new_form']

const GRADES = ['green', 'yellow', 'red', 'unchanged']
// StudioProfile::KEYS, in its order; studio-audit.test.ts reads the PHP constant to keep the two equal.
const PROFILE_FIELDS = ['examples', 'protected_phrases', 'terms', 'equivalents', 'logo', 'logo_alt_he']

/** An action's locale key: dots nest in the locale files, so they become underscores. */
export function auditActionKey(action) {
  return `studio.audit.actions.${String(action ?? '').replace(/\./g, '_')}`
}

/** Where a row's subject opens: a form, a change or a template, unless the row removed it. */
export function auditTargetRoute(target, action) {
  if (!target?.id || DELETIONS.includes(action)) return null
  if (target.type === 'document') return { name: 'studio-documents-id', params: { id: target.id } }
  if (target.type === 'run') return { name: 'studio-runs-id', params: { id: target.id } }
  if (target.type === 'template') return { name: 'studio-templates-id', params: { id: target.id } }
  return null
}

/** Who acted, for the row: a member by name, otherwise their role. */
export function auditActorName(actor, t) {
  if (actor?.type === 'member' && actor.name) return actor.name
  return t(actor?.type === 'staff' ? 'studio.audit.actor.staff' : 'studio.audit.actor.system')
}

/**
 * What was done, said briefly: short phrases for one row's line, in the order
 * the CSV writes them. `t` is vue-i18n's; `count` formats a number for the
 * reader's locale.
 */
export function auditDetails(details, action, { t, count, locale = 'he' }) {
  const value = details && typeof details === 'object' ? details : {}
  const number = key => Number(value[key])
  const plural = (key, amount) => t(`studio.audit.details.${key}`, { count: count(amount) }, amount)
  const lines = []

  if (action === 'studio.exported' && value.kind === 'list') lines.push(t('studio.audit.details.list'))
  for (const key of ['documents', 'count']) {
    if (Number.isFinite(number(key))) lines.push(plural('forms', number(key)))
  }
  if (Number.isFinite(number('part')) && Number.isFinite(number('parts'))) {
    lines.push(t('studio.audit.details.part', { part: count(number('part')), parts: count(number('parts')) }))
  }
  if (['current', 'original'].includes(value.include)) lines.push(t(`studio.audit.details.include_${value.include}`))
  if (SURFACES.includes(value.surface)) lines.push(t(`studio.audit.details.surface_${value.surface}`))
  if (Number.isFinite(number('length'))) lines.push(plural('length', number('length')))
  if (typeof value.format === 'string' && value.format) lines.push(value.format.toUpperCase())
  if (Number.isFinite(number('size'))) lines.push(fileSize(number('size'), locale))
  for (const key of ['version', 'to_version']) {
    if (Number.isFinite(number(key))) lines.push(t('studio.audit.details.version', { number: number(key) }))
  }
  if (value.bulk === 'green') lines.push(t('studio.audit.details.bulk_green'))
  if (Number.isFinite(number('approved'))) lines.push(plural('approved', number('approved')))
  if (Number.isFinite(number('restored'))) lines.push(plural('restored', number('restored')))
  if (number('conflicts') > 0) lines.push(plural('conflicts', number('conflicts')))
  if (value.counts && typeof value.counts === 'object') {
    for (const grade of GRADES) {
      const amount = Number(value.counts[grade])
      if (amount > 0) lines.push(plural(`grade_${grade}`, amount))
    }
  }
  if (Array.isArray(value.fields)) {
    for (const field of PROFILE_FIELDS) {
      if (value.fields.includes(field)) lines.push(t(`studio.audit.details.field_${field}`))
    }
  }

  return lines
}

/** A date input's value (YYYY-MM-DD), or nothing when it is not one. */
export function auditDay(value) {
  const text = String(value ?? '').trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : undefined
}

/** The CSV's file name for a day (YYYY-MM-DD in the reader's timezone). */
export function auditFilename(prefix, now = new Date()) {
  const pad = value => String(value).padStart(2, '0')
  return `${prefix}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.csv`
}
