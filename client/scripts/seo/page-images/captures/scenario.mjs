// What makes a product still, as one hash that the check works out without
// the stack (docs/seo/images/README.md, "Figures inside blog posts"):
//
//   - the still's entry in SCENES (blog-stills.mjs);
//   - every top-level function and value of blog-stills.mjs and
//     blog-stills-lib.mjs that this entry reaches, with the seed and browser
//     contexts every scene shares (`prepared`, `ctx`);
//   - the sample data that code reads (SAMPLE.<key>, blog-stills-data.mjs).
//
// A name counts as reached wherever it appears, even in a string, so the hash
// errs on the side of a still going stale. The walk stops at the SCENES table
// itself: the still's own entry stands for it, and the scenes run one by one,
// sharing nothing but the seed and the browser context, so a change to another
// scene leaves this still alone. Lines that hold only a comment, and blank
// lines, are left out, so rewording such a comment changes nothing. The
// helpers shared with the how-to videos (scripts/how-to-videos) are not
// hashed: the figure's record names the commit of the stack that took the
// still (stackCommit) for everything else.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'

import { stableHash } from '../../../../lib/seo/page-images.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = join(HERE, '../../../../..')
export const SCENARIO_FILES = Object.freeze({ script: 'blog-stills.mjs', lib: 'blog-stills-lib.mjs', data: 'blog-stills-data.mjs' })
export const SCENARIO_DIR = relative(REPO, HERE)
const SHARED_ROOTS = Object.freeze(['prepared', 'ctx'])
const TABLE = 'SCENES'
const NAMED = /^(?:export\s+)?(?:async\s+)?(?:function\s*\*?\s*|const\s+|let\s+|var\s+|class\s+)([A-Za-z_$][\w$]*)/
const SCENE_ENTRY = /^\s*(['"]?)([\w-]+)\1:\s*\{\s*stills:\s*\[([^\]]*)\]/

/**
 * A module's top-level statements, `{ name, code }`, where `name` is what a
 * declaration names (null for the others) and `code` its lines without
 * comments or blank lines. A statement starts at a line that starts at the
 * first column and does not close a bracket, outside a template literal.
 */
export function topLevelParts(text) {
  const parts = []
  let current = null
  let inTemplate = false
  for (const line of String(text).split('\n')) {
    if (!inTemplate && /^[^\s\])}]/.test(line)) {
      current = { name: line.match(NAMED)?.[1] ?? null, lines: [] }
      parts.push(current)
    }
    const kept = inTemplate || (line.trim() && !/^\s*\/\//.test(line))
    if (current && kept) current.lines.push(line.trimEnd())
    if ((line.match(/(?<!\\)`/g) || []).length % 2) inTemplate = !inTemplate
  }
  return parts.map(({ name, lines }) => ({ name, code: lines.join('\n') }))
}

const named = parts => parts.reduce((map, { name, code }) => (name ? map.set(name, [map.get(name), code].filter(Boolean).join('\n')) : map), new Map())
const mentions = (code, name) => new RegExp(`(?<![.\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`).test(code)

/** The sample data of blog-stills-data.mjs's text: its one literal, evaluated alone. */
export function sampleData(text) {
  if (/^\s*import\b/m.test(text)) throw new Error(`${SCENARIO_FILES.data} imports a module; its sample data is one literal`)
  return runInNewContext(`${String(text).replace(/^export\s+/gm, '')}\n;SAMPLE`, Object.create(null), { timeout: 1000 })
}

/** The scenario's three files as text: the working tree's, or those of `commit`. */
export function scenarioSources(commit = null) {
  const read = commit
    ? file => execFileSync('git', ['-C', REPO, 'show', `${commit}:${SCENARIO_DIR}/${file}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    : file => readFileSync(join(HERE, file), 'utf8')
  return Object.fromEntries(Object.entries(SCENARIO_FILES).map(([key, file]) => [key, read(file)]))
}

let current = null
const currentSources = () => (current ??= scenarioSources())

/** The scenes of SCENES and the stills each takes, `{ scene, stills, code }`. */
export function scenes(sources = currentSources()) {
  const table = topLevelParts(sources.script).find(part => part.name === TABLE)
  const found = []
  const lines = (table?.code || '').split('\n')
  for (const [index, line] of lines.entries()) {
    const entry = line.match(SCENE_ENTRY)
    if (!entry) continue
    // The entry runs on until its braces close.
    let depth = 0
    const code = []
    for (const next of lines.slice(index)) {
      code.push(next)
      depth += (next.match(/\{/g) || []).length - (next.match(/\}/g) || []).length
      if (depth <= 0) break
    }
    const stills = [...entry[3].matchAll(/['"]([\w-]+)['"]/g)].map(match => match[1])
    found.push({ scene: entry[2], stills, code: code.join('\n') })
  }
  return found
}

/**
 * The scene that takes `still` and the hash of what makes it, `{ scene,
 * hash }`, or null when no scene takes it. `sources` are the scenario's
 * files (scenarioSources), the working tree's by default.
 */
export function stillScenario(still, sources = currentSources()) {
  const entry = scenes(sources).find(scene => scene.stills.includes(still))
  if (!entry) return null
  const modules = { script: named(topLevelParts(sources.script)), lib: named(topLevelParts(sources.lib)) }
  const sample = sampleData(sources.data)
  const seen = new Map()
  const keys = new Set()
  let wholeSample = false
  const queue = []
  const visit = (module, code) => {
    for (const name of modules[module].keys()) if (mentions(code, name)) queue.push([module, name])
    if (module === 'script') for (const match of code.matchAll(/(?<![.\w$])lib\.([A-Za-z_$][\w$]*)/g)) queue.push(['lib', match[1]])
    for (const match of code.matchAll(/(?<![.\w$])SAMPLE(?![\w$])(?:\.([A-Za-z_$][\w$]*))?/g)) {
      if (match[1]) keys.add(match[1])
      else wholeSample = true
    }
  }
  visit('script', entry.code)
  for (const name of SHARED_ROOTS) queue.push(['script', name])
  while (queue.length) {
    const [module, name] = queue.shift()
    const key = `${module}:${name}`
    if (seen.has(key) || !modules[module].has(name) || (module === 'script' && name === TABLE)) continue
    seen.set(key, modules[module].get(name))
    visit(module, modules[module].get(name))
  }
  const code = [...seen].sort(([a], [b]) => a.localeCompare(b))
  const data = wholeSample ? sample : Object.fromEntries([...keys].sort().map(key => [key, sample?.[key] ?? null]))
  return { scene: entry.scene, hash: stableHash({ entry: entry.code, code, sample: data }) }
}
