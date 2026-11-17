import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { FormSubmissionFormatter } from '~/components/forms/components/FormSubmissionFormatter.js'

/**
 * The public form has to speak one language: the form's.
 *
 * Formy is built Hebrew-first, and the cost of that shows up as Hebrew
 * sentences hard-coded into shared components. On an owner-only screen that is
 * untidy. On the public form it is a respondent — someone who never chose
 * Formy, is filling in a form once, and has no way to report it — reading a
 * language they may not know, usually at the worst possible moment: a
 * validation failure or a declined payment.
 *
 * Three such strings reached respondents:
 *
 *  - the prefix shown when one field has several errors at once,
 *  - both Stripe failure messages on the payment field,
 *  - the words a mentioned checkbox is rendered as.
 *
 * Two other candidates were checked and left alone, which is worth recording so
 * nobody "fixes" them later: `DateInput`'s meridiem labels are already gated to
 * a Hebrew locale on purpose, and `useFormInitialization`'s 404 `statusMessage`
 * is never rendered — `error.vue` builds its own title from the status code.
 */

const HEBREW = /[\u0590-\u05FF]/

function read(relative: string) {
  return readFileSync(resolve(process.cwd(), relative), 'utf8')
}

/** Strip comments, so prose explaining a decision is not mistaken for UI copy. */
function code(source: string) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/^\s*\*.*$/gm, '')
}

describe('the public form speaks the respondent language', () => {
  it('translates the prefix for a field carrying several errors', () => {
    const source = code(read('components/forms/core/validation/HasError.vue'))
    expect(source).toContain("this.$t('forms.multiple_field_errors')")
    expect(source).not.toMatch(HEBREW)
  })

  it('translates both Stripe failures on the payment field', () => {
    const source = code(read('components/forms/heavy/PaymentInput.client.vue'))
    expect(source).toContain("t('forms.payment.stripe_config_missing')")
    expect(source).toContain("t('forms.payment.stripe_init_failed')")

    // Both the inline state and the toast were separate literals; a fix that
    // caught only one would still shout Hebrew at an English respondent.
    expect(source).not.toMatch(HEBREW)
  })

  it('lets a caller supply the words a mentioned checkbox renders as', () => {
    const form = { slug: 'x', properties: [{ id: 'agree', name: 'Agree', type: 'checkbox' }] }

    const translated = new FormSubmissionFormatter(form, { agree: true })
      .setBooleanLabels({ yes: 'Yes', no: 'No' })
      .getFormattedData()
    expect(translated.agree).toBe('Yes')

    const negative = new FormSubmissionFormatter(form, { agree: false })
      .setBooleanLabels({ yes: 'Yes', no: 'No' })
      .getFormattedData()
    expect(negative.agree).toBe('No')
  })

  it('falls back to Hebrew rather than to nothing when no labels are given', () => {
    const form = { slug: 'x', properties: [{ id: 'agree', name: 'Agree', type: 'checkbox' }] }

    // The class has no Nuxt context and cannot reach i18n itself. An empty
    // label would be worse than an untranslated one: the mention would vanish.
    expect(new FormSubmissionFormatter(form, { agree: true }).getFormattedData().agree).toBe('כן')
    expect(new FormSubmissionFormatter(form, { agree: false }).getFormattedData().agree).toBe('לא')
  })

  it('clears labels when a cached formatter is handed a different form', () => {
    const form = { slug: 'x', properties: [{ id: 'agree', name: 'Agree', type: 'checkbox' }] }
    const formatter = new FormSubmissionFormatter(form, { agree: true })
      .setBooleanLabels({ yes: 'Yes', no: 'No' })

    // Formatters are cached per form slug and reused via `updateData`. Without
    // this reset, one form's language would leak into the next one served.
    formatter.updateData(form, { agree: true })
    expect(formatter.getFormattedData().agree).toBe('כן')
  })

  it('asks for the labels at the one place that can resolve them', () => {
    const source = read('composables/components/useParseMention.js')
    expect(source).toContain('.setBooleanLabels(booleanLabels())')
    expect(source).toContain("t('forms.toggle.yes')")

    // Everything below the SSR guard is client-only, so `useNuxtApp()` resolves
    // — but a mention is core to how a form reads and a lookup is a nicety, so
    // a failure must not take the content down with it.
    expect(source).toContain('catch {')
  })

  it('names the form logo in the reader language, not just in the fallback', () => {
    const source = code(read('components/open/forms/OpenForm.vue'))

    // The fallback was already translated; the branch that actually runs when
    // an owner has set a site name was not. That shape — a translated default
    // beside an untranslated main path — is the one that survives review.
    expect(source).toContain("$t('forms.logo_alt_named', { name: form.seo_meta.site_name })")
    expect(source).not.toMatch(HEBREW)
  })

  it('gives the code field a name and a language', () => {
    const source = code(read('components/forms/heavy/CodeInput.client.vue'))
    expect(source).not.toMatch(HEBREW)

    // The fullscreen control was icon-only with a hover tooltip for a name,
    // which does not exist on touch and is not a dependable accessible name.
    expect(source).toContain(":aria-label=\"$t('forms.code.enter_fullscreen')\"")
  })

  it('ships every key these surfaces now ask for, in both languages', () => {
    const keys = [
      ['forms', 'multiple_field_errors'],
      ['forms', 'character_count'],
      ['forms', 'logo_alt_named'],
      ['forms', 'code', 'fullscreen_title'],
      ['forms', 'code', 'enter_fullscreen'],
      ['forms', 'code', 'exit_fullscreen'],
      ['forms', 'payment', 'stripe_config_missing'],
      ['forms', 'payment', 'stripe_init_failed'],
      ['forms', 'toggle', 'yes'],
      ['forms', 'toggle', 'no'],
    ]

    for (const lang of ['he', 'en']) {
      const dict = JSON.parse(read(`i18n/lang/${lang}.json`))
      for (const path of keys) {
        const value = path.reduce((node, key) => node?.[key], dict)
        expect(typeof value, `${lang}: ${path.join('.')}`).toBe('string')
        expect(value.length, `${lang}: ${path.join('.')}`).toBeGreaterThan(0)
      }
    }
  })

  it('keeps the English copy actually English', () => {
    const dict = JSON.parse(read('i18n/lang/en.json'))
    const suspects = [
      dict.forms.multiple_field_errors,
      dict.forms.character_count,
      dict.forms.logo_alt_named,
      dict.forms.code.fullscreen_title,
      dict.forms.code.enter_fullscreen,
      dict.forms.code.exit_fullscreen,
      dict.forms.payment.stripe_config_missing,
      dict.forms.payment.stripe_init_failed,
    ]

    // Adding a key and pasting the Hebrew into both files is the easiest way to
    // reintroduce exactly the bug this file exists to prevent.
    for (const copy of suspects) {
      expect(copy).not.toMatch(HEBREW)
    }
  })
})
