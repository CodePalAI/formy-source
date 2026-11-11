import { describe, it, expect } from 'vitest'
import {
  auditActionLabel,
  auditActorTypeLabel,
  auditCategoryColor,
  auditCategoryLabel,
  auditDateTime,
  auditDeviceLabel,
  auditDuration,
  auditShortUrl,
  auditDayOffset,
  auditFilterParams,
  auditMetaText,
  auditRelativeTime,
  auditRoleLabel,
  auditStatusLabel,
  auditTargetLink,
  auditTargetTypeLabel,
  auditEnumKey,
  matchAuditTargetType,
  normalizeAuditTargetType,
  zonedDayBoundary,
  zonedDateInput,
} from '../../lib/backoffice/audit.js'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * A stand-in for vue-i18n's `t`: resolves against the real locale file and,
 * exactly like vue-i18n, hands the key straight back when nothing matches.
 */
function translator(messages: Record<string, unknown>) {
  return (key: string): string => {
    const resolved = key.split('.').reduce<unknown>((node, segment) => {
      if (node && typeof node === 'object' && segment in (node as Record<string, unknown>)) {
        return (node as Record<string, unknown>)[segment]
      }
      return undefined
    }, messages)

    return typeof resolved === 'string' ? resolved : key
  }
}

const t = translator(he)
const tEn = translator(en)

describe('audit enum labelling', () => {
  it('normalises dotted action keys so vue-i18n does not read them as nesting', () => {
    expect(auditEnumKey('admin.user.email_verified')).toBe('admin_user_email_verified')
    expect(auditEnumKey('disable.two-factor.authentication')).toBe('disable_two_factor_authentication')
    expect(auditEnumKey(null)).toBe('')
  })

  it('translates the actions, statuses, roles and target types the API emits', () => {
    expect(auditActionLabel(t, 'admin.user.email_verified')).toBe(he.admin.backoffice.audit.action_admin_user_email_verified)
    expect(auditStatusLabel(t, 'failure')).toBe(he.admin.backoffice.audit.status_failure)
    expect(auditRoleLabel(t, 'moderator')).toBe(he.admin.backoffice.audit.role_moderator)
    expect(auditTargetTypeLabel(t, 'App\\Models\\Forms\\Form')).toBe(he.admin.backoffice.audit.target_form)
  })

  /**
   * The regression this file exists for. A previous round shipped
   * `admin.backoffice.audit.status_failed` rendered literally into the table,
   * because the API returned a status the translations did not know about.
   * Every enum on this screen has to degrade to something readable instead.
   */
  it.each([
    ['action', auditActionLabel, 'admin.user.frobnicated'],
    ['status', auditStatusLabel, 'failed'],
    ['actor_role', auditRoleLabel, 'superuser'],
    ['target_type', auditTargetTypeLabel, 'App\\Models\\Billing\\Invoice'],
  ])('degrades an unknown %s instead of leaking a raw key', (_field, label, value) => {
    for (const translate of [t, tEn]) {
      const rendered = label(translate, value)

      expect(rendered).not.toContain('admin.backoffice')
      expect(rendered).not.toContain('_')
      expect(rendered.length).toBeGreaterThan(0)
    }
  })

  it('renders the em dash for an absent enum value rather than an empty cell', () => {
    expect(auditStatusLabel(t, null)).toBe('—')
    expect(auditTargetTypeLabel(t, '')).toBe('—')
    expect(auditActionLabel(t, undefined)).toBe('—')
  })

  it('resolves every target type the endpoint can report', () => {
    for (const [raw, key] of [
      ['user', 'target_user'],
      ['User', 'target_user'],
      ['App\\Models\\User', 'target_user'],
      ['App\\Models\\Forms\\Form', 'target_form'],
      ['Workspace', 'target_workspace'],
      ['Subscription', 'target_subscription'],
    ] as const) {
      expect(auditTargetTypeLabel(t, raw)).toBe((he.admin.backoffice.audit as Record<string, string>)[key])
    }
  })
})

describe('audit date boundaries', () => {
  it('cuts the day on the timezone the console renders in, not on UTC', () => {
    // Israel is UTC+3 in July, so the local day starts at 21:00 the day before.
    expect(zonedDayBoundary('2026-07-30')).toBe('2026-07-29T21:00:00.000Z')
    expect(zonedDayBoundary('2026-07-30', { endOfDay: true })).toBe('2026-07-30T20:59:59.999Z')
  })

  it('handles the winter offset, so a January range is not shifted by an hour', () => {
    expect(zonedDayBoundary('2026-01-15')).toBe('2026-01-14T22:00:00.000Z')
    expect(zonedDayBoundary('2026-01-15', { endOfDay: true })).toBe('2026-01-15T21:59:59.999Z')
  })

  it('lands on the right side of the spring-forward transition', () => {
    // Israel moves to UTC+3 on 2026-03-27.
    expect(zonedDayBoundary('2026-03-27')).toBe('2026-03-26T22:00:00.000Z')
    expect(zonedDayBoundary('2026-03-27', { endOfDay: true })).toBe('2026-03-27T20:59:59.999Z')
  })

  it('ignores anything that is not a plain calendar day', () => {
    expect(zonedDayBoundary('')).toBe('')
    expect(zonedDayBoundary(null)).toBe('')
    expect(zonedDayBoundary('yesterday')).toBe('')
    expect(zonedDayBoundary('2026-13-40')).not.toBe('')
  })

  it('round-trips an instant back to the day it fell on locally', () => {
    // 20:30 UTC is already the next day in Israel.
    expect(zonedDateInput('2026-07-29T20:30:00Z')).toBe('2026-07-29')
    expect(zonedDateInput('2026-07-29T21:30:00Z')).toBe('2026-07-30')
    expect(zonedDateInput('not a date')).toBe('')
  })

  it('offsets whole days for the range presets', () => {
    const now = Date.parse('2026-07-30T09:00:00Z')

    expect(auditDayOffset(0, { now })).toBe('2026-07-30')
    expect(auditDayOffset(6, { now })).toBe('2026-07-24')
    expect(auditDayOffset(29, { now })).toBe('2026-07-01')
  })
})

describe('audit filter params', () => {
  it('drops the "any" sentinel for selects but not for free text', () => {
    const params = auditFilterParams({
      q: 'all',
      actor_id: 'all',
      actor_role: 'all',
      action: 'all',
      target_type: 'all',
      status: 'all',
      target_id: '',
      sort: 'newest',
      page: 1,
      per_page: 50,
    })

    expect(params).toEqual({ q: 'all', sort: 'newest', page: 1, per_page: 50 })
  })

  it('sends the chosen days as the instants that bound them', () => {
    const params = auditFilterParams({ from: '2026-07-01', to: '2026-07-31' })

    expect(params.from).toBe('2026-06-30T21:00:00.000Z')
    expect(params.to).toBe('2026-07-31T20:59:59.999Z')
  })

  it('never forwards a half-typed date to the endpoint', () => {
    const params = auditFilterParams({ from: '2026-07', to: '' })

    expect(params.from).toBeUndefined()
    expect(params.to).toBeUndefined()
  })

  it('trims a padded deep-link value instead of sending it as a filter', () => {
    // `?target_id=%20%20` is filtered from the operator's point of view and not
    // from the endpoint's, which trims it away — so the two have to agree.
    expect(auditFilterParams({ target_id: '  ', q: '   ' })).toEqual({})
    expect(auditFilterParams({ target_id: ' 42 ', q: ' cache ' })).toEqual({ target_id: '42', q: 'cache' })
  })

  it('keeps every filter that does narrow the query', () => {
    const params = auditFilterParams({
      q: 'moderator',
      actor_id: '41',
      actor_role: 'moderator',
      action: 'user.export',
      target_type: 'user',
      target_id: '0',
      status: 'failure',
      from: '2026-07-30',
    })

    expect(params).toEqual({
      q: 'moderator',
      actor_id: '41',
      actor_role: 'moderator',
      action: 'user.export',
      target_type: 'user',
      target_id: '0',
      status: 'failure',
      from: '2026-07-29T21:00:00.000Z',
    })
  })
})

/**
 * The users tab links straight into "everything that has been done to this
 * account". It knows the model as `User`; the log stores `user`, `User` and
 * `App\\Models\\User` interchangeably. The link has to survive that.
 */
describe('audit deep links by target', () => {
  it('reduces every spelling of a target type to one token', () => {
    for (const spelling of ['user', 'User', 'App\\Models\\User', '  USER  ']) {
      expect(normalizeAuditTargetType(spelling)).toBe('user')
    }

    expect(normalizeAuditTargetType('App\\Models\\Forms\\Form')).toBe('form')
    expect(normalizeAuditTargetType(null)).toBe('')
  })

  it('resolves a linked-in spelling onto the option the endpoint reports', () => {
    const reported = ['form', 'subscription', 'user', 'workspace']

    expect(matchAuditTargetType('User', reported)).toBe('user')
    expect(matchAuditTargetType('App\\Models\\Forms\\Form', reported)).toBe('form')
    expect(matchAuditTargetType('user', reported)).toBe('user')
  })

  it('reports no match rather than guessing, so the raw value stays selectable', () => {
    expect(matchAuditTargetType('App\\Models\\Billing\\Invoice', ['user', 'form'])).toBe('')
    expect(matchAuditTargetType('all', ['user'])).toBe('')
    expect(matchAuditTargetType('', ['user'])).toBe('')
  })

  it('forwards a target pair to the endpoint exactly as linked', () => {
    expect(auditFilterParams({ target_type: 'User', target_id: '116', status: 'all' }))
      .toEqual({ target_type: 'User', target_id: '116' })
  })

  it('honours half a link, because either half is a real question', () => {
    expect(auditFilterParams({ target_type: 'user', target_id: '' })).toEqual({ target_type: 'user' })
    expect(auditFilterParams({ target_type: 'all', target_id: '116' })).toEqual({ target_id: '116' })
  })
})

describe('audit row presentation', () => {
  it('formats timestamps as LTR-safe, sortable text in Israel local time', () => {
    expect(auditDateTime('2026-07-30T06:15:18Z')).toBe('2026-07-30 09:15:18')
    expect(auditDateTime(null)).toBe('')
  })

  it('describes how long ago an entry was written', () => {
    const now = Date.parse('2026-07-30T12:00:00Z')

    expect(auditRelativeTime('2026-07-30T11:59:40Z', { now, justNow: 'now' })).toBe('now')
    expect(auditRelativeTime('2026-07-30T09:00:00Z', { locale: 'en', now })).toBe('3 hours ago')
    expect(auditRelativeTime('2026-07-24T12:00:00Z', { locale: 'en', now })).toBe('6 days ago')
    expect(auditRelativeTime(null, { now })).toBe('')
  })

  it('links a resolved target to the tab that owns it', () => {
    expect(auditTargetLink({ type: 'user', state: 'found', id: 7, reference: 'a@b.test' }))
      .toBe('/admin/lookup?identifier=a%40b.test')
    expect(auditTargetLink({ type: 'form', state: 'found', id: 61, reference: 'qa-forms-hebrew-long' }))
      .toBe('/admin/forms/qa-forms-hebrew-long')
    expect(auditTargetLink({ type: 'workspace', state: 'found', id: 3, reference: "Harry's Workspace" }))
      .toBe('/admin/workspaces?q=Harry\'s%20Workspace')
    expect(auditTargetLink({ type: 'subscription', state: 'found', id: 9, reference: 'sub_123' }))
      .toBe('/admin/subscriptions?q=sub_123')
  })

  /**
   * Audit entries outlive their subjects, so a deleted target is the normal
   * case, not an edge case. Linking to it would send an operator to a 404.
   */
  it('refuses to link a target that no longer exists', () => {
    expect(auditTargetLink({ type: 'user', state: 'missing', id: 7 })).toBeNull()
    expect(auditTargetLink({ type: 'invoice', state: 'unknown', id: 7 })).toBeNull()
    expect(auditTargetLink(null)).toBeNull()
    expect(auditTargetLink({ type: 'form', state: 'found', id: 61, reference: null })).toBeNull()
  })

  it('pretty-prints meta and treats every kind of empty payload as empty', () => {
    expect(auditMetaText({ reason: 'not_a_member', status: 403 }))
      .toBe('{\n  "reason": "not_a_member",\n  "status": 403\n}')
    expect(auditMetaText(null)).toBe('')
    expect(auditMetaText([])).toBe('')
    expect(auditMetaText({})).toBe('')
  })

  it('keeps markup in meta as text, so an audited payload cannot render itself', () => {
    const rendered = auditMetaText({ note: '<img src=x onerror=alert(1)>' })

    // The page interpolates this string; it is never passed to `v-html`.
    expect(rendered).toContain('<img src=x onerror=alert(1)>')
    expect(typeof rendered).toBe('string')
  })
})

describe('platform event labelling', () => {
  /**
   * Every category, actor type and device the API can emit has to be
   * translated in both locales. A missing one surfaces as a raw i18n key in
   * the busiest column on the page, so this asserts the whole vocabulary
   * rather than a sample of it.
   */
  const CATEGORIES = [
    'admin', 'auth', 'form', 'submission', 'integration',
    'billing', 'workspace', 'navigation', 'security', 'system',
  ]
  const ACTOR_TYPES = ['admin', 'moderator', 'user', 'guest', 'system']
  const DEVICES = ['desktop', 'mobile', 'tablet', 'bot']

  it.each(CATEGORIES)('translates the %s category in both locales', (category) => {
    expect(auditCategoryLabel(t, category)).not.toContain('admin.backoffice')
    expect(auditCategoryLabel(tEn, category)).not.toContain('admin.backoffice')
  })

  it.each(ACTOR_TYPES)('translates the %s actor type in both locales', (actorType) => {
    expect(auditActorTypeLabel(t, actorType)).not.toContain('admin.backoffice')
    expect(auditActorTypeLabel(tEn, actorType)).not.toContain('admin.backoffice')
  })

  it.each(DEVICES)('translates the %s device in both locales', (device) => {
    expect(auditDeviceLabel(t, device)).not.toContain('admin.backoffice')
    expect(auditDeviceLabel(tEn, device)).not.toContain('admin.backoffice')
  })

  /**
   * A category the translations do not know about is a backend deploy ahead of
   * a client one, not corrupt data. The row still means something, so it
   * degrades to a readable rendering of the token instead of showing the
   * operator a raw i18n key.
   */
  it('humanises an unknown category instead of echoing the i18n key', () => {
    expect(auditCategoryLabel(t, 'quantum')).toBe('Quantum')
    expect(auditActorTypeLabel(t, 'service_account')).toBe('Service account')
    expect(auditCategoryLabel(t, null)).toBe('—')
    expect(auditDeviceLabel(t, '')).toBe('—')
  })

  it('gives every known category a colour and anything else a neutral one', () => {
    for (const category of CATEGORIES) {
      expect(typeof auditCategoryColor(category)).toBe('string')
    }
    expect(auditCategoryColor('quantum')).toBe('neutral')
    expect(auditCategoryColor(undefined)).toBe('neutral')
  })
})

describe('audit url shortening', () => {
  it('drops the origin every row shares and keeps the part that varies', () => {
    expect(auditShortUrl('https://formy.co.il/pricing')).toBe('/pricing')
    expect(auditShortUrl('https://formy.co.il/search?q=nda')).toBe('/search?q=nda')
  })

  /**
   * The column is populated from a client beacon, so it can hold whatever the
   * browser sent. A value that will not parse is still worth showing.
   */
  it('shows an unparseable value as-is instead of blanking the cell', () => {
    expect(auditShortUrl('/already/relative')).toBe('/already/relative')
    expect(auditShortUrl('not a url')).toBe('not a url')
    expect(auditShortUrl('')).toBe('')
    expect(auditShortUrl(null)).toBe('')
  })

  it('renders the root path rather than an empty string', () => {
    expect(auditShortUrl('https://formy.co.il/')).toBe('/')
  })
})

describe('audit duration formatting', () => {
  it('never rounds a real measurement down to nothing', () => {
    expect(auditDuration(1)).toBe('<1s')
    expect(auditDuration(999)).toBe('<1s')
  })

  it('steps up units so the number stays readable', () => {
    expect(auditDuration(1500)).toBe('2s')
    expect(auditDuration(90000)).toBe('2m')
    expect(auditDuration(5400000)).toBe('1.5h')
  })

  /**
   * `duration_ms` is null on nearly every row — only page views carry one.
   * An empty string lets the cell fall back to its placeholder; a '0s' would
   * claim the page was open for no time at all.
   */
  it('returns nothing when there is no measurement', () => {
    expect(auditDuration(0)).toBe('')
    expect(auditDuration(null)).toBe('')
    expect(auditDuration(undefined)).toBe('')
    expect(auditDuration(-500)).toBe('')
    expect(auditDuration('abc')).toBe('')
  })
})
