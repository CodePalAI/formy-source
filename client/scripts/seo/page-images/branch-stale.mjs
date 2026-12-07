// The figures a branch makes stale (docs/seo/images/README.md, "The check"):
// a template page's phone figure or card, or a page's hero, that was current
// at the branch's merge base with origin/main and is stale at its head. The
// site hides those until they are drawn again, so the branch that changed what
// they show draws them again itself, or defers them with a reason
// (seo:images:defer) until it can. `npm run seo:images:check` fails on them; a
// figure that was stale before the branch only warns, as before.
//
// The base is FORMY_PAGE_IMAGES_BASE, or `--base` on the command line, when
// set, and otherwise the merge base of HEAD and origin/main. On main, or on a
// branch with nothing of its own, HEAD is its own merge base and nothing is
// compared. The check reads only the repository: a template whose API row
// changed is not seen here (README, "Rendering ahead of a template refresh").
// It works out the base with the head's code, so a change to how a page's
// content is hashed (templateContentInputs, CARD_VERSION) only warns.
import { execFileSync } from 'node:child_process'
import vm from 'node:vm'

import { isPageBodyFigure, normalizePageImagePath, pageImageKey, pageImageRecordFile } from '../../../lib/seo/page-images.js'
import { templateContentInputs } from '../../../lib/seo/template-page-images.js'
import cardGroups from '../../../data/seo/page-image-cards/index.js'
import { collectMarketingPages } from '../page-provenance-inventory.mjs'
import { cardImagePages, cardRegistry } from './families/cards.mjs'
import { imagePages } from './families/index.mjs'
import { CLIENT_ROOT, readPageImageData, readPageImageFacts } from './lib.mjs'

const TEMPLATE_PAGE = /^\/templates\/[^/]+$/

// Runs git in client/, so `<rev>:./path` and --relative paths are client/'s.
export const runGit = (...args) => execFileSync('git', args, {
  cwd: CLIENT_ROOT,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'ignore'],
  maxBuffer: 64 * 1024 * 1024,
}).trim()

/**
 * The commit a branch's figures are compared with: `named`, or
 * FORMY_PAGE_IMAGES_BASE, when set, and otherwise the merge base of HEAD and
 * origin/main. `{ base: null, note }` when there is nothing to compare: HEAD
 * is its own base, or git cannot tell.
 */
export function branchBase({ named = process.env.FORMY_PAGE_IMAGES_BASE, git = runGit } = {}) {
  try {
    const head = git('rev-parse', 'HEAD')
    const wanted = String(named || '').trim()
    const base = wanted ? git('rev-parse', '--verify', '--quiet', `${wanted}^{commit}`) : git('merge-base', 'HEAD', 'origin/main')
    if (!base) return { base: null, note: `no commit ${wanted || 'merge base'} to compare the figures with` }
    if (base === head) return { base: null, note: null }
    return { base, note: null }
  } catch (error) {
    return { base: null, note: `could not tell which figures this branch made stale: git found no ${String(named || '').trim() || 'merge base with origin/main'} (${error.message.split('\n')[0]})` }
  }
}

const jsonAt = (git, base, file) => {
  try {
    return JSON.parse(git('show', `${base}:./${file}`))
  } catch {
    return null
  }
}

const recordFile = path => `data/seo/page-images/${pageImageRecordFile(path)}`
const factsFile = path => `data/seo/page-image-facts/${pageImageKey(path)}.json`
const contentFile = path => `data/templates/content/${path.slice('/templates/'.length)}.json`
const cardGroupFile = group => `data/seo/page-image-cards/${group}.js`

// A group file of data/seo/page-image-cards/ holds data alone: one default
// export of plain values. Read at another commit, it is evaluated as such,
// in a context of its own; a file that imports anything, or holds anything
// that does not evaluate as that one export, is not read.
export function readCardGroup(text) {
  if (typeof text !== 'string' || /^\s*import\s/m.test(text) || !/^export default\s/m.test(text)) return null
  try {
    const context = vm.createContext({})
    vm.runInContext(text.replace(/^export default\s/m, 'globalThis.__group = '), context, { timeout: 2000 })
    const group = context.__group
    return group && typeof group === 'object' ? group : null
  } catch {
    return null
  }
}

const showsFigure = data => (data?.figures || []).some(figure => !isPageBodyFigure(figure))
const templatesShown = entry => [...new Set([
  entry?.visual?.phone,
  ...(entry?.visual?.phones || []),
  ...(entry?.hero?.phones || []),
].filter(Boolean).map(normalizePageImagePath))]

/**
 * The pages whose figures are stale at the head: each template page whose
 * images were drawn from another version of its content file, and each page
 * whose hero was drawn from another version of its entry or of the templates
 * it shows. A page waiting for a render (`pending`) is not listed.
 */
export function staleAtHead({ records, pages }) {
  const byPath = new Map(records.map(({ path, data }) => [normalizePageImagePath(path), data]))
  const stale = []
  for (const page of pages) {
    if (page.excluded || page.missing) continue
    const path = normalizePageImagePath(page.path)
    const data = byPath.get(path)
    if (!data || data.pending || data.inputs?.content === page.content) continue
    if (page.kind === 'template' && TEMPLATE_PAGE.test(path)) stale.push({ path, kind: 'template', entry: null })
    else if (page.entry?.hero && showsFigure(data)) stale.push({ path, kind: 'hero', entry: page.entry })
  }
  return stale
}

// The files a stale page's state depends on, under client/.
function inputFiles({ path, kind, entry }) {
  if (kind === 'template') return [recordFile(path), contentFile(path)]
  return [
    recordFile(path),
    ...templatesShown(entry).flatMap(template => [recordFile(template), factsFile(template), contentFile(template)]),
  ]
}

/** Whether a template page's images were current at `base`. */
export function templateCurrentAt(path, { base, git = runGit }) {
  const data = jsonAt(git, base, recordFile(path))
  if (!data || data.pending) return false
  const content = jsonAt(git, base, contentFile(path))
  return Boolean(content) && data.inputs?.content === templateContentInputs(content)
}

/**
 * Whether a page's hero, and the card drawn with it, were current at `base`:
 * its content worked out from its entry, and from the records, facts and
 * content files of the templates it shows, as they were at `base`.
 */
export function heroCurrentAt(path, { base, git = runGit, groups, marketingPage }) {
  const data = jsonAt(git, base, recordFile(path))
  if (!data || data.pending || !showsFigure(data)) return false
  const registry = cardRegistry(groups)
  const entry = registry.entries.get(path)?.entry
  if (!entry?.hero) return false
  const records = new Map()
  const facts = new Map()
  const templatePages = []
  for (const template of templatesShown(entry)) {
    const record = jsonAt(git, base, recordFile(template))
    if (record) records.set(template, record)
    const known = jsonAt(git, base, factsFile(template))
    if (known) facts.set(template, known)
    const content = jsonAt(git, base, contentFile(template))
    templatePages.push({ path: template, content: content ? templateContentInputs(content) : null })
  }
  const [page] = cardImagePages({ pages: [marketingPage], records, facts, registry, templatePages })
  return Boolean(page?.content) && data.inputs?.content === page.content
}

/**
 * The figures this branch makes stale: `{ base, note, stale, warnings }`,
 * where `stale` lists `{ path, kind }` for each template page or hero that is
 * stale in the working tree and was current at `base`. A page none of whose
 * inputs changed since `base` was stale there too, and is skipped without
 * reading `base`. A page that cannot be worked out at `base`, or a card group
 * file there that is not plain data, is left out with a warning.
 * `base` is a commit to compare with; without it, `named` (a revision) or the
 * merge base with origin/main (branchBase).
 */
export function branchStaleFigures({
  records = readPageImageData(),
  facts = readPageImageFacts(),
  pages,
  base,
  named,
  git = runGit,
  marketingPages,
} = {}) {
  const found = base === undefined ? branchBase({ git, ...(named === undefined ? {} : { named }) }) : { base, note: null }
  if (!found.base) return { base: null, note: found.note, stale: [], warnings: [] }
  const candidates = staleAtHead({ records, pages: pages ?? imagePages({ records, facts }) })
  if (!candidates.length) return { base: found.base, note: null, stale: [], warnings: [] }
  let changed
  try {
    // Against the working tree, so a change not yet committed counts too.
    changed = new Set(git('diff', '--name-only', '--relative', `${found.base}`, '--', 'data/seo/page-images', 'data/seo/page-image-facts', 'data/seo/page-image-cards', 'data/templates/content')
      .split('\n').filter(Boolean))
  } catch (error) {
    return { base: null, note: `could not tell which figures this branch made stale: git diff failed (${error.message.split('\n')[0]})`, stale: [], warnings: [] }
  }
  const at = found.base.slice(0, 9)
  const warnings = []
  let groups = null
  const baseGroups = () => (groups ||= Object.fromEntries(Object.keys(cardGroups).map((group) => {
    let text = null
    try {
      text = git('show', `${found.base}:./${cardGroupFile(group)}`)
    } catch {
      text = null
    }
    const read = readCardGroup(text)
    if (text !== null && !read) warnings.push(`${cardGroupFile(group)} at ${at} is not plain data, so the heroes it holds were not compared with it`)
    return [group, read || {}]
  })))
  let marketing = null
  const marketingPageOf = path => (marketing ||= new Map((marketingPages ?? collectMarketingPages()).map(page => [normalizePageImagePath(page.url), page]))).get(path)
  const stale = []
  for (const candidate of candidates) {
    const files = inputFiles(candidate)
    const touched = files.some(file => changed.has(file))
      || (candidate.kind === 'hero' && [...changed].some(file => file.startsWith('data/seo/page-image-cards/')))
    if (!touched) continue
    let current
    try {
      current = candidate.kind === 'template'
        ? templateCurrentAt(candidate.path, { base: found.base, git })
        : heroCurrentAt(candidate.path, { base: found.base, git, groups: baseGroups(), marketingPage: marketingPageOf(candidate.path) || { url: candidate.path, family: candidate.path.split('/')[1] } })
    } catch (error) {
      warnings.push(`${candidate.path}: could not tell whether this branch made its ${candidate.kind === 'template' ? 'images' : 'hero'} stale, since it could not be worked out at ${at} (${String(error?.message ?? error).split('\n')[0]})`)
      continue
    }
    if (current) stale.push({ path: candidate.path, kind: candidate.kind })
  }
  return { base: found.base, note: null, stale, warnings }
}

/** What `npm run seo:images:check` says for each figure the branch made stale. */
export function branchStaleErrors({ base, stale }) {
  const since = base ? ` (current at ${base.slice(0, 9)})` : ''
  return stale.map(({ path, kind }) => (kind === 'template'
    ? `${path}: this branch makes its images stale${since}, so the page hides them; defer it in this branch with \`npm run seo:images:defer -- --only ${path} --reason "..."\` and draw it once the change is live with \`npm run seo:images:render -- --only ${path}\`, or draw it ahead of a rows refresh (docs/seo/images/README.md, "Rendering ahead of a template refresh")`
    : `${path}: this branch makes its hero stale${since}, so the page hides it; draw it again in this branch with \`npm run seo:images:render -- --only ${path}\`, or, while a template it shows waits for its own render, defer it with \`npm run seo:images:defer -- --only ${path} --reason "..."\``))
}
