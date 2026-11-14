import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import clientRegistry from '../../data/forms/integrations.json'

const root = resolve(import.meta.dirname, '../..')
const apiRegistry = JSON.parse(
  readFileSync(resolve(root, '../api/resources/data/forms/integrations.json'), 'utf8'),
)
const packageJson = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))

function collectionOf(icon: string) {
  if (icon.startsWith('i-')) return icon.slice(2).split('-')[0]
  return icon.split(':')[0]
}

describe('integration icon collections', () => {
  it.each([
    ['client', clientRegistry],
    ['api', apiRegistry],
  ])('keeps the %s catalog on local collections', (_name, registry) => {
    const collections = new Set(
      Object.values(registry).map(integration => collectionOf(integration.icon)),
    )

    expect(collections).not.toContain('mdi')
    expect(collections).not.toContain('simple-icons')

    for (const collection of collections) {
      if (collection === 'opnform') continue
      expect({
        ...packageJson.dependencies,
        ...packageJson.devDependencies,
      }).toHaveProperty(`@iconify-json/${collection}`)
    }
  })

  it('does not reinstall the two multi-megabyte fallback collections', () => {
    expect(packageJson.devDependencies).not.toHaveProperty('@iconify-json/mdi')
    expect(packageJson.devDependencies).not.toHaveProperty('@iconify-json/simple-icons')
  })
})
