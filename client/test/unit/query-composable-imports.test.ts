import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { queryAutoImports } from '../../query-auto-imports.js'

/**
 * Nuxt only auto-imports `composables/*` and `composables/*\/index.*`.
 * Nested query composables must be explicitly registered at their defining
 * modules or imported by their callers. Check both the registry and Nuxt's
 * generated origins: a name alone could still resolve through a cyclic barrel.
 */

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const QUERY_DIR = 'composables/query'
const SCAN_DIRS = ['components', 'pages', 'layouts', 'composables', 'stores', 'lib', 'plugins', 'middleware']
const registeredNames = new Set(queryAutoImports.map(({ name }) => name))

type ImportOrigin = { name: string, imported: string, from: string }

const resolveOrigin = (from: string, manifest: string): string => {
  const path = /^[~@]\//.test(from)
    ? resolve(clientRoot, from.slice(2))
    : from.startsWith('.') || isAbsolute(from)
      ? resolve(dirname(manifest), from)
      : from
  return path.replace(/\.[cm]?[jt]s$/, '')
}

const readManifest = (path: string): string => {
  expect(existsSync(path), `Run nuxt prepare to generate ${relative(clientRoot, path)}`).toBe(true)
  return readFileSync(path, 'utf8')
}

const generatedExports = (): ImportOrigin[] => {
  const manifest = resolve(clientRoot, '.nuxt/imports.d.ts')
  return [...readManifest(manifest).matchAll(/export\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)]
    .flatMap((match) => match[1].split(',').flatMap((part) => {
      const binding = part.trim()
      if (!binding || binding.startsWith('type ')) return []
      const [imported, name = imported] = binding.split(/\s+as\s+/)
      return [{ name, imported, from: resolveOrigin(match[2], manifest) }]
    }))
}

const queryOrigins = (imports: ImportOrigin[]): ImportOrigin[] => imports
  .filter(({ name, from }) => registeredNames.has(name) || from.startsWith(`${resolve(clientRoot, QUERY_DIR)}/`))
  .sort((a, b) => a.name.localeCompare(b.name))

const expectedQueryOrigins = (): ImportOrigin[] => queryOrigins(
  queryAutoImports.map(({ name, from }) => ({ name, imported: name, from: resolveOrigin(from, '') })),
)

const walk = (dir: string, predicate: (name: string) => boolean): string[] => {
  let entries: ReturnType<typeof readdirSync>
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }

  return entries.flatMap((entry) => {
    if (entry.name === 'node_modules') return []
    const full = join(dir, entry.name)
    if (entry.isDirectory()) return walk(full, predicate)
    return predicate(entry.name) ? [full] : []
  })
}

const collectExportedComposables = () => {
  const names = new Set<string>()
  for (const file of walk(resolve(clientRoot, QUERY_DIR), (name) => /\.(js|ts)$/.test(name))) {
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(/export\s+(?:(?:async\s+)?function|const)\s+(use[A-Za-z0-9_]+)/g)) {
      names.add(match[1])
    }
  }
  return names
}

describe('query composable imports', () => {
  it('preserves exactly the existing ambient query API', () => {
    expect(queryAutoImports.map(({ name }) => name).sort()).toEqual([
      'useWorkspaces', 'useCurrentWorkspace', 'useWorkspaceUsers', 'useAuth',
      'useOAuth', 'useTemplates', 'useTokens', 'useForms', 'useFormsList',
      'useTrashedForms', 'useTrashedFormsCache', 'useRestoreFormMutation',
      'useForceDeleteFormMutation', 'useBulkRestoreFormsMutation',
      'useBulkForceDeleteFormsMutation', 'useFormSubmissions',
      'useFormIntegrations', 'useFormAI', 'useFormStats',
    ].sort())
    expect(registeredNames.size).toBe(queryAutoImports.length)

    for (const { name, from } of queryAutoImports) {
      expect(from).toMatch(/^~\/composables\/query\/.+\.js$/)
      const source = readFileSync(resolve(clientRoot, from.slice(2)), 'utf8')
      expect(source).toMatch(new RegExp(`export\\s+(?:(?:async\\s+)?function|const)\\s+${name}\\b`))
    }
  })

  it('generates query imports from their defining modules, without extra nested globals', () => {
    const imports = generatedExports()
    expect(queryOrigins(imports)).toEqual(expectedQueryOrigins())
    expect(imports.some(({ from }) => from === resolve(clientRoot, 'composables/index'))).toBe(false)
  })

  it('generates the same leaf origins for ambient declarations consumed by ESLint', () => {
    const manifest = resolve(clientRoot, '.nuxt/types/imports.d.ts')
    const globals = [...readManifest(manifest).matchAll(
      /^\s*const\s+(\w+):\s*typeof\s+import\(['"]([^'"]+)['"]\)(?:\.(\w+)|\[['"]([^'"]+)['"]\])/gm,
    )].map((match) => ({
      name: match[1],
      imported: match[3] || match[4],
      from: resolveOrigin(match[2], manifest),
    }))

    expect(queryOrigins(globals)).toEqual(expectedQueryOrigins())
  })

  it('keeps ordinary top-level composables auto-imported', () => {
    const imports = generatedExports()
    for (const name of ['useForm', 'useAlert', 'useOpnApi']) {
      expect(imports).toContainEqual({
        name,
        imported: name,
        from: resolve(clientRoot, `composables/${name}`),
      })
    }
  })

  it('every nested query composable call is auto-importable or explicitly imported', () => {
    const names = collectExportedComposables()
    expect(names.size).toBeGreaterThan(0)

    const offenders: string[] = []
    for (const dir of SCAN_DIRS) {
      for (const file of walk(resolve(clientRoot, dir), (name) => /\.(vue|js|ts)$/.test(name))) {
        const relPath = relative(clientRoot, file)
        if (relPath.startsWith(QUERY_DIR)) continue

        const source = readFileSync(file, 'utf8')
        // Import statements, single- or multi-line. The bindings clause never
        // contains a quote, so everything up to the `from '...'` is safe to
        // match across newlines — a line-bounded regex would miss a wrapped
        // import and report a file that imports the composable correctly.
        const importStatements = [
          ...source.matchAll(/import\s+[^'"]*?from\s*['"][^'"]+['"]/gs),
        ].map((match) => match[0])

        for (const name of names) {
          if (registeredNames.has(name)) continue
          if (!new RegExp(`\\b${name}\\s*\\(`).test(source)) continue
          if (importStatements.some((statement) => new RegExp(`\\b${name}\\b`).test(statement))) continue
          if (new RegExp(`export\\s+(?:async\\s+)?function\\s+${name}\\b`).test(source)) continue
          offenders.push(`${relPath} calls ${name}() without importing it`)
        }
      }
    }

    expect(offenders).toEqual([])
  })
})
