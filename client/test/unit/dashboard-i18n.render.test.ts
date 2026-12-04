import { describe, it, expect } from 'vitest'
import { createI18n } from 'vue-i18n'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * Phase 2 — dashboard.* i18n render smoke.
 *
 * Shape tests in `dashboard-i18n.test.ts` prove the JSON contract. This
 * suite runs the same messages through a real `vue-i18n` instance to prove
 * they parse, pluralize, and interpolate correctly at runtime. It catches
 * classes of bugs JSON-level tests cannot — e.g. ICU plural syntax that
 * validates structurally but trips `vue-i18n`'s MessageFormat parser.
 *
 * We exercise `vue-i18n` directly (no Nuxt / jsdom) because the `@nuxtjs/i18n`
 * module is a thin wrapper around vue-i18n that does not alter message
 * parsing, and `i18n.global.t()` is the same code path the app uses.
 */

function makeI18n(locale: 'he' | 'en') {
  return createI18n({
    legacy: false,
    locale,
    fallbackLocale: 'en',
    messages: { he, en },
    missingWarn: false,
    fallbackWarn: false,
  })
}

function t(locale: 'he' | 'en', key: string, values?: Record<string, unknown>): string {
  const i18n = makeI18n(locale)
  return (i18n.global.t as (k: string, v?: Record<string, unknown>) => string)(key, values ?? {})
}

/**
 * Pluralize via vue-i18n's native pipe-separated syntax.
 * vue-i18n 9 composition API: `t(key, plural, named)` — `plural` selects the
 * branch (1-based: 1 → first branch, >=2 → second) and `named` feeds `{count}`.
 */
function tp(locale: 'he' | 'en', key: string, count: number): string {
  const i18n = makeI18n(locale)
  return (
    i18n.global.t as (k: string, plural: number, v: Record<string, unknown>) => string
  )(key, count, { count })
}

describe('dashboard.* i18n render smoke (Phase 2)', () => {
  it('renders a static Hebrew string', () => {
    expect(t('he', 'dashboard.forms.title')).toBe('הטפסים שלי')
  })

  it('renders a static English string', () => {
    expect(t('en', 'dashboard.forms.title')).toBe('My forms')
  })

  it('interpolates {name} in user.greeting (he)', () => {
    expect(t('he', 'dashboard.user.greeting', { name: 'דני' })).toBe('שלום, דני')
  })

  it('interpolates {name} in user.greeting (en)', () => {
    expect(t('en', 'dashboard.user.greeting', { name: 'Alex' })).toBe('Hi, Alex')
  })

  it('interpolates {count} into tab labels', () => {
    expect(t('he', 'dashboard.forms.tabs.all', { count: 12 })).toBe('הכול (12)')
    expect(t('en', 'dashboard.forms.tabs.published', { count: 0 })).toBe('Published (0)')
  })

  it('picks the singular Hebrew plural branch for count=1', () => {
    expect(tp('he', 'dashboard.form_card.submissions', 1)).toBe('תגובה אחת')
  })

  it('picks the plural Hebrew branch and interpolates count for count>1', () => {
    expect(tp('he', 'dashboard.form_card.submissions', 7)).toBe('7 תגובות')
  })

  it('picks the singular English plural branch for count=1', () => {
    expect(tp('en', 'dashboard.form_card.views', 1)).toBe('1 view')
  })

  it('picks the plural English branch for count>1', () => {
    expect(tp('en', 'dashboard.form_card.views', 42)).toBe('42 views')
  })

  it('falls back to en when a key is missing in the target locale', () => {
    // Invariant: fallbackLocale is en. If someone removes a he key later,
    // the UI still renders rather than showing the raw key path.
    const i18n = createI18n({
      legacy: false,
      locale: 'he',
      fallbackLocale: 'en',
      messages: {
        he: { dashboard: {} },
        en,
      },
      missingWarn: false,
      fallbackWarn: false,
    })
    expect(i18n.global.t('dashboard.forms.title')).toBe('My forms')
  })

  it('renders Phase 3 sidebar structural keys', () => {
    expect(t('he', 'dashboard.sidebar.toggle_menu_aria')).toContain('תפריט')
    expect(t('en', 'dashboard.sidebar.toggle_menu_aria')).toContain('menu')
  })

  it('renders upgrade nudge copy for every rung of the ladder', () => {
    // The title names the plan being sold, so there is one string per rung
    // rather than a single "upgrade" headline that fits nobody.
    expect(t('he', 'dashboard.upgrade_nudge.title.lite')).toBe('שדרגו ללייט')
    expect(t('he', 'dashboard.upgrade_nudge.title.basic')).toBe('שדרגו לבייסיק')
    expect(t('he', 'dashboard.upgrade_nudge.title.pro')).toBe('שדרגו לפרו')
    expect(t('he', 'dashboard.upgrade_nudge.title.enterprise')).toBe('שדרגו למסלול ללא הגבלה')
    expect(t('en', 'dashboard.upgrade_nudge.title.lite')).toBe('Upgrade to Lite')

    // The top tier is quoted, not bought.
    expect(t('he', 'dashboard.upgrade_nudge.cta')).toBe('לשדרוג')
    expect(t('he', 'dashboard.upgrade_nudge.cta_contact')).toBe('לדבר איתנו')
    expect(t('he', 'dashboard.upgrade_nudge.price_custom')).toBe('בהתאמה אישית')

    expect(t('he', 'dashboard.upgrade_banner.close')).toBe('סגירה')
    expect(t('en', 'dashboard.upgrade_banner.close')).toBe('Close')
  })

  it('renders Phase 3 workspace plan labels and member_count plural', () => {
    expect(t('he', 'dashboard.workspace.pro_plan')).toBe('מסלול Pro')
    expect(t('he', 'dashboard.workspace.free_plan')).toBe('מסלול חינמי')
    expect(t('he', 'dashboard.workspace.pro_badge')).toBe('פרו')
    expect(t('en', 'dashboard.workspace.pro_badge')).toBe('Pro')
    expect(tp('he', 'dashboard.workspace.member_count', 1)).toBe('חבר אחד')
    expect(tp('he', 'dashboard.workspace.member_count', 5)).toBe('5 חברים')
    expect(tp('en', 'dashboard.workspace.member_count', 1)).toBe('1 member')
    expect(tp('en', 'dashboard.workspace.member_count', 42)).toBe('42 members')
  })

  it('renders Phase 3 form_card delete_modal and menu labels', () => {
    expect(t('he', 'dashboard.form_card.delete_modal.title')).toBe('מחיקת טופס')
    expect(t('he', 'dashboard.form_card.delete_modal.cancel')).toBe('ביטול')
    expect(t('he', 'dashboard.form_card.delete_modal.confirm')).toBe('כן, למחוק')
    expect(t('he', 'dashboard.form_card.menu.view_live')).toBe('פתיחת טופס')
    expect(t('he', 'dashboard.form_card.menu.share')).toBe('העתקת קישור לשיתוף')
    expect(t('he', 'dashboard.form_card.menu.switch_workspace')).toBe('החלפת סביבת עבודה')
    expect(t('he', 'dashboard.form_card.menu.create_template')).toBe('יצירת תבנית')
    expect(t('he', 'dashboard.form_card.copied_toast')).toBe('קישור השיתוף הועתק')
    expect(t('he', 'dashboard.form_card.draft_warning')).toContain('טיוטה')
  })
})

const singularListMessages = [
  ['forms.submissions.total_count', 'תגובה אחת', '1 submission'],
  ['forms.submissions.filtered_count', 'תוצאה מסוננת אחת', '1 matching submission'],
  ['forms.submissions.selected_count', 'נבחרה תגובה אחת', '1 selected'],
  ['forms.submissions.delete_selected', 'מחיקת התגובה שנבחרה', 'Delete selected (1)'],
  [
    'forms.submissions.delete_selected_confirm',
    'למחוק את התגובה שנבחרה? הפעולה אינה הפיכה.',
    "Delete the selected submission? This can't be undone.",
  ],
  ['contacts.bulk.selected', 'נבחר איש קשר אחד', '1 selected'],
  ['contacts.bulk.all_matching', 'נבחר איש הקשר שתואם לסינון', 'Matching contact selected'],
  [
    'contacts.bulk.delete_body',
    'למחוק את איש הקשר שנבחר מפנקס הכתובות? מסמכים שכבר נשלחו אליו יישמרו כרגיל.',
    'Delete the selected contact from the address book? Documents already sent to them are kept.',
  ],
  [
    'contacts.bulk.delete_body_all',
    'למחוק את איש הקשר שתואם לסינון הנוכחי? מסמכים שכבר נשלחו אליו יישמרו כרגיל.',
    'Delete the contact matching the current filters? Documents already sent to them are kept.',
  ],
  ['contacts.bulk.deleted', 'איש קשר אחד נמחק.', '1 contact deleted.'],
  ['contacts.bulk.added_to_group', 'איש קשר אחד נוסף לקבוצה.', '1 contact added to the group.'],
] as const

describe('contact and submission message grammar', () => {
  it.each(singularListMessages)('uses singular wording for %s with one item', (key, hebrew, english) => {
    expect(t('he', key, { count: 1 })).toBe(hebrew)
    expect(t('en', key, { count: 1 })).toBe(english)
  })

  it.each([0, 2, 25])('keeps the plural count when there are %i items', (count) => {
    for (const [key] of singularListMessages) {
      for (const locale of ['he', 'en'] as const) {
        const message = t(locale, key, { count })
        expect(message, `${locale}: ${key}`).toContain(String(count))
        expect(message).not.toContain('|')
        expect(message).not.toContain('{count}')
      }
    }
  })
})

describe('filtered trash confirmation scope', () => {
  it.each(['confirm_empty_filtered_body', 'confirm_restore_all_filtered_body'])(
    'makes %s apply outside the current search',
    (message) => {
      const key = `dashboard.trash.${message}`
      expect(t('he', key)).toContain('כל הטפסים באשפה')
      expect(t('he', key)).toContain('כולל טפסים שלא מופיעים בתוצאות החיפוש')
      expect(t('en', key)).toContain('Every form in the trash')
      expect(t('en', key)).toContain('including forms outside the current search')
    },
  )
})
