import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// h3 keeps `statusMessage` for the HTTP status line, which holds Latin-1 only,
// and warns "[h3] Please prefer using `message` ..." in the server log on
// every error whose `statusMessage` it would have to strip, such as Hebrew.
// Text meant for people goes in `message`.
const root = resolve(import.meta.dirname, '../..')
const sources = ['components', 'composables', 'layouts', 'lib', 'middleware', 'pages', 'plugins', 'server']

describe('createError status messages', () => {
  it('keeps every literal statusMessage to Latin-1', () => {
    const offenders: string[] = []
    for (const dir of sources) {
      for (const entry of readdirSync(resolve(root, dir), { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || !/\.(vue|js|ts|mjs)$/.test(entry.name)) continue
        const file = join(entry.parentPath, entry.name)
        const text = readFileSync(file, 'utf8')
        for (const match of text.matchAll(/statusMessage:\s*(['"`])((?:(?!\1)[^\\]|\\.)*)\1/g)) {
          if (/[^\u0000-\u00FF]/.test(match[2])) offenders.push(`${file.slice(root.length + 1)}: ${match[2]}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })
})
