import { describe, it, expect } from 'vitest'
import { humanizeToken, translateEnum } from '../../lib/backoffice/labels.js'

// A stand-in for vue-i18n, which returns the key unchanged when nothing matches.
const dictionary: Record<string, string> = {
  'status_success': 'הצליח',
  'status_failure': 'נכשל',
}
const t = (key: string) => dictionary[key] ?? key

describe('humanizeToken', () => {
  it('turns a snake_case token into a readable label', () => {
    expect(humanizeToken('past_due')).toBe('Past due')
    expect(humanizeToken('trialing')).toBe('Trialing')
    expect(humanizeToken('needs-review')).toBe('Needs review')
  })

  it('collapses runs of separators and whitespace', () => {
    expect(humanizeToken('  awaiting__payment  ')).toBe('Awaiting payment')
  })

  it('is empty for absent values', () => {
    expect(humanizeToken(null)).toBe('')
    expect(humanizeToken(undefined)).toBe('')
    expect(humanizeToken('   ')).toBe('')
  })

  it('leaves an already-readable label alone', () => {
    expect(humanizeToken('Enterprise')).toBe('Enterprise')
  })
})

describe('translateEnum', () => {
  it('uses the translation when the key resolves', () => {
    expect(translateEnum(t, 'status_', 'success')).toBe('הצליח')
    expect(translateEnum(t, 'status_', 'failure')).toBe('נכשל')
  })

  /**
   * The case that put `admin.backoffice.audit.status_failed` on screen: the
   * backend grew a value the translations do not carry.
   */
  it('degrades to the value itself rather than leaking the key', () => {
    expect(translateEnum(t, 'status_', 'failed')).toBe('Failed')
    expect(translateEnum(t, 'status_', 'past_due')).toBe('Past due')
  })

  it('never renders anything that looks like a translation key', () => {
    for (const value of ['failed', 'weird.value', 'A_B_C']) {
      expect(translateEnum(t, 'admin.backoffice.audit.status_', value)).not.toContain('admin.backoffice')
    }
  })

  it('falls back for an absent value', () => {
    expect(translateEnum(t, 'status_', null)).toBe('—')
    expect(translateEnum(t, 'status_', undefined)).toBe('—')
    expect(translateEnum(t, 'status_', '')).toBe('—')
    expect(translateEnum(t, 'status_', null, 'n/a')).toBe('n/a')
  })

  it('tolerates a translator that returns nothing at all', () => {
    expect(translateEnum(() => '', 'status_', 'trialing')).toBe('Trialing')
    expect(translateEnum(() => undefined as any, 'status_', 'trialing')).toBe('Trialing')
  })

  it('trims the value before building the key', () => {
    expect(translateEnum(t, 'status_', '  success  ')).toBe('הצליח')
  })

  it('coerces non-string values', () => {
    expect(translateEnum(t, 'status_', 42)).toBe('42')
    expect(translateEnum(t, 'status_', true)).toBe('True')
  })
})
