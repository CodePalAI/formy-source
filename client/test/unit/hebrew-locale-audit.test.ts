import { describe, expect, it } from 'vitest'
import he from '../../i18n/lang/he.json'

type Json = string | number | boolean | null | Json[] | { [k: string]: Json }

function flattenLeaves(obj: Json, prefix = ''): Array<[string, string]> {
  if (typeof obj === 'string') return [[prefix, obj]]
  if (obj === null || typeof obj !== 'object') return []

  if (Array.isArray(obj)) {
    return obj.flatMap((value, index) => flattenLeaves(value, `${prefix}.${index}`))
  }

  return Object.keys(obj).flatMap((key) =>
    flattenLeaves((obj as Record<string, Json>)[key], prefix ? `${prefix}.${key}` : key),
  )
}

/**
 * True when a locale value contains Latin words but no Hebrew, i.e. it looks
 * untranslated. HTML tags and `{interpolation}` names are stripped first — both
 * are code rather than user-visible copy.
 */
function looksUntranslated(value: string): boolean {
  const plainText = value.replace(/<[^>]*>/g, ' ').replace(/\{[^}]*\}/g, ' ').trim()
  return /[A-Za-z]{2,}/.test(plainText) && !/[\u0590-\u05FF]/.test(plainText)
}

describe('Hebrew locale audit', () => {
  it('flags English copy but not placeholder names or markup', () => {
    expect(looksUntranslated('{label}: {value}')).toBe(false)
    expect(looksUntranslated('{name} ({email})')).toBe(false)
    expect(looksUntranslated('<b>{count}</b>')).toBe(false)
    // real English must still be caught, including when mixed with a placeholder
    expect(looksUntranslated('{count} Forms')).toBe(true)
    expect(looksUntranslated('Product Hunt')).toBe(true)
    expect(looksUntranslated('{count} טפסים')).toBe(false)
  })

  it('allows Latin-only locale values only at explicit technical or brand paths', () => {
    const allowedLatinOnlyPaths = new Set([
      'app.name',
      'forms.signerIdentity.emailPlaceholder',
      'editor.preview.mode_pdf',
      'editor.field_options.allowed_file_types_placeholder',
      'editor.field_options.computed.formula_placeholder',
      // File-size units. "MB" and "KB" are what every Israeli interface shows —
      // the Hebrew forms exist but read as a translation exercise beside a
      // filename, which is the one place a size ever appears.
      'editor.ai_chat.document.size_kb',
      'editor.ai_chat.document.size_mb',
      'image_input.url_placeholder',
      'audio_input.url_placeholder',
      'editor.form_settings.customization.theme_notion',
      'editor.form_settings.customization.size_s',
      'editor.form_settings.customization.size_m',
      'editor.form_settings.customization.size_l',
      'editor.form_settings.submission.cta_url_placeholder',
      'editor.form_settings.seo.form_domain_placeholder',
      'editor.form_settings.seo.thumbnail_help',
      'setup.brand',
      'dashboard.plan_usage.usage',
      'sso.oidc.slug_placeholder',
      'sso.oidc.idp_group_placeholder',
      'admin.backoffice.subscriptions.col_paddle_id',
      'admin.backoffice.lookup.source_producthunt',
      'admin.backoffice.form_view.ai_conversation_assistant',
      // An example address in an email field, escaped for vue-i18n. Same
      // reasoning as the signer placeholder above: a Hebrew example address
      // would not look like an address.
      'admin.backoffice.email_broadcasts.test_placeholder',
      // The sign-in pages' email fields are left-to-right and show an example
      // address for the same reason.
      'auth.login.email_placeholder',
      'auth.register.email_placeholder',
      'auth.forgot_password.email_placeholder',
      // The address a respondent's "continue later" link goes to.
      'forms.save_for_later.email_placeholder',
      'workspaces.settings.emails.host_placeholder',
      'workspaces.settings.emails.sender_address_placeholder',
      // The quick builder names the engine's two fonts as people know them in
      // Word, not in a Hebrew transliteration.
      'studio.templates.builder.fonts.arial',
      'studio.templates.builder.fonts.times',
      // A Document Studio task's size on the staff-only power page, in AWS's
      // own units ("1 vCPU · 2 GB"), as the AWS console and the runbook write them.
      'admin.backoffice.studio_power.capacity.size_value',
      // The sample link in an employee-onboarding message preview: a URL,
      // shown left-to-right inside the Hebrew message.
      'employees.new.preview_link',
      // The employee timeline's actor for steps Formy did on its own: the
      // brand, written in Latin letters like everywhere else in the app.
      'employees.events.actor_system',
    ])

    const unexpectedLatinOnly = flattenLeaves(he as Json).filter(
      ([path, value]) => looksUntranslated(value) && !allowedLatinOnlyPaths.has(path),
    )

    expect(unexpectedLatinOnly).toEqual([])
  })

  it('contains no obvious untranslated English UI terms', () => {
    const allowByPath = new Set<string>([
      'app.name',
      'editor.field_options.allowed_file_types_placeholder',
      'editor.form_settings.customization.size_s',
      'editor.form_settings.customization.size_m',
      'editor.form_settings.customization.size_l',
      'editor.form_settings.seo.thumbnail_help',
      'editor.field_options.decoder_ean13',
      'editor.field_options.decoder_ean8',
      'editor.field_options.decoder_upca',
      'editor.field_options.decoder_upce',
    ])

    const banned = [
      /\bPlaceholder\b/,
      /\bAlt\b/,
      /\bLifetime\b/,
      /\bEnterprise\b/,
      /\bWebhooks\b/,
      /\bRegex\b/,
      /\bOpenID Connect\b/,
      /\bIssuer URL\b/,
      /\bClient ID\b/,
      /\bClient Secret\b/,
      /\bRedirect URI\b/,
      /your-client-id/,
      /your-client-secret/,
    ]

    for (const [path, value] of flattenLeaves(he as Json)) {
      if (allowByPath.has(path)) continue
      for (const pattern of banned) {
        expect(
          pattern.test(value),
          `${path} still contains untranslated English: ${value}`,
        ).toBe(false)
      }
    }
  })

  it('keeps the OIDC placeholders in Hebrew', () => {
    const oidc = (he as Record<string, any>).sso.oidc
    const hebrew = /[\u0590-\u05FF]/

    expect(oidc.email_domain_placeholder).toMatch(hebrew)
    expect(oidc.issuer_placeholder).toMatch(hebrew)
    expect(oidc.client_id_placeholder).toMatch(hebrew)
    expect(oidc.client_secret_placeholder).toMatch(hebrew)
    expect(oidc.field_email_placeholder).toMatch(hebrew)
    expect(oidc.field_name_placeholder).toMatch(hebrew)
  })

  /**
   * A one-letter Hebrew preposition is a prefix — it binds to the word after
   * it and never stands alone. "שונה ל: אישור התקשרות" leaves the ל floating
   * before a colon, which reads to a Hebrew speaker roughly the way "renamed
   * to-: Contract" reads in English. Before an interpolation there is no word
   * to bind to at authoring time, so it takes a maqaf: `ל־{name}`.
   *
   * The locale already draws this distinction correctly and consistently —
   * maqaf before Hebrew and placeholders (`כ־{name}`, `ב־{date}`), plain
   * hyphen before Latin acronyms (`ל-Pro`, `ב-URL`, `ה-PDF`) — so this only
   * guards a convention that is already the house style.
   */
  it('never leaves a one-letter preposition dangling', () => {
    const dangling = flattenLeaves(he as Json).filter(([, value]) =>
      /(?:^|\s)[לבכמשו]:\s/.test(value) || /(?:^|\s)[לבכמשו]\s+\{/.test(value),
    )

    expect(dangling.map(([path, value]) => `${path}: ${value}`)).toEqual([])
  })

  /**
   * Before a numeral the same prefix takes a plain hyphen, not a maqaf. This
   * is not a rule anyone wrote down; it is what the locale already does, in
   * every one of its ~30 occurrences (`ב-24 שעות`, `מ-1 בחודש`, `כ-30 ימים`)
   * without a single counter-example. Pinned so the next person to write one
   * matches the other thirty instead of introducing a second house style that
   * nobody notices until the two sit side by side on one screen.
   */
  it('uses a plain hyphen, not a maqaf, before a numeral', () => {
    const values = flattenLeaves(he as Json)

    const maqafBeforeDigit = values.filter(([, value]) => /[לבכמשוה]־\d/.test(value))
    expect(maqafBeforeDigit.map(([path, value]) => `${path}: ${value}`)).toEqual([])

    // And the convention it is measured against is really there, so this does
    // not quietly become a test that the locale contains no numerals at all.
    expect(values.filter(([, value]) => /[לבכמשוה]-\d/.test(value)).length).toBeGreaterThan(10)
  })
})

/**
 * One concept, one Hebrew word. Each entry bans the rejected synonyms for a
 * concept the product already named; `allow` carries the paths where the same
 * letters legitimately mean something else (a verb, a different feature).
 */
describe('Hebrew product glossary', () => {
  const glossary: Array<{ concept: string, winner: string, banned: RegExp, allow?: Set<string> }> = [
    {
      concept: 'submission',
      winner: 'תגובה / תגובות',
      banned: /תשובות/,
      // These are the assistant's replies, not form submissions.
      allow: new Set(['admin.backoffice.form_view.section_ai_body']),
    },
    { concept: 'plan', winner: 'מסלול', banned: /תוכנית|תוכניות/ },
    { concept: 'address book', winner: 'פנקס הכתובות', banned: /ספר הכתובות|ספר כתובות/ },
    { concept: 'audit trail', winner: 'יומן ביקורת', banned: /יומן פעולות|שובל ביקורת|מסלול ביקורת/ },
    { concept: 'trash', winner: 'אשפה', banned: /פח המיחזור|סל המיחזור/ },
    {
      concept: 'respondent',
      winner: 'משיב / משיבים',
      // The verb "כשממלאים את השדות" is not the noun and stays as is.
      banned: /לממלאים|הממלאים|ממלאי הטופס|ממלא הטופס|של ממלאים/,
      allow: new Set(['editor.field_options.computed.negative_behavior_help']),
    },
  ]

  it.each(glossary)('uses only "$winner" for $concept', ({ banned, allow }) => {
    const offenders = flattenLeaves(he as Json).filter(
      ([path, value]) => banned.test(value) && !allow?.has(path),
    )

    expect(offenders).toEqual([])
  })

  it('uses member terminology for account and workspace membership', () => {
    const scopes = [
      'dashboard.workspace',
      'dashboard.upgrade_nudge.contact_description',
      'editor.save.form_missing',
      'sso.oidc.role_mapping_help',
      'sso.oidc.role_mapping_empty',
      'workspaces.settings.members',
      'workspaces.invite_user',
      'pricing.faq.items.pro.answer',
      'pricing.faq.items.seats',
      'pricing.enterprise_plan.features.unlimited_users',
      'pricing.plans.quotas',
      'plan_limits.scenarios.team_seats',
      'plan_limits.scenarios.included_seats',
      'vendor.appsumo.billing.users_limit',
    ]
    const memberCopy = flattenLeaves(he as Json).filter(([path]) =>
      scopes.some(scope => path === scope || path.startsWith(`${scope}.`)),
    )

    expect(memberCopy.length).toBeGreaterThan(0)
    expect(memberCopy.filter(([, value]) => /משתמש/.test(value))).toEqual([])
    expect(he.workspaces.invite_user.roles.user).toBe('חבר')
    expect(he.dashboard.workspace.members).toBe('חברים')
    expect(he.pricing.plans.quotas.seats_one).toBe('חבר אחד כלול')
  })

  it('keeps global user accounts and credentials distinct from membership', () => {
    expect(he.admin.backoffice.nav.users).toBe('משתמשים')
    expect(he.dashboard.user.admin).toBe('חיפוש משתמש')
    expect(he.workspaces.settings.emails.username_label).toBe('שם משתמש')
    expect(he.workspaces.settings.emails.username_placeholder).toBe('שם משתמש')
    expect(he.sso.oidc.connections_help).toContain('לנתב משתמשים')
  })
})