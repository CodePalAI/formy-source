import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import he from '~/i18n/lang/he.json'
import en from '~/i18n/lang/en.json'

const apiService = vi.hoisted(() => ({
  get: vi.fn(() => Promise.resolve({})),
  post: vi.fn(() => Promise.resolve({})),
}))

vi.mock('~/api/base', () => ({ apiService }))

const { studioApi } = await import('~/api/studio')
const {
  AUDIT_GROUPS,
  AUDIT_GROUP_ICONS,
  auditActionKey,
  auditActorName,
  auditDay,
  auditDetails,
  auditFilename,
  auditTargetRoute,
} = await import('~/lib/studio/audit')

/** Every action the API's audit view returns (StudioAuditLog::GROUPS). */
const ACTIONS = [
  'studio.document.uploaded',
  'studio.document.downloaded',
  'studio.exported',
  'studio.chat.asked',
  'studio.run.created',
  'studio.run.approved',
  'studio.run.item_approved',
  'studio.run.item_rejected',
  'studio.run.executed',
  'studio.run.rolled_back',
  'studio.document.rolled_back',
  'studio.document.deleted',
  'studio.document.imported_as_form',
  'studio.library.cloned',
  'studio.history.hidden',
  'studio.template.saved',
  'studio.template.deleted',
  'studio.check.created',
  'studio.check.removed',
  'studio.profile.updated',
]

const DETAIL_KEYS = [
  'list', 'forms', 'part', 'include_current', 'include_original', 'surface_library', 'surface_template_describe',
  'surface_new_form', 'length', 'version', 'bulk_green', 'approved', 'restored', 'conflicts',
  'grade_green', 'grade_yellow', 'grade_red', 'grade_unchanged',
  'field_examples', 'field_protected_phrases', 'field_terms', 'field_equivalents', 'field_logo', 'field_logo_alt_he',
]

/**
 * The profile keys the API records on `studio.profile.updated` and names in its CSV: StudioProfile::KEYS,
 * read from the PHP so a key added there without a label here fails this test instead of vanishing from the page.
 */
const STUDIO_PROFILE = readFileSync(resolve(__dirname, '../../../api/app/Service/Studio/StudioProfile.php'), 'utf-8')

function serverProfileConstant(name: string): string[] {
  const block = STUDIO_PROFILE.match(new RegExp(`public const ${name} = \\[([\\s\\S]*?)\\];`))?.[1] ?? ''
  return [...block.matchAll(/\.\.\.self::([A-Z_]+)|'([a-z_]+)'/g)].flatMap(match => (match[1] ? serverProfileConstant(match[1]) : [match[2]]))
}

function lookup(bundle: Record<string, unknown>, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), bundle)
}

/** A stand-in for vue-i18n's `t`: the key with its parameters, and the branch a count picks. */
function t(key: string, params: Record<string, unknown> = {}, plural?: number): string {
  const suffix = Object.entries(params).map(([name, value]) => `${name}=${value}`).join(',')
  return `${key}${plural === undefined ? '' : `#${plural}`}${suffix ? `(${suffix})` : ''}`
}

const count = (value: number) => new Intl.NumberFormat('en-US').format(value)

describe('studio audit API client', () => {
  beforeEach(() => {
    Object.values(apiService).forEach(fn => fn.mockClear())
  })

  it('lists the trail with only the filters that were chosen', () => {
    studioApi.audit.list(12, { group: 'uploads', actor_id: undefined, from: '2026-11-01', to: '', page: 2 })

    expect(apiService.get).toHaveBeenCalledWith('/studio/12/audit', expect.objectContaining({
      query: { group: 'uploads', from: '2026-11-01', page: 2 },
    }))
  })

  it('downloads the CSV as a blob, never retried or cached', () => {
    studioApi.audit.exportCsv(12, { group: null, actor_id: 7, locale: 'he' })

    expect(apiService.get).toHaveBeenCalledWith('/studio/12/audit/export', {
      query: { actor_id: 7, locale: 'he' }, responseType: 'blob', cache: 'no-store', retry: 0,
    })
  })
})

describe('studio audit rows', () => {
  it('has a label for every group, action and actor role, and every detail phrase, in Hebrew and English', () => {
    const keys = [
      ...AUDIT_GROUPS.map(group => `studio.audit.groups.${group}`),
      ...ACTIONS.map(auditActionKey),
      ...['staff', 'system'].map(role => `studio.audit.actor.${role}`),
      ...DETAIL_KEYS.map(key => `studio.audit.details.${key}`),
      'studio.nav.audit',
    ]
    const missing = keys.flatMap(key => [
      typeof lookup(he, key) === 'string' ? null : `he:${key}`,
      typeof lookup(en, key) === 'string' ? null : `en:${key}`,
    ]).filter(Boolean)

    expect(missing).toEqual([])
    expect(Object.keys(AUDIT_GROUP_ICONS).sort()).toEqual([...AUDIT_GROUPS].sort())
  })

  it('turns an action into its locale key', () => {
    expect(auditActionKey('studio.run.item_approved')).toBe('studio.audit.actions.studio_run_item_approved')
  })

  it('links a form, a change and a template, unless the row removed it', () => {
    expect(auditTargetRoute({ type: 'document', id: 'd1' }, 'studio.document.downloaded'))
      .toEqual({ name: 'studio-documents-id', params: { id: 'd1' } })
    expect(auditTargetRoute({ type: 'run', id: 'r1' }, 'studio.run.created'))
      .toEqual({ name: 'studio-runs-id', params: { id: 'r1' } })
    expect(auditTargetRoute({ type: 'template', id: 't1' }, 'studio.template.saved'))
      .toEqual({ name: 'studio-templates-id', params: { id: 't1' } })
    expect(auditTargetRoute({ type: 'document', id: 'd1' }, 'studio.document.deleted')).toBeNull()
    expect(auditTargetRoute({ type: 'turn', id: null }, 'studio.chat.asked')).toBeNull()
    expect(auditTargetRoute(null, 'studio.exported')).toBeNull()
  })

  it('names a member, and Formy staff and the system only by role', () => {
    expect(auditActorName({ type: 'member', name: 'דנה לוי', id: 4 }, t)).toBe('דנה לוי')
    expect(auditActorName({ type: 'staff', name: null, id: null }, t)).toBe('studio.audit.actor.staff')
    expect(auditActorName({ type: 'system', name: null, id: null }, t)).toBe('studio.audit.actor.system')
    expect(auditActorName(undefined, t)).toBe('studio.audit.actor.system')
  })

  it('says what was done in the order the CSV writes it', () => {
    expect(auditDetails({ kind: 'list', documents: 1200 }, 'studio.exported', { t, count })).toEqual([
      'studio.audit.details.list',
      'studio.audit.details.forms#1200(count=1,200)',
    ])
    expect(auditDetails({ documents: 2000, part: 2, parts: 3, include: 'current' }, 'studio.exported', { t, count })).toEqual([
      'studio.audit.details.forms#2000(count=2,000)',
      'studio.audit.details.part(part=2,parts=3)',
      'studio.audit.details.include_current',
    ])
    expect(auditDetails({ surface: 'new_form', length: 1 }, 'studio.chat.asked', { t, count })).toEqual([
      'studio.audit.details.surface_new_form',
      'studio.audit.details.length#1(count=1)',
    ])
    expect(auditDetails({ bulk: 'green', approved: 14 }, 'studio.run.item_approved', { t, count })).toEqual([
      'studio.audit.details.bulk_green',
      'studio.audit.details.approved#14(count=14)',
    ])
    expect(auditDetails({ counts: { green: 2, yellow: 0, red: 1 } }, 'studio.run.executed', { t, count })).toEqual([
      'studio.audit.details.grade_green#2(count=2)',
      'studio.audit.details.grade_red#1(count=1)',
    ])
    expect(auditDetails({ restored: 3, conflicts: 0 }, 'studio.run.rolled_back', { t, count })).toEqual([
      'studio.audit.details.restored#3(count=3)',
    ])
    expect(auditDetails({ format: 'pdf', version: 4 }, 'studio.document.downloaded', { t, count })).toEqual([
      'PDF',
      'studio.audit.details.version(number=4)',
    ])
    // A profile change names its lists in the profile's order, and nothing it does not know.
    expect(auditDetails({ fields: ['terms', 'examples', 'other'] }, 'studio.profile.updated', { t, count })).toEqual([
      'studio.audit.details.field_examples',
      'studio.audit.details.field_terms',
    ])
    // An organisation's setup copies the names in Hebrew and Arabic with the rest of the profile.
    expect(auditDetails({ fields: ['logo', 'equivalents', 'terms'] }, 'studio.profile.updated', { t, count })).toEqual([
      'studio.audit.details.field_terms',
      'studio.audit.details.field_equivalents',
      'studio.audit.details.field_logo',
    ])
    expect(auditDetails(null, 'studio.document.uploaded', { t, count })).toEqual([])
  })

  it('names every profile key the API records, in its order and in both languages', () => {
    const keys = serverProfileConstant('KEYS')

    expect(keys).toEqual(expect.arrayContaining([...serverProfileConstant('EDITABLE'), 'equivalents', 'logo']))
    expect(auditDetails({ fields: [...keys].reverse() }, 'studio.profile.updated', { t, count }))
      .toEqual(keys.map(key => `studio.audit.details.field_${key}`))
    for (const [name, bundle] of [['he', he], ['en', en]] as const) {
      for (const key of keys) {
        expect(lookup(bundle as Record<string, unknown>, `studio.audit.details.field_${key}`), `${name} field_${key}`).toEqual(expect.any(String))
      }
    }
  })

  it('reads a date input, and names the CSV for the day', () => {
    expect(auditDay('2026-11-03')).toBe('2026-11-03')
    expect(auditDay('')).toBeUndefined()
    expect(auditDay('3/11/2026')).toBeUndefined()
    expect(auditFilename('studio-activity-log', new Date(2026, 0, 5, 9))).toBe('studio-activity-log-2026-01-05.csv')
  })
})
