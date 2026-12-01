import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')

const account = read('components/users/settings/Account.vue')
const resetForm = read('components/pages/auth/components/PasswordResetRequestForm.vue')
const he = JSON.parse(read('i18n/lang/he.json'))
const en = JSON.parse(read('i18n/lang/en.json'))

/**
 * Changing the email address on an account is the last step of a takeover, so
 * the API now charges the current password for it. That only works if the screen
 * asks for the password, explains why, and has an answer for the accounts that
 * signed up with Google and never had one.
 */
describe('changing the email address on your own account', () => {
  it('asks for the current password once the address actually differs', () => {
    expect(account).toContain('name="current_password"')
    expect(account).toContain('v-if="requiresPasswordConfirmation"')
    expect(account).toMatch(/const isEmailChanged = computed\(\(\) => \{[\s\S]*?toLowerCase\(\)/)
  })

  it('explains why it is asking instead of just showing a password box', () => {
    expect(account).toContain('אתם משנים את כתובת המייל של החשבון. כדי לוודא שזה באמת אתם, הזינו את הסיסמה הנוכחית שלכם.')
  })

  it('warns that the new address will need verifying', () => {
    expect(account).toContain('נשלח קישור אימות לכתובת החדשה')
  })

  it('announces the new field to a screen reader instead of silently inserting it', () => {
    // The live region has to already be in the DOM when the content lands in
    // it; a region inserted by the same v-if announces nothing.
    expect(account).toMatch(/aria-live="polite"[\s\S]{0,200}v-if="requiresPasswordConfirmation"/)
  })

  it('keeps every field big enough that iOS does not zoom the page', () => {
    // Under 16px Safari zooms on focus and never zooms back out, which strands
    // a phone user mid-form. 44px is the smallest reliable thumb target.
    expect(account).toContain("input: 'min-h-11 text-base'")
    expect(account).not.toContain('<VForm size="sm">')
    expect((account.match(/:ui="settingsInputUi"/g) || []).length).toBe(3)
  })

  it('gives the save button a thumb-sized target on a phone', () => {
    expect(account).toContain('class="min-h-11 w-full justify-center sm:w-auto"')
  })

  it('lets the password manager fill the right field', () => {
    expect(account).toContain('autocomplete="current-password"')
    expect(account).toContain('autocomplete="email"')
  })

  it('does not let a phone capitalize or autocorrect an email address', () => {
    // iOS capitalizes the first letter by default, which silently produces an
    // address that will not match the stored one.
    expect(account).toMatch(/name="email"[\s\S]{0,400}autocapitalize="none"/)
    expect(account).toMatch(/name="email"[\s\S]{0,400}:spellcheck="false"/)
    expect(account).toMatch(/name="email"[\s\S]{0,400}dir="ltr"/)
  })

  it('never leaves a typed password sitting in the form', () => {
    expect(account).toMatch(/\.finally\(\(\) => \{[\s\S]{0,200}profileForm\.current_password = ''/)
    expect(account).toMatch(/watch\(isEmailChanged[\s\S]{0,140}profileForm\.current_password = ''/)
    expect(account).toContain("profileForm.current_password = ''")
  })

  it('stops mirroring every user key onto the form', () => {
    // `current_password` is not on the user record, so a blind key-for-key copy
    // wiped whatever the user had just typed on the next refetch.
    expect(account).not.toContain('profileForm.keys().forEach')
    expect(account).toContain('function syncProfileForm(currentUser)')
  })

  it('confirms what happened after a successful change', () => {
    expect(account).toContain('הפרטים עודכנו. שלחנו קישור אימות לכתובת החדשה.')
  })
})

describe('an account that signs in with Google', () => {
  it('is not asked for a password it does not have', () => {
    expect(account).toContain('const requiresPasswordConfirmation = computed(() => isEmailChanged.value && canChangeEmail.value)')
    expect(account).toContain("user.value?.can_change_email !== false")
  })

  it('is told why the field is locked, in plain Hebrew', () => {
    expect(account).toContain('החשבון הזה מתחבר דרך Google, ולכן אין לו סיסמה')
  })

  it('is given the way out rather than a dead end', () => {
    expect(account).toContain("{ name: 'password-email' }")
    expect(account).toContain('הגדרת סיסמה לחשבון')
  })

  it('keeps the way out tappable on a phone', () => {
    expect(account).toMatch(/password-email[\s\S]{0,200}min-h-11/)
  })
})

describe('asking for a reset link when the server is rate limiting', () => {
  it('says what is actually wrong rather than "check your connection"', () => {
    expect(resetForm).toContain('if (status === 429)')
    expect(resetForm).toContain("t('auth.forgot_password.too_many')")
  })

  it('prefers the server explanation, which knows which limit was hit', () => {
    expect(resetForm).toMatch(/status === 429\)[\s\S]{0,320}error\?\.data\?\.message/)
  })

  it('never leaves a submit button that silently does nothing', () => {
    expect(resetForm).toContain(':disabled="form.busy || cooldownRemaining > 0"')
    expect(resetForm).toContain(':label="submitLabel"')
    expect(resetForm).toContain('const submitLabel = computed(')
  })

  it('still hides the old enumeration answer during a rolling deploy', () => {
    expect(resetForm).toContain('if (status === 400 || status === 404 || (hasAccountLookupError && status !== 422))')
    expect(resetForm).toMatch(/status === 400[\s\S]{0,120}markSent\(\)/)
  })

  it('has the copy in both languages', () => {
    expect(he.auth.forgot_password.too_many).toBeTruthy()
    expect(en.auth.forgot_password.too_many).toBeTruthy()
    expect(he.auth.forgot_password.too_many).not.toBe(en.auth.forgot_password.too_many)
  })
})
