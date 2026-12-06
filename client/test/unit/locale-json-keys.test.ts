import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { findDuplicateJsonKeys } from '../utils/json-duplicate-keys.js'

describe('raw locale JSON keys', () => {
  // Each bundle is about 1 MB; on a busy CI shard the scan can outlast the 5 s default.
  it.each(['en', 'he'])('has no duplicate keys in %s.json before translation parsing', (locale) => {
    const source = readFileSync(new URL(`../../i18n/lang/${locale}.json`, import.meta.url), 'utf8')

    expect(findDuplicateJsonKeys(source)).toEqual([])
  }, 30_000)
})

describe('duplicate JSON key detection', () => {
  it('detects different and equal duplicate values, including objects inside arrays', () => {
    const source = readFileSync(new URL('../fixtures/locales/duplicate-keys.json', import.meta.url), 'utf8')

    expect(findDuplicateJsonKeys(source)).toEqual([
      { path: 'admin.backoffice.users.detail_email', line: 6, column: 9 },
      { path: 'admin.backoffice.users.equal_value', line: 8, column: 9 },
      { path: 'rows.0.name', line: 15, column: 7 },
    ])
  })

  it('allows repeated names in separate objects and nested scopes', () => {
    const source = String.raw`{
      "name": "Root",
      "parent": { "name": "Parent", "parent": { "name": "Child" } },
      "sibling": { "name": "Sibling" },
      "rows": [{ "name": "First" }, { "name": "Second" }],
      "text": "Not a property: \"name\": { }, \"name\": [ ]"
    }`

    expect(findDuplicateJsonKeys(source)).toEqual([])
  })

  it('compares decoded key names rather than their source spelling', () => {
    const source = String.raw`{ "email": "First", "em\u0061il": "Second" }`

    expect(findDuplicateJsonKeys(source).map(({ path }) => path)).toEqual(['email'])
  })

  it.each([
    '{ "name": "Trailing comma", }',
    '{ name: "Unquoted key" }',
    '{ "name": "Unfinished"',
  ])('rejects malformed JSON instead of reporting it as duplicate-free: %s', (source) => {
    expect(() => findDuplicateJsonKeys(source)).toThrow()
  })
})
