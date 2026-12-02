/**
 * What the respondent is shown once the form is gone from the screen.
 *
 * `OpenForm` picks one of four mutually exclusive views. The order of those
 * branches is the whole behaviour, and it was wrong: the closure notice was
 * tested before the submitted view, so a respondent whose own answer filled
 * the form's quota -- flipping `max_number_of_submissions_reached` -- was told
 * the form was closed rather than thanked for the answer they had just given.
 *
 * Password still comes first, because an unauthenticated visitor must not see
 * anything else at all.
 */
import { describe, expect, it, beforeAll } from 'vitest'

describe('which view replaces the form', () => {
  let branches: string[]
  beforeAll(async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const source = readFileSync(
      resolve(__dirname, '../../components/open/forms/OpenForm.vue'),
      'utf8',
    )
    // The root template closes last. `indexOf` would stop at the first nested
    // `<template #slot>` and hide every branch declared after it.
    const template = source.slice(0, source.lastIndexOf('</template>'))
    branches = [...template.matchAll(/\bkey="(password|alerts|submitted)"/g)].map(m => m[1])
  })

  it('asks about the password first', () => {
    expect(branches[0]).toBe('password')
  })

  it('thanks a respondent who has just submitted, before any closure notice', () => {
    expect(branches.indexOf('submitted')).toBeGreaterThan(-1)
    expect(branches.indexOf('alerts')).toBeGreaterThan(-1)
    expect(branches.indexOf('submitted')).toBeLessThan(branches.indexOf('alerts'))
  })

  it('still has all three, so a reorder cannot silently drop one', () => {
    expect([...branches].sort()).toEqual(['alerts', 'password', 'submitted'])
  })
})

/**
 * The success page itself. Replacing the form is obvious on screen and silent
 * to a screen reader: the submit button leaves the document and focus falls
 * back to <body>. On a form standing in for a signature, "did that work?" is
 * not a question to leave anyone holding.
 */
describe('the success page', () => {
  let source: string
  beforeAll(async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    source = readFileSync(
      resolve(__dirname, '../../components/open/forms/FormSuccessPage.vue'),
      'utf8',
    )
  })

  it('can take focus, so the confirmation is read out', () => {
    const root = source.slice(source.indexOf('<div'), source.indexOf('>', source.indexOf('<div')))
    expect(root).toMatch(/tabindex="-1"/)
    expect(source).toMatch(/\.focus\(/)
  })

  it('states the confirmation itself rather than trusting the author to', () => {
    // `submitted_text` is author-written and may be empty, so it cannot be the
    // only thing that says the submission went through.
    expect(source).toMatch(/forms\.submitted_announcement/)
    const heading = source.match(/<h2[^>]*>[\s\S]*?<\/h2>/)?.[0] ?? ''
    expect(heading).toMatch(/forms\.submitted_announcement/)
  })

  it('has that confirmation in both languages', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    for (const lang of ['he', 'en']) {
      const dictionary = JSON.parse(
        readFileSync(resolve(__dirname, `../../i18n/lang/${lang}.json`), 'utf8'),
      )
      expect(dictionary.forms.submitted_announcement, lang).toBeTruthy()
    }
    const he = JSON.parse(
      readFileSync(resolve(__dirname, '../../i18n/lang/he.json'), 'utf8'),
    )
    expect(he.forms.submitted_announcement).toMatch(/[\u0590-\u05FF]/)
  })
})
