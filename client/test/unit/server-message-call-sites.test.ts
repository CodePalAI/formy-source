import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { readableMessage, readableServerMessage } from '../../lib/server-message.js'

/**
 * `lib/server-message.js` exists because `error?.data?.message || t(fallback)`
 * relays whatever the server said, and when the server is Laravel answering an
 * unhandled exception, what it said is "Server Error". It was applied to a
 * dozen call sites — and missed the one that matters most.
 *
 * A form respondent is the reader least equipped to act on an English fault
 * string. They do not administer anything, they did not choose this product,
 * and on the Hebrew forms Formy exists to serve they may not read the language
 * at all. Blocking a 500 during submission behind the raw relay put
 * `{"message": "..."}` straight into their toast, verbatim.
 *
 * These call sites are asserted by source because the alternative — mounting
 * the whole respondent tree and faking a failing submit — tests the mock.
 */
const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8')

const RESPONDENT_FACING = [
  ['public form submission', '../../components/open/forms/OpenCompleteForm.vue'],
  ['audio upload on a public form', '../../components/forms/heavy/AudioInput.vue'],
  ['contact form on the marketing site', '../../components/landing/LandingContact.vue'],
] as const

const OWNER_FACING = [
  ['submission export', '../../components/open/forms/FormExportModal.vue'],
  ['template create/update/delete', '../../components/open/forms/components/templates/FormTemplateModal.vue'],
  ['submission-copy email settings', '../../components/open/forms/fields/components/EmailFieldSubmissionCopySettings.vue'],
  ['form create/edit loading', '../../pages/forms/create/index.vue'],
] as const

describe('server error messages never reach a Hebrew reader in English', () => {
  it.each([...RESPONDENT_FACING, ...OWNER_FACING])(
    '%s routes the server message through readableServerMessage',
    (_label, path) => {
      const source = read(path)
      expect(source).toContain('readableServerMessage')
      // The raw relay is what this replaces; it must not survive alongside it.
      expect(source).not.toMatch(/data\??\.message\s*\|\|/)
      expect(source).not.toMatch(/data\?\.\w+\?\.message\s*\|\|/)
    },
  )

  it('suppresses the exact string Laravel returns for an unhandled exception', () => {
    expect(readableServerMessage({ data: { message: 'Server Error' } })).toBeNull()
    expect(readableServerMessage({ response: { data: { message: 'Server Error' } } })).toBeNull()
  })

  it('still relays the API\u2019s own Hebrew refusals', () => {
    // PublicFormController answers these with trans('messages.public_form.*'),
    // and they are strictly better than any generic fallback.
    const hebrew = 'הטופס הזה נסגר ואינו מקבל תשובות נוספות.'
    expect(readableServerMessage({ data: { message: hebrew } })).toBe(hebrew)
  })

  it('suppresses the English throttle and auth strings a respondent can hit', () => {
    for (const message of ['Too Many Attempts.', 'Unauthenticated.', 'This action is unauthorized.']) {
      expect(readableServerMessage({ data: { message } })).toBeNull()
    }
  })
})

/**
 * `readableServerMessage` unwraps an error; `readableMessage` takes the string
 * a caller has already unwrapped. Conflating them is silent and total: passing
 * a response body to the error version looks for `body.data.message`, finds
 * nothing, and throws away every legitimate Hebrew message the API sends.
 */
describe('readableMessage', () => {
  it('relays product copy', () => {
    expect(readableMessage('הטופס נשמר.')).toBe('הטופס נשמר.')
  })

  it('refuses framework English and empty values', () => {
    expect(readableMessage('Server Error')).toBeNull()
    expect(readableMessage('')).toBeNull()
    expect(readableMessage('   ')).toBeNull()
    expect(readableMessage(undefined)).toBeNull()
    expect(readableMessage(null)).toBeNull()
    expect(readableMessage(42)).toBeNull()
  })

  it('passes everything through outside Hebrew', () => {
    expect(readableMessage('Server Error', { locale: 'en' })).toBe('Server Error')
  })
})

describe('readableServerMessage does not read a bare .message', () => {
  /**
   * On a `$fetch` rejection that field is the transport's own summary —
   * `[POST] "/x": 500 Internal Server Error` — and on anything else it is a
   * native Error. Neither is a message for a reader, and a caller holding an
   * unwrapped body should be reaching for `readableMessage`.
   */
  it('ignores a top-level message on the error', () => {
    expect(readableServerMessage({ message: 'שגיאה כלשהי' })).toBeNull()
  })

  it('still reads all four wrapped shapes', () => {
    const hebrew = 'הבקשה נדחתה.'
    expect(readableServerMessage({ data: { message: hebrew } })).toBe(hebrew)
    expect(readableServerMessage({ response: { data: { message: hebrew } } })).toBe(hebrew)
    expect(readableServerMessage({ response: { _data: { message: hebrew } } })).toBe(hebrew)
    expect(readableServerMessage({ _data: { message: hebrew } })).toBe(hebrew)
  })
})

/**
 * The failure with no server message at all.
 *
 * Every path that submits an answer had a fallback written for a server that
 * replied badly, and none for a server that never replied. So a dropped signal
 * -- the single most likely failure on a phone, halfway through someone else's
 * form -- surfaced as "an unexpected validation error occurred", which blames
 * answers that are fine, or in the edit-submission modal as nothing at all.
 */
const CONNECTION_AWARE = [
  ['moving to the next page of a form', '../../lib/forms/composables/useFormValidation.js'],
  ['submitting a public form', '../../components/open/forms/OpenCompleteForm.vue'],
  ['saving an edited submission', '../../components/open/components/EditSubmissionModal.vue'],
] as const

describe('a lost connection is reported as a lost connection', () => {
  it.each(CONNECTION_AWARE)('%s says so', (_label, path) => {
    const source = read(path)
    expect(source).toContain('isConnectionFailure')
    expect(source).toContain('forms.connection_error')
  })

  it('has the copy in both languages, and in Hebrew it is Hebrew', () => {
    const he = JSON.parse(read('../../i18n/lang/he.json'))
    const en = JSON.parse(read('../../i18n/lang/en.json'))

    expect(he.forms?.connection_error).toBeTypeOf('string')
    expect(en.forms?.connection_error).toBeTypeOf('string')
    expect(he.forms.connection_error).toMatch(/[\u0590-\u05FF]/)
    // It has to name the thing to check, or it is just another "try again".
    expect(he.forms.connection_error).toContain('החיבור')
    expect(en.forms.connection_error.toLowerCase()).toContain('connection')
    // A public send that may have landed says so, and that sending again is safe.
    expect(read('../../components/open/forms/OpenCompleteForm.vue')).toContain('forms.send_connection_error')
    expect(he.forms.send_connection_error).toContain('החיבור')
    expect(en.forms.send_connection_error.toLowerCase()).toContain('connection')
  })
})
