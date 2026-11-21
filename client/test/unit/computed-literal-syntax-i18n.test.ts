import { describe, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

/**
 * `i18n-message-syntax.test.ts` proves every message *compiles*. It cannot
 * catch a message that compiles fine but renders wrong: `{field_id}` is a
 * perfectly valid named interpolation, so vue-i18n silently substitutes an
 * empty string for it. That is how the computed field's help text shipped to
 * production reading "אפשר להשתמש בהפניות  ובפעולות חשבון" — the very syntax
 * it exists to teach had been deleted from it.
 *
 * These messages document literal syntax the author types by hand, so their
 * braces must be escaped as {'{'}token{'}'} and must survive rendering.
 */

const i18n = createI18n({
  legacy: false,
  locale: 'he',
  fallbackLocale: 'he',
  warnHtmlMessage: false,
  messages: { he, en },
})

// key -> the literal tokens a reader must actually see
const LITERAL_SYNTAX_MESSAGES: Record<string, string[]> = {
  error_invalid_chars: ['{field_id}'],
  template_placeholder: ['{value}'],
  template_placeholder_number: ['{value}'],
  template_help: ['{value}'],
  template_error_token: ['{value}'],
}

describe('computed field literal syntax messages', () => {
  for (const locale of ['he', 'en'] as const) {
    describe(locale, () => {
      for (const [key, tokens] of Object.entries(LITERAL_SYNTAX_MESSAGES)) {
        it(`renders ${tokens.join(' and ')} literally in ${key}`, () => {
          i18n.global.locale.value = locale
          const rendered = i18n.global.t(`editor.field_options.computed.${key}`)

          for (const token of tokens) {
            expect(rendered).toContain(token)
          }
        })
      }

      it('never renders the escape syntax itself', () => {
        i18n.global.locale.value = locale
        for (const key of Object.keys(LITERAL_SYNTAX_MESSAGES)) {
          const rendered = i18n.global.t(`editor.field_options.computed.${key}`)
          expect(rendered).not.toContain("{'{'}")
          expect(rendered).not.toContain("{'}'}")
        }
      })
    })
  }

  it('proves the check is live: an unescaped token renders empty', () => {
    const probe = createI18n({
      legacy: false,
      locale: 'he',
      messages: { he: { unescaped: 'use {field_id} here' } },
    })

    expect(probe.global.t('unescaped')).toBe('use  here')
  })
})
