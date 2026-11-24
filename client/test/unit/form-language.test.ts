import { describe, expect, it } from 'vitest'
import { inferHebrewOrEnglish, resolveDocumentDirection, resolveDocumentLanguage, resolveFormDirection, resolveFormLanguage } from '../../lib/forms/form-language.js'

describe('form language resolution', () => {
  it('repairs stale Hebrew metadata when respondent-facing copy is English', () => {
    const form = {
      language: 'he',
      layout_rtl: true,
      title: 'Donation Form',
      description: 'Your support helps us continue our mission.',
      properties: [
        { name: 'Name', help: 'Please enter your full name.' },
        { name: 'Email', placeholder: 'you@example.com' },
      ],
      workspace: { name: 'סביבת העבודה שלי' },
    }

    expect(inferHebrewOrEnglish(form)).toBe('en')
    expect(resolveFormLanguage(form)).toBe('en')
    expect(resolveFormDirection(form)).toBe('ltr')
  })

  it('repairs stale English metadata when respondent-facing copy is Hebrew', () => {
    const form = {
      language: 'en',
      layout_rtl: false,
      title: 'טופס תרומה',
      description: 'התמיכה שלכם עוזרת לנו להמשיך בפעילות.',
      properties: [{ name: 'שם מלא', help: 'נא להזין שם מלא.' }],
    }

    expect(resolveFormLanguage(form)).toBe('he')
    expect(resolveFormDirection(form)).toBe('rtl')
  })

  it('preserves configured non-Hebrew locales', () => {
    const form = {
      language: 'fr-FR',
      layout_rtl: true,
      title: 'Formulaire de contact',
    }

    expect(resolveFormLanguage(form)).toBe('fr')
    expect(resolveFormDirection(form)).toBe('ltr')
  })

  it('uses configured metadata when copy has no dominant script', () => {
    const form = {
      language: 'he',
      layout_rtl: true,
      title: '123',
      properties: [],
    }

    expect(resolveFormLanguage(form)).toBe('he')
    expect(resolveFormDirection(form)).toBe('rtl')
  })

  it('keeps Hebrew document forms RTL without inferring language from PDF metadata', () => {
    const form = {
      language: 'he',
      layout_rtl: true,
      title: 'חתימה על הסכם שירות',
      properties: [{ name: 'שם מלא', help: 'השם כפי שצריך להופיע במסמך' }, { name: 'חתימה' }],
      document_template: { file_name: 'Original service agreement for electronic signature.pdf' },
    }

    expect(resolveFormLanguage(form)).toBe('he')
    expect(resolveFormDirection(form)).toBe('rtl')
  })
})
describe('document language resolution for public form pages', () => {
  // Regression: /forms/<missing-slug> renders the Hebrew "form not found" page,
  // but the page sourced html dir/lang straight from the (absent) form. With no
  // copy to infer from, resolveFormLanguage reports 'en', so production served
  // `<html dir="ltr" lang="en">` over Hebrew content.
  it('falls back to the app language when the form is absent', () => {
    for (const absent of [null, undefined]) {
      expect(resolveDocumentLanguage(absent, 'he-IL')).toBe('he-IL')
      expect(resolveDocumentDirection(absent, 'rtl')).toBe('rtl')
    }
  })

  it('does not inherit the en/ltr default that a form-less lookup produces', () => {
    expect(resolveFormLanguage(null)).toBe('en')
    expect(resolveFormDirection(null)).toBe('ltr')

    expect(resolveDocumentLanguage(null, 'he-IL')).not.toBe('en')
    expect(resolveDocumentDirection(null, 'rtl')).not.toBe('ltr')
  })

  it('still lets a loaded form override the app language', () => {
    const englishForm = { language: 'en', title: 'Contact us today please' }

    expect(resolveDocumentLanguage(englishForm, 'he-IL')).toBe('en')
    expect(resolveDocumentDirection(englishForm, 'rtl')).toBe('ltr')
  })

  it('keeps a Hebrew form RTL regardless of the app fallback', () => {
    const hebrewForm = { title: 'שלום עולם זה טופס' }

    expect(resolveDocumentLanguage(hebrewForm, 'en')).toBe('he')
    expect(resolveDocumentDirection(hebrewForm, 'ltr')).toBe('rtl')
  })
})
