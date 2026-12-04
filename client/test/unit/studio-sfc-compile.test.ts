import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compileTemplate, parse } from '@vue/compiler-sfc'

/**
 * Every studio component and page compiles. A template error (a duplicate
 * attribute, an unclosed tag) passes lint and the unit tests, but the dev
 * server answers 404 for the component and a build fails: the «כותרות מקובץ
 * קיים» sheet once carried two `@after:leave` and could not open at all.
 */

const ROOT = resolve(__dirname, '../..')
const DIRS = ['components/studio', 'pages/studio']

function vueFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return vueFiles(path)
    return name.endsWith('.vue') ? [path] : []
  })
}

describe('studio components compile', () => {
  const files = DIRS.flatMap(dir => vueFiles(join(ROOT, dir)))

  it('finds the studio components', () => {
    expect(files.length).toBeGreaterThan(50)
  })

  it('has no template errors', () => {
    const broken = files.flatMap((file) => {
      const { descriptor, errors } = parse(readFileSync(file, 'utf8'), { filename: file })
      const all = [...errors]
      if (descriptor.template) {
        all.push(...compileTemplate({ source: descriptor.template.content, filename: file, id: 'studio' }).errors)
      }
      return all.map(error => `${relative(ROOT, file)}: ${typeof error === 'string' ? error : error.message}`)
    })
    expect(broken).toEqual([])
  })
})
