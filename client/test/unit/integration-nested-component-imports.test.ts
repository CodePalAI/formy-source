import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const clientRoot = resolve(here, '../..')

/**
 * `~/components` is registered with Nuxt's default `pathPrefix: true`, so a
 * component nested at `open/integrations/components/Thing.vue` is auto-imported
 * as `OpenIntegrationsComponentsThing` — never as `Thing`. Writing `<Thing />`
 * resolves to nothing and renders an empty element, silently: the panel simply
 * has a hole where its controls were.
 *
 * A component test cannot catch this, because it imports the component itself.
 * Only reading the consumers can.
 */
const NESTED_DIRS = ['open/integrations/components']

function toPascalCase(tag: string): string {
  return tag
    .split('-')
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')
}

function usedComponentNames(source: string): string[] {
  // Strip script blocks wherever they sit. Splitting on the first `<script`
  // yields an empty template for a script-first SFC, and an empty template
  // passes every assertion by having nothing in it.
  const template = source.replace(/<script[\s\S]*?<\/script>/g, '')

  // Vue resolves `<google-account-picker />` and `<GoogleAccountPicker />` to
  // the same component, and this codebase writes both, so a PascalCase-only
  // scan would be a guard with a hole in exactly the shape of the bug.
  const tags = [...template.matchAll(/<([A-Za-z][A-Za-z0-9-]*)\b/g)].map(match => match[1])

  return [...new Set(tags.map(toPascalCase))]
}

function importedNames(source: string): string[] {
  return [...source.matchAll(/import\s+([A-Za-z0-9_]+)\s+from/g)].map(match => match[1])
}

describe('nested integration components are imported, not assumed', () => {
  const consumers = [
    'components/open/integrations/GoogleSheetsIntegration.vue',
    'components/open/integrations/GoogleDriveIntegration.vue',
    'components/open/integrations/EmailIntegration.vue',
    'components/open/integrations/WebhookIntegration.vue',
    'components/open/integrations/SlackIntegration.vue',
    'components/open/integrations/DiscordIntegration.vue',
    'components/open/integrations/TelegramIntegration.vue',
    'components/open/integrations/ZapierIntegration.vue',
    'components/open/integrations/MakeIntegration.vue',
    'components/open/integrations/MorningIntegration.vue',
  ]

  // Read the directory rather than `.nuxt/components.d.ts`, so this holds in a
  // checkout that has never been prepared.
  const nestedComponents = new Set(
    NESTED_DIRS.flatMap(dir =>
      readdirSync(resolve(clientRoot, 'components', dir))
        .filter(name => name.endsWith('.vue'))
        .map(name => name.replace(/\.vue$/, ''))
    )
  )

  it.each(consumers)('%s imports every nested component it renders', (relative) => {
    const source = readFileSync(resolve(clientRoot, relative), 'utf8')
    const imported = new Set(importedNames(source))

    const unimported = usedComponentNames(source)
      .filter(name => nestedComponents.has(name))
      .filter(name => !imported.has(name))

    expect(unimported).toEqual([])
  })
})
