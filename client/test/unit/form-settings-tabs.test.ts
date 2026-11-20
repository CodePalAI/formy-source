import { describe, it, expect } from 'vitest'
import {
  SETTINGS_TAB_FIELDS,
  applyTabValues,
  isTabDirty,
  readTabValues,
  validateSettingsTab,
} from '../../lib/forms/form-settings-tabs.js'

describe('settings tab ownership', () => {
  it('covers every tab rendered by the settings modal', () => {
    expect(Object.keys(SETTINGS_TAB_FIELDS).sort()).toEqual([
      'analytics',
      'custom-code',
      'general',
      'security',
      'seo',
      'submission',
    ])
  })

  it('snapshots only the fields the tab owns', () => {
    const form = { title: 'Hi', visibility: 'public', custom_css: 'body{}' }
    const snapshot = readTabValues('general', form)

    expect(Object.keys(snapshot).sort()).toEqual(['closed_text', 'tags', 'title', 'visibility'])
    expect(snapshot.title).toEqual({ present: true, value: 'Hi' })
    expect(snapshot.closed_text).toEqual({ present: false, value: undefined })
  })

  it('detaches the snapshot from the live form', () => {
    const form = { title: 'Hi', seo_meta: { page_title: 'a' } }
    const snapshot = readTabValues('seo', form)
    form.seo_meta.page_title = 'changed'

    expect(snapshot.seo_meta.value.page_title).toBe('a')
  })
})

describe('dirty tracking', () => {
  it('ignores changes made outside the tab', () => {
    const form = { title: 'Hi', custom_css: 'body{}' }
    const baseline = readTabValues('general', form)

    form.custom_css = 'body{color:red}'

    expect(isTabDirty('general', baseline, form)).toBe(false)
  })

  it('notices a change inside the tab', () => {
    const form = { title: 'Hi' }
    const baseline = readTabValues('general', form)

    form.title = 'Hello'

    expect(isTabDirty('general', baseline, form)).toBe(true)
  })

  it('notices a nested change', () => {
    const form = { seo_meta: { page_title: 'a' } }
    const baseline = readTabValues('seo', form)

    form.seo_meta.page_title = 'b'

    expect(isTabDirty('seo', baseline, form)).toBe(true)
  })
})

describe('reverting a tab', () => {
  it('restores changed values and reports what it touched', () => {
    const form = { title: 'Hi', visibility: 'public' }
    const baseline = readTabValues('general', form)

    form.title = 'Hello'
    form.visibility = 'draft'

    expect(applyTabValues('general', form, baseline).sort()).toEqual(['title', 'visibility'])
    expect(form.title).toBe('Hi')
    expect(form.visibility).toBe('public')
  })

  it('removes a key the edit introduced rather than leaving it undefined', () => {
    const form = { title: 'Hi' }
    const baseline = readTabValues('general', form)

    form.closed_text = 'we are closed'
    applyTabValues('general', form, baseline)

    expect(Object.prototype.hasOwnProperty.call(form, 'closed_text')).toBe(false)
  })

  it('leaves fields owned by other tabs alone', () => {
    const form = { title: 'Hi', custom_css: 'body{}' }
    const baseline = readTabValues('general', form)

    form.custom_css = 'changed'
    applyTabValues('general', form, baseline)

    expect(form.custom_css).toBe('changed')
  })

  it('reports nothing when the tab is untouched', () => {
    const form = { title: 'Hi' }
    const baseline = readTabValues('general', form)

    expect(applyTabValues('general', form, baseline)).toEqual([])
  })
})

describe('validateSettingsTab — general', () => {
  it('requires a title', () => {
    expect(validateSettingsTab('general', { title: '   ' })).toEqual([
      { key: 'title', messageKey: 'editor.settings_guard.errors.title_required', messageParams: {} },
    ])
  })

  it('accepts a normal title', () => {
    expect(validateSettingsTab('general', { title: 'Contact us' })).toEqual([])
  })

  it('rejects an over-long title', () => {
    const issues = validateSettingsTab('general', { title: 'x'.repeat(256) })
    expect(issues[0].messageKey).toBe('editor.settings_guard.errors.title_too_long')
  })
})

describe('validateSettingsTab — submission', () => {
  const valid = { title: 'x', submit_button_text: 'Send' }

  it('passes a minimal valid tab', () => {
    expect(validateSettingsTab('submission', valid)).toEqual([])
  })

  it('requires a submit button label', () => {
    const issues = validateSettingsTab('submission', { submit_button_text: '' })
    expect(issues.map(i => i.key)).toContain('submit_button_text')
  })

  it.each([0, -1, 1.5, 'abc'])('rejects retention value %s', (value) => {
    const issues = validateSettingsTab('submission', { ...valid, submission_retention_value: value })
    expect(issues.map(i => i.key)).toContain('submission_retention_value')
  })

  it.each(['', null, undefined, 30, '30'])('accepts retention value %s', (value) => {
    const issues = validateSettingsTab('submission', { ...valid, submission_retention_value: value })
    expect(issues.map(i => i.key)).not.toContain('submission_retention_value')
  })

  it('rejects a malformed redirect url', () => {
    const issues = validateSettingsTab('submission', { ...valid, redirect_url: 'notaurl' })
    expect(issues.map(i => i.key)).toContain('redirect_url')
  })

  it('rejects a non-http protocol', () => {
    const issues = validateSettingsTab('submission', { ...valid, redirect_url: 'javascript:alert(1)' })
    expect(issues.map(i => i.key)).toContain('redirect_url')
  })

  it.each([
    'https://example.com/thanks',
    'http://example.com',
    '/thanks',
    'https://example.com/{{field_a}}',
  ])('accepts redirect url %s', (value) => {
    const issues = validateSettingsTab('submission', { ...valid, redirect_url: value })
    expect(issues.map(i => i.key)).not.toContain('redirect_url')
  })

  it('will not ship a CTA label without a destination', () => {
    const issues = validateSettingsTab('submission', { ...valid, success_cta_text: 'Book a call' })
    expect(issues.map(i => i.key)).toContain('success_cta_url')
  })

  it('ignores a CTA url when there is no label', () => {
    const issues = validateSettingsTab('submission', { ...valid, success_cta_url: '' })
    expect(issues).toEqual([])
  })

  it('requires a re-fill label once re-filling is on', () => {
    const issues = validateSettingsTab('submission', { ...valid, re_fillable: true, re_fill_button_text: '' })
    expect(issues.map(i => i.key)).toContain('re_fill_button_text')
  })

  it('requires an edit label once editable submissions are on', () => {
    const issues = validateSettingsTab('submission', {
      ...valid,
      editable_submissions: true,
      editable_submissions_button_text: '',
    })
    expect(issues.map(i => i.key)).toContain('editable_submissions_button_text')
  })
})

describe('validateSettingsTab — security', () => {
  it('accepts an empty tab', () => {
    expect(validateSettingsTab('security', {})).toEqual([])
  })

  it.each([0, -3, 2.5])('rejects max submissions %s', (value) => {
    const issues = validateSettingsTab('security', { max_submissions_count: value })
    expect(issues.map(i => i.key)).toContain('max_submissions_count')
  })

  it('accepts a cleared max submissions field', () => {
    expect(validateSettingsTab('security', { max_submissions_count: '' })).toEqual([])
  })

  it('rejects an unparseable closing date', () => {
    const issues = validateSettingsTab('security', { closes_at: 'not-a-date' })
    expect(issues.map(i => i.key)).toContain('closes_at')
  })

  it('accepts a real closing date', () => {
    expect(validateSettingsTab('security', { closes_at: '2030-01-01 10:00:00' })).toEqual([])
  })

  it('requires a provider once captcha is enabled', () => {
    const issues = validateSettingsTab('security', { use_captcha: true, captcha_provider: null })
    expect(issues.map(i => i.key)).toContain('captcha_provider')
  })
})

describe('validateSettingsTab — seo', () => {
  it('leaves an empty slug alone', () => {
    expect(validateSettingsTab('seo', { slug: '' })).toEqual([])
  })

  it.each(['Has Spaces', 'UPPER', 'trailing-', 'under_score'])('rejects slug %s', (slug) => {
    const issues = validateSettingsTab('seo', { slug })
    expect(issues[0].messageKey).toBe('editor.settings_guard.errors.slug_invalid')
  })

  it('rejects a too-short slug', () => {
    const issues = validateSettingsTab('seo', { slug: 'ab' })
    expect(issues[0].messageKey).toBe('editor.settings_guard.errors.slug_too_short')
  })

  it('accepts a normal slug', () => {
    expect(validateSettingsTab('seo', { slug: 'contact-us-2024' })).toEqual([])
  })

  // The SEO tab already meters title/description length; blocking navigation on
  // a soft best-practice would be wrong.
  it('does not block on a long page title', () => {
    expect(validateSettingsTab('seo', { seo_meta: { page_title: 'x'.repeat(200) } })).toEqual([])
  })
})

describe('validateSettingsTab — analytics and custom code', () => {
  it('reuses the save preflight rules for analytics', () => {
    const issues = validateSettingsTab('analytics', { analytics: { provider: 'google_analytics', tracking_id: '' } })
    expect(issues.map(i => i.key)).toContain('analytics.tracking_id')
  })

  it('accepts analytics with no provider', () => {
    expect(validateSettingsTab('analytics', { analytics: { provider: null } })).toEqual([])
  })

  it('never blocks on custom code', () => {
    expect(validateSettingsTab('custom-code', { custom_code: '<not valid html', custom_css: '}{' })).toEqual([])
  })
})

describe('validateSettingsTab — guards', () => {
  it('returns nothing for an unknown tab', () => {
    expect(validateSettingsTab('nope', { title: '' })).toEqual([])
  })

  it('returns nothing without a form', () => {
    expect(validateSettingsTab('general', null)).toEqual([])
  })
})
