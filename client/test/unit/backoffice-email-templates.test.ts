import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  emailTemplateErrorCount,
  emailTemplateStatusColor,
  emailTemplateStatusIcon,
  flattenEmailVariables,
} from '../../lib/backoffice/emails.js'

describe('flattenEmailVariables', () => {
  it('splits a fully-qualified path into the group the picker renders under', () => {
    const rows = flattenEmailVariables({
      'user.first_name': { label: 'שם פרטי', sample: 'תומר' },
      'form.title': { label: 'שם הטופס', sample: 'טופס' },
    })

    expect(rows).toEqual([
      { path: 'user.first_name', group: 'user', field: 'first_name', description: 'שם פרטי', sample: 'תומר' },
      { path: 'form.title', group: 'form', field: 'title', description: 'שם הטופס', sample: 'טופס' },
    ])
  })

  // `unsubscribe_url` is a real, required variable with no namespace. Grouping
  // on the first dot without this case drops it from the picker entirely, and
  // it is the one variable a lifecycle template cannot be activated without.
  it('keeps a variable that has no namespace', () => {
    const rows = flattenEmailVariables({ unsubscribe_url: { label: 'קישור הסרה' } })

    expect(rows).toHaveLength(1)
    expect(rows[0].path).toBe('unsubscribe_url')
    expect(rows[0].field).toBe('unsubscribe_url')
  })

  it('splits on the first dot only, so a nested path stays whole', () => {
    const rows = flattenEmailVariables({ 'subscription.plan.name': {} })

    expect(rows[0].group).toBe('subscription')
    expect(rows[0].field).toBe('plan.name')
  })

  it('survives a missing map rather than throwing on the empty state', () => {
    expect(flattenEmailVariables(undefined)).toEqual([])
    expect(flattenEmailVariables({ 'user.name': null })).toEqual([
      { path: 'user.name', group: 'user', field: 'name', description: '', sample: undefined },
    ])
  })
})

describe('emailTemplateErrorCount', () => {
  // The API keys errors by locale, each holding an array. Counting the object's
  // own keys would report the number of *languages* with a problem, so a
  // Hebrew-only template with four broken variables would read "1 error".
  it('counts problems rather than locales', () => {
    expect(emailTemplateErrorCount({ he: ['a', 'b', 'c'], en: ['d'] })).toBe(4)
  })

  it('treats a clean template and a missing field the same way', () => {
    expect(emailTemplateErrorCount({})).toBe(0)
    expect(emailTemplateErrorCount(null)).toBe(0)
    expect(emailTemplateErrorCount(undefined)).toBe(0)
  })

  it('ignores a value that is not a list instead of counting it as one', () => {
    expect(emailTemplateErrorCount({ he: 'not a list' })).toBe(0)
  })
})

describe('email template status presentation', () => {
  it('reserves the success tone for mail that is actually being sent', () => {
    expect(emailTemplateStatusColor('active')).toBe('success')
    expect(emailTemplateStatusColor('draft')).toBe('neutral')
    expect(emailTemplateStatusColor('archived')).toBe('warning')
  })

  it('falls back rather than rendering an empty badge on an unknown status', () => {
    expect(emailTemplateStatusColor('something-new')).toBe('neutral')
    expect(emailTemplateStatusIcon('something-new')).toBe('i-heroicons-document')
  })
})

/**
 * The preview renders admin-authored HTML. Two properties keep that from being
 * a way into the console, and both are one convenience edit away from being
 * lost, so they are asserted against the source.
 */
describe('template preview isolation', () => {
  // Comments stripped first: the component's own prose explains why
  // `document.write` is not used, and a naive search would match that.
  const source = readFileSync(
    resolve(__dirname, '../../components/backoffice/emails/EmailTemplatePreview.vue'),
    'utf8',
  )
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')

  it('renders the email inside a sandboxed frame', () => {
    expect(source).toMatch(/<iframe[\s\S]*?sandbox=""/)
  })

  it('never injects the email HTML into the console document', () => {
    expect(source).toMatch(/srcdoc\s*=/)
    expect(source).not.toMatch(/v-html/)
    expect(source).not.toMatch(/document\.write/)
    expect(source).not.toMatch(/innerHTML/)
  })
})

/**
 * The editor replaces the block array on every change instead of mutating it.
 * The page decides whether there are unsaved changes by comparing a serialised
 * copy of the draft, and an in-place mutation would leave a real edit looking
 * saved — so the save button would be disabled on exactly the content that
 * needed saving.
 */
describe('block editor immutability', () => {
  const source = readFileSync(
    resolve(__dirname, '../../components/backoffice/emails/EmailBlockEditor.vue'),
    'utf8',
  )

  it('emits a new array rather than editing the prop in place', () => {
    expect(source).toMatch(/function commit\(next\)\s*\{\s*emit\('update:modelValue', next\)/)
    expect(source).not.toMatch(/blocks\.value\.(push|splice|sort|shift|unshift)\(/)
  })
})
