import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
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

  // Neither collection is installed, so an icon from one is fetched from the
  // public Iconify API: in the browser, and by the server render, which gives
  // up after 1.5 s and ships the icon blank (the login and sign-up pages
  // render Facebook's). The few icons the app shows are copied into the
  // `opnform` custom collection (public/icons/simple-icons-*.svg and
  // mdi-*.svg) instead.
  it('takes no icon from the two uninstalled collections', () => {
    const sources = ['components', 'composables', 'layouts', 'lib', 'pages', 'data']
    const uses: string[] = []
    for (const dir of sources) {
      for (const entry of readdirSync(resolve(root, dir), { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || !/\.(vue|js|ts|json)$/.test(entry.name)) continue
        const file = join(entry.parentPath, entry.name)
        const text = readFileSync(file, 'utf8')
        if (/(?<![\w-])(?:i-(?:mdi|simple-icons)-[a-z0-9]|(?:mdi|simple-icons):[a-z0-9])/.test(text)) {
          uses.push(file.slice(root.length + 1))
        }
      }
    }
    expect(uses).toEqual([])
  })
})
