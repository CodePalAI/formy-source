import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  ATTRIBUTION_MAX_VALUE_LENGTH,
  ATTRIBUTION_PARAMETERS,
  attributionColumnId,
  attributionColumnAccessor,
  attributionParameterFromColumnId,
  detectedAttributionParameters,
  sanitizeAttribution,
  extractAttribution,
  mergeAttribution,
} from '../../lib/forms/submissionAttribution'

const repoRoot = resolve(__dirname, '../../..')

describe('submission attribution — allowlist', () => {
  it('is a closed allowlist, not a utm_* prefix match', () => {
    expect(sanitizeAttribution({ utm_evil: 'x', utm_source: 'newsletter' })).toEqual({
      utm_source: 'newsletter',
    })
  })

  // The attribution protocol is hand-copied into six files: this lib, the PHP
  // service, and four standalone widgets that cannot import either. Drift means
  // a value captured in one embed mode is silently dropped in another, so the
  // guard below compares the extracted allowlists and length caps for real
  // equality — same members, same order, same cap — rather than merely checking
  // that each name appears somewhere in the file.
  const protocolCopies = [
    'client/lib/forms/submissionAttribution.js',
    'api/app/Service/Forms/SubmissionAttribution.php',
    'client/public/widgets/opnform-sdk.js',
    'client/public/widgets/opnform-sdk.min.js',
    'client/public/widgets/embed.js',
    'client/public/widgets/embed-min.js',
  ]

  // The first bracketed literal containing `utm_source`, which is the allowlist
  // in every copy regardless of how it is named or whether it is minified.
  const extractAllowlist = (source: string): string[] => {
    const anchor = source.indexOf('utm_source')
    const block = source.slice(source.lastIndexOf('[', anchor), source.indexOf(']', anchor))
    return [...block.matchAll(/['"]([a-z_]+)['"]/g)].map(match => match[1])
  }

  // Every way the copies express the cap: a named constant, or the inline
  // bound in the sanitisation guard itself.
  const extractCaps = (source: string): string[] =>
    [...source.matchAll(/(?:MAX_VALUE_LENGTH\s*=\s*|length\s*<=\s*|mb_strlen\([^)]*\)\s*<=\s*)(\d+)/g)]
      .map(match => match[1])

  it.each(protocolCopies)('keeps the attribution allowlist identical in %s', copy => {
    const source = readFileSync(resolve(repoRoot, copy), 'utf8')

    expect(extractAllowlist(source), `${copy} drifted from the shared allowlist`)
      .toEqual([...ATTRIBUTION_PARAMETERS])
  })

  it.each(protocolCopies)('keeps the attribution length cap identical in %s', copy => {
    const source = readFileSync(resolve(repoRoot, copy), 'utf8')
    const caps = extractCaps(source)

    // An empty result means the sanitisation guard itself went missing, which
    // would let that copy accept values every other copy rejects.
    expect(caps.length, `${copy} has no length guard`).toBeGreaterThan(0)
    for (const cap of caps) {
      expect(Number(cap), `${copy} drifted from the shared length cap`)
        .toBe(ATTRIBUTION_MAX_VALUE_LENGTH)
    }
  })

  it.each(protocolCopies.filter(copy => copy.endsWith('.js')))(
    'keeps the whitespace guard in %s',
    copy => {
      const source = readFileSync(resolve(repoRoot, copy), 'utf8')

      expect(source, `${copy} lost its trim guard`).toContain('trim()')
    },
  )
})

describe('submission attribution — sanitize', () => {
  it('drops blank, whitespace-only, non-string and over-long values', () => {
    expect(
      sanitizeAttribution({
        utm_source: '',
        utm_medium: '   ',
        utm_campaign: 42,
        utm_term: 'x'.repeat(ATTRIBUTION_MAX_VALUE_LENGTH + 1),
        utm_content: 'x'.repeat(ATTRIBUTION_MAX_VALUE_LENGTH),
      }),
    ).toEqual({ utm_content: 'x'.repeat(ATTRIBUTION_MAX_VALUE_LENGTH) })
  })

  it('returns an empty object for non-objects and arrays', () => {
    expect(sanitizeAttribution(null)).toEqual({})
    expect(sanitizeAttribution(undefined)).toEqual({})
    expect(sanitizeAttribution('utm_source=x')).toEqual({})
    expect(sanitizeAttribution(['utm_source'])).toEqual({})
  })

  it('preserves Hebrew campaign names verbatim', () => {
    expect(sanitizeAttribution({ utm_campaign: 'קמפיין-קיץ' })).toEqual({
      utm_campaign: 'קמפיין-קיץ',
    })
  })
})

describe('submission attribution — extract', () => {
  it('reads a query string or a URLSearchParams', () => {
    expect(extractAttribution('?utm_source=newsletter&ignored=1')).toEqual({
      utm_source: 'newsletter',
    })
    expect(extractAttribution(new URLSearchParams('gclid=abc'))).toEqual({ gclid: 'abc' })
  })

  it('takes the first usable value, so an empty duplicate cannot erase a campaign', () => {
    expect(extractAttribution('?utm_source=&utm_source=newsletter')).toEqual({
      utm_source: 'newsletter',
    })
  })

  it('decodes percent-encoded Hebrew campaign names', () => {
    expect(extractAttribution('?utm_campaign=' + encodeURIComponent('קמפיין-קיץ'))).toEqual({
      utm_campaign: 'קמפיין-קיץ',
    })
  })

  it('returns an empty object for missing input', () => {
    expect(extractAttribution('')).toEqual({})
    expect(extractAttribution(null)).toEqual({})
  })
})

describe('submission attribution — merge precedence', () => {
  it('lets the deliberate iframe value beat the incidental parent value', () => {
    expect(
      mergeAttribution({ utm_source: 'iframe' }, { utm_source: 'parent', utm_medium: 'email' }),
    ).toEqual({ utm_source: 'iframe', utm_medium: 'email' })
  })

  it('falls back to the parent when the iframe value is unusable', () => {
    expect(mergeAttribution({ utm_source: '  ' }, { utm_source: 'parent' })).toEqual({
      utm_source: 'parent',
    })
  })
})

describe('submission attribution — table columns', () => {
  it('round-trips a column id', () => {
    for (const parameter of ATTRIBUTION_PARAMETERS) {
      expect(attributionParameterFromColumnId(attributionColumnId(parameter))).toBe(parameter)
    }
  })

  it('rejects ids outside the allowlist', () => {
    expect(attributionParameterFromColumnId('meta.attribution.utm_evil')).toBeNull()
    expect(attributionParameterFromColumnId('utm_source')).toBeNull()
    expect(attributionParameterFromColumnId(null)).toBeNull()
  })

  it('reads the flattened literal key rather than a nested path', () => {
    const row = { 'meta.attribution.utm_source': 'newsletter', meta: { attribution: {} } }
    expect(attributionColumnAccessor('utm_source')(row)).toBe('newsletter')
    expect(attributionColumnAccessor('utm_medium')(row)).toBeUndefined()
  })

  it('detects only parameters the form has actually seen', () => {
    expect(
      detectedAttributionParameters([
        { 'meta.attribution.utm_source': 'newsletter' },
        { 'meta.attribution.utm_medium': '' },
        null,
      ]),
    ).toEqual(['utm_source'])
    expect(detectedAttributionParameters(null)).toEqual([])
  })
})

describe('submission attribution — Hebrew labels', () => {
  const he = JSON.parse(readFileSync(resolve(repoRoot, 'client/i18n/lang/he.json'), 'utf8'))
  const en = JSON.parse(readFileSync(resolve(repoRoot, 'client/i18n/lang/en.json'), 'utf8'))

  it('has a Hebrew and English label for every parameter', () => {
    for (const parameter of ATTRIBUTION_PARAMETERS) {
      expect(he.forms.submissions.attribution[parameter], `he: ${parameter}`).toBeTruthy()
      expect(en.forms.submissions.attribution[parameter], `en: ${parameter}`).toBeTruthy()
    }
  })

  it('translates the UTM concepts rather than transliterating them', () => {
    expect(he.forms.submissions.attribution.utm_source).toContain('מקור')
    expect(he.forms.submissions.attribution.utm_campaign).toContain('קמפיין')
  })

  it('keeps ad-network click ids qualified in Hebrew', () => {
    expect(he.forms.submissions.attribution.gclid).toContain('מזהה קליק')
    expect(he.forms.submissions.attribution.fbclid).toContain('מזהה קליק')
  })
})
