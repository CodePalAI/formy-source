import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { normalizePageImagePath } from '../../lib/seo/page-images.js'
import { cardRegistry } from '../../scripts/seo/page-images/families/cards.mjs'
import { imagePages } from '../../scripts/seo/page-images/families/index.mjs'
import { readPageImageData } from '../../scripts/seo/page-images/lib.mjs'
import {
  branchBase,
  branchStaleErrors,
  branchStaleFigures,
  readCardGroup,
  staleAtHead,
} from '../../scripts/seo/page-images/branch-stale.mjs'

// The figures a branch makes stale (docs/seo/images/README.md, "The check"):
// current at the branch's base, stale at its head. Only those fail the check;
// one that was stale before the branch warns, as before.

const clientRoot = resolve(__dirname, '../..')
const read = (file: string) => readFileSync(resolve(clientRoot, file), 'utf8')
const BASE = 'b'.repeat(40)
const TEMPLATE = '/templates/price-quote-form-template'
const HERO = '/solutions/agency-forms'
const CONTENT_FILE = 'data/templates/content/price-quote-form-template.json'
const GROUP_FILE = 'data/seo/page-image-cards/solutions.js'

const records = readPageImageData()
const recordOf = (path: string) => records.find(record => normalizePageImagePath(record.path) === path)!

/**
 * git as the guard calls it: `diff` names the files the branch changed, and
 * `show <base>:./<file>` reads a file at the base, the repository's own unless
 * `base` gives the file (null for a file the base lacks).
 */
function fakeGit(changed: string[], base: Record<string, string | null> = {}) {
  const calls: string[][] = []
  const git = (...args: string[]) => {
    calls.push(args)
    if (args[0] === 'diff') return changed.join('\n')
    if (args[0] === 'show') {
      const file = args[1].replace(/^[^:]+:\.\//, '')
      if (Object.hasOwn(base, file)) {
        if (base[file] === null) throw new Error(`fatal: path '${file}' does not exist`)
        return base[file]
      }
      return read(file)
    }
    throw new Error(`unexpected git ${args.join(' ')}`)
  }
  return { git, calls }
}

describe('the figures a branch makes stale', () => {
  const head = imagePages({ records })
  const pageOf = (path: string) => head.find(page => normalizePageImagePath(page.path) === path)!
  // The head as it is, with one page's content changed by the branch.
  const withChanged = (...paths: string[]) => head.map(page => (paths.includes(normalizePageImagePath(page.path)) ? { ...page, content: 'changed-by-the-branch' } : page))

  it('reads a card group file as data, and nothing that imports or holds more than that export', () => {
    const group = readCardGroup(read('data/seo/page-image-cards/solutions.js'))
    expect(cardRegistry({ solutions: group }).entries.get(HERO)?.entry.hero.phones).toContain(TEMPLATE)
    expect(readCardGroup('import x from "./x.js"\nexport default { a: x }\n')).toBeNull()
    expect(readCardGroup('export const a = 1\nexport default { b: a }\n')).toBeNull()
    expect(readCardGroup('export default { a: \n')).toBeNull()
    expect(readCardGroup('const a = 1\n')).toBeNull()
    expect(readCardGroup(null as unknown as string)).toBeNull()
  })

  it('compares a branch with its merge base, and main with nothing', () => {
    const gitFor = (answers: Record<string, string>) => (...args: string[]) => {
      const answer = answers[args.join(' ')]
      if (answer === undefined) throw new Error(`fatal: ${args.join(' ')}`)
      return answer
    }
    expect(branchBase({ named: '', git: gitFor({ 'rev-parse HEAD': 'h', 'merge-base HEAD origin/main': 'm' }) })).toEqual({ base: 'm', note: null })
    expect(branchBase({ named: '', git: gitFor({ 'rev-parse HEAD': 'h', 'merge-base HEAD origin/main': 'h' }) })).toEqual({ base: null, note: null })
    expect(branchBase({ named: 'main~2', git: gitFor({ 'rev-parse HEAD': 'h', 'rev-parse --verify --quiet main~2^{commit}': 'n' }) })).toEqual({ base: 'n', note: null })
    const lost = branchBase({ named: '', git: gitFor({ 'rev-parse HEAD': 'h' }) })
    expect(lost.base).toBeNull()
    expect(lost.note).toMatch(/could not tell which figures this branch made stale/)
  })

  it('lists the stale template pages and heroes at the head, and no page waiting for a render', () => {
    expect(staleAtHead({ records, pages: head })).not.toContainEqual(expect.objectContaining({ path: TEMPLATE }))
    const stale = staleAtHead({ records, pages: withChanged(TEMPLATE, HERO) })
    expect(stale).toContainEqual(expect.objectContaining({ path: TEMPLATE, kind: 'template' }))
    expect(stale).toContainEqual(expect.objectContaining({ path: HERO, kind: 'hero' }))
    const waiting = records.map(record => (normalizePageImagePath(record.path) === TEMPLATE ? { ...record, data: { ...record.data, pending: { reason: 'r' } } } : record))
    expect(staleAtHead({ records: waiting, pages: withChanged(TEMPLATE) })).not.toContainEqual(expect.objectContaining({ path: TEMPLATE }))
  })

  it('fails a template page the branch made stale, and says to defer and draw it', () => {
    const { git } = fakeGit([CONTENT_FILE])
    const result = branchStaleFigures({ records, pages: withChanged(TEMPLATE), base: BASE, git })
    expect(result.stale).toEqual([{ path: TEMPLATE, kind: 'template' }])
    const [error] = branchStaleErrors(result)
    expect(error).toContain(`${TEMPLATE}: this branch makes its images stale (current at bbbbbbbbb)`)
    expect(error).toContain(`npm run seo:images:defer -- --only ${TEMPLATE} --reason`)
    expect(error).toContain(`npm run seo:images:render -- --only ${TEMPLATE}`)
  })

  it('fails a hero the branch made stale through a template it shows', () => {
    const { git } = fakeGit([CONTENT_FILE])
    const result = branchStaleFigures({ records, pages: withChanged(TEMPLATE, HERO), base: BASE, git })
    expect(result.stale).toEqual(expect.arrayContaining([{ path: TEMPLATE, kind: 'template' }, { path: HERO, kind: 'hero' }]))
    expect(result.warnings).toEqual([])
    expect(branchStaleErrors(result).find(error => error.startsWith(HERO))).toContain('makes its hero stale')
  })

  it('warns, and goes on, when a page cannot be worked out at the base', () => {
    // A hero whose card group, read at the base, throws as it is read.
    const { git } = fakeGit([CONTENT_FILE], { [GROUP_FILE]: `export default { get '${HERO}'() { throw new Error('boom') } }\n` })
    const result = branchStaleFigures({ records, pages: withChanged(TEMPLATE, HERO), base: BASE, git })
    expect(result.stale).toEqual([{ path: TEMPLATE, kind: 'template' }])
    expect(result.warnings).toEqual([`${HERO}: could not tell whether this branch made its hero stale, since it could not be worked out at bbbbbbbbb (boom)`])
    // A card group that is not plain data at the base: its heroes are not compared.
    const { git: exported } = fakeGit([CONTENT_FILE], { [GROUP_FILE]: `export const note = 1\nexport default { '${HERO}': {} }\n` })
    const unread = branchStaleFigures({ records, pages: withChanged(TEMPLATE, HERO), base: BASE, git: exported })
    expect(unread.stale).toEqual([{ path: TEMPLATE, kind: 'template' }])
    expect(unread.warnings).toEqual([`${GROUP_FILE} at bbbbbbbbb is not plain data, so the heroes it holds were not compared with it`])
  })

  it('only warns on a page that was stale before the branch', () => {
    // Stale at the base too: the base's content file is not what its images show.
    const older = JSON.parse(read(CONTENT_FILE))
    older.template.name = `${older.template.name} (ישן)`
    const { git } = fakeGit([CONTENT_FILE], { [CONTENT_FILE]: JSON.stringify(older) })
    expect(branchStaleFigures({ records, pages: withChanged(TEMPLATE), base: BASE, git }).stale).toEqual([])
    // A page the base had no images for is new, not made stale.
    const { git: fresh } = fakeGit([CONTENT_FILE], { [`data/seo/page-images/${TEMPLATE.slice(1)}/record.json`]: null })
    expect(branchStaleFigures({ records, pages: withChanged(TEMPLATE), base: BASE, git: fresh }).stale).toEqual([])
  })

  it('reads nothing at the base for a stale page whose inputs the branch left alone', () => {
    const { git, calls } = fakeGit(['data/templates/content/some-other-form-template.json'])
    expect(branchStaleFigures({ records, pages: withChanged(TEMPLATE), base: BASE, git }).stale).toEqual([])
    expect(calls.filter(([command]) => command === 'show')).toEqual([])
  })

  it('compares nothing without a base', () => {
    const result = branchStaleFigures({ records, pages: withChanged(TEMPLATE), base: null })
    expect(result).toEqual({ base: null, note: null, stale: [], warnings: [] })
    expect(branchStaleErrors(result)).toEqual([])
  })

  it('keeps the head\'s pages as imagePages sees them', () => {
    expect(pageOf(TEMPLATE)).toMatchObject({ kind: 'template' })
    expect(recordOf(TEMPLATE).data.inputs.content).toBe(pageOf(TEMPLATE).content)
    expect(recordOf(HERO).data.inputs.content).toBe(pageOf(HERO).content)
  })
})

describe('this branch', () => {
  it('makes no template figure or hero stale that its merge base had current', () => {
    const result = branchStaleFigures()
    // CI checks out every branch (fetch-depth: 0), so there a base git cannot
    // find is a gate that compares nothing: fail. On main, HEAD is its own
    // base, with no note.
    if (process.env.GITHUB_ACTIONS) expect(result.note).toBeNull()
    if (process.env.GITHUB_ACTIONS && result.warnings.length && !/Jerusalem/.test(process.env.TZ || '')) {
      for (const warning of result.warnings) console.log(`page images: ${warning}`)
    }
    expect(branchStaleErrors(result)).toEqual([])
  })
})
