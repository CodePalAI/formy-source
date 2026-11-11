import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COUNTRY_FLAG_DIR, countryFlagFile, countryFlagPath } from '../../lib/forms/country-flag.js'
import countryCodes from '../../data/country_codes.json'

const clientRoot = resolve(__dirname, '../..')
const flagDir = resolve(clientRoot, `public${COUNTRY_FLAG_DIR}`)

function pngSize(bytes: Buffer) {
  expect(bytes.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  expect(bytes.toString('latin1', 12, 16)).toBe('IHDR')
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

describe('country flag paths', () => {
  it('maps a country code to its file under the versioned flag directory', () => {
    expect(countryFlagPath('IL')).toBe('/img/flags/v1/il.png')
    expect(countryFlagPath('us')).toBe('/img/flags/v1/us.png')
    expect(countryFlagPath(' GB ')).toBe('/img/flags/v1/gb.png')
  })

  it('keeps the package rename of Andorra, so no flag is called ad', () => {
    expect(countryFlagFile('AD')).toBe('andorra')
    expect(countryFlagPath('ad')).toBe('/img/flags/v1/andorra.png')
  })

  it('has no path without a country', () => {
    expect(countryFlagPath('')).toBe('')
    expect(countryFlagPath(null)).toBe('')
    expect(countryFlagPath(undefined)).toBe('')
  })
})

describe('country flag images', () => {
  const pngs = readdirSync(flagDir).filter((name) => name.endsWith('.png'))

  it('has exactly one flag per country the phone field offers', () => {
    const expected = countryCodes.map((country) => `${countryFlagFile(country.code)}.png`).sort()
    expect(new Set(expected).size).toBe(countryCodes.length)
    expect(pngs.sort()).toEqual(expected)
  })

  it('stores every flag as the 52x39 box the old sprite showed', () => {
    for (const name of pngs) {
      const bytes = readFileSync(resolve(flagDir, name))
      expect(pngSize(bytes), name).toEqual({ width: 52, height: 39 })
      expect(bytes.length, name).toBeLessThan(8 * 1024)
    }
  })

  it('ships the licence of the flags beside them', () => {
    const licence = readFileSync(resolve(flagDir, 'LICENSE.txt'), 'utf8')
    expect(licence).toContain('Copyright (c) 2018 P3trur0')
    expect(licence).toContain('Copyright (c) 2013 Panayiotis Lipiridis')
  })
})

// vue-country-flag-next inlines its whole sprite into its JavaScript (217 KB
// brotli) and injects its CSS only in the browser. Importing it again would
// put that back into every form with a phone field.
describe('vue-country-flag-next', () => {
  it('is no longer a dependency', () => {
    const pkg = JSON.parse(readFileSync(resolve(clientRoot, 'package.json'), 'utf8'))
    expect(pkg.dependencies).not.toHaveProperty('vue-country-flag-next')
    expect(pkg.devDependencies ?? {}).not.toHaveProperty('vue-country-flag-next')
  })

  // It reads every client source: on a loaded machine that takes longer than
  // the unit project's 5 s default.
  it('is imported by no client source', () => {
    const specifier = /['"]vue-country-flag-next(?:\/[^'"]*)?['"]/
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = resolve(dir, entry.name)
        if (entry.isDirectory()) walk(path)
        else if (/\.(vue|js|mjs|ts)$/.test(entry.name) && specifier.test(readFileSync(path, 'utf8'))) {
          offenders.push(path.slice(clientRoot.length + 1))
        }
      }
    }
    for (const dir of ['components', 'composables', 'layouts', 'lib', 'middleware', 'pages', 'plugins', 'server', 'stores', 'utils']) {
      if (existsSync(resolve(clientRoot, dir))) walk(resolve(clientRoot, dir))
    }
    expect(offenders).toEqual([])
  }, 60_000)
})
